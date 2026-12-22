// Street furniture. Lamps, benches, bicycle racks and bins stand where OpenStreetMap has them; shelters and stop signs
// belong to the model's bus stops, signal masts to its signals.

import * as THREE from "three";

type To = (x: number, y: number) => [number, number];

export function merged(parts: [THREE.BufferGeometry, number][]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  for (const [g0, k] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...(g.getAttribute("position").array as Float32Array));
    nor.push(...(g.getAttribute("normal").array as Float32Array));
    c.setHex(k);
    for (let i = 0; i < g.getAttribute("position").count; i++) col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
  new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
export const rod = (r: number, y0: number, y1: number, x = 0, z = 0, n = 7) => new THREE.CylinderGeometry(r, r, y1 - y0, n).translate(x, (y0 + y1) / 2, z);

const GREY = 0x8b9196;
const GEO = {
  street_lamp: () => merged([[new THREE.CylinderGeometry(0.06, 0.1, 7.4, 8).translate(0, 3.7, 0), GREY], [box(0, 1.5, 7.3, 7.38, -0.04, 0.04), GREY], [box(0.9, 1.75, 7.24, 7.36, -0.14, 0.14), 0xd5d8da]]),
  bench: () => merged([[box(-0.9, 0.9, 0.42, 0.47, -0.2, 0.22), 0x9a6b42], [box(-0.9, 0.9, 0.62, 0.86, -0.27, -0.22), 0x9a6b42], [box(-0.75, -0.68, 0, 0.8, -0.24, 0.2), 0x4b4f53], [box(0.68, 0.75, 0, 0.8, -0.24, 0.2), 0x4b4f53]]),
  bicycle_parking: () => {
    const parts: [THREE.BufferGeometry, number][] = [];
    for (let i = 0; i < 4; i++) {
      const z = (i - 1.5) * 0.85;
      parts.push([new THREE.TorusGeometry(0.36, 0.028, 5, 12, Math.PI).translate(0, 0.45, z), GREY], [rod(0.028, 0, 0.45, 0.36, z), GREY], [rod(0.028, 0, 0.45, -0.36, z), GREY]);
    }
    return merged(parts);
  },
  waste_basket: () => merged([[rod(0.035, 0, 1, 0, 0), 0x55595c], [new THREE.CylinderGeometry(0.2, 0.17, 0.55, 10).translate(0.22, 0.72, 0), 0xe27a1c]]),
};

export function instances(parent: THREE.Object3D, geo: THREE.BufferGeometry, at: { x: number; z: number; a: number; s?: number; y?: number }[], mat?: THREE.Material): void {
  if (!at.length) return;
  const m = new THREE.InstancedMesh(geo, mat ?? new THREE.MeshLambertMaterial({ vertexColors: true }), at.length);
  const M = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const y = new THREE.Vector3(0, 1, 0);
  at.forEach((p, i) => m.setMatrixAt(i, M.compose(new THREE.Vector3(p.x, p.y ?? 0.1, p.z), q.setFromAxisAngle(y, p.a), new THREE.Vector3().setScalar(p.s ?? 1))));
  m.castShadow = m.receiveShadow = true;
  m.computeBoundingSphere();
  parent.add(m);
}

/** furniture of one scenario; `blocked` tells where the scenario's roadway or circle is (nothing may stand there) */
export function buildFurniture(f: Record<string, [number, number, number][]>, to: To, blocked: (x: number, y: number) => boolean, roadAt: (x: number, y: number) => number): THREE.Group {
  const g = new THREE.Group();
  for (const [kind, list] of Object.entries(f)) {
    const make = GEO[kind as keyof typeof GEO];
    if (!make) continue;
    instances(g, make(), list.filter((p) => !blocked(p[0], p[1])).map(([x, y, d]) => {
      const [gx, gz] = to(x, y);
      // lamps reach over the nearest roadway; other things take the map's direction if it has one
      const a = kind === "street_lamp" ? roadAt(x, y) : d >= 0 ? ((90 - d) * Math.PI) / 180 + Math.PI / 2 : ((x * 7 + y * 13) % 6.28);
      return { x: gx, z: gz, a };
    }));
  }
  return g;
}

let poolTexCache: THREE.CanvasTexture | null = null;
export function softLightPoolTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (poolTexCache) return poolTexCache;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, "rgba(255, 220, 155, 1.0)");
  g.addColorStop(0.32, "rgba(255, 198, 118, 0.58)");
  g.addColorStop(0.68, "rgba(255, 175, 92, 0.16)");
  g.addColorStop(1, "rgba(255, 165, 80, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  poolTexCache = new THREE.CanvasTexture(c);
  poolTexCache.colorSpace = THREE.SRGBColorSpace;
  return poolTexCache;
}

export interface WinterLampHandle {
  group: THREE.Group;
  setStrength(v: number): void;
}

/** Instanced glowing streetlamp heads + soft warm additive ground pools (streetlamps + crossings) for Winter dawn. */
export function buildWinterLamps(
  lamps: [number, number, number][],
  crossings: [number, number, number][], // [x, y, diameter]
  to: To,
  blocked: (x: number, y: number) => boolean,
  roadAt: (x: number, y: number) => number,
): WinterLampHandle {
  const group = new THREE.Group();
  group.visible = false;
  const kept = lamps.filter((p) => !blocked(p[0], p[1]));
  const M = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);

  const headMat = new THREE.MeshBasicMaterial({ color: 0xffd58f, toneMapped: false, transparent: true, opacity: 0.95 });
  if (kept.length) {
    const headGeo = new THREE.BoxGeometry(0.88, 0.14, 0.3);
    const heads = new THREE.InstancedMesh(headGeo, headMat, kept.length);
    heads.userData.noClay = true;
    kept.forEach(([x, y], i) => {
      const [gx, gz] = to(x, y);
      const a = roadAt(x, y);
      // lamp arm extends +1.32 m along local +x -> world (cos a, -sin a)
      const hx = gx + Math.cos(a) * 1.32;
      const hz = gz - Math.sin(a) * 1.32;
      heads.setMatrixAt(i, M.compose(p.set(hx, 7.29, hz), q.setFromAxisAngle(yAxis, a), s.set(1, 1, 1)));
    });
    heads.computeBoundingSphere();
    group.add(heads);
  }

  const poolMat = new THREE.MeshBasicMaterial({
    map: softLightPoolTexture(),
    color: 0xffc670,
    transparent: true,
    opacity: 0.32,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const totalPools = kept.length + crossings.length;
  if (totalPools) {
    const poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const pools = new THREE.InstancedMesh(poolGeo, poolMat, totalPools);
    pools.userData.noClay = true;
    pools.renderOrder = 2;
    let idx = 0;
    for (const [x, y] of kept) {
      const [gx, gz] = to(x, y);
      const a = roadAt(x, y);
      const hx = gx + Math.cos(a) * 1.65;
      const hz = gz - Math.sin(a) * 1.65;
      pools.setMatrixAt(idx++, M.compose(p.set(hx, 0.045, hz), q.identity(), s.set(12.5, 1, 12.5)));
    }
    for (const [x, y, diam] of crossings) {
      const [gx, gz] = to(x, y);
      pools.setMatrixAt(idx++, M.compose(p.set(gx, 0.05, gz), q.identity(), s.set(diam, 1, diam)));
    }
    pools.computeBoundingSphere();
    group.add(pools);
  }

  return {
    group,
    setStrength(v: number) {
      const on = v > 0.01;
      group.visible = on;
      if (on) {
        headMat.opacity = Math.min(1, v * 0.98);
        poolMat.opacity = v * 0.34;
      }
    },
  };
}

/** glass shelter, 4 m long, open side along +z */
export function shelter(): THREE.Group {
  const g = new THREE.Group();
  const solid = new THREE.Mesh(
    merged([[box(-2, 2, 2.35, 2.45, -0.75, 0.75), 0x5c6368], ...([-1.95, 1.95] as number[]).flatMap((x) => [[rod(0.035, 0, 2.35, x, -0.65), GREY], [rod(0.035, 0, 2.35, x, 0.6), GREY]] as [THREE.BufferGeometry, number][]), [box(-1.2, 1.2, 0.42, 0.48, -0.6, -0.25), 0x9a6b42]]),
    new THREE.MeshLambertMaterial({ vertexColors: true }),
  );
  solid.castShadow = solid.receiveShadow = true;
  const glass = new THREE.Mesh(merged([[box(-1.9, 1.9, 0.25, 2.2, -0.68, -0.65), 0xffffff], [box(-1.96, -1.93, 0.25, 2.2, -0.6, 0.35), 0xffffff]]), new THREE.MeshLambertMaterial({ color: 0xbcd3da, transparent: true, opacity: 0.35 }));
  g.add(solid, glass);
  return g;
}

/** stop sign post as a plain round plate with H (generic, no operator's mark) */
export function stopPost(): THREE.Group {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#f5f5f2";
  x.fillRect(0, 0, 64, 64);
  x.fillStyle = "#1e4fa0";
  x.font = "bold 50px system-ui, sans-serif";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText("H", 32, 35);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group();
  const post = new THREE.Mesh(rod(0.035, 0, 2.6), new THREE.MeshLambertMaterial({ color: GREY }));
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.04).translate(0, 2.55, 0), new THREE.MeshLambertMaterial({ map: t }));
  post.castShadow = plate.castShadow = true;
  g.add(post, plate);
  return g;
}

/** signal mast with a car head (three lamps) and a walker's head (two lamps), all facing +x */
export const signalMast = () => merged([[rod(0.055, 0, 3.35, 0, 0, 8), GREY], [box(-0.02, 0.2, 2.45, 3.4, -0.16, 0.16), 0x1d2022], [box(-0.06, -0.02, 2.38, 3.47, -0.25, 0.25), 0x24282a]]);
/** police officer: dark trousers, yellow vest, white cap, arm held out */
export const officer = () =>
  merged([
    [box(-0.11, 0.11, 0, 0.85, -0.17, 0.17), 0x1b2436],
    [box(-0.14, 0.14, 0.85, 1.45, -0.23, 0.23), 0xe8f03a],
    [box(-0.145, 0.145, 1.05, 1.13, -0.235, 0.235), 0xdfe3e6],
    [box(-0.06, 0.06, 1.32, 1.42, 0.23, 0.8), 0xe8f03a],
    [box(-0.09, 0.09, 1.47, 1.71, -0.09, 0.09), 0xd9a883],
    [box(-0.13, 0.13, 1.7, 1.8, -0.13, 0.13), 0xf2f2ee],
  ]);
export const walkerMast = () => merged([[rod(0.05, 0, 2.75, 0, 0, 8), GREY], [box(-0.02, 0.17, 2.15, 2.78, -0.14, 0.14), 0x1d2022], [box(-0.07, 0.07, 1.0, 1.22, -0.06, 0.06), 0xe2c12f]]);
