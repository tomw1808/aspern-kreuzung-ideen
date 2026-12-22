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
    skyTop: 0x2867b2,
    skyHaze: 0xd5e0e7,
    skyWarm: 0xffdfa6,
    skyCool: 0xbcd0e2,
    envTop: 0x2f6fb8,
    envHaze: 0xd2dde4,
    envWarm: 0xffdfa8,
    envGround: 0x73796c,
    sunIntensity: 5.4,
    sunColor: [1.0, 0.89, 0.72],
    hemiSky: 0xbcd4f2,
    hemiGround: 0x94946e,
    hemiIntensity: 1.6,
    exposure: 1.0,
    envIntensity: 0.72,
    fogNear: 130,
    fogFar: 820,
    cloudTint: [1.0, 0.98, 0.94],
    cloudShadow: [0.82, 0.86, 0.92],
    cloudOpacity: 0.52,
    sunGlow: 1.0,
    windowGlow: 0.0,
  },
  winter: {
    id: "winter",
    label: "Wintermorgen (Dez.)",
    // Authentic Vienna 07:45 on 5 December: cool steel-blue twilight zenith, pale rose-amber ESE horizon, misty dawn
    skyTop: 0x162944,
    skyHaze: 0x5c6f85,
    skyWarm: 0xe6a16c,
    skyCool: 0x3b4f69,
    envTop: 0x1c3252,
    envHaze: 0x5f738a,
    envWarm: 0xe8a874,
    envGround: 0x262c36,
    sunIntensity: 1.85,
    sunColor: [1.0, 0.77, 0.56],
    hemiSky: 0x7090bd,
    hemiGround: 0x3e4656,
    hemiIntensity: 1.18,
    exposure: 1.06,
    envIntensity: 0.72,
    fogNear: 78,
    fogFar: 460,
    cloudTint: [0.76, 0.72, 0.74],
    cloudShadow: [0.34, 0.42, 0.52],
    cloudOpacity: 0.62,
    sunGlow: 0.65,
    windowGlow: 1.0,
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

const LAT = (48.216 * Math.PI) / 180;
const LON = 16.483;
const JUNE_DECL = (23.3 * Math.PI) / 180;

/** Direction to the sun (x east, y up, z south) at a local clock time in seconds.
 *  Summer: real mid-June Vienna solar position (UTC+2).
 *  Winter: authentic low ESE December dawn sun (~10.5-11.5 deg elevation so dawn shadows and damp reflections read clearly). */
export function sunDirectionForSeason(clock: number, season: Season, out = new THREE.Vector3()): THREE.Vector3 {
  if (season === "summer") {
    const solar = clock / 3600 - 2 + LON / 15;
    const H = ((solar - 12) * Math.PI) / 12;
    const sinAlt = Math.sin(LAT) * Math.sin(JUNE_DECL) + Math.cos(LAT) * Math.cos(JUNE_DECL) * Math.cos(H);
    const east = -Math.cos(JUNE_DECL) * Math.sin(H);
    const north = Math.cos(LAT) * Math.sin(JUNE_DECL) - Math.sin(LAT) * Math.cos(JUNE_DECL) * Math.cos(H);
    return out.set(east, sinAlt, -north).normalize();
  }
  // 5 December ~07:40-08:00 CET: low ESE sunrise angle (azimuth ~121 deg -> east-southeast, elevation ~10.8-11.8 deg)
  const hrs = clock / 3600;
  const elev = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(10.8 + (hrs - 7.67) * 2.4, 9.5, 13.0));
  const az = THREE.MathUtils.degToRad(121 + (hrs - 7.67) * 11.0); // clockwise from north: 90=E, 121=ESE
  const cosE = Math.cos(elev);
  return out.set(Math.sin(az) * cosE, Math.sin(elev), -Math.cos(az) * cosE).normalize();
}
