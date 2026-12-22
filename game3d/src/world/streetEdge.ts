// Kerb-edge street details: instanced cast-iron stormwater drain gullies (ASSUMED positions spaced along kerbs near crossings/approaches).

import * as THREE from "three";
import type { NetworkJson } from "../engine/types";
import { canvasTexture } from "./materials";
import { buildCrossingChecker } from "./signalsLayout";
import { lies, type GroundJson } from "./ground";

let grateTex: THREE.CanvasTexture | null = null;

function gullyTexture(): THREE.CanvasTexture {
  if (grateTex) return grateTex;
  grateTex = canvasTexture(
    64,
    64,
    (c) => {
      c.fillStyle = "#3f4347";
      c.fillRect(0, 0, 64, 64);
      c.strokeStyle = "#5c6064";
      c.lineWidth = 4;
      c.strokeRect(2, 2, 60, 60);
      c.fillStyle = "#141618";
      for (let i = 0; i < 6; i++) {
        c.fillRect(8, 8 + i * 8.5, 21, 5);
        c.fillRect(35, 8 + i * 8.5, 21, 5);
      }
    },
    false,
  );
  return grateTex;
}

/** Instanced stormwater gullies inset along kerb edges within 140 m of the junction (1 draw call). */
export function buildStreetEdge(
  ground: GroundJson,
  net: NetworkJson,
  to: (x: number, y: number) => [number, number],
  origin: [number, number],
): THREE.Group {
  const g = new THREE.Group();
  const onRoad = lies(ground, ["asphalt"]);
  const onCross = buildCrossingChecker(net, 1.2, 1.2);
  const placed: [number, number, number][] = [];

  for (const rings of ground.surfaces.kerb ?? []) {
    const r = rings[0];
    let acc = 6; // start offset so gullies sit neatly along straights
    for (let i = 0; i < r.length; i += 2) {
      const ax = r[i];
      const ay = r[i + 1];
      const bx = r[(i + 2) % r.length];
      const by = r[(i + 3) % r.length];
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 0.8) continue;
      if (Math.hypot(ax - origin[0], ay - origin[1]) > 140) continue;
      const dx = (bx - ax) / L;
      const dy = (by - ay) / L;
      const nx = -dy;
      const ny = dx;
      for (let s = acc; s < L - 1.0; s += 19) {
        const mx = ax + dx * s;
        const my = ay + dy * s;
        // test which side of the kerb strip faces asphalt
        let gx = mx + nx * 0.34;
        let gy = my + ny * 0.34;
        if (!onRoad(gx, gy)) {
          gx = mx - nx * 0.34;
          gy = my - ny * 0.34;
          if (!onRoad(gx, gy)) continue;
        }
        if (onCross(gx, gy)) continue;
        if (placed.some(([px, py]) => Math.hypot(px - gx, py - gy) < 12)) continue;
        placed.push([gx, gy, Math.atan2(dy, dx)]);
      }
      acc = (acc + L) % 19;
    }
  }

  if (placed.length) {
    const geo = new THREE.PlaneGeometry(0.54, 0.34).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({
      map: gullyTexture(),
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const im = new THREE.InstancedMesh(geo, mat, placed.length);
    const M = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const sc = new THREE.Vector3(1, 1, 1);
    placed.forEach(([x, y, a], i) => {
      const [wx, wz] = to(x, y);
      im.setMatrixAt(i, M.compose(new THREE.Vector3(wx, 0.009, wz), q.setFromAxisAngle(yAxis, a), sc));
    });
    im.receiveShadow = true;
    im.computeBoundingSphere();
    g.add(im);
  }
  return g;
}
