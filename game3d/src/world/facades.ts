// Procedural 256x256 Viennese facade styles (Altbau, Siedlungsbau, Modern, School, Ground-floor Shopfront)
// with matching PBR roughness, bump, and winter-dawn emissive maps.
// Plaster stays white so per-building vertex colours tint each house; no names, brands or signage.

import * as THREE from "three";
import { canvasTexture, random } from "./materials";

export type FacadeStyle = "altbau" | "siedlung" | "modern" | "school" | "shop";

function dataCanvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  draw(el.getContext("2d")!);
  const t = new THREE.CanvasTexture(el);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function plasterNoise(c: CanvasRenderingContext2D, seed: number, strength = 0.065): void {
  const rnd = random(seed);
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1500; i++) {
    c.fillStyle = `rgba(110,100,86,${rnd() * strength})`;
    c.fillRect(rnd() * 256, rnd() * 256, 2 + rnd() * 12, 1.5 + rnd() * 5);
  }
}

function windowGlass(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number, warmTint = false): void {
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, warmTint ? "#293848" : "#223244");
  g.addColorStop(0.42, warmTint ? "#58718a" : "#4f6882");
  g.addColorStop(1, "#1a2430");
  c.fillStyle = g;
  c.fillRect(x, y, w, h);
  // Crisp sky-catch reflection wedge
  c.fillStyle = "rgba(232,242,252,0.22)";
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x + w * 0.72, y);
  c.lineTo(x, y + h * 0.56);
  c.closePath();
  c.fill();
  // Soft interior curtain / Venetian blind hint
  const rnd = random(seed);
  if (rnd() > 0.32) {
    c.fillStyle = "rgba(238,232,218,0.24)";
    c.fillRect(x + w * 0.7, y + 3, w * 0.26, h * 0.8);
  }
}

export function facadeTexture(style: FacadeStyle): THREE.Texture {
  return canvasTexture(256, 256, (c) => {
    if (style === "altbau") {
      plasterNoise(c, 101, 0.07);
      // Horizontal rustication & storey cornice with subtle cast shadow
      c.fillStyle = "rgba(95,86,74,0.22)";
      c.fillRect(0, 0, 256, 11);
      c.fillStyle = "rgba(255,255,255,0.55)";
      c.fillRect(0, 11, 256, 4);
      c.fillStyle = "rgba(90,82,72,0.18)";
      c.fillRect(0, 246, 256, 10);
      const [x, y, w, h] = [70, 50, 116, 146];
      // Raised stucco surround & top cornice pediment + deeper shadow
      c.fillStyle = "#e6e0d4";
      c.fillRect(x - 14, y - 14, w + 28, h + 22);
      c.fillStyle = "#d4cdc0";
      c.fillRect(x - 21, y - 23, w + 42, 12);
      c.fillStyle = "rgba(52,46,38,0.38)";
      c.fillRect(x - 19, y - 11, w + 38, 6);
      // Deep reveal & shadow under lintel
      c.fillStyle = "#69635a";
      c.fillRect(x, y, w, 12);
      c.fillStyle = "#f4f1ea";
      c.fillRect(x, y + 7, w, h - 7);
      // Tall Viennese Kastenfenster (4 panes with transoms)
      const pw = (w - 20) / 2;
      for (let i = 0; i < 2; i++) {
        const px = x + 7 + i * (pw + 6);
        windowGlass(c, px, y + 12, pw, h * 0.26, 200 + i, true);
        windowGlass(c, px, y + 18 + h * 0.26, pw, h * 0.74 - 28, 210 + i, true);
      }
      // Projecting stone sill + corbel drop shadow
      c.fillStyle = "#c9c2b4";
      c.fillRect(x - 18, y + h + 4, w + 36, 10);
      c.fillStyle = "rgba(50,45,38,0.36)";
      c.fillRect(x - 15, y + h + 14, w + 30, 8);
      return;
    }

    if (style === "siedlung") {
      plasterNoise(c, 202, 0.06);
      c.fillStyle = "rgba(95,88,80,0.16)";
      c.fillRect(0, 249, 256, 7);
      const [x, y, w, h] = [66, 56, 124, 128];
      c.fillStyle = "#dcd6ca";
      c.fillRect(x - 10, y - 10, w + 20, h + 18);
      c.fillStyle = "#746f66";
      c.fillRect(x, y, w, 10);
      c.fillStyle = "#f7f5f0";
      c.fillRect(x, y + 7, w, h - 7);
      const pw = (w - 20) / 2;
      for (let i = 0; i < 2; i++) {
        const px = x + 7 + i * (pw + 6);
        windowGlass(c, px, y + 12, pw, h - 22, 300 + i, false);
      }
      c.fillStyle = "#ece9e1";
      c.fillRect(x + 6, y + 12 + (h - 22) * 0.3, w - 12, 5);
      c.fillStyle = "#bfb8aa";
      c.fillRect(x - 14, y + h + 4, w + 28, 9);
      c.fillStyle = "rgba(50,46,40,0.30)";
      c.fillRect(x - 12, y + h + 13, w + 24, 6);
      return;
    }

    if (style === "modern") {
      plasterNoise(c, 303, 0.04);
      c.fillStyle = "rgba(72,78,84,0.24)";
      c.fillRect(0, 247, 256, 9);
      const [x, y, w, h] = [34, 62, 188, 120];
      c.fillStyle = "#6e7378";
      c.fillRect(x - 4, y - 4, w + 8, h + 8);
      c.fillStyle = "#343a40";
      c.fillRect(x, y, w, h);
      const pw = (w - 24) / 3;
      for (let i = 0; i < 3; i++) {
        windowGlass(c, x + 6 + i * (pw + 6), y + 6, pw, h - 12, 400 + i, false);
      }
      c.fillStyle = "#b0b4b8";
      c.fillRect(x - 6, y + h + 2, w + 12, 6);
      c.fillStyle = "rgba(40,44,48,0.28)";
      c.fillRect(x - 5, y + h + 8, w + 10, 5);
      return;
    }

    if (style === "shop") {
      // Viennese Grätzl ground-floor shopfront: dark timber/slate surround, wide display glass, striped canvas awning
      plasterNoise(c, 505, 0.06);
      // Stone fascia frieze & plinth strip
      c.fillStyle = "#d9d2c4";
      c.fillRect(0, 0, 256, 26);
      c.fillStyle = "rgba(45,42,38,0.28)";
      c.fillRect(0, 26, 256, 5);
      // Dark architectural shopfront frame
      const [x, y, w, h] = [18, 38, 220, 198];
      c.fillStyle = "#383e42";
      c.fillRect(x - 6, y - 6, w + 12, h + 16);
      // Lower stallriser panel
      c.fillStyle = "#484f54";
      c.fillRect(x, y + h - 38, w, 38);
      c.fillStyle = "rgba(255,255,255,0.08)";
      c.fillRect(x + 8, y + h - 32, w - 16, 24);
      // Display glass (warm cozy interior tint behind crisp reflection)
      const gh = h - 46;
      const g = c.createLinearGradient(0, y + 6, 0, y + 6 + gh);
      g.addColorStop(0, "#1f2a33");
      g.addColorStop(0.55, "#42535e");
      g.addColorStop(1, "#5c4d3c");
      c.fillStyle = g;
      c.fillRect(x + 6, y + 6, w - 12, gh);
      // Subtle interior warm shelving / counter silhouette
      c.fillStyle = "rgba(240,206,148,0.20)";
      c.fillRect(x + 14, y + 6 + gh * 0.56, w - 28, gh * 0.36);
      // Bright diagonal storefront reflection
      c.fillStyle = "rgba(235,244,252,0.22)";
      c.beginPath();
      c.moveTo(x + 6, y + 6);
      c.lineTo(x + w * 0.62, y + 6);
      c.lineTo(x + 6, y + 6 + gh * 0.72);
      c.closePath();
      c.fill();
      // Vertical slim dark mullion + doorway split
      c.fillStyle = "#2b3034";
      c.fillRect(x + w * 0.68, y + 4, 8, h - 6);
      // Subtle warm-striped canvas awning over the display window + drop shadow
      c.fillStyle = "rgba(25,24,22,0.42)";
      c.fillRect(x - 2, y + 36, w + 4, 14);
      for (let i = 0; i < 11; i++) {
        c.fillStyle = i % 2 === 0 ? "#8e4a3b" : "#ede6d6";
        c.fillRect(x - 4 + i * 20.8, y + 4, 20.8, 32);
      }
      // Scalloped awning bottom trim
      c.fillStyle = "#6c362a";
      c.fillRect(x - 4, y + 33, w + 8, 4);
      // Sidewalk contact plinth
      c.fillStyle = "#7e7a72";
      c.fillRect(0, 240, 256, 16);
      return;
    }

    // school (non-Volksschule school buildings)
    plasterNoise(c, 404, 0.055);
    const [x, y, w, h] = [44, 38, 168, 152];
    c.fillStyle = "#d8d2c6";
    c.fillRect(x - 10, y - 10, w + 20, h + 18);
    c.fillStyle = "#736e65";
    c.fillRect(x, y, w, 10);
    c.fillStyle = "#f7f5f0";
    c.fillRect(x, y + 7, w, h - 7);
    const pw = (w - 24) / 3;
    for (let i = 0; i < 3; i++) {
      const px = x + 6 + i * (pw + 6);
      windowGlass(c, px, y + 12, pw, h * 0.27, 500 + i, true);
      windowGlass(c, px, y + 20 + h * 0.27, pw, h * 0.73 - 30, 510 + i, true);
    }
    c.fillStyle = "#bdb6a8";
    c.fillRect(x - 14, y + h + 4, w + 28, 9);
  });
}

const roughnessCache = new Map<FacadeStyle, THREE.CanvasTexture>();
const bumpCache = new Map<FacadeStyle, THREE.CanvasTexture>();
const emissiveCache = new Map<FacadeStyle, THREE.Texture>();

/** PBR roughness map: matte plaster (~0.92), satin trim (~0.62), glossy reflective window panes (~0.10). */
export function facadeRoughnessTexture(style: FacadeStyle): THREE.CanvasTexture {
  let t = roughnessCache.get(style);
  if (t) return t;
  t = dataCanvasTexture(256, 256, (c) => {
    // Matte plaster base (~0.92)
    c.fillStyle = "#ebebeb";
    c.fillRect(0, 0, 256, 256);
    const glass = (x: number, y: number, w: number, h: number) => {
      c.fillStyle = "#181818"; // roughness ~0.095: crisp sky reflection!
      c.fillRect(x, y, w, h);
    };
    if (style === "altbau") {
      const [x, y, w, h] = [70, 50, 116, 146];
      const pw = (w - 20) / 2;
      for (let i = 0; i < 2; i++) {
        const px = x + 7 + i * (pw + 6);
        glass(px, y + 12, pw, h * 0.26);
        glass(px, y + 18 + h * 0.26, pw, h * 0.74 - 28);
      }
      return;
    }
    if (style === "siedlung") {
      const [x, y, w, h] = [66, 56, 124, 128];
      const pw = (w - 20) / 2;
      for (let i = 0; i < 2; i++) glass(x + 7 + i * (pw + 6), y + 12, pw, h - 22);
      return;
    }
    if (style === "modern") {
      const [x, y, w, h] = [34, 62, 188, 120];
      c.fillStyle = "#5c5c5c"; // satin aluminium frame
      c.fillRect(x, y, w, h);
      const pw = (w - 24) / 3;
      for (let i = 0; i < 3; i++) glass(x + 6 + i * (pw + 6), y + 6, pw, h - 12);
      return;
    }
    if (style === "shop") {
      const [x, y, w, h] = [18, 38, 220, 198];
      c.fillStyle = "#626262"; // painted timber/metal shopframe
      c.fillRect(x - 6, y - 6, w + 12, h + 16);
      glass(x + 6, y + 36, w - 12, h - 76);
      c.fillStyle = "#d8d8d8"; // matte canvas awning
      c.fillRect(x - 4, y + 4, w + 8, 33);
      return;
    }
    const [x, y, w, h] = [44, 38, 168, 152];
    const pw = (w - 24) / 3;
    for (let i = 0; i < 3; i++) {
      const px = x + 6 + i * (pw + 6);
      glass(px, y + 12, pw, h * 0.27);
      glass(px, y + 20 + h * 0.27, pw, h * 0.73 - 30);
    }
  });
  roughnessCache.set(style, t);
  return t;
}

/** Architectural relief bump map: recessed window openings, projecting cornices/sills, and subtle plaster grain. */
export function facadeBumpTexture(style: FacadeStyle): THREE.CanvasTexture {
  let t = bumpCache.get(style);
  if (t) return t;
  t = dataCanvasTexture(256, 256, (c) => {
    const rnd = random(style.charCodeAt(0) * 97 + 13);
    c.fillStyle = "#909090";
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 700; i++) {
      const v = 132 + Math.floor(rnd() * 24);
      c.fillStyle = `rgb(${v},${v},${v})`;
      c.fillRect(rnd() * 256, rnd() * 256, 2 + rnd() * 6, 2 + rnd() * 4);
    }
    if (style === "altbau") {
      c.fillStyle = "#c8c8c8";
      c.fillRect(0, 0, 256, 11);
      const [x, y, w, h] = [70, 50, 116, 146];
      c.fillStyle = "#b8b8b8";
      c.fillRect(x - 14, y - 14, w + 28, h + 22);
      c.fillStyle = "#e0e0e0";
      c.fillRect(x - 21, y - 23, w + 42, 12);
      c.fillRect(x - 18, y + h + 4, w + 36, 10);
      c.fillStyle = "#303030";
      c.fillRect(x, y, w, h);
      return;
    }
    if (style === "siedlung") {
      const [x, y, w, h] = [66, 56, 124, 128];
      c.fillStyle = "#b4b4b4";
      c.fillRect(x - 10, y - 10, w + 20, h + 18);
      c.fillStyle = "#d4d4d4";
      c.fillRect(x - 14, y + h + 4, w + 28, 9);
      c.fillStyle = "#343434";
      c.fillRect(x, y, w, h);
      return;
    }
    if (style === "modern") {
      c.fillStyle = "#686868";
      c.fillRect(0, 247, 256, 9);
      const [x, y, w, h] = [34, 62, 188, 120];
      c.fillStyle = "#363636";
      c.fillRect(x, y, w, h);
      c.fillStyle = "#c8c8c8";
      c.fillRect(x - 6, y + h + 2, w + 12, 6);
      return;
    }
    if (style === "shop") {
      const [x, y, w, h] = [18, 38, 220, 198];
      c.fillStyle = "#383838";
      c.fillRect(x + 6, y + 36, w - 12, h - 76);
      c.fillStyle = "#e4e4e4"; // projecting canvas awning
      c.fillRect(x - 4, y + 4, w + 8, 33);
      return;
    }
    const [x, y, w, h] = [44, 38, 168, 152];
    c.fillStyle = "#323232";
    c.fillRect(x, y, w, h);
    c.fillStyle = "#d0d0d0";
    c.fillRect(x - 14, y + h + 4, w + 28, 9);
  });
  bumpCache.set(style, t);
  return t;
}

/** Warm-amber emissive window mask matching each facade style's exact window rectangles (lit at 07:45 in December). */
export function facadeEmissiveTexture(style: FacadeStyle): THREE.Texture {
  let t = emissiveCache.get(style);
  if (t) return t;
  t = canvasTexture(256, 256, (c) => {
    c.fillStyle = "#000000";
    c.fillRect(0, 0, 256, 256);
    const pane = (x: number, y: number, w: number, h: number, lit: string, dim: string) => {
      const g = c.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, lit);
      g.addColorStop(1, dim);
      c.fillStyle = g;
      c.fillRect(x, y, w, h);
    };
    if (style === "altbau") {
      const [x, y, w, h] = [70, 50, 116, 146];
      const pw = (w - 20) / 2;
      for (let i = 0; i < 2; i++) {
        const px = x + 7 + i * (pw + 6);
        pane(px, y + 12, pw, h * 0.26, "#f7b964", "#c97d32");
        pane(px, y + 18 + h * 0.26, pw, h * 0.74 - 28, "#ffd082", "#d68d3a");
      }
      return;
    }
    if (style === "siedlung") {
      const [x, y, w, h] = [66, 56, 124, 128];
      const pw = (w - 20) / 2;
      pane(x + 7, y + 12, pw, h - 22, "#ffca78", "#cf8335");
      pane(x + 7 + pw + 6, y + 12, pw, h - 22, "#d89545", "#945b20");
      return;
    }
    if (style === "modern") {
      const [x, y, w, h] = [34, 62, 188, 120];
      const pw = (w - 24) / 3;
      pane(x + 6, y + 6, pw, h - 12, "#ffcf84", "#d68c3e");
      pane(x + 6 + (pw + 6), y + 6, pw, h - 12, "#e8aa5a", "#b06e28");
      pane(x + 6 + 2 * (pw + 6), y + 6, pw, h - 12, "#55422a", "#302418");
      return;
    }
    if (style === "shop") {
      const [x, y, w, h] = [18, 38, 220, 198];
      pane(x + 8, y + 40, w - 16, h - 82, "#ffe09c", "#d9923b");
      return;
    }
    // school
    const [x, y, w, h] = [44, 38, 168, 152];
    const pw = (w - 24) / 3;
    for (let i = 0; i < 3; i++) {
      const px = x + 6 + i * (pw + 6);
      pane(px, y + 12, pw, h * 0.27, "#ffd990", "#e6a44e");
      pane(px, y + 20 + h * 0.27, pw, h * 0.73 - 30, "#ffe09e", "#e5a04a");
    }
  });
  emissiveCache.set(style, t);
  return t;
}
