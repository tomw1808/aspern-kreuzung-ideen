import { describe, expect, it } from "vitest";
import { firstCrossing, type Seg } from "../src/engine/network";
import { Pedestrians } from "../src/engine/pedestrians";
import type { Crossing, Network } from "../src/engine/network";

function seg(flat: number[], len?: number): Seg {
  const n = flat.length / 2;
  const cum = new Float64Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(flat[2 * i] - flat[2 * i - 2], flat[2 * i + 1] - flat[2 * i - 1]);
  return { shape: Float64Array.from(flat), cum, geomLen: cum[n - 1], len: len ?? cum[n - 1] } as unknown as Seg;
}

describe("conflict points between junction paths", () => {
  it("finds where a foe path crosses, as a position on the foe", () => {
    const foe = seg([0, 0, 10, 0]); // west to east
    const mine = seg([4, -5, 4, 5]); // south to north at x = 4
    expect(firstCrossing(foe, mine)).toBeCloseTo(4, 6);
    expect(firstCrossing(mine, foe)).toBeCloseTo(5, 6);
  });

  it("scales to the lane length when the drawn shape is shorter or longer", () => {
    const foe = seg([0, 0, 10, 0], 12);
    const mine = seg([5, -1, 5, 1]);
    expect(firstCrossing(foe, mine)).toBeCloseTo(6, 6);
  });

  it("returns null for paths that do not cross", () => {
    expect(firstCrossing(seg([0, 0, 10, 0]), seg([0, 2, 10, 2]))).toBeNull();
  });
});

describe("pedestrian agents", () => {
  // one zebra (no signal) 6 m long, crossed by a path from (0, -10) to (0, 10); walkingarea w1 before it
  const crossing = { id: "c0", tl: null, tli: -1, shape: [0, -3, 0, 3], width: 4 } as unknown as Crossing;
  const net = { lanes: [], junctions: [{ crossings: [crossing] }] } as unknown as Network;
  const path = { pts: [0, -10, 0, 10], gates: [{ s: 7, c: "c0", len: 6, dir: 1 }], was: [{ s0: 5, s1: 7, wa: "w1", pc: null, nc: "c0" }] };
  const mk = () => new Pedestrians(net, [{ id: "p", t: 0, k: 1, v: 1, p: 0 }], [path]);

  it("waits before a zebra while it is not clear, then walks over it", () => {
    const peds = mk();
    let clear = false;
    peds.zebraClear = () => clear;
    for (let t = 0; t < 10; t += 0.5) peds.step(t, 0.5);
    const p = peds.persons[0];
    expect(p.waiting).toBe(true);
    expect(p.s).toBeCloseTo(6.7, 5);
    expect(peds.walkingAreaBusy("w1", ["c0"])).toBe(true);
    expect(peds.walkingAreaBusy("w1", ["c9"])).toBe(false);
    expect(peds.occupied(crossing)).toBe(false);
    clear = true;
    for (let t = 10; t < 13; t += 0.5) peds.step(t, 0.5);
    expect(peds.occupied(crossing)).toBe(true);
    expect(peds.onCrossing.get(crossing)![0].x).toBeCloseTo(p.s - 7, 5);
    for (let t = 13; t < 30; t += 0.5) peds.step(t, 0.5);
    expect(p.done).toBe(true);
    expect(peds.active.length).toBe(0);
  });

  it("counts as approaching an open crossing within reach", () => {
    const peds = mk();
    peds.step(0, 0.5);
    peds.step(0.5, 0.5);
    const a = peds.approaching.get(crossing)!;
    expect(a.length).toBe(1);
    expect(a[0].d).toBeCloseTo(6, 5);
  });
});

describe("pupil pulses", () => {
  const crossing = { id: "c0", tl: null, tli: -1, shape: [0, -3, 0, 3], width: 4 } as unknown as Crossing;
  const net = { lanes: [], junctions: [{ crossings: [crossing] }] } as unknown as Network;
  const path = { pts: [0, -200, 0, 200], gates: [], was: [] };
  it("starts a pulse's persons only when it is released, keeping their offsets", () => {
    const persons = [
      { id: "pt_stop_child.0.0", t: 100, k: 1, v: 1, p: 0, b: 0 },
      { id: "pt_stop_child.0.1", t: 102, k: 1, v: 1, p: 0, b: 0 },
      { id: "walker", t: 1, k: 0, v: 1, p: 0 },
    ];
    const peds = new Pedestrians(net, persons, [path], [{ k: 0, trigger: "stop", vehicle: "bus.0", edge: "e", time: 90 }]);
    for (let t = 0; t < 50; t += 0.5) peds.step(t, 0.5);
    expect(peds.active.length).toBe(1);
    peds.release(0, 50);
    peds.step(50, 0.5);
    expect(peds.active.length).toBe(2);
    peds.step(50.5, 0.5);
    peds.step(51, 0.5);
    peds.step(51.5, 0.5);
    peds.step(52, 0.5);
    expect(peds.active.length).toBe(3);
    expect(peds.all).toBe(3);
  });
});
