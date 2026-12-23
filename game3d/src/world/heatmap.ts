// Cities: Skylines-style zoom-out 5-seed SUMO traffic heatmap and architectural clay cross-fade.
// Below ~110 m camera height: full-color 3D scene. Between 110 m and 220 m: smooth cross-fade into pale clay + flow ribbons.

import * as THREE from "three";
import type { NetworkJson } from "../engine/types";

export interface HeatmapEdge {
  /** flow ratio in [0, 1]: 1.0 = free-flowing, <= 0.2 = congested */
  f: number;
  /** mean vehicle count traversing the edge in the window */
  n: number;
  /** mean extra delay per vehicle in seconds */
  d: number;
}

export interface HeatmapJson {
  seeds: number;
  window: [string, string];
  edges: Record<string, HeatmapEdge>;
}

export const HEATMAP_Y_START = 110;
export const HEATMAP_Y_END = 220;
export const QUIET_VOLUME_THRESHOLD = 5;
const MOTOR_MASK = 1 | 2 | 4 | 32; // passenger, truck, bus, custom1

/** Smoothstep alpha in [0, 1] from camera altitude (m): 0 below 110 m, 1 above 220 m. */
export function heatmapAlpha(cameraY: number): number {
  const t = Math.max(0, Math.min(1, (cameraY - HEATMAP_Y_START) / (HEATMAP_Y_END - HEATMAP_Y_START)));
  return t * t * (3 - 2 * t);
}

/** Validate and parse raw JSON into HeatmapJson, returning null if malformed. */
export function parseHeatmapJson(raw: unknown): HeatmapJson | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.seeds !== "number" || !Array.isArray(obj.window) || obj.window.length < 2) return null;
  if (!obj.edges || typeof obj.edges !== "object") return null;
  const edges: Record<string, HeatmapEdge> = {};
  for (const [id, v] of Object.entries(obj.edges as Record<string, unknown>)) {
    if (!v || typeof v !== "object") continue;
    const e = v as Record<string, unknown>;
    if (typeof e.f === "number" && typeof e.n === "number" && typeof e.d === "number") {
      edges[id] = { f: Math.max(0, Math.min(1, e.f)), n: Math.max(0, e.n), d: Math.max(0, e.d) };
    }
  }
  return { seeds: obj.seeds, window: [String(obj.window[0]), String(obj.window[1])], edges };
}

const STOPS: [number, [number, number, number]][] = [
  [0.2, [0.78, 0.14, 0.14]], // deep crimson red (#c72424)
  [0.35, [0.91, 0.49, 0.12]], // vivid orange (#e87d1f)
  [0.55, [0.92, 0.78, 0.20]], // amber / yellow-green (#ebc733)
  [0.8, [0.16, 0.69, 0.39]], // cool flowing green (#29b063)
];
const QUIET_RGB: [number, number, number] = [0.60, 0.69, 0.65]; // muted cool grey-green for quiet side lanes

/** Map flow ratio f in [0, 1] and vehicle count n to linear-ish sRGB [r, g, b] in [0, 1]. */
export function flowRgb(f: number, n: number): [number, number, number] {
  if (n < QUIET_VOLUME_THRESHOLD) return QUIET_RGB;
  const x = Math.max(0, Math.min(1, f));
  if (x <= STOPS[0][0]) return STOPS[0][1];
  for (let i = 1; i < STOPS.length; i++) {
    const [x0, c0] = STOPS[i - 1];
    const [x1, c1] = STOPS[i];
    if (x <= x1) {
      const t = (x - x0) / (x1 - x0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

const clayPatched = new WeakSet<THREE.Material>();

/** Patch materials under `root` to smoothly fade toward clean pale architectural clay via shared uniform `uClay`. */
export function applyClayFade(root: THREE.Object3D, uClay: { value: number }): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.userData.noClay) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || clayPatched.has(mat)) continue;
      if (!(mat instanceof THREE.MeshLambertMaterial || mat instanceof THREE.MeshStandardMaterial)) continue;
      clayPatched.add(mat);
      const prevCompile = mat.onBeforeCompile;
      const prevKey = mat.customProgramCacheKey?.bind(mat);
      mat.customProgramCacheKey = () => `${prevKey ? prevKey() : ""}|clay`;
      mat.onBeforeCompile = (shader, renderer) => {
        prevCompile?.call(mat, shader, renderer);
        shader.uniforms.uClay = uClay;
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform float uClay;")
          .replace(
            "#include <alphatest_fragment>",
            "if (uClay > 0.001) {\n  float cluma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));\n  vec3 clayCol = mix(vec3(0.76, 0.78, 0.79), vec3(0.93, 0.93, 0.91), clamp(cluma * 0.75 + 0.18, 0.0, 1.0));\n  diffuseColor.rgb = mix(diffuseColor.rgb, clayCol, uClay * 0.94);\n}\n#include <alphatest_fragment>",
          );
      };
      mat.needsUpdate = true;
    }
  });
}

interface EdgeSpan {
  edgeId: string;
  startVert: number;
  vertCount: number;
}

/** Merged ribbon mesh over all motor edges in network.json with dynamic vertex-color morphing. */
export class HeatmapLayer {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh;
  private mat: THREE.MeshBasicMaterial;
  private colorAttr: THREE.BufferAttribute;
  private spans: EdgeSpan[] = [];
  private currentColors = new Map<string, [number, number, number]>();
  private fromColors = new Map<string, [number, number, number]>();
  private targetColors = new Map<string, [number, number, number]>();
  private morphStart = 0;
  private morphDur = 300;
  private morphing = false;
  private hasData = false;
  private dataInfo: { seeds: number; window: [string, string] } | null = null;
  private tmpColor = new THREE.Color();

  constructor(net: NetworkJson, to: (x: number, y: number) => [number, number]) {
    const pos: number[] = [];
    const col: number[] = [];
    const Y = 0.28; // cleanly above road markings and kerbs when zoomed out

    for (const edge of net.edges) {
      const motorLanes = edge.lanes
        .map((i) => net.lanes[i])
        .filter((l) => l && l.k === "n" && (l.cls & MOTOR_MASK) !== 0 && l.sh.length >= 4);
      if (!motorLanes.length) continue;

      const startVert = pos.length / 3;
      for (const lane of motorLanes) {
        const sh = lane.sh;
        const nPts = sh.length / 2;
        const hw = Math.max(lane.w * 0.52, 1.85);
        const left: [number, number][] = [];
        const right: [number, number][] = [];
        for (let i = 0; i < nPts; i++) {
          const x = sh[2 * i];
          const y = sh[2 * i + 1];
          const i0 = Math.max(0, i - 1);
          const i1 = Math.min(nPts - 1, i + 1);
          let dx = sh[2 * i1] - sh[2 * i0];
          let dy = sh[2 * i1 + 1] - sh[2 * i0 + 1];
          const L = Math.hypot(dx, dy) || 1;
          dx /= L;
          dy /= L;
          const nx = -dy;
          const ny = dx;
          left.push(to(x + nx * hw, y + ny * hw));
          right.push(to(x - nx * hw, y - ny * hw));
        }
        for (let i = 0; i < nPts - 1; i++) {
          for (const [gx, gz] of [right[i], left[i], left[i + 1], right[i], left[i + 1], right[i + 1]]) {
            pos.push(gx, Y, gz);
            col.push(QUIET_RGB[0], QUIET_RGB[1], QUIET_RGB[2]);
          }
        }
      }
      const vertCount = pos.length / 3 - startVert;
      if (vertCount > 0) {
        this.spans.push({ edgeId: edge.id, startVert, vertCount });
        this.currentColors.set(edge.id, [...QUIET_RGB]);
        this.targetColors.set(edge.id, [...QUIET_RGB]);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    this.colorAttr = new THREE.Float32BufferAttribute(col, 3);
    this.colorAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("color", this.colorAttr);

    this.mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.userData.noClay = true;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    this.group.add(this.mesh);
  }

  get loaded(): boolean {
    return this.hasData;
  }

  get meta(): { seeds: number; window: [string, string] } | null {
    return this.dataInfo;
  }

  /** Snapshot current rendered edge colors so another scenario can smoothly morph from them. */
  snapshotColors(): Map<string, [number, number, number]> {
    const out = new Map<string, [number, number, number]>();
    for (const [id, c] of this.currentColors) out.set(id, [c[0], c[1], c[2]]);
    return out;
  }

  /** Apply verified 5-seed heatmap.json data, optionally morphing smoothly from a previous scenario's colors. */
  setData(data: HeatmapJson, morphFrom?: Map<string, [number, number, number]> | null): void {
    this.hasData = true;
    this.dataInfo = { seeds: data.seeds, window: data.window };
    this.targetColors.clear();
    for (const sp of this.spans) {
      const e = data.edges[sp.edgeId];
      this.targetColors.set(sp.edgeId, e ? flowRgb(e.f, e.n) : QUIET_RGB);
    }
    if (morphFrom && morphFrom.size > 0) {
      this.fromColors.clear();
      for (const sp of this.spans) {
        const prev = morphFrom.get(sp.edgeId) ?? this.targetColors.get(sp.edgeId) ?? QUIET_RGB;
        this.fromColors.set(sp.edgeId, [prev[0], prev[1], prev[2]]);
      }
      this.morphStart = performance.now();
      this.morphing = true;
      this.applyBlend(0);
    } else {
      this.morphing = false;
      this.applyBlend(1);
    }
  }

  /** Trigger a smooth 300 ms morph from another scenario's colors to this layer's already-loaded target colors. */
  morphFromColors(prev: Map<string, [number, number, number]>): void {
    if (!this.spans.length) return;
    this.fromColors.clear();
    for (const sp of this.spans) {
      const c = prev.get(sp.edgeId) ?? this.targetColors.get(sp.edgeId) ?? QUIET_RGB;
      this.fromColors.set(sp.edgeId, [c[0], c[1], c[2]]);
    }
    this.morphStart = performance.now();
    this.morphing = true;
    this.applyBlend(0);
  }

  /** Live fallback when heatmap.json is unavailable: approximate edge flow from active vehicles' positions & speeds. */
  setLiveFallback(edgeFlows: Map<string, { f: number; n: number }>): void {
    if (this.hasData) return;
    this.targetColors.clear();
    for (const sp of this.spans) {
      const e = edgeFlows.get(sp.edgeId);
      this.targetColors.set(sp.edgeId, e ? flowRgb(e.f, e.n) : QUIET_RGB);
    }
    this.morphing = false;
    this.applyBlend(1);
  }

  /** Update ribbon opacity and advance any active 300 ms scenario color morph. */
  update(alpha: number, now = performance.now()): void {
    this.mesh.visible = alpha > 0.005;
    if (!this.mesh.visible) return;
    this.mat.opacity = Math.min(0.92, alpha * 0.92);
    if (this.morphing) {
      const t = Math.min(1, (now - this.morphStart) / this.morphDur);
      const ease = t * t * (3 - 2 * t);
      this.applyBlend(ease);
      if (t >= 1) this.morphing = false;
    }
  }

  private applyBlend(t: number): void {
    const arr = this.colorAttr.array as Float32Array;
    for (const sp of this.spans) {
      const to = this.targetColors.get(sp.edgeId) ?? QUIET_RGB;
      const fr = this.fromColors.get(sp.edgeId) ?? to;
      const sr = fr[0] + (to[0] - fr[0]) * t;
      const sg = fr[1] + (to[1] - fr[1]) * t;
      const sb = fr[2] + (to[2] - fr[2]) * t;
      this.currentColors.set(sp.edgeId, [sr, sg, sb]);
      // Convert sRGB stop to linear for Three.js vertex colors
      this.tmpColor.setRGB(sr, sg, sb, THREE.SRGBColorSpace);
      const base = sp.startVert * 3;
      for (let i = 0; i < sp.vertCount; i++) {
        const o = base + i * 3;
        arr[o] = this.tmpColor.r;
        arr[o + 1] = this.tmpColor.g;
        arr[o + 2] = this.tmpColor.b;
      }
    }
    this.colorAttr.needsUpdate = true;
  }
}
