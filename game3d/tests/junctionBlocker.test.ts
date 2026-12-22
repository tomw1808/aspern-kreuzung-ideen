import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Simulation } from "../src/engine/sim";
import type { ScenarioData } from "../src/engine/types";

const dir = join(__dirname, "..", "public", "data", "today_school_rush");
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));

/** A car on its way over a junction, with another one standing on the conflict point of a crossing path. */
function open(waited: number, limit: number): boolean {
  const data = { network: read("network.json"), demand: read("demand.json"), measure: read("measure.json") } as ScenarioData;
  const sim = new Simulation(data, { ignoreJunctionBlocker: limit, controllers: false });
  while (sim.vehicles.length < 2) sim.step();
  const [ego, foe] = sim.vehicles;
  // a conflict of two unsignalled links where the first has priority, so only the standing car can close it
  const link = sim.net.links.find((l) => !l.tl && l.st === "M" && l.contPos === undefined && l.foes.some((f) => l.foeConflict.has(f)))!;
  const path = link.foes.find((f) => link.foeConflict.has(f))!;
  foe.pos = link.foeConflict.get(path)!;
  foe.speed = 0;
  foe.waiting = waited;
  path.veh.push(foe);
  return (sim as unknown as { linkOpen: (...a: unknown[]) => boolean }).linkOpen(ego, link, 5, 5, false);
}

describe("a car standing inside a junction (SUMO --ignore-junction-blocker)", () => {
  it("holds up crossing traffic until the limit, then they go round", () => {
    expect(open(29.5, 30)).toBe(false);
    expect(open(30, 30)).toBe(true);
  });
  it("holds it up for ever without a limit", () => {
    expect(open(250, Infinity)).toBe(false);
  });
  it("does not block a merging link at the stop line once the foe is already on the target lane", () => {
    const data = { network: read("network.json"), demand: read("demand.json"), measure: read("measure.json") } as ScenarioData;
    const sim = new Simulation(data, { controllers: false });
    while (sim.vehicles.length < 2) sim.step();
    const [ego, foe] = sim.vehicles;
    const link = sim.net.laneById.get("36504292#0_0")!.out.find((l) => l.to.id === "85704885_2")!;
    const mergeFoe = link.foes.find((f) => f.to === link.to)!;
    // advance until the NW straight signal is green so only the merging foe can close it
    while (link.tl!.state(link.tli).toLowerCase() !== "g") sim.step();
    foe.speed = 0;
    foe.waiting = 0;
    mergeFoe.partial.push(foe);
    const openWhenOnTarget = (sim as unknown as { linkOpen: (...a: unknown[]) => boolean }).linkOpen(ego, link, 5, 5, false);
    mergeFoe.partial.length = 0;
    mergeFoe.veh.push(foe);
    const openWhenOnFoeLink = (sim as unknown as { linkOpen: (...a: unknown[]) => boolean }).linkOpen(ego, link, 5, 5, false);
    expect(openWhenOnTarget).toBe(true);
    expect(openWhenOnFoeLink).toBe(false);
  });
  it("swaps two stopped vehicles wanting each other's lane when blocked by minGap", () => {
    const data = { network: read("network.json"), demand: read("demand.json"), measure: read("measure.json") } as ScenarioData;
    const sim = new Simulation(data, { controllers: false });
    while (sim.vehicles.length < 2) sim.step();
    const [a, b] = sim.vehicles;
    const l1 = sim.net.laneById.get("85704885_1")!;
    const l2 = sim.net.laneById.get("85704885_2")!;
    a.seg.remove(a);
    b.seg.remove(b);
    a.seg = l1;
    a.pos = 50;
    a.speed = 0;
    b.seg = l2;
    b.pos = 50 - a.length - b.minGap + 0.5; // rear-to-front gap is minGap - 0.5: blocked, yet |pos| > length
    b.speed = 0;
    l1.insertSorted(a);
    l2.insertSorted(b);
    a.forceLane = l2;
    b.forceLane = l1;
    const lc = (sim as unknown as { laneChange: (v: unknown) => void }).laneChange.bind(sim);
    lc(a); // records wish
    lc(b); // sees mutual block and swaps
    expect(a.seg).toBe(l2);
    expect(b.seg).toBe(l1);
  });
});
