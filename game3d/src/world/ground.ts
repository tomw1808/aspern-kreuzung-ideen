// The ground of one scenario, from ground.json (tools/city.py): a partition into surfaces, so nothing overlaps.
// Roadway lies at height 0, everything for people and plants a kerb higher.

import * as THREE from "three";
import { pointInRing } from "./geom";
import { surface } from "./materials";

export interface GroundJson {
  surfaces: Record<string, number[][][]>;
  dropTrees: number[];
  dropWalls?: number[];
}

export const KERB_H = 0.1;
export const Y_MARK = 0.015;
const LOW = new Set(["asphalt", "parking"]);

/** whether a point lies on one of these surfaces as drawn in this scenario (network coordinates) */
export function lies(g: GroundJson, kinds: string[]): (x: number, y: number) => boolean {
  const polys = kinds.flatMap((k) => g.surfaces[k] ?? []).map((rings) => {
    const xs = rings[0].filter((_, i) => i % 2 === 0);
    const ys = rings[0].filter((_, i) => i % 2 === 1);
    return { rings, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  return (x, y) =>
    polys.some((p) => {
      if (x < p.x0 || x > p.x1 || y < p.y0 || y > p.y1) return false;
      let on = false; // even-odd over outline and holes
      for (const r of p.rings) if (pointInRing(r, x, y)) on = !on;
      return on;
    });
}

/** one flat mesh per surface; `to` turns network coordinates into ground coordinates */
export function buildGround(g: GroundJson, to: (x: number, y: number) => [number, number]): THREE.Group {
  const group = new THREE.Group();
  for (const [kind, polys] of Object.entries(g.surfaces)) {
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const isKerb = kind === "kerb" || kind === "brick";
    const h = kind === "brick" ? 0.04 : LOW.has(kind) ? 0 : KERB_H;
    const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u = x, v = z, ao = 1) => {
      pos.push(x, y, z);
      nor.push(nx, ny, nz);
      uv.push(u, v);
      if (isKerb) col.push(ao, ao, ao);
    };
    for (const rings of polys) {
      const pts = rings.map((r) => {
        const out: THREE.Vector2[] = [];
        for (let i = 0; i < r.length; i += 2) out.push(new THREE.Vector2(...to(r[i], r[i + 1])));
        return out;
      });
      const all = pts.flat();
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(pts[0], pts.slice(1))) {
        // counter-clockwise seen from above
        const [p, q, r] = [all[a], all[b], all[c]];
        const up = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) < 0;
        for (const t of up ? [p, q, r] : [p, r, q]) put(t.x, h, t.y, 0, 1, 0);
      }
      if (kind === "kerb" || kind === "brick") {
        for (const r of pts) {
          let run = 0;
          for (let i = 0; i < r.length; i++) {
            const p = r[i];
            const q = r[(i + 1) % r.length];
            const L = p.distanceTo(q);
            if (L < 1e-3) continue;
            const nx = (q.y - p.y) / L;
            const nz = -(q.x - p.x) / L;
            for (const [s, y, u] of [[p, 0, run], [q, 0, run + L], [q, h, run + L], [p, 0, run], [q, h, run + L], [p, h, run]] as [THREE.Vector2, number, number][]) {
              put(s.x, y, s.y, nx, 0.4, nz, y, u, y < 0.01 ? 0.72 : 1.0);
            }
            run += L;
          }
        }
      }
    }
    if (!pos.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    if (isKerb) geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const mat = surface(kind === "centre" ? "grass" : kind);
    if (isKerb) {
      mat.side = THREE.DoubleSide;
      mat.vertexColors = true;
    }
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    m.name = kind;
    group.add(m);
  }
  // the land around the mapped area
  const far = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), surface("grass").clone());
  const uv = far.geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 9000, uv.getY(i) * 9000);
  far.position.y = -0.06;
  far.receiveShadow = true;
  group.add(far);
  return group;
}
