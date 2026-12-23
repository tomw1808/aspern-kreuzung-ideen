// Vercel serverless function: turns web-form submissions from non-technical visitors into triaged GitHub Issues.
// Zero external dependencies (Node 20+ native fetch, Web Request/Response API).
//
// Required env var on Vercel:
//   GITHUB_TOKEN          Fine-grained PAT scoped ONLY to Issues (Read & Write) on GITHUB_REPO
// Optional env vars:
//   GITHUB_REPO           Default: "tomw1808/aspern-kreuzung-ideen" (can also point to a private triage repo)
//   PUBLIC_ISSUES         "false" to hide the returned issue URL when routing to a private triage repo (default: "true")
//   TURNSTILE_SITE_KEY    Cloudflare Turnstile public site key (enables invisible anti-bot widget in the modal)
//   TURNSTILE_SECRET_KEY  Cloudflare Turnstile secret key (enforces server-side verification)

const DEFAULT_REPO = "tomw1808/aspern-kreuzung-ideen";
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX = 3;
const MIN_OPEN_MS = 2500;

const hitsByIp = new Map<string, number[]>();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export function sanitizePlainText(input: string, maxLen: number): string {
  return input
    // Strip markdown image embeds (prevent tracking pixels / external embeds)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    // Strip raw HTML tags
    .replace(/<[^>]*>/g, "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, maxLen);
}

export function sanitizeSingleLine(input: string, maxLen: number): string {
  return sanitizePlainText(input, maxLen).replace(/\s+/g, " ").trim();
}

function checkRateLimit(ip: string, now = Date.now()): boolean {
  const prev = (hitsByIp.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (prev.length >= RATE_MAX) {
    hitsByIp.set(ip, prev);
    return false;
  }
  prev.push(now);
  hitsByIp.set(ip, prev);
  if (hitsByIp.size > 2000) {
    for (const [k, ts] of hitsByIp) {
      if (!ts.some((t) => now - t < RATE_WINDOW_MS)) hitsByIp.delete(k);
    }
  }
  return true;
}

export async function GET(): Promise<Response> {
  const enabled = Boolean(process.env.GITHUB_TOKEN);
  return json({
    enabled,
    turnstileSiteKey: enabled ? (process.env.TURNSTILE_SITE_KEY ?? "").trim() : "",
    publicIssues: process.env.PUBLIC_ISSUES !== "false",
  });
}

interface SubmitPayload {
  kind?: unknown;
  title?: unknown;
  details?: unknown;
  location?: unknown;
  website?: unknown;
  openedAt?: unknown;
  turnstileToken?: unknown;
}

export async function POST(request: Request): Promise<Response> {
  const token = (process.env.GITHUB_TOKEN ?? "").trim();
  if (!token) {
    return json({ ok: false, error: "Das Webformular ist auf diesem Server noch nicht aktiviert." }, 503);
  }

  let body: SubmitPayload;
  try {
    body = (await request.json()) as SubmitPayload;
  } catch {
    return json({ ok: false, error: "Ungültige Anfrage." }, 400);
  }

  // 1. Silent honeypot trap
  if (typeof body.website === "string" && body.website.trim().length > 0) {
    return json({ ok: true, issueUrl: null, issueNumber: null }, 200);
  }

  // 2. Minimum form dwell time (blocks instant bot POSTs)
  const openedAt = typeof body.openedAt === "number" ? body.openedAt : 0;
  if (openedAt > 0 && Date.now() - openedAt < MIN_OPEN_MS) {
    return json({ ok: false, error: "Bitte nehmen Sie sich einen kurzen Moment Zeit und versuchen Sie es erneut." }, 429);
  }

  // 3. Per-IP sliding-window rate limit
  const forwarded = request.headers.get("x-forwarded-for") ?? request.headers.get("x-real-ip") ?? "unknown";
  const ip = forwarded.split(",")[0].trim() || "unknown";
  if (!checkRateLimit(ip)) {
    return json({ ok: false, error: "Zu viele Einsendungen in kurzer Zeit. Bitte versuchen Sie es in 15 Minuten erneut." }, 429);
  }

  // 4. Optional Cloudflare Turnstile verification (enforced whenever TURNSTILE_SECRET_KEY is configured)
  const turnstileSecret = (process.env.TURNSTILE_SECRET_KEY ?? "").trim();
  if (turnstileSecret) {
    const cfToken = typeof body.turnstileToken === "string" ? body.turnstileToken.trim() : "";
    if (!cfToken) {
      return json({ ok: false, error: "Bitte die Sicherheitsprüfung abschließen und erneut senden." }, 400);
    }
    try {
      const form = new URLSearchParams({ secret: turnstileSecret, response: cfToken });
      if (ip !== "unknown") form.set("remoteip", ip);
      const vr = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        body: form,
      });
      const vdata = (await vr.json()) as { success?: boolean };
      if (!vdata.success) {
        return json({ ok: false, error: "Die Sicherheitsprüfung konnte nicht bestätigt werden. Bitte erneut versuchen." }, 403);
      }
    } catch {
      return json({ ok: false, error: "Sicherheitsprüfung vorübergehend nicht erreichbar." }, 502);
    }
  }

  // 5. Validate & sanitize user input
  const kind = body.kind === "daten" ? "daten" : body.kind === "idee" ? "idee" : null;
  if (!kind) {
    return json({ ok: false, error: "Bitte wählen Sie aus, ob es sich um eine Idee oder um Daten handelt." }, 400);
  }
  const title = typeof body.title === "string" ? sanitizeSingleLine(body.title, 120) : "";
  const details = typeof body.details === "string" ? sanitizePlainText(body.details, 2500) : "";
  const location = typeof body.location === "string" ? sanitizeSingleLine(body.location, 160) : "";

  if (title.length < 5) {
    return json({ ok: false, error: "Bitte geben Sie einen kurzen Titel ein (mindestens 5 Zeichen)." }, 400);
  }
  if (details.length < 15) {
    return json({ ok: false, error: "Bitte beschreiben Sie Ihren Vorschlag etwas genauer (mindestens 15 Zeichen)." }, 400);
  }

  // 6. Create triaged GitHub Issue (human-in-the-loop: tagged "eingereicht", never auto-executed)
  const repo = (process.env.GITHUB_REPO ?? DEFAULT_REPO).trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    return json({ ok: false, error: "Ungültige Repository-Konfiguration." }, 500);
  }
  const prefix = kind === "daten" ? "[Daten]" : "[Idee]";
  const lines = [
    "> Über das Webformular eingereicht (Status: noch nicht redaktionell geprüft).",
    "",
    `**Art:** ${kind === "daten" ? "Echte Daten / Beobachtung vor Ort" : "Idee für die Kreuzung"}`,
  ];
  if (location) lines.push(`**Ort:** ${location}`);
  lines.push("", "### Beschreibung", "", details);

  try {
    const ghRes = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "content-type": "application/json",
        "user-agent": "aspern-kreuzung-ideen-submit",
      },
      body: JSON.stringify({
        title: `${prefix} ${title}`,
        body: lines.join("\n"),
        labels: ["eingereicht", kind],
      }),
    });
    if (!ghRes.ok) {
      return json({ ok: false, error: "Der Eintrag konnte gerade nicht gespeichert werden. Bitte versuchen Sie es später erneut." }, 502);
    }
    const created = (await ghRes.json()) as { html_url?: string; number?: number };
    const publicIssues = process.env.PUBLIC_ISSUES !== "false";
    return json({
      ok: true,
      issueUrl: publicIssues ? (created.html_url ?? null) : null,
      issueNumber: publicIssues ? (created.number ?? null) : null,
    });
  } catch {
    return json({ ok: false, error: "Verbindung zu GitHub fehlgeschlagen. Bitte später erneut versuchen." }, 502);
  }
}
