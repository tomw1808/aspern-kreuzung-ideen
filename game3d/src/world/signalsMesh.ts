// 3D geometry and live lamp updates for traffic signal masts, cantilever arms, wire-hung heads and police officers.

import * as THREE from "three";
import { box, merged, rod } from "./furniture";
import { KERB_H } from "./ground";
import type { ArrowKind, SignalLayout } from "./signalsLayout";

const GREY = 0x8b9196;
const BODY = 0x1d2022;
const BACK = 0x24282a;
const LAMP_OFF = 0x1a1c1d;
const CAR_HEAD_STEP = 0.46;
const WALKER_HEAD_STEP = 0.36;

export interface SignalRenderHandle {
  group: THREE.Group;
  update(states: string[]): void;
  setWinterGlow?(strength: number): void;
}

let signalHaloTex: THREE.CanvasTexture | null = null;
function getSignalHaloTex(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (signalHaloTex) return signalHaloTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,0.95)");
  g.addColorStop(0.35, "rgba(255,255,255,0.45)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  signalHaloTex = new THREE.CanvasTexture(c);
  signalHaloTex.colorSpace = THREE.SRGBColorSpace;
  return signalHaloTex;
}

/** Flat arrow polygon in the local YZ plane (at x = 0, facing +x): points +y (straight up). */
function arrowShapeGeo(kind: ArrowKind): THREE.BufferGeometry {
  const mkArrow = (rot: number, shiftZ = 0, scale = 1): THREE.BufferGeometry => {
    const s = new THREE.Shape();
    // 2D shape in XY (later mapped to local YZ plane: shape x -> local -z, shape y -> local +y)
    s.moveTo(-0.18, -0.78);
    s.lineTo(0.18, -0.78);
    s.lineTo(0.18, 0.08);
    s.lineTo(0.56, 0.08);
    s.lineTo(0, 0.82);
    s.lineTo(-0.56, 0.08);
    s.lineTo(-0.18, 0.08);
    s.closePath();
    const g = new THREE.ShapeGeometry(s);
    g.rotateZ(rot);
    if (scale !== 1) g.scale(scale, scale, 1);
    if (shiftZ !== 0) g.translate(shiftZ, 0, 0);
    // Rotate +90° around Y: shape (+x, +y, 0) -> (0, +y, -x).
    // Note: in local mast coordinates (+x faces driver, +z is driver's LEFT, -z is driver's RIGHT):
    // shape (-x, 0) -> (0, 0, +x) = driver's LEFT!
    g.rotateY(Math.PI / 2);
    return g;
  };
  const mergeGeos = (gs: THREE.BufferGeometry[]): THREE.BufferGeometry => {
    const pos: number[] = [];
    for (const g0 of gs) {
      const g = g0.index ? g0.toNonIndexed() : g0;
      pos.push(...(g.getAttribute("position").array as Float32Array));
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    return out;
  };
  switch (kind) {
    case "left":
      // shape +90° points (-x, 0) -> maps to +z (driver's left)
      return mkArrow(Math.PI / 2);
    case "right":
      // shape -90° points (+x, 0) -> maps to -z (driver's right)
      return mkArrow(-Math.PI / 2);
    case "straight":
      return mkArrow(0);
    case "left_straight":
      return mergeGeos([mkArrow(0, 0.16, 0.72), mkArrow(Math.PI / 2, -0.22, 0.65)]);
    case "right_straight":
      return mergeGeos([mkArrow(0, -0.16, 0.72), mkArrow(-Math.PI / 2, 0.22, 0.65)]);
    case "left_right":
      return mergeGeos([mkArrow(Math.PI / 2, -0.22, 0.65), mkArrow(-Math.PI / 2, 0.22, 0.65)]);
    default:
      return mkArrow(0);
  }
}

export function buildSignals3D(
  layout: SignalLayout,
  to: (x: number, y: number) => [number, number],
  officerGeo: THREE.BufferGeometry,
): SignalRenderHandle {
  const group = new THREE.Group();
  const parts: [THREE.BufferGeometry, number][] = [];

  const pushAt = (geo: THREE.BufferGeometry, gx: number, gz: number, a: number, color: number) => {
    parts.push([geo.rotateY(a).translate(gx, KERB_H, gz), color]);
  };

  // Mast poles, cantilever arms, head housings and backing boards.
  for (const m of layout.masts) {
    const [gx, gz] = to(m.x, m.y);
    if (m.kind === "walker") {
      pushAt(rod(0.05, 0, 2.75, 0, 0, 8), gx, gz, m.a, GREY);
      pushAt(box(-0.07, 0.07, 1.0, 1.22, -0.06, 0.06), gx, gz, m.a, 0xe2c12f); // yellow push-button box
      if (m.postHeads > 1) {
        const half = ((m.postHeads - 1) * WALKER_HEAD_STEP) / 2;
        pushAt(box(-0.04, 0.04, 2.43, 2.51, -half, half), gx, gz, m.a, GREY);
      }
      for (let i = 0; i < m.postHeads; i++) {
        const z = ((m.postHeads - 1) / 2 - i) * WALKER_HEAD_STEP;
        pushAt(box(-0.02, 0.17, 2.15, 2.78, z - 0.14, z + 0.14), gx, gz, m.a, BODY);
      }
    } else if (m.kind === "wire_pole") {
      // Tall corner pole carrying overhead suspension wires (ASSUMED: 6.5 m steel pole).
      pushAt(new THREE.CylinderGeometry(0.08, 0.12, 6.5, 8).translate(0, 3.25, 0), gx, gz, m.a, GREY);
      if (m.postHeads > 1) {
        const half = ((m.postHeads - 1) * CAR_HEAD_STEP) / 2;
        pushAt(box(-0.05, 0.05, 2.88, 2.98, -half, half), gx, gz, m.a, GREY);
      }
      for (let i = 0; i < m.postHeads; i++) {
        const z = ((m.postHeads - 1) / 2 - i) * CAR_HEAD_STEP;
        pushAt(box(-0.02, 0.2, 2.45, 3.4, z - 0.16, z + 0.16), gx, gz, m.a, BODY);
        pushAt(box(-0.06, -0.02, 2.38, 3.47, z - 0.23, z + 0.23), gx, gz, m.a, BACK);
      }
    } else {
      const mastH = m.kind === "car_arm" ? 5.65 : 3.38;
      const rBot = m.kind === "car_arm" ? 0.095 : 0.06;
      const rTop = m.kind === "car_arm" ? 0.07 : 0.055;
      pushAt(new THREE.CylinderGeometry(rTop, rBot, mastH, 8).translate(0, mastH / 2, 0), gx, gz, m.a, GREY);

      // Post-mounted side-by-side car heads (eye level).
      if (m.postHeads > 1) {
        const half = ((m.postHeads - 1) * CAR_HEAD_STEP) / 2;
        pushAt(box(-0.05, 0.05, 2.88, 2.98, -half, half), gx, gz, m.a, GREY);
      }
      for (let i = 0; i < m.postHeads; i++) {
        const z = ((m.postHeads - 1) / 2 - i) * CAR_HEAD_STEP;
        pushAt(box(-0.02, 0.2, 2.45, 3.4, z - 0.16, z + 0.16), gx, gz, m.a, BODY);
        pushAt(box(-0.06, -0.02, 2.38, 3.47, z - 0.23, z + 0.23), gx, gz, m.a, BACK);
      }

      // Cantilever arm reaching over the approach lanes (+z = driver's left) with overhead heads.
      if (m.kind === "car_arm" && m.armLen > 0) {
        pushAt(box(-0.06, 0.06, 5.52, 5.65, -0.06, m.armLen), gx, gz, m.a, GREY);
        // Diagonal brace near the mast top.
        pushAt(box(-0.04, 0.04, 5.05, 5.55, 0.06, 0.14), gx, gz, m.a, GREY);
        const armCenter = Math.max(1.4, m.armLen - 0.8 - (m.armHeads - 1) * CAR_HEAD_STEP * 0.5);
        for (let i = 0; i < m.armHeads; i++) {
          const z = armCenter + ((m.armHeads - 1) / 2 - i) * CAR_HEAD_STEP;
          pushAt(box(-0.02, 0.2, 4.68, 5.63, z - 0.16, z + 0.16), gx, gz, m.a, BODY);
          pushAt(box(-0.06, -0.02, 4.61, 5.7, z - 0.23, z + 0.23), gx, gz, m.a, BACK);
        }
      }
    }
  }

  // Wire-hung signal head housings and vertical hanger struts suspended from the overhead ropes.
  for (const hh of layout.hanging) {
    const [gx, gz] = to(hh.x, hh.y);
    const half = ((hh.count - 1) * CAR_HEAD_STEP) / 2;
    // Vertical hanger up to the overhead suspension wire (~6.0 m).
    pushAt(rod(0.025, hh.h + 0.48, 6.05, 0, 0, 6), gx, gz, hh.a, GREY);
    if (hh.count > 1) pushAt(box(-0.04, 0.04, hh.h + 0.46, hh.h + 0.54, -half, half), gx, gz, hh.a, GREY);
    for (let i = 0; i < hh.count; i++) {
      const z = ((hh.count - 1) / 2 - i) * CAR_HEAD_STEP;
      pushAt(box(-0.02, 0.2, hh.h - 0.47, hh.h + 0.48, z - 0.16, z + 0.16), gx, gz, hh.a, BODY);
      pushAt(box(-0.06, -0.02, hh.h - 0.54, hh.h + 0.55, z - 0.23, z + 0.23), gx, gz, hh.a, BACK);
    }
  }

  if (parts.length) {
    const mesh = new THREE.Mesh(merged(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Overhead suspension wires (catenary sag across the junction).
  if (layout.wires.length) {
    const wPos: number[] = [];
    const SEG = 10;
    for (const w of layout.wires) {
      const [ax, az] = to(w.from[0], w.from[1]);
      const [bx, bz] = to(w.to[0], w.to[1]);
      const sag = Math.min(0.45, Math.hypot(bx - ax, bz - az) * 0.018);
      for (let i = 0; i < SEG; i++) {
        const f0 = i / SEG;
        const f1 = (i + 1) / SEG;
        const y0 = KERB_H + w.h - sag * 4 * f0 * (1 - f0);
        const y1 = KERB_H + w.h - sag * 4 * f1 * (1 - f1);
        wPos.push(ax + (bx - ax) * f0, y0, az + (bz - az) * f0, ax + (bx - ax) * f1, y1, az + (bz - az) * f1);
      }
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute("position", new THREE.Float32BufferAttribute(wPos, 3));
    group.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x2a2e30 })));
  }

  // Police officers (if any in this scenario).
  if (layout.officers.length) {
    const om = new THREE.InstancedMesh(officerGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), layout.officers.length);
    const M = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const sc = new THREE.Vector3(1, 1, 1);
    layout.officers.forEach((p, i) => {
      const [gx, gz] = to(p.x, p.y);
      om.setMatrixAt(i, M.compose(new THREE.Vector3(gx, KERB_H, gz), q.setFromAxisAngle(yAxis, p.a), sc));
    });
    om.castShadow = om.receiveShadow = true;
    om.computeBoundingSphere();
    group.add(om);
  }

  // Glowing lamps: round lenses in one InstancedMesh, arrow lenses grouped by ArrowKind.
  const roundMat: THREE.Matrix4[] = [];
  const arrowMats = new Map<ArrowKind, THREE.Matrix4[]>();
  const haloMats: THREE.Matrix4[] = [];
  type LampRef = { kind: ArrowKind; idx: number; haloIdx: number } | null;
  const bound: { sig: number; tli: number; lamps: [LampRef, LampRef, LampRef] }[] = [];

  const addLamp = (gx: number, gz: number, a: number, y: number, size: number, out: number, arrow: ArrowKind): LampRef => {
    const m = new THREE.Matrix4().makeRotationY(a);
    m.setPosition(gx + Math.cos(a) * out, y + KERB_H, gz - Math.sin(a) * out);
    const hm = new THREE.Matrix4().makeRotationY(a);
    hm.setPosition(gx + Math.cos(a) * (out + 0.045), y + KERB_H, gz - Math.sin(a) * (out + 0.045));
    hm.scale(new THREE.Vector3(1, size * 4.6, size * 4.6));
    const haloIdx = haloMats.length;
    haloMats.push(hm);
    if (arrow === "none") {
      m.scale(new THREE.Vector3(0.6, 1, 1).multiplyScalar(size));
      roundMat.push(m);
      return { kind: "none", idx: roundMat.length - 1, haloIdx };
    }
    m.scale(new THREE.Vector3(1, size, size));
    let arr = arrowMats.get(arrow);
    if (!arr) {
      arr = [];
      arrowMats.set(arrow, arr);
    }
    arr.push(m);
    return { kind: arrow, idx: arr.length - 1, haloIdx };
  };

  for (const h of layout.heads) {
    const [gx, gz] = to(h.x, h.y);
    if (h.walker) {
      bound.push({
        sig: h.sig,
        tli: h.tli,
        lamps: [
          addLamp(gx, gz, h.a, h.h + 0.15, 0.105, 0.18, "none"),
          null,
          addLamp(gx, gz, h.a, h.h - 0.15, 0.105, 0.18, "none"),
        ],
      });
    } else {
      const out = h.arrow === "none" ? 0.21 : 0.212;
      const sz = h.arrow === "none" ? 0.125 : 0.135;
      bound.push({
        sig: h.sig,
        tli: h.tli,
        lamps: [
          addLamp(gx, gz, h.a, h.h + 0.3, sz, out, h.arrow),
          addLamp(gx, gz, h.a, h.h, sz, out, h.arrow),
          addLamp(gx, gz, h.a, h.h - 0.3, sz, out, h.arrow),
        ],
      });
    }
  }

  const meshes = new Map<ArrowKind, THREE.InstancedMesh>();
  const lampMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const offColor = new THREE.Color(LAMP_OFF);

  const makeMesh = (kind: ArrowKind, geo: THREE.BufferGeometry, mats: THREE.Matrix4[]) => {
    const im = new THREE.InstancedMesh(geo, lampMaterial, Math.max(1, mats.length));
    mats.forEach((m, i) => {
      im.setMatrixAt(i, m);
      im.setColorAt(i, offColor);
    });
    im.count = mats.length;
    im.computeBoundingSphere();
    group.add(im);
    meshes.set(kind, im);
  };

  makeMesh("none", new THREE.SphereGeometry(1, 10, 8), roundMat);
  for (const [kind, mats] of arrowMats) {
    makeMesh(kind, arrowShapeGeo(kind), mats);
  }

  // Soft additive winter-dawn glow halo in front of active signal lenses (0 cost in summer)
  const haloMat = new THREE.MeshBasicMaterial({
    map: getSignalHaloTex(),
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const haloGeo = new THREE.PlaneGeometry(1, 1).rotateY(Math.PI / 2);
  const haloMesh = new THREE.InstancedMesh(haloGeo, haloMat, Math.max(1, haloMats.length));
  const black = new THREE.Color(0x000000);
  haloMats.forEach((m, i) => {
    haloMesh.setMatrixAt(i, m);
    haloMesh.setColorAt(i, black);
  });
  haloMesh.count = haloMats.length;
  haloMesh.visible = false;
  haloMesh.userData.noClay = true;
  haloMesh.computeBoundingSphere();
  group.add(haloMesh);

  let lastStates: string[] = [];
  const tmp = new THREE.Color();

  return {
    group,
    setWinterGlow(strength: number) {
      const on = strength > 0.01;
      haloMesh.visible = on;
      if (on) haloMat.opacity = 0.48 * strength;
    },
    update(states: string[]) {
      const dirty = new Set<THREE.InstancedMesh>();
      let haloDirty = false;
      const set = (ref: LampRef, hex: number) => {
        if (!ref) return;
        const im = meshes.get(ref.kind);
        if (!im) return;
        im.setColorAt(ref.idx, tmp.setHex(hex));
        dirty.add(im);
        haloMesh.setColorAt(ref.haloIdx, tmp.setHex(hex === LAMP_OFF ? 0x000000 : hex));
        haloDirty = true;
      };
      for (const h of bound) {
        const ch = states[h.sig]?.[h.tli] ?? "O";
        if (lastStates[h.sig]?.[h.tli] === ch) continue;
        const green = ch === "G" || ch === "g";
        const amber = ch === "y" || ch === "Y" || ch === "u";
        const red = ch === "r" || ch === "R" || ch === "u" || (amber && !h.lamps[1]);
        set(h.lamps[0], red ? 0xff2a1f : LAMP_OFF);
        set(h.lamps[1], amber ? 0xffb31a : LAMP_OFF);
        set(h.lamps[2], green ? 0x2bea6a : LAMP_OFF);
      }
      for (const im of dirty) if (im.instanceColor) im.instanceColor.needsUpdate = true;
      if (haloDirty && haloMesh.instanceColor) haloMesh.instanceColor.needsUpdate = true;
      lastStates = states.slice();
    },
  };
}
