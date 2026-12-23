// Trees from the city's register (position, height class, crown class, genus), drawn instanced. The crowns are tufts of
// leaf cards around a dark core; several crown shapes by genus. Shown in leaf (June) by choice.

import * as THREE from "three";
import { barkTexture, botanicalLeafTexture, setFoliageSeason, treePitTexture, winterBranchTexture, type LeafKind } from "./foliage";
import { KERB_H } from "./ground";
import { getMaterialQuality, random } from "./materials";
import { getSeason, seasonUniform, type Season } from "./season";

export interface TreeJson {
  x: number;
  y: number;
  h: number; // m
  d: number; // crown diameter, m
  s: string;
  hero?: number; // the one large tree of a design: never blanked out
}

interface Shape {
  base: number; // height of the crown's lower edge as a share of the tree height
  cards: number;
  size: number; // card size as a share of the crown radius
  tone: number[];
  leaf: LeafKind;
  needles?: boolean;
  profile: (t: number) => number; // crown radius (share) at relative crown height t
}

const ball = (t: number) => Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
const SHAPES: Record<string, Shape> = {
  round: { base: 0.26, cards: 70, size: 0.95, leaf: "broad", tone: [0x678f3c, 0x4f7836, 0x7c9c44, 0x5b8242, 0x88a44c], profile: (t) => ball(t * 0.92 + 0.06) },
  dense: { base: 0.22, cards: 84, size: 0.85, leaf: "broad", tone: [0x3f6b32, 0x365e2e, 0x4d7738, 0x2f542c], profile: (t) => Math.max(0.2, ball(t * 0.85 + 0.12)) },
  light: { base: 0.34, cards: 46, size: 0.85, leaf: "fine", tone: [0x92ad4d, 0x7d9e48, 0xa2b658, 0x6f9142], profile: (t) => ball(t) },
  oval: { base: 0.16, cards: 64, size: 0.95, leaf: "broad", tone: [0x547c38, 0x688f40, 0x476d34], profile: (t) => Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.08)) ** 0.7 },
  small: { base: 0.36, cards: 40, size: 0.95, leaf: "fine", tone: [0x7e9d4a, 0x82554a, 0x8ea652, 0x5f8240], profile: (t) => ball(t) },
  pine: { base: 0.42, cards: 56, size: 0.85, leaf: "needles", needles: true, tone: [0x3b5d3c, 0x466844, 0x335238], profile: (t) => ball(t * 0.8 + 0.2) },
  conifer: { base: 0.08, cards: 84, size: 0.8, leaf: "needles", needles: true, tone: [0x2e4e35, 0x395b3d, 0x284531], profile: (t) => 1.02 - t * 0.98 },
};

const uniforms = { uTime: { value: 0 }, uSun: { value: new THREE.Vector3(0.8, 0.4, 0.1) } };
export function setWind(t: number): void {
  uniforms.uTime.value = t;
}
export function setTreeSun(dir: THREE.Vector3): void {
  uniforms.uSun.value.copy(dir).normalize();
}

/** crown of one shape: radius 1, height from base to 1 (scaled per tree) */
function crown(s: Shape, seed: number, share: number): { cards: THREE.BufferGeometry; solid: THREE.BufferGeometry } {
  const rnd = random(seed);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const n = Math.round(s.cards * share);
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  const out = new THREE.Vector3();
  const tall = 2.1; // crown height in crown radii, typical
  for (let i = 0; i < n; i++) {
    const t = (i + rnd()) / n;
    const a = i * 2.39996 + rnd() * 0.6;
    const r = s.profile(t) * (0.5 + 0.42 * rnd());
    c.set(Math.cos(a) * r, t, Math.sin(a) * r);
    out.set(c.x, (t - 0.42) * 1.5, c.z).normalize();
    // the card faces outwards, tilted at random
    u.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(out).normalize();
    v.copy(out).cross(u).normalize();
    u.addScaledVector(out, (rnd() - 0.5) * 1.1).normalize();
    const k = s.size * (0.42 + 0.28 * rnd()) * (s.needles ? Math.max(0.5, s.profile(t)) : 1) / Math.sqrt(share);
    // Deep inner/underside crown shadow vs sunlit upper-outer foliage tips for sculptural tree volume
    const shade = 0.34 + 0.66 * Math.pow(Math.min(1, t * 1.15), 0.85) * (0.58 + 0.42 * Math.min(1, r * 1.35));
    for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      pos.push(c.x + (u.x * p + v.x * q) * k, s.base + (c.y + ((u.y * p + v.y * q) * k) / tall) * (1 - s.base), c.z + (u.z * p + v.z * q) * k);
      nor.push(out.x, out.y, out.z);
      uv.push((p + 1) / 2, (q + 1) / 2);
      col.push(shade, shade, shade);
    }
  }
  const cards = new THREE.BufferGeometry();
  cards.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  cards.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  cards.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  cards.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  // dark core, so the sky does not shine through the middle (1-subdiv icosahedron: 20 tris vs 80)
  const core = new THREE.IcosahedronGeometry(1, 1);
  const p = core.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + 1) / 2;
    const ring = Math.hypot(p.getX(i), p.getZ(i)) || 1;
    const wob = 0.6 + 0.12 * Math.sin(p.getX(i) * 7 + p.getZ(i) * 5 + p.getY(i) * 6);
    const r = s.profile(0.1 + t * 0.8) * wob;
    p.setXYZ(i, (p.getX(i) / ring) * Math.min(r, ring), s.base + (0.1 + t * 0.78) * (1 - s.base), (p.getZ(i) / ring) * Math.min(r, ring));
  }
  core.computeVertexNormals();
  return { cards, solid: core };
}

function trunk(): THREE.BufferGeometry {
  // flared root collar at ground + tapered main stem + 3 primary crown forks, with UVs for fissured bark
  const parts = [
    new THREE.CylinderGeometry(0.96, 1.38, 0.14, 7, 1, true).translate(0, 0.07, 0),
    new THREE.CylinderGeometry(0.55, 0.96, 0.86, 7, 1, true).translate(0, 0.57, 0),
  ];
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + 0.5;
    parts.push(new THREE.CylinderGeometry(0.16, 0.4, 0.55, 5, 1, true).translate(0, 0.27, 0).rotateZ(0.62).rotateY(a).translate(0, 0.72, 0));
  }
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  for (const g of parts.map((x) => (x.index ? x.toNonIndexed() : x))) {
    pos.push(...(g.getAttribute("position").array as Float32Array));
    nor.push(...(g.getAttribute("normal").array as Float32Array));
    uv.push(...(g.getAttribute("uv").array as Float32Array));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** per-tree fade: a tree that stands between the viewer and a crossing is left out, its shadow stays */
function fading(m: THREE.Material, sway: boolean, cards = false, translucent = false, winterDesat = 0.0): void {
  m.customProgramCacheKey = () => `tree-fade|${sway}|${cards}|${translucent}|${winterDesat.toFixed(2)}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = uniforms.uTime;
    s.uniforms.uSun = uniforms.uSun;
    s.uniforms.uWinter = seasonUniform;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nattribute float fade;\nvarying float vFade;\nuniform float uTime;${translucent ? "\nvarying vec3 vWorldPos;" : ""}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vFade = fade;
${sway ? "float ph = instanceMatrix[3].x * 0.3 + instanceMatrix[3].z * 0.2;\ntransformed.x += sin(uTime * 1.1 + ph + position.y * 3.0) * 0.018 * position.y;\ntransformed.z += cos(uTime * 0.9 + ph + position.x * 2.0) * 0.014 * position.y;" : ""}`,
      );
    if (translucent) {
      s.vertexShader = s.vertexShader.replace(
        "#include <worldpos_vertex>",
        "#include <worldpos_vertex>\nvWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;",
      );
    }
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying float vFade;\nuniform float uWinter;${translucent ? "\nuniform vec3 uSun;\nvarying vec3 vWorldPos;" : ""}`)
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
if (vFade < 0.99) { vec2 fp = mod(floor(gl_FragCoord.xy), 4.0); float th = mod(fp.x * 5.0 + fp.y * 7.0 + fp.x * fp.y * 3.0, 16.0) / 16.0; if (th + 0.02 >= vFade) discard; }`,
      );
    if (winterDesat > 0) {
      s.fragmentShader = s.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
if (uWinter > 0.001) {
  float wLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  vec3 wTone = vec3(wLuma) * vec3(1.05, 0.94, 0.82);
  diffuseColor.rgb = mix(diffuseColor.rgb, wTone, uWinter * ${winterDesat.toFixed(2)});
}`,
      );
    }
    // a card seen edge-on would show as a streak: it thins out instead
    if (cards)
      s.fragmentShader = s.fragmentShader.replace(
        "#include <alphatest_fragment>",
        "vec3 cn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));\ndiffuseColor.a *= smoothstep(0.12, 0.42, abs(dot(cn, normalize(vViewPosition))));\n#include <alphatest_fragment>",
      );
    // subtle backlit June-morning foliage translucency on high tier (greatly muted on bare winter branches)
    if (translucent) {
      s.fragmentShader = s.fragmentShader.replace(
        "#include <dithering_fragment>",
        `vec3 viewDirW = normalize(cameraPosition - vWorldPos);
float backLit = pow(max(dot(-viewDirW, normalize(uSun)), 0.0), 2.6);
gl_FragColor.rgb += diffuseColor.rgb * vec3(1.0, 0.90, 0.50) * backLit * 0.34 * (1.0 - uWinter * 0.90);
#include <dithering_fragment>`,
      );
    }
  };
}

let broadMat: THREE.MeshLambertMaterial | null = null;
let fineMat: THREE.MeshLambertMaterial | null = null;
let needleMat: THREE.MeshLambertMaterial | null = null;
let coreMat: THREE.MeshLambertMaterial | null = null;
let barkMat: THREE.MeshLambertMaterial | null = null;
let matTier: string | null = null;
const geoCache = new Map<string, { cards: THREE.BufferGeometry; solid: THREE.BufferGeometry }>();
const deciduousCores = new Set<THREE.InstancedMesh>();

function applyTreesSeason(season: Season): void {
  const winter = season === "winter";
  setFoliageSeason(season);
  if (broadMat) {
    if (typeof document !== "undefined") {
      broadMat.map = winter ? winterBranchTexture("broad") : botanicalLeafTexture("broad");
    }
    broadMat.alphaTest = winter ? 0.30 : 0.42;
    broadMat.color.setHex(winter ? 0x9b9085 : 0xffffff);
    broadMat.needsUpdate = true;
  }
  if (fineMat) {
    if (typeof document !== "undefined") {
      fineMat.map = winter ? winterBranchTexture("fine") : botanicalLeafTexture("fine");
    }
    fineMat.alphaTest = winter ? 0.28 : 0.40;
    fineMat.color.setHex(winter ? 0xa3988c : 0xffffff);
    fineMat.needsUpdate = true;
  }
  if (needleMat) {
    needleMat.color.setHex(winter ? 0x7b887e : 0xffffff);
  }
  if (coreMat) {
    coreMat.color.setHex(winter ? 0x5c665f : 0x8a8f80);
  }
  if (barkMat) {
    barkMat.color.setHex(winter ? 0xb5afa8 : 0xffffff);
  }
  for (const core of deciduousCores) core.visible = !winter;
}

export function setTreesSeason(season: Season): void {
  applyTreesSeason(season);
}

const LEAF_CARD_RADIUS_SQ = 220 * 220;

export class Trees {
  readonly group = new THREE.Group();
  private items: { x: number; z: number; h: number; r: number; keep: boolean; goal: number; now: number; sets: { fade: THREE.InstancedBufferAttribute; i: number }[] }[] = [];
  private ownedCores: THREE.InstancedMesh[] = [];

  /** share: 1 = all leaf cards, less on phones; onPaved: places ASSUMED street-tree pits on paved footpaths/plazas */
  constructor(list: TreeJson[], to: (x: number, y: number) => [number, number], share: number, onPaved?: (x: number, y: number) => boolean) {
    const high = getMaterialQuality() === "high";
    if (matTier !== (high ? "high" : "low")) {
      matTier = high ? "high" : "low";
      broadMat = new THREE.MeshLambertMaterial({ map: botanicalLeafTexture("broad"), alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true });
      fineMat = new THREE.MeshLambertMaterial({ map: botanicalLeafTexture("fine"), alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true });
      needleMat = new THREE.MeshLambertMaterial({ map: botanicalLeafTexture("needles"), alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true });
      coreMat = new THREE.MeshLambertMaterial({ color: 0x8a8f80 });
      barkMat = new THREE.MeshLambertMaterial({ map: barkTexture() });
      fading(broadMat, true, true, high, 0.92);
      fading(fineMat, true, true, high, 0.92);
      fading(needleMat, true, true, high, 0.48);
      fading(coreMat, false, false, false, 0.65);
      fading(barkMat, false, false, false, 0.35);
      applyTreesSeason(getSeason());
    }
    const leafFor = (k: LeafKind) => (k === "needles" ? needleMat! : k === "fine" ? fineMat! : broadMat!);
    const M = new THREE.Matrix4();
    const Q = new THREE.Quaternion();
    const P = new THREE.Vector3();
    const S = new THREE.Vector3();
    const Y = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    const tmpCol = new THREE.Color();
    const bark = trunk();
    const pits: [number, number, number][] = [];
    for (const [name, s] of Object.entries(SHAPES)) {
      const own = list.filter((t) => (SHAPES[t.s] ? t.s : "round") === name);
      if (!own.length) continue;
      const key = `${name}|${share}`;
      let g = geoCache.get(key);
      if (!g) geoCache.set(key, (g = crown(s, name.length * 31 + 7, share)));
      const lMat = leafFor(s.leaf);
      const make = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number, castShadow = true) => {
        const inst = new THREE.InstancedMesh(geo.clone(), mat, count);
        inst.castShadow = castShadow;
        inst.receiveShadow = mat !== broadMat && mat !== fineMat && mat !== needleMat;
        const fade = new THREE.InstancedBufferAttribute(new Float32Array(count).fill(1), 1);
        inst.geometry.setAttribute("fade", fade);
        this.group.add(inst);
        return { inst, fade };
      };
      // Only trees within 220 m of the junction get alpha-tested leaf cards; distant skyline trees keep solid core + trunk
      const coords = own.map((t) => to(t.x, t.y));
      let nearCount = 0;
      for (let i = 0; i < coords.length; i++) {
        const [x, z] = coords[i];
        if (x * x + z * z < LEAF_CARD_RADIUS_SQ) nearCount++;
      }
      const cards = nearCount > 0 ? make(g.cards, lMat, nearCount, false) : null;
      const core = make(g.solid, coreMat!, own.length, true);
      if (!s.needles) {
        deciduousCores.add(core.inst);
        this.ownedCores.push(core.inst);
        if (getSeason() === "winter") core.inst.visible = false;
      }
      const stem = make(bark, barkMat!, own.length, true);
      let ci = 0;
      own.forEach((t, i) => {
        const [x, z] = coords[i];
        const rnd = random(Math.round(t.x * 100) ^ Math.round(t.y * 7919));
        const turn = rnd() * 6.283;
        const r = t.d / 2;
        const isNear = x * x + z * z < LEAF_CARD_RADIUS_SQ;
        P.set(x, 0, z);
        Q.setFromAxisAngle(Y, turn);
        M.compose(P, Q, S.set(r, t.h, r));
        core.inst.setMatrixAt(i, M);
        const k = s.tone[Math.floor(rnd() * s.tone.length)];
        col.setHex(k).multiplyScalar(0.88 + rnd() * 0.26);
        const sets: { fade: THREE.InstancedBufferAttribute; i: number }[] = [
          { fade: core.fade, i },
          { fade: stem.fade, i },
        ];
        if (cards && isNear) {
          cards.inst.setMatrixAt(ci, M);
          cards.inst.setColorAt(ci, tmpCol.copy(col).multiplyScalar(1.22));
          sets.push({ fade: cards.fade, i: ci });
          ci++;
          core.inst.setColorAt(i, tmpCol.copy(col).multiplyScalar(0.44));
        } else {
          // Distant skyline tree without leaf cards: fuller core tint so it blends naturally with near trees
          core.inst.setColorAt(i, tmpCol.copy(col).multiplyScalar(0.82));
        }
        const thick = 0.06 + t.h * 0.014;
        M.compose(P, Q, S.set(thick, t.h * (s.base + (1 - s.base) * 0.4), thick));
        stem.inst.setMatrixAt(i, M);
        this.items.push({ x, z, h: t.h, r, keep: !!t.hero, goal: 1, now: 1, sets });
        if (onPaved && onPaved(t.x, t.y)) pits.push([x, z, Math.max(1.25, Math.min(1.85, thick * 7.5))]);
      });
      for (const q of cards ? [cards, core, stem] : [core, stem]) {
        q.inst.instanceMatrix.needsUpdate = true;
        q.inst.computeBoundingSphere();
      }
    }
    bark.dispose();
    if (pits.length) {
      const pitGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      const pitMat = new THREE.MeshLambertMaterial({ map: treePitTexture(), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const im = new THREE.InstancedMesh(pitGeo, pitMat, pits.length);
      pits.forEach(([x, z, sz], i) => {
        M.compose(P.set(x, KERB_H + 0.008, z), Q.identity(), S.set(sz, 1, sz));
        im.setMatrixAt(i, M);
      });
      im.receiveShadow = true;
      im.computeBoundingSphere();
      this.group.add(im);
    }
  }

  /** trees on the line from the viewer to one of these ground points are left out (their shadows stay) */
  clearSight(eye: THREE.Vector3, points: THREE.Vector3[]): void {
    for (const t of this.items) {
      if (t.keep) continue;
      let f = 1;
      for (const p of points) {
        const dx = p.x - eye.x;
        const dz = p.z - eye.z;
        const L2 = dx * dx + dz * dz || 1;
        const s = Math.max(0, Math.min(0.97, ((t.x - eye.x) * dx + (t.z - eye.z) * dz) / L2));
        const off = Math.hypot(eye.x + dx * s - t.x, eye.z + dz * s - t.z);
        const y = eye.y + (p.y - eye.y) * s;
        if (off < t.r + 1 && y < t.h + 1 && y > -1) f = 0;
      }
      t.goal = f;
    }
  }

  /** let trees appear and disappear within a quarter of a second */
  ease(seconds: number): void {
    const step = seconds / 0.25;
    for (const t of this.items) {
      if (t.now === t.goal) continue;
      t.now = t.goal > t.now ? Math.min(t.goal, t.now + step) : Math.max(t.goal, t.now - step);
      for (const q of t.sets) {
        q.fade.setX(q.i, t.now);
        q.fade.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    for (const core of this.ownedCores) deciduousCores.delete(core);
    this.ownedCores.length = 0;
    this.items.length = 0;
  }
}
