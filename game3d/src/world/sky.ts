// Sky, sun and haze of a June morning or a December dawn. The sun stands where it belongs in Aspern.

import * as THREE from "three";
import { SEASON_PRESETS, sunDirectionForSeason, type Season } from "./season";

export const SEASON = "Junimorgen";

/** direction to the sun (x east, y up, z south) at a local clock time in seconds */
export function sunDirection(clock: number, out = new THREE.Vector3(), season: Season = "summer"): THREE.Vector3 {
  return sunDirectionForSeason(clock, season, out);
}

export class Sky {
  readonly dome: THREE.Mesh;
  readonly haze = new THREE.Color(SEASON_PRESETS.summer.skyHaze);
  private mat: THREE.ShaderMaterial;

  constructor() {
    const p = SEASON_PRESETS.summer;
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        sun: { value: new THREE.Vector3(0, 1, 0) },
        haze: { value: this.haze },
        hazeOut: { value: this.haze.clone().convertLinearToSRGB() },
        top: { value: new THREE.Color(p.skyTop) },
        warm: { value: new THREE.Color(p.skyWarm) },
        cool: { value: new THREE.Color(p.skyCool) },
        cloudTint: { value: new THREE.Vector3(...p.cloudTint) },
        cloudShadow: { value: new THREE.Vector3(...p.cloudShadow) },
        cloudOpacity: { value: p.cloudOpacity },
        sunGlow: { value: p.sunGlow },
        drift: { value: 0 },
      },
      vertexShader: "varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `
varying vec3 vDir; uniform vec3 sun, haze, top, warm, cool; uniform vec3 hazeOut, cloudTint, cloudShadow; uniform float drift, cloudOpacity, sunGlow;
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) {
  return n2(p) * 0.52 + n2(p * 2.13 + 3.7) * 0.28 + n2(p * 4.41 + 9.2) * 0.14 + n2(p * 8.9) * 0.06;
}
void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  // Golden-hour morning sky: warm peach/rose horizon belt transitioning smoothly into crisp sky blue right above the rooftops
  vec2 horizD = normalize(vec2(d.x, d.z) + 1e-5);
  vec2 horizS = normalize(vec2(sun.x, sun.z) + 1e-5);
  float sunAz = dot(horizD, horizS) * 0.5 + 0.5;
  vec3 horizonBand = mix(mix(cool, haze, 0.55), mix(haze, warm, 0.42), sunAz);
  vec3 midSky = mix(cool, top, pow(smoothstep(0.02, 0.46, up), 0.72));
  vec3 c = mix(horizonBand, midSky, pow(smoothstep(-0.01, 0.28, up), 0.72));
  // Warm golden-rose sunrise belt wrapping gently around the lower sky, strongest toward the sun
  float tw = pow(max(dot(horizD, horizS), 0.0), 1.7);
  c = mix(c, warm, exp(-up * 9.5) * (0.16 + 0.42 * tw));
  float s = max(dot(d, sun), 0.0);
  c += warm * (pow(s, 7.0) * 0.18 + pow(s, 64.0) * 0.34 + pow(s, 1400.0) * 2.4) * sunGlow;
  // layer 1: high wispy morning cirrus streaks visible right above the roofline
  vec2 p1 = d.xz / (up + 0.18) * vec2(0.85, 2.2) + vec2(drift * 0.004, drift * 0.0015);
  float cirrus = fbm(p1 + vec2(fbm(p1 * 1.4), 0.0) * 0.6);
  c = mix(c, mix(cloudTint, warm, 0.24 + 0.30 * tw), smoothstep(0.55, 0.85, cirrus) * 0.40 * smoothstep(0.02, 0.14, up));
  // layer 2: soft scattered morning clouds with warm sunlit tops & soft blue-violet undersides
  vec2 p2 = d.xz / (up + 0.22) * 1.45 + vec2(drift * 0.008, -drift * 0.002);
  float cum = fbm(p2);
  float cumMask = smoothstep(0.53, 0.77, cum) * cloudOpacity * smoothstep(0.025, 0.16, up) * smoothstep(0.95, 0.35, up);
  vec3 cumCol = mix(cloudShadow, mix(cloudTint, warm, 0.22 * tw), smoothstep(0.53, 0.75, cum) * (0.65 + 0.35 * tw));
  c = mix(c, cumCol, cumMask);
  float seam = exp(-up * 34.0);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeOut, seam);
}`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 20), this.mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
  }

  setSeason(season: Season): void {
    const p = SEASON_PRESETS[season];
    this.haze.setHex(p.skyHaze);
    (this.mat.uniforms.hazeOut.value as THREE.Color).copy(this.haze).convertLinearToSRGB();
    (this.mat.uniforms.top.value as THREE.Color).setHex(p.skyTop);
    (this.mat.uniforms.warm.value as THREE.Color).setHex(p.skyWarm);
    (this.mat.uniforms.cool.value as THREE.Color).setHex(p.skyCool);
    (this.mat.uniforms.cloudTint.value as THREE.Vector3).set(...p.cloudTint);
    (this.mat.uniforms.cloudShadow.value as THREE.Vector3).set(...p.cloudShadow);
    this.mat.uniforms.cloudOpacity.value = p.cloudOpacity;
    this.mat.uniforms.sunGlow.value = p.sunGlow;
  }

  setSun(dir: THREE.Vector3, driftSeconds = 0): void {
    (this.mat.uniforms.sun.value as THREE.Vector3).copy(dir);
    this.mat.uniforms.drift.value = driftSeconds;
  }
}
