// Which minute shows the junction busy in both states? Vehicles and young people near the junction over time, engine run.
//   npx tsx tools/busy.ts [from s] [to s]
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Simulation } from "../src/engine/sim";
import { loadScenario } from "./check";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "data");
const [from, to] = [Number(process.argv[2] ?? 1500), Number(process.argv[3] ?? 3000)];
const rows = new Map<number, string[]>();
for (const v of ["today_school_rush", "k4a_kreisverkehr_school_rush"]) {
  const s = new Simulation(loadScenario(join(root, v)));
  while (s.time < to) {
    s.step();
    if (s.time < from || s.time % 20 > 1e-9) continue;
    const a = new Float32Array(s.vehicles.length * 6 + 6);
    const n = s.snapshot(a);
    const p = new Float32Array(s.peds.active.length * 5 + 5);
    const k = s.peds.snapshot(p);
    let cars = 0;
    let young = 0;
    for (let i = 0; i < n; i++) if (Math.hypot(a[i * 6 + 2] - 983, a[i * 6 + 3] - 603) < 55) cars++;
    for (let i = 0; i < k; i++) if (p[i * 5 + 1] > 0 && Math.hypot(p[i * 5 + 2] - 990, p[i * 5 + 3] - 600) < 50) young++;
    rows.set(s.time, [...(rows.get(s.time) ?? []), `${String(cars).padStart(3)} cars ${String(young).padStart(3)} young`]);
  }
}
const begin = 7 * 3600 + 600;
for (const [t, r] of rows) console.log(`${t} ${new Date((begin + t) * 1000).toISOString().slice(11, 19)} ${r.join(" | ")}`);
