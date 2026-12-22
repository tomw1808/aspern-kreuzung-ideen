// Soft instanced contact-shadow blobs under vehicles and pedestrians: 1 draw call per category, zero z-fighting.

import * as THREE from "three";

let shadowTex: THREE.CanvasTexture | null = null;

function blobTexture(): THREE.CanvasTexture {
  if (shadowTex) return shadowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(64, 64, 14, 64, 64, 62);
  g.addColorStop(0, "rgba(18, 22, 26, 0.44)");
  g.addColorStop(0.55, "rgba(18, 22, 26, 0.26)");
  g.addColorStop(0.82, "rgba(18, 22, 26, 0.07)");
  g.addColorStop(1, "rgba(18, 22, 26, 0.0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

const MAX_VEH = 1200;
const MAX_PED = 900;

export class ContactShadows {
  private vehMesh: THREE.InstancedMesh;
  private pedMesh: THREE.InstancedMesh;
  private vehCount = 0;
  private pedCount = 0;
  private m = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private yAxis = new THREE.Vector3(0, 1, 0);

  constructor(parent: THREE.Object3D) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: blobTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const make = (max: number) => {
      const im = new THREE.InstancedMesh(geo, mat, max);
      im.count = 0;
      im.frustumCulled = false;
      im.renderOrder = 1;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      parent.add(im);
      return im;
    };
    this.vehMesh = make(MAX_VEH);
    this.pedMesh = make(MAX_PED);
  }

  beginVehicles(): void {
    this.vehCount = 0;
  }

  addVehicle(x: number, z: number, a: number, len: number, width: number): void {
    if (this.vehCount >= MAX_VEH) return;
    this.p.set(x, 0.011, z);
    this.q.setFromAxisAngle(this.yAxis, a);
    this.s.set(len * 1.18, 1, width * 1.24);
    this.m.compose(this.p, this.q, this.s);
    this.vehMesh.setMatrixAt(this.vehCount++, this.m);
  }

  endVehicles(): void {
    this.vehMesh.count = this.vehCount;
    this.vehMesh.instanceMatrix.needsUpdate = true;
  }

  beginPeople(): void {
    this.pedCount = 0;
  }

  addPerson(x: number, y: number, z: number, radius: number): void {
    if (this.pedCount >= MAX_PED) return;
    this.p.set(x, y + 0.012, z);
    this.q.identity();
    this.s.set(radius * 2, 1, radius * 2);
    this.m.compose(this.p, this.q, this.s);
    this.pedMesh.setMatrixAt(this.pedCount++, this.m);
  }

  endPeople(): void {
    this.pedMesh.count = this.pedCount;
    this.pedMesh.instanceMatrix.needsUpdate = true;
  }
}
