// Measures with the same definitions as sim/wide/wide.py measure() (traffic part), so engine and SUMO
// numbers can be compared one to one.

import type { Lane } from "./network";
import type { Simulation } from "./sim";
import type { MeasureJson } from "./types";
import type { Vehicle } from "./vehicle";

export interface TripRecord {
  id: string;
  type: string;
  depart: number; // actual insertion time
  departDelay: number;
  arrival: number;
  timeLoss: number;
  approaches: string[];
}

export interface TrafficSummary {
  car_trips_in_window: number;
  arrived: number;
  arrivals_in_window: number;
  unfinished: number;
  mean_delay_s: number | null;
  approach_delay: Record<string, { trips: number; mean_delay_s: number | null }>;
  max_queue_m: Record<string, number>;
  trips_through_main_junction: number;
  arrivals_total: number;
  mean_travel_time_s: number | null;
  stuck: number;
  lane_changes: number;
}

export function isMotor(type: string): boolean {
  return type.startsWith("car") || type === "truck";
}

/** Distance from the stop line to the end of the contiguous slow queue (wide.py queue_end). */
export function queueEnd(positions: number[], gap: number): number {
  let end = 0;
  const sorted = positions.slice().sort((a, b) => a - b);
  for (const p of sorted) {
    if ((p - end > gap + 7.5 && end > 0) || (end === 0 && p > gap + 7.5)) break;
    end = p;
  }
  return end;
}

const mean1 = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

export class Metrics {
  readonly trips: TripRecord[] = [];
  private running = new Map<number, Vehicle>();
  private approachByEdge = new Map<number, string>();
  private chainByEdge = new Map<number, { name: string; off: number; len: number }[]>();
  readonly maxQueue: Record<string, number> = {};
  readonly queueNow: Record<string, number> = {};
  laneChanges = 0;
  /** vehicles entering a junction link in the window, keyed "fromEdge>toEdge" */
  readonly turnCounts = new Map<string, number>();

  constructor(
    private sim: Simulation,
    private cfg: MeasureJson,
  ) {
    for (const [name, edgeId] of Object.entries(cfg.mainApproaches)) {
      const e = sim.net.edgeById.get(edgeId);
      if (e) this.approachByEdge.set(e.idx, name);
    }
    for (const [name, chain] of Object.entries(cfg.queueChains)) {
      this.maxQueue[name] = 0;
      this.queueNow[name] = 0;
      for (const [edgeId, off, len] of chain) {
        const e = sim.net.edgeById.get(edgeId);
        if (!e) continue;
        if (!this.chainByEdge.has(e.idx)) this.chainByEdge.set(e.idx, []);
        this.chainByEdge.get(e.idx)!.push({ name, off, len });
      }
    }
  }

  inserted(v: Vehicle): void {
    this.running.set(v.uid, v);
  }

  enteredLink(from: string, to: string, t: number): void {
    const [m0, m1] = this.cfg.window;
    if (t < m0 || t >= m1) return;
    const k = `${from}>${to}`;
    this.turnCounts.set(k, (this.turnCounts.get(k) ?? 0) + 1);
  }

  laneChanged(_v: Vehicle, _from: Lane, _to: Lane): void {
    this.laneChanges++;
  }

  arrived(v: Vehicle): void {
    this.running.delete(v.uid);
    const approaches: string[] = [];
    for (const e of v.route) {
      const a = this.approachByEdge.get(e.idx);
      if (a && !approaches.includes(a)) approaches.push(a);
    }
    this.trips.push({
      id: v.id,
      type: v.typeId,
      depart: v.departActual,
      departDelay: v.departActual - v.departSched,
      arrival: v.arrival,
      timeLoss: v.timeLoss,
      approaches,
    });
  }

  sample(t: number): void {
    const [m0, m1] = this.cfg.window;
    const positions: Record<string, number[]> = {};
    for (const v of this.sim.vehicles) {
      if (v.speed >= this.cfg.queueSpeed || v.seg.isLink) continue;
      const lane = v.seg as Lane;
      if (!lane.edge) continue;
      const chains = this.chainByEdge.get(lane.edge.idx);
      if (!chains) continue;
      for (const c of chains) (positions[c.name] ??= []).push(c.off + c.len - v.pos);
    }
    for (const name of Object.keys(this.maxQueue)) {
      const q = queueEnd(positions[name] ?? [], this.cfg.queueGap);
      this.queueNow[name] = q;
      if (t >= m0 && t < m1) this.maxQueue[name] = Math.max(this.maxQueue[name], q);
    }
  }

  summary(): TrafficSummary {
    const [m0, m1] = this.cfg.window;
    const motor = this.trips.filter((r) => isMotor(r.type));
    const inWindow = motor.filter((r) => r.depart >= m0 && r.depart < m1);
    const unfinished = [...this.running.values()].filter((v) => isMotor(v.typeId) && v.departActual >= m0 && v.departActual < m1);
    const delay = (r: TripRecord) => r.timeLoss + r.departDelay;
    const approach_delay: TrafficSummary["approach_delay"] = {};
    let through = 0;
    for (const name of Object.keys(this.cfg.mainApproaches)) {
      const group = inWindow.filter((r) => r.approaches.includes(name)).map(delay);
      approach_delay[name] = { trips: group.length, mean_delay_s: mean1(group) };
      through += group.length;
    }
    return {
      car_trips_in_window: inWindow.length + unfinished.length,
      arrived: inWindow.length,
      arrivals_in_window: motor.filter((r) => r.arrival >= m0 && r.arrival < m1).length,
      unfinished: unfinished.length,
      mean_delay_s: mean1(inWindow.map(delay)),
      approach_delay,
      max_queue_m: Object.fromEntries(Object.entries(this.maxQueue).map(([k, v]) => [k, Math.round(v)])),
      trips_through_main_junction: through,
      arrivals_total: motor.length,
      mean_travel_time_s: mean1(motor.map((r) => r.arrival - r.depart)),
      stuck: this.sim.stuck.length,
      lane_changes: this.laneChanges,
    };
  }
}
