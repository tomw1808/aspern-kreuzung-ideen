import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { OWN_IDEAS, PROBLEMS } from "../src/content";
import { changes, verdict, type FiguresJson } from "../src/figures";
import { layoutZip } from "../src/world/zip";
import { Network } from "../src/engine/network";
import { onLanes, PedPath, SPREAD } from "../src/engine/pedestrians";
import type { DemandJson, NetworkJson } from "../src/engine/types";
import { dressScene } from "../src/world/dressing";
import { geoLen, pointAlong } from "../src/world/geom";
import { lies, type GroundJson } from "../src/world/ground";
import { baseOf, choices, fromAddress, mainRow, type ScenarioList } from "../src/scenarios";
import { laneArrowAngles } from "../src/ui/scene";

const game = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = join(game, "public", "data");
const list = JSON.parse(readFileSync(join(data, "scenarios.json"), "utf8")) as ScenarioList;

describe("scenario list", () => {
  it("opens the variant in the address, today otherwise", () => {
    expect(fromAddress(list, "?variante=k4a_kreisverkehr_school_rush").id).toBe("k4a_kreisverkehr_school_rush");
    expect(fromAddress(list, "").id).toBe("today_school_rush");
    expect(fromAddress(list, "?variante=gibtesnicht").id).toBe("today_school_rush");
  });
  it("keeps a combination with add-ons out of the main row but opens it by its address", () => {
    const combined = { ...list.scenarios[1], id: "combined", data: "combined", addons: ["x"] };
    const more = { ...list, scenarios: [...list.scenarios, combined] };
    expect(mainRow(more)).toEqual(mainRow(list));
    expect(mainRow(list).map((s) => s.id)).not.toContain("k4a_ohne_polizeizebra_school_rush");
    expect(fromAddress(more, "?variante=combined")).toBe(combined);
  });
  it("shows only simulated combinations, each with its price", () => {
    for (const s of list.scenarios.filter((x) => x.addons?.length)) {
      expect(s.status).toBe("simulated");
      expect(baseOf(list, s)).not.toBe(s);
      for (const t of [s.choice, s.zebra, s.limit]) expect(t).toBeTruthy();
      const read = (x: string) => JSON.parse(readFileSync(join(data, x, "figures.json"), "utf8")) as FiguresJson;
      const baseData = baseOf(list, s).data!;
      if (existsSync(join(data, baseData, "figures.json")) && existsSync(join(data, s.data!, "figures.json"))) {
        expect(changes(read(baseData), read(s.data!)).worse.length, s.id).toBeGreaterThan(0);
      }
    }
  });
  it("shows a police officer only where the police stays", () => {
    const officers = (x: string) => (JSON.parse(readFileSync(join(data, x, "network.json"), "utf8")) as { tls: { id: string; officer?: boolean }[] }).tls.filter((t) => t.officer).length;
    const replacesPolice = (addons?: string[]) => (addons ?? []).some((a) => a === "ampel" || a === "schutzweg-entfaellt" || a === "ampel-mittelinsel" || a === "biber-nord");
    for (const s of list.scenarios.filter((x) => x.status === "simulated")) expect(officers(s.data!), s.id).toBe(replacesPolice(s.addons) ? 0 : 1);
  });
  it("offers the second row only where add-ons were simulated, in progressive main-row order", () => {
    expect(mainRow(list).map((s) => s.label)).toEqual([
      "Heute",
      "Neue Ampelschaltung",
      "Kleiner Kreisverkehr",
      "Turbokreisverkehr",
      "Dorfplatz Aspern",
    ]);
    const row = (id: string) => choices(list, list.scenarios.find((s) => s.id === id)!).map((s) => s.choice);
    expect(row("today_school_rush")).toEqual([]);
    expect(row("today_eigenes_gruen_school_rush")).toEqual(["Eigene Kinder-Grünphase", "+ Ampel Biberhaufenweg Süd", "+ Ampel Biberhaufenweg Nord"]);
    expect(row("k4a_kreisverkehr_school_rush")).toEqual(["Mit Polizei", "Ohne Schutzweg", "Ampel mit breiter Mittelinsel", "Ampel Biberhaufenweg Nord"]);
    expect(row("k4b_semi_turbo_school_rush")).toEqual(["Mit Polizei", "Ampel Biberhaufenweg Nord"]);
    expect(row("k2d_dorfplatz_school_rush")).toEqual(["Nur Kreuzung", "+ Ampel Biberhaufenweg Nord", "+ Grüner Siegesplatz", "+ Beides"]);
    expect(row("k4a_ohne_polizeizebra_school_rush")).toEqual(row("k4a_kreisverkehr_school_rush"));
    for (const s of list.scenarios.filter((x) => x.status === "idea")) expect(row(s.id), s.id).toEqual([]);
  });
  it("has every file of a simulated scenario, and no figures for an idea", () => {
    for (const s of list.scenarios) {
      if (s.status === "idea") {
        expect(s.data).toBeUndefined();
        expect(s.test).toBeTruthy();
        continue;
      }
      const hasSumoRes = existsSync(join(game, "..", "sim", "wide", "results", `${s.data!}.json`));
      for (const f of ["network", "demand", "measure", "ground", ...(hasSumoRes ? ["figures"] : []), ...(s.dressing ? ["dressing"] : [])]) expect(existsSync(join(data, s.data!, `${f}.json`)), `${s.data}/${f}`).toBe(true);
    }
  });
});

describe("problems and ideas", () => {
  const today = list.scenarios[0];
  it("names the source of every problem and a place today's 3D view can show", () => {
    expect(PROBLEMS).toHaveLength(6);
    for (const p of PROBLEMS) {
      expect(p.source, p.title).toMatch(/vor Ort|Stadtplan|Polizei/i);
      expect(today.cameras?.[p.view], p.title).toBeTruthy();
    }
  });
  it("tells of the crash without a speed, without a person and without a promise", () => {
    const told = [PROBLEMS[0].text, PROBLEMS[0].source, ...OWN_IDEAS.filter((i) => i.helps?.includes(1)).flatMap((i) => [i.text, i.helpsNote ?? "", i.price ?? ""])].join(" ");
    expect(told).toContain("5. Dezember 2026");
    // the only speed is the one such a barrier is tested with
    expect(told.match(/\d+ ?(km|Kilometer|Stundenkilometer)(\/h)?/g)).toEqual(["64 km/h"]);
    expect(told).toContain("Anprallschutz, der mit einem Auto bei 64 km/h geprüft ist");
    expect(told).not.toMatch(/Lenker|Fahrer|[Jj]ährig|Herr |Frau |\b[A-ZÄÖÜ]\. /);
    expect(told).not.toMatch(/verhinder|vermieden|vermeide|wäre nicht|hätte/);
  });
  it("gives every idea a state, and a price where it says what it helps with", () => {
    for (const i of OWN_IDEAS) {
      for (const n of i.helps ?? []) expect(PROBLEMS[n - 1], i.title).toBeTruthy();
      if (i.helps || i.helpsNote) expect(i.price, i.title).toBeTruthy();
      if (i.show) expect(list.scenarios.find((s) => s.id === i.show)?.status, i.title).toBe("simulated");
      expect(i.state === "simuliert", i.title).toBe(!!i.show);
    }
  });
  it("says what the roundabout helps with, without metres for its lanes", () => {
    const i = OWN_IDEAS.find((x) => x.title === "Kleiner Kreisverkehr")!;
    expect(i.helps).toEqual([1, 2, 3, 4]);
    expect(i.helpsNote).not.toMatch(/\d (m|Meter)(?![a-zäöüß])/);
  });
  it("states no result in figures above the figures section", () => {
    const own = JSON.stringify([OWN_IDEAS, list.scenarios.map((s) => [s.sentence, s.test])]);
    expect(own).not.toMatch(/\d+ (Sekunden|Prozent|Kinder|Autos|statt)/);
  });
  it("does not tell the history of our own work", () => {
    const files = ["src/content.ts", "src/figures.ts", "index.html", "public/data/scenarios.json"].map((f) => readFileSync(join(game, f), "utf8")).join("\n");
    expect(files.match(/.{0,20}(frühere Fassung|[Vv]or der Messung|Bild verändert|gerade neu|neu berechnet|genauer nachgebaut|wieder alle Zahlen).{0,20}/g) ?? []).toEqual([]);
  });
  it("says Grünphase where the signal is meant", () => {
    const files = ["src/content.ts", "src/figures.ts", "src/ui/panel.ts", "index.html", "public/data/scenarios.json"].map((f) => readFileSync(join(game, f), "utf8")).join("\n");
    expect(files.match(/.{0,20}(\bGrün\b(?! zeigt)|Grünzeit|[Ee]igenes Grün).{0,20}/g) ?? []).toEqual([]);
  });
});

describe("people on foot", () => {
  const MOUTH = 0.65; // m, the kerb at the ends of a crossing is smoothed (incl. oblique right-turn mouth)
  const rebuilt = list.scenarios.flatMap((s) => (s.data && existsSync(join(data, s.data, "dressing.json")) ? [s.data] : []));
  it.each(rebuilt)("never stand on drawn roadway except on a crossing: %s", (id) => {
    const read = <T>(f: string) => JSON.parse(readFileSync(join(data, id, f), "utf8")) as T;
    const net = new Network(read<NetworkJson>("network.json"));
    const road = lies(read<GroundJson>("ground.json"), ["asphalt", "parking"]);
    const dress = read<{ centre?: [number, number] }>("dressing.json");
    const rawDressPath = join(game, "dressing", `${id}.json`);
    const zone = !dress.centre && existsSync(rawDressPath) ? (JSON.parse(readFileSync(rawDressPath, "utf8")) as { rebuild_zone?: [number, number][] }).rebuild_zone : undefined;
    const [cx, cy]: [number, number] = dress.centre
      ?? (zone?.length ? [zone.reduce((a, p) => a + p[0], 0) / zone.length, zone.reduce((a, p) => a + p[1], 0) / zone.length] : [977.4, 600.2]);
    const crossings = net.junctions.flatMap((j) => j.crossings);
    const onCrossing = (x: number, y: number) =>
      crossings.some((c) => {
        for (let i = 2; i < c.shape.length; i += 2) {
          const [ax, ay] = [c.shape[i - 2], c.shape[i - 1]];
          const L = Math.hypot(c.shape[i] - ax, c.shape[i + 1] - ay) || 1;
          const [ux, uy] = [(c.shape[i] - ax) / L, (c.shape[i + 1] - ay) / L];
          const along = (x - ax) * ux + (y - ay) * uy;
          if (along > -MOUTH && along < L + MOUTH && Math.abs((y - ay) * ux - (x - ax) * uy) < c.width / 2 + 0.1) return true;
        }
        return false;
      });
    const lanes = onLanes(net);
    const q = { x: 0, y: 0, a: 0 };
    const wrong = new Set<string>();
    let looked = 0;
    for (const j of read<DemandJson>("demand.json").pedPaths ?? []) {
      const path = new PedPath(j, new Map(crossings.map((c) => [c.id, c])));
      path.keepOff(lanes);
      for (let s = 0; s < path.len; s += 0.4) {
        path.at(s, q);
        if (Math.hypot(q.x - cx, q.y - cy) > 75) continue;
        looked++;
        for (const lat of [-SPREAD, 0, SPREAD]) {
          const d = path.beside(s, lat);
          const [x, y] = [q.x - Math.sin(q.a) * d, q.y + Math.cos(q.a) * d];
          // on the roadway, and not just on the edge of the kerb
          if ([[0, 0], [0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.12]].every(([a, b]) => road(x + a, y + b)) && !onCrossing(x, y)) wrong.add(`${x.toFixed(0)} ${y.toFixed(0)} ${lat}`);
        }
      }
    }
    expect(looked).toBeGreaterThan(1000);
    expect([...wrong]).toEqual([]);
  }, 120_000);
});

describe("zip lane", () => {
  // straight road to the east, 6.6 m wide, two lanes of 3.2 m
  const road = (x: number, y: number) => x >= -1 && x <= 101 && Math.abs(y) <= 3.3;
  const z = layoutZip({ line: [0, 0, 100, 0], lane: 3.2, one: 3, before: 30, taper: 30, after: 20 }, road);
  const points = z.paint.flat();
  it("treats both lanes alike and stays on the roadway", () => {
    const half = (side: number) => [...new Set(points.filter(([, y]) => y * side > 0.2).map(([x, y]) => `${x.toFixed(2)} ${Math.abs(y).toFixed(2)}`))].sort();
    expect(half(1).length).toBeGreaterThan(100);
    expect(half(1)).toEqual(half(-1));
    expect(points.every(([x, y]) => road(x, y))).toBe(true);
  });
  it("ends the dashed line where the taper begins and leaves one clear lane", () => {
    expect(Math.max(...points.filter(([, y]) => Math.abs(y) < 0.1).map(([x]) => x))).toBeLessThanOrEqual(30);
    const after = points.filter(([x]) => x > 60.5).map(([, y]) => Math.abs(y));
    expect(Math.min(...after)).toBeCloseTo(1.3, 1);
    expect(Math.max(...after)).toBeGreaterThan(2.8); // hatching over the spare roadway
  });
  it("replaces the ordinary markings only there, and puts the sign off the roadway at the right", () => {
    expect([z.covers(40, 1.6), z.covers(95, 0), z.covers(40, 6)]).toEqual([true, false, false]);
    expect(z.sign!.at[1]).toBeLessThan(-3.3);
    expect(Math.abs(z.sign!.face)).toBeCloseTo(180, 0);
  });
  it("is configured in every roundabout dressing file with camera 'zip'", () => {
    const rb = list.scenarios.find((s) => s.id === "k4a_kreisverkehr_school_rush")!;
    expect(rb.cameras?.zip).toBeTruthy();
    for (const id of ["k4a_kreisverkehr_school_rush", "k4a_ohne_polizeizebra_school_rush", "k4a_ampel_mittelinsel_school_rush"]) {
      const d = JSON.parse(readFileSync(join(data, id, "dressing.json"), "utf8")) as { zip?: Parameters<typeof layoutZip>[0] };
      expect(d.zip, id).toBeTruthy();
      const g = JSON.parse(readFileSync(join(data, id, "ground.json"), "utf8")) as GroundJson;
      const onRoad = lies(g, ["asphalt", "parking"]);
      const laid = layoutZip(d.zip!, onRoad);
      expect(laid.paint.length, id).toBeGreaterThan(200);
      expect(laid.paint.flat().every(([x, y]) => onRoad(x, y)), id).toBe(true);
      expect(laid.sign, id).toBeTruthy();
      expect(onRoad(...laid.sign!.at), id).toBe(false);
    }
  });
});

describe("ground", () => {
  it("knows roadway, pavement and lawn of today's junction", () => {
    const g = JSON.parse(readFileSync(join(data, "today_school_rush", "ground.json"), "utf8")) as GroundJson;
    const [road, lawn] = [lies(g, ["asphalt", "parking"]), lies(g, ["grass"])];
    expect([road(983, 608), lawn(983, 608)]).toEqual([true, false]); // middle of the junction
    expect([road(995, 587), lawn(995, 587)]).toEqual([false, true]); // the school's lawn
    expect([road(966.5, 611), lawn(966.5, 611)]).toEqual([false, false]); // cycle path at the south-west corner
  });
  it.each(list.scenarios.flatMap((s) => (s.data ? [s.data] : [])))("has a real pavement corner and cycle paths at Biberhaufenweg / Langobardenstraße: %s", (id) => {
    const g = JSON.parse(readFileSync(join(data, id, "ground.json"), "utf8")) as GroundJson;
    const [road, pave, bike, yard] = [lies(g, ["asphalt", "parking"]), lies(g, ["walk", "pave"]), lies(g, ["bike"]), lies(g, ["yard"])];
    expect([road(930, 490), pave(930, 490)]).toEqual([false, true]); // SW corner pavement, no asphalt hole
    expect([road(932, 488), pave(932, 488)]).toEqual([false, true]); // corner towards the two zebras
    expect([road(926, 492), bike(926, 492)]).toEqual([false, true]); // two-way cycle path along Langobardenstraße
    expect([road(936, 486), bike(936, 486)]).toEqual([false, true]); // cycle lane along Biberhaufenweg
    expect([road(924, 482), yard(924, 482)]).toEqual([false, true]); // car park behind the corner
  });
  it.each(list.scenarios.flatMap((s) => (s.data ? [s.data] : [])))("never draws pavement over any normal motor lane: %s", (id) => {
    const net = JSON.parse(readFileSync(join(data, id, "network.json"), "utf8")) as NetworkJson;
    const g = JSON.parse(readFileSync(join(data, id, "ground.json"), "utf8")) as GroundJson;
    const pave = lies(g, ["pave", "walk"]);
    const hits: string[] = [];
    let checked = 0;
    for (const l of net.lanes) {
      if (l.k !== "n" || !(l.cls & 3)) continue;
      const L = geoLen(l.sh);
      for (let d = 0.5; d < L - 0.5; d += 1.5) {
        const p = pointAlong(l.sh, d);
        if (!p) continue;
        checked++;
        if (pave(p[0], p[1])) hits.push(`${l.id}@${p[0].toFixed(1)},${p[1].toFixed(1)}`);
      }
    }
    expect(checked).toBeGreaterThan(10000);
    expect(hits).toEqual([]);
  });
});

describe("figures", () => {
  const r = (mean: number, min: number, max: number) => ({ mean, min, max });
  it("calls overlapping ranges the same, else lower is better", () => {
    expect(verdict(r(165, 153, 180), r(173, 161, 178))).toBe("same");
    expect(verdict(r(145, 140, 152), r(20, 18, 22))).toBe("better");
    expect(verdict(r(240, 236, 247), r(423, 401, 449))).toBe("worse");
  });
  it("are SUMO's: equal to the result files of the simulation", () => {
    for (const s of list.scenarios.filter((x) => x.data && existsSync(join(data, x.data, "figures.json")))) {
      const own = JSON.parse(readFileSync(join(data, s.data!, "figures.json"), "utf8")) as FiguresJson;
      const read = (f: string) => JSON.parse(readFileSync(join(game, "..", "sim", "wide", "results", f), "utf8"));
      const result = read(`${s.data}.json`);
      const sumo = result.summary;
      // children before the school without a green of their own; a crossing in two halves counts by its less protected half
      const perSeed = Object.values(result.per_seed) as { people: { children: { per_crossing: Record<string, { children: number; share_children_fully_protected: number }> } }; traffic: { residential_vkt: number } }[];
      const shared = perSeed.map((d) => {
        const entries = Object.entries(d.people.children.per_crossing);
        const primary = entries.filter(([c]) => /^:(siegesplatz_junction_c3|k4_x_sw_(in|out)_c0)$/.test(c));
        const arm = primary.length ? primary : entries.filter(([c]) => c === ":3562969299_c0");
        return Math.max(...arm.map(([, v]) => Math.round(v.children * (1 - v.share_children_fully_protected))));
      });
      expect(own.values.children_shared_green).toMatchObject({ min: Math.min(...shared), max: Math.max(...shared) });
      // side streets: three route assignments, not the five seeds
      const concept = s.data!.replace("_school_rush", "");
      const km = [perSeed[0], ...[1, 2].map((n) => Object.values(read(`assignments/${concept}_school_rush_s${n}.json`).per_seed)[0] as (typeof perSeed)[0])].map((d) => d.traffic.residential_vkt);
      expect(own.assignments).toBe(3);
      expect(own.values.residential_km.mean).toBeCloseTo(km.reduce((x, y) => x + y, 0) / 3, 0);
      expect([own.values.residential_km.min, own.values.residential_km.max]).toEqual([Math.min(...km), Math.max(...km)]);
      expect(own.values.delay_mean.mean).toBe(sumo.traffic.mean_delay_s.mean);
    }
  });
  it("count no close passes any more", () => {
    for (const s of list.scenarios.filter((x) => x.data && existsSync(join(data, x.data, "figures.json")))) {
      const own = JSON.parse(readFileSync(join(data, s.data!, "figures.json"), "utf8")) as FiguresJson;
      expect(Object.keys(own.values).filter((k) => /conflict/.test(k))).toEqual([]);
    }
    const page = ["figures.ts", "content.ts"].map((f) => readFileSync(join(game, "src", f), "utf8")).join("") + readFileSync(join(data, "scenarios.json"), "utf8");
    expect(page).not.toMatch(/zu nahe|viel sicherer|-mal statt/);
  });
});

describe("Oberdorfstraße lane arrows", () => {
  it("keeps the right lane half-right + right even with a straight off-sign or bus-only connection", () => {
    const net = JSON.parse(readFileSync(join(data, "today_school_rush", "network.json"), "utf8")) as NetworkJson;
    const approach = net.lanes.findIndex((l) => l.id === "-29286758#2_0");
    const stop = net.lanes.findIndex((l) => l.id === "-1324721875_0");
    const straight = net.lanes.findIndex((l) => l.id === "23410161#0_0");
    const deg = (r: number) => (r * 180) / Math.PI;
    const base = laneArrowAngles(net).get(approach)!.map(deg).sort((a, b) => a - b);
    expect(base).toHaveLength(2);
    expect(base[0]).toBeLessThan(-70); // right into Hausfeldstraße
    expect(base[1]).toBeLessThan(-20); // half right into Aspernstraße
    // adding a straight connection marked off-sign (against_arrow.json) or bus-only does not add a straight head
    const j = net.links.find((l) => l.from === stop)!.j;
    for (const extra of [{ off: 1, cls: 55 }, { cls: 4 }]) {
      const withStraight: NetworkJson = {
        ...net,
        links: [...net.links, { from: stop, to: straight, via: [], j, ji: 99, tl: null, tli: -1, dir: "s", st: "m", kc: 1, ...extra }],
      };
      const got = laneArrowAngles(withStraight).get(approach)!.map(deg).sort((a, b) => a - b);
      expect(got).toEqual(base);
    }
  });
});

describe("dressing", () => {
  it("builds a non-roundabout dressing file with planters and benches without centre/r_green/r_brick", () => {
    const g: GroundJson = { surfaces: {}, dropTrees: [] };
    const group = dressScene({ planters: [[980, 600], [984, 600]], benches: [[982, 598, 90]] }, g, (x, y) => [x, -y], "high");
    expect(group.children.length).toBeGreaterThanOrEqual(4); // 2 planters + bench + tufts/blooms
  });
  it("renders polygonal snail-shell green_poly island with stone curb, interior planting, and kerbed dividers", () => {
    const g: GroundJson = { surfaces: {}, dropTrees: [] };
    const d = JSON.parse(readFileSync(join(data, "k4b_semi_turbo_school_rush", "dressing.json"), "utf8"));
    expect(d.green_poly?.length).toBe(72);
    expect(d.dividers?.length).toBe(3);
    const group = dressScene(d, g, (x, y) => [x, -y], "high");
    expect(group.children.length).toBeGreaterThanOrEqual(5); // stone curb + dividers + painted stripes + tufts + benches/planters
  });
});

describe("Biberhaufenweg middle island", () => {
  const variants = ["today_school_rush", "today_eigenes_gruen_ampel_school_rush", "k2d_dorfplatz_school_rush", "k4a_kreisverkehr_school_rush", "k4a_ohne_polizeizebra_school_rush"];
  it.each(variants)("draws the raised island south of the zebra outside all car lanes: %s", (id) => {
    const g = JSON.parse(readFileSync(join(data, id, "ground.json"), "utf8")) as GroundJson;
    const net = new Network(JSON.parse(readFileSync(join(data, id, "network.json"), "utf8")) as NetworkJson);
    const [road, pave, lanes] = [lies(g, ["asphalt", "parking"]), lies(g, ["pave", "walk"]), onLanes(net)];
    for (const [x, y] of [[941.2, 471.5], [941.8, 473.2], [942.3, 474.9]]) {
      expect([road(x, y), pave(x, y), lanes(x, y)], `${id} (${x},${y})`).toEqual([false, true, false]);
    }
  });
});
