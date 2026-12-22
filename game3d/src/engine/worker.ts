// Web Worker: runs the simulation off the main thread and posts vehicle frames and signal states.

import { SECTIONS } from "./constants";
import { Simulation } from "./sim";
import type { ScenarioData } from "./types";

export type ToWorker =
  | { type: "init"; base: string }
  | { type: "run"; running: boolean }
  | { type: "speed"; speed: number }
  | { type: "setDurations"; tl: string; durations: number[] }
  | { type: "seek"; time: number }
  /** start again from the beginning and run ahead to this time (the demand stays loaded) */
  | { type: "restart"; time: number };

export interface SignalInfo {
  id: string;
  phase: number;
  elapsed: number;
  durations: number[];
  pending: number[] | null;
  cycle: number;
  log: { t: number; phase: number; cycle: number; duration: number }[];
}

export type FromWorker =
  | { type: "ready"; time: number; beginClock: number; end: number; lines: string[] }
  | {
      type: "frame";
      time: number;
      n: number;
      buf: Float32Array;
      sec: Float32Array; // articulated sections [uid, cat, section, cx, cy, heading]
      nSec: number;
      states: string[]; // per signal, in network order
      peds: Float32Array; // 5 floats per walking person: uid, child, x, y, heading
      nPeds: number;
      main: SignalInfo | null;
      running: number;
      stuck: number;
      arrived: number;
      stoppedAtStops: string[];
      signalEntries: { green: number; yellow: number; red: number; unwarned: number };
      redStanding: number; // vehicles standing at a red stop line right now
    }
  | { type: "error"; message: string };

const ctx = self as unknown as {
  postMessage(msg: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<ToWorker>) => void) | null;
};

let sim: Simulation | null = null;
let data: ScenarioData | null = null;
let running = false;
let speed = 1;
let lastReal = 0;
let debt = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let mainId = "siegesplatz_junction";

async function load(base: string): Promise<ScenarioData> {
  const get = async (f: string) => {
    const r = await fetch(`${base}/${f}`);
    if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
    return r.json();
  };
  const [network, demand, measure] = await Promise.all([get("network.json"), get("demand.json"), get("measure.json")]);
  return { network, demand, measure };
}

/** front vehicles standing within 3 m of a stop line whose every signalised link is red */
function redStanding(s: Simulation): number {
  let n = 0;
  for (const lane of s.net.lanes) {
    const tlLinks = lane.out.filter((l) => l.tl);
    if (!tlLinks.length || !lane.veh.length) continue;
    const front = lane.veh[lane.veh.length - 1];
    if (front.speed < 0.1 && lane.len - front.pos < 3 && tlLinks.every((l) => /[rRu]/.test(l.tl!.state(l.tli)))) n++;
  }
  return n;
}

function post(): void {
  if (!sim) return;
  const buf = new Float32Array(sim.vehicles.length * 6 + 6);
  const n = sim.snapshot(buf);
  const sec = new Float32Array(6 * 3 * 40);
  const nSec = sim.snapshotSections(sec, SECTIONS);
  const sig = sim.net.signalById.get(mainId);
  const peds = new Float32Array(sim.peds.active.length * 5 + 5);
  const nPeds = sim.peds.snapshot(peds);
  const stoppedAtStops: string[] = [];
  for (const v of sim.vehicles) if (v.isStopped()) stoppedAtStops.push(`${v.id}@${v.nextStop()!.stop.id}`);
  ctx.postMessage(
    {
      type: "frame",
      time: sim.time,
      n,
      buf,
      sec,
      nSec,
      states: sim.net.signals.map((s) => s.stateString()),
      peds,
      nPeds,
      main: sig
        ? {
            id: sig.id,
            phase: sig.phase,
            elapsed: sig.elapsed,
            durations: sig.phases.map((p) => p.d),
            pending: sig.pendingDurations(),
            cycle: sig.cycle,
            log: sig.log.slice(-60),
          }
        : null,
      running: sim.vehicles.length,
      stuck: sim.stuck.length,
      arrived: sim.metrics.trips.length,
      stoppedAtStops,
      signalEntries: { ...sim.signalEntries },
      redStanding: redStanding(sim),
    },
    [buf.buffer, sec.buffer, peds.buffer],
  );
}

function tick(): void {
  timer = null;
  if (!sim || !running) return;
  const now = performance.now();
  debt += ((now - lastReal) / 1000) * speed;
  lastReal = now;
  let steps = 0;
  const t0 = sim.time;
  while (debt >= sim.dt && steps < 80 && sim.time < sim.data.measure.end) {
    sim.step();
    debt -= sim.dt;
    steps++;
  }
  if (steps === 80) debt = 0; // cannot keep up: slow down rather than pile up work
  if (sim.time !== t0) post();
  if (sim.time >= sim.data.measure.end) {
    running = false;
    return;
  }
  timer = setTimeout(tick, 15);
}

ctx.onmessage = async (ev: MessageEvent<ToWorker>) => {
  const m = ev.data;
  try {
    if (m.type === "init") {
      data = await load(m.base);
      mainId = data.measure.mainJunction;
      sim = new Simulation(data, { logSignals: [mainId] });
      ctx.postMessage({ type: "ready", time: sim.time, beginClock: data.measure.beginClock, end: data.measure.end, lines: sim.lines });
      post();
    } else if (m.type === "run") {
      running = m.running;
      if (running && !timer) {
        lastReal = performance.now();
        debt = 0;
        tick();
      }
    } else if (m.type === "speed") {
      speed = m.speed;
    } else if (m.type === "setDurations") {
      sim?.net.signalById.get(m.tl)?.setDurations(m.durations);
      post();
    } else if (m.type === "restart") {
      if (data) {
        sim = new Simulation(data, { logSignals: [mainId] });
        while (sim.time < m.time - 1e-9) sim.step();
        debt = 0;
        lastReal = performance.now();
        post();
      }
    } else if (m.type === "seek") {
      // fast-forward (used by the automated click path); never goes backwards
      if (sim) {
        while (sim.time < m.time - 1e-9) sim.step();
        debt = 0;
        lastReal = performance.now();
        post();
      }
    }
  } catch (e) {
    ctx.postMessage({ type: "error", message: e instanceof Error ? e.message : String(e) });
  }
};
