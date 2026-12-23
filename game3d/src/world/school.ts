// The primary school: two two-storey wings and between them a low front with arched windows.
// From the city map: every outline and height (the wings are 10.3 m and 8.7 m high, the middle 6.8 m).
// From the aerial photo: which parts have pitched and which have flat roofs, and the roof colours.
// ASSUMED: storeys drawn (two in the wings, one in the low parts), number and size of the windows, height of the ridges.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Batch, Builder, type CityJson } from "./buildings";
import { sign, text } from "./landmarks";
import { canvasTexture, random } from "./materials";
import { getSeason } from "./season";

const schoolGlowMats: { mat: THREE.MeshLambertMaterial | THREE.MeshStandardMaterial; strength: number }[] = [];

export function updateSchoolWindowGlow(winterAmount: number): void {
  for (const { mat, strength } of schoolGlowMats) {
    mat.emissiveIntensity = winterAmount * strength;
  }
}

const GLB_ANCHOR: [number, number] = [1000.0, 560.0];

type To = (x: number, y: number) => [number, number];
type P = [number, number];

/** blocks and roofs the general drawing of the city leaves out (historic school + misclassified Biberhaufenweg/Benjowskigasse modern school annex) */
export const isSchool = (x: number, y: number, kind: string): boolean =>
  (kind === "school" && x > 962 && x < 1046 && y > 520 && y < 592) ||
  (x > 957 && x < 986 && y > 486 && y < 534);

const STONE = 0xddd8cc;
const TRIM = 0xece8de;
const FRONT: P[] = [[991.1, 557.8], [1009.2, 569.0]]; // the middle's long side towards the junction

/** one bay, one storey: grooves in the plaster and a tall dark window, square or with a round arch */
function bay(arch: boolean): THREE.Texture {
  return canvasTexture(128, 128, (c) => {
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, 128, 128);
    const rnd = random(arch ? 17 : 13);
    for (let i = 0; i < 400; i++) {
      c.fillStyle = `rgba(100,95,85,${rnd() * 0.06})`;
      c.fillRect(rnd() * 128, rnd() * 128, 1 + rnd() * 8, 1 + rnd() * 3);
    }
    c.fillStyle = "rgba(70,66,58,0.28)";
    for (let y = 6; y < 128; y += 12) c.fillRect(0, y, 128, 1.4);
    const [x, y, w, h] = arch ? [26, 20, 76, 92] : [37, 34, 54, 66];
    const shape = (m: number) => {
      c.beginPath();
      if (arch) {
        c.moveTo(x - m, y + h + m * 0.5);
        c.lineTo(x - m, y + w / 2);
        c.arc(64, y + w / 2, w / 2 + m, Math.PI, 0);
        c.lineTo(x + w + m, y + h + m * 0.5);
      } else c.rect(x - m, y - m, w + 2 * m, h + 1.5 * m);
      c.closePath();
      c.fill();
    };
    c.fillStyle = "#efece4";
    shape(7);
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, "#272c31");
    g.addColorStop(0.6, "#4a545d");
    g.addColorStop(1, "#23282c");
    c.fillStyle = g;
    shape(0);
    c.fillStyle = "#3a2a1e"; // dark walnut frames
    c.fillRect(62, y, 4, h);
    c.fillRect(x, y + (arch ? w / 2 : h * 0.32), w, 4);
    c.fillStyle = "#b8b5ad";
    c.fillRect(x - 10, y + h + 4, w + 20, 5); // sill
  });
}

function bayEmissive(arch: boolean): THREE.Texture {
  return canvasTexture(128, 128, (c) => {
    c.fillStyle = "#000000";
    c.fillRect(0, 0, 128, 128);
    const [x, y, w, h] = arch ? [26, 20, 76, 92] : [37, 34, 54, 66];
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, "#ffe09a");
    g.addColorStop(1, "#e59f42");
    c.fillStyle = g;
    c.beginPath();
    if (arch) {
      c.moveTo(x, y + h);
      c.lineTo(x, y + w / 2);
      c.arc(64, y + w / 2, w / 2, Math.PI, 0);
      c.lineTo(x + w, y + h);
    } else c.rect(x, y, w, h);
    c.closePath();
    c.fill();
    c.fillStyle = "#000000";
    c.fillRect(62, y, 4, h);
    c.fillRect(x, y + (arch ? w / 2 : h * 0.32), w, 4);
  });
}

export function buildSchool(city: CityJson, to: To, onLoad?: (root: THREE.Object3D) => void): THREE.Group {
  const g = new THREE.Group();
  const fallback = new THREE.Group();
  const B = new Builder();
  const square = new Batch();
  const arched = new Batch();
  const stone = new THREE.Color(STONE);
  const trim = new THREE.Color(TRIM);
  const plinth = new THREE.Color(0xb8b5ad);

  const strip = (b: Batch, p: P, q: P, y0: number, y1: number, u: number, v: number, k: THREE.Color) =>
    b.face([[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]], [[0, 0], [u, 0], [u, v], [0, v]], k, 0.85);
  /** moulding along a wall: front, top and underside */
  const moulding = (p: P, q: P, y: number, h: number, out: number) => {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const [dx, dz] = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
    const move = (a: P, s: number): P => [a[0] - dz * out + dx * s, a[1] + dx * out + dz * s];
    const [a, b] = [move(p, -out), move(q, out)];
    strip(B.plain, a, b, y, y + h, 1, 1, trim);
    B.plain.face([[a[0], y + h, a[1]], [b[0], y + h, b[1]], [q[0], y + h, q[1]], [p[0], y + h, p[1]]], [[0, 0], [1, 0], [1, 1], [0, 1]], trim);
    B.plain.face([[p[0], y, p[1]], [q[0], y, q[1]], [b[0], y, b[1]], [a[0], y, a[1]]], [[0, 0], [1, 0], [1, 1], [0, 1]], plinth);
  };

  for (const b of city.buildings) {
    const r = b.r[0];
    const n = r.length / 2;
    let [mx, my] = [0, 0];
    for (let i = 0; i < n; i++) [mx, my] = [mx + r[i * 2] / n, my + r[i * 2 + 1] / n];
    if (b.k !== "school" || !isSchool(mx, my, b.k)) continue;
    const ring = Array.from({ length: n }, (_, i) => new THREE.Vector2(...to(r[i * 2], r[i * 2 + 1])));
    const flip = THREE.ShapeUtils.isClockWise(ring);
    const wing = b.h > 7;
    const middle = Math.hypot(mx - 1003, my - 559) < 2;
    const annex = Math.hypot(mx - 997.4, my - 567.5) < 1.5; // the low part in front of the middle
    for (let i = 0; i < n; i++) {
      const [s, e] = flip ? [ring[i], ring[(i + 1) % n]] : [ring[(i + 1) % n], ring[i]];
      const [p, q]: [P, P] = [[s.x, s.y], [e.x, e.y]];
      const L = s.distanceTo(e);
      if (L < 0.05) continue;
      strip(B.plain, p, q, 0, 0.5, 1, 1, plinth);
      const arches = middle || annex;
      const top = middle ? 4.7 : b.h;
      if (L < 2) strip(B.plain, p, q, 0.5, top, 1, 1, stone);
      else strip(arches ? arched : square, p, q, 0.5, top, Math.max(1, Math.round(L / (arches ? 3.3 : 2.9))), wing ? 2 : 1, stone);
      if (middle) {
        strip(B.plain, p, q, top, b.h, 1, 1, stone);
        moulding(p, q, top, 0.22, 0.16);
      }
      if (L < 0.6) continue;
      if (wing) moulding(p, q, 0.5 + (b.h - 0.5) / 2 - 0.1, 0.2, 0.12);
      moulding(p, q, b.h - 0.3, 0.3, wing ? 0.32 : 0.2);
    }
    if (!wing) B.flatTop(ring, b.r.slice(1).map((h) => Array.from({ length: h.length / 2 }, (_, i) => new THREE.Vector2(...to(h[i * 2], h[i * 2 + 1])))), b.h, new THREE.Color(middle || annex ? 0x7a7f82 : 0x94918a));
  }

  // dark slate-grey shallow hipped roofs of the wings and of their short arms towards the yard
  const slate = new THREE.Color(0x4a4b44);
  const rad = Math.PI / 180;
  for (const [x, y, ang, hl, hw, eave, rise] of [
    [975.7, 542, 75.9, 18.6, 5.8, 10.3, 2.7],
    [982.2, 539.6, -14.1, 5.2, 3.4, 10.28, 1.6],
    [1027.1, 576.7, -11.55, 16.0, 5.6, 8.7, 2.7],
    [1030.2, 569.2, 78.4, 3.4, 3.5, 8.68, 1.6],
  ]) {
    const [cx, cz] = to(x, y);
    B.roof(cx, cz, ang * rad, hl, hw, eave, rise, true, slate, trim, 0.45);
  }

  const map = (arch: boolean) => {
    const m = new THREE.MeshLambertMaterial({
      vertexColors: true,
      map: bay(arch),
      emissive: new THREE.Color(0xffbe68),
      emissiveMap: bayEmissive(arch),
      emissiveIntensity: getSeason() === "winter" ? 0.55 : 0,
    });
    schoolGlowMats.push({ mat: m, strength: 0.55 });
    return m;
  };
  fallback.add(square.mesh(map(false)), arched.mesh(map(true)));
  B.build(fallback);
  g.add(fallback);

  const [a, b] = FRONT;
  const [fx, fz] = to((a[0] + b[0]) / 2 - 0.04, (a[1] + b[1]) / 2 + 0.065);
  sign(g, text("VOLKSSCHULE", 1024, 110, "#9e3b31"), fx, fz, 7.08, 8.6, 0.9, 121.94);

  // Asynchronously upgrade to the Blender architectural GLB hero model (keeps procedural mesh as instant synchronous fallback)
  if (typeof window !== "undefined" && typeof fetch !== "undefined") {
    const loader = new GLTFLoader();
    loader.load(
      "models/volksschule.glb",
      (gltf) => {
        const [ax, az] = to(GLB_ANCHOR[0], GLB_ANCHOR[1]);
        gltf.scene.position.set(ax, 0, az);
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if (mat instanceof THREE.MeshStandardMaterial) {
                const isGlass = mat.name === "glass" || mat.name === "glass_atrium" || mat.name === "glass_frosted";
                mat.envMapIntensity = mat.name === "glass_atrium" ? 1.0 : mat.name === "glass" ? 0.9 : mat.name === "glass_frosted" ? 0.6 : 0.3;
                if (!isGlass) mat.roughness = Math.max(mat.roughness, 0.9);
                if (mat.name === "glass_atrium") {
                  mat.transparent = true;
                  mat.opacity = 0.72;
                  mat.depthWrite = false;
                }
                if (isGlass) {
                  const strength = mat.name === "glass" ? 0.46 : mat.name === "glass_atrium" ? 0.34 : 0.24;
                  mat.emissive = new THREE.Color(0xffba62);
                  mat.emissiveIntensity = getSeason() === "winter" ? strength : 0;
                  schoolGlowMats.push({ mat, strength });
                }
              }
            }
          }
        });
        fallback.visible = false;
        g.add(gltf.scene);
        onLoad?.(gltf.scene);
      },
      undefined,
      () => {
        // keep procedural fallback silently if the GLB cannot be loaded
      },
    );
  }
  return g;
}
