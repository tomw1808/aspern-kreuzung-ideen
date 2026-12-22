// LC2013-style lane changing, cooperative yielding, and lane-neighbour queries.

import { brakeGap, safeFollowSpeed, secureGap } from "./carFollow";
import type { Metrics } from "./metrics";
import type { Lane, Link, Seg } from "./network";
import type { Vehicle } from "./vehicle";

const LC_SPEED_GAIN_THRESHOLD = 0.6;
const COOP_MARGIN = 0.1; // extra metres a cooperating vehicle leaves on top of its minGap

export interface LaneChangeHost {
  readonly dt: number;
  readonly time: number;
  readonly metrics: Metrics;
  refreshBest(v: Vehicle): void;
  chooseLink(v: Vehicle, lane: Lane, ri: number): Link | null;
}

/**
 * Follow a vehicle in a neighbouring lane as if it were already in front, keeping the full minGap behind its
 * back, if that needs no more than normal braking (LC2013: a blocked follower makes room for a changer; a
 * changer blocked by the target lane's leader falls in behind it).
 */
export function cooperate(dt: number, v: Vehicle, other: Vehicle, vw: number): number {
  if (!other.inserted || other.arrival >= 0) return vw;
  if (v.seg.isLink || other.seg.isLink) return vw;
  const a = v.seg as Lane;
  const b = other.seg as Lane;
  if (a.edge !== b.edge) return vw;
  const otherBack = (other.pos * a.len) / b.len - other.length;
  const gap = otherBack - v.pos - v.minGap - COOP_MARGIN;
  if (gap < 0) return vw; // already too close or alongside: braking cannot open the gap any more
  const vs = safeFollowSpeed(v.cf, gap, other.speed, other.cf.decel);
  if (vs >= v.speed - v.cf.decel * dt) return Math.min(vw, vs);
  return vw;
}

export function laneChange(host: LaneChangeHost, v: Vehicle): void {
  if (v.seg.isLink || v.isStopped()) return;
  const lane = v.seg as Lane;
  if (!lane.edge || lane.edge.lanes.length < 2) return;
  if (v.bestRi !== v.ri) host.refreshBest(v);
  const myCont = (v.best.get(lane.idx) ?? 0) - v.pos;
  let target: Lane | null = null;
  let strategic = false;
  let urgent = false;

  if (v.forceLane && v.forceLane.edge === lane.edge && v.forceLane !== lane) {
    target = v.forceLane.index > lane.index ? lane.left() : lane.right();
    strategic = true;
    urgent = true;
  }
  v.forceLane = null;
  if (!target && v.lcFrozen) return;

  if (!target) {
    // strategic: a neighbour that continues further along the route
    let bestCont = myCont;
    for (const n of [lane.left(), lane.right()]) {
      if (!n || !n.allows(v.clsBit)) continue;
      const c = (v.best.get(n.idx) ?? 0) - v.pos;
      // also count lanes further out that are only reachable through this neighbour
      let reach = c;
      let k: Lane | null = n;
      while (k) {
        k = n.index > lane.index ? k.left() : k.right();
        if (k && k.allows(v.clsBit)) reach = Math.max(reach, (v.best.get(k.idx) ?? 0) - v.pos);
        else break;
      }
      if (reach > bestCont + 1e-6) {
        bestCont = reach;
        target = n;
      }
    }
    if (target) {
      // as SUMO's LC2013: usable distance = distance until the change is needed minus the queue on the
      // best lane's continuation, shared by the number of lanes to cross, compared with the lookahead
      const bestLane = bestLaneOf(v, lane);
      const offset = Math.max(1, Math.abs(bestLane.index - lane.index));
      const occ = occupation(host, v, bestLane, myCont + v.pos);
      const left = target.index > lane.index;
      const la = Math.max(v.speed, 13.89) * 10 * v.vt.lcStrategic * (left ? v.vt.lcLookaheadLeft : 1);
      const usable = myCont - occ;
      const mustStop = brakeGap(v.cf, v.speed) + v.length;
      if (usable / offset < la || myCont < mustStop + 5) {
        strategic = true;
        urgent = usable < Math.max(30, mustStop + 10);
      } else {
        target = null;
      }
    }
  }

  if (!target) {
    // speed gain, never into a lane that is worse for the route
    const here = expectedSpeed(v, lane, v.pos);
    let gainDir = 0;
    let gain = 0;
    for (const n of [lane.left(), lane.right()]) {
      if (!n || !n.allows(v.clsBit)) continue;
      const c = (v.best.get(n.idx) ?? 0) - v.pos;
      if (c < myCont - 1e-6 && c < 300) continue;
      const pos = (v.pos * n.len) / lane.len;
      const there = expectedSpeed(v, n, pos);
      const g = there - here;
      if (g > 1.0 && g > gain) {
        gain = g;
        gainDir = n.index > lane.index ? 1 : -1;
      }
    }
    if (gainDir !== 0) {
      if (v.lcGainDir !== gainDir) v.lcGain = 0;
      v.lcGainDir = gainDir;
      v.lcGain += ((host.dt * gain) / Math.max(v.allowed(lane), 1)) * v.vt.lcSpeedGain;
      if (v.lcGain > LC_SPEED_GAIN_THRESHOLD) target = gainDir > 0 ? lane.left() : lane.right();
    } else {
      v.lcGain = Math.max(0, v.lcGain - host.dt * 0.2);
    }
  }
  if (!target) return;

  const pos = (v.pos * target.len) / lane.len;
  const { leader, follower } = neighbours(target, pos, v);
  let ok = true;
  let blockedByLeader: Vehicle | null = null;
  let blockedByFollower: Vehicle | null = null;
  if (leader) {
    const gap = leader.back - pos - v.minGap;
    // urgent change at walking pace: the full minGap is enough (LC2013 accepts a gap of zero beyond minGap
    // when both are nearly stopped); otherwise the secure gap of the car-following model
    const need = urgent && v.speed < 1 ? 0 : secureGap(v.cf, v.speed, leader.v.speed, leader.v.cf.decel);
    if (gap < need) {
      ok = false;
      blockedByLeader = leader.v;
    }
  }
  if (follower) {
    const gap = pos - v.length - follower.pos - follower.minGap;
    const need = urgent && follower.speed < 1 ? 0 : secureGap(follower.cf, follower.speed, v.speed, v.cf.decel);
    if (gap < need) {
      ok = false;
      blockedByFollower = follower;
    }
  }
  if (ok) {
    doChange(host, v, lane, target, pos);
    return;
  }
  v.lcWish = target;
  v.lcWishT = host.time;
  // mutual blocking: two slow vehicles side by side that each want the other's lane swap places (as SUMO does)
  const other = blockedByFollower ?? blockedByLeader;
  if (strategic && other && other.lcWish === lane && other.lcWishT >= host.time - host.dt && v.speed < 1 && other.speed < 1 && !other.seg.isLink) {
    const otherLane = other.seg as Lane;
    if (otherLane === target && Math.abs((other.pos * lane.len) / target.len - v.pos) < Math.max(v.length + other.minGap, other.length + v.minGap)) {
      const posOther = (other.pos * lane.len) / target.len;
      doChange(host, other, target, lane, posOther);
      doChange(host, v, lane, target, pos);
      other.lcWish = null;
      v.lcWish = null;
      return;
    }
  }
  if (strategic && urgent) {
    if (blockedByFollower && blockedByFollower.vt.lcCooperative > 0) {
      blockedByFollower.coopLeader = v;
      blockedByFollower.coopUntil = host.time + host.dt * 2;
    }
    // the nearest follower may be alongside and unable to help; SUMO takes followers relative to the
    // changer's back, so the first vehicle behind that point is asked as well
    const behind = followerBehind(target, pos - v.length - 1e-6, v);
    if (behind && behind !== blockedByFollower && behind.vt.lcCooperative > 0) {
      behind.coopLeader = v;
      behind.coopUntil = host.time + host.dt * 2;
    }
    if (blockedByLeader) v.blockLeader = blockedByLeader;
  }
}

/** nearest vehicle on a lane whose front is at or behind position p */
export function followerBehind(lane: Lane, p: number, self: Vehicle): Vehicle | null {
  let f: Vehicle | null = null;
  for (const o of lane.veh) {
    if (o === self) continue;
    if (o.pos <= p) f = o;
    else break;
  }
  return f;
}

export function bestLaneOf(v: Vehicle, lane: Lane): Lane {
  let best = lane;
  let bc = v.best.get(lane.idx) ?? 0;
  for (const l of lane.edge!.lanes) {
    if (!l.allows(v.clsBit)) continue;
    const c = v.best.get(l.idx) ?? 0;
    if (c > bc + 1e-6 || (Math.abs(c - bc) <= 1e-6 && Math.abs(l.index - lane.index) < Math.abs(best.index - lane.index))) {
      best = l;
      bc = c;
    }
  }
  return best;
}

/** sum of vehicle lengths plus minGap on a lane and its continuation along the route, up to a distance */
export function occupation(host: Pick<LaneChangeHost, "chooseLink">, v: Vehicle, lane: Lane, upTo: number): number {
  let occ = 0;
  let seg: Seg | null = lane;
  let ri = v.ri;
  let acc = 0;
  for (let hop = 0; seg && hop < 8 && acc < upTo; hop++) {
    for (const o of seg.veh) if (o !== v && (hop > 0 || o.pos > v.pos - v.length)) occ += o.length + o.minGap;
    acc += seg.len;
    if (seg.isLink) {
      seg = (seg as Link).to;
      ri += 1;
    } else {
      seg = host.chooseLink(v, seg as Lane, ri);
    }
  }
  return occ;
}

export function doChange(host: Pick<LaneChangeHost, "chooseLink" | "metrics">, v: Vehicle, from: Lane, to: Lane, pos: number): void {
  from.remove(v);
  v.seg = to;
  v.pos = Math.min(pos, to.len);
  to.insertSorted(v);
  v.lcGain = 0;
  v.lcGainDir = 0;
  v.plannedLink = host.chooseLink(v, to, v.ri);
  host.metrics.laneChanged(v, from, to);
}

export function neighbours(lane: Lane, pos: number, self: Vehicle): { leader: { back: number; v: Vehicle } | null; follower: Vehicle | null } {
  let leader: { back: number; v: Vehicle } | null = null;
  let follower: Vehicle | null = null;
  for (const o of lane.veh) {
    if (o === self) continue;
    if (o.pos >= pos) {
      if (!leader) leader = { back: o.pos - o.length, v: o };
    } else {
      follower = o; // ascending: the last one below pos is the nearest follower
    }
  }
  for (const o of lane.partial) {
    if (o === self) continue;
    const t = o.trail.find((e) => e.seg === lane);
    if (!t) continue;
    const back = lane.len + t.off - o.length;
    if (back + o.length >= pos && (!leader || back < leader.back)) leader = { back, v: o };
  }
  return { leader, follower };
}

/** speed the vehicle could keep in a lane, given the leader within 150 m */
export function expectedSpeed(v: Vehicle, lane: Lane, pos: number): number {
  const vmax = v.allowed(lane);
  for (const o of lane.veh) {
    if (o === v || o.pos <= pos) continue;
    const gap = o.pos - o.length - pos - v.minGap;
    if (gap > 150) return vmax;
    return Math.min(vmax, Math.max(o.speed, safeFollowSpeed(v.cf, gap, o.speed, o.cf.decel) * 0.5));
  }
  return vmax;
}
