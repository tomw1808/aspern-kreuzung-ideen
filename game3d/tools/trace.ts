// Trace the front vehicles of given lanes over time.
//   npx tsx tools/trace.ts <from> <to> <every> <lane> [lane ...]
import { join } from "node:path";
import { loadScenario } from "./check";
import { Simulation } from "../src/engine/sim";
const [a, b, every, ...lanes] = process.argv.slice(2);
const data = loadScenario(join(import.meta.dirname, "..", "public", "data", "today_school_rush"));
const sim = new Simulation(data);
sim.runUntil(Number(a));
while (sim.time < Number(b)) {
  const sig = sim.net.signalById.get("siegesplatz_junction")!;
  const out = [`t=${sim.time} ph=${sig.phase} ${sig.stateString()}`];
  for (const id of lanes) {
    const lane = sim.net.laneById.get(id)!;
    const vs = lane.veh.slice(-3).reverse();
    out.push(`  ${id} n=${lane.veh.length}: ` + vs.map((v) => `${v.id}@${v.pos.toFixed(1)} v=${v.speed.toFixed(1)} [${v.why}]`).join(" ; "));
  }
  console.log(out.join("\n"));
  sim.runUntil(sim.time + Number(every));
}
