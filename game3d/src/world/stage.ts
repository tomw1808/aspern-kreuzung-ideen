// The stage: renderer, camera, light, sky, houses. Scenarios put their own layer on it (scene.ts); one or two layers
// are drawn at a time, side by side with a movable divider.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildBuildings, updateBuildingWindowGlow, type CityJson } from "./buildings";
import { buildSkyEnv } from "./env";
import { applyClayFade, heatmapAlpha } from "./heatmap";
import { buildLandmarks } from "./landmarks";
import { setMaterialQuality, setMaterialsSeason } from "./materials";
import { buildSchool, isSchool, updateSchoolWindowGlow } from "./school";
import { applySeasonState, SEASON_PRESETS, type Season } from "./season";
import { Sky, sunDirection } from "./sky";
import { setTreesSeason, setTreeSun, setWind } from "./trees";

export interface Layer {
  group: THREE.Group;
  /** called before this layer is drawn */
  prepare(camera: THREE.PerspectiveCamera): void;
}

export interface Pose {
  pos: [number, number, number]; // network x, network y, height
  at: [number, number, number];
  /** what to look at on a tall, narrow screen */
  narrow?: [number, number, number];
  /** where to stand on a tall, narrow screen, when turning the camera is not enough */
  narrowPos?: [number, number, number];
}

export type Quality = "high" | "low";

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly quality: Quality;
  readonly calm: boolean; // the visitor asked for less motion
  private readonly forcedHigh: boolean;
  private readonly softwareGl: boolean;
  private readonly mobileLike: boolean;
  private sky = new Sky();
  private sun = new THREE.DirectionalLight(0xffe0a8, SEASON_PRESETS.summer.sunIntensity);
  private hemi = new THREE.HemisphereLight(SEASON_PRESETS.summer.hemiSky, SEASON_PRESETS.summer.hemiGround, SEASON_PRESETS.summer.hemiIntensity);
  private sunDir = new THREE.Vector3(0.8, 0.4, 0.1);
  private season: Season = "summer";
  private envCache = new Map<Season, THREE.Texture>();
  private houses: THREE.Group | null = null;
  private flight: { t0: number; dur: number; from: [THREE.Vector3, THREE.Vector3]; to: [THREE.Vector3, THREE.Vector3]; arc: number; fov: number } | null = null;
  private fovTo = 42;
  private labels: { el: HTMLElement; pos: THREE.Vector3; layer?: Layer; always: boolean; heatmapOnly: boolean; halfWidth: number; hidden: boolean; lx: number; ly: number }[] = [];
  showLabels = false;
  fps = 0;
  private frames = 0;
  private fpsT = performance.now();
  private adaptTier = 0;
  private warmupSamples = 0;
  private lowFpsStreak = 0;
  private shadowFrame = 0;
  private shadowDirty = true;
  private viewW = 0;
  private viewH = 0;
  private readonly worldUp = new THREE.Vector3(0, 1, 0);
  private tmpCenter = new THREE.Vector3();
  private tmpRight = new THREE.Vector3();
  private tmpUp = new THREE.Vector3();
  private tmpLabel = new THREE.Vector3();
  readonly clayUniform = { value: 0 };
  heatmapAlpha = 0;
  onHeatmapAlpha: ((alpha: number) => void) | null = null;
  private lastNotifiedAlpha = -1;
  private clayFogColor = new THREE.Color(0xe3e7eb);
  /** one finger or the plain wheel belongs to the page unless the visitor chose to explore */
  explore = false;
  onWheelHint: (() => void) | null = null;

  constructor(
    private container: HTMLElement,
    readonly origin: [number, number],
  ) {
    this.calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const forced = new URLSearchParams(location.search).get("qualitaet");
    const forcedQuality = forced === "einfach" || forced === "hoch";
    this.forcedHigh = forced === "hoch";
    const mobileLike = matchMedia("(max-width: 820px), (pointer: coarse)").matches;
    this.mobileLike = mobileLike;
    const initialQuality: Quality = forced === "einfach" ? "low" : forced === "hoch" ? "high" : mobileLike ? "low" : "high";
    this.renderer = new THREE.WebGLRenderer({ antialias: initialQuality === "high", powerPreference: "high-performance" });
    let softwareGl = false;
    if (!forcedQuality) {
      try {
        const gl = this.renderer.getContext();
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        const rendererName = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? "") : String(gl.getParameter(gl.RENDERER) ?? "");
        softwareGl = /swiftshader|llvmpipe|softpipe|mesa offscreen|basic render driver/i.test(rendererName);
      } catch {
        softwareGl = false;
      }
    }
    this.softwareGl = softwareGl;
    this.quality = softwareGl ? "low" : initialQuality;
    setMaterialQuality(this.quality);
    const high = this.quality === "high";
    const initW = container.clientWidth || 1280;
    const initH = container.clientHeight || 720;
    this.renderer.setPixelRatio(this.cappedPixelRatio(initW, initH));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = SEASON_PRESETS.summer.exposure;
    this.renderer.shadowMap.enabled = high;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = high;
    if (high) {
      sunDirection(7.75 * 3600, this.sunDir, "summer");
      const env = buildSkyEnv(this.renderer, this.sunDir, "summer");
      this.envCache.set("summer", env);
      this.scene.environment = env;
      this.scene.environmentIntensity = SEASON_PRESETS.summer.envIntensity;
    }
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute("aria-label", "3D-Ansicht der Kreuzung");
    this.scene.fog = new THREE.Fog(this.sky.haze, SEASON_PRESETS.summer.fogNear, SEASON_PRESETS.summer.fogFar);
    this.scene.add(this.sky.dome, this.hemi, this.sun, this.sun.target);
    this.sun.castShadow = high;
    this.sun.shadow.mapSize.setScalar(high ? 2048 : 1024);
    this.sun.shadow.radius = 2.2;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.12;
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 5000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.maxPolarAngle = Math.PI * 0.497;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 900;
    this.controls.screenSpacePanning = false;
    this.controls.zoomToCursor = true;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    this.setExplore(false);
    this.gestures();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(container);
  }

  readonly to = (x: number, y: number): [number, number] => [x - this.origin[0], this.origin[1] - y];

  getSeason(): Season {
    return this.season;
  }

  /** Switch instantaneously between bright June morning and Vienna 5 December 07:45 dawn (zero reload). */
  setSeason(season: Season): void {
    if (this.season === season) return;
    this.season = season;
    const p = applySeasonState(season);
    this.sky.setSeason(season);
    setMaterialsSeason(season);
    setTreesSeason(season);
    this.sun.intensity = p.sunIntensity;
    this.hemi.color.setHex(p.hemiSky);
    this.hemi.groundColor.setHex(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity;
    this.renderer.toneMappingExposure = p.exposure;
    if (this.quality === "high" && !this.softwareGl) {
      let env = this.envCache.get(season);
      if (!env) {
        const refDir = sunDirection(7.75 * 3600, new THREE.Vector3(), season);
        env = buildSkyEnv(this.renderer, refDir, season);
        this.envCache.set(season, env);
      }
      this.scene.environment = env;
      this.scene.environmentIntensity = p.envIntensity;
    }
    const glow = p.windowGlow * Math.max(0, 1 - this.heatmapAlpha * 1.5);
    updateBuildingWindowGlow(glow);
    updateSchoolWindowGlow(glow);
    this.shadowDirty = true;
  }

  setExplore(on: boolean): void {
    this.explore = on;
    this.renderer.domElement.style.touchAction = on ? "none" : "pan-y";
  }

  addCity(city: CityJson): void {
    this.houses = buildBuildings(city, this.to, isSchool);
    this.houses.add(
      buildLandmarks(this.to),
      buildSchool(city, this.to, (glb) => applyClayFade(glb, this.clayUniform)),
    );
    applyClayFade(this.houses, this.clayUniform);
    this.scene.add(this.houses);
  }

  /** small name tag over a place; shown only when labels are switched on (or when heatmapOnly is active) */
  label(text: string, x: number, y: number, h: number, layer?: Layer, always = false, heatmapOnly = false): void {
    const el = document.createElement("div");
    el.className = heatmapOnly ? "label3d street" : "label3d";
    el.textContent = text;
    el.hidden = true;
    this.container.appendChild(el);
    const [gx, gz] = this.to(x, y);
    this.labels.push({ el, pos: new THREE.Vector3(gx, h, gz), layer, always, heatmapOnly, halfWidth: 0, hidden: true, lx: Number.NaN, ly: Number.NaN });
  }

  private pose(p: Pose): [THREE.Vector3, THREE.Vector3] {
    const tall = this.camera.aspect < 1;
    const pos = tall && p.narrowPos ? p.narrowPos : p.pos;
    const a = this.to(pos[0], pos[1]);
    const at = tall && p.narrow ? p.narrow : p.at;
    const b = this.to(at[0], at[1]);
    return [new THREE.Vector3(a[0], pos[2], a[1]), new THREE.Vector3(b[0], at[2], b[1])];
  }

  /** where a point of the network appears in the picture, in pixels; null behind the camera */
  screen(x: number, y: number, h: number): [number, number] | null {
    const [gx, gz] = this.to(x, y);
    this.camera.updateMatrixWorld();
    const v = new THREE.Vector3(gx, h, gz).project(this.camera);
    return v.z > 1 ? null : [((v.x + 1) / 2) * this.container.clientWidth, ((1 - v.y) / 2) * this.container.clientHeight];
  }

  /** move the camera to a pose; on narrow screens it stands further back, so the same place stays in view */
  fly(p: Pose, seconds: number): void {
    const to = this.pose(p);
    const narrow = Math.max(1, Math.min(1.75, 1.35 / this.camera.aspect));
    if (p.pos[2] > 5) to[0].sub(to[1]).multiplyScalar(narrow).add(to[1]);
    this.fovTo = p.pos[2] > 5 ? 42 : this.camera.aspect < 1 ? 64 : 50;
    if (this.calm || seconds <= 0) {
      this.camera.fov = this.fovTo;
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(to[0]);
      this.controls.target.copy(to[1]);
      this.controls.update();
      this.flight = null;
      return;
    }
    const from: [THREE.Vector3, THREE.Vector3] = [this.camera.position.clone(), this.controls.target.clone()];
    const low = Math.min(from[0].y, to[0].y);
    this.flight = { t0: performance.now(), dur: seconds * 1000, from, to, fov: this.camera.fov, arc: low < 6 ? Math.min(22, from[0].distanceTo(to[0]) * 0.2) : 0 };
  }

  get flying(): boolean {
    return this.flight !== null;
  }

  private gestures(): void {
    const el = this.renderer.domElement;
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const hit = (ev: PointerEvent, out: THREE.Vector3): boolean => {
      const r = el.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      return ray.ray.intersectPlane(ground, out) !== null;
    };
    const anchor = new THREE.Vector3();
    const now = new THREE.Vector3();
    let active = false;
    // left drag without a modifier key holds the ground under the cursor; with a key or the right button it turns
    this.container.addEventListener(
      "pointerdown",
      (ev) => {
        if (ev.target !== el) return;
        this.flight = null;
        if (ev.pointerType === "touch" || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || this.camera.position.y < 6) return;
        if (!hit(ev, anchor)) return;
        ev.stopPropagation();
        ev.preventDefault();
        active = true;
        el.style.cursor = "grabbing";
      },
      { capture: true },
    );
    addEventListener("pointermove", (ev: PointerEvent) => {
      if (!active || !hit(ev, now)) return;
      const d = anchor.clone().sub(now);
      if (d.length() > 400) return;
      const t = this.controls.target.clone().add(d);
      if (Math.hypot(t.x, t.z) > 380) return;
      this.camera.position.add(d);
      this.controls.target.copy(t);
      this.camera.updateMatrixWorld();
    });
    addEventListener("pointerup", () => {
      active = false;
      el.style.cursor = "";
    });
    this.container.addEventListener(
      "wheel",
      (ev) => {
        if (ev.target !== el) return;
        if (this.explore || ev.ctrlKey || ev.metaKey) {
          this.flight = null;
          return;
        }
        ev.stopPropagation(); // the page scrolls
        this.onWheelHint?.();
      },
      { capture: true },
    );
  }

  zoom(f: number): void {
    this.flight = null;
    const d = this.camera.position.clone().sub(this.controls.target);
    const L = Math.max(this.controls.minDistance, Math.min(this.controls.maxDistance, d.length() * f));
    this.camera.position.copy(this.controls.target).add(d.setLength(L));
  }

  /** remove a scenario layer and its layer-owned 3D labels from the stage */
  removeLayer(layer: Layer): void {
    if (this.shown === layer) this.shown = null;
    this.scene.remove(layer.group);
    const kept: typeof this.labels = [];
    for (const l of this.labels) {
      if (l.layer === layer) l.el.remove();
      else kept.push(l);
    }
    this.labels = kept;
  }

  private cappedPixelRatio(w: number, h: number): number {
    const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
    const high = this.quality === "high";
    // Tier 0 keeps full crisp Retina sharpness on fast GPUs & phones; only desktop low/software or stepped-down GPUs apply a pixel budget.
    if (this.adaptTier === 0) {
      if (high) return Math.min(dpr, 1.75);
      if (this.mobileLike && !this.softwareGl) return Math.min(dpr, 1.5);
      const budgetPr = Math.sqrt(1_050_000 / Math.max(1, w * h));
      return Math.max(0.5, Math.min(Math.min(dpr, 0.85), budgetPr));
    }
    const maxPixels = this.adaptTier === 1 ? 2_100_000 : this.adaptTier === 2 ? 1_250_000 : 850_000;
    const maxPr = Math.min(dpr, this.adaptTier === 1 ? 1.25 : 1.0);
    const budgetPr = Math.sqrt(maxPixels / Math.max(1, w * h));
    return Math.max(0.5, Math.min(maxPr, budgetPr));
  }

  private applyResolution(): void {
    const w = this.viewW || this.container.clientWidth;
    const h = this.viewH || this.container.clientHeight;
    if (!w || !h) return;
    const pr = this.cappedPixelRatio(w, h);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
  }

  private resize(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.viewW = w;
    this.viewH = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const pr = this.cappedPixelRatio(w, h);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    for (const l of this.labels) {
      l.halfWidth = 0;
      l.lx = Number.NaN;
      l.ly = Number.NaN;
    }
  }

  private light(clock: number): void {
    sunDirection(clock, this.sunDir, this.season);
    this.sky.setSun(this.sunDir, this.calm ? 0 : performance.now() / 1000);
    setTreeSun(this.sunDir);
    const [sr, sg, sb] = SEASON_PRESETS[this.season].sunColor;
    this.sun.color.setRGB(sr, sg, sb);
    if (!this.sun.castShadow) {
      this.sun.target.position.set(this.controls.target.x, 0, this.controls.target.z);
      this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 330);
      return;
    }
    const dist = this.camera.position.distanceTo(this.controls.target);
    const maxShadow = this.heatmapAlpha > 0.1 ? 420 : this.quality === "high" ? 145 : 100;
    const half = THREE.MathUtils.clamp(dist * 0.95, 28, maxShadow);
    const cam = this.sun.shadow.camera;
    if (Math.abs(cam.right - half) > half * 0.06) {
      cam.left = cam.bottom = -half;
      cam.right = cam.top = half;
      cam.near = 10;
      cam.far = 700;
      cam.updateProjectionMatrix();
    }
    // centre a little in front of the viewer, snapped to whole shadow texels so edges do not crawl
    const c = this.tmpCenter.copy(this.controls.target).lerp(this.camera.position, 0.12);
    c.y = 0;
    const px = (2 * cam.right) / this.sun.shadow.mapSize.x;
    const right = this.tmpRight.crossVectors(this.worldUp, this.sunDir).normalize();
    const up = this.tmpUp.crossVectors(this.sunDir, right);
    const a = Math.round(c.dot(right) / px) * px;
    const b = Math.round(c.dot(up) / px) * px;
    c.copy(right).multiplyScalar(a).addScaledVector(up, b);
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(this.sunDir, 330);
  }

  private shown: Layer | null = null;
  /** left and right layer with the divider at `split` (share of the width); one layer alone if `right` is null */
  render(left: Layer, right: Layer | null, split: number, clock: number): void {
    const now = performance.now();
    let projDirty = false;
    if (this.flight) {
      const f = this.flight;
      const s = Math.min(1, (now - f.t0) / f.dur);
      const e = s * s * s * (s * (6 * s - 15) + 10);
      this.camera.position.lerpVectors(f.from[0], f.to[0], e);
      this.camera.position.y += Math.sin(Math.PI * e) * f.arc;
      this.controls.target.lerpVectors(f.from[1], f.to[1], e);
      const nextFov = f.fov + (this.fovTo - f.fov) * e;
      if (this.camera.fov !== nextFov) {
        this.camera.fov = nextFov;
        projDirty = true;
      }
      if (s >= 1) this.flight = null;
    }
    const wantNear = this.camera.position.y < 8 ? 0.15 : 1;
    if (this.camera.near !== wantNear) {
      this.camera.near = wantNear;
      projDirty = true;
    }
    if (projDirty) this.camera.updateProjectionMatrix();
    this.controls.update();
    if (this.camera.position.y < 0.6) this.camera.position.y = 0.6;
    const alpha = heatmapAlpha(this.camera.position.y);
    this.heatmapAlpha = alpha;
    this.clayUniform.value = alpha;
    const preset = SEASON_PRESETS[this.season];
    const winGlow = preset.windowGlow * Math.max(0, 1 - alpha * 1.5);
    updateBuildingWindowGlow(winGlow);
    updateSchoolWindowGlow(winGlow);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = THREE.MathUtils.lerp(preset.fogNear, 680, alpha);
      this.scene.fog.far = THREE.MathUtils.lerp(preset.fogFar, 2370, alpha);
      this.scene.fog.color.copy(this.sky.haze).lerp(this.clayFogColor, alpha * 0.85);
    }
    if (Math.abs(alpha - this.lastNotifiedAlpha) > 0.004) {
      this.lastNotifiedAlpha = alpha;
      this.onHeatmapAlpha?.(alpha);
    }
    this.sky.dome.position.copy(this.camera.position);
    if (!this.calm) setWind(now / 1000);
    this.light(clock);
    const w = this.viewW || this.container.clientWidth;
    const h = this.viewH || this.container.clientHeight;
    const updateShadowThisFrame = this.renderer.shadowMap.enabled && (this.shadowDirty || right !== null || (++this.shadowFrame & 1) === 0);
    if (updateShadowThisFrame) this.shadowDirty = false;
    const draw = (l: Layer, x0: number, x1: number) => {
      if (x1 - x0 < 1) return;
      // whatever was drawn before goes, also a state that is in neither layer any more
      const switched = this.shown !== l;
      if (switched) {
        if (this.shown) this.shown.group.visible = false;
        l.group.visible = true;
        this.shown = l;
      }
      if (this.renderer.shadowMap.enabled && (updateShadowThisFrame || switched)) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      l.prepare(this.camera);
      this.renderer.setScissor(x0, 0, x1 - x0, h);
      this.renderer.render(this.scene, this.camera);
    };
    this.renderer.setScissorTest(right !== null);
    const x = Math.round(w * split);
    if (!right) draw(left, 0, w);
    else {
      draw(left, 0, x);
      draw(right, x, w);
    }
    for (let i = 0; i < this.labels.length; i++) {
      const l = this.labels[i];
      const p = this.tmpLabel.copy(l.pos).project(this.camera);
      const px = ((p.x + 1) / 2) * w;
      const own = !l.layer || (l.layer === left && (!right || px < x)) || (l.layer === right && px >= x);
      const show = l.heatmapOnly
        ? this.heatmapAlpha > 0.35
        : this.showLabels || (l.always && this.camera.position.y > 8 && this.heatmapAlpha < 0.7);
      const wantHidden = !(show && own && p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1);
      if (wantHidden !== l.hidden) {
        l.hidden = wantHidden;
        l.el.hidden = wantHidden;
      }
      if (wantHidden) continue;
      if (l.halfWidth === 0) l.halfWidth = l.el.offsetWidth / 2 + 8;
      const lx = Math.round(Math.max(l.halfWidth, Math.min(w - l.halfWidth, px))); // never cut off at the edge
      const ly = Math.round(((1 - p.y) / 2) * h);
      if (lx !== l.lx || ly !== l.ly) {
        l.lx = lx;
        l.ly = ly;
        l.el.style.transform = `translate(${lx}px, ${ly}px) translate(-50%, -100%)`;
      }
    }
    this.frames++;
    if (now - this.fpsT > 1000) {
      this.fps = (this.frames * 1000) / (now - this.fpsT);
      this.frames = 0;
      this.fpsT = now;
      if (!this.forcedHigh) {
        if (this.warmupSamples < 2) {
          this.warmupSamples++;
        } else if (this.flying && this.fps >= 18) {
          this.lowFpsStreak = 0;
        } else if (this.adaptTier === 0) {
          this.lowFpsStreak = this.fps < 28 ? this.lowFpsStreak + 1 : 0;
          if (this.lowFpsStreak >= 3) {
            this.adaptTier = 1;
            this.lowFpsStreak = 0;
            this.applyResolution();
            if (this.renderer.shadowMap.enabled && this.sun.shadow.mapSize.x > 1024) {
              this.sun.shadow.mapSize.setScalar(1024);
              this.sun.shadow.map?.dispose();
              this.sun.shadow.map = null;
              this.shadowDirty = true;
            }
          }
        } else if (this.adaptTier === 1) {
          this.lowFpsStreak = this.fps < 24 ? this.lowFpsStreak + 1 : 0;
          if (this.lowFpsStreak >= 3) {
            this.adaptTier = 2;
            this.lowFpsStreak = 0;
            this.applyResolution();
            if (this.renderer.shadowMap.enabled) {
              this.renderer.shadowMap.enabled = false;
              this.sun.castShadow = false;
              this.sun.shadow.map?.dispose();
              this.sun.shadow.map = null;
            }
          }
        } else if (this.adaptTier === 2) {
          this.lowFpsStreak = this.fps < 20 ? this.lowFpsStreak + 1 : 0;
          if (this.lowFpsStreak >= 3) {
            this.adaptTier = 3;
            this.lowFpsStreak = 0;
            this.applyResolution();
          }
        }
      }
    }
  }
}
