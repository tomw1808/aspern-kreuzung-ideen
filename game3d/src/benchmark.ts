// Benchmark comparison table ("Alle Varianten im Vergleich") and 3-dot trade-off indicator for scenario buttons.
// Every value and verdict is derived directly from the verified 5-seed SUMO figures.json files; nothing is hardcoded.

import { verdict, type FiguresJson, type Range, type Verdict } from "./figures";
import type { Scenario } from "./scenarios";
import { scenarioIconHtml } from "./ui/icons";

export type SortKey = "label" | "wait_child" | "children_shared_green" | "delay_mean" | "residential_km" | "circle_standing" | "buses";
export type SortDir = "asc" | "desc";

export interface BenchmarkRow {
  scenario: Scenario;
  figures: FiguresJson;
  isToday: boolean;
}

export interface TradeoffDots {
  kids: Verdict;
  cars: Verdict;
  side: Verdict;
  summary: string;
}

export const BENCHMARK_BUS_LINES = ["26A", "92A", "93A", "97A"] as const;

const nf = (v: number, digits = 0) => v.toLocaleString("de-AT", { maximumFractionDigits: digits, minimumFractionDigits: digits });

const signedDelta = (delta: number, unit: string): string => {
  const r = Math.round(delta);
  const suffix = unit ? ` ${unit}` : "";
  if (r === 0) return `±0${suffix}`;
  return `${r > 0 ? "+" : "−"}${nf(Math.abs(r))}${suffix}`;
};

const displayDelta = (own: number, ref: number, unit: string): string =>
  signedDelta(Math.round(own) - Math.round(ref), unit);

/** Honest 3-dot trade-off classifier against Heute from verified 5-seed figures. */
export function classifyTradeoff(today: FiguresJson, own: FiguresJson): TradeoffDots {
  const waitV = verdict(today.values.wait_child, own.values.wait_child);
  const shared = own.values.children_shared_green;
  const noShared = shared.mean === 0 && shared.max === 0;
  const kids: Verdict = waitV === "worse" ? "worse" : noShared ? "better" : waitV;
  const cars: Verdict = verdict(today.values.delay_mean, own.values.delay_mean);
  const side: Verdict = verdict(today.values.residential_km, own.values.residential_km);

  const sharedPart = noShared ? "keine geteilte Grünphase" : `${nf(shared.mean)}× geteilte Grünphase`;
  const summary =
    `Kinder: ${nf(own.values.wait_child.mean)} s, ${sharedPart}` +
    ` · Autos: ${signedDelta(own.values.delay_mean.mean - today.values.delay_mean.mean, "s")}` +
    ` · Nebenstraßen: ${signedDelta(own.values.residential_km.mean - today.values.residential_km.mean, "km")} vs. Heute`;
  return { kids, cars, side, summary };
}

/** Compact 1-line plain-German summary of a scenario vs. Heute, strictly from verified 5-seed figures.json. */
export function formatScenarioSummary(today: FiguresJson, own: FiguresJson, isToday: boolean): string {
  const wait = nf(own.values.wait_child.mean);
  const shared = own.values.children_shared_green;
  const noShared = shared.mean === 0 && shared.max === 0;
  const sharedPart = noShared ? "keine geteilte Grünphase" : `${nf(shared.mean)}× geteilte Grünphase`;
  if (isToday) {
    return `Ausgangslage: ${wait} s Kinderwartezeit · ${sharedPart} · ${nf(own.values.delay_mean.mean)} s Stau · ${nf(own.values.residential_km.mean)} km Nebenstraßen`;
  }
  const parts: string[] = [
    `Kinder: ${wait} s, ${sharedPart}`,
    `Autos: ${signedDelta(own.values.delay_mean.mean - today.values.delay_mean.mean, "s")}`,
    `Nebenstraßen: ${signedDelta(own.values.residential_km.mean - today.values.residential_km.mean, "km")}`,
  ];
  const circle = own.values.circle_standing;
  if (circle) {
    parts.push(`Kreis steht: ${nf(circle.mean)} %`);
  } else {
    const bToday = busMeanSeconds(today);
    const bOwn = busMeanSeconds(own);
    if (bToday !== null && bOwn !== null && busSummaryVerdict(today, own) !== "same" && Math.abs(bOwn - bToday) >= 20) {
      parts.push(`Busse: ${signedDelta(bOwn - bToday, "s")}`);
    }
  }
  return `${parts.join(" · ")} (vs. Heute)`;
}

/** Styled 1-line dark-glass popover HTML for the (i) info button directly above the switcher. */
export function renderScenarioSummaryHtml(today: FiguresJson, own: FiguresJson, isToday: boolean): string {
  const wait = nf(own.values.wait_child.mean);
  const shared = own.values.children_shared_green;
  const noShared = shared.mean === 0 && shared.max === 0;
  const sharedPart = noShared ? "keine geteilte Grünphase" : `${nf(shared.mean)}× geteilte Grünphase`;
  if (isToday) {
    return `<span class="ip-lead">Ausgangslage:</span> <span>${wait} s Kinderwartezeit</span><span class="ip-sep">·</span><span>${sharedPart}</span><span class="ip-sep">·</span><span>${nf(own.values.delay_mean.mean)} s Stau</span><span class="ip-sep">·</span><span>${nf(own.values.residential_km.mean)} km Nebenstraßen</span>`;
  }
  const dots = classifyTradeoff(today, own);
  const tag = (label: string, val: string, v: Verdict) => `<span class="ip-item ip-${v}"><strong>${label}:</strong> ${val}</span>`;
  const items: string[] = [
    tag("Kinder", `${wait} s, ${sharedPart}`, dots.kids),
    tag("Autos", signedDelta(own.values.delay_mean.mean - today.values.delay_mean.mean, "s"), dots.cars),
    tag("Nebenstraßen", signedDelta(own.values.residential_km.mean - today.values.residential_km.mean, "km"), dots.side),
  ];
  const circle = own.values.circle_standing;
  if (circle) {
    items.push(`<span class="ip-item"><strong>Kreis steht:</strong> ${nf(circle.mean)} %</span>`);
  } else {
    const bToday = busMeanSeconds(today);
    const bOwn = busMeanSeconds(own);
    const bv = busSummaryVerdict(today, own);
    if (bToday !== null && bOwn !== null && bv !== "same" && Math.abs(bOwn - bToday) >= 20) {
      items.push(tag("Busse", signedDelta(bOwn - bToday, "s"), bv));
    }
  }
  return `${items.join('<span class="ip-sep">·</span>')}<span class="ip-vs">(vs. Heute)</span>`;
}

/** Purely visual 3-dot strip (used in benchmark table rows). */
export function dotStripHtml(dots: TradeoffDots): string {
  return `<span class="dots" aria-hidden="true"><i class="d ${dots.kids}"></i><i class="d ${dots.cars}"></i><i class="d ${dots.side}"></i></span>`;
}

export function busMeanSeconds(f: FiguresJson): number | null {
  const vals = BENCHMARK_BUS_LINES.map((l) => f.buses[l]?.mean).filter((v): v is number => typeof v === "number");
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

export function busSummaryVerdict(today: FiguresJson, own: FiguresJson): Verdict {
  let hasBetter = false;
  let hasWorse = false;
  for (const l of BENCHMARK_BUS_LINES) {
    const a = today.buses[l];
    const b = own.buses[l];
    if (!a || !b) continue;
    const v = verdict(a, b);
    if (v === "better") hasBetter = true;
    if (v === "worse") hasWorse = true;
  }
  if (hasBetter && !hasWorse) return "better";
  if (hasWorse && !hasBetter) return "worse";
  return "same";
}

function flatScenarioLabel(s: Scenario): string {
  return !s.base && s.choice ? `${s.label} · ${s.choice}` : s.label;
}

function sortValue(row: BenchmarkRow, key: SortKey): number | string | null {
  if (key === "label") return flatScenarioLabel(row.scenario);
  if (key === "buses") return busMeanSeconds(row.figures);
  return row.figures.values[key]?.mean ?? null;
}

/** Group rows in progressive family order with each family's add-on options directly under their parent. */
export function groupRows(rows: BenchmarkRow[]): BenchmarkRow[] {
  const byBase = new Map<string, BenchmarkRow[]>();
  const parents: BenchmarkRow[] = [];
  const ids = new Set(rows.map((r) => r.scenario.id));
  for (const r of rows) {
    const base = r.scenario.base;
    if (base && ids.has(base)) {
      let arr = byBase.get(base);
      if (!arr) byBase.set(base, (arr = []));
      arr.push(r);
    } else {
      parents.push(r);
    }
  }
  const out: BenchmarkRow[] = [];
  for (const p of parents) {
    out.push(p);
    const kids = byBase.get(p.scenario.id);
    if (kids) out.push(...kids);
  }
  return out;
}

/** Sort rows by any benchmark column (flat), or return grouped family order when key is null. */
export function sortRows(rows: BenchmarkRow[], key: SortKey | null, dir: SortDir): BenchmarkRow[] {
  if (!key) return groupRows(rows);
  const factor = dir === "asc" ? 1 : -1;
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const va = sortValue(a.r, key);
      const vb = sortValue(b.r, key);
      if (va === null && vb === null) return a.i - b.i;
      if (va === null) return 1;
      if (vb === null) return -1;
      let cmp = 0;
      if (typeof va === "string" && typeof vb === "string") cmp = va.localeCompare(vb, "de-AT");
      else cmp = (va as number) - (vb as number);
      return cmp !== 0 ? cmp * factor : a.i - b.i;
    })
    .map((x) => x.r);
}

const COLUMNS: { key: SortKey; label: string; numeric?: boolean; title?: string }[] = [
  { key: "label", label: "Variante" },
  { key: "wait_child", label: "Kinder: Wartezeit", numeric: true, title: "Durchschnittliche Wartezeit der Volksschulkinder am Hauptschutzweg" },
  { key: "children_shared_green", label: "Geteilte Grünphase", numeric: true, title: "Kinder, die gleichzeitig mit abbiegenden Autos Grünphase haben" },
  {
    key: "delay_mean",
    label: "Zeitverlust Autos",
    numeric: true,
    title: "Durchschnittliche zusätzliche Fahrzeit je Autofahrt gegenüber freier Fahrt im Gebiet (07:40–08:00)",
  },
  { key: "residential_km", label: "Nebenstraßen", numeric: true, title: "Autokilometer in den umliegenden Nebenstraßen (3 Fahrweg-Berechnungen)" },
  { key: "circle_standing", label: "Kreis steht", numeric: true, title: "Anteil der Zeit mit stehendem Auto im Kreisverkehr" },
  { key: "buses", label: "Busse (26A–97A)", numeric: true, title: "Durchschnittliche Fahrzeit über die vier Buslinien 26A, 92A, 93A und 97A im Vergleich zu Heute" },
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function rangeText(r: Range, unit: string): string {
  return `${nf(r.min)}–${nf(r.max)}${unit ? ` ${unit}` : ""}`;
}

function cellClass(isToday: boolean, v: Verdict | null): string {
  if (isToday || !v || v === "same") return "";
  return ` bm-${v}`;
}

function renderBusCell(row: BenchmarkRow, today: FiguresJson): string {
  const tipParts: string[] = [];
  const refParts: string[] = [];
  const shiftedParts: string[] = [];
  for (const l of BENCHMARK_BUS_LINES) {
    const r = row.figures.buses[l];
    const tr = today.buses[l];
    if (!r) continue;
    if (row.isToday || !tr) {
      refParts.push(`<span><i>${l}</i> ${nf(r.mean)}</span>`);
      tipParts.push(`${l}: ${nf(r.mean)} s (${nf(r.min)}–${nf(r.max)} s)`);
    } else {
      const lv = verdict(tr, r);
      const dStr = displayDelta(r.mean, tr.mean, "s");
      tipParts.push(`${l}: ${nf(r.mean)} s (${nf(r.min)}–${nf(r.max)} s, ${dStr})`);
      if (lv !== "same") {
        shiftedParts.push(`<span class="bm-bus-d bm-${lv}"><i>${l}</i> ${dStr}</span>`);
      }
    }
  }
  const bToday = busMeanSeconds(today);
  const bOwn = busMeanSeconds(row.figures);
  if (row.isToday) {
    const head = bToday !== null ? `<b>Ø ${nf(bToday)} s</b>` : "<b>—</b>";
    return `<td class="bm-num bm-buses" title="${esc(tipParts.join(" · "))}">${head}<div class="bm-bus-ref">${refParts.join("")}</div></td>`;
  }
  const v = busSummaryVerdict(today, row.figures);
  const cls = cellClass(false, v);
  const head = bToday !== null && bOwn !== null ? `<b>${displayDelta(bOwn, bToday, "s")}</b>` : "<b>—</b>";
  const sub = shiftedParts.length
    ? `<div class="bm-bus-deltas">${shiftedParts.join('<span class="bm-bus-sep" aria-hidden="true">·</span>')}</div>`
    : `<small>alle ähnlich</small>`;
  return `<td class="bm-num bm-buses${cls}" title="${esc(tipParts.join(" · "))}">${head}${sub}</td>`;
}

export function renderBenchmarkTable(
  rows: BenchmarkRow[],
  today: FiguresJson,
  activeId: string,
  sortKey: SortKey | null,
  sortDir: SortDir,
): string {
  const grouped = sortKey === null;
  const ordered = sortRows(rows, sortKey, sortDir);
  const head = COLUMNS.map((col) => {
    const active = sortKey === col.key;
    const ariaSort = active ? (sortDir === "asc" ? "ascending" : "descending") : "none";
    const arrow = active ? (sortDir === "asc" ? "▲" : "▼") : "⇅";
    const tip = col.title ? ` title="${esc(col.title)}"` : "";
    return `<th scope="col" class="${col.numeric ? "bm-num" : "bm-sticky"}" aria-sort="${ariaSort}"><button type="button" class="bm-sort${active ? " active" : ""}" data-sort="${col.key}"${tip}><span>${col.label}</span><span class="bm-arrow" aria-hidden="true">${arrow}</span></button></th>`;
  }).join("");

  const hasChildren = new Set<string>();
  for (const r of rows) if (r.scenario.base) hasChildren.add(r.scenario.base);

  const body = ordered
    .map((r) => {
      const f = r.figures.values;
      const isAct = r.scenario.id === activeId;
      const isFamilyBase = grouped && !r.scenario.base && hasChildren.has(r.scenario.id);
      const isChild = grouped && (Boolean(r.scenario.base) || isFamilyBase);
      const waitV = r.isToday ? null : verdict(today.values.wait_child, f.wait_child);
      const sharedV = r.isToday ? null : verdict(today.values.children_shared_green, f.children_shared_green);
      const delayV = r.isToday ? null : verdict(today.values.delay_mean, f.delay_mean);
      const sideV = r.isToday ? null : verdict(today.values.residential_km, f.residential_km);
      const shared = f.children_shared_green;
      const sharedVal = shared.mean > 0 ? `${nf(shared.mean)}×` : "0";
      const sharedTip =
        shared.mean > 0
          ? `Geteilte Grünphase: ${nf(shared.mean)} Kinder (${rangeText(shared, "")} in ${today.seeds} Läufen)`
          : `Keine geteilte Grünphase vor der Schule (0 in ${today.seeds} Läufen)`;
      const circle = f.circle_standing;
      const circleCell = circle
        ? `<td class="bm-num" title="Anteil der Zeit mit stehendem Auto im Kreis: ${nf(circle.mean)} % (${rangeText(circle, "%")} in ${today.seeds} Läufen)"><b>${nf(circle.mean)} %</b></td>`
        : `<td class="bm-num bm-empty" title="Kein Kreisverkehr">—</td>`;

      const rowCls = [isAct ? "active" : "", r.isToday ? "is-today" : "", isChild ? "bm-child" : ""].filter(Boolean).join(" ");
      const todayBadge = r.isToday ? `<span class="bm-ref">Ausgangslage</span>` : "";
      const fullLabel = flatScenarioLabel(r.scenario);
      const nameBtn = isChild
        ? `<button type="button" class="bm-pick" data-pick="${esc(r.scenario.id)}" title="${esc(fullLabel)}"><span class="bm-name bm-child-name"><span class="bm-branch" aria-hidden="true">↳</span><span>${esc(r.scenario.choice ?? r.scenario.label)}</span></span></button>`
        : `<button type="button" class="bm-pick" data-pick="${esc(r.scenario.id)}"><span class="bm-name">${scenarioIconHtml(r.scenario.id)}<span>${esc(fullLabel)}</span></span>${todayBadge}</button>`;

      const waitDelta = r.isToday ? "" : `<small>${displayDelta(f.wait_child.mean, today.values.wait_child.mean, "s")}</small>`;
      const sharedDelta = r.isToday ? "" : `<small>${displayDelta(shared.mean, today.values.children_shared_green.mean, "")}</small>`;
      const delayDelta = r.isToday ? "" : `<small>${displayDelta(f.delay_mean.mean, today.values.delay_mean.mean, "s")}</small>`;
      const sideDelta = r.isToday ? "" : `<small>${displayDelta(f.residential_km.mean, today.values.residential_km.mean, "km")}</small>`;

      const groupRow = isFamilyBase
        ? `<tr class="bm-group"><th scope="colgroup" colspan="${COLUMNS.length}"><span class="bm-group-title">${scenarioIconHtml(r.scenario.id)}<span>${esc(r.scenario.label)}</span></span></th></tr>`
        : "";

      return (
        groupRow +
        `<tr class="${rowCls}" data-scenario="${esc(r.scenario.id)}"${isAct ? ' aria-current="true"' : ""}>` +
        `<th scope="row" class="bm-sticky">${nameBtn}</th>` +
        `<td class="bm-num${cellClass(r.isToday, waitV)}" title="Wartezeit: ${nf(f.wait_child.mean)} s (${rangeText(f.wait_child, "s")} in ${today.seeds} Läufen)"><b>${nf(f.wait_child.mean)} s</b>${waitDelta}</td>` +
        `<td class="bm-num${cellClass(r.isToday, sharedV)}" title="${esc(sharedTip)}"><b>${sharedVal}</b>${sharedDelta}</td>` +
        `<td class="bm-num${cellClass(r.isToday, delayV)}" title="Zeitverlust Autos: ${nf(f.delay_mean.mean)} s (${rangeText(f.delay_mean, "s")} in ${today.seeds} Läufen)"><b>${nf(f.delay_mean.mean)} s</b>${delayDelta}</td>` +
        `<td class="bm-num${cellClass(r.isToday, sideV)}" title="Autokilometer in den Nebenstraßen (${today.assignments} Fahrweg-Berechnungen): ${nf(f.residential_km.mean)} km (${rangeText(f.residential_km, "km")})"><b>${nf(f.residential_km.mean)} km</b>${sideDelta}</td>` +
        circleCell +
        renderBusCell(r, today) +
        `</tr>`
      );
    })
    .join("");

  return (
    `<div class="bm-block">` +
    `<div class="bm-head"><h3 class="group">Alle Varianten im Vergleich</h3>` +
    `<p class="bm-sub">Alle simulierten Varianten auf einen Blick, nach Idee gruppiert. Klicken Sie auf eine Spaltenüberschrift zum Sortieren (nochmals für die Gruppierung) oder auf eine Zeile, um direkt in die 3D-Ansicht zu wechseln.</p></div>` +
    `<div class="bm-wrap" role="region" aria-label="Alle Varianten im Vergleich" tabindex="0">` +
    `<table class="bm-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>` +
    `</div>` +
    `<p class="bm-foot">Mittelwerte aus ${today.seeds} Simulationsläufen (${today.window[0]}–${today.window[1]} Uhr; Nebenstraßen aus ${today.assignments} Fahrweg-Berechnungen) mit Differenz zu Heute darunter; die Spannen (Min.–Max.) stehen im Tooltip jeder Zelle. „Zeitverlust Autos“ bezeichnet die durchschnittliche zusätzliche Fahrzeit je Autofahrt gegenüber freier Fahrt im Gebiet. Die Simulation kann weder Unfälle noch das tatsächliche Fahrverhalten vorhersagen. Farbig hervorgehoben sind nur Werte, bei denen alle Läufe eindeutig besser oder schlechter abschneiden als heute.</p>` +
    `</div>`
  );
}

/** Stateful DOM controller for the interactive benchmark comparison table. */
export class BenchmarkView {
  private sortKey: SortKey | null = null;
  private sortDir: SortDir = "asc";
  private rows: BenchmarkRow[] = [];
  private today: FiguresJson | null = null;
  private activeId = "";

  constructor(
    private host: HTMLElement,
    private onSelect: (scenario: Scenario) => void,
  ) {
    this.host.addEventListener("click", (ev) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      const sortBtn = target.closest<HTMLButtonElement>("button[data-sort]");
      if (sortBtn) {
        const k = sortBtn.dataset.sort as SortKey;
        if (this.sortKey === k) {
          if (this.sortDir === "asc") this.sortDir = "desc";
          else {
            this.sortKey = null;
            this.sortDir = "asc";
          }
        } else {
          this.sortKey = k;
          this.sortDir = "asc";
        }
        this.render();
        return;
      }
      const tr = target.closest<HTMLTableRowElement>("tr[data-scenario]");
      if (tr) {
        const hit = this.rows.find((r) => r.scenario.id === tr.dataset.scenario);
        if (hit) this.onSelect(hit.scenario);
      }
    });
  }

  setData(rows: BenchmarkRow[], today: FiguresJson, activeId: string): void {
    this.rows = rows;
    this.today = today;
    this.activeId = activeId;
    this.render();
  }

  setActive(id: string): void {
    this.activeId = id;
    if (!this.rows.length) return;
    this.host.querySelectorAll<HTMLTableRowElement>("tr[data-scenario]").forEach((tr) => {
      const on = tr.dataset.scenario === id;
      tr.classList.toggle("active", on);
      if (on) tr.setAttribute("aria-current", "true");
      else tr.removeAttribute("aria-current");
    });
  }

  private render(): void {
    if (!this.today || !this.rows.length) {
      this.host.innerHTML = "";
      return;
    }
    this.host.innerHTML = renderBenchmarkTable(this.rows, this.today, this.activeId, this.sortKey, this.sortDir);
  }
}
