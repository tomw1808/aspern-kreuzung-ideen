// Junction right-of-way, pedestrian crossings, keep-clear and roundabout gap checks.
// Pure helpers invoked by Simulation during planning and pedestrian stepping.

import { brakeGap, timeToCover } from "./carFollow";
import type { CrossFoe, Crossing, Lane, Link } from "./network";
import { PERSON_RADIUS, type Pedestrians } from "./pedestrians";
import { isMajor, isRed, isYellow } from "./signals";
import type { Vehicle } from "./vehicle";

const JM_GAP = 1.0; // s, time gap a minor-road vehicle keeps to an approaching priority vehicle
const JM_CROSSING_GAP = 10; // m, SUMO's jmCrossingGap: persons about to step on closer than this to the conflict point block
const PED_SAFETY = 0.5; // m, clearance beside the vehicle's path on a crossing
const CONFLICT_CLEAR = 2.0; // a foe blocks until its back is this far past the conflict point (m, about half a lane)

export interface JunctionHost {
  readonly dt: number;
  readonly ignoreJunctionBlocker: number;
  closedWhy: string;
  chooseLink(v: Vehicle, lane: Lane, ri: number): Link | null;
}

/**
 * Can the vehicle enter this junction link now? (signal, right of way, crossings, keep clear)
 * mode "full": an ordinary link, decided at the stop line. A link with a SUMO internal junction (contPos) is decided
 * in two parts as in SUMO: "entry" at the stop line (signal, keep clear, foes crossing before the wait position)
 * and "wait" at the internal junction (the foes it yields to and that cross after the wait position).
 */
export function linkOpen(
  host: JunctionHost,
  v: Vehicle,
  link: Link,
  distEnd: number,
  vw: number,
  register: boolean,
  mode: "full" | "entry" | "wait" = "full",
): boolean {
  const st = link.tl ? link.tl.state(link.tli) : link.st;
  const cw = link.contPos ?? 0;
  // does the foe's path cross this link before the wait position? (unknown geometry: decided at the wait position)
  const before = (f: Link): boolean => {
    const c = f.foeConflict.get(link);
    return c !== undefined && c < cw;
  };
  const arrival = timeToCover(Math.max(distEnd, 0), v.speed, v.cf.accel, Math.max(vw, 1));
  const vEntry = Math.min(Math.max(v.speed, 1), v.allowed(link));
  const rest = mode === "wait" ? link.len - cw : link.len;
  const leave = arrival + timeToCover(rest + v.length, vEntry, v.cf.accel, Math.max(v.allowed(link), 1));
  let open = true;
  host.closedWhy = "";
  if (mode === "wait") {
    // the signal was passed at the stop line
  } else if (isRed(st)) {
    open = false;
    host.closedWhy = "red";
  } else if (isYellow(st)) {
    open = brakeGap(v.cf, v.speed) > distEnd; // stop if it can, go if it cannot
    if (!open) host.closedWhy = "yellow";
  }
  // SUMO MSLink::getLeaderInfo: a foe that has waited this long inside the junction is ignored, the others go round
  const ignored = (o: Vehicle): boolean => o.waiting >= host.ignoreJunctionBlocker;
  if (open) {
    for (const f of link.foes) {
      if (f.veh.length === 0 && f.partial.length === 0) continue;
      if (mode === "entry" && !before(f)) continue;
      if (mode === "wait" && before(f)) continue;
      const cp = link.foeConflict.get(f);
      // a foe waiting at its own internal junction blocks only the links that yield to it, or that it crosses
      // before its wait position (SUMO: it still counts for them, the others pass in front of it)
      // once its own signal has ended it is clearing the junction, and everybody waits for it
      const fc = f.contPos;
      const fst = f.tl ? f.tl.state(f.tli) : f.st;
      const clearing = f.tl !== null && (isRed(fst) || isYellow(fst));
      const waiting = (o: Vehicle): boolean =>
        (fc !== undefined && !clearing && o.pos <= fc + 0.5 && o.speed < 1 && !link.resp.includes(f) && !(cp !== undefined && cp <= fc)) ||
        // at the wait position only what is at or moving towards the conflict point counts; a foe standing short
        // of it is queued (it yields to this vehicle's approach in its own decision)
        (mode === "wait" && cp !== undefined && o.speed < 1 && o.pos < cp - 1) ||
        // a standing vehicle on a link merging into the same lane is no obstacle at the wait position; once it
        // moves on it becomes the leader in the target lane
        (mode === "wait" && cp === undefined && f.to === link.to && o.speed < 1);
      let o: Vehicle | undefined;
      if (cp === undefined) {
        // A vehicle in f.partial when f merges into link.to is already on link.to: scanAhead follows it there
        // (and keep-clear stops entry when link.kc is set), so it must not also lock the stop line upstream.
        o = f.veh.find((o) => o !== v && !waiting(o) && !ignored(o)) ?? (f.to === link.to ? undefined : f.partial.find((o) => o !== v && !ignored(o)));
      } else {
        // only a foe whose back has not yet cleared the conflict point blocks
        const clear = cp + CONFLICT_CLEAR;
        o = f.veh.find((o) => o !== v && o.pos - o.length < clear && !waiting(o) && !ignored(o));
        if (!o) {
          for (const q of f.partial) {
            if (q === v || ignored(q)) continue;
            const t = q.trail.find((e) => e.seg === f);
            if (t && f.len + t.off - q.length < clear) {
              o = q;
              break;
            }
          }
        }
      }
      if (o) {
        open = false;
        host.closedWhy = `foe inside ${o.id}`;
        break;
      }
    }
  }
  // at the internal junction a vehicle whose signal has ended is clearing the junction: it yields to nobody
  // approaching, only to vehicles already inside
  const clearingSelf = mode === "wait" && link.tl !== null && (isRed(st) || isYellow(st));
  if (open && !isMajor(st) && !clearingSelf) {
    outer: for (const r of link.resp) {
      if (mode === "entry" && !before(r)) continue;
      if (mode === "wait" && before(r)) continue;
      const rst = r.tl ? r.tl.state(r.tli) : r.st;
      if (isRed(rst)) continue;
      for (const a of r.appPrev) {
        if (!a.willPass || a.veh === v || a.veh.arrival >= 0) continue;
        const fa = a.arrival - host.dt;
        const fl = a.leave - host.dt;
        if (fa < leave + JM_GAP && fl > arrival - 0.5) {
          open = false;
          host.closedWhy = `yield to ${a.veh.id}`;
          break outer;
        }
      }
    }
  }
  if (open && mode !== "wait" && link.kc && link.junction.hasFoes && link.foes.length > 0) {
    const onRing = link.from.edge?.ring === true;
    const toRing = link.to.edge?.ring === true;
    if (onRing && toRing) {
      // cars in a circle follow one another across the joins; whoever wants in gives way anyway
    } else if (!hasRoom(host, link.to, v, link)) {
      open = false;
      host.closedWhy = "keep clear";
    } else if (toRing && !ringHasGap(link.to, v)) {
      open = false;
      host.closedWhy = "circle full";
    }
  }
  if (register && mode !== "wait" && distEnd <= Math.max(30, brakeGap(v.cf, v.speed) + v.speed * 3)) {
    link.appCur.push({ veh: v, arrival, leave, willPass: open });
  }
  return open;
}

/** SUMO's crossing rule (jmCrossingGap): a person on the crossing who has not yet passed the vehicle's path
 *  blocks it, however far away; where the crossing goes first, a person about to step on blocks it while
 *  within jmCrossingGap of the conflict point */
export function pedsBlock(peds: Pedestrians, v: Vehicle, cf: CrossFoe): boolean {
  const half = v.vt.width / 2 + PED_SAFETY;
  const lo = cf.cpos - half;
  const hi = cf.cpos + half;
  const on = peds.onCrossing.get(cf.c);
  if (on) {
    for (const q of on) {
      if (q.dir > 0 ? q.x - PERSON_RADIUS <= hi : q.x + PERSON_RADIUS >= lo) return true;
    }
  }
  if (cf.yields) {
    const app = peds.approaching.get(cf.c);
    if (app && app.length) {
      const clen = cf.c.line.len;
      for (const q of app) {
        const toConflict = q.d + (q.dir > 0 ? Math.max(0, lo) : Math.max(0, clen - hi));
        if (toConflict <= JM_CROSSING_GAP) return true;
      }
    }
  }
  return false;
}

/** a person may step onto a crossing without signal (it has priority, SUMO): unless a vehicle stands or drives in
 *  the crossing area right now; approaching vehicles must stop for the person (or drive on if they cannot) */
export function zebraClear(crossingFoeLinks: Map<Crossing, { link: Link; lpos: number }[]>, c: Crossing): boolean {
  const links = crossingFoeLinks.get(c);
  if (!links) return true;
  const half = c.width / 2 + 0.3;
  for (const { link, lpos } of links) {
    const lo = lpos - half;
    const hi = lpos + half;
    for (const o of link.veh) if (o.pos > lo && o.pos - o.length < hi) return false;
    for (const o of link.partial) {
      const t = o.trail.find((e) => e.seg === link);
      if (t && link.len + t.off - o.length < hi && link.len + t.off > lo) return false;
    }
  }
  return true;
}

/**
 * A full circle would lock: every car waits for the one ahead. So a car enters only if a gap of its own size is left
 * afterwards. A rule of this simplified engine; SUMO's drivers keep such gaps by themselves.
 */
export function ringHasGap(first: Lane, v: Vehicle): boolean {
  const lanes = new Set<Lane>([first]);
  let closed = false;
  let free = 0;
  const take = (seg: { len: number; veh: Vehicle[] }) => {
    free += seg.len;
    for (const o of seg.veh) if (o !== v) free -= o.length + o.minGap;
  };
  for (const lane of lanes) {
    take(lane);
    for (const l of lane.inLinks) if (!l.from.edge?.ring) for (const o of l.veh) if (o !== v) free -= o.length + o.minGap;
    for (const l of lane.out) {
      if (!l.to.edge?.ring) continue;
      if (l.to === first) closed = true;
      take(l);
      lanes.add(l.to);
    }
  }
  return !closed || free >= 2 * (v.length + v.minGap);
}

/**
 * Room behind the junction, minus vehicles already heading there through it. A lane shorter than the vehicle (the
 * pieces of a roundabout) is not enough by itself: as in SUMO (checkRewindLinkLanes) the free space goes on over
 * the following lanes of the route until a vehicle is met.
 */
export function hasRoom(host: Pick<JunctionHost, "chooseLink">, lane: Lane, v: Vehicle, via: Link): boolean {
  const need = v.length + v.minGap;
  let free = 0;
  let lastSpeed = 99;
  let on: Lane = lane;
  let ri = -1;
  for (let hop = 0; hop < 6; hop++) {
    let here = on.len;
    let met = false;
    if (on.veh.length) {
      here = on.veh[0].pos - on.veh[0].length;
      lastSpeed = on.veh[0].speed;
      met = true;
    }
    for (const o of on.partial) {
      if (o === v) continue;
      const t = o.trail.find((e) => e.seg === on);
      if (t) {
        here = Math.min(here, on.len + t.off - o.length);
        lastSpeed = Math.min(lastSpeed, o.speed);
        met = true;
      }
    }
    free += here;
    if (hop === 0) {
      for (const l of on.inLinks) {
        if (l === via) continue;
        for (const o of l.veh) free -= o.length + o.minGap;
      }
      for (const o of via.veh) if (o !== v) free -= o.length + o.minGap;
    }
    if (met || free >= need || on.len >= need) break;
    if (ri < 0) ri = v.route.indexOf(on.edge!, v.ri);
    if (ri < 0 || ri >= v.route.length - 1) return true; // drives off there
    const link: Link | null = host.chooseLink(v, on, ri);
    if (!link) break;
    if (link.veh.length) {
      const o = link.veh[0];
      free += o.pos - o.length;
      lastSpeed = o.speed;
      break;
    }
    free += link.len;
    on = link.to;
    ri += 1;
  }
  return free >= need || lastSpeed > 2;
}
