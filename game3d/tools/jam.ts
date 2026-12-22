// Finds where a jam starts in the browser engine: npx tsx tools/jam.ts <variant> [from] [to] [edge-prefix]
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { Simulation } from "../src/engine/sim";
const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "data", process.argv[2]);
const r = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));
const sim = new Simulation({ network: r("network.json"), demand: r("demand.json"), measure: r("measure.json") });
const from = Number(process.argv[3] ?? 2400);
const to = Number(process.argv[4] ?? 2900);
const pre = process.argv[5] ?? "k4_";
const still = new Map<string, number>();
while (sim.time < to) {
  sim.step();
  for (const v of sim.vehicles) still.set(v.id, v.speed < 0.1 ? (still.get(v.id) ?? 0) + sim.dt : 0);
  if (sim.time >= from && Math.abs(sim.time % 30) < 1e-6) {
    const rows = sim.vehicles
      .map((v) => {
        const s = v.seg as unknown as { id?: string; isLink?: boolean; from?: { id: string }; to?: { id: string }; junction?: { id: string } };
        return { v, where: s.isLink ? `[${s.from?.id}>${s.to?.id}]` : (s.id ?? "?"), t: still.get(v.id) ?? 0 };
      })
      .filter((x) => x.where.includes(pre) && x.t > 8)
      .sort((a, b) => b.t - a.t);
    if (rows.length) console.log(sim.time, rows.slice(0, 14).map((x) => `${x.v.id}@${x.where}:${x.v.pos.toFixed(0)} ${x.t}s (${x.v.why})`).join(" | "));
  }
}
