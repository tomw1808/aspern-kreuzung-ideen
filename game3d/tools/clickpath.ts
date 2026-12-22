// Automated click path in headless Chromium (Playwright) against a running server (npm run dev or npm run preview),
// at laptop width and at 390 px. Pictures go to game3d/screenshots/.
// Usage: npm run clickpath [-- --url http://localhost:5173/]

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright";
import { OWN_IDEAS } from "../src/content";
import type { ScenarioList } from "../src/scenarios";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "screenshots");
const argUrl = process.argv.indexOf("--url");
const url = argUrl > 0 ? process.argv[argUrl + 1] : "http://localhost:5173/";
const scenarioList = JSON.parse(readFileSync(join(here, "..", "public", "data", "scenarios.json"), "utf8")) as ScenarioList;
const TODAY = scenarioList.scenarios[0].id;
const SIGNAL = "today_eigenes_gruen_school_rush";
const IDEA = "k4a_kreisverkehr_school_rush";
const ADDONS = [
  "k4a_ohne_polizeizebra_school_rush",
  "k4a_ampel_mittelinsel_school_rush",
  "k4a_kreisverkehr_biber_nord_school_rush",
  "today_eigenes_gruen_ampel_school_rush",
  "today_eigenes_gruen_biber_nord_mit_c3_school_rush",
];
const UNSIMULATED = scenarioList.scenarios.find((s) => s.status === "idea");
const EXPECTED_SHOWS = OWN_IDEAS.filter((i) => i.show).length;

interface Main {
  durations: number[];
  pending: number[] | null;
  cycle: number;
  log: { t: number; phase: number; cycle: number; duration: number }[];
}

const results: { step: string; ok: boolean; detail: string }[] = [];
const shots: string[] = [];
let where = "";
function check(step: string, ok: boolean, detail: string): void {
  results.push({ step: `${where}: ${step}`, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${where}: ${step}: ${detail}`);
}
const game = <T>(page: Page, expr: string): Promise<T> => page.evaluate(`(async () => { const g = window.__game; return ${expr}; })()`) as Promise<T>;
async function until(page: Page, expr: string, timeout: number): Promise<boolean> {
  return page
    .waitForFunction(`(() => { const g = window.__game; return !!(g && (${expr})); })()`, null, { timeout, polling: 50 })
    .then(() => true)
    .catch(() => false);
}
async function shot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(400); // trees ease in and out
  await page.screenshot({ path: join(outDir, name) });
  shots.push(`screenshots/${name}`);
}

/** older Playwright headless shells already in the user's cache, newest first */
function cachedShells(): string[] {
  const cache = join(homedir(), "Library", "Caches", "ms-playwright");
  if (!existsSync(cache)) return [];
  return readdirSync(cache)
    .filter((d) => d.startsWith("chromium_headless_shell-"))
    .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]))
    .flatMap((d) => [join(cache, d, "chrome-headless-shell-mac-arm64", "chrome-headless-shell"), join(cache, d, "chrome-headless-shell-linux64", "chrome-headless-shell")]);
}

async function open(browser: Browser, width: number, height: number, query = "", calm = false) {
  const phone = width < 500;
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: phone ? 2 : 1, hasTouch: phone, isMobile: phone, reducedMotion: calm ? "reduce" : "no-preference" });
  const page = await ctx.newPage();
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("request", (r) => requests.push(r.url()));
  const t = Date.now();
  await page.goto(url + query);
  await until(page, "g.firstFrame() > 0", 60000);
  return { page, errors, requests, seconds: (Date.now() - t) / 1000 };
}

/** paused: move the clock on until several young people stand at this kerb, for the pictures */
async function waitingChildren(page: Page, x: number, y: number): Promise<number> {
  let n = 0;
  for (let i = 0; i < 60 && n < 3; i++) {
    await game(page, "g.seek(g.time() + 5)");
    n = (await game<[number, number][]>(page, `g.youngNear(${x}, ${y}, 3)`)).length;
  }
  return n;
}

async function path(browser: Browser, name: string, width: number, height: number): Promise<void> {
  where = name;
  const { page, errors, requests, seconds } = await open(browser, width, height);
  const px = (s: string) => `${name}_${s}.png`;
  const chosen = (id: string) => page.locator(`#bar button[data-id="${id}"]`).getAttribute("aria-pressed");
  await page.evaluate("window.__mark = 1");

  check("First view", seconds < 5, `${seconds.toFixed(1)} s after opening`);
  check("Opens on today, traffic running", (await chosen(TODAY)) === "true" && (await game<number>(page, "g.vehicles()")) > 20, `${await game<number>(page, "g.vehicles()")} vehicles at ${await game<string>(page, "g.clock()")}`);
  check("Labelled as an approximation", ((await page.textContent("#zahlen .tag")) ?? "").includes("angenähert"), (await page.textContent("#zahlen .tag")) ?? "");
  check("Only today's data loaded", !requests.some((r) => r.includes(IDEA)), "the roundabout's files are not requested yet");
  await until(page, "!g.busy()", 20000);
  await page.waitForTimeout(1500);
  const fps = await game<number>(page, "g.fps()");
  await shot(page, px("1_heute"));

  // play, pause, and bottom-bar transport speed pill
  await page.click("#btn-run");
  const t1 = await game<number>(page, "g.time()");
  await page.waitForTimeout(700);
  const t2 = await game<number>(page, "g.time()");
  await page.click('#clockrow button.speed[data-speed="4"]');
  const resumed = await until(page, `g.time() > ${t2 + 1}`, 5000);
  const spd4 = await game<number>(page, "g.speed()");
  await page.click('#clockrow button.speed[data-speed="1"]');
  check("Pause holds, speed pill resumes and switches", t2 - t1 <= 1 && resumed && spd4 === 4, `stood at ${t2} s, resumed at ${spd4}x`);
  const barMetrics = await page.evaluate(() => {
    const row = document.getElementById("clockrow")!;
    const clk = document.getElementById("clock")!;
    const rr = row.getBoundingClientRect();
    const cr = clk.getBoundingClientRect();
    const kids = [...row.children].map((el) => el.getBoundingClientRect());
    let overlaps = 0;
    for (let i = 0; i < kids.length; i++) {
      for (let j = i + 1; j < kids.length; j++) {
        const a = kids[i], b = kids[j];
        if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) overlaps++;
      }
    }
    const out = kids.filter((k) => k.left < 0 || k.right > innerWidth).length;
    return {
      text: (clk.textContent ?? "").trim(),
      visible: cr.width > 20 && cr.height > 10,
      rowH: Math.round(rr.height),
      overlaps,
      out,
      tabular: getComputedStyle(clk).fontVariantNumeric.includes("tabular-nums"),
    };
  });
  check(
    "Bottom clock readout visible on one 36 px row",
    barMetrics.visible && /^0[78]:\d\d$/.test(barMetrics.text) && barMetrics.rowH <= 36 && barMetrics.overlaps === 0 && barMetrics.out === 0 && barMetrics.tabular,
    `clock="${barMetrics.text}", rowH=${barMetrics.rowH}px, overlaps=${barMetrics.overlaps}, out=${barMetrics.out}, tabular=${barMetrics.tabular}`,
  );

  // to the roundabout: same camera, same clock, no reload
  const infoClosed = !(await page.locator("#info-pop").isVisible());
  await page.click("#btn-info");
  await page.waitForFunction(() => (document.getElementById("info-pop")?.textContent ?? "").includes("Ausgangslage:"), null, { timeout: 5000 });
  const before = await game<number>(page, "g.time()");
  await page.click(`#bar button[data-id="${IDEA}"]`);
  const switched = await until(page, `g.scenario() === "${IDEA}" && !g.busy()`, 30000);
  const after = await game<number>(page, "g.time()");
  await page.waitForFunction(() => (document.getElementById("info-pop")?.textContent ?? "").includes("(vs. Heute)"), null, { timeout: 5000 });
  const infoLive = ((await page.textContent("#info-pop")) ?? "").includes("keine geteilte Grünphase");
  await page.keyboard.press("Escape");
  const infoEscClosed = !(await page.locator("#info-pop").isVisible());
  check("Info (i) popover opens, updates live, and closes on Escape", infoClosed && infoLive && infoEscClosed, `closedByDefault=${infoClosed}, live=${infoLive}, escClosed=${infoEscClosed}`);
  check("Switch to the roundabout", switched && (await page.evaluate("window.__mark")) === 1 && page.url().includes(`variante=${IDEA}`), `no reload, clock ${before} -> ${after} s, address carries the variant`);
  check("Clock kept", after - before < 20 && after >= before, `${(after - before).toFixed(1)} s later`);
  await page.waitForTimeout(1500);
  const fps2 = await game<number>(page, "g.fps()");
  await shot(page, px("2_kreisverkehr"));
  check("Frame rate", Math.min(fps, fps2) >= 30, `${fps.toFixed(0)} per second today, ${fps2.toFixed(0)} with the roundabout (headless, this Mac)`);

  // compare with today, move the divider
  await page.click("#btn-compare");
  const both = await until(page, "g.comparing()", 15000);
  const box = (await page.locator("#grip").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(width * 0.62, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  const at = Number(await page.locator("#grip").getAttribute("aria-valuenow"));
  check("Compare with today", both && Math.abs(at - 62) <= 2, `both states side by side, divider at ${at} %`);
  await page.waitForTimeout(1200);
  const fps3 = await game<number>(page, "g.fps()");
  await shot(page, px("3_vergleich"));
  check("Frame rate while comparing", fps3 >= 30, `${fps3.toFixed(0)} per second`);
  await page.click("#btn-compare");

  // a child's eye level in both states
  await page.click("#btn-run");
  await page.click("#btn-child");
  await page.waitForTimeout(300);
  await until(page, "!g.busy()", 8000);
  const n1 = await waitingChildren(page, 1015.8, 612.5);
  await shot(page, px("4_kinderhoehe_kreisverkehr"));

  // an idea that is not simulated: words only, picture and figures stay
  if (UNSIMULATED) {
    await page.click(`#bar button[data-id="${UNSIMULATED.id}"]`);
    const idea = (await page.textContent("#idea")) ?? "";
    check(`${UNSIMULATED.label} shows words only`, (await page.locator("#idea").isVisible()) && idea.includes("💡 Idee") && (await game<string>(page, "g.scenario()")) === IDEA, "marked as an idea, no figures, no 3D state");
    await shot(page, px("5_idee_ohne_simulation"));
    await page.click("#idea-close");
  }

  // and back
  await page.click(`#bar button[data-id="${TODAY}"]`);
  const back = await until(page, `g.scenario() === "${TODAY}" && !g.busy()`, 30000);
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  const n2 = await waitingChildren(page, 967.5, 607.5);
  await shot(page, px("6_kinderhoehe_heute"));
  check("Children wait in the eye-level view", n1 > 1 && n2 > 1, `${n1} with the roundabout, ${n2} today`);
  check("Switch back to today", back && (await page.evaluate("window.__mark")) === 1, "no reload");
  await page.click("#btn-overview");
  await page.click(`#bar button[data-id="${IDEA}"]`);
  await until(page, `g.scenario() === "${IDEA}" && !g.busy()`, 30000);

  // text sections
  await page.click('#bar button.own');
  await page.waitForFunction(() => Math.abs(document.getElementById("ideen")!.getBoundingClientRect().top) < 120, null, { timeout: 6000 }).catch(() => undefined);
  const top = await page.evaluate(() => document.getElementById("ideen")!.getBoundingClientRect().top);
  check("+ Ihre Idee leads to the ideas", Math.abs(top) < 120, `section ${Math.round(top)} px from the top`);
  const order = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("section.page")].filter((s) => !s.hidden).map((s) => s.id).join(" "));
  check("Problems first, figures last or not at all", order === `probleme loesungen stadtstrasse ideen daten${(await game<boolean>(page, "g.figures()")) ? " zahlen" : ""}`, order);
  for (const id of order.split(" ")) {
    await page.evaluate((i) => document.getElementById(i)!.scrollIntoView({ behavior: "instant" }), id);
    await page.waitForTimeout(150);
    await page.locator(`#${id}`).screenshot({ path: join(outDir, px(`7_${id}`)) });
    shots.push(`screenshots/${px(`7_${id}`)}`);
  }
  // the cards lead to the place or state they speak of; they start from the roundabout
  const cardsOf = (q: string, key: string) => page.locator(q).evaluateAll((all, k) => all.map((b) => (b as HTMLElement).dataset[k]!), key);
  const views = await cardsOf("#problems [data-view]", "view");
  for (const [i, v] of views.entries()) {
    await page.locator("#problems [data-view]").nth(i).click();
    const there = await until(page, `g.scenario() === "${TODAY}" && g.view() === "${v}" && !g.busy() && scrollY < 5`, 30000);
    check(`Problem ${i + 1} shows its place today`, there && (await chosen(TODAY)) === "true", `view ${v}`);
    await shot(page, px(`8_problem_${i + 1}`));
  }
  const shows = await cardsOf("#own-ideas [data-show]", "show");
  for (const id of shows) {
    await page.locator(`#own-ideas [data-show="${id}"]`).click();
    const there = await until(page, `g.scenario() === "${id}" && !g.busy() && scrollY < 5`, 30000);
    check(`Idea card shows ${id}`, there && page.url().includes(`variante=${id}`), "3D view and address follow");
  }
  check("Six problems, ideas with a 3D state have a button", views.length === 6 && shows.length === EXPECTED_SHOWS, `${views.length} problems, ${shows.length} buttons`);
  await page.click(`#bar button[data-id="${IDEA}"]`);
  await until(page, `g.scenario() === "${IDEA}" && !g.busy()`, 30000);
  const whole = (await page.textContent("main")) ?? "";
  check("Says Grünphase", !/[Ee]igenes Grün|Grünzeit|haben (auch |gleichzeitig )?Grün\b/.test(whole), "old wording not found");
  if (!(await game<boolean>(page, "g.figures()"))) {
    check("No figures section while they are computed", !(await page.locator("#zahlen").isVisible()) && (await page.locator(".fig, .trade").count()) === 0, "hidden");
  } else {
  // every figure on the cards comes from SUMO's result file
  const wrong = await page.evaluate(async (v) => {
    const f = await (await fetch(`data/${v}/figures.json`)).json();
    return [...document.querySelectorAll<HTMLElement>(".fig[data-key]")].filter((c) => {
      const shown = c.querySelector(".num.idea b")!.firstChild!.textContent;
      return shown !== f.values[c.dataset.key!].mean.toLocaleString("de-AT", { maximumFractionDigits: 0 });
    }).length;
  }, IDEA);
  const cards = await page.locator(".fig").count();
  const text = (await page.textContent("#zahlen")) ?? "";
  check("Police zebra in words, without a figure", (await page.locator(".fig.words").count()) === 1 && (await page.locator(".fig.words .num").count()) === 0, "one card, no number");
  check("Figures equal SUMO's results", wrong === 0 && cards === 9 && !/zu nahe|viel sicherer/.test(text), `${cards} cards, ${wrong} differ`);
  }
  const meta = await page.evaluate(async () => (await (await fetch("data/scenarios.json")).json()) as { contact: string; contactName?: string; issuesUrl?: string });
  const bodyText = (await page.textContent("body")) ?? "";
  const cleanPrivacy = !meta.contact && !meta.contactName && !/Wiesner|thomaswiesner/i.test(bodyText);
  const contactBtnVisible = (await page.locator("#contact").isVisible()) && !(await page.locator("#contact-line").isVisible());
  await page.click("#contact");
  const modalVisible = await page.locator("#submit-modal").isVisible();
  const modalText = (await page.textContent("#submit-modal")) ?? "";
  const modalHasContent =
    modalText.includes("Idee oder Daten einreichen") &&
    (meta.issuesUrl ? modalText.includes("Auf GitHub einreichen") : modalText.includes("In Vorbereitung"));
  await shot(page, px("7_submit_modal"));
  await page.keyboard.press("Escape");
  const modalClosed = !(await page.locator("#submit-modal").isVisible());
  check(
    "Submission modal opens, shows GitHub notice, closes on Escape, and exposes no personal email/name",
    cleanPrivacy && contactBtnVisible && modalVisible && modalHasContent && modalClosed,
    `privacy=${cleanPrivacy}, open=${modalVisible}, content=${modalHasContent}, closed=${modalClosed}`,
  );
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check("Nothing sticks out sideways", wide <= 0, `${wide} px`);
  const foreign = requests.filter((r) => !r.startsWith(new URL(url).origin) && !r.startsWith("data:") && !r.startsWith("blob:"));
  check("No calls to other servers", foreign.length === 0, foreign[0] ?? "none");
  check("No page errors", errors.length === 0, errors.slice(0, 3).join(" | ") || "none");
  await page.context().close();
}

/** the second row: what happens to the crossing on Biberhaufenweg, with its price */
async function addons(browser: Browser, name: string, width: number, height: number): Promise<void> {
  where = `${name}, zweite Reihe`;
  const { page, errors } = await open(browser, width, height, "", true);
  const row = () => page.locator("#addon button").allTextContents();
  const pressed = (bar: string) => page.locator(`${bar} button[aria-pressed="true"]`).getAttribute("data-id");
  check("Today has no second row (pure baseline)", !(await page.locator("#addon").isVisible()), "hidden");
  await page.click(`#bar button[data-id="${SIGNAL}"]`);
  await until(page, `g.scenario() === "${SIGNAL}" && !g.busy()`, 30000);
  check("Neue Ampelschaltung offers three choices", (await row()).join("|") === "Eigene Kinder-Grünphase|+ Ampel Biberhaufenweg Süd|+ Ampel Biberhaufenweg Nord", (await row()).join(", "));
  await page.click(`#bar button[data-id="${IDEA}"]`);
  await until(page, `g.scenario() === "${IDEA}" && !g.busy()`, 30000);
  check("Roundabout offers four choices", (await row()).join("|") === "Mit Polizei|Ohne Schutzweg|Ampel mit breiter Mittelinsel|Ampel Biberhaufenweg Nord", (await row()).join(", "));
  check("No price box for the main idea", (await page.locator(".trade").count()) === 0, "none");
  for (const id of ADDONS) {
    const base = id.startsWith("today_eigenes_gruen") ? SIGNAL : IDEA;
    if ((await pressed("#bar")) !== base) {
      await page.click(`#bar button[data-id="${base}"]`);
      await until(page, `g.scenario() === "${base}" && !g.busy()`, 30000);
    }
    const clock = await game<number>(page, "g.time()");
    await page.click(`#addon button[data-id="${id}"]`);
    const there = await until(page, `g.scenario() === "${id}" && !g.busy()`, 30000);
    const later = (await game<number>(page, "g.time()")) - clock;
    check(`${id}: 3D view changes, main idea stays marked`, there && (await pressed("#bar")) === base && (await pressed("#addon")) === id && page.url().includes(`variante=${id}`), `clock ${later.toFixed(1)} s later`);
    let scenes: string[] = []; // the next frame switches the scenes
    for (let i = 0; i < 40 && scenes.join() !== id; i++) {
      if (i) await page.waitForTimeout(50);
      scenes = await game<string[]>(page, "await g.scenes()");
    }
    check(`${id}: only this state is drawn`, scenes.join() === id, scenes.join(", "));
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    const hits = await page.evaluate(() => {
      const [tools, bar, addon, title] = ["#tools", "#bar", "#addon", "#title"].map((q) => document.querySelector(q)!.getBoundingClientRect());
      const pairs = [[tools, bar], [tools, addon], [title, bar]];
      return pairs.filter(([a, b]) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).length + (addon.bottom > innerHeight ? 1 : 0);
    });
    check(`${id}: nothing covers the buttons`, hits === 0, `${hits} overlaps`);
    await shot(page, `${name}_9_${id}.png`);
    if (!(await game<boolean>(page, "g.figures()"))) continue;
    await page.waitForFunction((v) => document.querySelector(".trade") && document.getElementById("zahlen")!.textContent!.includes(v), id.includes("ohne") ? "Ohne Schutzweg" : "Ampel", { timeout: 10000 });
    const bad = await page.evaluate(async (v) => {
      const f = await (await fetch(`data/${v}/figures.json`)).json();
      return [...document.querySelectorAll<HTMLElement>(".fig[data-key]")].filter((c) => c.querySelector(".num.idea b")!.firstChild!.textContent !== f.values[c.dataset.key!].mean.toLocaleString("de-AT", { maximumFractionDigits: 0 })).length;
    }, id);
    const gain = await page.locator(".trade .gain li").count();
    const price = await page.locator(".trade .price li").allTextContents();
    const same = await page.evaluate(() => {
      const [a, b] = [".trade .gain", ".trade .price"].map((q) => getComputedStyle(document.querySelector(q + " h4")!).fontSize);
      return a === b;
    });
    check(`${id}: price beside the gain, same size`, gain > 0 && price.length > 1 && same && price.some((x) => x.includes("beim Schutzweg wohnen")) && price.some((x) => x.includes("Nebenstraßen")) === (base === IDEA), `${gain} better, ${price.length} worse or open`);
    check(`${id}: figures equal SUMO's results`, bad === 0, `${bad} differ`);
    await page.locator("#zahlen").screenshot({ path: join(outDir, `${name}_9_${id}_zahlen.png`) });
  }
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check("Nothing sticks out sideways", wide <= 0, `${wide} px`);
  if (UNSIMULATED) {
    await page.click(`#bar button[data-id="${UNSIMULATED.id}"]`);
    check("No second row for an idea that is not simulated", !(await page.locator("#addon").isVisible()), "hidden");
  }
  check("No page errors", errors.length === 0, errors.slice(0, 3).join(" | ") || "none");
  await page.context().close();
}

/** a child's eye level on a phone: the children and the crossing lie between the title and the buttons, in every state */
async function childOnPhone(browser: Browser, width: number, height: number): Promise<void> {
  where = `Handy ${width} px, Kinderhöhe`;
  for (const id of [TODAY, IDEA, ...ADDONS]) {
    const today = id.startsWith("today");
    const { page, errors } = await open(browser, width, height, `?variante=${id}`, true);
    await page.click("#btn-child");
    await page.click("#btn-run");
    const start = await game<number>(page, "g.time()");
    // today: the turning cars cross the zebra at the first point; roundabout: both ends of the crossing
    const places = today ? [[973, 602.8]] : [[1014.9, 605.2], [1016.2, 611.5]];
    const [x, y, r] = today ? [972, 603.4, 6.5] : [1015.5, 611, 4];
    const seen: string[] = [];
    let ok = true;
    for (const t of today ? [start, start + 10, start + 20] : [1900, 1912]) {
      await game(page, `g.seek(${t})`);
      const young = await game<[number, number][]>(page, `g.youngNear(${x}, ${y}, ${r})`);
      const points = [...young.flatMap(([a, b]) => [[a, b, 0], [a, b, 1.3]]), ...places.map(([a, b]) => [a, b, 0])];
      const at = await game<([number, number] | null)[]>(page, `${JSON.stringify(points)}.map((p) => g.screen(p[0], p[1], p[2]))`);
      const [top, low] = await page.evaluate(() => [document.querySelector("#title")!.getBoundingClientRect().bottom, Math.min(...["#tools", "#bar"].map((q) => document.querySelector(q)!.getBoundingClientRect().top))]);
      const out = at.filter((p) => !p || p[0] < 10 || p[0] > width - 10 || p[1] < top || p[1] > low).length;
      ok &&= young.length > 1 && out === 0;
      seen.push(`${young.length} young people, ${out} points outside`);
    }
    check(`${id}: children and crossing in view`, ok, seen.join("; "));
    check(`${id}: no page errors`, errors.length === 0, errors[0] ?? "none");
    await page.context().close();
  }
}

/** what the traffic itself has to show, in every simulated state (paused, moved by the clock) */
async function traffic(browser: Browser, variant: string, label: string): Promise<void> {
  where = label;
  const { page, errors } = await open(browser, 1440, 900, `?variante=${variant}&pause`);
  check("Direct link opens the variant", (await game<string>(page, "g.scenario()")) === variant, `?variante=${variant}`);
  let bus = "";
  let young = 0;
  const crossing = variant.startsWith("today") ? [994.6, 607.6, 8] : [1015.5, 608.3, 4];
  for (let t = 1800; t <= 2990; t += 10) {
    await game(page, `g.seek(${t})`);
    bus ||= (await game<string[]>(page, "g.stoppedAtStops()")).find((x) => x.endsWith("_5702")) ?? "";
    young = Math.max(young, (await game<[number, number][]>(page, `g.youngNear(${crossing})`)).length);
  }
  check("Buses stop at Asperner Heldenplatz (5702)", bus !== "", bus.split("@")[0] || "none seen");
  check("Children cross at Siegesplatz", young > 0, `up to ${young} at once`);
  const se = await game<{ green: number; yellow: number; red: number; unwarned: number }>(page, "g.signalEntries()");
  check("Cars stop at red and go at green", se.green > 50 && se.red === 0, `${se.green} entries on green, ${se.yellow} on yellow, ${se.red} on red, ${se.unwarned} too close to stop at the officer's signal (no yellow)`);
  check("Nobody stuck until 08:00", (await game<number>(page, "g.stuck()")) === 0, `${await game<number>(page, "g.stuck()")} vehicles stood over 5 minutes`);

  if (variant === TODAY) {
    // clock readout stays synced & jitter-free across 07:40..07:58
    await game(page, "g.seek(1800)");
    const c1 = await page.evaluate(() => {
      const r = document.getElementById("clock")!.getBoundingClientRect();
      return { t: document.getElementById("clock")!.textContent, d: document.getElementById("details-clock")!.textContent, x: r.x, w: r.width };
    });
    await game(page, "g.seek(2880)");
    const c2 = await page.evaluate(() => {
      const r = document.getElementById("clock")!.getBoundingClientRect();
      return { t: document.getElementById("clock")!.textContent, d: document.getElementById("details-clock")!.textContent, x: r.x, w: r.width };
    });
    check(
      "Live clock updates without horizontal jitter",
      c1.t === "07:40" && c2.t === "07:58" && c2.d === "07:58" && Math.abs(c1.x - c2.x) < 0.01 && Math.abs(c1.w - c2.w) < 0.01,
      `${c1.t}->${c2.t}, dx=${(c2.x - c1.x).toFixed(2)}px, dw=${(c2.w - c1.w).toFixed(2)}px`,
    );
    // workshop: lengthen the main green by 10 s, applied from the next cycle
    await game(page, "g.seek(1800)");
    await page.click("#btn-workshop");
    const m = await game<Main>(page, "g.main()");
    const k = m.durations.indexOf(Math.max(...m.durations));
    await page.fill(`#sig-table input[data-phase="${k}"]`, String(m.durations[k] + 10));
    await page.click("#btn-apply");
    await until(page, "g.main().pending !== null", 5000);
    const t = await game<number>(page, "g.time()");
    await game(page, `g.seek(${Math.ceil(t + 2 * m.durations.reduce((a, b) => a + b, 10) + 5)})`);
    const a = await game<Main>(page, "g.main()");
    const run = a.log.filter((e) => e.phase === k && e.cycle > m.cycle);
    check("Details: longer green from the next cycle", run.length > 0 && Math.abs(run[0].duration - m.durations[k] - 10) < 1e-6, `phase ${k + 1}: ${m.durations[k]} s, then ${run[0]?.duration} s`);
    // season toggle inside Details: Sommermorgen -> Wintermorgen (Dez.) -> Sommermorgen
    await page.click("#btn-season-winter");
    const winOn = (await game<string>(page, "g.season()")) === "winter";
    await page.click("#btn-season-summer");
    const sumBack = (await game<string>(page, "g.season()")) === "summer";
    check("Details: season toggle switches Sommer <-> Winter cleanly", winOn && sumBack, `winter=${winOn}, back=${sumBack}`);
    await shot(page, "laptop_8_werkstatt.png");
  }
  // the morning starts again at 08:00
  await game(page, "g.seek(2998)");
  if (variant === TODAY) await page.click("#btn-close-workshop");
  await page.click("#btn-run");
  const again = await until(page, "g.time() >= 1800 && g.time() < 2000", 20000);
  check("Starts again after 08:00", again, `clock ${await game<string>(page, "g.clock()")}`);
  check("No page errors", errors.length === 0, errors.slice(0, 3).join(" | ") || "none");
  await page.context().close();
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  const args = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"];
  const browser = await chromium.launch({ args }).catch(() => {
    const exe = process.env.CHROMIUM_PATH ?? [...cachedShells(), "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((f) => existsSync(f));
    if (!exe) throw new Error("No Chromium found: run `npx playwright install chromium` or set CHROMIUM_PATH");
    console.log(`      using ${exe}`);
    return chromium.launch({ args, executablePath: exe });
  });
  await path(browser, "laptop", 1440, 900);
  await path(browser, "handy", 390, 844);
  await addons(browser, "laptop", 1440, 900);
  await addons(browser, "handy", 390, 844);
  await childOnPhone(browser, 390, 844);
  await childOnPhone(browser, 430, 932);
  await traffic(browser, TODAY, "Heute");
  await traffic(browser, IDEA, "Kreisverkehr");
  for (const id of ADDONS) await traffic(browser, id, id);
  where = "weniger Bewegung";
  const { page } = await open(browser, 1440, 900, "", true);
  check("Reduced motion: no camera flight", !(await game<boolean>(page, "g.busy()")), "camera stands at once");
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  writeFileSync(join(outDir, "clickpath.json"), JSON.stringify({ when: new Date().toISOString(), results, screenshots: shots }, null, 1));
  console.log(failed.length ? `\n${failed.length} step(s) failed` : `\nclick path passed (${results.length} steps)`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
