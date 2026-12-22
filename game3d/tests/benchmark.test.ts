import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  busSummaryVerdict,
  classifyTradeoff,
  dotStripHtml,
  formatScenarioSummary,
  groupRows,
  renderBenchmarkTable,
  renderScenarioSummaryHtml,
  sortRows,
  type BenchmarkRow,
} from "../src/benchmark";
import type { FiguresJson, Range } from "../src/figures";
import type { ScenarioList } from "../src/scenarios";
import { scenarioFamily, scenarioIconHtml } from "../src/ui/icons";

const game = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = join(game, "public", "data");
const list = JSON.parse(readFileSync(join(data, "scenarios.json"), "utf8")) as ScenarioList;

const r = (mean: number, min: number, max: number): Range => ({ mean, min, max });

function makeFigs(overrides: Partial<FiguresJson["values"]> = {}, buses?: FiguresJson["buses"]): FiguresJson {
  return {
    seeds: 5,
    assignments: 3,
    window: ["07:20", "08:10"],
    values: {
      children_school_crossing: r(110, 110, 110),
      children_shared_green: r(110, 110, 110),
      wait_child: r(41, 39, 43),
      way_child: r(169, 166, 171),
      delay_mean: r(151, 144, 159),
      residential_km: r(252, 236, 261),
      ...overrides,
    },
    streets: {},
    buses: buses ?? {
      "26A": r(279, 271, 291),
      "92A": r(414, 388, 426),
      "93A": r(448, 438, 470),
      "97A": r(403, 383, 442),
    },
  };
}

describe("3-dot trade-off classifier", () => {
  const today = makeFigs();

  it("marks Kinder green when shared green is eliminated and wait is better or similar", () => {
    const betterWait = makeFigs({
      children_shared_green: r(0, 0, 0),
      wait_child: r(20, 19, 21),
      delay_mean: r(168, 160, 181),
      residential_km: r(330, 323, 344),
    });
    const d1 = classifyTradeoff(today, betterWait);
    expect([d1.kids, d1.cars, d1.side]).toEqual(["better", "worse", "worse"]);
    expect(d1.summary).toContain("keine geteilte Grünphase");
    expect(d1.summary).toContain("+17 s");
    expect(d1.summary).toContain("+78 km");

    const sameWait = makeFigs({
      children_shared_green: r(0, 0, 0),
      wait_child: r(42, 40, 44), // overlaps today [39..43]
      delay_mean: r(153, 146, 160), // overlaps
      residential_km: r(250, 238, 262), // overlaps
    });
    const d2 = classifyTradeoff(today, sameWait);
    expect([d2.kids, d2.cars, d2.side]).toEqual(["better", "same", "same"]);
  });

  it("marks Kinder worse when wait_child is clearly worse even without shared green", () => {
    const worseWait = makeFigs({
      children_shared_green: r(0, 0, 0),
      wait_child: r(48, 46, 49), // strictly above today max 43
      delay_mean: r(120, 110, 130), // strictly better
      residential_km: r(200, 190, 210), // strictly better
    });
    const d = classifyTradeoff(today, worseWait);
    expect([d.kids, d.cars, d.side]).toEqual(["worse", "better", "better"]);
    expect(d.summary).toContain("−31 s");
    expect(d.summary).toContain("−52 km");
  });

  it("marks Kinder neutral when shared green remains and wait overlaps", () => {
    const stillShared = makeFigs({
      children_shared_green: r(108, 106, 110),
      wait_child: r(41, 39, 43),
    });
    const d = classifyTradeoff(today, stillShared);
    expect([d.kids, d.cars, d.side]).toEqual(["same", "same", "same"]);
    expect(d.summary).toContain("108× geteilte Grünphase");
    expect(d.summary).not.toMatch(/\bGrün\b|Grünzeit/);
  });

  it("renders a purely visual 3-dot strip with zero text content", () => {
    const html = dotStripHtml({ kids: "better", cars: "same", side: "worse", summary: "" });
    expect(html).toContain('class="d better"');
    expect(html).toContain('class="d same"');
    expect(html).toContain('class="d worse"');
    // Stripping HTML tags leaves empty string so button.textContent is unaffected
    expect(html.replace(/<[^>]+>/g, "")).toBe("");
  });
});

describe("1-line (i) info summary & shared family icons", () => {
  const today = makeFigs();
  const turboBiber = makeFigs({
    children_shared_green: r(0, 0, 0),
    wait_child: r(24, 23, 25),
    delay_mean: r(118, 105, 154),
    residential_km: r(234, 229, 238),
    circle_standing: r(10, 5, 26),
  });

  it("formats Heute baseline and simulated trade-off summaries strictly from figures.json", () => {
    const baseText = formatScenarioSummary(today, today, true);
    expect(baseText).toContain("Ausgangslage:");
    expect(baseText).toContain("41 s Kinderwartezeit");
    expect(baseText).toContain("110× geteilte Grünphase");
    expect(baseText).toContain("151 s Stau");
    expect(baseText).toContain("252 km Nebenstraßen");
    expect(baseText).not.toMatch(/\bGrün\b|Grünzeit/);

    const ideaText = formatScenarioSummary(today, turboBiber, false);
    expect(ideaText).toContain("Kinder: 24 s, keine geteilte Grünphase");
    expect(ideaText).toContain("Autos: −33 s");
    expect(ideaText).toContain("Nebenstraßen: −18 km");
    expect(ideaText).toContain("Kreis steht: 10 %");
    expect(ideaText).toContain("(vs. Heute)");

    const html = renderScenarioSummaryHtml(today, turboBiber, false);
    expect(html).toContain("ip-better");
    expect(html).not.toContain("better-dot");
  });

  it("maps every simulated scenario to one of the 5 decorative aria-hidden family SVG icons", () => {
    const families = new Set<string>();
    for (const s of list.scenarios.filter((x) => x.status === "simulated")) {
      const fam = scenarioFamily(s.id);
      expect(fam, s.id).toBeTruthy();
      families.add(fam!);
      const svg = scenarioIconHtml(s.id);
      expect(svg, s.id).toContain('aria-hidden="true"');
      expect(svg.replace(/<[^>]+>/g, "")).toBe(""); // zero inner text so button.textContent stays clean
    }
    expect(families).toEqual(new Set(["today", "signals", "roundabout", "turbo", "dorfplatz"]));
  });
});

describe("benchmark comparison table", () => {
  const simulated = list.scenarios.filter((s) => s.status === "simulated" && s.figures !== false && s.data);
  const rows: BenchmarkRow[] = simulated.map((scenario, idx) => ({
    scenario,
    figures: JSON.parse(readFileSync(join(data, scenario.data!, "figures.json"), "utf8")) as FiguresJson,
    isToday: idx === 0,
  }));
  const todayFig = rows[0].figures;

  it("loads all 14 verified simulated scenarios from disk", () => {
    expect(rows).toHaveLength(14);
  });

  it("groups rows in progressive family order with add-on children under their parent when sortKey is null and sorts flat asc/desc", () => {
    const grouped = sortRows(rows, null, "asc");
    expect(grouped.map((x) => x.scenario.id)).toEqual([
      "today_school_rush",
      "today_eigenes_gruen_school_rush",
      "today_eigenes_gruen_ampel_school_rush",
      "today_eigenes_gruen_biber_nord_mit_c3_school_rush",
      "k4a_kreisverkehr_school_rush",
      "k4a_ohne_polizeizebra_school_rush",
      "k4a_ampel_mittelinsel_school_rush",
      "k4a_kreisverkehr_biber_nord_school_rush",
      "k4b_semi_turbo_school_rush",
      "k4b_semi_turbo_biber_nord_school_rush",
      "k2d_dorfplatz_school_rush",
      "k2d_dorfplatz_biber_nord_mit_c3_school_rush",
      "k2d_dorfplatz_siegesplatz_school_rush",
      "k2d_dorfplatz_siegesplatz_biber_nord_mit_c3_school_rush",
    ]);
    expect(groupRows(rows).map((x) => x.scenario.id)).toEqual(grouped.map((x) => x.scenario.id));

    const byWaitAsc = sortRows(rows, "wait_child", "asc");
    const byWaitDesc = sortRows(rows, "wait_child", "desc");
    expect(byWaitAsc[0].figures.values.wait_child.mean).toBeLessThanOrEqual(byWaitAsc[byWaitAsc.length - 1].figures.values.wait_child.mean);
    expect(byWaitDesc[0].figures.values.wait_child.mean).toBeGreaterThanOrEqual(byWaitDesc[byWaitDesc.length - 1].figures.values.wait_child.mean);
    expect(byWaitAsc[0].scenario.id).toBe(byWaitDesc[byWaitDesc.length - 1].scenario.id);

    const bySharedAsc = sortRows(rows, "children_shared_green", "asc");
    const bySharedDesc = sortRows(rows, "children_shared_green", "desc");
    expect(bySharedAsc[0].figures.values.children_shared_green.mean).toBe(0);
    expect(bySharedDesc[0].scenario.id).toBe("today_school_rush");
  });

  it("keeps non-roundabout rows at the bottom when sorting by circle_standing in both directions", () => {
    const withCircleCount = rows.filter((x) => x.figures.values.circle_standing !== undefined).length;
    expect(withCircleCount).toBeGreaterThanOrEqual(4);
    for (const dir of ["asc", "desc"] as const) {
      const sorted = sortRows(rows, "circle_standing", dir);
      const head = sorted.slice(0, withCircleCount);
      const tail = sorted.slice(withCircleCount);
      expect(head.every((x) => x.figures.values.circle_standing !== undefined)).toBe(true);
      expect(tail.every((x) => x.figures.values.circle_standing === undefined)).toBe(true);
    }
  });

  it("sorts by label and by bus mean travel time", () => {
    const byLabel = sortRows(rows, "label", "asc");
    expect(byLabel[0].scenario.label.localeCompare(byLabel[byLabel.length - 1].scenario.label, "de-AT")).toBeLessThan(0);
    const byBusAsc = sortRows(rows, "buses", "asc");
    const byBusDesc = sortRows(rows, "buses", "desc");
    expect(byBusAsc[0].scenario.id).not.toBe(byBusDesc[0].scenario.id);
    expect(["better", "same", "worse"]).toContain(busSummaryVerdict(todayFig, rows[1].figures));
  });

  it("renders grouped hierarchy, dedicated Geteilte Grünphase, Zeitverlust Autos, +/- deltas vs. Heute, and no Schulweg column", () => {
    const activeId = "k4b_semi_turbo_school_rush";
    const groupedHtml = renderBenchmarkTable(rows, todayFig, activeId, null, "asc");
    expect(groupedHtml).toContain("Alle Varianten im Vergleich");
    expect(groupedHtml).toContain("Geteilte Grünphase");
    expect(groupedHtml).toContain("Zeitverlust Autos");
    expect(groupedHtml).not.toContain(">Schulweg<");
    expect(groupedHtml).not.toContain("Autos: Verzögerung");
    // Four full-width group-header rows (one per multi-option family) with no data cells
    const groupHeaders = groupedHtml.match(/<tr class="bm-group"><th scope="colgroup" colspan="7">.*?<\/tr>/g) ?? [];
    expect(groupHeaders).toHaveLength(4);
    expect(groupHeaders.join(" ")).toContain("Neue Ampelschaltung");
    expect(groupHeaders.join(" ")).toContain("Kleiner Kreisverkehr");
    expect(groupHeaders.join(" ")).toContain("Turbokreisverkehr");
    expect(groupHeaders.join(" ")).toContain("Dorfplatz Aspern");
    // Every option (including each family's base option) is indented cleanly underneath with its choice label
    expect(groupedHtml).toContain("bm-child");
    expect(groupedHtml).toContain("Eigene Kinder-Grünphase");
    expect(groupedHtml).toContain("Mit Polizei");
    expect(groupedHtml).toContain("Nur Kreuzung");
    expect(groupedHtml).toContain("+ Ampel Biberhaufenweg Süd");
    expect(groupedHtml).toContain("Ohne Schutzweg");
    expect(groupedHtml).toContain("+ Beides");
    expect(groupedHtml).not.toContain('class="dots"');
    expect(groupedHtml).not.toContain("bm-shared");
    expect(groupedHtml).not.toMatch(/\bGrün\b|Grünzeit|[Ee]igenes Grün/);
    // Heute row has no cell tints, no +/- delta, and shows Busse Ø baseline + compact 4-line ref
    const todayMatch = groupedHtml.match(/<tr[^>]*data-scenario="today_school_rush"[^>]*>.*?<\/tr>/);
    expect(todayMatch).toBeTruthy();
    expect(todayMatch![0]).not.toContain("bm-better");
    expect(todayMatch![0]).not.toContain("bm-worse");
    expect(todayMatch![0]).toContain("<b>110×</b></td>");
    expect(todayMatch![0]).toContain("<b>Ø 386 s</b>");
    expect(todayMatch![0]).toContain("bm-bus-ref");
    expect(todayMatch![0]).not.toMatch(/<small>[+−±]/);
    // Variant row shows signed deltas, de-cluttered bus delta, and no inline bars
    const turboMatch = groupedHtml.match(/<tr[^>]*data-scenario="k4b_semi_turbo_biber_nord_school_rush"[^>]*>.*?<\/tr>/);
    expect(turboMatch).toBeTruthy();
    expect(turboMatch![0]).toMatch(/<small>[+−±]\d+ s<\/small>/);
    expect(turboMatch![0]).toContain("<b>0</b><small>−110</small>");
    expect(turboMatch![0]).toMatch(/title="[^"]*–[^"]*"/);
    expect(turboMatch![0]).not.toContain("bm-bar");
    expect(turboMatch![0]).toContain("bm-bus-deltas");
    expect(turboMatch![0]).toContain("92A</i> −112 s");
    expect(turboMatch![0]).toContain("93A</i> −167 s");
    // Kreis steht shows bold % with no clutter <small> underneath
    expect(turboMatch![0]).toMatch(/<b>\d+ %<\/b><\/td>/);

    // Sorted flat view omits group-header rows, uses full readable names, and has no indented child rows
    const sortedHtml = renderBenchmarkTable(rows, todayFig, activeId, "wait_child", "asc");
    expect(sortedHtml).toContain('aria-sort="ascending"');
    expect(sortedHtml).toContain(`data-scenario="${activeId}" aria-current="true"`);
    expect(sortedHtml).toContain("—"); // non-roundabout circle_standing dash
    expect(sortedHtml).toContain("bm-better");
    expect(sortedHtml).toContain("bm-worse");
    expect(sortedHtml).toContain("Neue Ampelschaltung · Eigene Kinder-Grünphase");
    expect(sortedHtml).toContain("Turbokreisverkehr, Biberhaufenweg Nord");
    expect(sortedHtml).not.toContain('class="bm-group"');
    expect(sortedHtml).not.toContain('class="bm-child"');
  });
});
