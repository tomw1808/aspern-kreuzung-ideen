// Procedural sky PMREM environment map per season for subtle PBR reflections on vehicles, damp asphalt, glass and stone.
// Zero external image files; generated lazily once per season and cached by Stage.

import * as THREE from "three";
import { SEASON_PRESETS, type Season } from "./season";

export function buildSkyEnv(renderer: THREE.WebGLRenderer, sunDir: THREE.Vector3, season: Season = "summer"): THREE.Texture {
  const p = SEASON_PRESETS[season];
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      sun: { value: sunDir.clone().normalize() },
      top: { value: new THREE.Color(p.envTop) },
      haze: { value: new THREE.Color(p.envHaze) },
      warm: { value: new THREE.Color(p.envWarm) },
      ground: { value: new THREE.Color(p.envGround) },
      sunGlow: { value: p.sunGlow },
    },
    vertexShader: "varying vec3 vD; void main() { vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
varying vec3 vD; uniform vec3 sun, top, haze, warm, ground; uniform float sunGlow;
void main() {
  vec3 d = normalize(vD);
  vec3 col;
  if (d.y >= 0.0) {
    col = mix(haze, top, pow(smoothstep(0.0, 0.72, d.y), 0.72));
    float s = max(dot(d, sun), 0.0);
    col += warm * (pow(s, 5.0) * 0.28 + pow(s, 48.0) * 0.75 + pow(s, 400.0) * 2.2) * sunGlow;
  } else {
    col = mix(haze * 0.85, ground, smoothstep(0.0, 0.35, -d.y));
  }
  gl_FragColor = vec4(col, 1.0);
}`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), mat);
  envScene.add(dome);
  const rt = pmrem.fromScene(envScene, 0.02, 0.1, 100);
  dome.geometry.dispose();
  mat.dispose();
  pmrem.dispose();
  return rt.texture;
}
