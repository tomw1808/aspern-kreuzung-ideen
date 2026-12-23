// Houses from the city map (outline and block height), with simplified roofs, window rows, plinths and plaster colours.

import * as THREE from "three";
import { facadeBumpTexture, facadeEmissiveTexture, facadeRoughnessTexture, facadeTexture, type FacadeStyle } from "./facades";
import { canvasTexture, getMaterialQuality, random } from "./materials";
import { getSeason } from "./season";

const facadeMats: { mat: THREE.MeshLambertMaterial | THREE.MeshStandardMaterial; strength: number }[] = [];

export function updateBuildingWindowGlow(winterAmount: number): void {
  for (const { mat, strength } of facadeMats) {
    mat.emissiveIntensity = winterAmount * strength;
  }
}

export interface CityJson {
  trees: { x: number; y: number; h: number; d: number; s: string }[];
  buildings: { r: number[][]; b: number[][]; h: number; k: string; roofed?: number }[];
  roofs: [number, number, number, number, number, number, number, string, string][];
  walls: [number[], number][];
  furniture: Record<string, [number, number, number][]>;
}

type To = (x: number, y: number) => [number, number];

const PLASTER = [0xf2e7cf, 0xe8d4a9, 0xf4efe4, 0xe5cfb0, 0xddd8cd, 0xeed0b2, 0xd8ddca, 0xe9dde0, 0xf2e1b6];
const ROOF = [0x7c4c3c, 0x9b543f, 0x6c5950, 0xa85d44, 0x565455, 0x884c3b];

function roofTexture(): THREE.Texture {
  return canvasTexture(512, 512, (c) => {
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, 512, 512);
    const rnd = random(23);
    for (let j = 0; j < 24; j++) {
      const rowH = 512 / 24;
      const y = j * rowH;
      for (let i = -1; i < 20; i++) {
        const w = 512 / 20;
        const x = i * w + (j % 2) * (w * 0.5);
        const v = 188 + rnd() * 64;
        const warm = (rnd() - 0.5) * 14;
        c.fillStyle = `rgb(${Math.min(255, v + warm)},${v},${Math.max(0, v - warm * 0.8)})`;
        c.fillRect(x + 0.8, y + 0.6, w - 1.6, rowH - 2.6);
      }
      // Crisp overlapping tile course shadow
      c.fillStyle = "rgba(18,14,12,0.42)";
      c.fillRect(0, y + rowH - 3.2, 512, 3.2);
    }
  });
}

function roofBumpTexture(): THREE.CanvasTexture {
  const el = document.createElement("canvas");
  el.width = el.height = 256;
  const c = el.getContext("2d")!;
  c.fillStyle = "#b0b0b0";
  c.fillRect(0, 0, 256, 256);
  const rowH = 256 / 24;
  for (let j = 0; j < 24; j++) {
    const y = j * rowH;
    c.fillStyle = "#303030";
    c.fillRect(0, y + rowH - 2, 256, 2);
    const w = 256 / 20;
    for (let i = 0; i < 20; i++) {
      c.fillStyle = "#585858";
      c.fillRect(i * w + (j % 2) * (w * 0.5), y, 1, rowH);
    }
  }
  const t = new THREE.CanvasTexture(el);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function gravelTexture(): THREE.Texture {
  return canvasTexture(256, 256, (c) => {
    const rnd = random(41);
    c.fillStyle = "#e9e6e0";
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5200; i++) {
      const v = 190 + rnd() * 65;
      c.fillStyle = `rgba(${v},${v},${v * 0.97},0.6)`;
      c.fillRect(rnd() * 256, rnd() * 256, 1.5, 1.5);
    }
  });
}

export class Batch {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];

  /** triangle or quad (counter-clockwise from outside) with one flat normal and optional ground/eave vertex AO */
  face(p: [number, number, number][], uv: [number, number][], k: THREE.Color, low = 1, topAo = 1): void {
    const a = new THREE.Vector3(...p[0]);
    const n = new THREE.Vector3(...p[1]).sub(a).cross(new THREE.Vector3(...p[2]).sub(a)).normalize();
    let maxY = -Infinity;
    for (const v of p) if (v[1] > maxY) maxY = v[1];
    for (const i of p.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) {
      this.pos.push(...p[i]);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(...uv[i]);
      const y = p[i][1];
      let f = y < 1.1 ? low + (1 - low) * Math.max(0, y / 1.1) : 1;
      if (topAo < 1 && maxY - y < 0.05) f *= topAo;
      this.col.push(k.r * f, k.g * f, k.b * f);
    }
  }

  mesh(m: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

export class Builder {
  readonly plain = new Batch();
  readonly altbau = new Batch();
  readonly siedlung = new Batch();
  readonly modern = new Batch();
  readonly shop = new Batch();
  readonly schoolWindows = new Batch();
  readonly tiles = new Batch();
  readonly glass = new Batch();
  readonly gravel = new Batch();

  /** wall from p to q (outside on the right-hand side seen from above, x east / z south), base..top */
  wall(p: [number, number], q: [number, number], base: number, top: number, k: THREE.Color, windows: FacadeStyle | null, shopGround = false, underEave = false): void {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L < 0.05 || top - base < 0.1) return;
    const eaveAo = underEave ? 0.80 : 0.94;
    const quad = (b: Batch, y0: number, y1: number, u: number, v: number, c: THREE.Color, topF = 1) =>
      b.face([[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]], [[0, 0], [u, 0], [u, v], [0, v]], c, 0.72, topF);
    if (shopGround && base < 0.1 && top > 6.2 && L >= 4.2 && windows && windows !== "school") {
      const shopH = 3.45;
      const shopBays = Math.max(1, Math.round(L / 4.2));
      quad(this.shop, 0, shopH, shopBays, 1, k, 0.95);
      const upperH = top - shopH;
      const storeys = Math.max(1, Math.round(upperH / 3.1));
      const bayW = windows === "modern" ? 3.6 : 2.9;
      const bays = Math.max(1, Math.round(L / bayW));
      const batch = windows === "altbau" ? this.altbau : windows === "modern" ? this.modern : this.siedlung;
      quad(batch, shopH, top, bays, storeys, k, eaveAo);
      return;
    }
    const storeys = Math.max(1, Math.round((top - base) / 3.1));
    const bayW = windows === "school" ? 3.4 : windows === "modern" ? 3.6 : 2.9;
    const bays = Math.max(1, Math.round(L / bayW));
    const plinth = base < 0.1 && windows ? (windows === "altbau" ? 0.62 : 0.45) : 0;
    if (plinth) quad(this.plain, 0, plinth, 1, 1, k.clone().multiplyScalar(0.64));
    if (windows && L >= 2 && top - base > 2.3) {
      const batch = windows === "school" ? this.schoolWindows : windows === "altbau" ? this.altbau : windows === "modern" ? this.modern : this.siedlung;
      quad(batch, base + plinth, top, bays, storeys, k, eaveAo);
    } else quad(this.plain, base + plinth, top, 1, 1, k, eaveAo);
  }

  flatTop(ring: THREE.Vector2[], holes: THREE.Vector2[][], y: number, k: THREE.Color, gravel = false): void {
    const all = [ring, ...holes].flat();
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(ring, holes)) {
      const [p, q, r] = [all[a], all[b], all[c]];
      const up = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) < 0;
      const t = up ? [p, q, r] : [p, r, q];
      (gravel ? this.gravel : this.plain).face(t.map((s) => [s.x, y, s.y]), t.map((s) => [s.x / 7, s.y / 7]), k);
    }
  }

  /** gable or hip roof over a rectangle: centre, direction, half length, half width, eaves height, rise */
  roof(cx: number, cz: number, ang: number, hl: number, hw: number, y: number, rise: number, hip: boolean, k: THREE.Color, wall: THREE.Color, over = 0.45): void {
    const ca = Math.cos(ang);
    const sa = -Math.sin(ang);
    const slope = rise / hw;
    const at = (u: number, v: number, h: number): [number, number, number] => [cx + ca * u - sa * v, h, cz + sa * u + ca * v];
    const A = hl + (hip ? over : over * 0.6);
    const B = hw + over;
    const e = y - over * slope;
    const top = y + rise;
    const r = hip ? Math.max(0, hl - hw) : A;
    const s = Math.hypot(B, top - e);
    const T = 2.4;
    const uvq = (a: number, b: number): [number, number][] => [[-a / T, 0], [a / T, 0], [b / T, s / T], [-b / T, s / T]];
    this.tiles.face([at(-A, B, e), at(A, B, e), at(r, 0, top), at(-r, 0, top)], uvq(A, r), k);
    this.tiles.face([at(A, -B, e), at(-A, -B, e), at(-r, 0, top), at(r, 0, top)], uvq(A, r), k);
    if (hip) {
      this.tiles.face([at(A, B, e), at(A, -B, e), at(r, 0, top)], [[-B / T, 0], [B / T, 0], [0, s / T]], k);
      this.tiles.face([at(-A, -B, e), at(-A, B, e), at(-r, 0, top)], [[-B / T, 0], [B / T, 0], [0, s / T]], k);
    } else {
      this.plain.face([at(hl, hw, y), at(hl, -hw, y), at(hl, 0, top - 0.05)], [[0, 0], [1, 0], [0, 1]], wall);
      this.plain.face([at(-hl, -hw, y), at(-hl, hw, y), at(-hl, 0, top - 0.05)], [[0, 0], [1, 0], [0, 1]], wall);
    }
    // underside of the eaves
    this.plain.face([at(-A, -B, e), at(A, -B, e), at(A, B, e), at(-A, B, e)], [[0, 0], [1, 0], [1, 1], [0, 1]], wall.clone().multiplyScalar(0.7));
  }

  build(group: THREE.Group): void {
    const base = { vertexColors: true } as const;
    const high = getMaterialQuality() === "high";
    const add = (b: Batch, m: THREE.Material) => b.pos.length && group.add(b.mesh(m));
    const winMat = (style: FacadeStyle, strength: number) => {
      const m = high
        ? new THREE.MeshStandardMaterial({
            ...base,
            map: facadeTexture(style),
            roughness: 1.0,
            roughnessMap: facadeRoughnessTexture(style),
            bumpMap: facadeBumpTexture(style),
            bumpScale: style === "altbau" || style === "shop" ? 0.045 : 0.032,
            metalness: 0.06,
            envMapIntensity: style === "shop" ? 1.15 : 0.95,
            emissive: new THREE.Color(0xffbd66),
            emissiveMap: facadeEmissiveTexture(style),
            emissiveIntensity: getSeason() === "winter" ? strength : 0,
          })
        : new THREE.MeshLambertMaterial({
            ...base,
            map: facadeTexture(style),
            emissive: new THREE.Color(0xffbd66),
            emissiveMap: facadeEmissiveTexture(style),
            emissiveIntensity: getSeason() === "winter" ? strength : 0,
          });
      facadeMats.push({ mat: m, strength });
      return m;
    };
    add(this.plain, new THREE.MeshLambertMaterial({ ...base, side: THREE.DoubleSide }));
    add(this.altbau, winMat("altbau", 0.72));
    add(this.siedlung, winMat("siedlung", 0.65));
    add(this.modern, winMat("modern", 0.68));
    add(this.shop, winMat("shop", 0.92));
    add(this.schoolWindows, winMat("school", 0.95));
    add(
      this.tiles,
      high
        ? new THREE.MeshStandardMaterial({ ...base, map: roofTexture(), bumpMap: roofBumpTexture(), bumpScale: 0.055, roughness: 0.78, metalness: 0.02, envMapIntensity: 0.55, side: THREE.DoubleSide })
        : new THREE.MeshLambertMaterial({ ...base, map: roofTexture(), side: THREE.DoubleSide }),
    );
    add(this.gravel, new THREE.MeshLambertMaterial({ ...base, map: gravelTexture(), side: THREE.DoubleSide }));
    add(this.glass, new THREE.MeshStandardMaterial({ ...base, roughness: 0.15, metalness: 0.4, side: THREE.DoubleSide }));
  }
}

/** rings of a block, outline so that the outside lies to the right of each edge p -> q */
export function rings(b: { r: number[][] }, to: To): THREE.Vector2[][] {
  return b.r.map((r) => {
    const out: THREE.Vector2[] = [];
    for (let i = 0; i < r.length; i += 2) out.push(new THREE.Vector2(...to(r[i], r[i + 1])));
    return out;
  });
}

function inRing(r: THREE.Vector2[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, k = r.length - 1; i < r.length; k = i++) {
    if (r[i].y > y !== r[k].y > y && x < ((r[k].x - r[i].x) * (y - r[i].y)) / (r[k].y - r[i].y) + r[i].x) c = !c;
  }
  return c;
}

export function buildBuildings(city: CityJson, to: To, skip: (x: number, y: number, kind: string, h: number) => boolean): THREE.Group {
  const group = new THREE.Group();
  const B = new Builder();
  const k = new THREE.Color();
  for (const b of city.buildings) {
    const key = Math.abs(Math.round(b.r[0][0] * 13 + b.r[0][1] * 7));
    let mx = 0;
    let my = 0;
    for (let i = 0; i < b.r[0].length; i += 2) {
      mx += (b.r[0][i] * 2) / b.r[0].length;
      my += (b.r[0][i + 1] * 2) / b.r[0].length;
    }
    if (skip(mx, my, b.k, b.h)) continue;
    const rs = rings(b, to);
    const blockHash = Math.abs(Math.round(mx / 17) * 31 + Math.round(my / 17) * 17);
    const tone = PLASTER[blockHash % PLASTER.length];
    k.setHex(b.k === "school" ? 0xddd8cc : b.k === "church" ? 0xe6e4de : b.k === "small" ? 0xb8ada0 : b.k === "canopy" ? 0xa9adae : b.k === "glass" ? 0xbfd3d8 : tone);
    if (b.k === "canopy") {
      B.flatTop(rs[0], rs.slice(1), b.h, k);
      B.flatTop(rs[0], rs.slice(1), b.h - 0.2, k);
      continue;
    }
    const houseStyle: FacadeStyle = b.roofed ? (blockHash % 3 === 0 ? "altbau" : "siedlung") : b.h > 11 ? "modern" : blockHash % 2 === 0 ? "siedlung" : "modern";
    const type: FacadeStyle | null = b.k === "school" ? "school" : b.k === "house" ? houseStyle : null;
    const villageCore = b.k === "house" && b.h >= 6.8 && Math.hypot(mx - 983, my - 606) < 155 && blockHash % 2 === 0;
    rs.forEach((r, ri) => {
      // outside of the outline: the area on the left of p -> q in (x, z) is inside if the ring runs clockwise there
      const flip = THREE.ShapeUtils.isClockWise(r) === (ri === 0);
      for (let i = 0; i < r.length; i++) {
        const p = r[i];
        const q = r[(i + 1) % r.length];
        const base = b.b[ri]?.[i] ?? 0;
        const [s, e] = flip ? [p, q] : [q, p];
        B.wall([s.x, s.y], [e.x, e.y], base, b.h, k, base < b.h - 2.4 ? type : null, villageCore && ri === 0, !!b.roofed);
      }
    });
    if (b.roofed) continue;
    const big = Math.abs(THREE.ShapeUtils.area(rs[0])) > 60 && b.h > 3.5;
    const edge = big ? 0.4 : 0;
    const roofTone = new THREE.Color([0xa9a39a, 0xb7afa2, 0x99999a][key % 3]);
    if (edge) {
      // inner side of the parapet and its light coping
      const cope = k.clone().lerp(new THREE.Color(0xffffff), 0.35);
      for (const r of rs) {
        const turn = THREE.ShapeUtils.isClockWise(r) === (r === rs[0]) ? 1 : -1;
        for (let i = 0; i < r.length; i++) {
          const p = r[i];
          const q = r[(i + 1) % r.length];
          const L = p.distanceTo(q);
          if (L < 0.3) continue;
          const nx = (-(q.y - p.y) / L) * 0.28 * turn;
          const nz = ((q.x - p.x) / L) * 0.28 * turn;
          const quad: [number, number, number][] = [[p.x, b.h, p.y], [q.x, b.h, q.y], [q.x + nx, b.h, q.y + nz], [p.x + nx, b.h, p.y + nz]];
          B.plain.face(quad, [[0, 0], [1, 0], [1, 1], [0, 1]], cope);
          B.plain.face([[p.x + nx, b.h, p.y + nz], [q.x + nx, b.h, q.y + nz], [q.x + nx, b.h - edge, q.y + nz], [p.x + nx, b.h - edge, p.y + nz]], [[0, 0], [1, 0], [1, 1], [0, 1]], k);
        }
      }
    }
    B.flatTop(rs[0], rs.slice(1), b.h - edge, roofTone, true);
    if (!big) continue;
    // a few vents and skylights
    const rnd = random(key + 3);
    const box = new THREE.Box2().setFromPoints(rs[0]);
    const n = Math.min(9, 2 + Math.floor(Math.abs(THREE.ShapeUtils.area(rs[0])) / 130));
    for (let t = 0, put = 0; t < 40 && put < n; t++) {
      const x = box.min.x + rnd() * (box.max.x - box.min.x);
      const z = box.min.y + rnd() * (box.max.y - box.min.y);
      const s = rnd() < 0.5 ? 0.35 : 0.7;
      if (![[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, c]) => inRing(rs[0], x + a * (s + 1), z + c * (s + 1)) && !rs.slice(1).some((h) => inRing(h, x + a, z + c)))) continue;
      put++;
      const y0 = b.h - edge;
      const y1 = y0 + (s < 0.5 ? 0.9 : 0.35);
      const c = new THREE.Color(s < 0.5 ? 0x8d9194 : 0xdfe6ea);
      const q: [number, number][] = [[x - s, z - s], [x - s, z + s], [x + s, z + s], [x + s, z - s]];
      for (let i = 0; i < 4; i++) B.wall(q[i], q[(i + 1) % 4], y0, y1, c, null);
      B.plain.face(q.map(([a, d]) => [a, y1, d]), [[0, 0], [1, 0], [1, 1], [0, 1]], s < 0.5 ? c : new THREE.Color(0x8fa9bb));
    }
  }
  const brickCol = new THREE.Color(0x9a5c4a);
  const capCol = new THREE.Color(0x6e6a65);
  const dormerWin = new THREE.Color(0x3a4858);
  for (const [x, y, ang, hl, hw, eave, rise, type, kind] of city.roofs) {
    if (skip(x, y, kind, eave)) continue;
    const [cx, cz] = to(x, y);
    const n = Math.abs(Math.round(x / 17) * 31 + Math.round(y / 17) * 17);
    const wallCol = new THREE.Color(kind === "school" ? 0xe9cf95 : PLASTER[n % PLASTER.length]);
    const roofCol = new THREE.Color(ROOF[n % ROOF.length]);
    B.roof(cx, cz, ang, hl, hw, eave, rise, type === "hip", roofCol, wallCol);
    // ASSUMED chimneys and occasional roof dormers on nearby pitched houses for Viennese skyline realism
    if (kind === "house" && Math.hypot(cx, cz) < 190 && hl > 4.2 && hw > 3.2) {
      const ca = Math.cos(ang);
      const sa = -Math.sin(ang);
      const at = (u: number, v: number): [number, number] => [cx + ca * u - sa * v, cz + sa * u + ca * v];
      const boxOnRoof = (u0: number, u1: number, v0: number, v1: number, y0: number, y1: number, col: THREE.Color, topCol = col) => {
        const c0 = at(u0, v0);
        const c1 = at(u1, v0);
        const c2 = at(u1, v1);
        const c3 = at(u0, v1);
        B.wall(c0, c1, y0, y1, col, null);
        B.wall(c1, c2, y0, y1, col, null);
        B.wall(c2, c3, y0, y1, col, null);
        B.wall(c3, c0, y0, y1, col, null);
        B.plain.face([[c0[0], y1, c0[1]], [c3[0], y1, c3[1]], [c2[0], y1, c2[1]], [c1[0], y1, c1[1]]], [[0, 0], [1, 0], [1, 1], [0, 1]], topCol);
      };
      // chimney near the ridge
      const cu = (n % 2 === 0 ? 0.35 : -0.35) * Math.max(0.5, hl - hw * 0.6);
      const cv = (n % 3 === 0 ? 0.85 : -0.85);
      const chBase = eave + rise * Math.max(0.25, 1 - Math.abs(cv) / hw) - 0.3;
      const chTop = eave + rise + 0.75;
      boxOnRoof(cu - 0.32, cu + 0.32, cv - 0.28, cv + 0.28, chBase, chTop, n % 2 ? brickCol : wallCol, capCol);
      // occasional attic dormer on wider roofs
      if (hl > 6.8 && hw > 4.2 && rise > 2.1 && n % 2 === 0) {
        const side = n % 4 === 0 ? 1 : -1;
        const dv = side * hw * 0.52;
        const dy0 = eave + rise * 0.34;
        const dy1 = Math.min(eave + rise - 0.25, dy0 + 1.35);
        if (dy1 > dy0 + 0.7) {
          boxOnRoof(-0.85, 0.85, dv - 0.7, dv + 0.7, dy0, dy1, wallCol, roofCol);
          const f0 = at(-0.55, dv + side * 0.72);
          const f1 = at(0.55, dv + side * 0.72);
          const [p, q] = side > 0 ? [f0, f1] : [f1, f0];
          B.wall(p, q, dy0 + 0.25, dy1 - 0.2, dormerWin, null);
        }
      }
    }
  }
  B.build(group);
  return group;
}

/** garden walls of one scenario: those that stand in the way of its network are left out */
export function buildWalls(city: CityJson, to: To, drop: Set<number>): THREE.Group {
  const group = new THREE.Group();
  const B = new Builder();
  const k = new THREE.Color();
  // heights ASSUMED (the map gives outlines only)
  city.walls.forEach(([r, solid], n) => {
    if (drop.has(n)) return;
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i < r.length; i += 2) pts.push(new THREE.Vector2(...to(r[i], r[i + 1])));
    const h = solid ? 1.5 : 1.0;
    k.setHex(solid ? 0xcfc6b5 : 0xa8a79f);
    const flip = THREE.ShapeUtils.isClockWise(pts);
    for (let i = 0; i < pts.length; i++) {
      const [s, e] = flip ? [pts[i], pts[(i + 1) % pts.length]] : [pts[(i + 1) % pts.length], pts[i]];
      B.wall([s.x, s.y], [e.x, e.y], 0, h, k, null);
    }
    B.flatTop(pts, [], h, k);
  });
  B.build(group);
  return group;
}
