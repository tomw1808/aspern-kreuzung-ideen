// Debug helper: run to a time and list standing vehicles near a point.
//   npx tsx tools/debug.ts <time_s> [x y radius]
import { join } from "node:path";
import { loadScenario } from "./check";
import { Simulation } from "../src/engine/sim";
const [t, x, y, r] = process.argv.slice(2).map(Number);
const data = loadScenario(join(import.meta.dirname, "..", "public", "data", "today_school_rush"));
const sim = new Simulation(data);
sim.runUntil(t);
const p = { x: 0, y: 0, a: 0 };
const jx = x ?? sim.net.junctionById.get("siegesplatz_junction")!.x;
const jy = y ?? sim.net.junctionById.get("siegesplatz_junction")!.y;
const rad = r ?? 120;
const rows = [];
for (const v of sim.vehicles) {
  v.seg.pointAt(Math.min(v.pos, v.seg.len), p);
  if (Math.hypot(p.x - jx, p.y - jy) > rad) continue;
  const segId = v.seg.isLink ? `link ${(v.seg as any).from.id}->${(v.seg as any).to.id}` : (v.seg as any).id;
  rows.push(`${v.id.padEnd(28)} ${segId.padEnd(40)} pos ${v.pos.toFixed(1).padStart(6)} v ${v.speed.toFixed(1).padStart(4)} wait ${v.waiting.toFixed(0).padStart(4)} | ${v.why}`);
}
console.log(`t=${sim.time} running=${sim.vehicles.length} stuck=${sim.stuck.length}`);
for (const s of sim.net.signals.filter((s) => s.id === "siegesplatz_junction")) console.log(s.id, s.phase, s.stateString());
console.log(rows.sort().join("\n"));
