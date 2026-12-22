// Procedural botanical foliage textures, bark texture, street tree pits (ASSUMED) and layered school hedges.

import * as THREE from "three";
import { KERB_H } from "./ground";
import { canvasTexture, random } from "./materials";

export type LeafKind = "broad" | "fine" | "needles";

const leafTexCache = new Map<LeafKind, THREE.Texture>();
let barkTex: THREE.Texture | null = null;
let pitTex: THREE.Texture | null = null;

/** 512x512 botanical twig & leaf-cluster alpha texture per canopy type. */
export function botanicalLeafTexture(kind: LeafKind): THREE.Texture {
  const cached = leafTexCache.get(kind);
  if (cached) return cached;
  const tex = canvasTexture(
    512,
    512,
    (c) => {
      c.clearRect(0, 0, 512, 512);
      const rnd = random(kind === "needles" ? 53 : kind === "fine" ? 37 : 19);
      // subtle dark twigs radiating from cluster centre
      c.strokeStyle = "rgba(58,48,36,0.65)";
      c.lineCap = "round";
      for (let t = 0; t < 16; t++) {
        const a = (t / 16) * 6.283 + (rnd() - 0.5) * 0.25;
        const len = 110 + rnd() * 90;
        c.lineWidth = 2.5 + rnd() * 2;
        c.beginPath();
        c.moveTo(256, 256);
        c.quadraticCurveTo(256 + Math.cos(a + 0.2) * len * 0.55, 256 + Math.sin(a + 0.2) * len * 0.55, 256 + Math.cos(a) * len, 256 + Math.sin(a) * len);
        c.stroke();
      }
      if (kind === "needles") {
        for (let i = 0; i < 1100; i++) {
          const a = rnd() * 6.283;
          const r = rnd() ** 0.7 * 234;
          const edge = r / 234;
          const v = 128 + edge * 55 + rnd() * 70;
          c.save();
          c.translate(256 + Math.cos(a) * r, 256 + Math.sin(a) * r);
          c.rotate(a + (rnd() - 0.5) * 1.1);
          c.fillStyle = `rgb(${v * 0.9},${v},${v * 0.85})`;
          c.beginPath();
          c.ellipse(0, 0, 22 + rnd() * 8, 2.6 + rnd() * 1.1, 0, 0, 7);
          c.fill();
          c.restore();
        }
      } else if (kind === "fine") {
        // airy pinnate / birch-like sprigs with sunlit tips
        for (let i = 0; i < 1300; i++) {
          const a = rnd() * 6.283;
          const r = rnd() ** 0.72 * 236;
          const edge = r / 236;
          const v = 148 + edge * 48 + rnd() * 58;
          const rx = 8 + rnd() * 5;
          const ry = 3.5 + rnd() * 2.2;
          c.save();
          c.translate(256 + Math.cos(a) * r, 256 + Math.sin(a) * r);
          c.rotate(rnd() * 6.283);
          c.fillStyle = `rgb(${Math.min(255, v * 0.96)},${Math.min(255, v)},${Math.min(255, v * 0.82)})`;
          c.beginPath();
          c.moveTo(-rx, 0);
          c.quadraticCurveTo(0, -ry, rx, 0);
          c.quadraticCurveTo(0, ry, -rx, 0);
          c.fill();
          c.restore();
        }
      } else {
        // broadleaf clusters (linden/maple/chestnut): pointed overlapping blades with central midrib
        for (let i = 0; i < 950; i++) {
          const a = rnd() * 6.283;
          const r = rnd() ** 0.74 * 236;
          const edge = r / 236;
          const v = 132 + edge * 52 + rnd() * 68;
          const rx = 13 + rnd() * 7;
          const ry = 7 + rnd() * 4;
          c.save();
          c.translate(256 + Math.cos(a) * r, 256 + Math.sin(a) * r);
          c.rotate(rnd() * 6.283);
          c.fillStyle = `rgb(${Math.min(255, v * 0.95)},${Math.min(255, v)},${Math.min(255, v * 0.86)})`;
          c.beginPath();
          c.moveTo(-rx, 0);
          c.bezierCurveTo(-rx * 0.3, -ry, rx * 0.45, -ry * 0.85, rx, 0);
          c.bezierCurveTo(rx * 0.45, ry * 0.85, -rx * 0.3, ry, -rx, 0);
          c.fill();
          if (i % 3 === 0) {
            c.strokeStyle = `rgba(${v * 0.7},${v * 0.76},${v * 0.62},0.45)`;
            c.lineWidth = 1;
            c.beginPath();
            c.moveTo(-rx * 0.8, 0);
            c.lineTo(rx * 0.75, 0);
            c.stroke();
          }
          c.restore();
        }
      }
    },
    false,
  );
  leafTexCache.set(kind, tex);
  return tex;
}

/** Vertical fissured bark texture for tree trunks. */
export function barkTexture(): THREE.Texture {
  if (barkTex) return barkTex;
  barkTex = canvasTexture(256, 256, (c) => {
    const rnd = random(83);
    c.fillStyle = "#6c5d4e";
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 320; i++) {
      const x = rnd() * 256;
      const y = rnd() * 256;
      const h = 24 + rnd() * 80;
      const w = 1.5 + rnd() * 4;
      const dark = rnd() < 0.55;
      c.fillStyle = dark ? `rgba(38,31,24,${0.25 + rnd() * 0.35})` : `rgba(138,128,112,${0.15 + rnd() * 0.22})`;
      c.fillRect(x, y, w, h);
      if (y + h > 256) c.fillRect(x, y - 256, w, h);
    }
  });
  barkTex.repeat.set(2, 3);
  return barkTex;
}

/** ASSUMED Viennese street-tree pit: granite border frame + dark soil/mulch + concentric iron grate ring. */
export function treePitTexture(): THREE.Texture {
  if (pitTex) return pitTex;
  pitTex = canvasTexture(
    128,
    128,
    (c) => {
      c.fillStyle = "#b5b0a4"; // granite surround
      c.fillRect(0, 0, 128, 128);
      c.strokeStyle = "#6a665e";
      c.lineWidth = 3;
      c.strokeRect(2, 2, 124, 124);
      // soil / bark mulch interior
      c.fillStyle = "#4d3d30";
      c.fillRect(14, 14, 100, 100);
      const rnd = random(91);
      for (let i = 0; i < 240; i++) {
        const v = 52 + rnd() * 44;
        c.fillStyle = `rgb(${v + 12},${v + 4},${v - 6})`;
        c.fillRect(16 + rnd() * 94, 16 + rnd() * 94, 2 + rnd() * 3, 2 + rnd() * 2);
      }
      // subtle dark-iron tree grate rings
      c.strokeStyle = "rgba(44,48,52,0.72)";
      c.lineWidth = 2.5;
      for (const r of [24, 38, 48]) {
        c.beginPath();
        c.arc(64, 64, r, 0, 7);
        c.stroke();
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * 6.283;
        c.beginPath();
        c.moveTo(64 + Math.cos(a) * 18, 64 + Math.sin(a) * 18);
        c.lineTo(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50);
        c.stroke();
      }
    },
    false,
  );
  return pitTex;
}

/** Layered foliage hedges (dark core + angled botanical leaf cards) replacing bare icosahedron bushes. */
export function buildLayeredHedges(
  bushes: [number, number, number, number][],
  to: (x: number, y: number) => [number, number],
): THREE.Group {
  const g = new THREE.Group();
  if (!bushes.length) return g;

  const corePos: number[] = [];
  const coreNor: number[] = [];
  const coreCol: number[] = [];
  const cardPos: number[] = [];
  const cardNor: number[] = [];
  const cardUv: number[] = [];
  const cardCol: number[] = [];

  const col = new THREE.Color();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const out = new THREE.Vector3();
  const tones = [0x4c6b34, 0x57763b, 0x43612f];

  bushes.forEach(([x, y, r, h], bi) => {
    const [gx, gz] = to(x, y);
    const rnd = random(500 + bi * 37);
    const baseHex = tones[bi % tones.length];

    // Inner dark shaded core so light doesn't bleed straight through the shrub
    const core = new THREE.IcosahedronGeometry(1, 1);
    const cg = core.index ? core.toNonIndexed() : core;
    const cp = cg.getAttribute("position");
    const cn = cg.getAttribute("normal");
    col.setHex(baseHex).multiplyScalar(0.55);
    for (let k = 0; k < cp.count; k++) {
      corePos.push(gx + cp.getX(k) * r * 0.68, KERB_H + (cp.getY(k) * 0.5 + 0.5) * h * 0.72, gz + cp.getZ(k) * r * 0.68);
      coreNor.push(cn.getX(k), cn.getY(k), cn.getZ(k));
      coreCol.push(col.r, col.g, col.b);
    }

    // Layered outer foliage cards
    const count = 26;
    for (let i = 0; i < count; i++) {
      const t = (i + rnd()) / count;
      const a = i * 2.39996 + rnd() * 0.5;
      const elev = 0.14 + t * 0.78;
      const ring = Math.sqrt(Math.max(0.12, 1 - (elev * 1.8 - 0.9) ** 2)) * (0.68 + 0.34 * rnd());
      const cx = gx + Math.cos(a) * r * ring;
      const cy = KERB_H + elev * h;
      const cz = gz + Math.sin(a) * r * ring;
      out.set(Math.cos(a) * ring, (elev - 0.35) * 1.4, Math.sin(a) * ring).normalize();
      u.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(out).normalize();
      v.copy(out).cross(u).normalize();
      const s = r * (0.44 + 0.22 * rnd());
      col.setHex(baseHex).multiplyScalar(0.85 + elev * 0.5 + rnd() * 0.14);
      for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
        cardPos.push(cx + (u.x * p + v.x * q) * s, cy + (u.y * p + v.y * q) * s * 0.85, cz + (u.z * p + v.z * q) * s);
        cardNor.push(out.x, out.y, out.z);
        cardUv.push((p + 1) / 2, (q + 1) / 2);
        cardCol.push(col.r, col.g, col.b);
      }
    }
  });

  const cg = new THREE.BufferGeometry();
  cg.setAttribute("position", new THREE.Float32BufferAttribute(corePos, 3));
  cg.setAttribute("normal", new THREE.Float32BufferAttribute(coreNor, 3));
  cg.setAttribute("color", new THREE.Float32BufferAttribute(coreCol, 3));
  const cm = new THREE.Mesh(cg, new THREE.MeshLambertMaterial({ vertexColors: true }));
  cm.castShadow = cm.receiveShadow = true;
  g.add(cm);

  const lg = new THREE.BufferGeometry();
  lg.setAttribute("position", new THREE.Float32BufferAttribute(cardPos, 3));
  lg.setAttribute("normal", new THREE.Float32BufferAttribute(cardNor, 3));
  lg.setAttribute("uv", new THREE.Float32BufferAttribute(cardUv, 2));
  lg.setAttribute("color", new THREE.Float32BufferAttribute(cardCol, 3));
  const lm = new THREE.Mesh(lg, new THREE.MeshLambertMaterial({ map: botanicalLeafTexture("broad"), alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true }));
  lm.castShadow = true;
  g.add(lm);

  return g;
}
