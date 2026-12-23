// Season & lighting presets: bright June morning (default) vs authentic Vienna 5 December 07:45 dawn.
// Pure data + shared uniform helpers so both Three.js world modules and headless unit tests can consume them.

import * as THREE from "three";

export type Season = "summer" | "winter";

export interface SeasonPreset {
  id: Season;
  label: string;
  skyTop: number;
  skyHaze: number;
  skyWarm: number;
  skyCool: number;
  envTop: number;
  envHaze: number;
  envWarm: number;
  envGround: number;
  sunIntensity: number;
  sunColor: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  exposure: number;
  envIntensity: number;
  fogNear: number;
  fogFar: number;
  cloudTint: [number, number, number];
  cloudShadow: [number, number, number];
  cloudOpacity: number;
  sunGlow: number;
  windowGlow: number;
}

export const SEASON_PRESETS: Record<Season, SeasonPreset> = {
  summer: {
    id: "summer",
    label: "Sommermorgen",
    // Golden-hour morning sky: clear cerulean blue above, soft warm peach-rose glow along the horizon
    skyTop: 0x1c529c,
    skyHaze: 0xe6c8b6,
    skyWarm: 0xff9b6a,
    skyCool: 0x6b9dd4,
    envTop: 0x245da8,
    envHaze: 0xdfc4b4,
    envWarm: 0xffaa78,
    envGround: 0x525a4e,
    sunIntensity: 3.35,
    sunColor: [1.0, 0.87, 0.70],
    hemiSky: 0x86b3e8,
    hemiGround: 0x525a4e,
    hemiIntensity: 0.78,
    exposure: 0.96,
    envIntensity: 0.58,
    fogNear: 340,
    fogFar: 1650,
    cloudTint: [1.0, 0.92, 0.85],
    cloudShadow: [0.56, 0.66, 0.82],
    cloudOpacity: 0.54,
    sunGlow: 1.0,
    windowGlow: 0.0,
  },
  winter: {
    id: "winter",
    label: "Wintermorgen (Dez.)",
    // Authentic Vienna 07:45 on 5 December: deep steel-blue twilight zenith, low rose-amber SE sunrise, misty grey-brown horizon
    skyTop: 0x0d1c35,
    skyHaze: 0x5d5f6a,
    skyWarm: 0xf08c54,
    skyCool: 0x2c3f5a,
    envTop: 0x152946,
    envHaze: 0x565a66,
    envWarm: 0xee925c,
    envGround: 0x282625,
    sunIntensity: 1.75,
    sunColor: [1.0, 0.68, 0.42],
    hemiSky: 0x5379b5,
    hemiGround: 0x2b2928,
    hemiIntensity: 0.68,
    exposure: 0.98,
    envIntensity: 0.55,
    fogNear: 110,
    fogFar: 580,
    cloudTint: [0.86, 0.68, 0.62],
    cloudShadow: [0.24, 0.30, 0.42],
    cloudOpacity: 0.62,
    sunGlow: 0.95,
    windowGlow: 1.15,
  },
};

export const seasonUniform = { value: 0 };

let currentSeason: Season = "summer";
const listeners = new Set<(s: Season) => void>();

export function getSeason(): Season {
  return currentSeason;
}

export function onSeasonChange(fn: (s: Season) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function applySeasonState(season: Season): SeasonPreset {
  currentSeason = season;
  seasonUniform.value = season === "winter" ? 1 : 0;
  for (const fn of listeners) fn(season);
  return SEASON_PRESETS[season];
}

/** Direction to the sun (x east, y up, z south) at a local clock time in seconds.
 *  Summer: Vienna school morning (sun clearly up ~27-30 deg in ESE so warm light sculpts both south and east facades).
 *  Winter: authentic low SE December sunrise (~6.5-8.5 deg elevation, casting long amber dawn shadows across the square). */
export function sunDirectionForSeason(clock: number, season: Season, out = new THREE.Vector3()): THREE.Vector3 {
  const hrs = clock / 3600;
  if (season === "summer") {
    // Authentic Vienna May/June morning around 07:45-08:00: sun well up (~27-30 deg) in East-Southeast (~102-108 deg)
    const elev = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(27.5 + (hrs - 7.75) * 8.5, 22.0, 38.0));
    const az = THREE.MathUtils.degToRad(104 + (hrs - 7.75) * 14.0); // clockwise from north: 90=E, 104=ESE
    const cosE = Math.cos(elev);
    return out.set(Math.sin(az) * cosE, Math.sin(elev), -Math.cos(az) * cosE).normalize();
  }
  // 5 December ~07:40-08:00 CET: very low SE sunrise (~6.5-8.5 deg elevation, azimuth ~124 deg)
  const elev = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(7.2 + (hrs - 7.75) * 3.0, 6.0, 9.5));
  const az = THREE.MathUtils.degToRad(124 + (hrs - 7.75) * 11.0); // clockwise from north: 124=ESE/SE
  const cosE = Math.cos(elev);
  return out.set(Math.sin(az) * cosE, Math.sin(elev), -Math.cos(az) * cosE).normalize();
}
