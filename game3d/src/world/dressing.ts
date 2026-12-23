// What a design idea adds to the picture: one dressing file per scenario (game3d/dressing, copied next to its data).
// Only planting, furniture and paint; the surfaces themselves are cut to the network by tools/city.py.

import * as THREE from "three";
import { box, instances, merged, rod, shelter, softLightPoolTexture, stopPost } from "./furniture";
import { pointInRing } from "./geom";
import { KERB_H, type GroundJson } from "./ground";
import { canvasTexture, random, surface } from "./materials";
import { seasonUniform } from "./season";
import type { Quality } from "./stage";
import type { TreeJson } from "./trees";
import type { ZipJson } from "./zip";

export interface DressingHandle {
  group: THREE.Group;
  setWinterStrength(v: number): void;
}

export interface SchanigartenJson {
  x: number;
  y: number;
  w: number;
  d: number;
  /** orientation in SUMO degrees (0 = east) */
  deg: number;
  tables: number;
  umbrellas: number;
}

export interface MarketStallJson {
  x: number;
  y: number;
  /** orientation of stall front in SUMO degrees (0 = east, -90 = south) */
  deg: number;
  /** awning stripe palette index (0 terracotta, 1 sage green, 2 warm ochre) */
  awning?: number;
}

export interface CycleTrackJson {
  pts: [number, number][];
  width?: number;
}

export interface BusKapJson {
  x: number;
  y: number;
  /** roadway direction in SUMO degrees (0 = east) */
  deg: number;
  /** offset in local -z (behind shelter) where the cycle-track zebra stripes sit (m) */
  crossOffset?: number;
}

export interface LaneSignJson {
  point: [number, number];
  /** direction the sign face points toward, in SUMO degrees (0 = east, 90 = north) */
  face: number;
  left: string;
  leftSub?: string;
  right: string;
  rightSub?: string;
  dist?: string;
  /** overhead cantilever extending over the lanes from the roadside mast */
  cantilever?: boolean;
}

export interface LaneArrowJson {
  x: number;
  y: number;
  /** driving direction in SUMO degrees */
  deg: number;
  /** head angles in radians: 0 = straight, >0 = left, <0 = right */
  angles: number[];
}

export interface DressingJson {
  centre?: [number, number];
  r_green?: number;
  r_brick?: number;
  /** polygonal central green island (e.g. Dutch snail-shell offset half-circles); supersedes circular r_green when present */
  green_poly?: [number, number][];
  /** raised village-square junction plateau inlay over roadway (visual only; roadway stays asphalt in ground.json) */
  plateau?: { centre: [number, number]; radius: number; poly?: [number, number][]; ramps?: [[number, number], [number, number]][] };
  /** physical kerbed spiral lane dividers inside a turbo roundabout (visual only) */
  dividers?: [number, number][][];
  /** advance lane-sorting signs (Austrian blue Fahrstreifentafeln) */
  laneSigns?: LaneSignJson[];
  /** explicit painted lane arrows on approach lanes */
  laneArrows?: LaneArrowJson[];
  trees?: (TreeJson & { hero?: number })[];
  benches?: [number, number, number][];
  planters?: [number, number][];
  yieldLanes?: string[];
  /** where two lanes become one like a zip (zip.ts) */
  zip?: ZipJson;
  /** Grünes Aspern village-plaza dressing (render-only, strictly outside motor lanes/crossings/active walkways) */
  schanigarten?: SchanigartenJson[];
  marketStalls?: MarketStallJson[];
  marketPads?: [number, number][][];
  fountains?: [number, number][];
  cycleTracks?: CycleTrackJson[];
  busKaps?: BusKapJson[];
  treePits?: [number, number][];
  boulevardLamps?: [number, number][];
}

type To = (x: number, y: number) => [number, number];

/** low tuft of grasses and flowers, about 0.45 m: never high enough to hide a child */
function tuft(): THREE.BufferGeometry {
  const rnd = random(9);
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  for (let i = 0; i < 15; i++) {
    const a = rnd() * 6.283;
    const r = rnd() * 0.16;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const h = 0.24 + rnd() * 0.22;
    const lean = 0.14 + rnd() * 0.12;
    const w = 0.035;
    c.setHex(0x6f9440).multiplyScalar(0.75 + rnd() * 0.5);
    for (const [px, py, pz] of [[x - Math.sin(a) * w, 0, z + Math.cos(a) * w], [x + Math.sin(a) * w, 0, z - Math.cos(a) * w], [x + Math.cos(a) * lean, h, z + Math.sin(a) * lean]]) {
      pos.push(px, py, pz);
      nor.push(0, 1, 0);
      col.push(c.r, c.g, c.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export function dressScene(d: DressingJson, ground: GroundJson, to: To, quality: Quality): THREE.Group {
  const g = new THREE.Group();
  const winterUpdaters: ((v: number) => void)[] = [];
  const rnd = random(77);
  const spots: { x: number; z: number; a: number; s: number; y: number }[] = [];
  const blooms: THREE.Matrix4[] = [];
  const bloomCol: number[] = [];
  const plant = (x: number, y: number, flower: number, baseY = 0.1) => {
    const [gx, gz] = to(x, y);
    spots.push({ x: gx, z: gz, a: rnd() * 6.283, s: 0.8 + rnd() * 0.5, y: baseY });
    if (rnd() < flower) {
      blooms.push(new THREE.Matrix4().compose(new THREE.Vector3(gx + rnd() * 0.2, baseY + 0.32 + rnd() * 0.16, gz + rnd() * 0.2), new THREE.Quaternion(), new THREE.Vector3().setScalar(0.045 + rnd() * 0.03)));
      bloomCol.push([0xf2d14a, 0xf6f2ea, 0xc678b8, 0x8c7fd0, 0xe98a5b][Math.floor(rnd() * 5)]);
    }
  };
  const step = quality === "high" ? 0.55 : 0.95;
  for (const rings of ground.surfaces.bed ?? []) {
    const o = rings[0];
    const xs = o.filter((_, i) => i % 2 === 0);
    const ys = o.filter((_, i) => i % 2 === 1);
    for (let x = Math.min(...xs); x < Math.max(...xs); x += step) {
      for (let y = Math.min(...ys); y < Math.max(...ys); y += step) {
        const px = x + rnd() * step;
        const py = y + rnd() * step;
        if (pointInRing(o, px, py) && !rings.slice(1).some((h) => pointInRing(h, px, py))) plant(px, py, 0.5);
      }
    }
  }
  // a planted ring and low stone edge around a roundabout's green centre, when present
  if (d.green_poly && d.green_poly.length >= 3) {
    const poly = d.green_poly;
    const flat = poly.flatMap(([x, y]) => [x, y]);
    const mx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
    const my = poly.reduce((s, p) => s + p[1], 0) / poly.length;
    const n = Math.round(150 * (quality === "high" ? 1 : 0.6));
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rnd() * poly.length);
      const a = poly[idx];
      const b = poly[(idx + 1) % poly.length];
      const f = rnd();
      const px = a[0] + (b[0] - a[0]) * f;
      const py = a[1] + (b[1] - a[1]) * f;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const L = Math.hypot(dx, dy) || 1;
      let nx = -dy / L;
      let ny = dx / L;
      if (nx * (mx - px) + ny * (my - py) < 0) {
        nx = -nx;
        ny = -ny;
      }
      const depth = 0.35 + rnd() * 1.5;
      const qx = px + nx * depth;
      const qy = py + ny * depth;
      if (pointInRing(flat, qx, qy)) plant(qx, qy, 0.6);
    }
    const curve = new THREE.CatmullRomCurve3(
      poly.map(([x, y]) => {
        const [gx, gz] = to(x, y);
        return new THREE.Vector3(gx, 0.1, gz);
      }),
      true,
    );
    const edge = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(72, poly.length * 2), 0.13, 6, true), new THREE.MeshLambertMaterial({ color: 0xd2ccbd }));
    edge.castShadow = edge.receiveShadow = true;
    g.add(edge);
  } else if (d.centre && d.r_green) {
    const n = Math.round(150 * (quality === "high" ? 1 : 0.6));
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283;
      const r = d.r_green - 0.35 - rnd() * 1.5;
      plant(d.centre[0] + Math.cos(a) * r, d.centre[1] + Math.sin(a) * r, 0.6);
    }
    const [cx, cz] = to(...d.centre);
    const edge = new THREE.Mesh(new THREE.TorusGeometry(d.r_green, 0.13, 6, 72).rotateX(Math.PI / 2).translate(cx, 0.1, cz), new THREE.MeshLambertMaterial({ color: 0xd2ccbd }));
    edge.castShadow = edge.receiveShadow = true;
    g.add(edge);
  }
  // raised village-square junction plateau: warm granite paving inlay at y = 0.005 (above asphalt 0, below markings 0.015 and kerbs 0.10)
  if (d.plateau) {
    const mat = surface("plaza").clone();
    mat.color = new THREE.Color(0xd0c7b9);
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -1;
    if (d.plateau.poly && d.plateau.poly.length >= 3) {
      const pts = d.plateau.poly.map(([x, y]) => new THREE.Vector2(...to(x, y)));
      const tris = THREE.ShapeUtils.triangulateShape(pts, []);
      const pos: number[] = [];
      const nor: number[] = [];
      const uv: number[] = [];
      for (const [a, b, c] of tris) {
        const [p, q, r] = [pts[a], pts[b], pts[c]];
        const up = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) < 0;
        for (const v of up ? [p, q, r] : [p, r, q]) {
          pos.push(v.x, 0.006, v.y);
          nor.push(0, 1, 0);
          uv.push(v.x / 4, v.y / 4);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      g.add(m);
      // bevelled granite ramp strips and white Austrian Aufpflasterung ramp triangles along roadway entries
      if (d.plateau.ramps?.length) {
        const rPos: number[] = [];
        const rNor: number[] = [];
        const wPos: number[] = [];
        const wNor: number[] = [];
        const [cx, cz] = to(...d.plateau.centre);
        for (const [aPt, bPt] of d.plateau.ramps) {
          const [ax, az] = to(...aPt);
          const [bx, bz] = to(...bPt);
          const L = Math.hypot(bx - ax, bz - az) || 1;
          const ux = (bx - ax) / L;
          const uz = (bz - az) / L;
          let nx = -uz;
          let nz = ux;
          // point normal outward away from plateau centre
          if (nx * ((ax + bx) / 2 - cx) + nz * ((az + bz) / 2 - cz) < 0) {
            nx = -nx;
            nz = -nz;
          }
          const band = 0.85;
          const q0: [number, number] = [ax, az];
          const q1: [number, number] = [bx, bz];
          const q2: [number, number] = [bx + nx * band, bz + nz * band];
          const q3: [number, number] = [ax + nx * band, az + nz * band];
          for (const [x, z] of [q0, q1, q2, q0, q2, q3]) {
            rPos.push(x, 0.008, z);
            rNor.push(0, 1, 0);
          }
          // subtle white piano-key ramp teeth pointing onto the plateau
          const stepW = 1.05;
          const count = Math.max(2, Math.floor((L - 0.6) / stepW));
          const pad = (L - count * stepW) / 2;
          for (let i = 0; i < count; i++) {
            const sMid = pad + (i + 0.5) * stepW;
            const halfBase = 0.24;
            const depth = 0.58;
            const tipX = ax + ux * sMid + nx * 0.1;
            const tipZ = az + uz * sMid + nz * 0.1;
            const baseL_X = ax + ux * (sMid - halfBase) + nx * (0.1 + depth);
            const baseL_Z = az + uz * (sMid - halfBase) + nz * (0.1 + depth);
            const baseR_X = ax + ux * (sMid + halfBase) + nx * (0.1 + depth);
            const baseR_Z = az + uz * (sMid + halfBase) + nz * (0.1 + depth);
            for (const [x, z] of [[tipX, tipZ], [baseR_X, baseR_Z], [baseL_X, baseL_Z]]) {
              wPos.push(x, 0.011, z);
              wNor.push(0, 1, 0);
            }
          }
        }
        const rGeo = new THREE.BufferGeometry();
        rGeo.setAttribute("position", new THREE.Float32BufferAttribute(rPos, 3));
        rGeo.setAttribute("normal", new THREE.Float32BufferAttribute(rNor, 3));
        const rMesh = new THREE.Mesh(rGeo, new THREE.MeshLambertMaterial({ color: 0xa39b8e, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        rMesh.receiveShadow = true;
        g.add(rMesh);
        if (wPos.length) {
          const wGeo = new THREE.BufferGeometry();
          wGeo.setAttribute("position", new THREE.Float32BufferAttribute(wPos, 3));
          wGeo.setAttribute("normal", new THREE.Float32BufferAttribute(wNor, 3));
          const wMesh = new THREE.Mesh(wGeo, new THREE.MeshLambertMaterial({ color: 0xebe8df, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
          wMesh.receiveShadow = true;
          g.add(wMesh);
        }
      }
    } else {
      const [px, pz] = to(...d.plateau.centre);
      const r = d.plateau.radius;
      const disc = new THREE.CircleGeometry(r, 64).rotateX(-Math.PI / 2);
      const uv = disc.getAttribute("uv");
      const pos = disc.getAttribute("position");
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + px) / 4, (pos.getZ(i) + pz) / 4);
      const m = new THREE.Mesh(disc, mat);
      m.position.set(px, 0.005, pz);
      m.receiveShadow = true;
      g.add(m);
      const ramp = new THREE.Mesh(
        new THREE.RingGeometry(r - 0.55, r + 0.1, 64).rotateX(-Math.PI / 2),
        new THREE.MeshLambertMaterial({ color: 0x9b9488, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      );
      ramp.position.set(px, 0.007, pz);
      ramp.receiveShadow = true;
      g.add(ramp);
    }
  }
  // physical kerbed spiral dividers (e.g. turbo roundabout lane separators, height 0.085 m, width 0.44 m)
  if (d.dividers?.length) {
    const pos: number[] = [];
    const nor: number[] = [];
    const paintPos: number[] = [];
    const paintNor: number[] = [];
    const hw = 0.22;
    const h = 0.085;
    const pushQuad = (arrP: number[], arrN: number[], a: [number, number, number], b: [number, number, number], c: [number, number, number], e: [number, number, number], nx: number, ny: number, nz: number) => {
      for (const p of [a, b, c, a, c, e]) {
        arrP.push(p[0], p[1], p[2]);
        arrN.push(nx, ny, nz);
      }
    };
    for (const line of d.dividers) {
      if (line.length < 2) continue;
      const pts = line.map(([x, y]) => to(x, y));
      const normals: [number, number][] = pts.map((_, i) => {
        const [px, pz] = pts[Math.max(0, i - 1)];
        const [qx, qz] = pts[Math.min(pts.length - 1, i + 1)];
        const L = Math.hypot(qx - px, qz - pz) || 1;
        return [-(qz - pz) / L, (qx - px) / L];
      });
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[i + 1];
        const [nax, naz] = normals[i];
        const [nbx, nbz] = normals[i + 1];
        const aL: [number, number, number] = [ax + nax * hw, 0, az + naz * hw];
        const aR: [number, number, number] = [ax - nax * hw, 0, az - naz * hw];
        const bL: [number, number, number] = [bx + nbx * hw, 0, bz + nbz * hw];
        const bR: [number, number, number] = [bx - nbx * hw, 0, bz - nbz * hw];
        const tAL: [number, number, number] = [ax + nax * (hw * 0.72), h, az + naz * (hw * 0.72)];
        const tAR: [number, number, number] = [ax - nax * (hw * 0.72), h, az - naz * (hw * 0.72)];
        const tBL: [number, number, number] = [bx + nbx * (hw * 0.72), h, bz + nbz * (hw * 0.72)];
        const tBR: [number, number, number] = [bx - nbx * (hw * 0.72), h, bz - nbz * (hw * 0.72)];
        const mx = (nax + nbx) * 0.5;
        const mz = (naz + nbz) * 0.5;
        pushQuad(pos, nor, tAL, tBL, tBR, tAR, 0, 1, 0);
        pushQuad(pos, nor, aL, bL, tBL, tAL, mx, 0.3, mz);
        pushQuad(pos, nor, tAR, tBR, bR, aR, -mx, 0.3, -mz);
        // crisp painted white spiral guide stripes flanking the kerbed divider
        for (const sign of [-1, 1]) {
          const p0: [number, number, number] = [ax + nax * (sign * (hw + 0.05)), 0.014, az + naz * (sign * (hw + 0.05))];
          const p1: [number, number, number] = [bx + nbx * (sign * (hw + 0.05)), 0.014, bz + nbz * (sign * (hw + 0.05))];
          const p2: [number, number, number] = [bx + nbx * (sign * (hw + 0.17)), 0.014, bz + nbz * (sign * (hw + 0.17))];
          const p3: [number, number, number] = [ax + nax * (sign * (hw + 0.17)), 0.014, az + naz * (sign * (hw + 0.17))];
          pushQuad(paintPos, paintNor, p0, p1, p2, p3, 0, 1, 0);
        }
      }
      // bevelled start and end caps
      for (const endIdx of [0, pts.length - 1]) {
        const [ex, ez] = pts[endIdx];
        const [nx, nz] = normals[endIdx];
        const dir = endIdx === 0 ? -1 : 1;
        const tx = nz * dir;
        const tz = -nx * dir;
        const capA: [number, number, number] = [ex + nx * hw, 0, ez + nz * hw];
        const capB: [number, number, number] = [ex - nx * hw, 0, ez - nz * hw];
        const topA: [number, number, number] = [ex + nx * (hw * 0.72), h, ez + nz * (hw * 0.72)];
        const topB: [number, number, number] = [ex - nx * (hw * 0.72), h, ez - nz * (hw * 0.72)];
        const noseA: [number, number, number] = [ex + tx * 0.22 + nx * (hw * 0.45), 0, ez + tz * 0.22 + nz * (hw * 0.45)];
        const noseB: [number, number, number] = [ex + tx * 0.22 - nx * (hw * 0.45), 0, ez + tz * 0.22 - nz * (hw * 0.45)];
        pushQuad(pos, nor, topA, topB, noseB, noseA, tx, 0.35, tz);
        pushQuad(pos, nor, capA, noseA, topA, topA, nx, 0.3, nz);
        pushQuad(pos, nor, capB, topB, noseB, noseB, -nx, 0.3, -nz);
      }
    }
    if (pos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
      const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xd8d4c9, side: THREE.DoubleSide }));
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    if (paintPos.length) {
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute("position", new THREE.Float32BufferAttribute(paintPos, 3));
      pGeo.setAttribute("normal", new THREE.Float32BufferAttribute(paintNor, 3));
      const pm = new THREE.Mesh(pGeo, new THREE.MeshLambertMaterial({ color: 0xf0ede6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      pm.receiveShadow = true;
      g.add(pm);
    }
  }
  // benches with a backrest, planters with a wooden edge (low enough never to hide a child)
  const wood = new THREE.MeshLambertMaterial({ color: 0xa8794d });
  const iron = new THREE.MeshLambertMaterial({ color: 0x4b4f53 });
  const soil = new THREE.MeshLambertMaterial({ color: 0x5c4736 });
  const stone = new THREE.MeshLambertMaterial({ color: 0xc2bbb0 });
  for (const [x, y] of d.planters ?? []) {
    const [gx, gz] = to(x, y);
    const p = new THREE.Group();
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 1.42), stone);
    plinth.position.y = 0.04;
    plinth.receiveShadow = true;
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.44, 1.3), wood);
    box.position.y = 0.28;
    box.castShadow = box.receiveShadow = true;
    const rim = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 1.4), wood);
    rim.position.y = 0.52;
    rim.castShadow = rim.receiveShadow = true;
    const bed = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.06, 1.18), soil);
    bed.position.y = 0.5;
    bed.receiveShadow = true;
    p.add(plinth, box, rim, bed);
    p.position.set(gx, 0.1, gz);
    g.add(p);
    for (const [ox, oy] of [[-0.32, -0.28], [0.3, -0.24], [-0.26, 0.3], [0.32, 0.26], [0, 0.02], [-0.04, -0.32], [0.05, 0.32]]) {
      plant(x + ox, y + oy, 0.82, 0.58);
    }
  }
  // Shared tuft material: shrinks and shifts to dry brownish-grey winter stalks in Wintermorgen
  const tuftMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  tuftMat.customProgramCacheKey = () => "tuft-winter";
  tuftMat.onBeforeCompile = (s) => {
    s.uniforms.uWinter = seasonUniform;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uWinter;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ntransformed.y *= mix(1.0, 0.56, uWinter);\ntransformed.xz *= mix(1.0, 0.76, uWinter);",
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uWinter;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
if (uWinter > 0.001) {
  float tLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  vec3 tWinter = vec3(tLuma) * vec3(1.04, 0.92, 0.78);
  diffuseColor.rgb = mix(diffuseColor.rgb, tWinter, uWinter * 0.88);
}`,
      );
  };
  winterUpdaters.push((v) => {
    tuftMat.color.setHex(v > 0.35 ? 0x8a8074 : 0xffffff);
  });

  if (spots.length) instances(g, tuft(), spots, tuftMat);
  if (blooms.length) {
    const m = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial(), blooms.length);
    blooms.forEach((b, i) => {
      m.setMatrixAt(i, b);
      m.setColorAt(i, new THREE.Color(bloomCol[i]));
    });
    m.computeBoundingSphere();
    g.add(m);
    winterUpdaters.push((v) => {
      m.visible = v < 0.35;
    });
  }
  const baseSpotCount = spots.length;
  const baseBloomCount = blooms.length;
  for (const [x, y, deg] of d.benches ?? []) {
    const [gx, gz] = to(x, y);
    const b = new THREE.Group();
    for (const [w, h, t, px, py, pz, m] of [[2, 0.06, 0.45, 0, 0.45, 0, wood], [2, 0.28, 0.05, 0, 0.75, -0.23, wood], [0.06, 0.45, 0.42, -0.8, 0.22, 0, iron], [0.06, 0.45, 0.42, 0.8, 0.22, 0, iron]] as [number, number, number, number, number, number, THREE.Material][]) {
      const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, t), m);
      q.position.set(px, py, pz);
      q.castShadow = q.receiveShadow = true;
      b.add(q);
    }
    b.position.set(gx, 0.1, gz);
    b.rotation.y = (deg * Math.PI) / 180 + Math.PI / 2;
    g.add(b);
  }
  if (d.laneSigns?.length && typeof document !== "undefined") {
    for (const s of d.laneSigns) g.add(buildLaneSign(s, to));
  }
  // ---- Grünes Aspern village-plaza upgrades (strictly outside motor lanes & crossings)
  if (d.marketPads?.length) g.add(buildMarketPads(d.marketPads, to));
  if (d.cycleTracks?.length) g.add(buildCycleTracks(d.cycleTracks, to));
  if (d.busKaps?.length) g.add(buildBusKaps(d.busKaps, to));
  if (d.schanigarten?.length) {
    for (const sc of d.schanigarten) g.add(buildSchanigarten(sc, to, plant));
  }
  if (d.marketStalls?.length) g.add(buildMarketStalls(d.marketStalls, to));
  if (d.fountains?.length) g.add(buildFountains(d.fountains, to));
  if (d.treePits?.length) g.add(buildTreePits(d.treePits, to, plant));
  if (d.boulevardLamps?.length) {
    const bl = buildBoulevardLamps(d.boulevardLamps, to);
    g.add(bl.group);
    winterUpdaters.push(bl.setWinterStrength);
  }
  // Re-instance any extra tufts/blooms planted by Schanigarten planter rails & Schwammstadt tree pits
  if (spots.length > baseSpotCount) {
    instances(g, tuft(), spots.slice(baseSpotCount), tuftMat);
  }
  if (blooms.length > baseBloomCount) {
    const extraB = blooms.slice(baseBloomCount);
    const extraC = bloomCol.slice(baseBloomCount);
    const m = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial(), extraB.length);
    extraB.forEach((b, i) => {
      m.setMatrixAt(i, b);
      m.setColorAt(i, new THREE.Color(extraC[i]));
    });
    m.computeBoundingSphere();
    g.add(m);
    winterUpdaters.push((v) => {
      m.visible = v < 0.35;
    });
  }
  g.userData.setWinterStrength = (v: number) => {
    for (const fn of winterUpdaters) fn(v);
  };
  return g;
}

/** Austrian blue lane-sorting board (Fahrstreifentafel / Vorwegweiser), roadside or cantilevered over the lanes */
function buildLaneSign(s: LaneSignJson, to: To): THREE.Group {
  const tex = canvasTexture(512, 320, (c) => {
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, 512, 320);
    c.fillStyle = "#174b99";
    c.fillRect(10, 10, 492, 300);
    // dashed lane divider down the centre of the sign
    c.strokeStyle = "#ffffff";
    c.lineWidth = 5;
    c.setLineDash([14, 12]);
    c.beginPath();
    c.moveTo(256, 26);
    c.lineTo(256, s.dist ? 248 : 294);
    c.stroke();
    c.setLineDash([]);
    // left lane: roundabout / Biberhaufenweg arrow
    c.strokeStyle = "#ffffff";
    c.fillStyle = "#ffffff";
    c.lineWidth = 14;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(132, 232);
    c.lineTo(132, 178);
    c.stroke();
    // small roundabout ring symbol
    c.lineWidth = 10;
    c.beginPath();
    c.arc(132, 146, 28, 0, Math.PI * 2);
    c.stroke();
    // left exit arrow out of the circle
    c.lineWidth = 13;
    c.beginPath();
    c.moveTo(104, 146);
    c.lineTo(66, 146);
    c.stroke();
    c.beginPath();
    c.moveTo(46, 146);
    c.lineTo(78, 124);
    c.lineTo(78, 168);
    c.closePath();
    c.fill();
    // right lane: straight bypass arrow to Aspernstraße
    c.lineWidth = 16;
    c.beginPath();
    c.moveTo(384, 232);
    c.lineTo(384, 134);
    c.stroke();
    c.beginPath();
    c.moveTo(384, 104);
    c.lineTo(356, 148);
    c.lineTo(412, 148);
    c.closePath();
    c.fill();
    // destination text
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = "700 28px system-ui, sans-serif";
    c.fillText(s.left, 132, 48, 224);
    c.fillText(s.right, 384, 48, 224);
    c.font = "500 21px system-ui, sans-serif";
    if (s.leftSub) c.fillText(s.leftSub, 132, 80, 224);
    if (s.rightSub) c.fillText(s.rightSub, 384, 80, 224);
    if (s.dist) {
      c.fillStyle = "#ffffff";
      c.fillRect(186, 260, 140, 38);
      c.fillStyle = "#15181a";
      c.font = "700 24px system-ui, sans-serif";
      c.fillText(s.dist, 256, 280, 128);
    }
  }, false);

  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (s.cantilever) {
    // mast stands at local x=0 on the right pavement; cantilever arm reaches to local -x (left, out over the westbound lanes)
    const [W, H, Y, reach] = [3.2, 2.0, 4.75, -3.5];
    const frame = new THREE.Mesh(
      merged([
        [rod(0.11, 0, Y + H * 0.72, 0), 0x8f969a],
        [box(reach - W * 0.45, 0.14, Y + H * 0.56, Y + H * 0.7, -0.08, 0.08), 0x8f969a],
        [box(reach - W * 0.45, 0.14, Y + H * 0.18, Y + H * 0.3, -0.07, 0.07), 0x8f969a],
        [box(reach - W / 2, reach + W / 2, Y, Y + H, 0.07, 0.11), 0xa9aeb0],
      ]),
      mat,
    );
    const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H).translate(reach, Y + H / 2, 0.115), new THREE.MeshLambertMaterial({ map: tex }));
    frame.castShadow = frame.receiveShadow = true;
    g.add(frame, face);
  } else {
    const [W, H, Y] = [2.4, 1.5, 2.35];
    const posts = new THREE.Mesh(
      merged([
        [rod(0.055, 0, Y + H, -0.78), 0xb0b6b9],
        [rod(0.055, 0, Y + H, 0.78), 0xb0b6b9],
        [box(-W / 2, W / 2, Y, Y + H, 0.05, 0.085), 0xa9aeb0],
      ]),
      mat,
    );
    const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H).translate(0, Y + H / 2, 0.09), new THREE.MeshLambertMaterial({ map: tex }));
    posts.castShadow = posts.receiveShadow = true;
    g.add(posts, face);
  }
  const [gx, gz] = to(...s.point);
  g.position.set(gx, KERB_H, gz);
  g.rotation.y = ((s.face + 90) * Math.PI) / 180;
  return g;
}

/** Warm granite paving pads under the Bauernmarkt stalls so the Marktplatz reads as an intentional stone forecourt. */
function buildMarketPads(pads: [number, number][][], to: To): THREE.Group {
  const g = new THREE.Group();
  const mat = surface("plaza").clone();
  mat.color = new THREE.Color(0xd7cfc2);
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -1;
  for (const poly of pads) {
    if (poly.length < 3) continue;
    const pts = poly.map(([x, y]) => new THREE.Vector2(...to(x, y)));
    const tris = THREE.ShapeUtils.triangulateShape(pts, []);
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    for (const [a, b, c] of tris) {
      const [p, q, r] = [pts[a], pts[b], pts[c]];
      const up = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) < 0;
      for (const v of up ? [p, q, r] : [p, r, q]) {
        pos.push(v.x, KERB_H + 0.008, v.y);
        nor.push(0, 1, 0);
        uv.push(v.x / 3.5, v.y / 3.5);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

let bikeSymbolTexCache: THREE.CanvasTexture | null = null;
function bikeSymbolTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (bikeSymbolTexCache) return bikeSymbolTexCache;
  bikeSymbolTexCache = canvasTexture(256, 256, (c) => {
    c.clearRect(0, 0, 256, 256);
    c.strokeStyle = "#f7f4ee";
    c.fillStyle = "#f7f4ee";
    c.lineCap = "round";
    c.lineJoin = "round";
    // crisp simplified bicycle pictogram centered at (128, 134)
    c.lineWidth = 11;
    c.beginPath();
    c.arc(82, 166, 26, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.arc(174, 166, 26, 0, Math.PI * 2);
    c.stroke();
    c.lineWidth = 9;
    c.beginPath();
    c.moveTo(82, 166);
    c.lineTo(122, 166);
    c.lineTo(156, 122);
    c.lineTo(106, 122);
    c.closePath();
    c.stroke();
    c.beginPath();
    c.moveTo(122, 166);
    c.lineTo(100, 110);
    c.moveTo(90, 108);
    c.lineTo(114, 108);
    c.moveTo(174, 166);
    c.lineTo(150, 108);
    c.lineTo(166, 104);
    c.stroke();
    // two-way opposing directional chevrons above the bicycle
    c.lineWidth = 10;
    c.beginPath();
    c.moveTo(76, 60);
    c.lineTo(120, 60);
    c.moveTo(92, 46);
    c.lineTo(74, 60);
    c.lineTo(92, 74);
    c.moveTo(180, 60);
    c.lineTo(136, 60);
    c.moveTo(164, 46);
    c.lineTo(182, 60);
    c.lineTo(164, 74);
    c.stroke();
  }, false);
  return bikeSymbolTexCache;
}

/** Physically separated terracotta two-way cycle track with white edge lines, dashed centerline, and painted bike symbols. */
function buildCycleTracks(tracks: CycleTrackJson[], to: To): THREE.Group {
  const g = new THREE.Group();
  const basePos: number[] = [];
  const baseNor: number[] = [];
  const linePos: number[] = [];
  const lineNor: number[] = [];
  const symbols: { x: number; z: number; a: number }[] = [];

  const pushQuad = (arrP: number[], arrN: number[], a: [number, number], b: [number, number], c: [number, number], e: [number, number], y: number) => {
    for (const p of [a, b, c, a, c, e]) {
      arrP.push(p[0], y, p[1]);
      arrN.push(0, 1, 0);
    }
  };

  for (const track of tracks) {
    if (track.pts.length < 2) continue;
    const hw = (track.width ?? 2.5) / 2;
    const pts = track.pts.map(([x, y]) => to(x, y));
    const normals: [number, number][] = pts.map((_, i) => {
      const [px, pz] = pts[Math.max(0, i - 1)];
      const [qx, qz] = pts[Math.min(pts.length - 1, i + 1)];
      const L = Math.hypot(qx - px, qz - pz) || 1;
      return [-(qz - pz) / L, (qx - px) / L];
    });
    let distAcc = 0;
    let nextSymbol = 10;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const [nax, naz] = normals[i];
      const [nbx, nbz] = normals[i + 1];
      // terracotta surface ribbon
      pushQuad(
        basePos,
        baseNor,
        [ax + nax * hw, az + naz * hw],
        [bx + nbx * hw, bz + nbz * hw],
        [bx - nbx * hw, bz - nbz * hw],
        [ax - nax * hw, az - naz * hw],
        KERB_H + 0.012,
      );
      // crisp white outer edge lines (0.07 m wide)
      for (const sgn of [-1, 1]) {
        const o0 = sgn * (hw - 0.04);
        const o1 = sgn * (hw - 0.11);
        pushQuad(
          linePos,
          lineNor,
          [ax + nax * o0, az + naz * o0],
          [bx + nbx * o0, bz + nbz * o0],
          [bx + nbx * o1, bz + nbz * o1],
          [ax + nax * o1, az + naz * o1],
          KERB_H + 0.017,
        );
      }
      // crisp white dashed centerline (1.2 m dash / 1.2 m gap) + painted bicycle symbols every ~24 m
      const segL = Math.hypot(bx - ax, bz - az) || 1;
      const ux = (bx - ax) / segL;
      const uz = (bz - az) / segL;
      const nx = -uz;
      const nz = ux;
      const dashW = 0.045;
      for (let d = 0; d < segL; d += 2.4) {
        const d0 = d;
        const d1 = Math.min(segL, d + 1.2);
        if (d1 - d0 < 0.25) continue;
        const p0x = ax + ux * d0;
        const p0z = az + uz * d0;
        const p1x = ax + ux * d1;
        const p1z = az + uz * d1;
        pushQuad(
          linePos,
          lineNor,
          [p0x + nx * dashW, p0z + nz * dashW],
          [p1x + nx * dashW, p1z + nz * dashW],
          [p1x - nx * dashW, p1z - nz * dashW],
          [p0x - nx * dashW, p0z - nz * dashW],
          KERB_H + 0.017,
        );
      }
      while (nextSymbol < distAcc + segL) {
        const f = (nextSymbol - distAcc) / segL;
        symbols.push({ x: ax + (bx - ax) * f, z: az + (bz - az) * f, a: Math.atan2(-uz, ux) });
        nextSymbol += 24;
      }
      distAcc += segL;
    }
  }
  if (basePos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(basePos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(baseNor, 3));
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshLambertMaterial({ color: 0xb65940, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    m.receiveShadow = true;
    g.add(m);
  }
  if (linePos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(linePos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(lineNor, 3));
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshLambertMaterial({ color: 0xf4f1ea, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    );
    m.receiveShadow = true;
    g.add(m);
  }
  const symTex = bikeSymbolTexture();
  if (symTex && symbols.length) {
    const symMat = new THREE.MeshLambertMaterial({
      map: symTex,
      transparent: true,
      alphaTest: 0.2,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const symGeo = new THREE.PlaneGeometry(1.75, 1.75).rotateX(-Math.PI / 2);
    for (const s of symbols) {
      const m = new THREE.Mesh(symGeo, symMat);
      m.position.set(s.x, KERB_H + 0.02, s.z);
      m.rotation.y = s.a;
      m.receiveShadow = true;
      g.add(m);
    }
  }
  return g;
}

/** Floating bus stop (Buskap) boarding island + glass shelter + H stop sign + passenger zebra bars across the cycle track behind it. */
function buildBusKaps(kaps: BusKapJson[], to: To): THREE.Group {
  const g = new THREE.Group();
  const islandGeo = merged([
    [box(-5.1, 5.1, 0, 0.06, -1.2, 1.2), 0xd4cdc0], // raised granite boarding deck
    [box(-5.1, 5.1, 0.055, 0.072, 0.96, 1.2), 0xedeae2], // white tactile curb strip along road edge (+z = north toward road)
    [box(3.4, 3.82, 0.06, 2.15, -0.5, -0.36), 0x32393e], // dark-slate timetable totem
    [box(3.44, 3.78, 1.35, 1.95, -0.355, -0.34), 0xf0ece0], // schedule display face
  ]);
  const zebraGeo = merged(
    [-1.4, -0.7, 0, 0.7, 1.4].map((x) => [box(x - 0.18, x + 0.18, 0.02, 0.024, -1.05, 1.05), 0xf4f1ea] as [THREE.BufferGeometry, number]),
  );
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const k of kaps) {
    const [gx, gz] = to(k.x, k.y);
    const wrap = new THREE.Group();
    const deck = new THREE.Mesh(islandGeo, mat);
    deck.castShadow = deck.receiveShadow = true;
    wrap.add(deck);
    // shelter sits on the boarding island facing +z (toward the eastbound roadway)
    const sh = shelter();
    sh.position.set(-0.6, 0.06, -0.15);
    wrap.add(sh);
    if (typeof document !== "undefined") {
      const post = stopPost();
      post.position.set(4.35, 0.06, 0.72);
      wrap.add(post);
    }
    // white passenger crossing stripes painted over the cycle track right behind the shelter (local -z)
    const zeb = new THREE.Mesh(zebraGeo, mat);
    zeb.position.set(0.2, 0.002, -(k.crossOffset ?? 3.6));
    zeb.receiveShadow = true;
    wrap.add(zeb);
    wrap.position.set(gx, KERB_H, gz);
    // SUMO deg=0 is +x (east), +z in Three.js is south -> rotate so local +z faces north (toward eastbound road)
    wrap.rotation.y = (k.deg * Math.PI) / 180 + Math.PI;
    g.add(wrap);
  }
  return g;
}

/** Striped octagonal café umbrella canopy + slim timber pole. */
function makeUmbrellaGeo(stripeHex: number): THREE.BufferGeometry {
  const cream = 0xf5efe1;
  const r = 1.32;
  const peakY = 2.52;
  const eaveY = 2.08;
  const segs = 8;
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  const pushTri = (a: [number, number, number], b: [number, number, number], d: [number, number, number], hex: number) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz) || 1;
    c.setHex(hex);
    for (const p of [a, b, d]) {
      pos.push(p[0], p[1], p[2]);
      nor.push(nx / L, ny / L, nz / L);
      col.push(c.r, c.g, c.b);
    }
  };
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const hex = i % 2 === 0 ? stripeHex : cream;
    const p0: [number, number, number] = [Math.cos(a0) * r, eaveY, Math.sin(a0) * r];
    const p1: [number, number, number] = [Math.cos(a1) * r, eaveY, Math.sin(a1) * r];
    const apex: [number, number, number] = [0, peakY, 0];
    pushTri(apex, p1, p0, hex);
    pushTri(apex, p0, p1, hex); // underside visible from low camera angles
  }
  const canopy = new THREE.BufferGeometry();
  canopy.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  canopy.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  canopy.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const pole = merged([
    [rod(0.032, 0.06, peakY - 0.04, 0, 0, 8), 0x7b5634],
    [new THREE.CylinderGeometry(0.24, 0.26, 0.07, 10).translate(0, 0.095, 0), 0x454a4e],
  ]);
  // combine pole + canopy
  const pPos = pole.getAttribute("position").array as Float32Array;
  const pNor = pole.getAttribute("normal").array as Float32Array;
  const pCol = pole.getAttribute("color").array as Float32Array;
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute([...pPos, ...pos], 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute([...pNor, ...nor], 3));
  out.setAttribute("color", new THREE.Float32BufferAttribute([...pCol, ...col], 3));
  return out;
}

/** Café Schanigarten: warm timber terrace deck, low planted wooden rail dividers, bistro tables & chairs, and striped parasols. */
function buildSchanigarten(sc: SchanigartenJson, to: To, plant: (x: number, y: number, flower: number, baseY?: number) => void): THREE.Group {
  const g = new THREE.Group();
  const hw = sc.w / 2;
  const hd = sc.d / 2;
  const parts: [THREE.BufferGeometry, number][] = [
    // cedar timber terrace deck with darker plinth edge
    [box(-hw - 0.08, hw + 0.08, 0, 0.04, -hd - 0.08, hd + 0.08), 0x785636],
    [box(-hw, hw, 0.04, 0.085, -hd, hd), 0xc2925e],
    // low wooden planter-box divider along the roadside edge (local -z = north/road side) & end caps
    [box(-hw, hw, 0.085, 0.56, -hd, -hd + 0.42), 0x9b6d41],
    [box(-hw + 0.06, hw - 0.06, 0.52, 0.57, -hd + 0.06, -hd + 0.36), 0x574232],
    [box(-hw, -hw + 0.42, 0.085, 0.54, -hd + 0.42, hd - 0.6), 0x9b6d41],
    [box(hw - 0.42, hw, 0.085, 0.54, -hd + 0.42, hd - 0.6), 0x9b6d41],
  ];
  // round bistro tables & 4 chairs each spaced evenly across the deck
  const nTables = Math.max(2, sc.tables);
  const span = sc.w - 2.6;
  for (let i = 0; i < nTables; i++) {
    const tx = nTables === 1 ? 0 : -span / 2 + (span * i) / (nTables - 1);
    const tz = 0.22;
    parts.push(
      [new THREE.CylinderGeometry(0.46, 0.46, 0.045, 14).translate(tx, 0.80, tz), 0xeee8db], // warm stone tabletop
      [rod(0.038, 0.085, 0.78, tx, tz, 8), 0x34393d],
      [new THREE.CylinderGeometry(0.22, 0.25, 0.03, 10).translate(tx, 0.1, tz), 0x34393d],
    );
    for (let c = 0; c < 4; c++) {
      const ca = (c * Math.PI) / 2 + Math.PI / 4;
      const cx = tx + Math.cos(ca) * 0.68;
      const cz = tz + Math.sin(ca) * 0.68;
      parts.push(
        [box(cx - 0.19, cx + 0.19, 0.48, 0.52, cz - 0.19, cz + 0.19), 0x9e6f42],
        [rod(0.025, 0.085, 0.49, cx, cz, 6), 0x383d41],
        [box(cx + Math.cos(ca) * 0.17 - 0.16, cx + Math.cos(ca) * 0.17 + 0.16, 0.56, 0.86, cz + Math.sin(ca) * 0.17 - 0.04, cz + Math.sin(ca) * 0.17 + 0.04), 0x8e6036],
      );
    }
  }
  const deckMesh = new THREE.Mesh(merged(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  deckMesh.castShadow = deckMesh.receiveShadow = true;
  g.add(deckMesh);

  // striped Viennese café parasols
  const palettes = [0xb65239, 0x3e6f50];
  const nUmb = Math.max(1, sc.umbrellas);
  const uSpan = sc.w - 3.4;
  const umbMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (let i = 0; i < nUmb; i++) {
    const ux = nUmb === 1 ? 0 : -uSpan / 2 + (uSpan * i) / (nUmb - 1);
    const umb = new THREE.Mesh(makeUmbrellaGeo(palettes[i % palettes.length]), umbMat);
    umb.position.set(ux, 0, 0.22);
    umb.castShadow = umb.receiveShadow = true;
    g.add(umb);
  }

  const [gx, gz] = to(sc.x, sc.y);
  g.position.set(gx, KERB_H, gz);
  const rad = (sc.deg * Math.PI) / 180;
  g.rotation.y = rad;

  // populate low flowers/herbs inside the roadside planter rail (in SUMO coordinates)
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const railCount = Math.max(4, Math.floor(sc.w / 1.1));
  for (let i = 0; i < railCount; i++) {
    const lx = -hw + 0.5 + (i / Math.max(1, railCount - 1)) * (sc.w - 1.0);
    const ly = hd - 0.21; // local -z in Three.js = +y in SUMO
    plant(sc.x + lx * cos - ly * sin, sc.y + lx * sin + ly * cos, 0.85, KERB_H + 0.56);
  }
  return g;
}

/** Timber Bauernmarkt stalls with produce crates and striped canvas awnings. */
function buildMarketStalls(stalls: MarketStallJson[], to: To): THREE.Group {
  const g = new THREE.Group();
  const palettes = [0xb94a36, 0x3b6e4d, 0xcf8c2c];
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });

  const stallGeos = palettes.map((accent) => {
    const cream = 0xf6f0e2;
    const parts: [THREE.BufferGeometry, number][] = [
      // 4 timber corner posts (3.2 m wide × 1.8 m deep)
      [box(-1.56, -1.46, 0, 2.38, -0.86, -0.76), 0x8a6139],
      [box(1.46, 1.56, 0, 2.38, -0.86, -0.76), 0x8a6139],
      [box(-1.56, -1.46, 0, 2.15, 0.76, 0.86), 0x8a6139],
      [box(1.46, 1.56, 0, 2.15, 0.76, 0.86), 0x8a6139],
      // wooden front display counter + skirt
      [box(-1.48, 1.48, 0.04, 0.84, 0.24, 0.82), 0xa87a4a],
      [box(-1.54, 1.54, 0.84, 0.91, 0.18, 0.90), 0xc79a63],
      // back storage shelf
      [box(-1.46, 1.46, 0.04, 0.72, -0.82, -0.42), 0x9b6e42],
      // 4 wooden produce crates with colorful market goods (apples, greens, squash, flowers)
      [box(-1.32, -0.72, 0.91, 1.07, 0.28, 0.78), 0x8c633a],
      [box(-1.26, -0.78, 1.04, 1.16, 0.34, 0.72), 0xc74231],
      [box(-0.62, -0.02, 0.91, 1.07, 0.28, 0.78), 0x8c633a],
      [box(-0.56, -0.08, 1.04, 1.17, 0.34, 0.72), 0x629642],
      [box(0.08, 0.68, 0.91, 1.07, 0.28, 0.78), 0x8c633a],
      [box(0.14, 0.62, 1.04, 1.16, 0.34, 0.72), 0xe2a836],
      [box(0.78, 1.38, 0.91, 1.07, 0.28, 0.78), 0x8c633a],
      [box(0.84, 1.32, 1.04, 1.18, 0.34, 0.72), 0xd46e91],
    ];
    // sloped striped canvas awning (6 stripes along x, pitching down toward +z front)
    const nStripes = 6;
    const totalW = 3.44;
    const sw = totalW / nStripes;
    for (let i = 0; i < nStripes; i++) {
      const x0 = -totalW / 2 + i * sw;
      const x1 = x0 + sw;
      const hex = i % 2 === 0 ? accent : cream;
      const slab = new THREE.BoxGeometry(sw, 0.06, 2.26).rotateX(0.14).translate((x0 + x1) / 2, 2.30, 0.08);
      const valance = box(x0, x1, 1.98, 2.15, 1.14, 1.20);
      parts.push([slab, hex], [valance, hex]);
    }
    return merged(parts);
  });

  for (let i = 0; i < stalls.length; i++) {
    const s = stalls[i];
    const [gx, gz] = to(s.x, s.y);
    const mesh = new THREE.Mesh(stallGeos[(s.awning ?? i) % stallGeos.length], mat);
    mesh.position.set(gx, KERB_H, gz);
    mesh.rotation.y = (s.deg * Math.PI) / 180;
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
  }
  return g;
}

/** Classic Viennese cast-iron Trinkbrunnen (drinking fountain) in dark forest green with brass spout & stone basin. */
function buildFountains(fountains: [number, number][], to: To): THREE.Group {
  const g = new THREE.Group();
  const geo = merged([
    [new THREE.CylinderGeometry(0.56, 0.62, 0.08, 8).translate(0, 0.04, 0), 0xc3bcb0], // octagonal stone plinth
    [new THREE.CylinderGeometry(0.22, 0.27, 0.22, 8).translate(0, 0.19, 0), 0x264839], // cast-iron base
    [new THREE.CylinderGeometry(0.14, 0.17, 0.86, 10).translate(0, 0.72, 0), 0x2a5040], // fluted column
    [new THREE.SphereGeometry(0.16, 10, 8).translate(0, 1.18, 0), 0x264839], // domed finial
    [new THREE.CylinderGeometry(0.025, 0.025, 0.24, 6).rotateX(Math.PI / 2).translate(0, 0.94, 0.2), 0xd2a446], // brass spout
    [new THREE.CylinderGeometry(0.32, 0.22, 0.14, 10).translate(0, 0.54, 0.34), 0xb7b0a4], // stone catch basin
    [new THREE.CylinderGeometry(0.24, 0.24, 0.03, 10).translate(0, 0.60, 0.34), 0x5ea5b2], // water glint
  ]);
  const at = fountains.map(([x, y]) => {
    const [gx, gz] = to(x, y);
    return { x: gx, z: gz, a: 0, y: KERB_H };
  });
  instances(g, geo, at);
  return g;
}

/** Schwammstadt permeable stone-edged tree pits with low perennial planting around boulevard trees. */
function buildTreePits(pits: [number, number][], to: To, plant: (x: number, y: number, flower: number, baseY?: number) => void): THREE.Group {
  const g = new THREE.Group();
  const hw = 1.15;
  const curbW = 0.14;
  const geo = merged([
    [box(-hw, hw, 0, 0.08, -hw, -hw + curbW), 0xc5beb2],
    [box(-hw, hw, 0, 0.08, hw - curbW, hw), 0xc5beb2],
    [box(-hw, -hw + curbW, 0, 0.08, -hw + curbW, hw - curbW), 0xc5beb2],
    [box(hw - curbW, hw, 0, 0.08, -hw + curbW, hw - curbW), 0xc5beb2],
    [box(-hw + curbW, hw - curbW, 0, 0.045, -hw + curbW, hw - curbW), 0x5c4838],
  ]);
  const at = pits.map(([x, y]) => {
    const [gx, gz] = to(x, y);
    for (const [ox, oy] of [[-0.65, -0.58], [0.62, -0.6], [-0.58, 0.62], [0.64, 0.56]]) {
      plant(x + ox, y + oy, 0.72, KERB_H + 0.04);
    }
    return { x: gx, z: gz, a: 0.22, y: KERB_H };
  });
  instances(g, geo, at);
  return g;
}

/** Warm pedestrian-scale Viennese boulevard streetlamps with Wintermorgen glowing globes & additive ground pools. */
function buildBoulevardLamps(lamps: [number, number][], to: To): DressingHandle {
  const group = new THREE.Group();
  const postGeo = merged([
    [new THREE.CylinderGeometry(0.11, 0.15, 0.65, 8).translate(0, 0.325, 0), 0x2c3236], // cast base
    [new THREE.CylinderGeometry(0.055, 0.085, 3.65, 8).translate(0, 2.45, 0), 0x353c41], // tapered dark mast
    [new THREE.CylinderGeometry(0.16, 0.09, 0.14, 10).translate(0, 4.30, 0), 0x2c3236], // lantern collar
    [new THREE.SphereGeometry(0.20, 10, 8).translate(0, 4.52, 0), 0xf0eadb], // daytime warm frosted globe
    [new THREE.ConeGeometry(0.27, 0.16, 10).translate(0, 4.74, 0), 0x2a3034], // lantern cap
  ]);
  const coords = lamps.map(([x, y]) => to(x, y));
  instances(group, postGeo, coords.map(([x, z]) => ({ x, z, a: 0, y: KERB_H })));

  // Wintermorgen glowing globes + warm additive ground pools (noClay so Verkehrskarte clay mode stays crisp)
  const glowGroup = new THREE.Group();
  glowGroup.visible = false;
  const M = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();

  const globeMat = new THREE.MeshBasicMaterial({ color: 0xffdc96, toneMapped: false, transparent: true, opacity: 0.96 });
  const globes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.225, 10, 8), globeMat, coords.length);
  globes.userData.noClay = true;
  coords.forEach(([x, z], i) => globes.setMatrixAt(i, M.compose(p.set(x, KERB_H + 4.52, z), q.identity(), s.set(1, 1, 1))));
  globes.computeBoundingSphere();
  glowGroup.add(globes);

  const poolMat = new THREE.MeshBasicMaterial({
    map: softLightPoolTexture(),
    color: 0xffc872,
    transparent: true,
    opacity: 0.20,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), poolMat, coords.length);
  pools.userData.noClay = true;
  pools.renderOrder = 2;
  coords.forEach(([x, z], i) => pools.setMatrixAt(i, M.compose(p.set(x, KERB_H + 0.035, z), q.identity(), s.set(14.0, 1, 14.0))));
  pools.computeBoundingSphere();
  glowGroup.add(pools);
  group.add(glowGroup);

  return {
    group,
    setWinterStrength(v: number) {
      const on = v > 0.01;
      glowGroup.visible = on;
      if (on) {
        globeMat.opacity = Math.min(1, v * 0.92);
        poolMat.opacity = v * 0.20;
      }
    },
  };
}
