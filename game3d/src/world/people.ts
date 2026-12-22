// People with arms and legs that move when they walk. Adults, teenagers and school children with satchels. Clothes are
// generic; the kind of person is readable from size and satchel.

import * as THREE from "three";
import { random } from "./materials";
import { seasonUniform } from "./season";

type Seg = { g: THREE.BufferGeometry; k: number; tint: number; limb?: [number, number] }; // limb: [swing sign, pivot height]

function figure(h: number, parts: Seg[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const tint: number[] = [];
  const limb: number[] = [];
  const c = new THREE.Color();
  for (const p of parts) {
    const g = p.g.index ? p.g.toNonIndexed() : p.g;
    const a = g.getAttribute("position");
    const n = g.getAttribute("normal");
    c.setHex(p.k);
    for (let i = 0; i < a.count; i++) {
      pos.push(a.getX(i) * h, a.getY(i) * h, a.getZ(i) * h);
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      col.push(c.r, c.g, c.b);
      tint.push(p.tint);
      limb.push(p.limb?.[0] ?? 0, (p.limb?.[1] ?? 0) * h);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("tint", new THREE.Float32BufferAttribute(tint, 1));
  g.setAttribute("limb", new THREE.Float32BufferAttribute(limb, 2));
  return g;
}

const cap = (r: number, y0: number, y1: number, x = 0, z = 0) => new THREE.CapsuleGeometry(r, Math.max(0.01, y1 - y0 - 2 * r), 2, 7).translate(x, (y0 + y1) / 2, z);
const ball = (r: number, x: number, y: number, z = 0) => new THREE.SphereGeometry(r, 9, 7).translate(x, y, z);

/** proportions for body height 1 (walking direction +x); children have larger heads */
function person(
  h: number,
  head: number,
  satchel: number | null,
  trousers: number,
  hair: number,
  style: "plain" | "coat" | "cap" | "bun" = "plain",
): THREE.BufferGeometry {
  const neck = 1 - head * 2;
  const hip = 0.47;
  const parts: Seg[] = [
    { g: new THREE.CylinderGeometry(0.085, style === "coat" ? 0.125 : 0.1, neck - hip + (style === "coat" ? 0.12 : 0.02), 8).scale(0.78, 1, 1.12).translate(0, (neck + hip) / 2 - (style === "coat" ? 0.05 : 0), 0), k: 0xffffff, tint: 1 },
    { g: ball(0.09, 0, neck - 0.03).scale(0.8, 1, 1.2), k: 0xffffff, tint: 1 },
    // collar / hood roll at the neckline
    { g: new THREE.TorusGeometry(0.068, 0.022, 6, 10).rotateX(Math.PI / 2).translate(-0.008, neck - 0.015, 0), k: 0xd8d8d8, tint: 1 },
    { g: ball(head, 0.005, 1 - head), k: 0xe0b595, tint: 0 },
    { g: ball(head * 1.07, -0.016, 1 - head * 0.86).scale(1, 1, 1), k: hair, tint: 0 },
  ];
  if (style === "bun") {
    parts.push({ g: ball(head * 0.56, -head * 1.08, 1 - head * 0.72), k: hair, tint: 0 });
  } else if (style === "cap") {
    parts.push({ g: new THREE.CylinderGeometry(head * 1.06, head * 1.08, head * 0.45, 9).translate(0.005, 1 - head * 0.45, 0), k: 0x3b5878, tint: 0 });
    parts.push({ g: new THREE.BoxGeometry(head * 1.1, head * 0.14, head * 1.6).translate(head * 0.85, 1 - head * 0.62, 0), k: 0x2d445e, tint: 0 });
  }
  for (const s of [1, -1]) {
    parts.push({ g: cap(0.047, 0.03, hip + 0.04, 0, s * 0.05), k: trousers, tint: 0, limb: [s, hip] });
    parts.push({ g: new THREE.BoxGeometry(0.15, 0.045, 0.065).translate(0.03, 0.022, s * 0.05), k: 0x2d2a2a, tint: 0, limb: [s, hip] });
    parts.push({ g: cap(0.033, hip - 0.04, neck - 0.02, 0, s * 0.135), k: 0xf0f0f0, tint: 1, limb: [-s * 0.8, neck - 0.03] });
  }
  if (satchel !== null) {
    parts.push({ g: new THREE.BoxGeometry(0.13, 0.25, 0.23).translate(-0.14, neck - 0.14, 0), k: satchel, tint: 0 });
    // high-vis reflector strip on satchel back (tint=2 marks reflective accent in winter dawn)
    parts.push({ g: new THREE.BoxGeometry(0.025, 0.065, 0.21).translate(-0.21, neck - 0.16, 0), k: 0xf4f7c0, tint: 2 });
    // front shoulder straps
    for (const s of [1, -1]) {
      parts.push({ g: new THREE.BoxGeometry(0.14, 0.22, 0.024).translate(0.01, neck - 0.12, s * 0.078), k: satchel, tint: 0 });
    }
  }
  return figure(h, parts);
}

function walking(m: THREE.Material, colorPass = true): void {
  m.onBeforeCompile = (s) => {
    s.uniforms.uWinter = seasonUniform;
    const head = "#include <common>\nattribute float tint;\nattribute vec2 limb;\nattribute vec2 gait;\nvarying float vHiVis;";
    const move = `#include <begin_vertex>
vHiVis = step(1.5, tint);
if (limb.x != 0.0) { float a = limb.x * sin(gait.x) * 0.62 * gait.y; vec3 q = transformed - vec3(0.0, limb.y, 0.0);
  transformed.x = q.x * cos(a) - q.y * sin(a); transformed.y = limb.y + q.x * sin(a) + q.y * cos(a); }
transformed.y += abs(cos(gait.x)) * 0.035 * gait.y;`;
    s.vertexShader = s.vertexShader.replace("#include <common>", head).replace("#include <begin_vertex>", move);
    s.vertexShader = s.vertexShader.replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nvColor.rgb = color.rgb * mix(vec3(1.0), instanceColor.rgb, clamp(tint, 0.0, 1.0));\n#endif");
    if (colorPass) {
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vHiVis;\nuniform float uWinter;")
        .replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.92, 0.98, 0.22) * vHiVis * uWinter * 0.85;",
        );
    }
  };
}

const CLOTHES = {
  kid: [0xe6b422, 0xd9483b, 0x3c86c8, 0xe87fa0, 0x57a867, 0xf08a3c, 0x8e6cc0, 0x46b5b1],
  teen: [0x3d5a80, 0x5b7f5f, 0x8a4f5d, 0x30353c, 0xb9c0c7, 0xc98b3f],
  adult: [0x39475c, 0x6c5b4d, 0x7a8894, 0x8d3f3b, 0x40503f, 0xc6b79c, 0x2b2e33],
};
const MAX = 700;

interface Look {
  mesh: THREE.InstancedMesh;
  gait: THREE.InstancedBufferAttribute;
  n: number;
  colours: number[];
}

export class PeopleLayer {
  private looks: Look[][];
  private allLooks: Look[];
  private gaits = new Map<number, { x: number; z: number; ph: number; amp: number }>();
  private m = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private y = new THREE.Vector3(0, 1, 0);
  private c = new THREE.Color();

  constructor(parent: THREE.Object3D) {
    const make = (g: THREE.BufferGeometry, colours: number[]): Look => {
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
      walking(mat, true);
      const mesh = new THREE.InstancedMesh(g, mat, MAX);
      const gait = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
      gait.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute("gait", gait);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, this.c.setHex(0xffffff));
      mesh.frustumCulled = false;
      mesh.castShadow = false; // pedestrians already render crisp ContactShadows under their feet
      mesh.count = 0;
      parent.add(mesh);
      return { mesh, gait, n: 0, colours };
    };
    this.looks = [
      [make(person(1.74, 0.072, null, 0x3a3f4a, 0x4a3628, "plain"), CLOTHES.adult), make(person(1.66, 0.074, null, 0x6f6455, 0x8a6a48, "coat"), CLOTHES.adult), make(person(1.69, 0.073, null, 0x2f3640, 0x3b2c22, "bun"), CLOTHES.adult)],
      [make(person(1.24, 0.1, 0x2f6db0, 0x4b5f86, 0x6b4a30, "cap"), CLOTHES.kid), make(person(1.16, 0.104, 0xc2407a, 0x6a6f7a, 0xb08a52, "bun"), CLOTHES.kid), make(person(1.3, 0.097, 0x3d8f58, 0x3c4658, 0x3a2a20, "coat"), CLOTHES.kid)],
      [make(person(1.62, 0.08, 0x2c3038, 0x38435a, 0x4f3a2a, "plain"), CLOTHES.teen), make(person(1.55, 0.082, 0x6b4f3a, 0x50555c, 0x9a7a4c, "bun"), CLOTHES.teen)],
    ];
    this.allLooks = this.looks.flat();
  }

  begin(): void {
    for (let i = 0; i < this.allLooks.length; i++) this.allLooks[i].n = 0;
  }

  /** kind: 0 adult, 1 child, 2 teenager; y: height of the ground under the person */
  add(id: number, x: number, z: number, y: number, a: number, kind: number): void {
    let g = this.gaits.get(id);
    if (!g) this.gaits.set(id, (g = { x, z, ph: (id % 7) * 0.9, amp: 0 }));
    const d = Math.hypot(x - g.x, z - g.z);
    g.x = x;
    g.z = z;
    const set = this.looks[kind] ?? this.looks[0];
    const look = set[id % set.length];
    const size = kind === 1 ? 1.24 : 1.7;
    if (d < 3) g.ph += (d * Math.PI) / (size * 0.42);
    g.amp += ((d > 0.002 ? 1 : 0) - g.amp) * 0.2;
    if (look.n >= MAX) return;
    const i = look.n++;
    const rnd = random(id * 7919 + 3);
    const k = 0.94 + rnd() * 0.12;
    this.p.set(x, y, z);
    this.q.setFromAxisAngle(this.y, a);
    this.m.compose(this.p, this.q, this.s.setScalar(k));
    look.mesh.setMatrixAt(i, this.m);
    look.mesh.setColorAt(i, this.c.setHex(look.colours[Math.floor(rnd() * look.colours.length)]));
    look.gait.setXY(i, g.ph % 6.28318, g.amp);
  }

  end(): void {
    for (let i = 0; i < this.allLooks.length; i++) {
      const l = this.allLooks[i];
      l.mesh.count = l.n;
      l.mesh.instanceMatrix.needsUpdate = true;
      if (l.mesh.instanceColor) l.mesh.instanceColor.needsUpdate = true;
      l.gait.needsUpdate = true;
    }
    if (this.gaits.size > 4000) this.gaits.clear();
  }

  /** kind: 0 adult, 1 child, 2 teenager; y: height of the ground under the person */
  draw(items: { id: number; x: number; z: number; y: number; a: number; kind: number }[]): void {
    this.begin();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      this.add(it.id, it.x, it.z, it.y, it.a, it.kind);
    }
    this.end();
  }
}
