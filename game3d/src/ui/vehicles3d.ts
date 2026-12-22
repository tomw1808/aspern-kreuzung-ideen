// Low-poly vehicle models for the 3D view, drawn as one InstancedMesh per body type.
//
// Cars come in seven body types with four colours each (28 looks); the engine fixes a look per vehicle at
// insertion (deterministic from its id, never the look of the vehicle ahead on its lane). Trucks are a cab plus a
// box, buses red and white with their line on a front and side sign, the 92A and the tram in sections with a
// visible joint. Generic shapes and colours only: no logos, brands or real models, and nothing orange.

import * as THREE from "three";
import { tinted } from "../world/materials";
import type { Quality } from "../world/stage";

type RGB = [number, number, number];

const GLASS: RGB = [0.11, 0.13, 0.16];
const TYRE: RGB = [0.055, 0.058, 0.065];
const ARCH: RGB = [0.09, 0.095, 0.105];
const TRIM: RGB = [0.22, 0.23, 0.25];
const WHITE: RGB = [1, 1, 1];
const RIM: RGB = [0.56, 0.58, 0.6];
const HUB: RGB = [0.24, 0.25, 0.27];
const LAMP: RGB = [0.96, 0.94, 0.86];
const TAIL: RGB = [0.64, 0.04, 0.03];
const PLATE: RGB = [0.92, 0.93, 0.91];

function rgb(hex: number): RGB {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

/** collects coloured hexahedra into one non-indexed geometry (flat shading, vertex colours) */
class GeoBuilder {
  private pos: number[] = [];
  private col: number[] = [];
  private nor: number[] = [];
  private tnt: number[] = [];

  /** any geometry in one colour; white parts take the vehicle's own colour */
  add(g0: THREE.BufferGeometry, k: RGB): void {
    const g = g0.index ? g0.toNonIndexed() : g0;
    const a = g.getAttribute("position");
    const n = g.getAttribute("normal");
    for (let i = 0; i < a.count; i++) {
      this.pos.push(a.getX(i), a.getY(i), a.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.col.push(k[0], k[1], k[2]);
      this.tnt.push(k === WHITE ? 1 : 0);
    }
  }

  /** 8 corners: bottom 0..3 then top 4..7, each ring in the order (x0,z0) (x1,z0) (x1,z1) (x0,z1) */
  hexa(c: [number, number, number][], k: RGB): void {
    const faces = [
      [0, 1, 2, 3],
      [7, 6, 5, 4],
      [0, 4, 5, 1],
      [1, 5, 6, 2],
      [2, 6, 7, 3],
      [3, 7, 4, 0],
    ];
    for (const [a, b, d, e] of faces) {
      const n = new THREE.Vector3(...c[b]).sub(new THREE.Vector3(...c[a])).cross(new THREE.Vector3(...c[d]).sub(new THREE.Vector3(...c[a]))).normalize();
      const mid = [0, 1, 2].map((q) => (c[a][q] + c[b][q] + c[d][q] + c[e][q]) / 4);
      const all = [0, 1, 2].map((q) => c.reduce((s, p) => s + p[q], 0) / 8);
      // normals point away from the middle of the box, whatever the corner order
      const out = n.x * (mid[0] - all[0]) + n.y * (mid[1] - all[1]) + n.z * (mid[2] - all[2]) >= 0;
      if (!out) n.negate();
      for (const i of out ? [a, b, d, a, d, e] : [a, d, b, a, e, d]) {
        this.pos.push(c[i][0], c[i][1], c[i][2]);
        this.nor.push(n.x, n.y, n.z);
        this.col.push(k[0], k[1], k[2]);
        this.tnt.push(k === WHITE ? 1 : 0);
      }
    }
  }

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, k: RGB): void {
    this.frustum(x0, x1, x0, x1, y0, y1, z1 - z0, z1 - z0, k, (z0 + z1) / 2);
  }

  /** bottom rectangle x0..x1 (width wb) at y0, top rectangle xt0..xt1 (width wt) at y1 */
  frustum(x0: number, x1: number, xt0: number, xt1: number, y0: number, y1: number, wb: number, wt: number, k: RGB, zc = 0): void {
    const b = wb / 2;
    const t = wt / 2;
    this.hexa(
      [
        [x0, y0, zc - b],
        [x1, y0, zc - b],
        [x1, y0, zc + b],
        [x0, y0, zc + b],
        [xt0, y1, zc - t],
        [xt1, y1, zc - t],
        [xt1, y1, zc + t],
        [xt0, y1, zc + t],
      ],
      k,
    );
  }

  wheels(xs: number[], w: number, r: number): void {
    for (const x of xs) {
      for (const s of [-1, 1]) {
        const z = s * (w / 2 - 0.11);
        this.add(new THREE.CylinderGeometry(r * 1.16, r * 1.16, 0.18, 12).rotateX(Math.PI / 2).translate(x, r * 1.04, s * (w / 2 - 0.14)), ARCH);
        this.add(new THREE.CylinderGeometry(r, r, 0.24, 14).rotateX(Math.PI / 2).translate(x, r, z), TYRE);
        this.add(new THREE.CylinderGeometry(r * 0.62, r * 0.62, 0.26, 10).rotateX(Math.PI / 2).translate(x, r, z), RIM);
        this.add(new THREE.CylinderGeometry(r * 0.22, r * 0.22, 0.275, 8).rotateX(Math.PI / 2).translate(x, r, z), HUB);
      }
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("tint", new THREE.Float32BufferAttribute(this.tnt, 1));
    return g;
  }
}

interface CarSpec {
  name: string;
  L: number;
  W: number;
  body: [number, number]; // bottom and top of the body (m)
  roof: number;
  cab: [number, number, number, number]; // glass: rear and front x at the bottom, rear and front x at the top
  kind?: "van" | "pickup";
  colours: number[]; // four per body type, a different set for each
}

/** seven body types, four colours each: 28 looks (look = type * 4 + colour) */
export const CAR_TYPES: CarSpec[] = [
  { name: "Kleinwagen", L: 3.7, W: 1.68, body: [0.32, 0.9], roof: 1.5, cab: [-1.75, 0.55, -1.62, -0.05], colours: [0xb3261e, 0xdcdcd6, 0x4f86bd, 0xd2a63c] },
  { name: "Kompakt", L: 4.25, W: 1.78, body: [0.32, 0.92], roof: 1.47, cab: [-2.0, 0.65, -1.8, -0.05], colours: [0x3c4046, 0x2450a0, 0xd8d8d2, 0x1b1c1f] },
  { name: "Limousine", L: 4.75, W: 1.82, body: [0.3, 0.88], roof: 1.43, cab: [-1.3, 0.85, -0.85, 0.2], colours: [0x1b1c1f, 0x8d9196, 0x1d2f55, 0x7a1f24] },
  { name: "Kombi", L: 4.8, W: 1.82, body: [0.3, 0.9], roof: 1.48, cab: [-2.3, 0.85, -2.25, 0.2], colours: [0x5f6469, 0x2e5a3c, 0xd8d8d2, 0x9a8a68] },
  { name: "SUV", L: 4.65, W: 1.92, body: [0.42, 1.05], roof: 1.75, cab: [-2.2, 0.7, -2.1, 0.1], colours: [0x16171a, 0x9c2b22, 0x3f444a, 0x1f6475] },
  { name: "Kleinbus", L: 4.95, W: 1.95, body: [0.35, 1.0], roof: 1.98, cab: [0.55, 1.75, 0.55, 1.15], kind: "van", colours: [0xdededa, 0x7f8489, 0x23406e, 0x4f7a4a] },
  { name: "Pick-up", L: 5.25, W: 1.9, body: [0.42, 1.05], roof: 1.82, cab: [-0.55, 1.0, -0.45, 0.35], kind: "pickup", colours: [0x202124, 0xd4d4ce, 0x41627f, 0x6b7064] },
];

/** side profile (x forward, y up) drawn out over the width with rounded edges */
function slab(profile: [number, number][], width: number, round: number): THREE.BufferGeometry {
  const s = new THREE.Shape(profile.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width - 2 * round, bevelEnabled: true, bevelThickness: round, bevelSize: round, bevelOffset: -round, bevelSegments: 2, curveSegments: 4 });
  return g.translate(0, 0, -(width - 2 * round) / 2);
}

function carGeometry(s: CarSpec): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const h = s.L / 2;
  const w = s.W;
  const [y0, y1] = s.body;
  const [rb, fb, rt, ft] = s.cab;
  g.wheels([-(h - 0.8), h - 0.82], w, s.kind || s.roof > 1.7 ? 0.35 : 0.32);
  const boxy = s.kind === "van" || s.kind === "pickup";
  g.add(slab([[-h + 0.04, y0], [h - 0.08, y0], [h, y0 + 0.22], [h - 0.05, y1 - 0.2], [h - 0.28, y1 - 0.08], [fb + 0.05, y1 + 0.02], [Math.max(rb - 0.02, -h + 0.06), y1 + 0.02], [-h + 0.02, y1 - (boxy ? 0 : 0.06)], [-h, y0 + 0.25]], w, 0.07), WHITE);
  g.box(-h + 0.5, h - 0.5, y0 - 0.1, y0 + 0.04, -w / 2 + 0.12, w / 2 - 0.12, TRIM); // floor
  g.box(h - 0.07, h + 0.015, y0 + 0.02, y0 + 0.2, -w / 2 + 0.14, w / 2 - 0.14, TRIM); // bumpers
  g.box(-h - 0.015, -h + 0.07, y0 + 0.02, y0 + 0.2, -w / 2 + 0.14, w / 2 - 0.14, TRIM);
  // front grille recess and generic blank registration plates (no text/brands)
  g.box(h - 0.06, h + 0.018, y0 + 0.24, y1 - 0.2, -w * 0.26, w * 0.26, ARCH);
  g.box(h - 0.01, h + 0.024, y0 + 0.07, y0 + 0.18, -0.24, 0.24, PLATE);
  g.box(-h - 0.024, -h + 0.01, y0 + 0.09, y0 + 0.2, -0.24, 0.24, PLATE);
  for (const z of [-1, 1]) {
    g.box(h - 0.16, h + 0.005, y1 - 0.3, y1 - 0.15, z * (w / 2 - 0.3) - 0.17, z * (w / 2 - 0.3) + 0.17, LAMP);
    g.box(-h - 0.01, -h + 0.1, y1 - 0.28, y1 - 0.1, z * (w / 2 - 0.22) - 0.13, z * (w / 2 - 0.22) + 0.13, TAIL);
    g.box(fb - 0.32, fb - 0.2, y1 + 0.03, y1 + 0.14, z * (w / 2 + 0.05) - 0.07, z * (w / 2 + 0.05) + 0.07, TRIM); // mirrors
    g.box(-h + 1.15, h - 1.15, y0 + 0.02, y0 + 0.09, z * (w / 2 - 0.01) - 0.02, z * (w / 2 - 0.01) + 0.02, TRIM); // side sill skirt
  }
  if (s.kind === "van") {
    g.add(slab([[-h + 0.02, y1 - 0.05], [rb + 0.1, y1 - 0.05], [rb, s.roof], [-h + 0.12, s.roof]], w - 0.06, 0.08), WHITE);
    g.box(-h + 0.45, rb - 0.2, y1 + 0.3, s.roof - 0.25, -w / 2 + 0.015, w / 2 - 0.015, GLASS);
  }
  g.frustum(rb, fb, rt, ft, y1, s.roof - 0.06, w - 0.12, w - 0.36, GLASS);
  g.add(slab([[rt - 0.03, s.roof - 0.09], [ft + 0.06, s.roof - 0.09], [ft - 0.08, s.roof], [rt + 0.1, s.roof]], w - 0.32, 0.04), WHITE); // roof
  if (s.name === "Kombi" || s.name === "SUV") {
    for (const z of [-1, 1]) g.box(rt + 0.15, ft - 0.15, s.roof, s.roof + 0.05, z * (w / 2 - 0.26) - 0.02, z * (w / 2 - 0.26) + 0.02, TRIM); // roof rails
  }
  const mid = (rb + fb) / 2 - 0.1; // pillar between the side windows
  if (!s.kind) g.frustum(mid - 0.05, mid + 0.05, mid - 0.02, mid + 0.06, y1, s.roof - 0.06, w - 0.1, w - 0.34, WHITE);
  if (s.kind === "pickup") {
    g.box(-h + 0.1, rb, y1 + 0.02, y1 + 0.04, -w / 2 + 0.1, w / 2 - 0.1, TRIM); // bed
    for (const z of [-1, 1]) g.box(-h + 0.03, rb, y1, y1 + 0.3, z * (w / 2 - 0.07) - 0.05, z * (w / 2 - 0.07) + 0.05, WHITE);
    g.box(-h + 0.03, -h + 0.12, y1, y1 + 0.3, -w / 2 + 0.05, w / 2 - 0.05, WHITE);
  }
  return g.build();
}

export const TRUCK_LEN = 10;
/** cab colours per truck look (the box takes the matching pale colour) */
export const TRUCK_CAB = [0xf2f2f0, 0x2d5aa0, 0x2f5d3a, 0xbfc3c7, 0x50555b, 0x1d2f55];
export const TRUCK_BOX = [0xe9eaec, 0xdcdfe3, 0xf4f4f2, 0xcfd6dd, 0xe2e2df, 0xd5d9de];

function truckCab(): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const f = TRUCK_LEN / 2;
  g.wheels([f - 1.1], 2.45, 0.48);
  g.box(f - 2.4, f, 0.55, 2.9, -1.22, 1.22, WHITE);
  g.box(f - 0.04, f + 0.02, 1.55, 2.6, -1.1, 1.1, GLASS); // windscreen
  g.box(f - 1.35, f - 0.25, 1.65, 2.55, -1.23, 1.23, GLASS); // side windows
  g.box(f - 0.05, f + 0.05, 0.45, 0.8, -1.22, 1.22, TRIM); // bumper
  return g.build();
}

function truckBox(): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const f = TRUCK_LEN / 2;
  g.wheels([-f + 1.6, -f + 2.85], 2.45, 0.48);
  g.box(-f, f - 2.3, 0.55, 0.98, -1.0, 1.0, TRIM); // chassis
  g.box(-f, f - 2.48, 0.98, 3.6, -1.25, 1.25, WHITE);
  return g.build();
}

/** unit-length body (x from -0.5 to 0.5, scaled by the section length); heights and width in metres */
function coachGeometry(lower: number, upper: number, roof: number, height: number): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const lo = rgb(lower);
  const up = rgb(upper);
  const rf = rgb(roof);
  const w = 2.5;
  g.box(-0.5, 0.5, 0.32, 1.15, -w / 2, w / 2, lo);
  g.box(-0.5, 0.5, 0.26, 0.36, -w / 2 - 0.01, w / 2 + 0.01, TRIM); // lower rub rail & bumper skirt
  g.box(-0.5, 0.5, 1.15, height - 0.8, -w / 2, w / 2, GLASS);
  g.box(-0.5, 0.5, height - 0.8, height - 0.12, -w / 2, w / 2, up);
  g.box(-0.46, 0.46, height - 0.12, height, -w / 2 + 0.15, w / 2 - 0.15, rf);
  g.box(-0.24, 0.14, height, height + 0.16, -0.68, 0.68, TRIM); // roof HVAC equipment pod
  for (const x of [-0.3, -0.12, 0.06, 0.24]) g.box(x - 0.006, x + 0.006, 1.15, height - 0.8, -w / 2 - 0.012, w / 2 + 0.012, lo); // posts
  for (const x of [-0.2, 0.15, 0.42]) g.box(x - 0.05, x + 0.05, 0.42, height - 0.85, w / 2 - 0.02, w / 2 + 0.02, GLASS); // doors on the kerb side
  g.box(0.499, 0.502, 1.2, height - 0.5, -w / 2 + 0.12, w / 2 - 0.12, GLASS); // windscreen
  for (const z of [-0.9, 0.9]) {
    g.box(0.499, 0.503, 0.55, 0.75, z - 0.18, z + 0.18, LAMP);
    g.box(-0.503, -0.499, 0.7, 1.0, z - 0.14, z + 0.14, TAIL);
  }
  g.box(-0.36, -0.28, 0.02, 0.92, -w / 2 - 0.012, w / 2 + 0.012, TYRE);
  g.box(0.28, 0.36, 0.02, 0.92, -w / 2 - 0.012, w / 2 + 0.012, TYRE);
  return g.build();
}

/** a bicycle with its rider */
function bicycleGeometry(): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const tube = (x0: number, y0: number, x1: number, y1: number, r: number, k: RGB, z = 0) => {
    const L = Math.hypot(x1 - x0, y1 - y0);
    g.add(new THREE.CylinderGeometry(r, r, L, 6).rotateZ(Math.atan2(y1 - y0, x1 - x0) - Math.PI / 2).translate((x0 + x1) / 2, (y0 + y1) / 2, z), k);
  };
  for (const x of [-0.53, 0.53]) g.add(new THREE.TorusGeometry(0.32, 0.025, 5, 18).translate(x, 0.34, 0), TYRE);
  tube(-0.53, 0.34, -0.12, 0.34, 0.02, TRIM);
  tube(-0.12, 0.34, -0.25, 0.86, 0.022, TRIM);
  tube(-0.12, 0.34, 0.4, 0.82, 0.022, TRIM);
  tube(0.53, 0.34, 0.38, 1.02, 0.022, TRIM);
  tube(-0.22, 0.8, 0.39, 0.84, 0.022, TRIM);
  tube(-0.24, 0.92, 0.02, 1.42, 0.15, WHITE); // rider leaning forward
  for (const z of [-0.18, 0.18]) tube(0.02, 1.36, 0.38, 1.05, 0.045, WHITE, z);
  tube(-0.2, 0.92, 0.12, 0.72, 0.075, TRIM, 0.09);
  tube(0.12, 0.72, -0.05, 0.24, 0.055, TRIM, 0.09);
  tube(-0.2, 0.92, 0.1, 0.8, 0.075, TRIM, -0.09);
  tube(0.1, 0.8, 0.0, 0.42, 0.055, TRIM, -0.09);
  g.add(new THREE.SphereGeometry(0.115, 10, 8).translate(0.1, 1.6, 0), rgb(0xe0b595));
  g.add(new THREE.SphereGeometry(0.13, 10, 6, 0, 6.3, 0, 1.6).translate(0.09, 1.62, 0), rgb(0xd8dbe0));
  return g.build();
}

/** sign texture: white line number on black */
function signTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#111";
  x.fillRect(0, 0, 256, 64);
  x.fillStyle = "#fff";
  x.font = "bold 46px system-ui, sans-serif";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, 128, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** front sign and both side signs, relative to the vehicle's front (x = 0, body towards -x) */
function signGeometry(): THREE.BufferGeometry {
  const front = new THREE.PlaneGeometry(1.8, 0.45).rotateY(Math.PI / 2).translate(0.03, 2.6, 0);
  const right = new THREE.PlaneGeometry(1.5, 0.42).translate(-1.8, 2.6, 1.27);
  const left = new THREE.PlaneGeometry(1.5, 0.42).rotateY(Math.PI).translate(-1.8, 2.6, -1.27);
  const parts = [front, right, left].map((p) => p.toNonIndexed());
  const pos: number[] = [];
  const uv: number[] = [];
  for (const p of parts) {
    pos.push(...(p.getAttribute("position").array as Float32Array));
    uv.push(...(p.getAttribute("uv").array as Float32Array));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

function instanced(g: THREE.BufferGeometry, max: number, mat: THREE.Material, scene: THREE.Object3D): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(g, mat, max);
  m.count = 0;
  m.castShadow = true;
  m.frustumCulled = false;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const white = new THREE.Color(0xffffff);
  for (let i = 0; i < max; i++) m.setColorAt(i, white);
  scene.add(m);
  return m;
}

/** draws vehicles from (x, y, heading) per instance; the scene interpolates between frames */
export class VehicleLayer {
  private cars: THREE.InstancedMesh[];
  private truckCab: THREE.InstancedMesh;
  private truckBox: THREE.InstancedMesh;
  private bus: THREE.InstancedMesh;
  private tram: THREE.InstancedMesh;
  private joint: THREE.InstancedMesh;
  private bike: THREE.InstancedMesh;
  private signs: THREE.InstancedMesh[] = [];
  private signGeo = signGeometry();
  private n = new Map<THREE.InstancedMesh, number>();
  private all: THREE.InstancedMesh[] = [];
  private m = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  private yAxis = new THREE.Vector3(0, 1, 0);

  constructor(
    private scene: THREE.Object3D,
    quality: Quality = "high",
  ) {
    const mat = () => {
      const m =
        quality === "high"
          ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.16, envMapIntensity: 1.05, side: THREE.DoubleSide })
          : new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: 0x333333, side: THREE.DoubleSide });
      tinted(m);
      return m;
    };
    this.cars = CAR_TYPES.map((t) => instanced(carGeometry(t), 700, mat(), scene));
    this.truckCab = instanced(truckCab(), 200, mat(), scene);
    this.truckBox = instanced(truckBox(), 200, mat(), scene);
    this.bus = instanced(coachGeometry(0xe0101f, 0xe0101f, 0xf4f4f4, 3.05), 160, mat(), scene);
    this.tram = instanced(coachGeometry(0xe9e9e6, 0xe9e9e6, 0xa8acb0, 3.3), 80, mat(), scene);
    const jg = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.joint = instanced(jg, 80, new THREE.MeshLambertMaterial({ color: 0x2a2d31 }), scene);
    this.bike = instanced(bicycleGeometry(), 80, mat(), scene);
    this.all = [...this.cars, this.truckCab, this.truckBox, this.bus, this.tram, this.joint, this.bike];
  }

  setLines(lines: string[]): void {
    for (const s of this.signs) this.scene.remove(s);
    this.signs = lines.map((l) =>
      instanced(this.signGeo, 60, new THREE.MeshBasicMaterial({ map: signTexture(l), toneMapped: false, side: THREE.DoubleSide }), this.scene),
    );
    this.all = [...this.all.filter((m) => !this.signs.includes(m)), ...this.signs];
  }

  begin(): void {
    for (const m of this.all) this.n.set(m, 0);
  }

  private put(mesh: THREE.InstancedMesh, colour: number | null): boolean {
    const k = this.n.get(mesh) ?? 0;
    if (k >= mesh.instanceMatrix.count) return false;
    mesh.setMatrixAt(k, this.m);
    if (colour !== null) mesh.setColorAt(k, this.c.setHex(colour));
    this.n.set(mesh, k + 1);
    return true;
  }

  private place(x: number, z: number, a: number, sx: number, sy = 1, sz = 1): void {
    this.p.set(x, 0, z);
    this.q.setFromAxisAngle(this.yAxis, a);
    this.s.set(sx, sy, sz);
    this.m.compose(this.p, this.q, this.s);
  }

  /** a car: look = body type * 4 + colour */
  car(x: number, z: number, a: number, look: number, len: number): void {
    const t = Math.min(CAR_TYPES.length - 1, Math.floor(look / 4));
    const spec = CAR_TYPES[t];
    this.place(x, z, a, Math.min(1, (len + 0.6) / spec.L));
    this.put(this.cars[t], spec.colours[look % 4]);
  }

  truck(x: number, z: number, a: number, look: number, len: number): void {
    const k = look % TRUCK_CAB.length;
    this.place(x, z, a, len / TRUCK_LEN);
    this.put(this.truckCab, TRUCK_CAB[k]);
    this.put(this.truckBox, TRUCK_BOX[k]);
  }

  /** a bus body or bus section of the given length; with a line index, signs at its front */
  coach(x: number, z: number, a: number, len: number, tram: boolean, line: number): void {
    this.place(x, z, a, len);
    this.put(tram ? this.tram : this.bus, 0xffffff);
    if (line >= 0 && this.signs[line]) {
      // the signs hang at the front of the body: x and z are three.js ground coordinates
      this.p.set(x + Math.cos(a) * (len / 2), 0.02, z - Math.sin(a) * (len / 2));
      this.s.set(1, 1, 1);
      this.m.compose(this.p, this.q, this.s);
      this.put(this.signs[line], null);
    }
  }

  /** the bellows between two sections, centred at (x, z) */
  bellows(x: number, z: number, a: number, len: number, tram: boolean): void {
    this.place(x, z, a, len, tram ? 2.9 : 2.7, 2.3);
    this.p.y = 0.3;
    this.m.compose(this.p, this.q, this.s);
    this.put(this.joint, null);
  }

  bicycle(x: number, z: number, a: number): void {
    this.place(x, z, a, 1);
    this.put(this.bike, 0x38c172);
  }

  end(): void {
    for (const mesh of this.all) {
      mesh.count = this.n.get(mesh) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}

