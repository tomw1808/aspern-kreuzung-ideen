// Live frame-derived vehicle lights: brake lights & bus indicators year-round, plus instanced winter dawn
// headlights, soft forward road light cones, steady red taillights, and warm bus/tram cabin interior glow.
// Computed purely from consecutive frame positions in scene.ts (zero engine changes, 60 FPS).

import * as THREE from "three";

const MAX_LAMPS = 2400;
const MAX_BLINK = 240;
const MAX_HEAD = 2600;
const MAX_CONES = 1200;
const MAX_CABIN = 480;

let coneTexCache: THREE.CanvasTexture | null = null;
function headlightConeTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (coneTexCache) return coneTexCache;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 128);
  // Cone points along +x (left=0 is bumper origin, right=128 is far beam end)
  const g = ctx.createRadialGradient(14, 64, 4, 68, 64, 66);
  g.addColorStop(0, "rgba(255, 245, 214, 0.92)");
  g.addColorStop(0.4, "rgba(255, 238, 194, 0.42)");
  g.addColorStop(0.75, "rgba(255, 228, 175, 0.12)");
  g.addColorStop(1, "rgba(255, 220, 160, 0.0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, 42);
  ctx.lineTo(128, 6);
  ctx.lineTo(128, 122);
  ctx.lineTo(0, 86);
  ctx.closePath();
  ctx.fill();
  coneTexCache = new THREE.CanvasTexture(c);
  coneTexCache.colorSpace = THREE.SRGBColorSpace;
  return coneTexCache;
}

export class VehicleLights {
  private brakeMesh: THREE.InstancedMesh;
  private blinkMesh: THREE.InstancedMesh;
  private headMesh: THREE.InstancedMesh;
  private tailMesh: THREE.InstancedMesh;
  private coneMesh: THREE.InstancedMesh;
  private cabinMesh: THREE.InstancedMesh;
  private coneMat: THREE.MeshBasicMaterial;
  private cabinMat: THREE.MeshBasicMaterial;
  private brakeCount = 0;
  private blinkCount = 0;
  private headCount = 0;
  private tailCount = 0;
  private coneCount = 0;
  private cabinCount = 0;
  private m = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private yAxis = new THREE.Vector3(0, 1, 0);

  constructor(parent: THREE.Object3D) {
    const geo = new THREE.BoxGeometry(0.06, 0.14, 0.24);
    const make = (max: number, hex: number, customGeo?: THREE.BufferGeometry, customMat?: THREE.Material) => {
      const mat = customMat ?? new THREE.MeshBasicMaterial({ color: hex, toneMapped: false });
      const im = new THREE.InstancedMesh(customGeo ?? geo, mat, max);
      im.count = 0;
      im.frustumCulled = false;
      im.userData.noClay = true;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      parent.add(im);
      return im;
    };
    this.brakeMesh = make(MAX_LAMPS, 0xff2218);
    this.blinkMesh = make(MAX_BLINK, 0xffaa18);
    this.headMesh = make(MAX_HEAD, 0xfff4d6);
    this.tailMesh = make(MAX_HEAD, 0xb81a14);
    const coneGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0);
    this.coneMat = new THREE.MeshBasicMaterial({
      map: headlightConeTexture(),
      color: 0xfff0cc,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.coneMesh = make(MAX_CONES, 0xfff0cc, coneGeo, this.coneMat);
    this.coneMesh.renderOrder = 3;
    const cabinGeo = new THREE.BoxGeometry(1, 0.82, 1);
    this.cabinMat = new THREE.MeshBasicMaterial({
      color: 0xffd180,
      transparent: true,
      opacity: 0.58,
      toneMapped: false,
    });
    this.cabinMesh = make(MAX_CABIN, 0xffd180, cabinGeo, this.cabinMat);
  }

  begin(): void {
    this.brakeCount = 0;
    this.blinkCount = 0;
    this.headCount = 0;
    this.tailCount = 0;
    this.coneCount = 0;
    this.cabinCount = 0;
  }

  setWinterStrength(v: number): void {
    const on = v > 0.01;
    this.headMesh.visible = on;
    this.tailMesh.visible = on;
    this.coneMesh.visible = on;
    this.cabinMesh.visible = on;
    if (on) {
      this.coneMat.opacity = 0.28 * v;
      this.cabinMat.opacity = 0.58 * v;
    }
  }

  private put(mesh: THREE.InstancedMesh, count: number, x: number, y: number, z: number, a: number, sx: number, sy: number, sz: number): number {
    if (count >= mesh.instanceMatrix.count) return count;
    this.p.set(x, y, z);
    this.q.setFromAxisAngle(this.yAxis, a);
    this.s.set(sx, sy, sz);
    this.m.compose(this.p, this.q, this.s);
    mesh.setMatrixAt(count, this.m);
    return count + 1;
  }

  /** Glowing left & right rear brake lamps (plus high center stop bar for cars). */
  addBrake(x: number, z: number, a: number, halfLen: number, halfW: number, height: number, highBar = false): void {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const side = halfW - 0.24;
    for (const dir of [-1, 1]) {
      const lz = dir * side;
      const wx = x - halfLen * ca + lz * sa;
      const wz = z + halfLen * sa + lz * ca;
      this.brakeCount = this.put(this.brakeMesh, this.brakeCount, wx, height, wz, a, 1, 1.1, 1.15);
    }
    if (highBar) {
      const wx = x - (halfLen - 0.12) * ca;
      const wz = z + (halfLen - 0.12) * sa;
      this.brakeCount = this.put(this.brakeMesh, this.brakeCount, wx, height + 0.56, wz, a, 0.9, 0.55, 1.5);
    }
  }

  /** Winter dawn front headlights + soft forward ground light cone. */
  addHeadlights(x: number, z: number, a: number, halfLen: number, halfW: number, height: number, beamLen = 7.2, beamW = 3.2): void {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const side = Math.max(0.18, halfW - 0.24);
    for (const dir of [-1, 1]) {
      const lz = dir * side;
      const wx = x + halfLen * ca + lz * sa;
      const wz = z - halfLen * sa + lz * ca;
      this.headCount = this.put(this.headMesh, this.headCount, wx, height, wz, a, 1.05, 1.15, 1.25);
    }
    if (beamLen > 0) {
      const fx = x + (halfLen - 0.1) * ca;
      const fz = z - (halfLen - 0.1) * sa;
      this.coneCount = this.put(this.coneMesh, this.coneCount, fx, 0.038, fz, a, beamLen, 1, beamW);
    }
  }

  /** Single front lamp for a bicycle in winter dawn. */
  addBikeLight(x: number, z: number, a: number): void {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    this.headCount = this.put(this.headMesh, this.headCount, x + 0.65 * ca, 0.92, z - 0.65 * sa, a, 0.7, 0.7, 0.55);
    this.tailCount = this.put(this.tailMesh, this.tailCount, x - 0.65 * ca, 0.72, z + 0.65 * sa, a, 0.6, 0.65, 0.45);
  }

  /** Steady winter dawn rear taillights (brakes brighten on top when stopping). */
  addTaillights(x: number, z: number, a: number, halfLen: number, halfW: number, height: number): void {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const side = halfW - 0.24;
    for (const dir of [-1, 1]) {
      const lz = dir * side;
      const wx = x - halfLen * ca + lz * sa;
      const wz = z + halfLen * sa + lz * ca;
      this.tailCount = this.put(this.tailMesh, this.tailCount, wx, height, wz, a, 0.9, 0.95, 1.0);
    }
  }

  /** Warm interior window glow along Wiener Linien buses & tram 25 in winter dawn. */
  addCabinGlow(x: number, z: number, a: number, len: number, width: number, yCenter: number): void {
    this.cabinCount = this.put(this.cabinMesh, this.cabinCount, x, yCenter, z, a, Math.max(1.2, len * 0.82), 1, width + 0.04);
  }

  /** Blinking amber left-side indicator on buses pulling away from a stop (driver's left = local -z). */
  addBusLeftBlink(x: number, z: number, a: number, halfLen: number, halfW: number): void {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (const lx of [halfLen - 0.08, -halfLen + 0.08]) {
      const lz = -(halfW - 0.18);
      const wx = x + lx * ca + lz * sa;
      const wz = z - lx * sa + lz * ca;
      this.blinkCount = this.put(this.blinkMesh, this.blinkCount, wx, 0.92, wz, a, 1.1, 1.0, 0.95);
    }
  }

  end(): void {
    this.brakeMesh.count = this.brakeCount;
    this.brakeMesh.instanceMatrix.needsUpdate = true;
    this.blinkMesh.count = this.blinkCount;
    this.blinkMesh.instanceMatrix.needsUpdate = true;
    this.headMesh.count = this.headCount;
    this.headMesh.instanceMatrix.needsUpdate = true;
    this.tailMesh.count = this.tailCount;
    this.tailMesh.instanceMatrix.needsUpdate = true;
    this.coneMesh.count = this.coneCount;
    this.coneMesh.instanceMatrix.needsUpdate = true;
    this.cabinMesh.count = this.cabinCount;
    this.cabinMesh.instanceMatrix.needsUpdate = true;
  }
}
