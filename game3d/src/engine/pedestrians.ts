// Pedestrians as agents: every person of the SUMO run walks the path it walked there (demand.json "pedPaths":
// a polyline over footpaths, walkingareas and crossings) at its own free speed, starting when it started in SUMO.
//
// At each crossing (a "gate" on the path) a person waits at a signalised crossing until pedestrian green (nobody
// walks on red: SUMO jamtime 3600 s) and at a zebra until no vehicle stands in the crossing or approaches it too
// fast to stop. Once on the crossing it walks on. There is no pedestrian-pedestrian interaction: SUMO's striping
// model spreads groups over the width of the crossing, which matters little for the vehicles.
//
// Vehicles query the persons on and approaching a crossing (Simulation.pedsBlock), bicycles the persons standing
// at crossing ends on a walkingarea (walkingAreaBusy).

import type { Crossing, Network } from "./network";
import { isGreen } from "./signals";
import type { BurstJson, PedPathJson, PersonJson } from "./types";

export const PERSON_RADIUS = 0.25; // m, half the depth of a walking person
const WAIT_BEFORE_GATE = 0.3; // m, where a person waits before the crossing
const APPROACH_LOOK = 15; // m, persons this close to an open crossing count as approaching it

export interface Gate {
  s: number; // distance along the path where the crossing starts
  c: Crossing;
  len: number;
  dir: 1 | -1; // walks along the crossing's shape (1) or against it (-1)
}

/** how far beside their line people are drawn at most, m */
export const SPREAD = 0.8;
const SAMPLE = 0.5; // m, distance between the places where a path's room is looked up
const KERB_GAP = 0.15; // m, kept free between a person's line and a lane

/** whether a point lies on a lane for motor vehicles; lanes are kept in cells of 8 m for a quick answer */
export function onLanes(net: Network): (x: number, y: number) => boolean {
  const CELL = 8;
  const cells = new Map<string, number[][]>();
  for (const l of net.lanes) {
    if (!(l.cls & (1 | 2 | 4 | 8 | 32))) continue;
    const h = l.width / 2 + KERB_GAP;
    for (let i = 2; i < l.shape.length; i += 2) {
      const g = [l.shape[i - 2], l.shape[i - 1], l.shape[i], l.shape[i + 1], h];
      for (let cx = Math.floor((Math.min(g[0], g[2]) - h) / CELL); cx <= Math.floor((Math.max(g[0], g[2]) + h) / CELL); cx++) {
        for (let cy = Math.floor((Math.min(g[1], g[3]) - h) / CELL); cy <= Math.floor((Math.max(g[1], g[3]) + h) / CELL); cy++) {
          const list = cells.get(`${cx} ${cy}`);
          if (list) list.push(g);
          else cells.set(`${cx} ${cy}`, [g]);
        }
      }
    }
  }
  return (x, y) =>
    (cells.get(`${Math.floor(x / CELL)} ${Math.floor(y / CELL)}`) ?? []).some(([ax, ay, bx, by, h]) => {
      const L2 = (bx - ax) ** 2 + (by - ay) ** 2;
      const f = L2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2)) : 0;
      return (ax + (bx - ax) * f - x) ** 2 + (ay + (by - ay) * f - y) ** 2 < h * h;
    });
}

export class PedPath {
  /** room to the left [0] and to the right [1] of the line before a lane begins, every SAMPLE metres */
  private room: [Float32Array, Float32Array] | null = null;
  readonly pts: Float64Array;
  readonly cum: Float64Array;
  readonly len: number;
  readonly gates: Gate[] = [];
  readonly was: { s0: number; s1: number; wa: string; pc: string | null; nc: string | null }[];

  constructor(j: PedPathJson, crossingById: Map<string, Crossing>) {
    this.pts = Float64Array.from(j.pts);
    const n = j.pts.length / 2;
    this.cum = new Float64Array(n);
    for (let i = 1; i < n; i++) this.cum[i] = this.cum[i - 1] + Math.hypot(j.pts[2 * i] - j.pts[2 * i - 2], j.pts[2 * i + 1] - j.pts[2 * i - 1]);
    this.len = this.cum[n - 1];
    for (const g of j.gates) {
      const c = crossingById.get(g.c);
      if (c) this.gates.push({ s: g.s, c, len: g.len, dir: g.dir > 0 ? 1 : -1 });
    }
    this.was = j.was;
  }

  /** beside a lane people keep to the pavement: limits how far from the line they are drawn, except on crossings */
  keepOff(road: (x: number, y: number) => boolean): void {
    const n = Math.ceil(this.len / SAMPLE) + 1;
    const q = { x: 0, y: 0, a: 0 };
    const side = (sign: number): Float32Array => {
      const raw = new Float32Array(n).fill(SPREAD);
      for (let i = 0; i < n; i++) {
        const s = Math.min(this.len, i * SAMPLE);
        if (this.gates.some((g) => s >= g.s && s <= g.s + g.len)) continue;
        this.at(s, q);
        for (let d = 0; d <= SPREAD + 1e-6; d += 0.1) {
          if (!road(q.x - Math.sin(q.a) * d * sign, q.y + Math.cos(q.a) * d * sign)) continue;
          raw[i] = Math.max(0, d - 0.1);
          break;
        }
      }
      // the smallest room nearby, then its mean: nobody jumps sideways
      const around = (a: Float32Array, k: number, f: (v: Float32Array) => number) => a.map((_, i) => f(a.subarray(Math.max(0, i - k), i + k + 1)));
      return around(around(raw, 3, (v) => Math.min(...v)), 2, (v) => v.reduce((a, b) => a + b, 0) / v.length);
    };
    this.room = [side(1), side(-1)];
  }

  /** the offset to the left (right: negative) at which a person is drawn at distance s */
  beside(s: number, lat: number): number {
    if (!this.room) return lat;
    const r = this.room[lat > 0 ? 0 : 1];
    const f = Math.min(r.length - 1, Math.max(0, s / SAMPLE));
    const i = Math.floor(f);
    const most = r[i] + ((r[i + 1] ?? r[i]) - r[i]) * (f - i);
    return Math.sign(lat) * Math.min(Math.abs(lat), most);
  }

  /** point and heading at distance s */
  at(s: number, out: { x: number; y: number; a: number }): void {
    const n = this.cum.length;
    let i = 1;
    while (i < n - 1 && this.cum[i] < s) i++;
    const s0 = this.cum[i - 1];
    const L = this.cum[i] - s0 || 1;
    const f = Math.min(1, Math.max(0, (s - s0) / L));
    const x0 = this.pts[2 * i - 2];
    const y0 = this.pts[2 * i - 1];
    const x1 = this.pts[2 * i];
    const y1 = this.pts[2 * i + 1];
    out.x = x0 + (x1 - x0) * f;
    out.y = y0 + (y1 - y0) * f;
    out.a = Math.atan2(y1 - y0, x1 - x0);
  }
}

export class Person {
  s = 0;
  start: number; // start time in this run (pupils: set when their pulse is released)
  gi = 0; // next gate not yet entered
  done = false;
  waiting = false;
  constructor(
    readonly uid: number,
    readonly id: string,
    readonly kind: number, // 0 adult, 1 child, 2 teenager
    readonly v: number,
    readonly t0: number,
    readonly path: PedPath,
    readonly lat: number, // lateral offset for drawing (m)
  ) {
    this.start = t0;
  }
}

/** a pupil pulse waiting for its vehicle; its persons start relative to their SUMO release time */
export interface Burst {
  json: BurstJson;
  persons: Person[];
  sumoT: number; // when SUMO released the group (first start among its persons)
  released: number; // release time in this run, -1 while pending
}

/** a group released this many seconds after its expected time without its vehicle arriving (traci_run.py) */
export const BURST_LATE_S = 900;

/** a person on a crossing, in the crossing's own coordinate (0 at its shape start) */
export interface OnCrossing {
  x: number;
  dir: 1 | -1;
  v: number;
}

/** a person heading for a crossing it may enter now: distance to the crossing edge */
export interface Approaching {
  d: number;
  dir: 1 | -1;
  v: number;
}

export class Pedestrians {
  persons: Person[] = []; // persons with a known start time, by start
  private waitingStart: Person[] = []; // pupils whose pulse has not been released
  readonly active: Person[] = [];
  private next = 0;
  /** pupil pulses whose vehicle has not arrived yet, by pulse index */
  readonly bursts = new Map<number, Burst>();
  readonly onCrossing = new Map<Crossing, OnCrossing[]>();
  readonly approaching = new Map<Crossing, Approaching[]>();
  private waBusy = new Set<string>();
  /** whether a person may step onto an unsignalised crossing now (set by the simulation) */
  zebraClear: (c: Crossing) => boolean = () => true;

  constructor(net: Network, persons: PersonJson[] | undefined, paths: PedPathJson[] | undefined, bursts?: BurstJson[]) {
    if (!persons || !paths) return;
    const pulses = new Map((bursts ?? []).map((b) => [b.k, b]));
    const byId = new Map<string, Crossing>();
    for (const j of net.junctions) for (const c of j.crossings) byId.set(c.id, c);
    const pp = paths.map((p) => new PedPath(p, byId));
    const road = onLanes(net);
    for (const p of pp) p.keepOff(road);
    persons.forEach((p, i) => {
      const lat = (((i * 2654435761) >>> 0) % 1000) / 1000 - 0.5; // -0.5 .. 0.5, stable per person
      const person = new Person(i, p.id, p.k, p.v, p.t, pp[p.p], lat * 2 * SPREAD);
      this.persons.push(person);
      const pulse = p.b !== undefined ? pulses.get(p.b) : undefined;
      if (pulse && pulse.trigger !== "timetable") {
        let b = this.bursts.get(pulse.k);
        if (!b) this.bursts.set(pulse.k, (b = { json: pulse, persons: [], sumoT: Infinity, released: -1 }));
        b.persons.push(person);
        b.sumoT = Math.min(b.sumoT, p.t);
        person.start = Infinity; // until the pulse is released
      }
    });
    this.persons.sort((a, b) => a.start - b.start || a.uid - b.uid);
    this.waitingStart = this.persons.filter((p) => p.start === Infinity);
    this.persons = this.persons.filter((p) => p.start !== Infinity);
  }

  /** release a pupil pulse now: its persons start at now + their offset after SUMO's release */
  release(k: number, now: number): void {
    const b = this.bursts.get(k);
    if (!b || b.released >= 0) return;
    b.released = now;
    for (const p of b.persons) p.start = now + Math.max(0, p.t0 - b.sumoT);
    this.waitingStart = this.waitingStart.filter((p) => p.start === Infinity);
    // merge into the not yet started part of the start-ordered list
    const rest = this.persons.slice(this.next).concat(b.persons).sort((x, y) => x.start - y.start || x.uid - y.uid);
    this.persons = this.persons.slice(0, this.next).concat(rest);
  }

  /** all persons, started or not (for counts) */
  get all(): number {
    return this.persons.length + this.waitingStart.length;
  }

  /** a person may step onto this crossing now */
  gateOpen(c: Crossing): boolean {
    if (c.tl) return isGreen(c.tl.state(c.tli));
    return this.zebraClear(c);
  }

  step(t: number, dt: number): void {
    while (this.next < this.persons.length && this.persons[this.next].start <= t + 1e-9) this.active.push(this.persons[this.next++]);
    let w = 0;
    for (const p of this.active) {
      let left = p.v * dt;
      p.waiting = false;
      while (left > 1e-9) {
        const g = p.path.gates[p.gi];
        if (g && p.s + left >= g.s - WAIT_BEFORE_GATE) {
          if (!this.gateOpen(g.c)) {
            p.s = Math.max(p.s, g.s - WAIT_BEFORE_GATE);
            p.waiting = true;
            break;
          }
          const d = Math.min(Math.max(0, g.s - p.s), left);
          p.s += d;
          left -= d;
          p.gi++;
          continue;
        }
        p.s += left;
        left = 0;
      }
      if (p.s >= p.path.len) {
        p.done = true;
        continue;
      }
      this.active[w++] = p;
    }
    this.active.length = w;
    this.index();
  }

  /** persons per crossing (on it, or heading for it with the crossing open) and per walkingarea crossing end */
  private index(): void {
    for (const l of this.onCrossing.values()) l.length = 0;
    for (const l of this.approaching.values()) l.length = 0;
    this.waBusy.clear();
    for (const p of this.active) {
      const path = p.path;
      const prev = path.gates[p.gi - 1];
      if (prev && p.s <= prev.s + prev.len + PERSON_RADIUS) {
        const along = p.s - prev.s;
        let l = this.onCrossing.get(prev.c);
        if (!l) this.onCrossing.set(prev.c, (l = []));
        l.push({ x: prev.dir > 0 ? along : prev.len - along, dir: prev.dir, v: p.v });
      }
      const g = path.gates[p.gi];
      if (g && g.s - p.s < APPROACH_LOOK && this.gateOpen(g.c)) {
        let l = this.approaching.get(g.c);
        if (!l) this.approaching.set(g.c, (l = []));
        l.push({ d: Math.max(0, g.s - p.s), dir: g.dir, v: p.v });
      }
      for (const w of path.was) {
        if (p.s >= w.s0 - WAIT_BEFORE_GATE - 0.1 && p.s <= w.s1 + 0.1) {
          if (w.pc) this.waBusy.add(`${w.wa}|${w.pc}`);
          if (w.nc) this.waBusy.add(`${w.wa}|${w.nc}`);
        }
      }
    }
  }

  /** pedestrians stand at, or walk near, the given crossings' ends on this walkingarea now */
  walkingAreaBusy(wa: string, crossings: string[]): boolean {
    for (const c of crossings) if (this.waBusy.has(`${wa}|${c}`)) return true;
    return false;
  }

  /** a person is on this crossing now */
  occupied(c: Crossing): boolean {
    return (this.onCrossing.get(c)?.length ?? 0) > 0;
  }

  /** 5 floats per walking person: uid, kind (0 adult, 1 child, 2 teenager), x, y, heading */
  snapshot(out: Float32Array): number {
    const q = { x: 0, y: 0, a: 0 };
    let n = 0;
    for (const p of this.active) {
      if (n * 5 + 5 > out.length) break;
      p.path.at(p.s, q);
      const o = n * 5;
      out[o] = p.uid;
      out[o + 1] = p.kind;
      const lat = p.path.beside(p.s, p.lat);
      out[o + 2] = q.x - Math.sin(q.a) * lat;
      out[o + 3] = q.y + Math.cos(q.a) * lat;
      out[o + 4] = q.a;
      n++;
    }
    return n;
  }
}
