// Roadway paint and crossings of one scenario: lane dashes, stop lines, yield teeth, tram rails,
// painted turn arrows, bus lettering ("BUS" / "H") and pedestrian/cycle crossing markings.

import * as THREE from "three";
import type { NetLinkJson, NetworkJson } from "../engine/types";
import type { DressingJson } from "./dressing";
import { geoLen, pointAlong, subShape } from "./geom";
import { Y_MARK } from "./ground";
import { zebraWearTexture } from "./roadWear";
import { hasCarLight } from "./signals";
import type { ZipLayout } from "./zip";

const MOTOR = 1 | 2 | 4 | 8 | 32;
const WHITE = 0xe9e8e2;

export interface CrossArea {
  x0: number;
  z0: number;
  ux: number;
  uz: number;
  len: number;
  half: number;
}

type To3 = (x: number, y: number, h?: number) => THREE.Vector3;

/** triangle strip along a polyline, offset to the left by a..b metres (a < b) */
function strip(pos: number[], col: number[], v3: To3, sh: number[], a: number, b: number, h: number, color: THREE.Color): void {
  const n = sh.length / 2;
  if (n < 2) return;
  const L: THREE.Vector3[] = [];
  const R: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const x = sh[2 * i];
    const y = sh[2 * i + 1];
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(n - 1, i + 1);
    let dx = sh[2 * i1] - sh[2 * i0];
    let dy = sh[2 * i1 + 1] - sh[2 * i0 + 1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const nx = -dy;
    const ny = dx; // left normal
    L.push(v3(x + nx * b, y + ny * b, h));
    R.push(v3(x + nx * a, y + ny * a, h));
  }
  for (let i = 0; i < n - 1; i++) {
    for (const p of [R[i], L[i], L[i + 1], R[i], L[i + 1], R[i + 1]]) {
      pos.push(p.x, p.y, p.z);
      col.push(color.r, color.g, color.b);
    }
  }
}

function paintMesh(group: THREE.Group, pos: number[], col: number[], worn = true, zebra = false): void {
  for (let i = 0; i < pos.length; i += 9) {
    // every triangle faces up, whatever the order of its corners
    const up = (pos[i + 5] - pos[i + 2]) * (pos[i + 6] - pos[i]) - (pos[i + 3] - pos[i]) * (pos[i + 8] - pos[i + 2]);
    if (up < 0) for (let k = 0; k < 3; k++) [pos[i + 3 + k], pos[i + 6 + k]] = [pos[i + 6 + k], pos[i + 3 + k]];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  if (zebra) {
    const uv: number[] = [];
    for (let i = 0; i < pos.length; i += 3) uv.push(pos[i], pos[i + 2]);
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  }
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, map: zebra ? zebraWearTexture() : null, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  if (worn) {
    // paint worn by tyres: fine gaps that let the asphalt through
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vW;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = position.xz;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vW;\nfloat wh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\nfloat wn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wh(i), wh(i + vec2(1, 0)), f.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), f.x), f.y); }")
        .replace("#include <color_fragment>", "#include <color_fragment>\nfloat wr = wn(vW * 9.0) * 0.6 + wn(vW * 2.3) * 0.4;\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16), smoothstep(0.62, 0.86, wr) * 0.7);");
    };
  }
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  group.add(mesh);
}

function dashes(pos: number[], col: number[], v3: To3, zip: ZipLayout | null, sh: number[], off: number, c: THREE.Color): void {
  const on = 3;
  const gap = 6;
  let acc = 0;
  for (let i = 1; i < sh.length / 2; i++) {
    const x0 = sh[2 * i - 2];
    const y0 = sh[2 * i - 1];
    const x1 = sh[2 * i];
    const y1 = sh[2 * i + 1];
    const L = Math.hypot(x1 - x0, y1 - y0);
    if (L < 1e-6) continue;
    const dx = (x1 - x0) / L;
    const dy = (y1 - y0) / L;
    let s = 0;
    while (s < L) {
      const phase = acc % (on + gap);
      const rem = phase < on ? on - phase : on + gap - phase;
      const step = Math.min(rem, L - s);
      if (phase < on && !zip?.covers(x0 + dx * (s + step / 2) - dy * off, y0 + dy * (s + step / 2) + dx * off)) {
        const seg = [x0 + dx * s, y0 + dy * s, x0 + dx * (s + step), y0 + dy * (s + step)];
        strip(pos, col, v3, seg, off - 0.06, off + 0.06, Y_MARK, c);
      }
      s += step;
      acc += step;
    }
  }
}

/** Lane lines, stop lines, give-way teeth, tram rails, arrows and lettering on bus lanes. */
export function buildMarkings(
  group: THREE.Group,
  net: NetworkJson,
  v3: To3,
  onRoad: (x: number, y: number) => boolean,
  dressing: DressingJson | null,
  zip: ZipLayout | null,
): void {
  const mp: number[] = [];
  const mc: number[] = [];
  const c = new THREE.Color(WHITE);
  for (const e of net.edges) {
    const lanes = e.lanes.map((i) => net.lanes[i]).sort((a, b) => (a.i ?? 0) - (b.i ?? 0));
    for (let k = 1; k < lanes.length; k++) {
      if (!(lanes[k].cls & MOTOR) || !(lanes[k - 1].cls & MOTOR)) continue;
      dashes(mp, mc, v3, zip, lanes[k - 1].sh, lanes[k - 1].w / 2, c);
    }
  }
  // the two rails of every tram track, 1.435 m apart
  const steel = new THREE.Color(0x9a9c9c);
  for (const l of net.lanes) {
    if (!(l.cls & 8)) continue;
    for (const r of [-0.72, 0.72]) strip(mp, mc, v3, l.sh, r - 0.05, r + 0.05, Y_MARK, steel);
  }
  const stopLanes = new Set<number>();
  for (const l of net.links) if (hasCarLight(net, l)) stopLanes.add(l.from);
  const end = (li: number): [number, number, number, number] | null => {
    const l = net.lanes[li];
    return pointAlong(l.sh, geoLen(l.sh));
  };
  for (const li of stopLanes) {
    const at = end(li);
    if (!at) continue;
    const [ex, ey, dx, dy] = at;
    const w = net.lanes[li].w;
    strip(mp, mc, v3, [ex - dx * 0.5, ey - dy * 0.5, ex, ey], -w / 2 + 0.1, w / 2 - 0.1, Y_MARK, c);
  }
  // cycle lanes at road level (tools/city.py decides which): a line towards the lane beside them, and the stop line runs on
  for (const l of net.lanes) {
    if (l.k !== "n" || l.cls !== 16) continue;
    const L = geoLen(l.sh);
    const [mid, last] = [pointAlong(l.sh, L / 2), pointAlong(l.sh, L - 0.5)];
    if (!mid || !last || !onRoad(mid[0], mid[1]) || !onRoad(last[0], last[1])) continue;
    strip(mp, mc, v3, l.sh, l.w / 2 - 0.06, l.w / 2 + 0.06, Y_MARK, c);
    const to = l.e === undefined ? null : net.edges[l.e].to;
    if (!net.junctions.some((j) => j.id === to && j.type === "traffic_light")) continue;
    const [ex, ey, dx, dy] = pointAlong(l.sh, L)!;
    strip(mp, mc, v3, [ex - dx * 0.5, ey - dy * 0.5, ex, ey], -l.w / 2 + 0.1, l.w / 2, Y_MARK, c);
  }
  for (const id of dressing?.yieldLanes ?? []) {
    const li = net.lanes.findIndex((l) => l.id === id);
    const at = li >= 0 ? end(li) : null;
    if (!at) continue;
    const [ex, ey, dx, dy] = at;
    const w = net.lanes[li].w;
    for (let u = -w / 2 + 0.35; u < w / 2 - 0.1; u += 0.75) {
      const p = (a: number, b: number) => v3(ex + dx * a - dy * (u + b), ey + dy * a + dx * (u + b), Y_MARK);
      for (const q of [p(-0.75, 0), p(0, -0.27), p(0, 0.27)]) {
        mp.push(q.x, q.y, q.z);
        mc.push(c.r, c.g, c.b);
      }
    }
  }
  buildArrows(mp, mc, net, v3, onRoad, zip, dressing, c);
  for (const t of zip?.paint ?? []) {
    for (const [x, y] of t) {
      const p = v3(x, y, Y_MARK);
      mp.push(p.x, p.y, p.z);
      mc.push(c.r, c.g, c.b);
    }
  }
  paintMesh(group, mp, mc);
  busLettering(group, net, v3);
  busStopH(group, net, v3, zip);
}

/** painted "H" marking on a mixed-traffic lane where a bus stops directly before the stop line or crossing */
function busStopH(group: THREE.Group, net: NetworkJson, v3: To3, zip: ZipLayout | null): void {
  const stops = net.busStops.filter((s) => s.id === "haberlandtgasse_west" || s.id === "heldenplatz_8590" || net.lanes[s.lane]?.id === "-29286758#2_0");
  if (!stops.length) return;
  const el = document.createElement("canvas");
  el.width = 256;
  el.height = 384;
  const x = el.getContext("2d")!;
  x.fillStyle = "rgba(240,240,235,0.92)";
  x.textAlign = "center";
  x.font = "bold 240px system-ui, sans-serif";
  x.setTransform(1, 0, 0, 1.5, 0, 0);
  x.fillText("H", 128, 210, 220);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshLambertMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  const mp: number[] = [];
  const mc: number[] = [];
  const white = new THREE.Color(WHITE);
  for (const s of stops) {
    const lane = net.lanes[s.lane];
    const sub = subShape(lane.sh, lane.len, s.start, s.end);
    const L = geoLen(sub);
    // white edge markers along the stop zone
    dashes(mp, mc, v3, zip, sub, lane.w / 2 - 0.12, white);
    for (const frac of L > 9 ? [0.28, 0.72] : [0.5]) {
      const at = pointAlong(sub, L * frac);
      if (!at) continue;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 3.2).rotateX(-Math.PI / 2), mat);
      m.position.copy(v3(at[0], at[1], Y_MARK + 0.003));
      m.rotation.y = Math.atan2(at[3], at[2]) - Math.PI / 2;
      m.receiveShadow = true;
      group.add(m);
    }
  }
  if (mp.length) paintMesh(group, mp, mc);
}

function busLettering(group: THREE.Group, net: NetworkJson, v3: To3): void {
  const el = document.createElement("canvas");
  el.width = 256;
  el.height = 384;
  const x = el.getContext("2d")!;
  x.fillStyle = "rgba(240,240,235,0.92)";
  x.textAlign = "center";
  x.font = "bold 150px system-ui, sans-serif";
  x.setTransform(1, 0, 0, 2.2, 0, 0);
  x.fillText("BUS", 128, 140, 240);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshLambertMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  for (const l of net.lanes) {
    if (l.k !== "n" || !(l.cls & 4) || l.cls & 3 || l.len < 18) continue;
    for (let s = 9; s < geoLen(l.sh) - 5; s += 45) {
      const at = pointAlong(l.sh, s);
      if (!at) continue;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 4.2).rotateX(-Math.PI / 2), mat);
      m.position.copy(v3(at[0], at[1], Y_MARK + 0.003));
      m.rotation.y = Math.atan2(at[3], at[2]) - Math.PI / 2;
      m.receiveShadow = true;
      group.add(m);
    }
  }
}

/** painted turn arrows on approach lanes, from the directions of each lane's connections */
function buildArrows(
  pos: number[],
  col: number[],
  net: NetworkJson,
  v3: To3,
  onRoad: (x: number, y: number) => boolean,
  zip: ZipLayout | null,
  dressing: DressingJson | null,
  c: THREE.Color,
): void {
  const dirs = laneArrowAngles(net);
  const stopBeforeEnd = new Map<number, number>();
  for (const s of net.busStops) {
    if (s.id === "haberlandtgasse_west" || net.lanes[s.lane]?.id === "-29286758#2_0") stopBeforeEnd.set(s.lane, s.start);
  }
  const extra = dressing?.laneArrows ?? [];
  const drawArrow = (x0: number, y0: number, ux: number, uy: number, angles: number[], laneW: number) => {
    const wx = -uy;
    const wy = ux; // left of the driving direction
    const tris = arrowTriangles(angles);
    // centre the arrow in its lane and narrow it if needed, so no head lies under the sidewalk or on the next lane
    const ws = tris.flat().map((p) => p[1] * ARROW_SCALE);
    const wMin = Math.min(...ws);
    const wMax = Math.max(...ws);
    const fit = Math.min(1, Math.min(ARROW_WIDTH, laneW - ARROW_MARGIN) / (wMax - wMin));
    const mid = (wMin + wMax) / 2;
    for (const t of tris) {
      for (let k = 0; k < 3; k++) {
        const u = t[k][0] * ARROW_SCALE;
        const w = (t[k][1] * ARROW_SCALE - mid) * fit;
        const p = v3(x0 + ux * u + wx * w, y0 + uy * u + wy * w, Y_MARK);
        pos.push(p.x, p.y, p.z);
        col.push(c.r, c.g, c.b);
      }
    }
  };
  for (const [li, angles] of dirs) {
    const lane = net.lanes[li];
    if (lane.k !== "n" || lane.len < 20 || !(lane.cls & MOTOR & ~8)) continue;
    const geo = geoLen(lane.sh);
    const stop = stopBeforeEnd.get(li);
    const posAlong = stop !== undefined ? Math.min(geo - 9, (stop / (lane.len || 1)) * geo - 5) : geo - 9;
    const at = pointAlong(lane.sh, Math.max(0, posAlong));
    if (!at) continue;
    const [x0, y0, ux, uy] = at;
    if (zip?.covers(x0, y0)) continue;
    if (extra.some((e) => Math.hypot(e.x - x0, e.y - y0) < 7)) continue;
    drawArrow(x0, y0, ux, uy, angles, lane.w);
  }
  for (const a of extra) {
    if (!onRoad(a.x, a.y)) continue;
    const r = (a.deg * Math.PI) / 180;
    drawArrow(a.x, a.y, Math.cos(r), Math.sin(r), a.angles, 3.2);
  }
}

/** White zebra bars, red edges, and cycle-crossing blocks; returns crossing footprints for pedestrian footing. */
export function buildCrossings(group: THREE.Group, net: NetworkJson, v3: To3): CrossArea[] {
  const areas: CrossArea[] = [];
  const sp: number[] = [];
  const sc: number[] = [];
  const white = new THREE.Color(WHITE);
  const blocks: [number, number, number][] = [];
  for (const [x, y, a] of net.cycleBlocks ?? []) for (const s of [-0.9, 0.9]) blocks.push([x - Math.sin(a) * s, y + Math.cos(a) * s, a]);
  for (const j of net.junctions) {
    for (const cr of j.crossings) {
      const sh = cr.sh;
      if (sh.length < 4) continue;
      const [ax, ay] = sh;
      const bx = sh[sh.length - 2];
      const by = sh[sh.length - 1];
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 0.5) continue;
      const dx = (bx - ax) / L;
      const dy = (by - ay) / L;
      const a = v3(ax, ay);
      areas.push({ x0: a.x, z0: a.z, ux: dx, uz: -dy, len: L, half: cr.w / 2 });
      if (cr.mark === "none") continue; // over a cycle path or tracks, or unpainted on the map
      if (cr.mark === "dots") {
        for (const side of [-cr.w / 2 + 0.25, cr.w / 2 - 0.25])
          for (let t = 0.5; t < L - 0.25; t += 1.0) blocks.push([ax + dx * t - dy * side, ay + dy * t + dx * side, Math.atan2(dy, dx)]);
        continue;
      }
      // white bars with red edges at the two Biberhaufenweg / Langobardenstraße crossings (seen on site)
      if (cr.id === ":police_zebra_c0" || (cr.id.startsWith(":cluster_13351099467_") && cr.id.endsWith("_c6"))) {
        const red = new THREE.Color(0xb8322c);
        for (const [a0, b0] of [[-cr.w / 2 - 0.18, -cr.w / 2], [cr.w / 2, cr.w / 2 + 0.18]])
          strip(sp, sc, v3, [ax + dx * 0.25, ay + dy * 0.25, ax + dx * (L - 0.25), ay + dy * (L - 0.25)], a0, b0, Y_MARK, red);
      }
      for (let t = 0.5; t < L - 0.25; t += 1.0) {
        const cx = ax + dx * t;
        const cy = ay + dy * t;
        strip(sp, sc, v3, [cx - dx * 0.25, cy - dy * 0.25, cx + dx * 0.25, cy + dy * 0.25], -cr.w / 2, cr.w / 2, Y_MARK, white);
      }
    }
  }
  for (const [x, y, a] of blocks) {
    const ux = Math.cos(a) * 0.25;
    const uy = Math.sin(a) * 0.25;
    strip(sp, sc, v3, [x - ux, y - uy, x + ux, y + uy], -0.25, 0.25, Y_MARK, white);
  }
  paintMesh(group, sp, sc, true, true);
  return areas;
}

export function laneArrowAngles(net: NetworkJson): Map<number, number[]> {
  // turning angle of each connection: heading at the end of the approach lane vs the start of the exit lane
  // (SUMO's dir labels are relative to the junction's main road and read oddly at this skewed junction)
  const head = (sh: number[], end: boolean) => {
    const o = end ? sh.length - 4 : 0;
    return Math.atan2(sh[o + 3] - sh[o + 1], sh[o + 2] - sh[o]);
  };
  // a node where no vehicle can turn (OSM stop positions, zebras, pass-through nodes): every incoming lane has
  // exactly one motor connection, all run straight on (within 20°) and no two share a target. Arrows before it come from the next junction.
  const out = new Map<number, NetLinkJson[]>();
  for (const l of net.links) {
    if (!(l.cls & MOTOR & ~8) || l.dir === "t" || l.off) continue;
    // a bus-only connection from a car lane (e.g. buses allowed straight on from a turn lane) adds no arrow head
    if ((net.lanes[l.from].cls & 1) && !(l.cls & 1)) continue;
    const list = out.get(l.from);
    if (list) list.push(l);
    else out.set(l.from, [l]);
  }
  const splitCache = new Map<number, boolean>();
  const isSplit = (ji: number): boolean => {
    let v = splitCache.get(ji);
    if (v !== undefined) return v;
    v = true;
    const targets = new Set<number>();
    for (const [, ls] of out) {
      if (ls[0].j !== ji) continue;
      if (ls.length !== 1 || targets.has(ls[0].to)) v = false;
      targets.add(ls[0].to);
      const fa = net.lanes[ls[0].from].sh;
      const ta = net.lanes[ls[0].to].sh;
      if (fa.length < 4 || ta.length < 4) continue;
      let t = head(ta, false) - head(fa, true);
      while (t > Math.PI) t -= 2 * Math.PI;
      while (t < -Math.PI) t += 2 * Math.PI;
      if (Math.abs(t) > 0.35) v = false; // a real turn: this is a junction
    }
    splitCache.set(ji, v);
    return v;
  };
  const FOLLOW_MAX = 30; // m: follow split nodes only this far; farther, the lane gets no arrow
  const dirs = new Map<number, number[]>();
  for (const [li, ls] of out) {
    const from = net.lanes[li];
    if (from.sh.length < 4) continue;
    const h0 = head(from.sh, true);
    const list: number[] = [];
    let ok = true;
    const visit = (l: NetLinkJson, dist: number, depth: number): void => {
      const to = net.lanes[l.to];
      if (to.sh.length < 4) return;
      if (isSplit(l.j) && depth < 4) {
        const next = out.get(l.to);
        if (next && dist + to.len <= FOLLOW_MAX) {
          for (const n of next) visit(n, dist + to.len, depth + 1);
          return;
        }
        if (next) {
          ok = false;
          return;
        }
      }
      let t = head(to.sh, false) - h0;
      while (t > Math.PI) t -= 2 * Math.PI;
      while (t < -Math.PI) t += 2 * Math.PI;
      if (!list.some((x) => Math.abs(x - t) < 0.2)) list.push(t);
    };
    for (const l of ls) visit(l, 0, 0);
    if (ok && list.length) dirs.set(li, list);
  }
  return dirs;
}

const ARROW_SCALE = 1.5; // arrows about 8 m long and 2 m wide, as painted on Viennese approaches
const ARROW_WIDTH = 2; // m, widest arrow
const ARROW_MARGIN = 0.4; // m of lane width kept free beside an arrow (both sides together)

type Tri = [[number, number], [number, number], [number, number]];

/**
 * Arrow made of triangles in lane coordinates (u along the lane, w to the left), about 5 m long before scaling.
 * One head per connection, drawn at the connection's real turning angle (clamped to ±90°); turns under 20°
 * share the straight head.
 */
function arrowTriangles(angles: number[]): Tri[] {
  const out: Tri[] = [];
  const sw = 0.09; // half shaft width
  const seg = (u0: number, w0: number, u1: number, w1: number) => {
    const L = Math.hypot(u1 - u0, w1 - w0) || 1;
    const nu = (-(w1 - w0) / L) * sw;
    const nw = ((u1 - u0) / L) * sw;
    out.push(
      [[u0 + nu, w0 + nw], [u1 + nu, w1 + nw], [u1 - nu, w1 - nw]],
      [[u0 + nu, w0 + nw], [u1 - nu, w1 - nw], [u0 - nu, w0 - nw]],
    );
  };
  const headAt = (u: number, w: number, a: number) => {
    const cu = Math.cos(a);
    const cw = Math.sin(a);
    // triangle 1.3 long, 0.84 wide, tip pointing along angle a
    out.push([
      [u - cw * 0.42, w + cu * 0.42],
      [u + cu * 1.3, w + cw * 1.3],
      [u + cw * 0.42, w - cu * 0.42],
    ]);
  };
  const straight = angles.some((a) => Math.abs(a) < 0.35);
  const turns = angles.filter((a) => Math.abs(a) >= 0.35).map((a) => Math.max(-Math.PI / 2, Math.min(Math.PI / 2, a)));
  const fork = straight ? -0.6 : 0.4; // where turn branches leave the shaft
  seg(-2.8, 0, straight ? 1.2 : fork, 0);
  if (straight) headAt(1.2, 0, 0);
  for (const a of turns) {
    const len = 0.6 + 0.5 * Math.abs(Math.sin(a));
    const u1 = fork + Math.cos(a) * len;
    const w1 = Math.sin(a) * len;
    seg(fork, 0, u1, w1);
    headAt(u1, w1, a);
  }
  return out;
}
