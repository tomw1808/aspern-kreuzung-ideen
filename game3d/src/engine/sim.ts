// Deterministic, fixed-step microscopic traffic simulation on SUMO's network, right of way and demand.
// Runs headless in Node (tools/check.ts) and in a Web Worker (src/engine/worker.ts).

import {
  approachLimitSpeed,
  brakeGap,
  krauss,
  safeFollowSpeed,
  stopSpeed,
} from "./carFollow";
import { Controllers } from "./controllers";
import { linkOpen as checkLinkOpen, pedsBlock, zebraClear } from "./junctions";
import { cooperate, laneChange as performLaneChange } from "./laneChange";
import { Metrics } from "./metrics";
import { BURST_LATE_S, Pedestrians } from "./pedestrians";
import { type Crossing, Lane, Link, Network, type Seg } from "./network";
import { Rng } from "./rng";
import { isMajor, isRed, isYellow } from "./signals";
import type { ScenarioData, VehicleJson } from "./types";
import { Vehicle, type PendingStop } from "./vehicle";

export interface SimOptions {
  /** simulation step in seconds (SUMO reference: 0.5) */
  step?: number;
  seed?: number;
  /** stand-still time after which a vehicle counts as stuck and is moved on (SUMO --time-to-teleport) */
  timeToTeleport?: number;
  /** a vehicle standing inside a junction this long no longer holds up crossing traffic (SUMO --ignore-junction-blocker) */
  ignoreJunctionBlocker?: number;
  /** traffic lights whose phase changes are logged (for the signal panel and checks) */
  logSignals?: string[];
  /** run the TraCI behaviour controllers of the measured SUMO runs (traci_run.py) */
  controllers?: boolean;
}

export interface StuckEvent {
  t: number;
  id: string;
  lane: string;
  reason: "jam" | "yield" | "wrongLane";
}

const LOOK_MIN = 60;
const BEST_LANES_LOOKAHEAD = 3000; // m, SUMO's best-lanes lookahead along the route
const POS_EPS = 0.1;
const WA_STOP_GAP = 1.0; // a bicycle stops this far before a walkingarea with pedestrians on it (m)
const FOE_VISIBILITY = 4.5; // m, SUMO's default foe visibility distance of a connection

export class Simulation {
  readonly net: Network;
  readonly dt: number;
  time = 0;
  readonly vehicles: Vehicle[] = []; // running, in insertion order
  private pending: VehicleJson[];
  private pendingIdx = 0;
  private waitingInsert: Vehicle[] = [];
  private uidCounter = 0;
  private rng: Rng;
  readonly opts: Required<SimOptions>;
  readonly metrics: Metrics;
  readonly stuck: StuckEvent[] = [];
  /** vehicles entering signalised links by signal state; yellow includes vehicles committed at yellow that reach the line in the first 2 s of red */
  /** unwarned: too close to stop when an officer's signal, which has no yellow, turned red */
  readonly signalEntries = { green: 0, yellow: 0, red: 0, unwarned: 0 };
  private controllers: Controllers | null;
  readonly peds: Pedestrians;
  readonly data: ScenarioData;
  private tmp = { x: 0, y: 0, a: 0 };
  closedWhy = "";
  /** per crossing: the vehicle links over it and where they cross it */
  private crossingFoeLinks = new Map<Crossing, { link: Link; lpos: number }[]>();
  /** pending pupil pulses per vehicle id, and pulses released at a fixed time */
  private burstByVehicle = new Map<string, number[]>();
  private burstAtTime: [number, number][] = [];

  constructor(data: ScenarioData, opts: SimOptions = {}) {
    this.data = data;
    this.opts = {
      step: opts.step ?? data.measure.step ?? 0.5,
      seed: opts.seed ?? data.demand.seed,
      timeToTeleport: opts.timeToTeleport ?? data.measure.timeToTeleport ?? 300,
      ignoreJunctionBlocker: opts.ignoreJunctionBlocker ?? data.measure.ignoreJunctionBlocker ?? Infinity,
      logSignals: opts.logSignals ?? [data.measure.mainJunction],
      controllers: opts.controllers ?? true,
    };
    this.dt = this.opts.step;
    this.net = new Network(data.network, this.opts.logSignals);
    this.rng = new Rng(this.opts.seed);
    this.pending = data.demand.vehicles.slice().sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
    this.metrics = new Metrics(this, data.measure);
    this.peds = new Pedestrians(this.net, data.demand.persons, data.demand.pedPaths, data.demand.bursts);
    // pupil pulses: released by the engine's own vehicle; a vehicle not in this run releases at SUMO's time
    const ids = new Set(data.demand.vehicles.map((v) => v.id));
    for (const [k, b] of this.peds.bursts) {
      const vid = b.json.vehicle;
      if (!vid || !ids.has(vid)) this.burstAtTime.push([b.sumoT, k]);
      else {
        const list = this.burstByVehicle.get(vid);
        if (list) list.push(k);
        else this.burstByVehicle.set(vid, [k]);
      }
    }
    this.burstAtTime.sort((a, b) => a[0] - b[0]);
    for (const l of this.net.links) {
      for (const cf of l.crossFoes) {
        let e = this.crossingFoeLinks.get(cf.c);
        if (!e) this.crossingFoeLinks.set(cf.c, (e = []));
        e.push({ link: l, lpos: cf.lpos });
      }
    }
    this.peds.zebraClear = (c) => zebraClear(this.crossingFoeLinks, c);
    this.controllers = this.opts.controllers ? new Controllers(this, data.measure.controllers, this.opts.seed) : null;
  }

  get ignoreJunctionBlocker(): number {
    return this.opts.ignoreJunctionBlocker;
  }

  get finished(): boolean {
    return this.pendingIdx >= this.pending.length && this.vehicles.length === 0 && this.waitingInsert.length === 0;
  }

  // ------------------------------------------------------------------ main loop

  step(): void {
    const dt = this.dt;
    for (const l of this.net.links) {
      const tmp = l.appPrev;
      l.appPrev = l.appCur;
      l.appCur = tmp;
      l.appCur.length = 0;
    }
    for (const v of this.vehicles) this.plan(v);
    const next = this.time + dt;
    for (const v of this.vehicles.slice()) this.move(v, next);
    for (const v of this.vehicles.slice()) if (v.inserted && v.arrival < 0) this.laneChange(v);
    this.time = next;
    for (const s of this.net.signals) s.advance(dt, this.time);
    this.releaseBursts(this.time);
    this.peds.step(this.time, dt);
    this.controllers?.step(this.time, dt);
    this.checkStuck();
    this.insert();
    this.metrics.sample(this.time);
  }

  runUntil(t: number): void {
    while (this.time < t - 1e-9) this.step();
  }

  // ------------------------------------------------------------------ planning (speed for this step)

  private plan(v: Vehicle): void {
    const dt = this.dt;
    const stop = v.nextStop();
    if (stop && stop.state === 1) {
      v.vNext = 0;
      if (this.time >= stop.until - 1e-9) stop.state = 2;
      return;
    }
    let vw = v.allowed(v.seg);
    v.why = "";
    if (v.hold !== null) {
      vw = Math.min(vw, v.hold);
      v.why = `hold ${v.holdBy}`;
    }
    vw = Math.min(vw, this.scanAhead(v, vw, true));
    // cooperative gap for a vehicle that has to change into this lane
    if (v.coopLeader && v.coopUntil >= this.time) vw = cooperate(dt, v, v.coopLeader, vw);
    if (v.blockLeader) {
      vw = cooperate(dt, v, v.blockLeader, vw);
      v.blockLeader = null;
    }
    v.vNext = krauss(v.cf, v.speed, vw, dt, this.rng.next());
  }

  /**
   * Walk the planned path ahead and return the highest safe speed: leaders, bus stops, lane ends,
   * signals and right of way. Registers approaches at junction links when `register` is set.
   */
  private scanAhead(v: Vehicle, vAllowed: number, register: boolean): number {
    let vw = vAllowed;
    let seg: Seg = v.seg;
    let p = v.pos;
    let dist = 0;
    let ri = v.ri;
    const lookMax = Math.max(LOOK_MIN, brakeGap(v.cf, vAllowed) + vAllowed * 3 + 20);
    const stop = v.nextStop();
    for (let hop = 0; hop < 12; hop++) {
      // bicycle path over a walkingarea with pedestrians on it: stop before it, inside the junction if need be
      if (seg.isLink) {
        const wf = (seg as Link).waFoes;
        let blockedAt = -1;
        for (const w of wf) {
          if (w.d >= p - POS_EPS && this.peds.walkingAreaBusy(w.wa, w.near)) {
            blockedAt = w.d;
            break;
          }
        }
        if (blockedAt >= 0) {
          const d = dist + blockedAt - p - WA_STOP_GAP;
          const L0 = this.leaderOn(seg, p, v);
          if (!L0 || L0.back - p > blockedAt - p) {
            vw = Math.min(vw, stopSpeed(v.cf, d, this.dt));
            if (register) v.why = `pedestrians on ${wf.find((w) => w.d === blockedAt)!.wa}`;
          }
        }
      }
      // pedestrian crossings on this link: wait before the crossing while persons are on it near the vehicle's path
      // or (where the crossing goes first) about to step onto it; a vehicle that cannot stop any more drives on
      if (seg.isLink) {
        for (const cf of (seg as Link).crossFoes) {
          if (cf.stopAt < p - POS_EPS) continue;
          if (!pedsBlock(this.peds, v, cf)) continue;
          const dStop = dist + cf.stopAt - p;
          if ((v.speed * v.speed) / (2 * v.cf.emergencyDecel) <= dStop + 0.5) {
            vw = Math.min(vw, stopSpeed(v.cf, Math.max(0, dStop), this.dt));
            if (register) v.why = `pedestrians on ${cf.c.id}`;
          }
          break;
        }
      }
      // SUMO internal junction: wait there for the foes this link yields to (a vehicle that cannot stop drives on)
      let waitHere = false;
      if (seg.isLink && (seg as Link).contPos !== undefined && p <= (seg as Link).contPos! + POS_EPS) {
        const link = seg as Link;
        const dW = dist + link.contPos! - p;
        if ((v.speed * v.speed) / (2 * v.cf.emergencyDecel) <= dW + 0.5 && !this.linkOpen(v, link, dW, vw, false, "wait")) {
          vw = Math.min(vw, stopSpeed(v.cf, Math.max(0, dW), this.dt));
          if (register) v.why = `waits inside ${link.from.id}->${link.to.id}: ${this.closedWhy}`;
          waitHere = true;
        }
      }
      // leader on this segment
      const L = this.leaderOn(seg, p, v);
      if (L) {
        const gap = dist + (L.back - p) - v.minGap;
        const vs = safeFollowSpeed(v.cf, gap, L.v.speed, L.v.cf.decel);
        if (vs < vw) {
          vw = vs;
          if (register) v.why = `leader ${L.v.id}`;
        }
        break;
      }
      if (waitHere) break;
      // bus stop on this lane
      if (stop && stop.state === 0 && !seg.isLink && stop.stop.lane === seg && stop.stop.end >= p - POS_EPS) {
        const d = dist + stop.stop.end - p;
        vw = Math.min(vw, stopSpeed(v.cf, d, this.dt));
        if (register) v.why = `busstop ${stop.stop.id}`;
        break;
      }
      const distEnd = dist + seg.len - p;
      if (distEnd > lookMax) break;
      if (!seg.isLink) {
        const lane = seg as Lane;
        if (ri >= v.route.length - 1) break; // drives off at the end of its route
        const link = lane === v.seg ? v.plannedLink : this.chooseLink(v, lane, ri);
        if (!link) {
          vw = Math.min(vw, stopSpeed(v.cf, distEnd - POS_EPS, this.dt));
          if (register) v.why = `lane end ${lane.id} (needs lane change)`;
          break;
        }
        let open = this.linkOpen(v, link, distEnd, vw, register, link.contPos !== undefined ? "entry" : "full");
        // SUMO: on a link without priority (minor, permissive green, stop) a vehicle that can still brake approaches
        // as if it had to stop until it is within the foe visibility distance, and only then decides
        if (open && link.contPos === undefined && distEnd > FOE_VISIBILITY && brakeGap(v.cf, v.speed) < distEnd) {
          const st = link.tl ? link.tl.state(link.tli) : link.st;
          if (!isMajor(st)) {
            open = false;
            this.closedWhy = "minor link, foes not visible yet";
          }
        }
        if (!open) {
          vw = Math.min(vw, stopSpeed(v.cf, distEnd - POS_EPS, this.dt));
          if (register) v.why = `closed ${link.from.id}->${link.to.id}: ${this.closedWhy}`;
          break;
        }
        vw = Math.min(vw, approachLimitSpeed(v.cf, distEnd, v.allowed(link)));
        seg = link;
      } else {
        const link = seg as Link;
        vw = Math.min(vw, approachLimitSpeed(v.cf, distEnd, v.allowed(link.to)));
        seg = link.to;
        ri += 1;
      }
      p = 0;
      dist = distEnd;
    }
    return vw;
  }

  /** nearest vehicle ahead of position p on a segment: back position and vehicle */
  private leaderOn(seg: Seg, p: number, self: Vehicle): { back: number; v: Vehicle } | null {
    let bestBack = Infinity;
    let bestV: Vehicle | null = null;
    for (const o of seg.veh) {
      if (o === self) continue;
      if (o.pos > p + 1e-9) {
        // ascending order: the first vehicle ahead is the nearest one
        bestBack = o.pos - o.length;
        bestV = o;
        break;
      }
    }
    for (const o of seg.partial) {
      if (o === self) continue;
      const t = o.trail.find((e) => e.seg === seg);
      if (!t) continue;
      const back = seg.len + t.off - o.length;
      if (back > p - 1e-9 && back < bestBack) {
        bestBack = back;
        bestV = o;
      }
    }
    return bestV ? { back: bestBack, v: bestV } : null;
  }

  /** junction link to take from a lane towards route[ri + 1], preferring the best continuation */
  chooseLink(v: Vehicle, lane: Lane, ri: number): Link | null {
    if (ri + 1 >= v.route.length) return null;
    const cands = lane.outByEdge.get(v.route[ri + 1].idx);
    if (!cands) return null;
    let best: Link | null = null;
    let bestCont = -1;
    const memo = new Map<number, number>();
    for (const l of cands) {
      if (!(l.cls & v.clsBit)) continue;
      const c = this.cont(v, l.to, ri + 1, memo);
      if (c > bestCont + 1e-6) {
        best = l;
        bestCont = c;
      }
    }
    return best;
  }

  /** distance one can drive from the start of `lane` (route index ri) without changing lanes, looked ahead along
   *  the whole route and capped at SUMO's best-lanes lookahead (MSVehicle::updateBestLanes, 3000 m) */
  cont(v: Vehicle, lane: Lane, ri: number, memo = new Map<number, number>()): number {
    return Math.min(BEST_LANES_LOOKAHEAD, this.contRaw(v, lane, ri, memo));
  }

  private contRaw(v: Vehicle, lane: Lane, ri: number, memo: Map<number, number>): number {
    if (!lane.allows(v.clsBit)) return 0;
    const key = ri * 100000 + lane.idx;
    const known = memo.get(key);
    if (known !== undefined) return known;
    let out: number;
    const stop = v.nextStop();
    if (stop && stop.state === 0 && stop.stop.lane.edge === lane.edge && stop.stop.lane !== lane) {
      // the bus must use the stop's lane on this edge
      out = Math.min(lane.len, Math.max(0, stop.stop.start - 5));
    } else if (ri >= v.route.length - 1) {
      out = lane.len + 1000;
    } else {
      const cands = lane.outByEdge.get(v.route[ri + 1].idx);
      let best = -1;
      if (cands) {
        for (const l of cands) {
          if (!(l.cls & v.clsBit)) continue;
          best = Math.max(best, l.len + this.contRaw(v, l.to, ri + 1, memo));
          if (best >= BEST_LANES_LOOKAHEAD) break;
        }
      }
      out = best < 0 ? lane.len : lane.len + best;
    }
    memo.set(key, out);
    return out;
  }

  refreshBest(v: Vehicle): void {
    const lane = v.seg as Lane;
    v.best.clear();
    if (!lane.edge) return;
    const memo = new Map<number, number>();
    for (const l of lane.edge.lanes) v.best.set(l.idx, this.cont(v, l, v.ri, memo));
    v.bestRi = v.ri;
  }

  private linkOpen(v: Vehicle, link: Link, distEnd: number, vw: number, register: boolean, mode: "full" | "entry" | "wait" = "full"): boolean {
    return checkLinkOpen(this, v, link, distEnd, vw, register, mode);
  }

  /** traci_run.py PtBursts in the engine: a pulse is released at its vehicle's dwell start at the stop (trigger
   *  stop), when the vehicle is on the stop edge (trigger edge), or BURST_LATE_S after its expected time */
  private releaseBursts(now: number): void {
    while (this.burstAtTime.length && this.burstAtTime[0][0] <= now + 1e-9) this.peds.release(this.burstAtTime.shift()![1], now);
    if (!this.burstByVehicle.size) return;
    for (const v of this.vehicles) {
      const ks = this.burstByVehicle.get(v.id);
      if (!ks) continue;
      const lane = v.seg.isLink ? null : (v.seg as Lane);
      const edgeId = lane?.edge?.id;
      for (const k of ks) {
        const b = this.peds.bursts.get(k)!;
        if (b.released >= 0 || edgeId !== b.json.edge) continue;
        if (b.json.trigger === "edge" || v.stops.some((st) => st.state === 1 && st.stop.lane.edge?.id === b.json.edge)) {
          this.peds.release(k, now);
        }
      }
    }
    for (const [vid, ks] of this.burstByVehicle) {
      const left = ks.filter((k) => {
        const b = this.peds.bursts.get(k)!;
        if (b.released < 0 && now >= b.json.time + BURST_LATE_S) this.peds.release(k, now);
        return b.released < 0;
      });
      if (left.length) this.burstByVehicle.set(vid, left);
      else this.burstByVehicle.delete(vid);
    }
  }

  // ------------------------------------------------------------------ movement

  private move(v: Vehicle, now: number): void {
    const dt = this.dt;
    const stop = v.nextStop();
    if (stop && stop.state === 1) {
      v.speed = 0;
      return;
    }
    const prevSpeed = v.speed;
    v.speed = v.vNext;
    let ds = v.speed * dt;
    // bus stop: halt with the front at the stop's end position
    if (stop && stop.state === 0 && v.seg === stop.stop.lane) {
      const target = stop.stop.end;
      if (v.pos <= target + POS_EPS && v.pos + ds >= target - 0.5) {
        ds = Math.max(0, target - v.pos);
        v.pos += ds;
        this.advanceTrail(v, ds);
        v.speed = 0;
        stop.state = 1;
        stop.until = now + stop.dur;
        return;
      }
    }
    v.pos += ds;
    this.advanceTrail(v, ds);
    // leaving segments
    while (v.pos > v.seg.len) {
      const over = v.pos - v.seg.len;
      if (!v.seg.isLink) {
        const lane = v.seg as Lane;
        if (stop && stop.state === 0 && stop.stop.lane.edge === lane.edge) stop.state = 2; // missed its stop
        if (v.ri >= v.route.length - 1) {
          this.arrive(v, now);
          return;
        }
        const link = v.plannedLink;
        if (!link) {
          v.pos = lane.len; // wait at the lane end (needs a lane change)
          v.speed = 0;
          break;
        }
        if (link.tl && isRed(link.tl.state(link.tli))) {
          // red: a vehicle that can still stop (emergency deceleration from the speed it had before this step)
          // stays at the stop line. This catches small overshoots of the discrete stop manoeuvre.
          const before = lane.len - (v.pos - ds);
          if ((prevSpeed * prevSpeed) / (2 * v.cf.emergencyDecel) <= before + 1.0) {
            this.advanceTrail(v, -(v.pos - lane.len));
            v.pos = lane.len;
            v.speed = 0;
            break;
          }
        }
        this.transfer(v, link, over);
        this.metrics.enteredLink(lane.edge!.id, link.to.edge!.id, now);
        if (link.tl) this.countSignalEntry(link);
      } else {
        const link = v.seg as Link;
        this.transfer(v, link.to, over);
        v.ri += 1;
        this.refreshBest(v);
        v.plannedLink = this.chooseLink(v, link.to, v.ri);
      }
    }
    void prevSpeed;
    // time loss as in SUMO's tripinfo: dt * (1 - v / vmax)
    const vmax = v.allowed(v.seg);
    if (vmax > 0) v.timeLoss += (dt * Math.max(0, vmax - v.speed)) / vmax;
  }

  private transfer(v: Vehicle, to: Seg, over: number): void {
    const from = v.seg;
    from.remove(v);
    from.partial.push(v);
    v.trail.push({ seg: from, off: over });
    v.seg = to;
    v.pos = over;
    to.insertSorted(v);
    this.pruneTrail(v);
  }

  private advanceTrail(v: Vehicle, ds: number): void {
    if (!v.trail.length) return;
    for (const t of v.trail) t.off += ds;
    this.pruneTrail(v);
  }

  private pruneTrail(v: Vehicle): void {
    while (v.trail.length && v.trail[0].off >= v.length) {
      const t = v.trail.shift()!;
      t.seg.removePartial(v);
    }
  }

  private detach(v: Vehicle): void {
    v.seg.remove(v);
    for (const t of v.trail) t.seg.removePartial(v);
    v.trail.length = 0;
  }

  private arrive(v: Vehicle, now: number): void {
    this.detach(v);
    v.arrival = now;
    const i = this.vehicles.indexOf(v);
    if (i >= 0) this.vehicles.splice(i, 1);
    this.metrics.arrived(v);
  }

  // ------------------------------------------------------------------ lane changing

  private laneChange(v: Vehicle): void {
    performLaneChange(this, v);
  }

  // ------------------------------------------------------------------ insertion, stuck vehicles

  /** looks per render category for the 3D view: 7 car body types x 4 colours, 6 truck colours; buses use their line */
  static readonly LOOKS: Record<number, number> = { 0: 28, 1: 6 };

  /** sorted bus and tram lines of the demand (index = look of a bus) */
  get lines(): string[] {
    return (this._lines ??= [...new Set(this.data.demand.vehicles.map((j) => j.line).filter((l): l is string => !!l))].sort());
  }
  private _lines: string[] | null = null;

  /** render-only look: deterministic from the id, but not the look of the vehicle ahead on the insertion lane */
  private pickLook(v: Vehicle, lane: Lane): number {
    if (v.line) return Math.max(0, this.lines.indexOf(v.line));
    const n = Simulation.LOOKS[v.cat];
    if (!n) return 0;
    let h = 2166136261;
    for (let i = 0; i < v.id.length; i++) h = Math.imul(h ^ v.id.charCodeAt(i), 16777619) >>> 0;
    let look = h % n;
    const i = lane.veh.indexOf(v);
    const ahead = i >= 0 ? lane.veh[i + 1] : undefined;
    if (ahead && ahead.cat === v.cat && ahead.look === look) look = (look + 1 + ((h >>> 8) % (n - 1))) % n;
    return look;
  }

  private makeVehicle(j: VehicleJson): Vehicle {
    const vt = this.data.demand.vTypes[j.type];
    const stops: PendingStop[] = [];
    for (const s of j.stops ?? []) {
      const stop = this.net.busStops.get(s.busStop);
      if (stop) stops.push({ stop, dur: s.dur, state: 0, until: 0 });
    }
    const v = new Vehicle(
      this.uidCounter++,
      j.id,
      j.type,
      vt,
      j.r.map((e) => this.net.edges[e]),
      j.sf,
      j.t,
      j.dl,
      j.ds,
      stops,
      this.net.classBit(vt.vClass),
    );
    v.line = j.line ?? null;
    return v;
  }

  private insert(): void {
    while (this.pendingIdx < this.pending.length && this.pending[this.pendingIdx].t <= this.time + 1e-9) {
      this.waitingInsert.push(this.makeVehicle(this.pending[this.pendingIdx++]));
    }
    if (!this.waitingInsert.length) return;
    const blockedEdges = new Set<number>();
    const still: Vehicle[] = [];
    for (const v of this.waitingInsert) {
      const e = v.route[0];
      if (blockedEdges.has(e.idx) || !this.tryInsert(v)) {
        blockedEdges.add(e.idx);
        still.push(v);
      }
    }
    this.waitingInsert = still;
  }

  private tryInsert(v: Vehicle): boolean {
    const edge = v.route[0];
    const allowed = edge.lanes.filter((l) => l.allows(v.clsBit));
    if (!allowed.length) return false;
    const freeAt = (l: Lane) => {
      let free = l.len;
      if (l.veh.length) free = l.veh[0].pos - l.veh[0].length;
      for (const o of l.partial) {
        const t = o.trail.find((e) => e.seg === l);
        if (t) free = Math.min(free, l.len + t.off - o.length);
      }
      return free;
    };
    let lane: Lane;
    const dl = v.departLane;
    if (dl === "best") {
      let best = -1;
      let bestFree = -1e9;
      lane = allowed[0];
      for (const l of allowed) {
        const c = this.cont(v, l, 0);
        const f = freeAt(l);
        if (c > best + 1e-6 || (Math.abs(c - best) <= 1e-6 && f > bestFree)) {
          best = c;
          bestFree = f;
          lane = l;
        }
      }
    } else if (dl === "free") {
      lane = allowed.reduce((a, b) => (freeAt(b) > freeAt(a) ? b : a));
    } else if (/^\d+$/.test(dl)) {
      lane = edge.lanes[Number(dl)] ?? allowed[0];
    } else {
      lane = allowed[0]; // "first"
    }
    const pos = Math.min(v.length, lane.len);
    const free = freeAt(lane);
    const empty = lane.veh.length === 0 && lane.partial.length === 0;
    // a vehicle longer than an empty origin lane is still inserted (its back hangs off the network, as in SUMO)
    if (!empty && free - pos - v.minGap < 0) return false;
    v.seg = lane;
    v.pos = pos;
    v.ri = 0;
    v.inserted = true;
    v.departActual = this.time;
    lane.insertSorted(v);
    v.look = this.pickLook(v, lane);
    this.refreshBest(v);
    v.plannedLink = this.chooseLink(v, lane, 0);
    // departure speed: SUMO's "max" is the highest speed that is safe right away
    let v0 = 0;
    if (v.departSpeed === "max" || v.departSpeed === "desired") {
      v0 = Math.min(v.allowed(lane), this.scanAhead(v, v.allowed(lane), false));
    } else if (/^[\d.]+$/.test(v.departSpeed)) {
      v0 = Math.min(Number(v.departSpeed), this.scanAhead(v, v.allowed(lane), false));
    }
    v.speed = Math.max(0, v0);
    this.vehicles.push(v);
    this.metrics.inserted(v);
    return true;
  }

  private checkStuck(): void {
    const limit = this.opts.timeToTeleport;
    for (const v of this.vehicles.slice()) {
      if (v.speed < 0.1 && !v.isStopped()) v.waiting += this.dt;
      else v.waiting = 0;
      if (limit > 0 && v.waiting >= limit) this.teleport(v);
    }
  }

  /** Like SUMO's teleport: log the vehicle as stuck and move it to the next edge of its route with room. */
  private teleport(v: Vehicle): void {
    let reason: StuckEvent["reason"] = "jam";
    if (!v.seg.isLink) {
      const lane = v.seg as Lane;
      if (!v.plannedLink && v.ri < v.route.length - 1) reason = "wrongLane";
      else if (v.plannedLink && !lane.veh.some((o) => o.pos > v.pos)) reason = "yield";
    }
    this.stuck.push({ t: this.time, id: v.id, lane: (v.seg as Lane | Link) instanceof Link ? `link:${(v.seg as Link).from.id}` : (v.seg as Lane).id, reason });
    v.teleports += 1;
    this.detach(v);
    const startRi = v.seg.isLink ? v.ri + 1 : v.ri;
    for (let k = startRi + 1; k < v.route.length; k++) {
      const edge = v.route[k];
      for (const lane of edge.lanes) {
        if (!lane.allows(v.clsBit)) continue;
        let free = lane.len;
        if (lane.veh.length) free = lane.veh[0].pos - lane.veh[0].length;
        if (lane.partial.length) continue;
        if (free - v.length - v.minGap >= 0) {
          v.seg = lane;
          v.pos = Math.min(v.length, lane.len);
          v.ri = k;
          v.speed = 0;
          v.waiting = 0;
          lane.insertSorted(v);
          this.refreshBest(v);
          v.plannedLink = this.chooseLink(v, lane, k);
          const st = v.nextStop();
          if (st && st.state === 0) {
            // skip stops on edges it jumped over
            const idx = v.route.indexOf(st.stop.lane.edge!);
            if (idx >= 0 && idx < k) st.state = 2;
          }
          return;
        }
      }
    }
    // no room anywhere ahead: the vehicle leaves the network (counted as arrived, as SUMO does)
    v.arrival = this.time;
    const i = this.vehicles.indexOf(v);
    if (i >= 0) this.vehicles.splice(i, 1);
    this.metrics.arrived(v);
  }

  // ------------------------------------------------------------------ views for rendering

  /**
   * Fill `out` with 6 floats per running vehicle: uid, category, centre x, centre y, heading (rad), speed.
   * Returns the number of vehicles written.
   */
  private countSignalEntry(link: Link): void {
    const sig = link.tl!;
    const ch = sig.state(link.tli);
    if (ch === "G" || ch === "g" || ch === "O" || ch === "o") this.signalEntries.green++;
    else if (ch === "y" || ch === "Y") this.signalEntries.yellow++;
    else {
      // committed during yellow, reaching the stop line within 2 s of red onset (could not stop any more)
      const prev = sig.phases[(sig.phase + sig.phases.length - 1) % sig.phases.length].s[link.tli];
      if (sig.elapsed < 2 && isYellow(prev)) this.signalEntries.yellow++;
      else if (sig.elapsed < 1 && !isRed(prev)) this.signalEntries.unwarned++;
      else this.signalEntries.red++;
    }
  }

  /** point at distance d behind the vehicle front along its path (current segment, then the trail) */
  pointBehind(v: Vehicle, d: number, p: { x: number; y: number; a: number }): void {
    if (v.pos >= d) {
      v.seg.pointAt(Math.min(v.pos - d, v.seg.len), p);
      return;
    }
    for (let i = v.trail.length - 1; i >= 0; i--) {
      const t = v.trail[i];
      const on = t.seg.len + t.off - d;
      if (on >= 0) {
        t.seg.pointAt(Math.min(on, t.seg.len), p);
        return;
      }
    }
    // behind the start of the network: extend straight back from the earliest known point
    const first = v.trail.length ? v.trail[0] : null;
    if (first) first.seg.pointAt(0, p);
    else v.seg.pointAt(0, p);
    const rest = d - (first ? first.seg.len + first.off : v.pos);
    p.x -= Math.cos(p.a) * rest;
    p.y -= Math.sin(p.a) * rest;
  }

  /**
   * Articulated vehicles (tram, 18 m bus) as k sections that follow the path: per section
   * [uid, cat, section, cx, cy, heading]. Returns the number of sections written.
   */
  snapshotSections(out: Float32Array, sections: Record<number, number>): number {
    let n = 0;
    const f = { x: 0, y: 0, a: 0 };
    const b = { x: 0, y: 0, a: 0 };
    for (const v of this.vehicles) {
      const k = sections[v.cat];
      if (!k) continue;
      const len = v.length / k;
      for (let i = 0; i < k; i++) {
        if (n * 6 + 6 > out.length) return n;
        this.pointBehind(v, i * len, f);
        this.pointBehind(v, (i + 1) * len, b);
        const o = n * 6;
        out[o] = v.uid;
        out[o + 1] = v.cat;
        out[o + 2] = i;
        out[o + 3] = (f.x + b.x) / 2;
        out[o + 4] = (f.y + b.y) / 2;
        out[o + 5] = Math.hypot(f.x - b.x, f.y - b.y) > 0.3 ? Math.atan2(f.y - b.y, f.x - b.x) : f.a;
        n++;
      }
    }
    return n;
  }

  snapshot(out: Float32Array): number {
    let n = 0;
    const p = this.tmp;
    for (const v of this.vehicles) {
      if (n * 6 + 6 > out.length) break;
      v.seg.pointAt(Math.min(v.pos, v.seg.len), p);
      const fx = p.x;
      const fy = p.y;
      const fa = p.a;
      let bx = fx - Math.cos(fa) * v.length;
      let by = fy - Math.sin(fa) * v.length;
      if (v.pos >= v.length) {
        v.seg.pointAt(v.pos - v.length, p);
        bx = p.x;
        by = p.y;
      } else {
        for (let i = v.trail.length - 1; i >= 0; i--) {
          const t = v.trail[i];
          const backOn = t.seg.len + t.off - v.length;
          if (backOn >= 0) {
            t.seg.pointAt(backOn, p);
            bx = p.x;
            by = p.y;
            break;
          }
        }
      }
      const o = n * 6;
      out[o] = v.uid;
      out[o + 1] = v.cat;
      out[o + 2] = (fx + bx) / 2;
      out[o + 3] = (fy + by) / 2;
      out[o + 4] = Math.hypot(fx - bx, fy - by) > 0.5 ? Math.atan2(fy - by, fx - bx) : fa;
      out[o + 5] = v.look;
      n++;
    }
    return n;
  }
}
