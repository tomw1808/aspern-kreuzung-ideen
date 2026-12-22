import { describe, expect, it } from "vitest";
import { Controllers } from "../src/engine/controllers";
import type { Simulation } from "../src/engine/sim";

// a merger stuck in the kerb lane with one through-lane driver level with it, as in traci_run.py MergeCourtesy
function run(oncePerPair: boolean | undefined) {
  const car = (id: string, pos: number) => ({ id, pos, speed: 0, hold: null, holdBy: 0, remainingRouteHas: () => true });
  const merger = car("merger", 50);
  const follower = car("follower", 49);
  const lanes = new Map([["kerb", { veh: [merger] }], ["through", { veh: [follower] }]]);
  const sim = { net: { laneById: lanes, busStops: new Map() } } as unknown as Simulation;
  const c = new Controllers(sim, {
    merge_courtesy: {
      kerb_lane: "kerb", through_lane: "through", straight_edge: "ahead", zone_start_m: 20, merger_speed_ms: 1,
      behind_m: 25, max_yield_s: 6, yield_share: 1, once_per_pair: oncePerPair,
    },
    stop_departure: [], right_turn_queue: null,
  }, 1);
  let held = 0;
  for (let t = 0; t < 60; t += 0.5) {
    c.step(t, 0.5);
    if (follower.holdBy) held += 0.5;
  }
  return { stops: c.courtesy!.stops, repeats: c.courtesy!.repeatHolds, held };
}

describe("merge courtesy", () => {
  it("stops a driver only once for the same merger (default)", () => {
    expect(run(undefined)).toEqual({ stops: 1, repeats: 0, held: 6 });
  });
  it("repeats the stop when once_per_pair is off", () => {
    expect(run(false).repeats).toBeGreaterThan(5);
  });
});
