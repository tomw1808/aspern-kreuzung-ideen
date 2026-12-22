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
  // Morning sky gradient: warm sunlit horizon towards east, cool blue away from sun
  vec2 horizD = normalize(vec2(d.x, d.z) + 1e-5);
  vec2 horizS = normalize(vec2(sun.x, sun.z) + 1e-5);
  float sunAz = dot(horizD, horizS) * 0.5 + 0.5;
  vec3 horizonBand = mix(cool, mix(haze, warm, 0.32), sunAz);
  vec3 c = mix(horizonBand, top, pow(smoothstep(-0.02, 0.64, up), 0.72));
  float tw = pow(max(dot(horizD, horizS), 0.0), 2.2);
  c = mix(c, warm, exp(-up * 8.5) * 0.44 * tw);
  float s = max(dot(d, sun), 0.0);
  c += warm * (pow(s, 6.0) * 0.22 + pow(s, 60.0) * 0.36 + pow(s, 1800.0) * 3.0) * sunGlow;
  // layer 1: high wispy morning cirrus streaks
  vec2 p1 = d.xz / (up + 0.16) * vec2(0.85, 2.2) + vec2(drift * 0.004, drift * 0.0015);
  float cirrus = fbm(p1 + vec2(fbm(p1 * 1.4), 0.0) * 0.6);
  c = mix(c, mix(cloudTint * 0.96, mix(cloudTint, warm, 0.35), tw), smoothstep(0.56, 0.86, cirrus) * 0.38 * smoothstep(0.03, 0.24, up));
  // layer 2: soft scattered clouds with lit tops & cool shadow undersides
  vec2 p2 = d.xz / (up + 0.22) * 1.45 + vec2(drift * 0.008, -drift * 0.002);
  float cum = fbm(p2);
  float cumMask = smoothstep(0.54, 0.78, cum) * cloudOpacity * smoothstep(0.05, 0.26, up) * smoothstep(0.95, 0.35, up);
  vec3 cumCol = mix(cloudShadow, cloudTint, smoothstep(0.54, 0.76, cum) * (0.65 + 0.35 * tw));
  c = mix(c, cumCol, cumMask);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // blend seamlessly into the scene fog colour at the horizon
  gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeOut, exp(-up * 15.0));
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
