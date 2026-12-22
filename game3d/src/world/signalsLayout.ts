// Pure layout of per-approach car signals and shared pedestrian/cycle crossing masts.
// Takes only network.json + ground.json (no WebGL / Three.js) so tests can verify every variant directly.
//
// Placement rules:
// - One mast per signalised car approach, on the right kerb (pavement or raised island) beside the stop line.
// - Never on roadway (asphalt, parking), cycle path (bike) or crossing area; searches along the kerb if needed.
// - Approaches with 2+ car lanes get a second set of heads: on a raised island at the left when one exists within reach,
//   otherwise overhead on a cantilever arm from the right mast (ASSUMED: standard Vienna Auslegermast, 5.4 m clearance).
// - Distinct signal programmes on one approach appear side by side with arrow lamps (left, straight, right); identical
//   programmes are drawn only once. Tram-only and bus-only links are not drawn as car signals.
// - Pedestrian and cycle crossings get one mast per end, shared where parallel crossings lie side by side.

import type { NetLinkJson, NetworkJson } from "../engine/types";
import { geoLen, pointAlong } from "./geom";
import { lies, type GroundJson } from "./ground";

const CAR_CLS = 1 | 2; // passenger or truck (excludes tram-only 8, bus-only 4, bicycle-only 16)

export type ArrowKind = "none" | "left" | "straight" | "right" | "left_straight" | "right_straight" | "left_right";

export interface SignalMastPlan {
  x: number;
  y: number;
  /** facing direction in Three.js Y-rotation (local +x faces approaching drivers or across the crossing) */
  a: number;
  kind: "car" | "car_arm" | "wire_pole" | "walker";
  /** cantilever arm length along local +z (driver's left, over the lanes), metres */
  armLen: number;
  /** number of side-by-side heads on the upright post */
  postHeads: number;
  /** number of side-by-side heads on the cantilever arm (0 when no arm) */
  armHeads: number;
  /** crossing or edge identifier, for diagnostics */
  ref: string;
}

export interface SignalWirePlan {
  from: [number, number];
  to: [number, number];
  h: number;
}

export interface HangingHeadPlan {
  x: number;
  y: number;
  a: number;
  h: number;
  count: number;
}

export interface SignalHeadPlan {
  sig: number;
  tli: number;
  /** world position of the head housing centre in SUMO (x, y) and height above KERB_H */
  x: number;
  y: number;
  h: number;
  a: number;
  arrow: ArrowKind;
  walker: boolean;
  /** signalised car lane indices whose state this head displays */
  lanes: number[];
}

export interface OfficerPlan {
  x: number;
  y: number;
  a: number;
}

export interface SignalLayout {
  masts: SignalMastPlan[];
  wires: SignalWirePlan[];
  hanging: HangingHeadPlan[];
  heads: SignalHeadPlan[];
  officers: OfficerPlan[];
  /** car-signalised lane indices that must each be covered by at least one head */
  carSignalLanes: number[];
}

/** True when a link carries a real car traffic light (not officer, rail crossing, tram/bus/bike-only, dark or always-green). */
export function hasCarLight(net: NetworkJson, l: NetLinkJson): boolean {
  if (!l.tl || !(l.cls & CAR_CLS)) return false;
  if (net.junctions[l.j].type === "rail_crossing") return false;
  const t = net.tls.find((q) => q.id === l.tl);
  if (!t || t.officer) return false;
  const phases = t.programs[t.active]?.phases;
  if (!phases?.length) return false;
  return phases.some((p) => {
    const ch = p.s[l.tli];
    return ch === "r" || ch === "R" || ch === "y" || ch === "Y" || ch === "u";
  });
}

function heading(sh: number[], end: boolean): number {
  const o = end ? sh.length - 4 : 0;
  return Math.atan2(sh[o + 3] - sh[o + 1], sh[o + 2] - sh[o]);
}

function classifyArrow(net: NetworkJson, links: NetLinkJson[]): ArrowKind {
  let left = false;
  let straight = false;
  let right = false;
  for (const l of links) {
    const f = net.lanes[l.from];
    const t = net.lanes[l.to];
    if (f.sh.length >= 4 && t.sh.length >= 4) {
      let ang = heading(t.sh, false) - heading(f.sh, true);
      while (ang > Math.PI) ang -= 2 * Math.PI;
      while (ang < -Math.PI) ang += 2 * Math.PI;
      if (ang > 0.35) left = true;
      else if (ang < -0.35) right = true;
      else straight = true;
    } else {
      const d = l.dir.toLowerCase();
      if (d === "l") left = true;
      else if (d === "r") right = true;
      else straight = true;
    }
  }
  if (left && straight && right) return "none";
  if (left && straight) return "left_straight";
  if (right && straight) return "right_straight";
  if (left && right) return "left_right";
  if (left) return "left";
  if (right) return "right";
  if (straight) return "straight";
  return "none";
}

function arrowSortOrder(a: ArrowKind): number {
  switch (a) {
    case "left":
      return 0;
    case "left_straight":
      return 1;
    case "straight":
      return 2;
    case "left_right":
      return 3;
    case "right_straight":
      return 4;
    case "right":
      return 5;
    default:
      return 2;
  }
}

interface CrossRect {
  x0: number;
  y0: number;
  ux: number;
  uy: number;
  len: number;
  half: number;
}

/** Predicate checking whether a point lies on any crossing rectangle (with optional padding). */
export function buildCrossingChecker(net: NetworkJson, padSide = 0.25, padEnd = 0.2): (x: number, y: number) => boolean {
  const rects: CrossRect[] = [];
  for (const j of net.junctions) {
    for (const cr of j.crossings) {
      if (cr.sh.length < 4) continue;
      for (let i = 0; i + 3 < cr.sh.length; i += 2) {
        const ax = cr.sh[i];
        const ay = cr.sh[i + 1];
        const bx = cr.sh[i + 2];
        const by = cr.sh[i + 3];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 0.2) continue;
        rects.push({ x0: ax, y0: ay, ux: (bx - ax) / len, uy: (by - ay) / len, len, half: cr.w / 2 + padSide });
      }
    }
  }
  return (x: number, y: number): boolean => {
    for (const r of rects) {
      const dx = x - r.x0;
      const dy = y - r.y0;
      const u = dx * r.ux + dy * r.uy;
      if (u >= -padEnd && u <= r.len + padEnd && Math.abs(dx * -r.uy + dy * r.ux) <= r.half) return true;
    }
    return false;
  };
}

/** Existing tall poles at Siegesplatz from clutterData.ts: keep signal masts from overlapping them. */
const EXISTING_POLES: [number, number][] = [
  [968.7, 609.3],
  [988.9, 619.2],
  [932.2, 488.3],
];

const FOOTPRINT: [number, number][] = [
  [0, 0],
  [0.24, 0],
  [-0.24, 0],
  [0, 0.24],
  [0, -0.24],
  [0.17, 0.17],
  [-0.17, 0.17],
  [0.17, -0.17],
  [-0.17, -0.17],
];

/** Compute all car signal masts, crossing masts, heads and officers for one scenario. */
export function layoutSignals(net: NetworkJson, ground: GroundJson): SignalLayout {
  const onRoad = lies(ground, ["asphalt", "parking"]);
  const onBike = lies(ground, ["bike"]);
  const onWalkOrPave = lies(ground, ["pave", "walk", "grass", "yard", "path", "gravel"]);
  const onCrossing = buildCrossingChecker(net, 0.25, 0.2);

  const placedMasts: [number, number][] = [];

  const isClear = (x: number, y: number): boolean => {
    for (const [px, py] of EXISTING_POLES) {
      if (Math.hypot(x - px, y - py) < 0.6) return false;
    }
    for (const [px, py] of placedMasts) {
      if (Math.hypot(x - px, y - py) < 0.65) return false;
    }
    for (const [ox, oy] of FOOTPRINT) {
      const px = x + ox;
      const py = y + oy;
      if (onCrossing(px, py) || onBike(px, py) || onRoad(px, py)) return false;
    }
    return true;
  };

  /** Radial fallback when directional search misses a clear kerb spot. */
  const findNearestClear = (x0: number, y0: number, maxR = 12): [number, number] | null => {
    for (let r = 0.25; r <= maxR; r += 0.35) {
      const steps = Math.max(12, Math.ceil((2 * Math.PI * r) / 0.4));
      for (let i = 0; i < steps; i++) {
        const ang = (i / steps) * Math.PI * 2;
        const px = x0 + Math.cos(ang) * r;
        const py = y0 + Math.sin(ang) * r;
        if (isClear(px, py)) return [px, py];
      }
    }
    return null;
  };

  const sigIndex = new Map(net.tls.map((t, i) => [t.id, i]));
  const tlsMap = new Map(net.tls.map((t) => [t.id, t]));
  const officersSet = new Set(net.tls.filter((t) => t.officer).map((t) => t.id));

  const masts: SignalMastPlan[] = [];
  const wires: SignalWirePlan[] = [];
  const hanging: HangingHeadPlan[] = [];
  const heads: SignalHeadPlan[] = [];
  const officers: OfficerPlan[] = [];
  const carSignalLaneSet = new Set<number>();

  // BP station junction (Aspernstraße / Oberdorfstraße, junction 28150536): lights hang on overhead wires
  // across the middle of the junction (seen on site), with an additional head fixed to the right-hand kerb
  // pole on the westbound approach (-1324721875).
  const wireJunctionPoles = new Map<number, [number, number][]>();

  // 1. Group car-signalised links by approach (edge + traffic light).
  const approaches = new Map<string, NetLinkJson[]>();
  for (const l of net.links) {
    if (!hasCarLight(net, l)) continue;
    carSignalLaneSet.add(l.from);
    const lane = net.lanes[l.from];
    const key = `${lane.e ?? l.from}|${l.tl}`;
    const list = approaches.get(key);
    if (list) list.push(l);
    else approaches.set(key, [l]);
  }

  for (const [appKey, links] of approaches) {
    const tlId = links[0].tl!;
    const tls = tlsMap.get(tlId)!;
    const sig = sigIndex.get(tlId)!;
    const phases = tls.programs[tls.active].phases;

    // Distinct car lanes on this approach, sorted right-to-left (smallest SUMO lane index first).
    const laneIdxs = [...new Set(links.map((l) => l.from))].sort((a, b) => (net.lanes[a].i ?? 0) - (net.lanes[b].i ?? 0));
    const rightLane = net.lanes[laneIdxs[0]];
    const leftLane = net.lanes[laneIdxs[laneIdxs.length - 1]];
    const atRight = pointAlong(rightLane.sh, geoLen(rightLane.sh));
    const atLeft = pointAlong(leftLane.sh, geoLen(leftLane.sh));
    if (!atRight || !atLeft) continue;

    const [ex, ey, dx, dy] = atRight;
    // Right normal in SUMO (x east, y north): (dy, -dx); left normal: (-dy, dx).
    const rx = dy;
    const ry = -dx;
    const lx = -dy;
    const ly = dx;
    const a = Math.atan2(-dy, -dx); // Three.js rotation: local +x faces drivers, local +z points driver's left

    // Deduplicate signals with identical phase strings on this approach.
    const byProg = new Map<string, { tli: number; links: NetLinkJson[]; lanes: Set<number> }>();
    for (const l of links) {
      const s = phases.map((p) => p.s[l.tli]).join("");
      const rec = byProg.get(s);
      if (rec) {
        rec.links.push(l);
        rec.lanes.add(l.from);
      } else {
        byProg.set(s, { tli: l.tli, links: [l], lanes: new Set([l.from]) });
      }
    }

    const distinct = [...byProg.values()].map((rec) => ({
      tli: rec.tli,
      lanes: [...rec.lanes],
      arrow: byProg.size > 1 ? classifyArrow(net, rec.links) : ("none" as ArrowKind),
      avgLane: [...rec.lanes].reduce((acc, i) => acc + (net.lanes[i].i ?? 0), 0) / rec.lanes.size,
    }));
    // Order left-to-right (driver's view): highest lane index / leftmost turn first.
    distinct.sort((u, v) => v.avgLane - u.avgLane || arrowSortOrder(u.arrow) - arrowSortOrder(v.arrow));

    // Find closest clear spot on the right kerb beside the stop line (sorted by cost for instant early exit).
    let bestRight: { x: number; y: number } | null = null;
    const idealOff = rightLane.w / 2 + 0.55;
    const rightCands: [number, number, number][] = [];
    for (let back = 0; back <= 7.0; back += 0.4) {
      for (let off = rightLane.w / 2 + 0.35; off <= rightLane.w / 2 + 8.0; off += 0.25) {
        const cost = back * 1.15 + Math.abs(off - idealOff) + (off < idealOff ? 0.4 : 0);
        rightCands.push([cost, back, off]);
      }
    }
    rightCands.sort((u, v) => u[0] - v[0]);
    for (const [, back, off] of rightCands) {
      const px = ex - dx * back + rx * off;
      const py = ey - dy * back + ry * off;
      if (isClear(px, py)) {
        bestRight = { x: px, y: py };
        break;
      }
    }
    if (!bestRight) {
      const fb = findNearestClear(ex + rx * idealOff, ey + ry * idealOff, 14);
      if (fb) bestRight = { x: fb[0], y: fb[1] };
    }
    if (!bestRight) continue;
    placedMasts.push([bestRight.x, bestRight.y]);

    const junc = net.junctions[links[0].j];
    const isWireJunction = junc.id === "28150536";
    const edgeId = rightLane.e !== undefined ? net.edges[rightLane.e]?.id : "";
    const HEAD_STEP = 0.46; // side-by-side spacing between distinct heads on one mast
    const addHeadSet = (mx: number, my: number, h: number, baseZ: number) => {
      distinct.forEach((d, idx) => {
        // Driver's left = +z = (lx, ly): first item (leftmost turn) goes furthest left.
        const zOff = baseZ + ((distinct.length - 1) / 2 - idx) * HEAD_STEP;
        heads.push({
          sig,
          tli: d.tli,
          x: mx + lx * zOff,
          y: my + ly * zOff,
          h,
          a,
          arrow: d.arrow,
          walker: false,
          lanes: d.lanes,
        });
      });
    };

    if (isWireJunction) {
      // Corner pole supporting overhead suspension wires across the junction; westbound (-1324721875) also
      // has eye-level heads fixed directly to its right-hand kerb pole.
      const rightPoleHeads = edgeId === "-1324721875";
      masts.push({
        x: bestRight.x,
        y: bestRight.y,
        a,
        kind: "wire_pole",
        armLen: 0,
        postHeads: rightPoleHeads ? distinct.length : 0,
        armHeads: 0,
        ref: appKey,
      });
      const poles = wireJunctionPoles.get(links[0].j) ?? [];
      poles.push([bestRight.x, bestRight.y]);
      wireJunctionPoles.set(links[0].j, poles);
      if (rightPoleHeads) addHeadSet(bestRight.x, bestRight.y, 2.92, 0);

      // Overhead wire-hung cluster over the middle of the junction, slightly back toward this approach.
      const hangX = junc.x - dx * 2.2;
      const hangY = junc.y - dy * 2.2;
      const hangH = 5.3;
      hanging.push({ x: hangX, y: hangY, a, h: hangH, count: distinct.length });
      addHeadSet(hangX, hangY, hangH, 0);
      continue;
    }

    // For 2+ car lanes: check whether a raised island / left kerb sits immediately to the left of the leftmost lane.
    let leftIsland: { x: number; y: number } | null = null;
    if (laneIdxs.length >= 2) {
      const [lex, ley] = atLeft;
      const leftCands: [number, number, number][] = [];
      for (let back = 0; back <= 4.0; back += 0.4) {
        for (let off = leftLane.w / 2 + 0.45; off <= leftLane.w / 2 + 2.4; off += 0.25) {
          leftCands.push([back * 1.2 + off, back, off]);
        }
      }
      leftCands.sort((u, v) => u[0] - v[0]);
      for (const [, back, off] of leftCands) {
        const px = lex - dx * back + lx * off;
        const py = ley - dy * back + ly * off;
        if (isClear(px, py) && onWalkOrPave(px, py)) {
          leftIsland = { x: px, y: py };
          break;
        }
      }
    }

    const useArm = laneIdxs.length >= 2 && !leftIsland;
    // Arm extends along driver's left (lx, ly) over the approach lanes.
    let armLen = 0;
    if (useArm) {
      const spanToLeft = (atLeft[0] - bestRight.x) * lx + (atLeft[1] - bestRight.y) * ly;
      armLen = Math.max(2.8, Math.min(7.5, spanToLeft + 0.3));
    }

    masts.push({
      x: bestRight.x,
      y: bestRight.y,
      a,
      kind: useArm ? "car_arm" : "car",
      armLen,
      postHeads: distinct.length,
      armHeads: useArm ? distinct.length : 0,
      ref: appKey,
    });

    // Eye-level heads on the right-kerb mast.
    addHeadSet(bestRight.x, bestRight.y, 2.92, 0);

    // Second set of heads for 2+ lanes: either on the cantilever arm or on the left-side island mast.
    if (useArm) {
      const armCenter = Math.max(1.4, armLen - 0.8 - (distinct.length - 1) * HEAD_STEP * 0.5);
      addHeadSet(bestRight.x, bestRight.y, 5.15, armCenter);
    } else if (leftIsland) {
      placedMasts.push([leftIsland.x, leftIsland.y]);
      masts.push({
        x: leftIsland.x,
        y: leftIsland.y,
        a,
        kind: "car",
        armLen: 0,
        postHeads: distinct.length,
        armHeads: 0,
        ref: `${appKey}:left`,
      });
      addHeadSet(leftIsland.x, leftIsland.y, 2.92, 0);
    }
  }

  // Span overhead suspension wires diagonally and around the perimeter between corner poles of wire junctions.
  for (const [ji, poles] of wireJunctionPoles) {
    if (poles.length < 2) continue;
    const junc = net.junctions[ji];
    const ordered = poles
      .slice()
      .sort((p, q) => Math.atan2(p[1] - junc.y, p[0] - junc.x) - Math.atan2(q[1] - junc.y, q[0] - junc.x));
    const WIRE_H = 6.35; // ASSUMED: wire anchor height on corner poles
    for (let i = 0; i < ordered.length; i++) {
      // Perimeter tension wire and diagonal cross-junction wires carrying the hanging heads.
      wires.push({ from: ordered[i], to: ordered[(i + 1) % ordered.length], h: WIRE_H });
    }
    if (ordered.length >= 4) {
      wires.push({ from: ordered[0], to: ordered[2], h: WIRE_H });
      wires.push({ from: ordered[1], to: ordered[3], h: WIRE_H });
    }
  }

  // 2. Pedestrian & cycle crossings (shared mast where side-by-side crossings share an end).
  interface CrossingEnd {
    x: number;
    y: number;
    dx: number;
    dy: number;
    w: number;
    tl: string;
    sig: number;
    tli: number;
    prog: string;
    id: string;
  }
  const ends: CrossingEnd[] = [];
  for (const j of net.junctions) {
    for (const cr of j.crossings) {
      if (!cr.tl || cr.sh.length < 4) continue;
      const tls = tlsMap.get(cr.tl);
      if (!tls) continue;
      const n = cr.sh.length;
      if (officersSet.has(cr.tl)) {
        if (!cr.id.startsWith(`:${cr.tl}_`)) continue;
        const L = Math.hypot(cr.sh[n - 2] - cr.sh[0], cr.sh[n - 1] - cr.sh[1]) || 1;
        const dx = (cr.sh[n - 2] - cr.sh[0]) / L;
        const dy = (cr.sh[n - 1] - cr.sh[1]) / L;
        officers.push({
          x: cr.sh[0] + dx * 0.4 - dy * (cr.w / 2 + 0.6),
          y: cr.sh[1] + dy * 0.4 + dx * (cr.w / 2 + 0.6),
          a: Math.atan2(dy, dx),
        });
        continue;
      }
      const phases = tls.programs[tls.active]?.phases;
      if (!phases?.length) continue;
      const prog = phases.map((p) => p.s[cr.tli]).join("");
      if (!/[rRyYu]/.test(prog)) continue; // uncontrolled crossing inside a TL cluster (always green)

      const sig = sigIndex.get(cr.tl)!;
      for (const [x, y, qx, qy] of [
        [cr.sh[0], cr.sh[1], cr.sh[n - 2], cr.sh[n - 1]],
        [cr.sh[n - 2], cr.sh[n - 1], cr.sh[0], cr.sh[1]],
      ]) {
        const L = Math.hypot(qx - x, qy - y) || 1;
        ends.push({ x, y, dx: (qx - x) / L, dy: (qy - y) / L, w: cr.w, tl: cr.tl, sig, tli: cr.tli, prog, id: cr.id });
      }
    }
  }

  // Merge side-by-side parallel crossing ends (e.g. zebra + cycle crossing) onto one shared mast.
  const used = new Array<boolean>(ends.length).fill(false);
  for (let i = 0; i < ends.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const group: CrossingEnd[] = [ends[i]];
    for (let k = i + 1; k < ends.length; k++) {
      if (used[k]) continue;
      const a = ends[i];
      const b = ends[k];
      if (a.tl !== b.tl) continue;
      const dot = a.dx * b.dx + a.dy * b.dy;
      if (dot > 0.85 && Math.hypot(a.x - b.x, a.y - b.y) <= 5.0) {
        used[k] = true;
        group.push(b);
      }
    }

    const cx = group.reduce((s, g) => s + g.x, 0) / group.length;
    const cy = group.reduce((s, g) => s + g.y, 0) / group.length;
    let dx = group.reduce((s, g) => s + g.dx, 0);
    let dy = group.reduce((s, g) => s + g.dy, 0);
    const dLen = Math.hypot(dx, dy) || 1;
    dx /= dLen;
    dy /= dLen;
    // Left normal to crossing direction: (-dy, dx).
    const nx = -dy;
    const ny = dx;

    // Deduplicate identical signal states within the shared end.
    const distinctProgs = new Map<string, CrossingEnd>();
    for (const g of group) if (!distinctProgs.has(g.prog)) distinctProgs.set(g.prog, g);
    const sigs = [...distinctProgs.values()];

    // Combined half-width of the grouped crossing ends.
    let minSide = 0;
    let maxSide = 0;
    for (const g of group) {
      const s = (g.x - cx) * nx + (g.y - cy) * ny;
      minSide = Math.min(minSide, s - g.w / 2);
      maxSide = Math.max(maxSide, s + g.w / 2);
    }

    // Search kerb beside the crossing end (sorted by cost, NEVER falling back onto road).
    let best: { x: number; y: number } | null = null;
    const idealPosSide = maxSide + 0.35;
    const idealNegSide = minSide - 0.35;
    const walkCands: [number, number, number][] = [];
    for (let back = 0.25; back <= 5.5; back += 0.2) {
      for (const sideBase of [idealPosSide, idealNegSide]) {
        const sign = sideBase >= 0 ? 1 : -1;
        for (let extra = 0; extra <= 4.5; extra += 0.25) {
          const s = sideBase + sign * extra;
          const cost = back * 1.1 + extra * 1.3 + (sign < 0 ? 0.35 : 0);
          walkCands.push([cost, back, s]);
        }
      }
    }
    walkCands.sort((u, v) => u[0] - v[0]);
    for (const [, back, s] of walkCands) {
      const px = cx - dx * back + nx * s;
      const py = cy - dy * back + ny * s;
      if (isClear(px, py)) {
        best = { x: px, y: py };
        break;
      }
    }
    if (!best) {
      const fb = findNearestClear(cx - dx * 0.5 + nx * idealPosSide, cy - dy * 0.5 + ny * idealPosSide, 12);
      if (fb) best = { x: fb[0], y: fb[1] };
    }
    if (!best) continue;
    placedMasts.push([best.x, best.y]);

    const ang = Math.atan2(dy, dx); // faces people waiting on the opposite side of the crossing
    masts.push({
      x: best.x,
      y: best.y,
      a: ang,
      kind: "walker",
      armLen: 0,
      postHeads: sigs.length,
      armHeads: 0,
      ref: group.map((g) => g.id).join("+"),
    });
    const W_STEP = 0.36;
    sigs.forEach((s, idx) => {
      const zOff = ((sigs.length - 1) / 2 - idx) * W_STEP;
      heads.push({
        sig: s.sig,
        tli: s.tli,
        x: best!.x + nx * zOff,
        y: best!.y + ny * zOff,
        h: 2.47,
        a: ang,
        arrow: "none",
        walker: true,
        lanes: [],
      });
    });
  }

  return { masts, wires, hanging, heads, officers, carSignalLanes: [...carSignalLaneSet] };
}
