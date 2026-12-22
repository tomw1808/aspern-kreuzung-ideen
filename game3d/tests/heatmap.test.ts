import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { NetworkJson } from "../src/engine/types";
import type { ScenarioList } from "../src/scenarios";
import {
  flowRgb,
  HEATMAP_Y_END,
  HEATMAP_Y_START,
  heatmapAlpha,
  HeatmapLayer,
  parseHeatmapJson,
} from "../src/world/heatmap";

const game = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = join(game, "public", "data");
const list = JSON.parse(readFileSync(join(data, "scenarios.json"), "utf8")) as ScenarioList;

describe("traffic heatmap zoom cross-fade & color scale", () => {
  it("keeps alpha 0 below 110 m, smoothsteps in [110..220 m], and clamps to 1 above 220 m", () => {
    expect(heatmapAlpha(42)).toBe(0);
    expect(heatmapAlpha(HEATMAP_Y_START)).toBe(0);
    expect(heatmapAlpha((HEATMAP_Y_START + HEATMAP_Y_END) / 2)).toBeCloseTo(0.5, 5);
    expect(heatmapAlpha(150)).toBeGreaterThan(0);
    expect(heatmapAlpha(150)).toBeLessThan(0.5);
    expect(heatmapAlpha(HEATMAP_Y_END)).toBe(1);
    expect(heatmapAlpha(350)).toBe(1);
  });

  it("maps flow ratio to green -> amber -> orange -> crimson, and mutes quiet side lanes (n < 5)", () => {
    const quiet = flowRgb(0.05, 2);
    const quiet2 = flowRgb(0.95, 0);
    expect(quiet).toEqual(quiet2); // low-volume alley never falsely glows red

    const green = flowRgb(0.9, 50);
    expect(green[1]).toBeGreaterThan(green[0] + 0.3);

    const amber = flowRgb(0.55, 50);
    expect(amber[0]).toBeGreaterThan(0.8);
    expect(amber[1]).toBeGreaterThan(0.7);

    const orange = flowRgb(0.35, 50);
    expect(orange[0]).toBeGreaterThan(0.85);
    expect(orange[1]).toBeGreaterThan(0.4);
    expect(orange[1]).toBeLessThan(0.6);

    const crimson = flowRgb(0.15, 50);
    expect(crimson[0]).toBeGreaterThan(0.7);
    expect(crimson[1]).toBeLessThan(0.2);
    expect(crimson[2]).toBeLessThan(0.2);
  });

  it("validates raw JSON and parses all 14 verified 5-seed heatmap.json files", () => {
    expect(parseHeatmapJson(null)).toBeNull();
    expect(parseHeatmapJson({ seeds: 5 })).toBeNull();

    const parsed = parseHeatmapJson({
      seeds: 5,
      window: ["07:40", "08:00"],
      edges: { e1: { f: 1.5, n: -2, d: -1 }, e2: { f: 0.3, n: 40, d: 12.4 } },
    });
    expect(parsed).not.toBeNull();
    expect(parsed!.edges.e1).toEqual({ f: 1, n: 0, d: 0 });
    expect(parsed!.edges.e2).toEqual({ f: 0.3, n: 40, d: 12.4 });

    const simulated = list.scenarios.filter((s) => s.status === "simulated" && s.data);
    expect(simulated).toHaveLength(14);
    for (const s of simulated) {
      const raw = JSON.parse(readFileSync(join(data, s.data!, "heatmap.json"), "utf8"));
      const hm = parseHeatmapJson(raw);
      expect(hm, s.id).not.toBeNull();
      expect(hm!.seeds, s.id).toBe(5);
      expect(hm!.window, s.id).toEqual(["07:40", "08:00"]);
      expect(Object.keys(hm!.edges).length, s.id).toBeGreaterThan(400);
    }
  });

  it("builds ribbon geometry and smoothly morphs edge colors between scenarios", () => {
    const net = JSON.parse(readFileSync(join(data, "today_school_rush", "network.json"), "utf8")) as NetworkJson;
    const hmToday = parseHeatmapJson(JSON.parse(readFileSync(join(data, "today_school_rush", "heatmap.json"), "utf8")))!;
    const hmRb = parseHeatmapJson(JSON.parse(readFileSync(join(data, "k4a_kreisverkehr_school_rush", "heatmap.json"), "utf8")))!;
    const layer = new HeatmapLayer(net, (x, y) => [x - 983.4, 606.2 - y]);
    expect(layer.loaded).toBe(false);
    layer.setData(hmToday);
    expect(layer.loaded).toBe(true);
    expect(layer.meta).toEqual({ seeds: 5, window: ["07:40", "08:00"] });
    const snap = layer.snapshotColors();
    expect(snap.size).toBeGreaterThan(400);

    layer.update(0);
    expect(layer.group.children[0].visible).toBe(false);
    layer.setData(hmRb, snap);
    layer.update(1, performance.now() + 150);
    expect(layer.group.children[0].visible).toBe(true);
    layer.update(1, performance.now() + 500);
    expect(layer.snapshotColors().size).toBeGreaterThan(400);
  });

  it("Python export_heatmap.py parses vehroutes exitTimes, filters 07:40-08:00, and averages seeds", () => {
    const script = `
import json, tempfile
from pathlib import Path
import sys
sys.path.insert(0, ${JSON.stringify(join(game, "tools"))})
import export_heatmap as eh

net = {
  "edges": [{"id": "e1", "lanes": [0]}, {"id": "e2", "lanes": [1]}],
  "lanes": [
    {"id": "e1_0", "k": "n", "len": 100.0, "spd": 10.0, "cls": 1},
    {"id": "e2_0", "k": "n", "len": 100.0, "spd": 10.0, "cls": 1},
  ]
}
ff = eh.motor_edge_freeflow(net)
assert ff == {"e1": 10.0, "e2": 10.0}, ff

xml = '''<routes>
  <vehicle id="v1" type="car" depart="1810.0">
    <route edges="e1 e2" exitTimes="1830.0 1840.0"/>
  </vehicle>
  <vehicle id="v_early" type="car" depart="100.0">
    <route edges="e1" exitTimes="120.0"/>
  </vehicle>
  <vehicle id="v_bike" type="bicycle" depart="1820.0">
    <route edges="e1" exitTimes="1920.0"/>
  </vehicle>
</routes>'''
with tempfile.TemporaryDirectory() as d:
  p = Path(d) / "vehroutes.xml"
  p.write_text(xml)
  st = eh.parse_vehroutes(p, ff, 1800.0, 3000.0)
  assert st == {"e1": (1, 20.0), "e2": (1, 10.0)}, st
  agg = eh.aggregate_seeds([st, st], ff)
  assert agg["e1"] == {"f": 0.5, "n": 1, "d": 10.0}, agg
  assert agg["e2"] == {"f": 1.0, "n": 1, "d": 0.0}, agg
print("OK")
`;
    const out = execFileSync("python3", ["-c", script], { encoding: "utf8" }).trim();
    expect(out).toBe("OK");
  });
});
