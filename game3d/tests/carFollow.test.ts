import { describe, expect, it } from "vitest";
import { krauss, safeFollowSpeed, stopSpeed, type CfParams } from "../src/engine/carFollow";
import { Simulation } from "../src/engine/sim";
import type { ScenarioData, VTypeJson } from "../src/engine/types";

const car: CfParams = { accel: 2.6, decel: 4.5, emergencyDecel: 9, tau: 1, sigma: 0 };

function vType(over: Partial<VTypeJson>): VTypeJson {
  return {
    length: 5, minGap: 2.5, accel: 2.6, decel: 4.5, emergencyDecel: 9, tau: 1, sigma: 0.5, maxSpeed: 55.56,
    vClass: "passenger", speedDev: 0.1, width: 1.8, lcStrategic: 1, lcCooperative: 1, lcSpeedGain: 1,
    lcKeepRight: 1, lcLookaheadLeft: 2, lcAssertive: 1, guiShape: "passenger", ...over,
  };
}

/** one straight single-lane edge of 1 km at 50 km/h; a slow truck departs first, a car 5 s later */
function straightLane(): ScenarioData {
  return {
    network: {
      meta: { netOffset: "0,0", convBoundary: [0, -5, 1000, 5], origBoundary: "", proj: "", classes: { passenger: 1, truck: 2 } },
      edges: [{ id: "a", name: "", type: "", from: "A", to: "B", lanes: [0] }],
      lanes: [{ id: "a_0", k: "n", len: 1000, spd: 13.89, w: 3.2, cls: 3, sh: [0, 0, 1000, 0], e: 0, i: 0 }],
      links: [],
      junctions: [],
      tls: [],
      busStops: [],
    },
    demand: {
      seed: 1,
      vTypes: { car: vType({}), truck: vType({ length: 10, maxSpeed: 8, accel: 1.3, decel: 4, vClass: "truck" }) },
      vehicles: [
        { id: "truck", t: 0, type: "truck", r: [0], sf: 1, dl: "best", ds: "max", line: null, stops: null, chosen: true },
        { id: "car", t: 5, type: "car", r: [0], sf: 1, dl: "best", ds: "max", line: null, stops: null, chosen: true },
      ],
    },
    measure: {
      concept: "test", scenario: "straight", beginClock: 0, end: 300, window: [0, 300], step: 0.5, timeToTeleport: 300,
      mainJunction: "", mainApproaches: {}, queueChains: {}, queueSpeed: 2, queueGap: 15,
      controllers: { merge_courtesy: null, stop_departure: [], right_turn_queue: null },
    },
  };
}

describe("Krauss car following", () => {
  it("stops within the given distance when braking at decel", () => {
    let v = 13.89;
    let d = 40;
    const dt = 0.5;
    for (let i = 0; i < 100 && v > 0; i++) {
      v = krauss(car, v, Math.min(v + car.accel * dt, stopSpeed(car, d, dt)), dt, 0);
      d -= v * dt;
    }
    expect(v).toBe(0);
    // the discrete 0.5 s stop manoeuvre ends within the engine's position tolerance (POS_EPS = 0.1 m)
    expect(d).toBeGreaterThanOrEqual(-0.1);
    expect(d).toBeLessThan(0.5);
  });

  it("safe speed is zero without a gap and grows with the gap", () => {
    expect(safeFollowSpeed(car, 0, 0, 4.5)).toBe(0);
    expect(safeFollowSpeed(car, 20, 0, 4.5)).toBeGreaterThan(safeFollowSpeed(car, 10, 0, 4.5));
    expect(safeFollowSpeed(car, 10, 10, 4.5)).toBeGreaterThan(safeFollowSpeed(car, 10, 0, 4.5));
  });

  it("on a straight lane the car closes up to a slow truck, never overlaps it and settles at its speed", () => {
    const sim = new Simulation(straightLane(), { controllers: false });
    let minGap = Infinity;
    let seenBoth = false;
    let carTop = 0;
    while (sim.time < 120) {
      sim.step();
      const truck = sim.vehicles.find((v) => v.id === "truck");
      const c = sim.vehicles.find((v) => v.id === "car");
      if (truck && c) {
        seenBoth = true;
        minGap = Math.min(minGap, truck.pos - truck.length - c.pos);
        carTop = Math.max(carTop, c.speed);
      }
    }
    const truck = sim.vehicles.find((v) => v.id === "truck")!;
    const c = sim.vehicles.find((v) => v.id === "car")!;
    expect(seenBoth).toBe(true);
    expect(minGap).toBeGreaterThan(0); // no collision at any step
    expect(carTop).toBeGreaterThan(truck.speed); // the car first drives faster than the truck
    expect(c.speed).toBeLessThanOrEqual(8 + 1e-6); // and then cannot pass on a single lane
    expect(Math.abs(c.speed - truck.speed)).toBeLessThan(1.5);
    const gap = truck.pos - truck.length - c.pos;
    expect(gap).toBeGreaterThan(c.minGap * 0.8);
    expect(gap).toBeLessThan(c.minGap + c.speed * 1.5 + 5); // follows at roughly minGap + v * tau
  });

  it("is deterministic for the same seed", () => {
    const a = new Simulation(straightLane(), { controllers: false });
    const b = new Simulation(straightLane(), { controllers: false });
    for (let i = 0; i < 200; i++) {
      a.step();
      b.step();
    }
    expect(a.vehicles.map((v) => [v.pos, v.speed])).toEqual(b.vehicles.map((v) => [v.pos, v.speed]));
  });
});
