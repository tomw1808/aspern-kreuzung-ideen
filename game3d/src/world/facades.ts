// Procedural 256x256 Viennese facade styles (Altbau, Siedlungsbau, Modern, School).
// Plaster stays white so per-building vertex colours tint each house; no names, brands or signage.

import type * as THREE from "three";
import { canvasTexture, random } from "./materials";

export type FacadeStyle = "altbau" | "siedlung" | "modern" | "school";

function plasterNoise(c: CanvasRenderingContext2D, seed: number, strength = 0.055): void {
  const rnd = random(seed);
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1200; i++) {
    c.fillStyle = `rgba(115,106,92,${rnd() * strength})`;
    c.fillRect(rnd() * 256, rnd() * 256, 2 + rnd() * 11, 1.5 + rnd() * 5);
  }
}

function windowGlass(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number, warmTint = false): void {
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, warmTint ? "#364556" : "#2f3f52");
  g.addColorStop(0.45, warmTint ? "#5e7389" : "#566c84");
  g.addColorStop(1, "#232e3b");
  c.fillStyle = g;
  c.fillRect(x, y, w, h);
  // subtle diagonal sky reflection
  c.fillStyle = "rgba(220,234,248,0.14)";
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x + w * 0.65, y);
  c.lineTo(x, y + h * 0.52);
  c.closePath();
  c.fill();
  // soft curtain hint on one side
  const rnd = random(seed);
  if (rnd() > 0.35) {
    c.fillStyle = "rgba(235,230,218,0.22)";
    c.fillRect(x + w * 0.72, y + 4, w * 0.24, h * 0.78);
  }
}

export function facadeTexture(style: FacadeStyle): THREE.Texture {
  return canvasTexture(256, 256, (c) => {
    if (style === "altbau") {
      plasterNoise(c, 101, 0.06);
      // subtle stucco horizontal rustication bands & storey cornice at top
      c.fillStyle = "rgba(120,112,100,0.16)";
      c.fillRect(0, 0, 256, 10);
      c.fillStyle = "rgba(255,255,255,0.45)";
      c.fillRect(0, 10, 256, 4);
      c.fillStyle = "rgba(105,98,88,0.14)";
      c.fillRect(0, 248, 256, 8);
      const [x, y, w, h] = [70, 50, 116, 146];
      // raised stucco surround & top cornice pediment
      c.fillStyle = "#e6e0d4";
      c.fillRect(x - 14, y - 14, w + 28, h + 22);
      c.fillStyle = "#d4cdc0";
      c.fillRect(x - 20, y - 22, w + 40, 11);
      c.fillStyle = "rgba(70,64,56,0.28)";
      c.fillRect(x - 18, y - 11, w + 36, 4);
      // deep reveal & shadow under lintel
      c.fillStyle = "#7d776e";
      c.fillRect(x, y, w, 10);
      c.fillStyle = "#f4f1ea";
      c.fillRect(x, y + 6, w, h - 6);
      // tall Viennese Kastenfenster (4 panes with transoms)
      const pw = (w - 20) / 2;
      for (let i = 0; i < 2; i++) {
        const px = x + 7 + i * (pw + 6);
        windowGlass(c, px, y + 12, pw, h * 0.26, 200 + i, true);
        windowGlass(c, px, y + 18 + h * 0.26, pw, h * 0.74 - 28, 210 + i, true);
      }
      // projecting stone sill + corbel shadow
      c.fillStyle = "#c9c2b4";
      c.fillRect(x - 18, y + h + 4, w + 36, 10);
      c.fillStyle = "rgba(65,60,52,0.28)";
      c.fillRect(x - 14, y + h + 14, w + 28, 6);
      return;
    }

    if (style === "siedlung") {
      plasterNoise(c, 202, 0.05);
      // clean Viennese suburban / Gemeindebau storey hairline
      c.fillStyle = "rgba(110,104,95,0.12)";
      c.fillRect(0, 250, 256, 6);
      const [x, y, w, h] = [66, 56, 124, 128];
      c.fillStyle = "#dcd6ca";
      c.fillRect(x - 10, y - 10, w + 20, h + 18);
      c.fillStyle = "#8a857b";
      c.fillRect(x, y, w, 8);
      c.fillStyle = "#f7f5f0";
      c.fillRect(x, y + 6, w, h - 6);
      const pw = (w - 20) / 2;
      for (let i = 0; i < 2; i++) {
        const px = x + 7 + i * (pw + 6);
        windowGlass(c, px, y + 12, pw, h - 22, 300 + i, false);
      }
      // subtle mullion bar
      c.fillStyle = "#ece9e1";
      c.fillRect(x + 6, y + 12 + (h - 22) * 0.3, w - 12, 5);
      c.fillStyle = "#bfb8aa";
      c.fillRect(x - 14, y + h + 4, w + 28, 9);
      return;
    }

    if (style === "modern") {
      plasterNoise(c, 303, 0.035);
      // crisp concrete floor-slab groove
      c.fillStyle = "rgba(85,90,94,0.18)";
      c.fillRect(0, 248, 256, 8);
      const [x, y, w, h] = [34, 62, 188, 120];
      c.fillStyle = "#7c8084";
      c.fillRect(x - 4, y - 4, w + 8, h + 8);
      // dark aluminium frame
      c.fillStyle = "#3c4248";
      c.fillRect(x, y, w, h);
      const pw = (w - 24) / 3;
      for (let i = 0; i < 3; i++) {
        windowGlass(c, x + 6 + i * (pw + 6), y + 6, pw, h - 12, 400 + i, false);
      }
      // slim metal sill
      c.fillStyle = "#b0b4b8";
      c.fillRect(x - 6, y + h + 2, w + 12, 6);
      return;
    }

    // school (non-Volksschule school buildings)
    plasterNoise(c, 404, 0.05);
    const [x, y, w, h] = [44, 38, 168, 152];
    c.fillStyle = "#d8d2c6";
    c.fillRect(x - 10, y - 10, w + 20, h + 18);
    c.fillStyle = "#878278";
    c.fillRect(x, y, w, 8);
    c.fillStyle = "#f7f5f0";
    c.fillRect(x, y + 6, w, h - 6);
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

const emissiveCache = new Map<FacadeStyle, THREE.Texture>();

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
