import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ringHasGap } from "../src/engine/junctions";
import { cooperate, laneChange } from "../src/engine/laneChange";
import { Edge, Lane, type Link } from "../src/engine/network";
import { Simulation } from "../src/engine/sim";
import type { ScenarioData } from "../src/engine/types";

const load = (scenario: string): ScenarioData => {
  const dir = join(__dirname, "..", "public", "data", scenario);
  const read = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));
  return { network: read("network.json"), demand: read("demand.json"), measure: read("measure.json") } as ScenarioData;
};

describe("lane changing and cooperative yielding", () => {
  it("performs a strategic lane change into a neighbouring lane that continues further", () => {
    const sim = new Simulation(load("today_school_rush"), { controllers: false });
    while (sim.vehicles.length < 1) sim.step();
    const v = sim.vehicles[0];
    const l1 = sim.net.laneById.get("85704885_1")!;
    const l2 = sim.net.laneById.get("85704885_2")!;
    v.seg.remove(v);
    v.seg = l1;
    v.pos = l1.len - 20;
    v.speed = 8;
    v.bestRi = v.ri;
    v.best.clear();
    v.best.set(l1.idx, l1.len); // current lane ends at the junction
    v.best.set(l2.idx, l2.len + 500); // left lane continues along the route
    l1.insertSorted(v);
    l2.veh.length = 0;

    laneChange(sim, v);
    expect(v.seg).toBe(l2);
  });

  it("asks a blocking follower to yield cooperatively and slows it via cooperate()", () => {
    const sim = new Simulation(load("today_school_rush"), { controllers: false });
    while (sim.vehicles.length < 2) sim.step();
    const [changer, follower] = sim.vehicles;
    const l1 = sim.net.laneById.get("85704885_1")!;
    const l2 = sim.net.laneById.get("85704885_2")!;
    changer.seg.remove(changer);
    follower.seg.remove(follower);
    l1.veh.length = 0;
    l2.veh.length = 0;

    changer.seg = l1;
    changer.pos = l1.len - 15; // urgent: close to lane end
    changer.speed = 6;
    changer.bestRi = changer.ri;
    changer.best.clear();
    changer.best.set(l1.idx, l1.len);
    changer.best.set(l2.idx, l2.len + 500);
    l1.insertSorted(changer);

    follower.seg = l2;
    follower.pos = (changer.pos * l2.len) / l1.len - changer.length - follower.minGap - 1; // close behind, unsafe at speed
    follower.speed = 12;
    l2.insertSorted(follower);

    laneChange(sim, changer);
    expect(changer.seg).toBe(l1); // blocked for now
    expect(follower.coopLeader).toBe(changer);
    expect(follower.coopUntil).toBeGreaterThan(sim.time);

    // cooperating follower reduces its desired speed to open space behind the changer
    const slowed = cooperate(sim.dt, follower, changer, follower.allowed(l2));
    expect(slowed).toBeLessThan(follower.speed);
  });

  it("changes lanes for speed gain when the current lane has a slow leader and the neighbour is free", () => {
    const sim = new Simulation(load("today_school_rush"), { controllers: false });
    while (sim.vehicles.length < 2) sim.step();
    const [ego, slow] = sim.vehicles;
    const l1 = sim.net.laneById.get("85704885_1")!;
    const l2 = sim.net.laneById.get("85704885_2")!;
    ego.seg.remove(ego);
    slow.seg.remove(slow);
    l1.veh.length = 0;
    l2.veh.length = 0;

    ego.seg = l1;
    ego.pos = 30;
    ego.speed = 10;
    ego.bestRi = ego.ri;
    ego.best.clear();
    ego.best.set(l1.idx, 500);
    ego.best.set(l2.idx, 500);
    l1.insertSorted(ego);

    slow.seg = l1;
    slow.pos = 55;
    slow.speed = 2;
    l1.insertSorted(slow);

    for (let i = 0; i < 6 && ego.seg === l1; i++) laneChange(sim, ego);
    expect(ego.seg).toBe(l2);
  });
});

describe("roundabout ringHasGap", () => {
  it("blocks entry when a closed roundabout ring has less than two vehicle lengths free", () => {
    const sim = new Simulation(load("k4a_kreisverkehr_school_rush"), { controllers: false });
    while (sim.vehicles.length < 2) sim.step();
    const [ego, blocker] = sim.vehicles;
    const ringEdge = sim.net.edges.find((e) => e.ring)!;
    const ringLane = ringEdge.lanes[0];

    // empty closed ring has plenty of space
    for (const e of sim.net.edges) if (e.ring) for (const l of e.lanes) l.veh.length = 0;
    expect(ringHasGap(ringLane, ego)).toBe(true);

    // pack the closed ring until free < 2 * (ego.length + ego.minGap)
    const fake = { length: 1000, minGap: 2 } as typeof blocker;
    ringLane.veh.push(fake);
    expect(ringHasGap(ringLane, ego)).toBe(false);
    ringLane.veh.length = 0;
  });

  it("never blocks an open outer spiral lane whose chain exits without looping back", () => {
    const sim = new Simulation(load("today_school_rush"), { controllers: false });
    while (sim.vehicles.length < 1) sim.step();
    const ego = sim.vehicles[0];

    // short open spiral ring segment (12.5 m < 2 * (4.5 + 2.5) = 14 m) leading to an exit edge (ring = false)
    const spiralEdge = new Edge(900, "spiral_ring", "", "");
    spiralEdge.ring = true;
    const spiralLane = new Lane(900, "spiral_ring_0", "n", 12.5, 10, 3.5, 0xffffffff, [0, 0, 12.5, 0]);
    spiralLane.edge = spiralEdge;
    spiralEdge.lanes.push(spiralLane);

    const exitEdge = new Edge(901, "spiral_exit", "", "");
    exitEdge.ring = false;
    const exitLane = new Lane(901, "spiral_exit_0", "n", 40, 10, 3.5, 0xffffffff, [12.5, 0, 52.5, 0]);
    exitLane.edge = exitEdge;
    exitEdge.lanes.push(exitLane);

    spiralLane.out.push({ to: exitLane, len: 5, veh: [] } as unknown as Link);

    expect(ringHasGap(spiralLane, ego)).toBe(true);
  });
});
