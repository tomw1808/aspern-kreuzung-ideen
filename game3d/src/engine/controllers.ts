// Behaviour controllers of the measured SUMO runs (sim/wide/traci_run.py), ported one to one:
// merge courtesy on the SW arm (Thomas note 19), the right-turn queue behind the 92A and the stop
// departure priority for buses (note 20). Configuration comes from measure.json "controllers".

import type { Lane } from "./network";
import { keyedDraw } from "./rng";
import type { Simulation } from "./sim";
import type { ControllersJson, MergeCourtesyJson, RightTurnQueueJson, StopDepartureJson } from "./types";
import type { Vehicle } from "./vehicle";

const HOLD_COURTESY = 1;
const HOLD_RIGHT_TURN = 2;
const HOLD_STOP_DEPARTURE = 4;

function setHold(v: Vehicle, bit: number): void {
  v.holdBy |= bit;
  v.hold = 0;
}

function clearHold(v: Vehicle, bit: number): void {
  v.holdBy &= ~bit;
  if (v.holdBy === 0) v.hold = null;
}

class MergeCourtesy {
  private kerb: Lane;
  private through: Lane;
  private decided = new Map<string, boolean>();
  readonly yielding = new Map<Vehicle, { merger: Vehicle; since: number }>();
  private straightOn = new Map<Vehicle, boolean>();
  /** `follower|merger` pairs that already yielded: a driver lets the same merger in only once (once_per_pair) */
  private yielded = new Set<string>();
  private once: boolean;
  stops = 0;
  heldS = 0;
  repeatHolds = 0;

  constructor(
    sim: Simulation,
    private cfg: MergeCourtesyJson,
    private seed: number,
  ) {
    this.kerb = sim.net.laneById.get(cfg.kerb_lane)!;
    this.through = sim.net.laneById.get(cfg.through_lane)!;
    this.once = cfg.once_per_pair ?? true;
  }

  step(t: number, dt: number): void {
    const kerbIds = new Set(this.kerb.veh);
    for (const [follower, { merger, since }] of [...this.yielding]) {
      if (!kerbIds.has(merger) || t - since >= this.cfg.max_yield_s) {
        clearHold(follower, HOLD_COURTESY);
        this.yielding.delete(follower);
      }
    }
    this.heldS += dt * this.yielding.size;
    const busy = new Set([...this.yielding.values()].map((y) => y.merger));
    for (const merger of this.kerb.veh) {
      if (merger.id.startsWith("92A_south.")) continue;
      if (!this.straightOn.has(merger)) this.straightOn.set(merger, merger.remainingRouteHas(this.cfg.straight_edge));
      if (!this.straightOn.get(merger) || busy.has(merger)) continue;
      if (merger.pos < this.cfg.zone_start_m || merger.speed > this.cfg.merger_speed_ms) continue;
      let best: { d: number; v: Vehicle } | null = null;
      for (const v of this.through.veh) {
        const d = merger.pos - v.pos;
        if (d < -2.0 || d > this.cfg.behind_m || this.yielding.has(v)) continue;
        if (this.once && this.yielded.has(`${v.id}|${merger.id}`)) continue;
        if (!best || d < best.d) best = { d, v };
      }
      if (!best) continue;
      const follower = best.v;
      const key = `${follower.id}|${merger.id}`;
      if (!this.decided.has(key)) this.decided.set(key, keyedDraw(`${this.seed}:${follower.id}:${merger.id}`) < this.cfg.yield_share);
      if (this.decided.get(key)) {
        if (this.yielded.has(key)) this.repeatHolds++;
        this.yielded.add(key);
        setHold(follower, HOLD_COURTESY);
        this.yielding.set(follower, { merger, since: t });
        busy.add(merger);
        this.stops++;
      }
    }
  }
}

class RightTurnQueue {
  private kerb: Lane;
  private through: Lane;
  private limit: number;
  private waiting = new Map<Vehicle, number>();
  private returned = new Set<Vehicle>();
  readonly durations: number[] = [];

  constructor(
    sim: Simulation,
    private cfg: RightTurnQueueJson,
    private courtesy: MergeCourtesy | null,
  ) {
    this.kerb = sim.net.laneById.get(cfg.kerb_lane)!;
    this.through = sim.net.laneById.get(cfg.through_lane)!;
    const stop = sim.net.busStops.get(cfg.stop)!;
    this.limit = stop.end - cfg.bus_length - 3;
  }

  step(t: number, dt: number): void {
    const keep = new Set<Vehicle>();
    const busPresent = this.kerb.veh.some((v) => v.id.startsWith(this.cfg.bus_prefix) && v.pos >= this.limit);
    if (busPresent) {
      for (const v of this.through.veh) {
        if (v.pos > this.limit + 1 || !v.remainingRouteHas(this.cfg.turn_edge)) continue;
        const reach = v.pos + v.speed * dt + (v.speed * v.speed) / (2 * v.cf.decel);
        if (this.waiting.has(v) || reach >= this.limit - 0.5) {
          if (!this.waiting.has(v)) this.waiting.set(v, t);
          keep.add(v);
          setHold(v, HOLD_RIGHT_TURN);
          v.forceLane = this.kerb;
        }
      }
    }
    for (const [v, since] of [...this.waiting]) {
      if (keep.has(v)) continue;
      this.durations.push(t - since);
      this.waiting.delete(v);
      if (busPresent && this.kerb.veh.includes(v)) {
        v.lcFrozen = true; // a driver who made it back stays in the turn lane behind this bus
        this.returned.add(v);
      }
      clearHold(v, HOLD_RIGHT_TURN);
      void this.courtesy;
    }
    if (!busPresent) {
      for (const v of this.returned) v.lcFrozen = false;
      this.returned.clear();
    }
  }
}

class StopDeparture {
  private targets: { cfg: StopDepartureJson; lane: Lane; stopLane: Lane; end: number }[] = [];
  private active = new Map<Vehicle, { idx: number; follower: Vehicle | null }>();
  private held = new Set<Vehicle>();
  readonly count: Record<string, number> = {};

  constructor(sim: Simulation, cfgs: StopDepartureJson[]) {
    for (const cfg of cfgs) {
      const stop = sim.net.busStops.get(cfg.stop);
      const lane = sim.net.laneById.get(cfg.target_lane);
      if (!stop || !lane) continue;
      this.targets.push({ cfg, lane, stopLane: stop.lane, end: stop.end });
      this.count[cfg.stop] = 0;
    }
  }

  step(t: number): void {
    this.targets.forEach((tg, idx) => {
      for (const bus of tg.stopLane.veh) {
        if (!tg.cfg.prefixes.some((p) => bus.id.startsWith(p)) || this.active.has(bus)) continue;
        const st = bus.nextStop();
        if (st && st.state === 1 && st.stop.id === tg.cfg.stop && st.until - t <= 2) {
          this.active.set(bus, { idx, follower: null });
        }
      }
    });
    const hold = new Set<Vehicle>();
    for (const [bus, rec] of [...this.active]) {
      const tg = this.targets[rec.idx];
      if (bus.arrival >= 0 || bus.seg !== tg.stopLane || (!tg.cfg.change_from_stop && bus.pos > tg.end + 2)) {
        bus.blinkLeft = false;
        this.active.delete(bus);
        continue;
      }
      bus.blinkLeft = true;
      if (tg.cfg.change_from_stop) {
        hold.add(bus); // waits at the stop until it can change into the through lane
        if (!bus.isStopped()) bus.forceLane = tg.lane;
      }
      let follower = rec.follower;
      const ids = tg.lane.veh;
      const rearClear = (f: Vehicle) => bus.pos - bus.length - f.pos >= 3;
      if (!follower || !ids.includes(follower) || !rearClear(follower)) {
        const rear = bus.pos - bus.length;
        let best: { d: number; v: Vehicle } | null = null;
        for (const v of ids) {
          if (v === bus) continue;
          const d = rear - v.pos;
          if (d >= 3 && d <= 35 && (!best || d < best.d)) best = { d, v };
        }
        follower = best ? best.v : null;
        if (follower) this.count[tg.cfg.stop]++;
        rec.follower = follower;
      }
      if (follower) hold.add(follower);
    }
    for (const v of this.held) if (!hold.has(v)) clearHold(v, HOLD_STOP_DEPARTURE);
    for (const v of hold) setHold(v, HOLD_STOP_DEPARTURE);
    this.held = hold;
  }
}

export class Controllers {
  readonly courtesy: MergeCourtesy | null;
  readonly rightTurn: RightTurnQueue | null;
  readonly stopDeparture: StopDeparture | null;

  constructor(sim: Simulation, cfg: ControllersJson | undefined, seed: number) {
    const ok = (id: string) => sim.net.laneById.has(id);
    this.courtesy =
      cfg?.merge_courtesy && ok(cfg.merge_courtesy.kerb_lane) && ok(cfg.merge_courtesy.through_lane)
        ? new MergeCourtesy(sim, cfg.merge_courtesy, seed)
        : null;
    this.rightTurn =
      cfg?.right_turn_queue && ok(cfg.right_turn_queue.kerb_lane) && ok(cfg.right_turn_queue.through_lane) && sim.net.busStops.has(cfg.right_turn_queue.stop)
        ? new RightTurnQueue(sim, cfg.right_turn_queue, this.courtesy)
        : null;
    this.stopDeparture = cfg?.stop_departure?.length ? new StopDeparture(sim, cfg.stop_departure) : null;
  }

  step(t: number, dt: number): void {
    this.courtesy?.step(t, dt);
    this.rightTurn?.step(t, dt);
    this.stopDeparture?.step(t);
  }
}
