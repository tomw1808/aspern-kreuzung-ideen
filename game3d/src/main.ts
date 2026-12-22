// The page: stage, scenario bar, transitions, camera, clock and the text sections.

import { BenchmarkView, formatScenarioSummary, renderScenarioSummaryHtml, type BenchmarkRow } from "./benchmark";
import { SHOW_FIGURES, showContent } from "./content";
import { showFigures, showFiguresPending, type FiguresJson } from "./figures";
import { Runtime } from "./runtime";
import { baseOf, choices, fromAddress, getJson, mainRow, reference, type Scenario, type ScenarioList, type View } from "./scenarios";
import { SignalPanel } from "./ui/panel";
import { scenarioIconHtml } from "./ui/icons";
import { bindDivider, bindWorkshop } from "./ui/workshop";
import type { CityJson } from "./world/buildings";
import { parseHeatmapJson, type HeatmapJson } from "./world/heatmap";
import type { Season } from "./world/season";
import { Stage, type Pose } from "./world/stage";

const HEATMAP_POSE: Pose = {
  pos: [1065, 345, 310],
  at: [985, 610, 0],
  narrowPos: [1065, 290, 390],
  narrow: [985, 610, 0],
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const started = performance.now();

const LOADING_FLAVORS = [
  "Bäume am Siegesplatz werden gepflanzt …",
  "Bus 26A & 92A fahren los …",
  "Schultaschen werden gepackt …",
  "Ampeln am Asperner Heldenplatz werden geschaltet …",
  "Löwe von Aspern wird poliert …",
];

let stopLoadingTimer: (() => void) | null = null;

function createBootLoader() {
  const stepEl = document.getElementById("loading-step");
  const barEl = document.getElementById("loading-bar");
  const flavorEl = document.getElementById("loading-flavor");
  let pct = 10;
  let ceiling = 26;
  let flavorIdx = 0;
  let waitTimer: number | null = null;
  let tickTimer: number | null = null;

  const paint = (p: number) => {
    pct = Math.max(pct, Math.min(100, p));
    if (barEl) barEl.style.width = `${pct}%`;
  };
  const clear = () => {
    if (waitTimer !== null) {
      window.clearTimeout(waitTimer);
      waitTimer = null;
    }
    if (tickTimer !== null) {
      window.clearInterval(tickTimer);
      tickTimer = null;
    }
  };
  const arm = () => {
    clear();
    waitTimer = window.setTimeout(() => {
      const nudge = () => {
        if (pct < ceiling) paint(Math.min(ceiling, pct + 2));
        if (flavorEl) {
          flavorEl.textContent = LOADING_FLAVORS[flavorIdx % LOADING_FLAVORS.length];
          flavorIdx++;
        }
      };
      nudge();
      tickTimer = window.setInterval(nudge, 1300);
    }, 1100);
  };
  stopLoadingTimer = clear;
  arm();

  return {
    step(nextPct: number, nextCeiling: number, text: string) {
      ceiling = nextCeiling;
      paint(nextPct);
      if (stepEl) stepEl.textContent = text;
      arm();
    },
    finish() {
      clear();
      paint(100);
      if (stepEl) stepEl.textContent = "Los geht’s!";
      if (flavorEl) flavorEl.textContent = "";
      const root = document.getElementById("loading");
      if (root) {
        root.classList.add("done");
        window.setTimeout(() => root.remove(), 750);
      }
    },
  };
}

function clockString(beginClock: number, t: number, seconds = false): string {
  const s = Math.floor(beginClock + t);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(Math.floor(s / 3600) % 24)}:${two(Math.floor(s / 60) % 60)}${seconds ? `:${two(s % 60)}` : ""}`;
}
const toSeconds = (hhmm: string) => Number(hhmm.slice(0, 2)) * 3600 + Number(hhmm.slice(3, 5)) * 60;

async function main(): Promise<void> {
  const loader = createBootLoader();
  const dataRoot = new URL("data/", document.baseURI).href;
  const [list, city] = await Promise.all([getJson<ScenarioList>(`${dataRoot}scenarios.json`), getJson<CityJson>(`${dataRoot}city.json`)]);
  loader.step(30, 51, "Volksschule, Kirche & Häuser werden aufgebaut …");
  const today = reference(list);
  const params = new URLSearchParams(location.search);
  const stage = new Stage($("view"), list.origin);
  stage.addCity(city);
  stage.label("Volksschule Aspern", 976, 552, 11.5, undefined, true);
  stage.label("Löwe von Aspern", 952.4, 622.4, 4.2, undefined, true);
  stage.label("Pfarrkirche Aspern", 939, 631, 31);
  // neighborhood street names shown only in zoomed-out Verkehrskarte mode
  stage.label("Asperner Heldenplatz", 980, 603, 18, undefined, false, true);
  stage.label("Siegesplatz", 1110, 586, 12, undefined, false, true);
  stage.label("Aspernstraße", 912, 730, 12, undefined, false, true);
  stage.label("Biberhaufenweg", 956, 525, 12, undefined, false, true);
  stage.label("Langobardenstraße", 825, 482, 12, undefined, false, true);
  stage.label("Benjowskigasse", 862, 626, 12, undefined, false, true);
  stage.label("Haberlandtgasse", 1096, 694, 12, undefined, false, true);

  // ---- scenarios at work (LRU cache of at most 3 loaded runtimes to bound GPU VRAM & worker RAM)
  const MAX_LOADED = 3;
  const loaded = new Map<string, Promise<Runtime>>();
  let active: Runtime;
  let other: Runtime | null = null; // drawn beside the active one: left of the divider
  const evictOldest = (protectId?: string): void => {
    if (loaded.size <= MAX_LOADED) return;
    for (const [id, p] of loaded) {
      if (loaded.size <= MAX_LOADED) break;
      if (id === protectId || id === active?.scenario.id || id === other?.scenario.id) continue;
      loaded.delete(id);
      void p.then((rt) => rt.dispose()).catch(() => {});
    }
  };
  const ensure = (s: Scenario): Promise<Runtime> => {
    let r = loaded.get(s.id);
    if (r) {
      // refresh LRU recency
      loaded.delete(s.id);
      loaded.set(s.id, r);
      return r;
    }
    r = Runtime.load(s, stage, city, dataRoot);
    loaded.set(s.id, r);
    r.then(() => evictOldest(s.id)).catch(() => {
      if (loaded.get(s.id) === r) loaded.delete(s.id);
    });
    return r;
  };
  let split = 0.5;
  let wipe: { t0: number; done: () => void } | null = null;
  let comparing = false;
  let running = true;
  let speed = 1;
  let cam: View = "overview";
  let chosen: Scenario;

  const poseOf = (s: Scenario, k: View) =>
    k === "heatmap" ? HEATMAP_POSE : (s.cameras?.[k] ?? baseOf(list, s).cameras?.[k] ?? today.cameras![k]!);
  const first = fromAddress(list, location.search);
  const start = first.status === "simulated" ? first : today;
  loader.step(55, 78, "Straßennetz, Ampeln & Bäume werden gesetzt …");
  active = await ensure(start);
  const begin = active.measure.beginClock;
  const t0 = toSeconds(list.from) - begin;
  const t1 = toSeconds(list.to) - begin;

  // ---- clock & transport
  const runBtn = $<HTMLButtonElement>("btn-run");
  let syncTransport: (r: boolean, s: number) => void = (r) => {
    runBtn.classList.toggle("paused", !r);
    runBtn.setAttribute("aria-pressed", String(!r));
    runBtn.setAttribute("aria-label", r ? "Pause" : "Abspielen");
  };
  const setRunning = (on: boolean) => {
    running = on;
    active.run(on);
    other?.run(on);
    syncTransport(running, speed);
  };
  runBtn.addEventListener("click", () => setRunning(!running));
  const syncClock = () => {
    const t = clockString(begin, active.time);
    const el = $("clock");
    if (el.textContent !== t) el.textContent = t;
    const dEl = $("details-clock");
    if (dEl.textContent !== t) dEl.textContent = t;
  };
  let restarting = false;
  const onFrame = async () => {
    syncClock();
    $("st-running").textContent = String(active.counts.running);
    $("st-arrived").textContent = String(active.counts.arrived);
    $("st-stuck").textContent = String(active.counts.stuck);
    if (active.main && panelFor === active) panel?.update(active.main, active.time);
    if (running && !restarting && active.time >= t1) {
      restarting = true; // the morning starts again
      await Promise.all([active.seek(t0), other?.seek(t0)]);
      restarting = false;
    } else if (other && running && !restarting && Math.abs(other.time - active.time) > 2) {
      const behind = other.time < active.time ? other : active;
      void behind.seek(Math.max(other.time, active.time));
    }
  };

  // ---- signal panel of the main junction (rebuilt whenever switching to another signalised main junction)
  let panel: SignalPanel | null = null;
  let panelFor: Runtime | null = null;
  const usePanel = (r: Runtime) => {
    const tls = r.net.tls.find((t) => t.id === r.measure.mainJunction);
    $("signals").hidden = !tls;
    if (!tls) return;
    panelFor = r;
    const onApply = (d: number[]) => panelFor!.send({ type: "setDurations", tl: tls.id, durations: d });
    if (!panel) panel = new SignalPanel(tls, (t) => clockString(begin, t, true), onApply);
    else panel.setProgram(tls, onApply);
  };

  // ---- lazy 5-seed SUMO heatmap loader (never fetched on initial page load)
  const heatmaps = new Map<string, Promise<HeatmapJson | null>>();
  const heatmapOf = (s: Scenario): Promise<HeatmapJson | null> => {
    if (s.status !== "simulated" || !s.data) return Promise.resolve(null);
    let p = heatmaps.get(s.id);
    if (!p) {
      p = getJson<unknown>(`${dataRoot}${s.data}/heatmap.json`)
        .then((raw) => parseHeatmapJson(raw))
        .catch(() => null);
      heatmaps.set(s.id, p);
    }
    return p;
  };
  const updateHeatmapLegend = (alpha: number) => {
    const leg = $("heatmap-legend");
    const show = alpha > 0.15;
    leg.hidden = !show;
    if (!show) return;
    leg.style.opacity = String(Math.min(1, (alpha - 0.15) / 0.35));
    const meta = active.view.heatmap.meta;
    $("hm-source").textContent = meta
      ? `${meta.seeds} Simulationsläufe, ${meta.window[0]}–${meta.window[1]}`
      : "Live-Vorschau";
  };
  const ensureHeatmap = async (r: Runtime, morphFrom?: Map<string, [number, number, number]> | null): Promise<void> => {
    if (r.view.heatmap.loaded) {
      if (morphFrom) r.view.heatmap.morphFromColors(morphFrom);
      updateHeatmapLegend(stage.heatmapAlpha);
      return;
    }
    const data = await heatmapOf(r.scenario);
    if (data) r.view.heatmap.setData(data, morphFrom);
    updateHeatmapLegend(stage.heatmapAlpha);
  };
  const syncViewButtons = (alpha = stage.heatmapAlpha) => {
    const inMap = cam === "heatmap" || alpha > 0.35;
    $("btn-overview").setAttribute("aria-pressed", String(!inMap && cam === "overview"));
    $("btn-child").setAttribute("aria-pressed", String(!inMap && cam === "child"));
    $("btn-heatmap").setAttribute("aria-pressed", String(inMap));
  };
  stage.onHeatmapAlpha = (alpha) => {
    updateHeatmapLegend(alpha);
    syncViewButtons(alpha);
    if (alpha > 0.02) {
      void ensureHeatmap(active);
      if (other) void ensureHeatmap(other);
    }
  };

  // ---- figures & benchmark comparison
  const figs = new Map<string, Promise<FiguresJson | null>>();
  const figuresOf = (s: Scenario) => {
    if (s.figures === false) return Promise.resolve(null);
    let f = figs.get(s.id);
    if (!f) figs.set(s.id, (f = getJson<FiguresJson>(`${dataRoot}${s.data}/figures.json`)));
    return f;
  };
  $("zahlen").hidden = !SHOW_FIGURES;
  const figsById = new Map<string, FiguresJson>();
  const TWO_LINE_LABELS: Record<string, [string, string]> = {
    today_eigenes_gruen_school_rush: ["Neue", "Ampelschaltung"],
    k4a_kreisverkehr_school_rush: ["Kleiner", "Kreisverkehr"],
    k4b_semi_turbo_school_rush: ["Turbo-", "Kreisverkehr"],
    k2d_dorfplatz_school_rush: ["Dorfplatz", "Aspern"],
  };
  const renderMainButtonLabel = (s: Scenario): string => {
    const ico = scenarioIconHtml(s.id);
    if (s === today) return `<span class="pill-in">${ico}<span class="pill-txt"><small>Ausgangslage</small><span class="lbl">${s.label}</span></span></span>`;
    if (s.status === "idea") return `<small>${["💡 Idee", s.state].filter(Boolean).join(" · ")}</small><span class="lbl">${s.label}</span>`;
    const pair = TWO_LINE_LABELS[s.id];
    const body = pair ? `<span class="lbl two"><span>${pair[0]}</span><span>${pair[1]}</span></span>` : `<span class="lbl">${s.label}</span>`;
    return `<span class="pill-in">${ico}${body}</span>`;
  };
  const infoPop = $("info-pop");
  const infoBtn = $<HTMLButtonElement>("btn-info");
  let infoOpen = false;
  const renderInfoPop = async (current: Scenario): Promise<void> => {
    if (!infoOpen) return;
    if (current.status !== "simulated" || current.figures === false) {
      infoPop.textContent = current.sentence;
      return;
    }
    let todayFig = figsById.get(today.id) ?? null;
    let ownFig = figsById.get(current.id) ?? null;
    if (!todayFig || !ownFig) {
      const [tf, of_] = await Promise.all([figuresOf(today).catch(() => null), figuresOf(current).catch(() => null)]);
      if (tf) figsById.set(today.id, tf);
      if (of_) figsById.set(current.id, of_);
      todayFig = tf;
      ownFig = of_;
    }
    if (!infoOpen || current !== chosen) return;
    if (!todayFig || !ownFig) {
      infoPop.textContent = current.sentence;
      return;
    }
    infoPop.innerHTML = renderScenarioSummaryHtml(todayFig, ownFig, current === today);
  };
  const setInfoOpen = (open: boolean) => {
    infoOpen = open;
    infoPop.hidden = !open;
    infoBtn.setAttribute("aria-expanded", String(open));
    if (open) void renderInfoPop(chosen);
  };
  infoBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    setInfoOpen(!infoOpen);
  });
  document.addEventListener("pointerdown", (ev) => {
    if (!infoOpen) return;
    const t = ev.target as Node | null;
    if (!t) return;
    if (infoPop.contains(t) || infoBtn.contains(t) || $("bar").contains(t) || $("addon").contains(t)) return;
    setInfoOpen(false);
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && infoOpen) setInfoOpen(false);
  });
  const refreshButtonSummaries = (current: Scenario) => {
    const todayFig = figsById.get(today.id);
    for (const [id, b] of buttons) {
      const s = list.scenarios.find((x) => x.id === id);
      if (!s) continue;
      const ownFig = figsById.get(s.id);
      b.title = todayFig && ownFig && s.status === "simulated" ? formatScenarioSummary(todayFig, ownFig, s === today) : s.sentence;
    }
    for (const [id, b] of addonButtons) {
      const c = list.scenarios.find((x) => x.id === id);
      if (!c) continue;
      const candFig = figsById.get(c.id);
      b.title = todayFig && candFig ? formatScenarioSummary(todayFig, candFig, c === today) : c.sentence;
    }
    if (infoOpen) void renderInfoPop(current);
  };
  const benchmarkEl = $("benchmark");
  let benchmark: BenchmarkView | null = null;
  const figuresFor = async (s: Scenario): Promise<void> => {
    if (!SHOW_FIGURES) return;
    if (s.figures === false) {
      if (s === active.scenario || s === start) showFiguresPending(s);
      return;
    }
    const base = baseOf(list, s);
    const [a, b, c] = await Promise.all([figuresOf(today), figuresOf(s), figuresOf(base)]);
    if (!a || !b || !c) {
      if (s === active.scenario || s === start) showFiguresPending(s);
      return;
    }
    if (s === active.scenario || s === start) showFigures(a, s === today ? null : b, s, base === s ? null : { figures: c, scenario: base, today: base === today });
  };

  // ---- scenario bar
  const bar = $("bar");
  const buttons = new Map<string, HTMLButtonElement>();
  // on a phone the tools stand right above the dock, however many lines its sentence has
  new ResizeObserver(() => $("hero").style.setProperty("--dock", `${$("dock").offsetHeight}px`)).observe($("dock"));
  const addon = $("addon");
  const addonButtons = new Map<string, HTMLButtonElement>();
  /** second row: what happens to the police zebra, only combinations that were simulated */
  const showChoices = (s: Scenario) => {
    const row = s.status === "simulated" ? choices(list, s) : [];
    addon.hidden = !row.length;
    if (row.length && !addonButtons.has(s.id)) {
      addonButtons.clear();
      const groupLabel = baseOf(list, s).addonGroupLabel ?? "Dazu: Schutzweg Biberhaufenweg";
      addon.innerHTML = `<span>${groupLabel}</span><div></div>`;
      for (const c of row) {
        const b = document.createElement("button");
        b.dataset.id = c.id;
        b.textContent = c.choice ?? c.label;
        b.addEventListener("click", () => void choose(c, c.focusView ?? "zebra"));
        addon.lastElementChild!.appendChild(b);
        addonButtons.set(c.id, b);
      }
    }
    for (const [id, b] of addonButtons) b.setAttribute("aria-pressed", String(id === s.id));
    const on = addonButtons.get(s.id);
    const strip = addon.lastElementChild as HTMLElement | null;
    if (on && strip && row.length) strip.scrollTo({ left: on.offsetLeft - strip.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2, behavior: stage.calm ? "auto" : "smooth" });
  };
  const mark = (s: Scenario) => {
    showChoices(s);
    const main = baseOf(list, s).id;
    for (const [id, b] of buttons) b.setAttribute("aria-pressed", String(id === main));
    const b = buttons.get(main);
    if (b) bar.scrollTo({ left: b.offsetLeft - (bar.clientWidth - b.offsetWidth) / 2, behavior: stage.calm ? "auto" : "smooth" });
    $("btn-compare").hidden = s === today || s.status !== "simulated";
    const u = new URL(location.href);
    u.searchParams.set("variante", s.id);
    if (s === today && !new URLSearchParams(location.search).has("variante")) u.searchParams.delete("variante");
    history.replaceState(null, "", u);
    benchmark?.setActive(s.id);
    refreshButtonSummaries(s);
  };
  const showIdea = (s: Scenario | null) => {
    $("idea").hidden = !s;
    if (!s) return;
    $("idea-state").textContent = s.state ?? "💡 Idee";
    $("idea-title").textContent = s.label;
    $("idea-text").textContent = s.sentence;
    $("idea-test").textContent = s.test ?? "";
  };

  const divider = $("divider");
  const place = (x: number) => {
    split = x;
    divider.style.setProperty("--x", `${x * 100}%`);
    $("grip").setAttribute("aria-valuenow", String(Math.round(x * 100)));
  };
  const setCompare = async (on: boolean) => {
    comparing = on;
    $("btn-compare").setAttribute("aria-pressed", String(on));
    if (!on) {
      other?.run(false);
      other = null;
      divider.hidden = true;
      evictOldest();
      return;
    }
    const ref = await ensure(today);
    await ref.seek(active.time);
    if (!comparing) return;
    other = ref;
    ref.onFrame = null;
    ref.send({ type: "speed", speed });
    ref.run(running);
    $("side-left").innerHTML = `${scenarioIconHtml(today.id)}<span>${today.label}</span>`;
    $("side-right").innerHTML = `${scenarioIconHtml(active.scenario.id)}<span>${active.scenario.label}</span>`;
    divider.classList.remove("moving");
    divider.hidden = false;
    place(0.5);
  };
  $("btn-compare").addEventListener("click", () => void setCompare(!comparing));

  let token = 0;
  /** view: where the camera goes, if not where it would stay anyway (second row and the cards below) */
  const choose = async (s: Scenario, view?: View): Promise<void> => {
    const mine = ++token;
    chosen = s;
    mark(s);
    showIdea(s.status === "idea" ? s : null);
    if (s.status === "idea" || s === active.scenario) {
      if (s === active.scenario) {
        void figuresFor(s);
        if (view) setCam(view, 2);
      }
      return;
    }
    if (comparing) await setCompare(false);
    const zoomedOut = cam === "heatmap" || stage.heatmapAlpha > 0.15;
    const prevHeatColors = zoomedOut ? active.view.heatmap.snapshotColors() : null;
    const b = (buttons.get(s.id) ?? addonButtons.get(s.id))!;
    b.classList.add("busy");
    const toast = loaded.has(s.id) ? 0 : window.setTimeout(() => say("Wird geladen …", 0), 250);
    const next = await ensure(s);
    await next.seek(active.time);
    clearTimeout(toast);
    say("", 0);
    b.classList.remove("busy");
    if (mine !== token) return;
    next.send({ type: "speed", speed });
    next.run(running);
    const before = active;
    before.onFrame = null;
    next.onFrame = onFrame;
    const finish = () => {
      if (before !== active) before.run(false);
      other = null;
      wipe = null;
      divider.hidden = true;
      evictOldest();
    };
    active = next;
    if (zoomedOut) {
      void ensureHeatmap(next, prevHeatColors);
    } else if (view) {
      setCam(view, 2);
    } else if (cam !== "overview") {
      setCam(cam === "child" ? "child" : "overview", 1.6);
    }
    usePanel(next);
    void figuresFor(s);
    if (stage.calm || zoomedOut) {
      finish();
      return;
    }
    // the new state is drawn over the old one from right to left
    other = before;
    $("side-left").textContent = before.scenario.label;
    $("side-right").textContent = s.label;
    divider.classList.add("moving");
    place(1);
    divider.hidden = false;
    await new Promise<void>((resolve) => (wipe = { t0: performance.now(), done: resolve }));
    if (mine === token) finish();
  };

  for (const s of mainRow(list)) {
    const b = document.createElement("button");
    b.dataset.id = s.id;
    b.className = s.status === "idea" ? "idea" : "";
    b.innerHTML = renderMainButtonLabel(s);
    b.title = s.sentence;
    b.addEventListener("click", () => void choose(s));
    bar.appendChild(b);
    buttons.set(s.id, b);
  }
  const own = document.createElement("button");
  own.className = "own";
  own.innerHTML = "<small>Mitmachen</small>+ Ihre Idee";
  own.addEventListener("click", () => $("ideen").scrollIntoView());
  bar.appendChild(own);
  $("idea-close").addEventListener("click", () => {
    showIdea(null);
    chosen = active.scenario;
    mark(chosen);
  });

  // ---- divider by mouse, finger or arrow keys
  bindDivider(() => split, place);

  // ---- camera
  const setCam = (k: View, seconds: number) => {
    cam = k;
    syncViewButtons(k === "heatmap" ? 1 : 0);
    $("hero").classList.toggle("low", k === "child");
    if (k === "heatmap") void ensureHeatmap(active);
    stage.fly(poseOf(active.scenario, k), seconds);
  };
  $("btn-overview").addEventListener("click", () => setCam("overview", 2));
  $("btn-child").addEventListener("click", () => setCam("child", 2.6));
  $("btn-heatmap").addEventListener("click", () => setCam("heatmap", 2.2));
  // the cards below: up to the 3D view, at the place or in the state the card speaks of
  const up = (s: Scenario, view: View) => {
    $("hero").scrollIntoView();
    void choose(s, view);
  };
  benchmark = new BenchmarkView(benchmarkEl, (s) => up(s, s.focusView ?? (s.base ? "zebra" : "overview")));
  let hydrated = false;
  const hydrateAllFigures = async (): Promise<void> => {
    if (!SHOW_FIGURES || hydrated) return;
    hydrated = true;
    const simulated = list.scenarios.filter((s) => s.status === "simulated" && s.figures !== false && s.data);
    const loadedFigs = await Promise.all(simulated.map((s) => figuresOf(s).catch(() => null)));
    const todayFig = loadedFigs[simulated.indexOf(today)];
    if (!todayFig) return;
    const rows: BenchmarkRow[] = [];
    for (let i = 0; i < simulated.length; i++) {
      const f = loadedFigs[i];
      if (!f) continue;
      const s = simulated[i];
      figsById.set(s.id, f);
      rows.push({ scenario: s, figures: f, isToday: s === today });
    }
    refreshButtonSummaries(chosen);
    if (rows.length) {
      benchmarkEl.hidden = false;
      benchmark?.setData(rows, todayFig, chosen.id);
    }
  };
  showContent(list.issuesUrl ?? "", (view) => up(today, view), (id) => {
    const s = list.scenarios.find((x) => x.id === id);
    if (s) up(s, s.focusView ?? (s.base ? "zebra" : "overview"));
  });
  $("btn-in").addEventListener("click", () => stage.zoom(0.8));
  $("btn-out").addEventListener("click", () => stage.zoom(1.25));

  // ---- details drawer, transport speed & season toggle
  const setSeason = (s: Season) => {
    stage.setSeason(s);
    ws.syncSeason(s);
  };
  const ws = bindWorkshop(
    (s) => {
      speed = s;
      active.send({ type: "speed", speed });
      other?.send({ type: "speed", speed });
      if (!running) setRunning(true);
      else syncTransport(running, speed);
    },
    () => (stage.showLabels = !stage.showLabels),
    setSeason,
  );
  const { say } = ws;
  syncTransport = ws.syncTransport;

  // ---- go
  loader.step(82, 96, "Schulweg-Morgen (07:40 Uhr) wird vorgespult …");
  await active.seek(t0);
  syncClock();
  active.onFrame = onFrame;
  usePanel(active);
  mark(first);
  chosen = first;
  if (first.status === "idea") showIdea(first);
  void figuresFor(start);
  const still = params.get("kamera"); // fixed camera for pictures: ?kamera=x,y,h,x,y,h
  if (still) {
    const v = still.split(",").map(Number);
    stage.fly({ pos: [v[0], v[1], v[2]], at: [v[3], v[4], v[5]] }, 0);
  } else {
    stage.fly(poseOf(start, "open"), 0);
    if (start.base) setCam(start.focusView ?? "zebra", 9);
    else stage.fly(poseOf(start, "overview"), 9);
  }
  runBtn.disabled = false;
  setRunning(params.get("pause") === null);
  let seen = true;
  new IntersectionObserver((e) => {
    seen = e[0].isIntersecting; // below the view nothing is drawn or simulated
    active.run(seen && running);
    other?.run(seen && running);
  }).observe($("hero"));
  let firstFrame = 0;
  const loop = () => {
    requestAnimationFrame(loop);
    if (!seen) return;
    active.draw();
    other?.draw();
    if (wipe) {
      const s = Math.min(1, (performance.now() - wipe.t0) / 1500);
      place(1 - s * s * (3 - 2 * s));
      if (s >= 1) wipe.done();
    }
    stage.render(other ? other.view : active.view, other ? active.view : null, split, begin + active.time);
    if (!firstFrame) {
      firstFrame = performance.now() - started;
      loader.finish();
      if (SHOW_FIGURES) {
        // Defer background loading of all figures.json until after initial scene boot settles
        window.setTimeout(() => void hydrateAllFigures(), 1600);
        const obs = new IntersectionObserver((entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            obs.disconnect();
            void hydrateAllFigures();
          }
        });
        obs.observe($("daten"));
        obs.observe($("zahlen"));
      }
    }
  };
  requestAnimationFrame(loop);

  // hook for the automated click path (tools/clickpath.ts); harmless for visitors
  (window as unknown as Record<string, unknown>).__game = {
    time: () => active.time,
    clock: () => clockString(begin, active.time, true),
    fps: () => stage.fps,
    firstFrame: () => firstFrame,
    vehicles: () => active.curr?.n ?? 0,
    people: () => active.curr?.nPeds ?? 0,
    main: () => active.main,
    scenario: () => active.scenario.id,
    /** states whose scene is switched on: one, or the last one drawn while comparing */
    scenes: async () => {
      const on: string[] = [];
      for (const r of await Promise.all(loaded.values())) if (r.view.group.visible) on.push(r.scenario.id);
      return on;
    },
    chosen: () => chosen.id,
    view: () => cam,
    /** whether the page shows figures now (src/content.ts) */
    figures: () => SHOW_FIGURES,
    busy: () => wipe !== null || stage.flying,
    comparing: () => other !== null && !wipe,
    stuck: () => active.counts.stuck,
    stoppedAtStops: () => active.stoppedAtStops,
    signalEntries: () => active.signalEntries,
    redStanding: () => active.redStanding,
    info: () => ({ ...stage.renderer.info.render, quality: stage.quality }),
    /** positions of children and teenagers within r metres of a point (SUMO coordinates) in the frame on screen */
    youngNear: (x: number, y: number, r: number) => {
      const out: [number, number][] = [];
      const f = active.curr;
      for (let i = 0; f && i < f.nPeds; i++) {
        const b = f.peds;
        if (b[i * 5 + 1] > 0 && Math.hypot(b[i * 5 + 2] - x, b[i * 5 + 3] - y) < r) out.push([b[i * 5 + 2], b[i * 5 + 3]]);
      }
      return out;
    },
    /** vehicles whose middle is within r metres of a point: id number and position, to see who moves */
    vehiclesNear: (x: number, y: number, r: number) => {
      const out: [number, number, number][] = [];
      const f = active.curr;
      for (let i = 0; f && i < f.n; i++) {
        const b = f.buf;
        if (Math.hypot(b[i * 6 + 2] - x, b[i * 6 + 3] - y) < r) out.push([b[i * 6], b[i * 6 + 2], b[i * 6 + 3]]);
      }
      return out;
    },
    seek: (t: number) => active.seek(t),
    screen: (x: number, y: number, h: number) => stage.screen(x, y, h),
    look: (x: number, y: number, h: number, ax: number, ay: number, ah: number) => stage.fly({ pos: [x, y, h], at: [ax, ay, ah] }, 0),
    heatmapAlpha: () => stage.heatmapAlpha,
    season: () => stage.getSeason(),
    setSeason: (s: Season) => setSeason(s),
    speed: () => speed,
  };
}

main().catch((e) => {
  stopLoadingTimer?.();
  const el = document.querySelector("#loading p");
  if (el) el.textContent = `Die Ansicht konnte nicht geladen werden: ${e instanceof Error ? e.message : String(e)}`;
  console.error(e);
});
