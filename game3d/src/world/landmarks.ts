// Two things people know here, modelled by hand in code: the parish church with its tower and the Lion of Aspern (the
// primary school is in school.ts). Outlines and heights are the city map's; roofs, windows and the lion's shape are simplified.

import * as THREE from "three";
import { Batch, Builder } from "./buildings";
import { canvasTexture, getMaterialQuality } from "./materials";

type To = (x: number, y: number) => [number, number];
const rad = (d: number) => (d * Math.PI) / 180;

/** pointed pyramid roof over a turned square */
function helm(b: Batch, cx: number, cz: number, ang: number, half: number, y0: number, steps: [number, number][], k: THREE.Color): void {
  const ca = Math.cos(ang);
  const sa = -Math.sin(ang);
  const at = (u: number, v: number, y: number): [number, number, number] => [cx + ca * u - sa * v, y, cz + sa * u + ca * v];
  let r = half;
  let y = y0;
  for (const [r1, y1] of steps) {
    const c = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
    for (let i = 0; i < 4; i++) {
      const [a, e] = [c[i], c[(i + 1) % 4]];
      b.face([at(a[0] * r, a[1] * r, y), at(e[0] * r, e[1] * r, y), at(e[0] * r1, e[1] * r1, y1), at(a[0] * r1, a[1] * r1, y1)], [[0, 0], [1, 0], [1, 1], [0, 1]], k);
    }
    r = r1;
    y = y1;
  }
}

function archedWindow(): THREE.Texture {
  return canvasTexture(64, 160, (c) => {
    c.clearRect(0, 0, 64, 160);
    const arch = (m: number) => {
      c.beginPath();
      c.moveTo(m, 160 - m);
      c.lineTo(m, 32);
      c.arc(32, 32, 32 - m, Math.PI, 0);
      c.lineTo(64 - m, 160 - m);
      c.closePath();
      c.fill();
    };
    c.fillStyle = "#e0ded7";
    arch(1);
    c.fillStyle = "#3a4552";
    arch(9);
    c.strokeStyle = "#8d97a5";
    c.lineWidth = 2;
    for (let y = 40; y < 150; y += 18) c.strokeRect(9, y, 46, 0.5);
    c.strokeRect(32, 12, 0.5, 138);
  }, false);
}

/** Dark-louvered arched belfry sound window for the church tower */
function belfryWindow(): THREE.Texture {
  return canvasTexture(64, 160, (c) => {
    c.clearRect(0, 0, 64, 160);
    const arch = (m: number) => {
      c.beginPath();
      c.moveTo(m, 160 - m);
      c.lineTo(m, 32);
      c.arc(32, 32, 32 - m, Math.PI, 0);
      c.lineTo(64 - m, 160 - m);
      c.closePath();
      c.fill();
    };
    c.fillStyle = "#d6d3cb";
    arch(1);
    c.fillStyle = "#262b2f";
    arch(8);
    // crisp angled acoustic louvers
    c.fillStyle = "#484f55";
    for (let y = 30; y < 148; y += 10) c.fillRect(10, y, 44, 3);
    c.fillStyle = "#1d2023";
    c.fillRect(30, 12, 4, 140);
  }, false);
}

function clockFace(): THREE.Texture {
  return canvasTexture(128, 128, (c) => {
    c.clearRect(0, 0, 128, 128);
    c.fillStyle = "#ffffff";
    c.beginPath();
    c.arc(64, 64, 60, 0, 7);
    c.fill();
    c.strokeStyle = "#1c1e20";
    c.lineWidth = 6;
    c.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      c.lineWidth = i % 3 === 0 ? 6 : 3.5;
      c.beginPath();
      c.moveTo(64 + Math.cos(a) * 43, 64 + Math.sin(a) * 43);
      c.lineTo(64 + Math.cos(a) * 54, 64 + Math.sin(a) * 54);
      c.stroke();
    }
    c.lineWidth = 7; // a quarter to eight
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(64, 64);
    c.lineTo(64 + Math.cos(rad(142)) * 28, 64 + Math.sin(rad(142)) * 28);
    c.moveTo(64, 64);
    c.lineTo(22, 64);
    c.stroke();
    c.fillStyle = "#1c1e20";
    c.beginPath();
    c.arc(64, 64, 5, 0, 7);
    c.fill();
  }, false);
}

export function text(s: string, w: number, h: number, ink = "#4a3c2c"): THREE.Texture {
  return canvasTexture(w, h, (c) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = ink;
    c.font = `600 ${h * 0.62}px Georgia, serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.letterSpacing = `${h * 0.12}px`;
    c.fillText(s, w / 2, h * 0.54);
  }, false);
}

/** flat picture on a wall; `out` is the outward direction in degrees (network: 0 = east, 90 = north) */
export function sign(g: THREE.Group, tex: THREE.Texture, x: number, z: number, y: number, w: number, h: number, out: number): void {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.1 }));
  m.position.set(x + Math.cos(rad(out)) * 0.06, y, z - Math.sin(rad(out)) * 0.06);
  m.rotation.y = rad(out + 90);
  m.receiveShadow = true;
  g.add(m);
}

/** the dying lion on its plinth, put together from soft shapes */
function lion(): THREE.Group {
  const g = new THREE.Group();
  const stone = new THREE.MeshLambertMaterial({ color: 0xd8d2c2 });
  const dark = new THREE.MeshLambertMaterial({ color: 0xb9b2a0 });
  const put = (geo: THREE.BufferGeometry, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0, m = stone) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.scale.set(sx, sy, sz);
    o.rotation.set(rx, ry, rz);
    o.castShadow = o.receiveShadow = true;
    g.add(o);
  };
  const box = new THREE.BoxGeometry(1, 1, 1);
  const egg = new THREE.SphereGeometry(1, 18, 12);
  const leg = new THREE.CapsuleGeometry(1, 2.4, 4, 10);
  put(box, 0, 0.2, 0, 5.9, 0.4, 2.5, 0, 0, 0, dark);
  put(box, 0, 1.0, 0, 5.0, 1.3, 1.75);
  put(box, 0, 1.72, 0, 5.4, 0.18, 2.05, 0, 0, 0, dark);
  const y = 1.8;
  put(egg, -0.55, y + 0.5, 0, 1.45, 0.58, 0.62, 0, 0, -0.06); // body
  put(egg, -1.65, y + 0.5, 0.05, 0.72, 0.62, 0.66); // haunch
  put(egg, 0.65, y + 0.62, 0, 0.85, 0.72, 0.7, 0, 0, 0.25); // chest
  for (let i = 0; i < 11; i++) {
    // mane: tufts around the neck
    const a = (i / 11) * 6.283;
    put(egg, 1.18 - 0.14 * Math.cos(a * 2), y + 0.78 + Math.sin(a) * 0.46, Math.cos(a) * 0.46, 0.42, 0.3, 0.3, 0, 0, a * 0.3, i % 2 ? stone : dark);
  }
  put(egg, 1.62, y + 0.62, 0.1, 0.46, 0.36, 0.36, 0, -0.2, -0.35); // head, sunk to the paw
  put(egg, 2.0, y + 0.42, 0.16, 0.26, 0.2, 0.24, 0, -0.2, -0.3); // muzzle
  for (const z of [0.3, -0.3]) put(egg, 1.5, y + 0.95, z, 0.1, 0.13, 0.08);
  put(leg, 1.62, y + 0.17, 0.48, 0.17, 0.28, 0.17, 0, 0, 1.57); // front legs
  put(leg, 1.4, y + 0.17, -0.5, 0.17, 0.25, 0.17, 0, 0, 1.57);
  put(leg, -1.35, y + 0.16, 0.6, 0.18, 0.26, 0.18, 0, 0.25, 1.57); // hind leg
  put(leg, -2.35, y + 0.14, 0.15, 0.07, 0.24, 0.07, 0, 0.9, 1.57); // tail
  put(egg, -2.62, y + 0.14, 0.5, 0.17, 0.12, 0.12);
  return g;
}

export function buildLandmarks(to: To): THREE.Group {
  const g = new THREE.Group();
  const b = new Builder();
  const wall = new THREE.Color(0xe6e4de); // clean white baroque plaster
  const trim = new THREE.Color(0xd2d0ca); // subtle pale-grey corner pilasters & molded stone cornices
  const slate = new THREE.Color(0x4a4c4b); // dark slate-grey tiled nave roof
  const copper = new THREE.Color(0x3f4e48); // patinated green-grey copper pyramid spire

  // --- parish church: nave with dark slate roof, choir at the north end, baroque tower on the east side
  const a = rad(76.5);
  const [nx, nz] = to(931.9, 624.5);
  b.roof(nx, nz, a, 15.1, 5.45, 9.3, 7.4, false, slate, wall);
  const [tx, tz] = to(939.1, 631.1);
  // Subtle pale-grey tower corner pilasters & molded horizontal stone cornice bands
  const trimMat = new THREE.MeshLambertMaterial({ color: trim });
  const towerDecor = new THREE.Group();
  towerDecor.position.set(tx, 0, tz);
  towerDecor.rotation.y = a;
  for (const [yBand, hBand, size] of [[9.4, 0.24, 5.46], [13.7, 0.24, 5.48], [17.7, 0.26, 5.52], [20.95, 0.38, 5.76]]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(size, hBand, size), trimMat);
    band.position.y = yBand;
    band.castShadow = band.receiveShadow = true;
    towerDecor.add(band);
  }
  for (const sx of [-2.42, 2.42]) {
    for (const sz of [-2.42, 2.42]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.56, 20.8, 0.56), trimMat);
      pil.position.set(sx, 10.4, sz);
      pil.castShadow = pil.receiveShadow = true;
      towerDecor.add(pil);
    }
  }
  g.add(towerDecor);

  // Two-tier patinated green-grey copper pyramid spire (steep lower mansard skirt + tapered pyramid + gilded cross)
  const plain = new Batch();
  helm(plain, tx, tz, a, 3.16, 21.18, [[3.16, 21.48], [1.92, 23.75], [1.62, 24.15], [0.08, 29.7]], copper);
  const high = getMaterialQuality() === "high";
  const cross = high
    ? new THREE.MeshStandardMaterial({ color: 0xd9b44a, roughness: 0.25, metalness: 0.82 })
    : new THREE.MeshLambertMaterial({ color: 0xd9b44a });
  for (const [w, h, y] of [[0.1, 1.65, 30.35], [0.82, 0.1, 30.65]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.1), cross);
    m.position.set(tx, y, tz);
    m.rotation.y = a;
    g.add(m);
  }
  const arch = archedWindow();
  const belfry = belfryWindow();
  const clock = clockFace();
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  // nave windows towards the square, dark-louvered arched belfry windows and crisp round B&W clocks directly above
  for (const s of [-12, -8, -4]) {
    const [x, z] = to(931.9 + ux * s + uy * 5.42, 624.5 + uy * s - ux * 5.42);
    sign(g, arch, x, z, 5.4, 1.7, 4.4, 76.5 - 90);
  }
  for (const s of [-12, 12]) {
    const [x, z] = to(931.9 + ux * s - uy * 5.42, 624.5 + uy * s + ux * 5.42);
    sign(g, arch, x, z, 5.4, 1.7, 4.4, 76.5 + 90);
  }
  const [sx, sz] = to(931.9 - ux * 15.12, 624.5 - uy * 15.12);
  sign(g, arch, sx, sz, 6.2, 2.0, 5.0, 76.5 + 180);
  for (const d of [0, 90, 180, 270]) {
    const o = 76.5 + d;
    const r = 2.66;
    const [x, z] = to(939.1 + Math.cos(rad(o)) * r, 631.1 + Math.sin(rad(o)) * r);
    sign(g, clock, x, z, 19.35, 2.15, 2.15, o);
    sign(g, belfry, x, z, 15.65, 1.55, 3.45, o);
  }

  // --- Lion of Aspern
  const [lx, lz] = to(952.4, 622.4);
  const L = lion();
  L.position.set(lx, 0.1, lz);
  L.rotation.y = rad(77);
  g.add(L);

  b.build(g);
  const spireMat = high
    ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.4, side: THREE.DoubleSide })
    : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  g.add(plain.mesh(spireMat));
  return g;
}
