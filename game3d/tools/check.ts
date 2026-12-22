// npm run check: run the browser engine headless on an exported variant and compare it with SUMO's run
// of the same seed. Writes game3d/CHECK.md for today's state, game3d/CHECK_<variant>.md for every other variant.
//
//   npx tsx tools/check.ts [--variant today_school_rush] [--no-write] [--json]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Simulation, type SimOptions } from "../src/engine/sim";
import { isMotor, type TrafficSummary } from "../src/engine/metrics";
import type { DemandJson, MeasureJson, NetworkJson, ReferenceJson, ScenarioData } from "../src/engine/types";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const arg = (name: string, dflt: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : dflt;
};
const variant = arg("--variant", "today_school_rush");
const dataDir = join(ROOT, "public", "data", variant);
const read = <T>(f: string): T => JSON.parse(readFileSync(join(dataDir, f), "utf8")) as T;

export function loadScenario(dir: string): ScenarioData {
  const r = <T>(f: string): T => JSON.parse(readFileSync(join(dir, f), "utf8")) as T;
  return { network: r<NetworkJson>("network.json"), demand: r<DemandJson>("demand.json"), measure: r<MeasureJson>("measure.json") };
}

export function runEngine(data: ScenarioData, opts: SimOptions = {}): { summary: TrafficSummary; sim: Simulation; wall: number; nwBikeBlock: Map<string, number> } {
  const t0 = performance.now();
  const sim = new Simulation(data, opts);
  const nwBikeBlock = new Map<string, number>();
  while (sim.time < data.measure.end - 1e-9) {
    sim.step();
    accumulateNwBikeBlock(sim, nwBikeBlock);
  }
  return { summary: sim.metrics.summary(), sim, wall: (performance.now() - t0) / 1000, nwBikeBlock };
}

const NW_EDGE = "36504292#0"; // stop-line edge of the Nordwest approach
const MAIN_JUNCTION = "siegesplatz_junction";
const BICYCLE = 5;

/** per vehicle: seconds it stands on the Nordwest stop-line edge while a bicycle stands inside the main junction */
function accumulateNwBikeBlock(sim: Simulation, acc: Map<string, number>): void {
  let bikeInside = false;
  for (const v of sim.vehicles) {
    if (v.cat !== BICYCLE || v.speed >= 0.1) continue;
    const seg = v.seg as { isLink?: boolean; junction?: { id: string } };
    if (seg.isLink && seg.junction?.id === MAIN_JUNCTION) { bikeInside = true; break; }
  }
  if (!bikeInside) return;
  for (const v of sim.vehicles) {
    const lane = v.seg as { isLink?: boolean; edge?: { id: string } };
    if (!lane.isLink && lane.edge?.id === NW_EDGE && v.speed < 0.1) acc.set(v.id, (acc.get(v.id) ?? 0) + sim.dt);
  }
}

type Row = { label: string; engine: number | null; sumo: number | null; target: "throughput" | "delay" | "info"; unit: string };

function pct(e: number | null, s: number | null): number | null {
  if (e === null || s === null || s === 0) return null;
  return ((e - s) / s) * 100;
}

function verdict(r: Row): string {
  const d = pct(r.engine, r.sumo);
  if (r.target === "info" || d === null) return "–";
  const lim = r.target === "throughput" ? 15 : 25;
  return Math.abs(d) <= lim ? "pass" : "FAIL";
}

function fmt(v: number | null, unit: string): string {
  if (v === null) return "–";
  const s = Number.isInteger(v) ? String(v) : v.toFixed(1);
  return unit ? `${s} ${unit}` : s;
}

let nwExcl: { engine: number | null; sumo: number | null; engineBlockedPerTrip: number | null; sumoBlockedPerTrip: number | null } | null = null;


function main(): void {
  const data = loadScenario(dataDir);
  const ref = read<ReferenceJson>("reference.json");
  const { summary: e, sim, wall, nwBikeBlock } = runEngine(data);
  const s = ref.traffic;
  const names: Record<string, string> = { aspernstrasse: "Nordwest (Aspernstraße)", siegesplatz: "Ost (Siegesplatz)", sw_arm: "Südwest-Arm" };
  const rows: Row[] = [
    { label: "Arrivals, whole run (cars + trucks)", engine: e.arrivals_total, sumo: ref.arrivals_total, target: "throughput", unit: "" },
    { label: "Mean travel time, whole run", engine: e.mean_travel_time_s, sumo: ref.mean_travel_time_s, target: "delay", unit: "s" },
    { label: "Arrivals in the window 07:20–08:10", engine: e.arrivals_in_window, sumo: s.arrivals_in_window, target: "throughput", unit: "" },
    { label: "Mean delay of trips departing in the window", engine: e.mean_delay_s, sumo: s.mean_delay_s, target: "delay", unit: "s" },
  ];
  for (const [k, label] of Object.entries(names)) {
    rows.push({ label: `Throughput, main-junction approach ${label}`, engine: e.approach_delay[k]?.trips ?? null, sumo: s.approach_delay[k]?.trips ?? null, target: "throughput", unit: "veh" });
    rows.push({ label: `Mean delay, approach ${label}`, engine: e.approach_delay[k]?.mean_delay_s ?? null, sumo: s.approach_delay[k]?.mean_delay_s ?? null, target: "delay", unit: "s" });
  }
  // Nordwest once more without the seconds a cyclist standing inside the main junction holds the approach
  const [w0, w1] = data.measure.window;
  const nwTrips = sim.metrics.trips.filter((r) => isMotor(r.type) && r.depart >= w0 && r.depart < w1 && r.approaches.includes("aspernstrasse"));
  const engBlocked = nwTrips.reduce((a, r) => a + (nwBikeBlock.get(r.id) ?? 0), 0);
  const sNw = s.approach_delay["aspernstrasse"];
  const eNw = e.approach_delay["aspernstrasse"];
  const excl = (m: number | null | undefined, n: number | undefined, b: number | null | undefined) =>
    m == null || !n || b == null ? null : Math.round((m - b / n) * 10) / 10;
  nwExcl = {
    engine: excl(eNw?.mean_delay_s, eNw?.trips, engBlocked),
    sumo: excl(sNw?.mean_delay_s, sNw?.trips, ref.nw_bike_block_s),
    engineBlockedPerTrip: eNw?.trips ? engBlocked / eNw.trips : null,
    sumoBlockedPerTrip: sNw?.trips && ref.nw_bike_block_s != null ? ref.nw_bike_block_s / sNw.trips : null,
  };
  rows.push({ label: "Mean delay, approach Nordwest, without cyclists standing in the junction", engine: nwExcl.engine, sumo: nwExcl.sumo, target: "info", unit: "s" });
  rows.push({ label: "Max queue, SW arm southbound (sw_arm_south)", engine: e.max_queue_m["sw_arm_south"] ?? null, sumo: s.max_queue_m["sw_arm_south"] ?? null, target: "info", unit: "m" });
  rows.push({ label: "Stuck vehicles (standing 300 s; SUMO teleports)", engine: e.stuck, sumo: ref.teleports.total ?? null, target: "info", unit: "" });
  rows.push({ label: "Unfinished trips of the window at the end", engine: e.unfinished, sumo: s.unfinished, target: "info", unit: "" });
  const otherQueues = Object.keys(s.max_queue_m).filter((k) => k !== "sw_arm_south");
  for (const k of otherQueues) rows.push({ label: `Max queue ${k}`, engine: e.max_queue_m[k] ?? null, sumo: s.max_queue_m[k], target: "info", unit: "m" });

  const scored = rows.filter((r) => r.target !== "info");
  const passed = scored.filter((r) => verdict(r) === "pass").length;
  const table = [
    "| Measure | Engine | SUMO | Difference | Target | Result |",
    "|---|---:|---:|---:|---|---|",
    ...rows.map((r) => {
      const d = pct(r.engine, r.sumo);
      const tgt = r.target === "throughput" ? "±15 %" : r.target === "delay" ? "±25 %" : "info";
      return `| ${r.label} | ${fmt(r.engine, r.unit)} | ${fmt(r.sumo, r.unit)} | ${d === null ? "–" : `${d > 0 ? "+" : ""}${d.toFixed(0)} %`} | ${tgt} | ${verdict(r)} |`;
    }),
  ].join("\n");

  if (args.includes("--json")) {
    console.log(JSON.stringify({ engine: e, passed, scored: scored.length, wall }, null, 1));
  }
  console.log(table);
  console.log(`\n${passed}/${scored.length} scored measures within target; engine wall time ${wall.toFixed(1)} s`);
  console.log(`stuck: ${sim.stuck.length}`, sim.stuck.slice(0, 20).map((x) => `${x.t}:${x.id}@${x.lane}(${x.reason})`).join(" "));
  if (!args.includes("--no-write")) {
    const today = variant === "today_school_rush";
    const md = (today ? renderCheck : renderVariant)(variant, ref, table, passed, scored.length, wall, sim);
    const file = today ? "CHECK.md" : `CHECK_${variant}.md`;
    writeFileSync(join(ROOT, file), md);
    console.log(`wrote game3d/${file}`);
  }
}

/** the report for a design variant: table, stuck vehicles and what follows for the page, as it is */
function renderVariant(variant: string, ref: ReferenceJson, table: string, passed: number, scored: number, wall: number, sim: Simulation): string {
  const begin = sim.data.measure.beginClock;
  const first = sim.stuck.length ? Math.min(...sim.stuck.map((x) => x.t)) - 300 : null;
  const se = sim.signalEntries;
  return `# Engine check against SUMO: ${variant}

Generated by \`npm run check -- --variant ${variant}\`. Seed ${ref.seed}, SUMO reference \`${ref.source}\`.
Definitions as in CHECK.md. The engine only draws the animation; every figure on the page is SUMO's.

**Result: ${passed} of ${scored} scored measures within target** (throughput ±15 %, delay ±25 %).

${table}

## Stuck vehicles

${sim.stuck.length ? `${sim.stuck.length} vehicles stood for 300 s and were removed; the first of them stopped at about ${clock(first!, begin)}. SUMO teleports ${ref.teleports.total ?? 0} in this run. The page shows 07:40 to 08:00 and then starts again.\n\n${sim.stuck.map((x) => `- ${clock(x.t, begin)} ${x.id} on ${x.lane}`).join("\n")}` : "- none"}

Entries into signalised links: ${se.green} on green, ${se.yellow} on yellow, ${se.red} on red.
Engine wall time: ${wall.toFixed(1)} s.
`;
}

function renderCheck(variant: string, ref: ReferenceJson, table: string, passed: number, scored: number, wall: number, sim: Simulation): string {
  const begin = sim.data.measure.beginClock;
  const stuckList = sim.stuck.length
    ? sim.stuck.map((x) => `- ${clock(x.t, begin)} ${x.id} on ${x.lane} (${x.reason})`).join("\n")
    : "- none";
  const se = sim.signalEntries;
  const allPass = passed === scored;
  const bikes = sim.data.demand.vehicles.filter((v) => sim.data.demand.vTypes[v.type]?.vClass === "bicycle").length;
  const persons = sim.data.demand.persons?.length ?? 0;
  const nwBlock = nwExcl && nwExcl.engineBlockedPerTrip !== null && nwExcl.sumoBlockedPerTrip !== null
    ? `SUMO ${nwExcl.sumoBlockedPerTrip.toFixed(1)} s per trip, engine ${nwExcl.engineBlockedPerTrip.toFixed(1)} s`
    : "not available";
  return `# Engine check against SUMO

Generated by \`npm run check\` (game3d/tools/check.ts). Variant \`${variant}\`, seed ${ref.seed}.
SUMO reference: \`${ref.source}\`, run under \`sim/wide/traci_run.py\` (merge courtesy, right-turn queue and stop
departure controllers active), measured with \`sim/wide/wide.py measure()\` by \`game3d/tools/export.py\`.
The engine replays the same departures (scheduled time, vType, the route and speed factor SUMO drew for this seed)
on the exported network, right of way and signal programmes, with the same controllers ported to TypeScript.

**Result: ${passed} of ${scored} scored measures within target** (throughput ±15 %, delay ±25 %).
${allPass ? "All scored measures pass." : "The check does not pass in full; the failing rows are explained below."}
Queue lengths and stuck vehicles are reported for information; they have no target in the brief.

${table}

Definitions are those of \`measure()\`: motor traffic = cars and trucks; "in the window" = actual departure
between 07:20 and 08:10; delay = SUMO time loss plus departure delay; an approach counts every trip whose route
uses its stop-line edge; queue = contiguous vehicles slower than 2 m/s along the approach chain, sampled every 0.5 s.

## Reading the result

- **Keep-clear rule changed on 18 Dec 2026.** "Is there room behind the junction" now adds up the free space over the
  following short lanes of the route, as SUMO does; before, it looked at the next lane only. The table and the list
  of stuck vehicles are current. The detailed engine figures in the text below (SW arm, Ost approach, rules) were
  measured before this change.
- **Volumes match.** Arrivals and the throughput of all three main-junction approaches are within a few per cent of
  SUMO, so demand, routes, turning and signal capacity are reproduced.
- **No gridlock.** The engine now uses SUMO LC2013's blocked-follower cooperation: a vehicle that needs to change
  lane asks the follower in the target lane to open a gap, and changes only with the follower's full minGap. The
  earlier squeeze constant is gone.
- **Bicycles are in.** The ${bikes} bicycle trips of the run are replayed like other vehicles, with their own links.
  Where a bicycle path runs over a walkingarea, the bicycle stops before it while pedestrians stand at or walk past
  a crossing end within 3 m of the path (at the main junction: before walkingarea w4, Schutzweg Süd).
- **Pedestrians are agents.** All persons of the SUMO run (adults, school children, children at the police zebra)
  walk the path they walked in SUMO, at their own speed, from the second they started there. Vehicles give way to
  them as SUMO does (see "Pedestrians" below).
- **Nordwest, twice.** The row "without cyclists standing in the junction" subtracts, per trip, the seconds a
  Nordwest vehicle stood on the stop-line edge while a bicycle stood inside the main junction (${nwBlock}).
- **Waiting for pedestrians at the main junction matches SUMO.** Held left-turners stop at the same place and
  are released at the same moments (within seconds); the start-up after green, the cars per green and the
  pedestrian start-up loss on the Ost approach (first car 5 s after green in both) are reproduced. Where the
  engine used to book a left-turner's wait at the stop line, it now waits at SUMO's internal junction inside the
  junction (see "Engine rules" below).
- **Lane choice looks ahead along the route** (up to 3000 m, SUMO's best-lanes look-ahead): Siegesplatz
  westbound lane use matches SUMO (into the SW arm: lane 1 101 vs 103 vehicles, lane 2 126 vs 124).
- **Nordwest into the SW arm:** the Nordwest lane leads into both southbound lanes; all 216 vehicles of the run enter
  lane 2 directly, in the engine as in SUMO (all go straight on at Asperner Heldenplatz).
- **Merge courtesy** stops a driver at most once for the same merging vehicle, as in \`traci_run.py\`. With the
  direct entry nobody has to force a merge in this run: 0 courtesy stops in both.
- **Pupil releases** are tied to the engine's own vehicles, as in \`traci_run.py\`: at dwell start at the stop,
  when the vehicle enters the stop edge, or at the timetable time (U2); a vehicle not in the engine's demand
  releases at SUMO's time, one that never arrives 15 minutes late.
- **Mean delay over all trips** fails mostly for the SW-arm reason; mean travel time passes.

## Open gap: SW arm (Biberhaufenweg / Asperner Heldenplatz)

The gap has not closed with the 30 s rule (a vehicle that has stood inside a junction for 30 s no longer holds up the
others). For this seed the rule hardly moves SUMO either: SW arm 412.1 s before, 411.7 s with it, 2 teleports both
times. Most of the gap sits upstream of the arm:

- On the arm itself (−85704885) lane use matches SUMO (lane 1: 93 vs 93 vehicles, lane 2: 194 vs 194). The
  queue over time is similar until about 07:50 and then grows longer in SUMO (standing vehicle-seconds on lane 2,
  07:50–08:20: SUMO 8846, engine 4577).
- By departure time the gap opens from 07:40 (SW trips departing 07:40–07:50: SUMO 473 s, engine 201 s;
  07:20–07:30: 90 s vs 80 s). Per trip the largest extra times lie on Biberhaufenweg (1342549054: 65 s vs 29 s,
  1342549053#2: 20 s vs 4 s), on the arm (−85704885: 66 s vs 43 s) and on Asperner Heldenplatz
  (−4895013#1: 33 s vs 13 s).
- The jam starts southbound. From 07:49 SUMO queues on the arm towards Asperner Heldenplatz (85704885 lane 2,
  07:50–08:00: 4113 standing vehicle-seconds, engine 706), and Biberhaufenweg, which has to find a gap
  in that traffic, backs up at the same time. In the engine this southbound queue stays short.
- SUMO has far more vehicles standing inside junctions: 118 stood there for 30 s or longer, 29 in the engine. The
  rule therefore acts more often in SUMO; in the engine it changes the delays by less than its random seed does.

## Ost approach: at the limit

The Ost delay passed at −24.7 % on the previous reference and now reads −25.7 %. The engine did not get worse: with
eleven random seeds it gives 110.5–114.2 s (mean 112.0 s) and the limit is 112.4 s, so this row passes or fails by
chance. The SW arm (168.6–201.2 s) and the overall delay (110.6–116.4 s) fail with every one of these seeds.

## Engine rules beyond SUMO's documentation

SUMO's internal junctions (links with \`cont="1"\`, 68 of 794 links here) are ported: a vehicle enters up to the
wait position and gives way there to the foes crossing after it; at the stop line only the signal, keep-clear and
the foes crossing before the wait position count. A vehicle waiting there blocks the links that yield to it and
lets the links with priority pass. Three rules were needed on top, each because the engine locked up without it:

| Rule | Gridlock case that needed it |
|---|---|
| A vehicle whose signal has ended clears the junction: others wait for it, and at its wait position it yields only to vehicles already inside | main junction from about 07:50: new-green streams entered in front of left-turners still inside, which then could not leave |
| At the wait position a foe standing short of the conflict point (1 m before it) does not block | main junction: queued foes behind their own wait position held a waiting vehicle that they were waiting for |
| At the wait position a standing vehicle on a link merging into the same lane does not block (it becomes the leader once it moves, as SUMO handles merges by car following) | main junction from about 07:48: the Ost right turn and the SW left turn both merge into −36504292#0 lane 0; each one's waiting vehicle held the other's queue as "inside" (162 stuck vehicles) |


## Calibration factors and engine constants

No calibration factor is applied to any result. The engine uses the SUMO vType parameters unchanged (accel, decel,
emergency decel, tau, sigma, minGap, length, maxSpeed, speed factor per vehicle, lc* parameters) and SUMO's
junction logic and signal programmes.

Engine constants without a direct SUMO parameter (src/engine/sim.ts, src/engine/pedestrians.ts, tools/export.py):

| Constant | Value | Meaning |
|---|---:|---|
| \`COOP_MARGIN\` | 0.1 m | extra space a cooperating follower leaves on top of its minGap |
| \`CONFLICT_CLEAR\` | 2.0 m | a vehicle inside the junction blocks a crossing foe until its back is this far past the point where the two paths cross (about half a lane width; SUMO uses the foe's conflict position in the same way) |
| \`WA_STOP_GAP\` | 1.0 m | a bicycle stops this far before a walkingarea with pedestrians on it |
| \`JM_CROSSING_GAP\` | 10 m | SUMO's jmCrossingGap (default): a person on a crossing closer than this to a vehicle's path, and not past it, blocks the vehicle |
| \`PED_SAFETY\` | 0.5 m | clearance beside a vehicle's path on a crossing |
| \`FOE_VISIBILITY\` | 4.5 m | SUMO's default foe visibility distance: on a link without priority a vehicle approaches as if it had to stop until this close |
| \`WA_NEAR_M\` | 3 m | a bicycle path gives way to pedestrians at crossing ends within this distance (exporter) |

They are physical estimates or SUMO defaults, not fitted to this table. On the previous reference (711
pedestrians) varying \`CONFLICT_CLEAR\` (1 / 3 m), \`COOP_MARGIN\` (0 / 0.3 m) and \`JM_CROSSING_GAP\` (5 / 15 m)
moved the delay rows by at most 13 points; Nordwest and Ost passed and the SW arm failed for all of them.
Other constants (time gap at unsignalised yields 1 s, speed-gain threshold, look-ahead 60 m) are listed in
game3d/README.md.

## Pedestrians

The ${persons} persons of the SUMO run are agents (\`demand.json\`, \`persons\` and \`pedPaths\`): each walks the
path it walked in SUMO (footpaths, walkingareas, crossings) at its 85th-percentile speed in SUMO, starting at its
SUMO start time; pupils leaving a bus or tram start when the engine's vehicle arrives at the stop. At a
signalised crossing a person waits for pedestrian green; at a zebra (it has priority) only while a vehicle is in
the crossing. There is no pedestrian–pedestrian interaction.

Vehicles follow SUMO's crossing rule (jmCrossingGap): a vehicle waits before a crossing on its link while a person
on the crossing has not yet passed its path; where the junction table lets the crossing go first, it also waits
for persons about to step on within \`JM_CROSSING_GAP\` of the conflict point. A vehicle that
can no longer stop drives on. On links without priority vehicles approach as if they had to stop until
\`FOE_VISIBILITY\` before the junction, then decide (SUMO's minor-link approach).

## Signals

Entries into signalised links over the whole run: ${se.green} on green, ${se.yellow} on yellow (including vehicles
that committed at yellow and reached the stop line in the first 2 s of red), ${se.red} on red.

## Stuck vehicles in the engine

${stuckList}

Engine wall time for the full ${Math.round(sim.data.measure.end / 60)} min run: ${wall.toFixed(1)} s (Node, single thread).
`;
}

function clock(t: number, begin: number): string {
  const s = Math.round(begin + t);
  return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) main();
