import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Signal, isGreen, isRed } from "../src/engine/signals";
import type { NetTlsJson, NetworkJson } from "../src/engine/types";
import { lies, type GroundJson } from "../src/world/ground";
import { buildCrossingChecker, hasCarLight, layoutSignals } from "../src/world/signals";

const tls: NetTlsJson = {
  id: "t",
  active: "p",
  junction: null,
  labels: {},
  programs: {
    p: {
      offset: 0,
      type: "static",
      phases: [
        { d: 30, s: "GGrr" },
        { d: 3, s: "yyrr" },
        { d: 20, s: "rrGg" },
        { d: 3, s: "rryy" },
      ],
    },
  },
};

function run(sig: Signal, seconds: number, dt = 0.5, t0 = 0): number {
  let t = t0;
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    t += dt;
    sig.advance(dt, t);
  }
  return t;
}

describe("fixed-time signal", () => {
  it("gives the state per link index through the cycle", () => {
    const s = new Signal(tls);
    expect([0, 1, 2, 3].map((i) => s.state(i))).toEqual(["G", "G", "r", "r"]);
    run(s, 30);
    expect(s.stateString()).toBe("yyrr");
    run(s, 3);
    expect(s.state(2)).toBe("G");
    expect(s.state(3)).toBe("g");
    expect(isGreen(s.state(3)) && isRed(s.state(0))).toBe(true);
    run(s, 23);
    expect(s.phase).toBe(0);
    expect(s.cycle).toBe(1);
  });

  it("applies edited durations only from the next cycle", () => {
    const s = new Signal(tls, true);
    let t = run(s, 10); // inside phase 0 of cycle 0
    s.setDurations([40, 3, 20, 3]);
    t = run(s, 20.5, 0.5, t); // 30.5 s: the running cycle keeps 30 s
    expect(s.phase).toBe(1);
    expect(s.pendingDurations()).toEqual([40, 3, 20, 3]);
    t = run(s, 25.5, 0.5, t); // 56 s: cycle 1 starts with the new durations
    expect(s.cycle).toBe(1);
    expect(s.pendingDurations()).toBeNull();
    t = run(s, 39.5, 0.5, t);
    expect(s.phase).toBe(0); // still green after 39.5 s of the new 40 s phase
    run(s, 0.5, 0.5, t);
    expect(s.phase).toBe(1);
    const starts = s.log.filter((e) => e.phase === 0).map((e) => [e.cycle, e.duration]);
    expect(starts).toEqual([
      [0, 30],
      [1, 40],
    ]);
  });

  it("rejects a wrong number of phases", () => {
    const s = new Signal(tls);
    expect(() => s.setDurations([10, 3])).toThrow();
  });
});

const DATA_ROOT = join(__dirname, "..", "public", "data");
const VARIANTS: string[] = (JSON.parse(readFileSync(join(DATA_ROOT, "index.json"), "utf8")) as { variants: string[] }).variants;

describe("signal mast layout across all variants", () => {
  for (const variant of VARIANTS) {
    it(`${variant}: zero masts on roadway, cycle path or crossing, and every signalised car lane is covered`, () => {
      const dir = join(DATA_ROOT, variant);
      const net = JSON.parse(readFileSync(join(dir, "network.json"), "utf8")) as NetworkJson;
      const ground = JSON.parse(readFileSync(join(dir, "ground.json"), "utf8")) as GroundJson;
      const layout = layoutSignals(net, ground);
      const onRoad = lies(ground, ["asphalt", "parking"]);
      const onBike = lies(ground, ["bike"]);
      const onXing = buildCrossingChecker(net, 0.2, 0.15);

      const badMasts = layout.masts.filter((m) => onRoad(m.x, m.y) || onBike(m.x, m.y) || onXing(m.x, m.y));
      expect(badMasts, `${variant} masts on roadway/bike/crossing: ${JSON.stringify(badMasts.slice(0, 5))}`).toEqual([]);

      const covered = new Set<number>();
      for (const h of layout.heads) for (const li of h.lanes) covered.add(li);
      const missing = layout.carSignalLanes.filter((li) => !covered.has(li));
      expect(missing).toEqual([]);

      // Tram-only and bus-only links are never treated as car signals.
      for (const l of net.links) {
        if ((l.cls & (1 | 2)) === 0) expect(hasCarLight(net, l)).toBe(false);
      }

      // BP station junction (28150536): wire-hung overhead lights + westbound right-pole heads.
      const wirePoles = layout.masts.filter((m) => m.kind === "wire_pole");
      expect(wirePoles.length).toBe(4);
      expect(layout.wires.length).toBeGreaterThanOrEqual(4);
      expect(layout.hanging.length).toBe(4);
      const wbEdge = net.edges.findIndex((e) => e.id === "-1324721875");
      const wbPole = wirePoles.find((m) => m.ref.startsWith(`${wbEdge}|`));
      expect(wbPole?.postHeads).toBeGreaterThan(0);
    });
  }

  it("today: Siegesplatz approaches use arrow lamps and deduplicate identical lane signals", () => {
    const dir = join(DATA_ROOT, "today_school_rush");
    const net = JSON.parse(readFileSync(join(dir, "network.json"), "utf8")) as NetworkJson;
    const ground = JSON.parse(readFileSync(join(dir, "ground.json"), "utf8")) as GroundJson;
    const layout = layoutSignals(net, ground);
    const eastEdge = net.edges.findIndex((e) => e.id === "449054471#0");
    const eastMast = layout.masts.find((m) => m.ref === `${eastEdge}|siegesplatz_junction`)!;
    expect(eastMast.kind).toBe("car_arm");
    // 3 car lanes on 449054471#0, but lanes _1 and _2 share one left-turn signal -> 2 distinct heads per set
    expect(eastMast.postHeads).toBe(2);
    expect(eastMast.armHeads).toBe(2);
    const eastHeads = layout.heads.filter((h) => !h.walker && h.lanes.some((li) => net.lanes[li].e === eastEdge));
    expect(eastHeads.every((h) => h.arrow === "left" || h.arrow === "right")).toBe(true);
  });
});
