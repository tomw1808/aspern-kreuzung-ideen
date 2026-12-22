// Runtime network built from network.json: lanes, junction links (connections with their internal lanes),
// junction right-of-way, crossings, traffic lights and bus stops.

import { decodeRequest, type RightOfWay } from "./rightOfWay";
import { Signal } from "./signals";
import type { NetworkJson } from "./types";
import type { Vehicle } from "./vehicle";

export abstract class Seg {
  abstract readonly isLink: boolean;
  len = 0;
  speed = 0;
  /** vehicles whose front is on this segment, ascending position */
  veh: Vehicle[] = [];
  /** vehicles whose front has left but whose back is still on this segment */
  partial: Vehicle[] = [];
  shape: Float64Array = new Float64Array(0);
  cum: Float64Array = new Float64Array(0);
  geomLen = 0;

  protected setShape(flat: number[]): void {
    this.shape = Float64Array.from(flat);
    const n = flat.length / 2;
    this.cum = new Float64Array(Math.max(n, 1));
    for (let i = 1; i < n; i++) {
      const dx = flat[2 * i] - flat[2 * i - 2];
      const dy = flat[2 * i + 1] - flat[2 * i - 1];
      this.cum[i] = this.cum[i - 1] + Math.hypot(dx, dy);
    }
    this.geomLen = n > 0 ? this.cum[n - 1] : 0;
  }

  /** point and heading (radians, atan2 convention in network coordinates) at position s along the segment */
  pointAt(s: number, out: { x: number; y: number; a: number }): void {
    const n = this.shape.length / 2;
    if (n === 0) {
      out.x = 0;
      out.y = 0;
      out.a = 0;
      return;
    }
    if (n === 1) {
      out.x = this.shape[0];
      out.y = this.shape[1];
      out.a = 0;
      return;
    }
    const g = this.len > 0 ? (s * this.geomLen) / this.len : 0;
    let i = 1;
    // binary search for the segment containing g
    let lo = 1;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] < g) lo = mid + 1;
      else hi = mid;
    }
    i = lo;
    const x0 = this.shape[2 * i - 2];
    const y0 = this.shape[2 * i - 1];
    const x1 = this.shape[2 * i];
    const y1 = this.shape[2 * i + 1];
    const segLen = this.cum[i] - this.cum[i - 1];
    const f = segLen > 0 ? (g - this.cum[i - 1]) / segLen : 0;
    out.x = x0 + (x1 - x0) * f;
    out.y = y0 + (y1 - y0) * f;
    out.a = Math.atan2(y1 - y0, x1 - x0);
  }

  insertSorted(v: Vehicle): void {
    const arr = this.veh;
    let i = arr.length;
    while (i > 0 && arr[i - 1].pos > v.pos) i--;
    arr.splice(i, 0, v);
  }

  remove(v: Vehicle): void {
    const i = this.veh.indexOf(v);
    if (i >= 0) this.veh.splice(i, 1);
  }

  removePartial(v: Vehicle): void {
    const i = this.partial.indexOf(v);
    if (i >= 0) this.partial.splice(i, 1);
  }
}

export class Edge {
  /** circulating lane of a roundabout */
  ring = false;
  lanes: Lane[] = [];
  constructor(
    readonly idx: number,
    readonly id: string,
    readonly name: string,
    readonly type: string,
  ) {}
}

export class Lane extends Seg {
  readonly isLink = false;
  edge: Edge | null = null;
  index = 0;
  out: Link[] = [];
  outByEdge = new Map<number, Link[]>();
  inLinks: Link[] = [];
  stops: BusStop[] = [];
  constructor(
    readonly idx: number,
    readonly id: string,
    readonly kind: "n" | "i",
    len: number,
    speed: number,
    readonly width: number,
    readonly cls: number,
    shape: number[],
  ) {
    super();
    this.len = Math.max(len, 0.1);
    this.speed = speed;
    this.setShape(shape);
  }
  allows(clsBit: number): boolean {
    return (this.cls & clsBit) !== 0;
  }
  left(): Lane | null {
    return this.edge?.lanes[this.index + 1] ?? null;
  }
  right(): Lane | null {
    return this.index > 0 ? (this.edge?.lanes[this.index - 1] ?? null) : null;
  }
}

export interface Approach {
  veh: Vehicle;
  arrival: number; // seconds from the registration step until the front reaches the link
  leave: number; // seconds until the back has left the link
  willPass: boolean;
}

export interface CrossFoe {
  c: Crossing;
  lpos: number; // position on the link where its path crosses the crossing's centre line
  cpos: number; // position along the crossing (geometric, from its shape start)
  stopAt: number; // where a vehicle waits for pedestrians: before the crossing edge, at least the link start
  yields: boolean; // the junction table lets the crossing go first (vehicles also wait for persons about to enter)
}

export class Crossing {
  constructor(
    readonly id: string,
    readonly junction: Junction,
    readonly ji: number,
    readonly tl: Signal | null,
    readonly tli: number,
    readonly width: number,
    readonly shape: number[],
    readonly length: number,
    readonly ends: string[] = [],
  ) {}

  /** the crossing's centre line as a segment-like shape (geometric length) */
  get line(): Seg {
    if (!this._line) {
      const n = this.shape.length / 2;
      const cum = new Float64Array(Math.max(n, 1));
      for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(this.shape[2 * i] - this.shape[2 * i - 2], this.shape[2 * i + 1] - this.shape[2 * i - 1]);
      this._line = { shape: Float64Array.from(this.shape), cum, geomLen: cum[n - 1], len: cum[n - 1] } as unknown as Seg;
    }
    return this._line;
  }
  private _line: Seg | null = null;
}

export class Link extends Seg {
  readonly isLink = true;
  resp: Link[] = [];
  foes: Link[] = [];
  /** walkingareas the path runs over (bicycle paths): id and position along the link where it enters */
  waFoes: { wa: string; d: number; near: string[] }[] = [];
  /** position on each foe link where its path crosses this one (absent: block while the foe link is occupied) */
  foeConflict = new Map<Link, number>();
  /** pedestrian crossings this link's path crosses: where (on the link and along the crossing), whether it yields */
  crossFoes: CrossFoe[] = [];
  appPrev: Approach[] = [];
  appCur: Approach[] = [];
  /** SUMO internal junction: position along the link where a vehicle waits for the foes it yields to (cont link) */
  contPos: number | undefined = undefined;
  constructor(
    readonly idx: number,
    readonly from: Lane,
    readonly to: Lane,
    readonly via: Lane[],
    readonly junction: Junction,
    readonly ji: number,
    readonly tl: Signal | null,
    readonly tli: number,
    readonly dir: string,
    readonly st: string,
    readonly kc: boolean,
    readonly cls: number,
  ) {
    super();
    const flat: number[] = [];
    if (via.length) {
      for (const l of via) {
        const s = Array.from(l.shape);
        // drop a duplicated joint point
        if (flat.length && s.length && flat[flat.length - 2] === s[0] && flat[flat.length - 1] === s[1]) s.splice(0, 2);
        flat.push(...s);
      }
      this.len = via.reduce((a, l) => a + l.len, 0);
      this.speed = Math.min(...via.map((l) => l.speed));
    } else {
      const fs = from.shape;
      flat.push(fs[fs.length - 2], fs[fs.length - 1], to.shape[0], to.shape[1]);
      this.len = Math.max(Math.hypot(to.shape[0] - fs[fs.length - 2], to.shape[1] - fs[fs.length - 1]), 0.1);
      this.speed = to.speed;
    }
    this.setShape(flat);
  }
}

export class Junction {
  links: Link[] = [];
  linkByJi = new Map<number, Link[]>();
  crossings: Crossing[] = [];
  crossingByJi = new Map<number, Crossing>();
  readonly row: RightOfWay;
  readonly hasFoes: boolean;
  constructor(
    readonly idx: number,
    readonly id: string,
    readonly type: string,
    readonly x: number,
    readonly y: number,
    readonly shape: number[],
    resp: string[],
    foes: string[],
  ) {
    this.row = decodeRequest(resp, foes);
    this.hasFoes = this.row.foes.some((f) => f.length > 0);
  }
}

export class BusStop {
  constructor(
    readonly id: string,
    readonly name: string,
    readonly lane: Lane,
    readonly start: number,
    readonly end: number,
  ) {}
}

export class Network {
  edges: Edge[] = [];
  edgeById = new Map<string, Edge>();
  lanes: Lane[] = [];
  laneById = new Map<string, Lane>();
  links: Link[] = [];
  junctions: Junction[] = [];
  junctionById = new Map<string, Junction>();
  signals: Signal[] = [];
  signalById = new Map<string, Signal>();
  busStops = new Map<string, BusStop>();
  classes: Record<string, number>;

  constructor(
    readonly json: NetworkJson,
    logSignals: string[] = [],
  ) {
    this.classes = json.meta.classes;
    for (const t of json.tls) {
      const s = new Signal(t, logSignals.includes(t.id));
      this.signals.push(s);
      this.signalById.set(t.id, s);
    }
    json.edges.forEach((e, i) => {
      const edge = new Edge(i, e.id, e.name, e.type);
      edge.ring = e.ring === true;
      this.edges.push(edge);
      this.edgeById.set(e.id, edge);
    });
    json.lanes.forEach((l, i) => {
      const lane = new Lane(i, l.id, l.k, l.len, l.spd, l.w, l.cls, l.sh);
      if (l.e !== undefined) {
        lane.edge = this.edges[l.e];
        lane.index = l.i ?? 0;
      }
      this.lanes.push(lane);
      this.laneById.set(l.id, lane);
    });
    for (const e of json.edges) {
      const edge = this.edgeById.get(e.id)!;
      edge.lanes = e.lanes.map((li) => this.lanes[li]).sort((a, b) => a.index - b.index);
    }
    json.junctions.forEach((j, i) => {
      const junction = new Junction(i, j.id, j.type, j.x, j.y, j.sh, j.resp, j.foes);
      for (const c of j.crossings) {
        const cr = new Crossing(c.id, junction, c.ji, c.tl ? (this.signalById.get(c.tl) ?? null) : null, c.tli, c.w, c.sh, c.len, c.ends ?? []);
        junction.crossings.push(cr);
        junction.crossingByJi.set(c.ji, cr);
      }
      this.junctions.push(junction);
      this.junctionById.set(j.id, junction);
    });
    json.links.forEach((l, i) => {
      const from = this.lanes[l.from];
      const to = this.lanes[l.to];
      const junction = this.junctions[l.j];
      const link = new Link(
        i,
        from,
        to,
        l.via.map((v) => this.lanes[v]),
        junction,
        l.ji,
        l.tl ? (this.signalById.get(l.tl) ?? null) : null,
        l.tli,
        l.dir,
        l.st,
        l.kc === 1,
        l.cls,
      );
      if (l.wa) link.waFoes = l.wa.map((w) => ({ wa: w.wa, d: w.d, near: w.near ?? [] }));
      if (l.cw !== undefined && l.cw > 0 && l.cw < link.len) link.contPos = l.cw;
      this.links.push(link);
      junction.links.push(link);
      if (!junction.linkByJi.has(l.ji)) junction.linkByJi.set(l.ji, []);
      junction.linkByJi.get(l.ji)!.push(link);
      from.out.push(link);
      to.inLinks.push(link);
      const te = to.edge!.idx;
      if (!from.outByEdge.has(te)) from.outByEdge.set(te, []);
      from.outByEdge.get(te)!.push(link);
    });
    // right of way between links of the same junction
    for (const j of this.junctions) {
      for (const link of j.links) {
        if (link.ji < 0) continue;
        for (const k of j.row.yieldsTo[link.ji] ?? []) {
          for (const other of j.linkByJi.get(k) ?? []) if (other !== link) link.resp.push(other);
        }
        for (const k of j.row.foes[link.ji] ?? []) {
          for (const other of j.linkByJi.get(k) ?? []) if (other !== link && other.from !== link.from) link.foes.push(other);
        }
      }
    }
    // conflict points: where a foe's path crosses this link's path, as a position on the foe link. A vehicle on
    // the foe link blocks this link until its back has cleared that point (SUMO's foe conflict positions).
    // Merging links (same target lane) and foes whose paths never cross block while on the link.
    for (const link of this.links) {
      for (const f of link.foes) {
        if (f.to === link.to) continue;
        const hit = firstCrossing(f, link);
        if (hit !== null) link.foeConflict.set(f, hit);
      }
    }
    // pedestrian crossings on each link's path (from the junction table's foes), with the conflict point
    for (const j of this.junctions) {
      for (const link of j.links) {
        if (link.ji < 0) continue;
        const yields = new Set(j.row.yieldsTo[link.ji] ?? []);
        for (const k of j.row.foes[link.ji] ?? []) {
          const c = j.crossingByJi.get(k);
          if (!c || c.shape.length < 4) continue;
          let lpos = firstCrossing(link, c.line);
          let cpos = firstCrossing(c.line, link);
          if (lpos === null || cpos === null) {
            // the paths do not touch in the drawn geometry: use the end of the link and the nearest crossing point
            lpos = link.len;
            cpos = nearestAlong(c.line, link.shape[link.shape.length - 2], link.shape[link.shape.length - 1]);
          }
          link.crossFoes.push({ c, lpos, cpos, stopAt: Math.max(0, lpos - c.width / 2 - 1.0), yields: yields.has(k) });
        }
        link.crossFoes.sort((a, b) => a.stopAt - b.stopAt);
      }
    }
    for (const s of json.busStops) {
      const lane = this.lanes[s.lane];
      const stop = new BusStop(s.id, s.name, lane, s.start, s.end);
      lane.stops.push(stop);
      this.busStops.set(s.id, stop);
    }
  }

  classBit(vClass: string): number {
    return this.classes[vClass] ?? this.classes["passenger"];
  }
}

/** position along a (lane units) where the path of a first crosses the path of b, or null */
export function firstCrossing(a: Seg, b: Seg): number | null {
  const A = a.shape;
  const B = b.shape;
  const na = A.length / 2;
  const nb = B.length / 2;
  for (let i = 0; i < na - 1; i++) {
    const ax = A[2 * i];
    const ay = A[2 * i + 1];
    const bx = A[2 * i + 2];
    const by = A[2 * i + 3];
    for (let k = 0; k < nb - 1; k++) {
      const cx = B[2 * k];
      const cy = B[2 * k + 1];
      const dx = B[2 * k + 2];
      const dy = B[2 * k + 3];
      const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
      if (Math.abs(den) < 1e-12) continue;
      const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den;
      const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
        const g = a.cum[i] + t * (a.cum[i + 1] - a.cum[i]);
        return a.geomLen > 0 ? (g * a.len) / a.geomLen : g;
      }
    }
  }
  return null;
}

/** distance along a segment-like shape of the point nearest to (x, y) */
export function nearestAlong(a: Seg, x: number, y: number): number {
  const A = a.shape;
  let best = Infinity;
  let at = 0;
  for (let i = 0; i < A.length / 2 - 1; i++) {
    const ax = A[2 * i];
    const ay = A[2 * i + 1];
    const dx = A[2 * i + 2] - ax;
    const dy = A[2 * i + 3] - ay;
    const L2 = dx * dx + dy * dy || 1;
    const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
    const d = Math.hypot(ax + dx * f - x, ay + dy * f - y);
    if (d < best) {
      best = d;
      at = a.cum[i] + f * (a.cum[i + 1] - a.cum[i]);
    }
  }
  return at;
}
