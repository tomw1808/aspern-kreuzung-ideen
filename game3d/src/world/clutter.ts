// What makes the junction as full as it really is: tall poles, wires, signs, the green cycle path, fence and hedges in
// front of the school. Drawing only, it does not touch network or signals.
// Nothing is drawn on a scenario's roadway, and nothing of the school's lawn where a design paves it. Signs are generic, without names or advertising.

import * as THREE from "three";
import { BACK, BUSHES, CABINETS, CELL, COLUMN, EDGE_ON, FENCES, FLAGPOLE, PATH_L, PATH_R, POLES, SIGNS, STEEL, TACTILE, WIRES, type P } from "./clutterData";
import { buildLayeredHedges } from "./foliage";
import { merged, rod, box } from "./furniture";
import { KERB_H } from "./ground";
import { signAtlas } from "./signAtlas";

type To = (x: number, y: number) => [number, number];
type Part = [THREE.BufferGeometry, number];

/** lengths along a polyline, then the point at a share of it */
function along(line: P[], f: number): P {
  const L = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]));
  let d = f * L.reduce((a, b) => a + b, 0);
  for (let i = 0; i < L.length; i++) {
    if (d <= L[i] || i === L.length - 1) return [line[i][0] + ((line[i + 1][0] - line[i][0]) * d) / L[i], line[i][1] + ((line[i + 1][1] - line[i][1]) * d) / L[i]];
    d -= L[i];
  }
  return line[0];
}

/** `free`: nothing but pavement or lawn there in this scenario; `lawn`: lawn; `policeZebra`: single police crossing present */
export function buildClutter(to: To, free: (x: number, y: number) => boolean, lawn: (x: number, y: number) => boolean, policeZebra = false): THREE.Group {
  const g = new THREE.Group();
  const solid: Part[] = [];
  const put = (geo: THREE.BufferGeometry, [x, y]: P, k: number, turn = 0) => {
    const [gx, gz] = to(x, y);
    solid.push([geo.rotateY(turn).translate(gx, KERB_H, gz), k]);
  };
  const ok = (p: P) => free(p[0], p[1]);

  for (const p of POLES.filter((q) => ok(q.at))) {
    put(new THREE.CylinderGeometry(0.11, 0.17, p.h, 10).translate(0, p.h / 2, 0), p.at, STEEL);
    put(box(-0.2, 0.2, 1.1, 1.6, 0.12, 0.3), p.at, 0xc9ccca, 0.6); // small box for the wiring
  }

  // signs: all plates in one mesh
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  for (const s of SIGNS) {
    if (!ok(s.at) || (s.lawn && !lawn(...s.at)) || (s.zebra && !policeZebra)) continue;
    const a = (s.face * Math.PI) / 180;
    const [nx, nz] = [Math.cos(a), -Math.sin(a)];
    const [ux, uz] = [-nz, nx]; // to the right, seen from the back; the front is mirrored below
    const [gx, gz] = to(...s.at);
    if (s.post) put(rod(0.035, 0, s.post), s.at, STEEL);
    const off = s.post ? 0.05 : 0.2;
    const quad = (cell: number, y: number, w: number, h: number, front: boolean) => {
      const d = front ? off + 0.012 : off;
      const m = front ? -1 : 1;
      const corner = (i: number, j: number) => [gx + nx * d + ux * i * m * (w / 2), KERB_H + y + j * (h / 2), gz + nz * d + uz * i * m * (w / 2)];
      const [c, r] = [cell % 4, Math.floor(cell / 4)];
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
        pos.push(...corner(i, j));
        nor.push(nx * (front ? 1 : -1), 0, nz * (front ? 1 : -1));
        uv.push((c + 0.5 + i * 0.496) / 4, 1 - (r + 0.5 - j * 0.496) / 4);
      }
    };
    for (const [face, y, w, h] of s.plates) {
      quad(CELL[face], y, w, h, true);
      quad(CELL[BACK[face]], y, w, h, false);
      if (face === "board") for (const i of [-1, 1]) solid.push([rod(0.03, 0, y + h / 2).translate(gx + nx * (off - 0.03) + (ux * i * w) / 2, KERB_H, gz + nz * (off - 0.03) + (uz * i * w) / 2), STEEL]);
    }
  }
  if (pos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: signAtlas(), alphaTest: 0.5 }));
    m.castShadow = true;
    g.add(m);
  }

  // fence: posts every two metres, two rails
  for (const f of FENCES.filter((x) => !x.lawn || lawn(...x.lawn))) {
    for (let i = 0; i + 1 < f.line.length; i++) {
      const [p, q] = [f.line[i], f.line[i + 1]];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const n = Math.max(1, Math.round(L / 2));
      const turn = Math.atan2(q[1] - p[1], q[0] - p[0]);
      for (let k = 0; k < n; k++) {
        const at = (s: number): P => [p[0] + ((q[0] - p[0]) * s) / n, p[1] + ((q[1] - p[1]) * s) / n];
        if (!ok(at(k)) || !ok(at(k + 1))) continue;
        put(box(-0.025, 0.025, 0, f.h, -0.025, 0.025), at(k), f.k, turn);
        for (const y of [f.h - 0.04, f.h * 0.5]) put(box(-L / n / 2, L / n / 2, y, y + 0.035, -0.015, 0.015), at(k + 0.5), f.k, turn);
      }
    }
  }
  const schoolBushes = BUSHES.filter(([x, y]) => lawn(x, y));
  if (schoolBushes.length) g.add(buildLayeredHedges(schoolBushes, to));
  if (ok(COLUMN)) {
    // Classic dark-green Viennese Litfasssaeule poster cylinder
    put(new THREE.CylinderGeometry(0.62, 0.68, 0.42, 16).translate(0, 0.21, 0), COLUMN, 0x254537);
    put(new THREE.CylinderGeometry(0.56, 0.56, 2.18, 16).translate(0, 1.51, 0), COLUMN, 0xede7d8);
    put(new THREE.CylinderGeometry(0.57, 0.57, 0.56, 16).translate(0, 1.24, 0), COLUMN, 0x9e3b31);
    put(new THREE.CylinderGeometry(0.57, 0.57, 0.52, 16).translate(0, 2.04, 0), COLUMN, 0x5f7b8a);
    put(new THREE.CylinderGeometry(0.65, 0.70, 0.20, 16).translate(0, 2.70, 0), COLUMN, 0x254537);
    put(new THREE.CylinderGeometry(0.32, 0.65, 0.30, 16).translate(0, 2.95, 0), COLUMN, 0x254537);
    put(new THREE.CylinderGeometry(0.04, 0.14, 0.20, 12).translate(0, 3.20, 0), COLUMN, 0x254537);
  }
  if (lawn(...FLAGPOLE)) put(rod(0.045, 0, 6.5), FLAGPOLE, 0xe9eae8);
  for (const [x, y, l] of CABINETS) if (free(x, y)) put(box(-l / 2, l / 2, 0, 1.35, -0.22, 0.22), [x, y], 0xdcddd8, (76 * Math.PI) / 180);
  if (solid.length) {
    const m = new THREE.Mesh(merged(solid), new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }

  // wires hang a little; drawn as thin lines
  const line: number[] = [];
  for (const [p, q, h0, h1] of WIRES) {
    if (!ok(p) || !ok(q)) continue;
    const [a, b] = [to(...p), to(...q)];
    const sag = Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.018;
    const at = (f: number) => [a[0] + (b[0] - a[0]) * f, KERB_H + h0 + (h1 - h0) * f - sag * 4 * f * (1 - f), a[1] + (b[1] - a[1]) * f];
    for (let i = 0; i < 12; i++) line.push(...at(i / 12), ...at((i + 1) / 12));
  }
  if (line.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(line, 3));
    g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x2b2f31, transparent: true, opacity: 0.75 })));
  }

  // cycle path: green surface and white edges, in short pieces so that a roadway can cut it off
  const paint: number[] = [];
  const tint: number[] = [];
  const c = new THREE.Color();
  const piece = (a: P, b: P, d: P, e: P, k: number, y: number) => {
    const mid: P = [(a[0] + b[0] + d[0] + e[0]) / 4, (a[1] + b[1] + d[1] + e[1]) / 4];
    if (![a, b, d, e, mid].every(ok)) return;
    const v = [a, b, d, e].map((p) => to(...p));
    const up = (v[1][0] - v[0][0]) * (v[2][1] - v[0][1]) - (v[1][1] - v[0][1]) * (v[2][0] - v[0][0]) < 0;
    c.setHex(k);
    for (const i of up ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
      paint.push(v[i][0], KERB_H + y, v[i][1]);
      tint.push(c.r, c.g, c.b);
    }
  };
  const stripe = (p: P, q: P, w = 0.12) => {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const [nx, ny] = [(-(q[1] - p[1]) / L) * (w / 2), ((q[0] - p[0]) / L) * (w / 2)];
    piece([p[0] + nx, p[1] + ny], [q[0] + nx, q[1] + ny], [q[0] - nx, q[1] - ny], [p[0] - nx, p[1] - ny], 0xe9e9e2, 0.012);
  };
  const N = 48;
  for (let i = 0; i < N; i++) {
    const [l0, l1, r0, r1] = [along(PATH_L, i / N), along(PATH_L, (i + 1) / N), along(PATH_R, i / N), along(PATH_R, (i + 1) / N)];
    piece(l0, l1, r1, r0, 0x5d9b83, 0.006);
    stripe(l0, l1);
    stripe(r0, r1);
  }
  for (const [p, q] of EDGE_ON) for (let i = 0; i < 12; i++) stripe(along([p, q], i / 12), along([p, q], (i + 1) / 12));
  for (const [p, q] of TACTILE) {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const [nx, ny] = [(-(q[1] - p[1]) / L) * 0.22, ((q[0] - p[0]) / L) * 0.22];
    piece([p[0] + nx, p[1] + ny], [q[0] + nx, q[1] + ny], [q[0] - nx, q[1] - ny], [p[0] - nx, p[1] - ny], 0xdcdbd4, 0.008);
  }
  if (paint.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(paint, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(paint.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(tint, 3));
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}
