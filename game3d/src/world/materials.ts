// Surfaces of the 3D view. Every texture is drawn here on a canvas: no image files, no third-party material.

import * as THREE from "three";
import { getSeason, seasonUniform, type Season } from "./season";
import type { Quality } from "./stage";

let matQuality: Quality = "high";
export function setMaterialQuality(q: Quality): void {
  if (matQuality === q) return;
  matQuality = q;
  cache.clear();
}
export function getMaterialQuality(): Quality {
  return matQuality;
}

/** small fixed random generator, so the page looks the same on every visit */
export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat = true): THREE.CanvasTexture {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  draw(el.getContext("2d")!);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** speckled base: n dots of slightly different brightness, drawn across the edges so the tile repeats */
function speckle(c: CanvasRenderingContext2D, size: number, base: string, n: number, spread: number, rMax: number, rnd: () => number): void {
  c.fillStyle = base;
  c.fillRect(0, 0, size, size);
  for (let i = 0; i < n; i++) {
    const v = rnd() < 0.5 ? 0 : 255;
    c.fillStyle = `rgba(${v},${v},${v},${rnd() * spread})`;
    const r = 0.4 + rnd() * rMax;
    const x = rnd() * size;
    const y = rnd() * size;
    for (const dx of [0, -size, size]) for (const dy of [0, -size, size]) {
      if (x + dx < -r || x + dx > size + r || y + dy < -r || y + dy > size + r) continue;
      c.beginPath();
      c.arc(x + dx, y + dy, r, 0, 7);
      c.fill();
    }
  }
}

/** metres one texture tile covers */
const TILE: Record<string, number> = { asphalt: 9, parking: 9, walk: 6, pave: 6, path: 7, yard: 5, plaza: 4, brick: 2.4, grass: 11, centre: 11, bed: 5, sport: 11, field: 14, gravel: 5, bike: 9, kerb: 2 };

function tile(kind: string): THREE.CanvasTexture {
  const S = 512;
  return canvasTexture(S, S, (c) => {
    const rnd = random(kind.length * 977 + kind.charCodeAt(0));
    switch (kind) {
      case "asphalt":
      case "parking":
      case "bike": {
        speckle(c, S, kind === "asphalt" ? "#5f6265" : kind === "parking" ? "#6d6e6e" : "#7c5a50", 9000, 0.13, 1.3, rnd);
        c.strokeStyle = "rgba(25,25,28,0.28)"; // tar-filled cracks
        c.lineWidth = 1.2;
        for (let i = 0; i < 4; i++) {
          let x = 60 + rnd() * 390;
          let y = 60 + rnd() * 300;
          c.beginPath();
          c.moveTo(x, y);
          for (let k = 0; k < 9; k++) c.lineTo((x += (rnd() - 0.5) * 30), (y += rnd() * 13));
          c.stroke();
        }
        break;
      }
      case "walk":
      case "pave":
      case "yard":
        speckle(c, S, kind === "yard" ? "#a39b8e" : "#9c9a95", 6000, 0.09, 1.4, rnd);
        c.strokeStyle = "rgba(60,58,54,0.22)";
        c.lineWidth = 1.6;
        for (const k of [0, 256]) c.strokeRect(k, 0, 256, 256), c.strokeRect(k, 256, 256, 256);
        break;
      case "plaza":
        c.fillStyle = "#8d867b";
        c.fillRect(0, 0, S, S);
        for (let j = 0; j < 8; j++) {
          for (let i = -1; i < 4; i++) {
            const v = 178 + rnd() * 26;
            c.fillStyle = `rgb(${v + 8},${v + 1},${v - 12})`;
            c.fillRect(i * 128 + (j % 2) * 64 + 1.5, j * 64 + 1.5, 125, 61);
          }
        }
        break;
      case "brick":
        c.fillStyle = "#6d4a3c";
        c.fillRect(0, 0, S, S);
        for (let j = 0; j < 16; j++) {
          for (let i = -1; i < 8; i++) {
            const v = rnd() * 34;
            c.fillStyle = `rgb(${158 + v},${88 + v * 0.7},${64 + v * 0.5})`;
            c.fillRect(i * 64 + (j % 2) * 32 + 1.5, j * 32 + 1.5, 61, 29);
          }
        }
        break;
      case "gravel":
      case "path":
        speckle(c, S, kind === "path" ? "#b3a68f" : "#aaa193", 9000, 0.14, 1.7, rnd);
        break;
      case "kerb":
        speckle(c, S, "#b9b6ae", 4000, 0.1, 1.4, rnd);
        c.fillStyle = "rgba(60,58,54,0.5)";
        c.fillRect(0, 0, S, 5);
        // granite kerbstone joints (every ~1 m along the 2 m tile) + subtle top bevel highlight
        c.fillStyle = "rgba(255,253,248,0.22)";
        c.fillRect(0, 5, S, 6);
        c.fillStyle = "rgba(52,50,46,0.42)";
        for (const x of [0, 256]) c.fillRect(x, 0, 4, S);
        // subtle bottom contact AO where kerb meets roadway
        {
          const ao = c.createLinearGradient(0, S, 0, S - 96);
          ao.addColorStop(0, "rgba(24,26,28,0.38)");
          ao.addColorStop(1, "rgba(24,26,28,0)");
          c.fillStyle = ao;
          c.fillRect(0, S - 96, S, 96);
        }
        break;
      default: {
        const base = kind === "field" ? "#94a05c" : kind === "bed" ? "#4e6b36" : kind === "sport" ? "#6c9a52" : "#6b8c45";
        speckle(c, S, base, 5000, 0.1, 2.2, rnd);
        for (let i = 0; i < 5200; i++) {
          const x = rnd() * S;
          const y = rnd() * S;
          const g = 110 + rnd() * 80;
          c.strokeStyle = `rgba(${g * 0.72},${g},${g * 0.42},0.35)`;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + (rnd() - 0.5) * 5, y - 3 - rnd() * 6);
          c.stroke();
        }
      }
    }
  });
}

/** slow brightness changes over many metres, so no texture repeats visibly, plus seasonal brownish-grey winter shift */
export function weathered(m: THREE.Material, amount: number, winterMode: "greenery" | "earth" | "hardscape" | "none" = "none"): void {
  const winterSnippet =
    winterMode === "greenery"
      ? `if (uWinter > 0.001) {
  float wLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  vec3 dryBrown = vec3(wLuma) * vec3(1.06, 0.95, 0.81);
  vec3 frostGrey = vec3(wLuma) * vec3(0.96, 0.97, 0.99);
  vec3 winterLawn = mix(dryBrown, frostGrey, smoothstep(0.45, 0.85, gn) * 0.48);
  diffuseColor.rgb = mix(diffuseColor.rgb, winterLawn, uWinter * 0.85);
}`
      : winterMode === "earth"
        ? `if (uWinter > 0.001) {
  float wLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  vec3 dampSoil = vec3(wLuma) * vec3(1.02, 0.91, 0.78);
  diffuseColor.rgb = mix(diffuseColor.rgb, dampSoil, uWinter * 0.88);
}`
        : winterMode === "hardscape"
          ? `if (uWinter > 0.001) {
  float wLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  vec3 coolGreyBrown = vec3(wLuma) * vec3(0.97, 0.95, 0.92);
  diffuseColor.rgb = mix(diffuseColor.rgb, coolGreyBrown, uWinter * 0.28);
}`
          : "";
  m.customProgramCacheKey = () => `weathered|${amount.toFixed(2)}|${winterMode}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uWinter = seasonUniform;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGround;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.0)).xz;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uWinter;
varying vec2 vGround;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y); }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
float gn = gNoise(vGround * 0.055) * 0.6 + gNoise(vGround * 0.21 + 7.0) * 0.4;
diffuseColor.rgb *= 1.0 + (gn - 0.5) * ${amount.toFixed(2)};
${winterSnippet}`,
      );
  };
}

const cache = new Map<string, THREE.MeshLambertMaterial | THREE.MeshStandardMaterial>();
const baseProps = new Map<string, { roughness: number; envMapIntensity: number }>();
const bumpCache = new Map<string, THREE.CanvasTexture>();

function applySurfaceSeason(kind: string, m: THREE.MeshLambertMaterial | THREE.MeshStandardMaterial, season: Season): void {
  const base = baseProps.get(kind);
  if (season === "summer") {
    m.color.setHex(0xffffff);
    if (m instanceof THREE.MeshStandardMaterial && base) {
      m.roughness = base.roughness;
      m.envMapIntensity = base.envMapIntensity;
    }
    return;
  }
  // Authentic Vienna December morning: damp darker asphalt with subtle wet sheen, muted frost-brown lawns
  if (kind === "asphalt" || kind === "parking") {
    m.color.setHex(0x7c848e);
    if (m instanceof THREE.MeshStandardMaterial) {
      m.roughness = 0.78;
      m.envMapIntensity = 0.35;
    }
  } else if (kind === "bike") {
    m.color.setHex(0x8a8284);
    if (m instanceof THREE.MeshStandardMaterial) {
      m.roughness = 0.80;
      m.envMapIntensity = 0.32;
    }
  } else if (kind === "plaza" || kind === "brick" || kind === "walk" || kind === "pave" || kind === "yard" || kind === "kerb") {
    m.color.setHex(kind === "brick" ? 0xb4aba8 : 0xd2d8df);
    if (m instanceof THREE.MeshStandardMaterial) {
      m.roughness = 0.82;
      m.envMapIntensity = 0.32;
    }
  } else if (kind === "grass" || kind === "centre" || kind === "sport") {
    m.color.setHex(0x8c8478);
  } else if (kind === "bed") {
    m.color.setHex(0x70675b);
  } else if (kind === "field" || kind === "gravel" || kind === "path") {
    m.color.setHex(0x9a948b);
  }
}

export function setMaterialsSeason(season: Season): void {
  for (const [kind, m] of cache) applySurfaceSeason(kind, m, season);
}

function dataTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  draw(el.getContext("2d")!);
  const t = new THREE.CanvasTexture(el);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function surfaceBump(kind: string): THREE.CanvasTexture | null {
  const key = kind === "asphalt" || kind === "parking" || kind === "bike" ? "asphalt"
    : kind === "plaza" ? "plaza"
    : kind === "brick" ? "brick"
    : kind === "walk" || kind === "pave" || kind === "yard" ? "pave"
    : kind === "kerb" ? "kerb"
    : null;
  if (!key) return null;
  let t = bumpCache.get(key);
  if (!t) {
    const S = 256;
    t = dataTexture(S, S, (c) => {
      const rnd = random(key.charCodeAt(0) * 131 + 19);
      if (key === "asphalt") {
        speckle(c, S, "#808080", 4500, 0.35, 1.2, rnd);
      } else if (key === "plaza") {
        c.fillStyle = "#b8b8b8";
        c.fillRect(0, 0, S, S);
        c.fillStyle = "#3a3a3a";
        for (let j = 0; j < 8; j++) {
          c.fillRect(0, j * 32, S, 2);
          for (let i = 0; i < 4; i++) c.fillRect(((i * 64 + (j % 2) * 32) % S), j * 32, 2, 32);
        }
      } else if (key === "brick") {
        c.fillStyle = "#c0c0c0";
        c.fillRect(0, 0, S, S);
        c.fillStyle = "#303030";
        for (let j = 0; j < 16; j++) {
          c.fillRect(0, j * 16, S, 2);
          for (let i = 0; i < 8; i++) c.fillRect(((i * 32 + (j % 2) * 16) % S), j * 16, 2, 16);
        }
      } else if (key === "pave") {
        speckle(c, S, "#9a9a9a", 1800, 0.16, 1.2, rnd);
        c.strokeStyle = "#484848";
        c.lineWidth = 2;
        for (const k of [0, 128]) c.strokeRect(k, 0, 128, 128), c.strokeRect(k, 128, 128, 128);
      } else {
        speckle(c, S, "#a6a6a6", 1600, 0.2, 1.2, rnd);
        c.fillStyle = "#383838";
        c.fillRect(0, 0, S, 4);
        for (const x of [0, 128]) c.fillRect(x, 0, 3, S);
      }
    });
    bumpCache.set(key, t);
  }
  return t;
}

export function surface(kind: string): THREE.MeshLambertMaterial | THREE.MeshStandardMaterial {
  let m = cache.get(kind);
  if (!m) {
    const map = tile(kind);
    const rep = 1 / (TILE[kind] ?? 6);
    map.repeat.setScalar(rep);
    const pbr = matQuality === "high" && (kind === "asphalt" || kind === "parking" || kind === "bike" || kind === "plaza" || kind === "brick" || kind === "walk" || kind === "pave" || kind === "yard" || kind === "kerb");
    if (pbr) {
      const bump = surfaceBump(kind)?.clone() ?? null;
      if (bump) {
        bump.repeat.setScalar(rep);
        bump.needsUpdate = true;
      }
      const roughness = kind === "asphalt" || kind === "parking" ? 0.82 : kind === "plaza" ? 0.78 : kind === "brick" ? 0.84 : 0.88;
      const bumpScale = kind === "plaza" || kind === "brick" ? 0.045 : kind === "kerb" ? 0.05 : 0.03;
      baseProps.set(kind, { roughness, envMapIntensity: 0.55 });
      m = new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale, roughness, metalness: 0.02, envMapIntensity: 0.55 });
    } else {
      m = new THREE.MeshLambertMaterial({ map });
    }
    const winterMode =
      kind === "grass" || kind === "centre" || kind === "sport"
        ? "greenery"
        : kind === "bed" || kind === "field"
          ? "earth"
          : "hardscape";
    weathered(m, kind === "grass" || kind === "field" ? 0.5 : kind === "asphalt" ? 0.3 : 0.2, winterMode);
    applySurfaceSeason(kind, m, getSeason());
    cache.set(kind, m);
  }
  return m;
}

/** vertex colours where only the parts marked in the attribute `tint` take the instance's own colour */
export function tinted(m: THREE.Material): void {
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float tint;")
      .replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nvColor.rgb = color.rgb * mix(vec3(1.0), instanceColor.rgb, tint);\n#endif");
  };
}
