// Subtle lane tyre-track darkening and thermoplastic zebra-paint wear texture (1 draw call, purely visual).

import * as THREE from "three";
import type { NetworkJson } from "../engine/types";
import { canvasTexture, random } from "./materials";

let trackTex: THREE.CanvasTexture | null = null;
let wearTex: THREE.CanvasTexture | null = null;

function tyreTrackTexture(): THREE.CanvasTexture {
  if (trackTex) return trackTex;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 16;
  const x = c.getContext("2d")!;
  // two soft tyre-track bands across the lane width (u = 0..1)
  const band = (cx: number) => {
    const g = x.createLinearGradient(cx - 24, 0, cx + 24, 0);
    g.addColorStop(0, "rgba(22,24,27,0)");
    g.addColorStop(0.5, "rgba(22,24,27,0.17)");
    g.addColorStop(1, "rgba(22,24,27,0)");
    x.fillStyle = g;
    x.fillRect(cx - 24, 0, 48, 16);
  };
  band(36);
  band(92);
  trackTex = new THREE.CanvasTexture(c);
  trackTex.wrapS = THREE.ClampToEdgeWrapping;
  trackTex.wrapT = THREE.RepeatWrapping;
  return trackTex;
}

/** Thermoplastic road-marking paint with subtle tyre-scuff wear & asphalt aggregate peeking through. */
export function zebraWearTexture(): THREE.CanvasTexture {
  if (wearTex) return wearTex;
  wearTex = canvasTexture(256, 256, (c) => {
    const rnd = random(607);
    c.fillStyle = "#f2f1ec";
    c.fillRect(0, 0, 256, 256);
    // subtle grey tyre scuffs & aggregate specks
    for (let i = 0; i < 1600; i++) {
      const v = 90 + rnd() * 75;
      c.fillStyle = `rgba(${v},${v + 2},${v + 4},${0.06 + rnd() * 0.14})`;
      c.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 4, 1 + rnd() * 3);
    }
    // gentle darker wheel-pass bands across stripes
    for (const bx of [58, 198]) {
      const g = c.createLinearGradient(bx - 28, 0, bx + 28, 0);
      g.addColorStop(0, "rgba(70,74,78,0)");
      g.addColorStop(0.5, "rgba(70,74,78,0.15)");
      g.addColorStop(1, "rgba(70,74,78,0)");
      c.fillStyle = g;
      c.fillRect(bx - 28, 0, 56, 256);
    }
  });
  wearTex.repeat.set(0.35, 0.35);
  return wearTex;
}

const MOTOR_TRACK = 1 | 2 | 4; // passenger, truck, bus

/** Builds a single merged ribbon mesh of subtle wheel-path darkening along normal motor lanes near the junction. */
export function buildTyreTracks(
  net: NetworkJson,
  v3: (x: number, y: number, h?: number) => THREE.Vector3,
  origin: [number, number],
): THREE.Mesh | null {
  const pos: number[] = [];
  const uv: number[] = [];
  const Y = 0.004;

  for (const l of net.lanes) {
    if (l.k !== "n" || !(l.cls & MOTOR_TRACK) || l.sh.length < 4 || l.w < 2.2) continue;
    // keep near the visible study zone so distant lanes stay free
    const mid = Math.floor(l.sh.length / 4) * 2;
    if (Math.hypot(l.sh[mid] - origin[0], l.sh[mid + 1] - origin[1]) > 210) continue;
    const hw = Math.min(1.45, l.w * 0.44);
    let dist = 0;
    for (let i = 0; i + 3 < l.sh.length; i += 2) {
      const ax = l.sh[i];
      const ay = l.sh[i + 1];
      const bx = l.sh[i + 2];
      const by = l.sh[i + 3];
      const seg = Math.hypot(bx - ax, by - ay);
      if (seg < 0.25) continue;
      const nx = (-(by - ay) / seg) * hw;
      const ny = ((bx - ax) / seg) * hw;
      const aL = v3(ax + nx, ay + ny, Y);
      const aR = v3(ax - nx, ay - ny, Y);
      const bL = v3(bx + nx, by + ny, Y);
      const bR = v3(bx - nx, by - ny, Y);
      const v0 = dist * 0.2;
      const v1 = (dist + seg) * 0.2;
      pos.push(aL.x, aL.y, aL.z, bL.x, bL.y, bL.z, bR.x, bR.y, bR.z, aL.x, aL.y, aL.z, bR.x, bR.y, bR.z, aR.x, aR.y, aR.z);
      uv.push(0, v0, 0, v1, 1, v1, 0, v0, 1, v1, 1, v0);
      dist += seg;
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const m = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      map: tyreTrackTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  return m;
}
