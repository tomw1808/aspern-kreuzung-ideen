import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST, sanitizePlainText, sanitizeSingleLine } from "../../api/submit";

describe("api/submit serverless handler", () => {
  const origEnv = { ...process.env };
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    process.env = { ...origEnv };
    delete process.env.GITHUB_TOKEN;
    delete process.env.GITHUB_REPO;
    delete process.env.TURNSTILE_SITE_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.PUBLIC_ISSUES;
  });

  afterEach(() => {
    process.env = { ...origEnv };
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it("sanitizes raw HTML tags and markdown image embeds", () => {
    expect(sanitizePlainText("Hallo <b>Welt</b> ![tracker](https://evil.test/p.gif)!", 200)).toBe("Hallo Welt tracker!");
    expect(sanitizeSingleLine("  Zeile 1\n\nZeile 2 <script>x</script> ", 200)).toBe("Zeile 1 Zeile 2 x");
  });

  it("reports enabled=false on GET when GITHUB_TOKEN is missing, and enabled=true when configured", async () => {
    const r1 = await GET();
    expect(r1.status).toBe(200);
    expect(await r1.json()).toEqual({ enabled: false, turnstileSiteKey: "", publicIssues: true });

    process.env.GITHUB_TOKEN = "ghp_test_token";
    process.env.TURNSTILE_SITE_KEY = "0xSITEKEY";
    process.env.PUBLIC_ISSUES = "false";
    const r2 = await GET();
    expect(await r2.json()).toEqual({ enabled: true, turnstileSiteKey: "0xSITEKEY", publicIssues: false });
  });

  it("silently traps honeypot submissions without calling GitHub", async () => {
    process.env.GITHUB_TOKEN = "ghp_test_token";
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const req = new Request("https://example.test/api/submit", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.1" },
      body: JSON.stringify({
        kind: "idee",
        title: "Spam bot title",
        details: "Buy something cheap right now!",
        website: "https://spam.example",
        openedAt: Date.now() - 10_000,
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, issueUrl: null, issueNumber: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("creates a triaged GitHub Issue with eingereicht + idee labels on valid submission", async () => {
    process.env.GITHUB_TOKEN = "ghp_test_token";
    process.env.GITHUB_REPO = "tomw1808/aspern-kreuzung-ideen";
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ html_url: "https://github.com/tomw1808/aspern-kreuzung-ideen/issues/1", number: 1 }), {
        status: 201,
        headers: { "content-type": "application/json" },
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const req = new Request("https://example.test/api/submit", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.2" },
      body: JSON.stringify({
        kind: "idee",
        title: "Eigene Grünphase am Siegesplatz",
        location: "Asperner Heldenplatz",
        details: "Kinder sollten eine eigene Grünphase ohne abbiegende Autos bekommen.",
        openedAt: Date.now() - 10_000,
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      issueUrl: "https://github.com/tomw1808/aspern-kreuzung-ideen/issues/1",
      issueNumber: 1,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/tomw1808/aspern-kreuzung-ideen/issues");
    const sent = JSON.parse(String(init.body));
    expect(sent.title).toBe("[Idee] Eigene Grünphase am Siegesplatz");
    expect(sent.labels).toEqual(["eingereicht", "idee"]);
    expect(sent.body).toContain("Asperner Heldenplatz");
  });

  it("rejects fast bot submits (< 2.5 s) and short invalid text", async () => {
    process.env.GITHUB_TOKEN = "ghp_test_token";
    const fastReq = new Request("https://example.test/api/submit", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.3" },
      body: JSON.stringify({ kind: "idee", title: "Valid title", details: "Long enough valid description text", openedAt: Date.now() }),
    });
    expect((await POST(fastReq)).status).toBe(429);

    const shortReq = new Request("https://example.test/api/submit", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.4" },
      body: JSON.stringify({ kind: "idee", title: "Hi", details: "Too short", openedAt: Date.now() - 10_000 }),
    });
    expect((await POST(shortReq)).status).toBe(400);
  });
});
