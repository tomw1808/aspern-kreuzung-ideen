// One scenario on the stage: ground and markings from its SUMO network, signals, stops, vehicles, people, trees and
// its own dressing. Nothing here decides where a lane, kerb, crossing or signal lies: that comes from network.json.

import * as THREE from "three";
import { CAT_SIZE, SECTIONS } from "../engine/constants";
import type { NetworkJson } from "../engine/types";
import { dressScene, type DressingJson } from "../world/dressing";
import { buildFurniture, buildWinterLamps, shelter, stopPost, officer, type WinterLampHandle } from "../world/furniture";
import { geoLen, pointAlong, subShape } from "../world/geom";
import { buildGround, KERB_H, lies, type GroundJson } from "../world/ground";
import { buildClutter } from "../world/clutter";
import { ContactShadows } from "../world/contactShadows";
import { applyClayFade, HeatmapLayer } from "../world/heatmap";
import { buildCrossings, buildMarkings, type CrossArea } from "../world/markings";
import { buildTyreTracks } from "../world/roadWear";
import { buildSignals3D, layoutSignals, type SignalRenderHandle } from "../world/signals";
import { buildStreetEdge } from "../world/streetEdge";
import { VehicleLights } from "../world/vehicleLights";
import { layoutZip, zipSign, type ZipLayout } from "../world/zip";
import { PeopleLayer } from "../world/people";
import { buildWalls, type CityJson } from "../world/buildings";
import type { Layer, Stage } from "../world/stage";
import { Trees, type TreeJson } from "../world/trees";
import { VehicleLayer } from "./vehicles3d";

export { CAT_SIZE } from "../engine/constants";
export { laneArrowAngles } from "../world/markings";

const MOTOR = 1 | 2 | 4 | 8 | 32;
const SECTION_GAP = 0.6; // visible joint between sections (m)

export interface Frame {
  time: number;
  n: number;
  buf: Float32Array;
  sec: Float32Array;
  nSec: number;
  peds: Float32Array;
  nPeds: number;
  at: number; // performance.now() when received
}

export class ScenarioView implements Layer {
  readonly group = new THREE.Group();
  readonly heatmap: HeatmapLayer;
  private ox: number;
  private oy: number;
  private layer: VehicleLayer;
  private people: PeopleLayer;
  private shadows: ContactShadows;
  private lights: VehicleLights;
  private winterLamps!: WinterLampHandle;
  private setDressingWinter: ((v: number) => void) | null = null;
  private prevSpeed = new Map<number, number>();
  private nextSpeed = new Map<number, number>();
  private prevVehFrame: Frame | null = null;
  private prevVehIdx = new Map<number, number>();
  private prevSecIdx = new Map<number, number>();
  private prevPedFrame: Frame | null = null;
  private prevPedIdx = new Map<number, number>();
  private stopCoords: [number, number][] = [];
  private lineCache = new Map<number, number>();
  private signalHandle!: SignalRenderHandle;
  private trees: Trees;
  private onRoad: (x: number, y: number) => boolean;
  private zip: ZipLayout | null = null;
  private sight: THREE.Vector3[] = [];
  private lastDrawn = 0;
  private lastEye = new THREE.Vector3(1e9, 0, 0);
  private crossAreas: CrossArea[] = [];
  private lastFallbackAt = 0;
  private motorEdgeLookup: { edgeId: string; spd: number; mx: number; my: number }[] = [];

  constructor(
    private stage: Stage,
    private net: NetworkJson,
    ground: GroundJson,
    city: CityJson,
    dressing: DressingJson | null,
  ) {
    [this.ox, this.oy] = stage.origin;
    this.onRoad = lies(ground, ["asphalt", "parking"]);
    this.group.add(buildGround(ground, stage.to));
    this.group.add(buildStreetEdge(ground, net, stage.to, stage.origin));
    this.group.add(buildWalls(city, stage.to, new Set(ground.dropWalls ?? [])));
    if (dressing?.zip) this.zip = layoutZip(dressing.zip, this.onRoad);
    const v3 = (x: number, y: number, h = 0) => this.v3(x, y, h);
    const tracks = buildTyreTracks(net, v3, stage.origin);
    if (tracks) this.group.add(tracks);
    buildMarkings(this.group, net, v3, this.onRoad, dressing, this.zip);
    if (this.zip?.sign) this.group.add(zipSign(this.zip.sign, stage.to));
    this.crossAreas = buildCrossings(this.group, net, v3);
    this.signalHandle = buildSignals3D(layoutSignals(net, ground), stage.to, officer());
    this.group.add(this.signalHandle.group);
    this.stops();
    const drop = new Set(ground.dropTrees);
    const list: TreeJson[] = city.trees.filter((_, i) => !drop.has(i));
    const extra = dressing?.trees ?? [];
    // a planted tree replaces whatever the register has within its crown's inner half
    const keep = list.filter((t) => !extra.some((e) => Math.hypot(e.x - t.x, e.y - t.y) < Math.max(2.5, e.d * 0.4)));
    const onPaved = lies(ground, ["pave", "walk", "plaza"]);
    this.trees = new Trees([...keep, ...extra], stage.to, stage.quality === "high" ? 0.78 : 0.45, onPaved);
    this.group.add(this.trees.group);
    const lanes = net.lanes.filter((l) => l.k === "n" && l.cls & MOTOR);
    const nearRoad = (x: number, y: number): [number, number] => {
      let best = Infinity;
      let a = 0;
      for (const l of lanes) {
        for (let i = 0; i + 3 < l.sh.length; i += 2) {
          const dx = l.sh[i + 2] - l.sh[i];
          const dy = l.sh[i + 3] - l.sh[i + 1];
          const f = Math.max(0, Math.min(1, ((x - l.sh[i]) * dx + (y - l.sh[i + 1]) * dy) / (dx * dx + dy * dy || 1)));
          const qx = l.sh[i] + dx * f - x;
          const qy = l.sh[i + 1] + dy * f - y;
          const d = Math.hypot(qx, qy) - l.w / 2;
          if (d < best) {
            best = d;
            a = Math.atan2(qy, qx);
          }
        }
      }
      return [best, a];
    };
    const c = dressing?.centre;
    const blocked = (x: number, y: number) => nearRoad(x, y)[0] < 0.25 || (!!c && Math.hypot(x - c[0], y - c[1]) < (dressing?.r_brick ?? 0) + 5.5);
    this.group.add(buildFurniture(city.furniture, stage.to, blocked, (x, y) => nearRoad(x, y)[1]));
    const crossingPools: [number, number, number][] = [];
    for (const j of net.junctions) {
      for (const cr of j.crossings) {
        if (cr.mark === "none" || cr.sh.length < 4) continue;
        const mid = pointAlong(cr.sh, geoLen(cr.sh) * 0.5);
        if (mid && Math.hypot(mid[0] - 975, mid[1] - 585) < 160) {
          crossingPools.push([mid[0], mid[1], Math.max(9.5, Math.min(18, cr.len + 4))]);
        }
      }
    }
    this.winterLamps = buildWinterLamps(city.furniture.street_lamp ?? [], crossingPools, stage.to, blocked, (x, y) => nearRoad(x, y)[1]);
    this.group.add(this.winterLamps.group);
    const policeZebra = net.junctions.some((j) => j.id === "police_zebra" && j.crossings.length === 1);
    this.group.add(buildClutter(stage.to, (x, y) => !blocked(x, y) && !this.onRoad(x, y), lies(ground, ["grass"]), policeZebra));
    if (dressing) {
      const dg = dressScene(dressing, ground, stage.to, stage.quality);
      this.group.add(dg);
      this.setDressingWinter = (dg.userData.setWinterStrength as ((v: number) => void) | undefined) ?? null;
    }
    this.layer = new VehicleLayer(this.group, stage.quality);
    this.people = new PeopleLayer(this.group);
    this.shadows = new ContactShadows(this.group);
    this.lights = new VehicleLights(this.group);
    this.heatmap = new HeatmapLayer(net, stage.to);
    this.group.add(this.heatmap.group);
    applyClayFade(this.group, stage.clayUniform);
    for (const edge of net.edges) {
      const ml = edge.lanes.map((i) => net.lanes[i]).find((l) => l && l.k === "n" && (l.cls & (1 | 2 | 4 | 32)) !== 0 && l.sh.length >= 4);
      if (!ml) continue;
      const mid = pointAlong(ml.sh, geoLen(ml.sh) * 0.5);
      if (mid) this.motorEdgeLookup.push({ edgeId: edge.id, spd: ml.spd || 10, mx: mid[0], my: mid[1] });
    }
    for (const st of net.busStops) {
      const ln = net.lanes[st.lane];
      const pt = pointAlong(ln.sh, (st.start + st.end) / 2);
      if (pt) this.stopCoords.push([pt[0], pt[1]]);
    }
    stage.scene.add(this.group);
    this.group.visible = false;
  }

  /** points that trees may not hide: the middle of the crossings near the junction */
  watch(points: [number, number][]): void {
    this.sight = points.map(([x, y]) => this.v3(x, y, 1));
  }

  prepare(camera: THREE.PerspectiveCamera): void {
    const now = performance.now();
    if (camera.position.distanceToSquared(this.lastEye) > 0.05) {
      this.lastEye.copy(camera.position);
      this.trees.clearSight(camera.position, this.sight);
    }
    this.trees.ease((now - this.lastDrawn) / 1000);
    this.heatmap.update(this.stage.heatmapAlpha, now);
    const winterVis = (this.stage.getSeason() === "winter" ? 1 : 0) * Math.max(0, 1 - this.stage.heatmapAlpha * 1.6);
    this.winterLamps.setStrength(winterVis);
    this.setDressingWinter?.(winterVis);
    this.lights.setWinterStrength(winterVis);
    this.signalHandle.setWinterGlow?.(winterVis);
    this.lastDrawn = now;
  }

  /** network coordinates (x east, y north) to three.js (x east, y up, z south) */
  private v3(x: number, y: number, h = 0): THREE.Vector3 {
    return new THREE.Vector3(x - this.ox, h, -(y - this.oy));
  }

  private stops(): void {
    const names = new Set<string>();
    for (const s of this.net.busStops) {
      const lane = this.net.lanes[s.lane];
      const sub = subShape(lane.sh, lane.len, s.start, s.end);
      const L = geoLen(sub);
      const put = (o: THREE.Object3D, d: number, side: number) => {
        const at = pointAlong(sub, d);
        if (!at) return;
        o.position.copy(this.v3(at[0] + at[3] * side, at[1] - at[2] * side, KERB_H));
        o.rotation.y = Math.atan2(at[3], at[2]);
        this.group.add(o);
      };
      put(stopPost(), Math.max(0, L - 0.8), lane.w / 2 + 0.6);
      if (L > 9) {
        const sh = shelter();
        put(sh, L * 0.55, lane.w / 2 + 2.6);
        sh.rotation.y += Math.PI;
      }
      const name = s.name.replace(/\s*\(\d+\)$/, "");
      const key = `${name}|${Math.round(lane.sh[0] / 60)}|${Math.round(lane.sh[1] / 60)}`;
      if (names.has(key)) continue;
      names.add(key);
      this.stage.label(`Haltestelle ${name}`, sub[0], sub[1], 4, this);
    }
  }

  /** bus and tram lines (index = look of a bus in the frame), for the line signs */
  setLines(lines: string[]): void {
    this.layer.setLines(lines);
  }

  private nearStop(x: number, y: number): boolean {
    for (let i = 0; i < this.stopCoords.length; i++) {
      const dx = x - this.stopCoords[i][0];
      const dy = y - this.stopCoords[i][1];
      if (dx * dx + dy * dy < 90.25) return true;
    }
    return false;
  }

  /** draw vehicles interpolated between two frames (alpha 0 = prev, 1 = curr) */
  setVehicles(prev: Frame | null, curr: Frame, alpha: number): void {
    const L = this.layer;
    L.begin();
    this.shadows.beginVehicles();
    this.lights.begin();
    const winter = this.stage.getSeason() === "winter";
    const dt = prev ? Math.max(0.05, curr.time - prev.time) : 0.5;
    const blinkOn = this.stage.calm || Math.floor(curr.time * 1.6) % 2 === 0;
    const nextSpeed = this.nextSpeed;
    nextSpeed.clear();
    if (prev !== this.prevVehFrame) {
      this.prevVehFrame = prev;
      this.prevVehIdx.clear();
      this.prevSecIdx.clear();
      if (prev) {
        for (let i = 0; i < prev.n; i++) this.prevVehIdx.set(prev.buf[i * 6], i);
        for (let i = 0; i < prev.nSec; i++) this.prevSecIdx.set(prev.sec[i * 6] * 8 + prev.sec[i * 6 + 2], i);
      }
    }
    const prevIdx = this.prevVehIdx;
    const b = curr.buf;
    for (let i = 0; i < curr.n; i++) {
      const o = i * 6;
      const cat = b[o + 1] | 0;
      if (SECTIONS[cat]) continue; // drawn as sections below
      let x = b[o + 2];
      let y = b[o + 3];
      let a = b[o + 4];
      const uid = b[o];
      let spd = 6;
      const pi = prevIdx.get(uid);
      if (prev && pi !== undefined) {
        const q = pi * 6;
        const px = prev.buf[q + 2];
        const py = prev.buf[q + 3];
        const dx = x - px;
        const dy = y - py;
        const dist2 = dx * dx + dy * dy;
        if (dist2 < 900) {
          spd = Math.sqrt(dist2) / dt;
          if (alpha < 1) {
            const pa = prev.buf[q + 4];
            let da = a - pa;
            while (da > Math.PI) da -= 2 * Math.PI;
            while (da < -Math.PI) da += 2 * Math.PI;
            x = px + dx * alpha;
            y = py + dy * alpha;
            a = pa + da * alpha;
          }
        }
      }
      nextSpeed.set(uid, spd);
      const oldSpd = this.prevSpeed.get(uid) ?? spd;
      const braking = spd < 0.65 || (oldSpd - spd) / dt > 1.2;
      const look = b[o + 5] | 0;
      const gx = x - this.ox;
      const gz = -(y - this.oy);
      const len = CAT_SIZE[cat]?.[0] ?? 4.5;
      const wid = CAT_SIZE[cat]?.[1] ?? 1.85;
      if (cat === 0) {
        L.car(gx, gz, a, look, len);
        if (braking) this.lights.addBrake(gx, gz, a, len * 0.49, wid * 0.5, 0.72, true);
        if (winter) {
          this.lights.addHeadlights(gx, gz, a, len * 0.49, wid * 0.5, 0.62, 7.2, 3.0);
          if (!braking) this.lights.addTaillights(gx, gz, a, len * 0.49, wid * 0.5, 0.72);
        }
      } else if (cat === 1) {
        L.truck(gx, gz, a, look, len);
        if (braking) this.lights.addBrake(gx, gz, a, len * 0.5, wid * 0.5, 0.92, false);
        if (winter) {
          this.lights.addHeadlights(gx, gz, a, len * 0.5, wid * 0.5, 0.84, 8.2, 3.6);
          if (!braking) this.lights.addTaillights(gx, gz, a, len * 0.5, wid * 0.5, 0.92);
        }
      } else if (cat === 2) {
        L.coach(gx, gz, a, len, false, look);
        if (braking) this.lights.addBrake(gx, gz, a, len * 0.5, 1.25, 0.85, false);
        if (winter) {
          this.lights.addHeadlights(gx, gz, a, len * 0.5, 1.25, 0.78, 8.8, 3.8);
          if (!braking) this.lights.addTaillights(gx, gz, a, len * 0.5, 1.25, 0.85);
          this.lights.addCabinGlow(gx, gz, a, len, 2.5, 1.88);
        }
        if (blinkOn && spd < 3.5 && this.nearStop(x, y)) this.lights.addBusLeftBlink(gx, gz, a, len * 0.5, 1.25);
      } else if (cat === 5) {
        L.bicycle(gx, gz, a);
        if (winter) this.lights.addBikeLight(gx, gz, a);
      }
      this.shadows.addVehicle(gx, gz, a, cat === 5 ? 1.5 : len, cat === 5 ? 0.6 : wid);
    }
    // articulated sections, interpolated per (vehicle, section); bellows between consecutive sections
    const prevSec = this.prevSecIdx;
    const s = curr.sec;
    let lastUid = -1;
    let rearX = 0;
    let rearZ = 0;
    let lastA = 0;
    for (let i = 0; i < curr.nSec; i++) {
      const o = i * 6;
      const cat = s[o + 1] | 0;
      let x = s[o + 3];
      let y = s[o + 4];
      let a = s[o + 5];
      let secSpd = 6;
      const pi = prevSec.get(s[o] * 8 + s[o + 2]);
      if (prev && pi !== undefined) {
        const q = pi * 6;
        const px = prev.sec[q + 3];
        const py = prev.sec[q + 4];
        const dx = x - px;
        const dy = y - py;
        const dist2 = dx * dx + dy * dy;
        if (dist2 < 900) {
          secSpd = Math.sqrt(dist2) / dt;
          if (alpha < 1) {
            const pa = prev.sec[q + 5];
            let da = a - pa;
            while (da > Math.PI) da -= 2 * Math.PI;
            while (da < -Math.PI) da += 2 * Math.PI;
            x = px + dx * alpha;
            y = py + dy * alpha;
            a = pa + da * alpha;
          }
        }
      }
      const tram = cat === 4;
      const secLen = CAT_SIZE[cat][0] / SECTIONS[cat];
      const drawn = secLen - SECTION_GAP;
      const gx = x - this.ox;
      const gz = -(y - this.oy);
      const uid = s[o];
      const secIdx = s[o + 2] | 0;
      const front = secIdx === 0;
      const rear = secIdx === SECTIONS[cat] - 1;
      L.coach(gx, gz, a, drawn, tram, front && !tram ? this.busLine(curr, uid) : -1);
      if (rear && secSpd < 0.65) this.lights.addBrake(gx, gz, a, drawn * 0.5, 1.25, 0.85, false);
      if (winter) {
        if (front) this.lights.addHeadlights(gx, gz, a, drawn * 0.5, 1.25, 0.8, tram ? 9.5 : 8.8, 3.8);
        if (rear && secSpd >= 0.65) this.lights.addTaillights(gx, gz, a, drawn * 0.5, 1.25, 0.85);
        this.lights.addCabinGlow(gx, gz, a, drawn, 2.5, tram ? 1.96 : 1.88);
      }
      if (!tram && front && blinkOn && secSpd < 3.5 && this.nearStop(x, y)) this.lights.addBusLeftBlink(gx, gz, a, drawn * 0.5, 1.25);
      this.shadows.addVehicle(gx, gz, a, drawn, 2.5);
      const fx = gx + Math.cos(a) * (drawn / 2);
      const fz = gz - Math.sin(a) * (drawn / 2);
      if (!front && uid === lastUid) {
        let da = a - lastA;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        L.bellows((fx + rearX) / 2, (fz + rearZ) / 2, lastA + da / 2, SECTION_GAP + 0.3, tram);
      }
      lastUid = uid;
      rearX = gx - Math.cos(a) * (drawn / 2);
      rearZ = gz + Math.sin(a) * (drawn / 2);
      lastA = a;
    }
    const oldPrev = this.prevSpeed;
    this.prevSpeed = nextSpeed;
    this.nextSpeed = oldPrev;
    if (!this.heatmap.loaded && this.stage.heatmapAlpha > 0.02 && performance.now() - this.lastFallbackAt > 500) {
      this.lastFallbackAt = performance.now();
      const acc = new Map<string, { sum: number; n: number; spd: number }>();
      for (let i = 0; i < curr.n; i++) {
        const o = i * 6;
        const cat = b[o + 1] | 0;
        if (cat === 5 || cat === 4) continue;
        const vx = b[o + 2];
        const vy = b[o + 3];
        const vspd = nextSpeed.get(b[o]) ?? 5;
        let best: (typeof this.motorEdgeLookup)[number] | null = null;
        let bestD = 32;
        for (const e of this.motorEdgeLookup) {
          const d = Math.hypot(vx - e.mx, vy - e.my);
          if (d < bestD) {
            bestD = d;
            best = e;
          }
        }
        if (best) {
          const cur = acc.get(best.edgeId) ?? { sum: 0, n: 0, spd: best.spd };
          cur.sum += vspd;
          cur.n += 1;
          acc.set(best.edgeId, cur);
        }
      }
      const flows = new Map<string, { f: number; n: number }>();
      for (const [id, v] of acc) flows.set(id, { f: Math.min(1, Math.max(0, v.sum / v.n / Math.max(2, v.spd))), n: v.n * 6 });
      this.heatmap.setLiveFallback(flows);
    }
    L.end();
    this.shadows.endVehicles();
    this.lights.end();
  }

  /** height of the ground under a person: road level on a crossing, kerb height elsewhere */
  private footing(x: number, z: number): number {
    for (const c of this.crossAreas) {
      const dx = x - c.x0;
      const dz = z - c.z0;
      const u = dx * c.ux + dz * c.uz;
      if (u > 0 && u < c.len && Math.abs(dz * c.ux - dx * c.uz) < c.half) return Math.min(KERB_H, Math.max(0.01, KERB_H - Math.min(u, c.len - u) * 0.4));
    }
    return KERB_H;
  }

  /** draw pedestrians interpolated between two frames */
  setPeople(prev: Frame | null, curr: Frame, alpha: number): void {
    if (prev !== this.prevPedFrame) {
      this.prevPedFrame = prev;
      this.prevPedIdx.clear();
      if (prev) for (let i = 0; i < prev.nPeds; i++) this.prevPedIdx.set(prev.peds[i * 5], i);
    }
    const prevIdx = this.prevPedIdx;
    this.people.begin();
    this.shadows.beginPeople();
    const b = curr.peds;
    for (let i = 0; i < curr.nPeds; i++) {
      const o = i * 5;
      const uid = b[o];
      let x = b[o + 2];
      let y = b[o + 3];
      const pi = prevIdx.get(uid);
      if (prev && pi !== undefined && alpha < 1) {
        const px = prev.peds[pi * 5 + 2];
        const py = prev.peds[pi * 5 + 3];
        const dx = x - px;
        const dy = y - py;
        if (dx * dx + dy * dy < 100) {
          x = px + dx * alpha;
          y = py + dy * alpha;
        }
      }
      // the engine puts people who wait in a group almost on one spot: each is drawn up to 0.4 m beside it
      const q = uid * 2.39996;
      const off = 0.15 + 0.27 * ((uid * 0.618034) % 1);
      const gx = x - this.ox + Math.cos(q) * off;
      const gz = -(y - this.oy) + Math.sin(q) * off;
      if (gx * gx + gz * gz > 420 * 420) continue;
      const pyGround = this.footing(gx, gz);
      const kind = b[o + 1];
      this.people.add(uid, gx, gz, pyGround, b[o + 4], kind);
      this.shadows.addPerson(gx, pyGround, gz, kind === 1 ? 0.34 : 0.42);
    }
    this.people.end();
    this.shadows.endPeople();
  }

  /** line index of an articulated bus (its look in the vehicle buffer) */
  private busLine(f: Frame, uid: number): number {
    let m = this.lineCache.get(uid);
    if (m === undefined) {
      for (let i = 0; i < f.n; i++) if (f.buf[i * 6] === uid) m = f.buf[i * 6 + 5] | 0;
      if (m !== undefined) this.lineCache.set(uid, m);
    }
    return m ?? -1;
  }

  setSignals(states: string[]): void {
    this.signalHandle.update(states);
  }

  /** free non-shared GPU buffers, InstancedMeshes, and layer-owned labels when evicted from LRU cache */
  dispose(): void {
    this.trees.dispose();
    const geos = new Set<THREE.BufferGeometry>();
    this.group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        if (obj.geometry) geos.add(obj.geometry);
        obj.dispose();
      } else if ((obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) && obj.geometry) {
        geos.add(obj.geometry);
      }
    });
    for (const g of geos) g.dispose();
    this.stage.removeLayer(this);
    this.prevVehFrame = null;
    this.prevPedFrame = null;
    this.prevVehIdx.clear();
    this.prevSecIdx.clear();
    this.prevPedIdx.clear();
    this.prevSpeed.clear();
    this.nextSpeed.clear();
    this.lineCache.clear();
  }
}

export function lampColor(ch: string): number {
  switch (ch) {
    case "G":
      return 0x00e04a;
    case "g":
      return 0x00a83a;
    case "y":
    case "Y":
    case "u":
      return 0xffb000;
    case "r":
      return 0xff1a1a;
    default:
      return 0x6b6b3a; // off
  }
}
