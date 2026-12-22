import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { heatmapAlpha } from "../src/world/heatmap";
import { applySeasonState, getSeason, onSeasonChange, SEASON_PRESETS, seasonUniform, sunDirectionForSeason } from "../src/world/season";
import { Sky } from "../src/world/sky";
import { VehicleLights } from "../src/world/vehicleLights";

describe("season theme controller (Sommermorgen <-> Wintermorgen Dez.)", () => {
  it("defaults to summer and restores exact summer state after winter round-trip", () => {
    expect(getSeason()).toBe("summer");
    expect(seasonUniform.value).toBe(0);

    const events: string[] = [];
    const off = onSeasonChange((s) => events.push(s));
    const winter = applySeasonState("winter");
    expect(getSeason()).toBe("winter");
    expect(seasonUniform.value).toBe(1);
    expect(winter.windowGlow).toBeGreaterThan(0);
    expect(winter.fogNear).toBeLessThan(SEASON_PRESETS.summer.fogNear);

    const summer = applySeasonState("summer");
    expect(getSeason()).toBe("summer");
    expect(seasonUniform.value).toBe(0);
    expect(summer.windowGlow).toBe(0);
    expect(events).toEqual(["winter", "summer"]);
    off();
  });

  it("places winter 07:45 sun at authentic low ESE dawn elevation (~10-12 deg) vs high June morning sun", () => {
    const t = 7.75 * 3600;
    const sum = sunDirectionForSeason(t, "summer", new THREE.Vector3());
    const win = sunDirectionForSeason(t, "winter", new THREE.Vector3());
    const sumDeg = THREE.MathUtils.radToDeg(Math.asin(sum.y));
    const winDeg = THREE.MathUtils.radToDeg(Math.asin(win.y));
    expect(sumDeg).toBeGreaterThan(22);
    expect(winDeg).toBeGreaterThanOrEqual(9.5);
    expect(winDeg).toBeLessThanOrEqual(13.0);
    expect(win.x).toBeGreaterThan(0.5); // rising in the east-southeast
    expect(win.z).toBeGreaterThan(0.2); // south of due east in Vienna December
  });

  it("switches Sky dome palette cleanly between summer and winter and back", () => {
    const sky = new Sky();
    const summerHex = sky.haze.getHex();
    expect(summerHex).toBe(SEASON_PRESETS.summer.skyHaze);

    sky.setSeason("winter");
    expect(sky.haze.getHex()).toBe(SEASON_PRESETS.winter.skyHaze);
    expect(sky.haze.getHex()).not.toBe(summerHex);

    sky.setSeason("summer");
    expect(sky.haze.getHex()).toBe(summerHex);
  });

  it("populates instanced winter headlights/cones/taillights/cabin glow and fades them out for clay Verkehrskarte", () => {
    const root = new THREE.Group();
    const lights = new VehicleLights(root);
    lights.begin();
    lights.addHeadlights(0, 0, 0, 2.2, 0.9, 0.62);
    lights.addTaillights(0, 0, 0, 2.2, 0.9, 0.72);
    lights.addCabinGlow(10, 0, 0, 12, 2.5, 1.88);
    lights.addBikeLight(-5, 2, 0);
    lights.end();

    // Every light mesh is opted out of clay shader patching
    for (const ch of root.children) expect(ch.userData.noClay).toBe(true);

    // At zoomed-out Verkehrskarte altitude (310 m), heatmapAlpha == 1 -> winter visibility factor == 0
    const alphaZoomedOut = heatmapAlpha(310);
    expect(alphaZoomedOut).toBe(1);
    const winterAtZoom = Math.max(0, 1 - alphaZoomedOut * 1.6);
    expect(winterAtZoom).toBe(0);

    lights.setWinterStrength(1);
    expect(root.children.filter((c) => c.visible).length).toBe(root.children.length);
    lights.setWinterStrength(winterAtZoom);
    // brakeMesh + blinkMesh remain visible; the 4 winter-only meshes (head, tail, cone, cabin) hide cleanly
    expect(root.children.filter((c) => !c.visible).length).toBe(4);
  });
});
