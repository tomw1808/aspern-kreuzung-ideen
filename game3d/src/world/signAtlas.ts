// Procedural 4x4 atlas of generic Austrian road signs (no names or advertising).

import type * as THREE from "three";
import { CELL } from "./clutterData";
import { canvasTexture } from "./materials";

export function signAtlas(): THREE.Texture {
  return canvasTexture(512, 512, (c) => {
    const S = 128;
    c.clearRect(0, 0, 512, 512);
    c.textAlign = "center";
    c.textBaseline = "middle";
    const cell = (k: keyof typeof CELL, draw: () => void) => {
      c.save();
      c.translate((CELL[k] % 4) * S, Math.floor(CELL[k] / 4) * S);
      draw();
      c.restore();
    };
    const disc = (fill: string, r = 62) => {
      c.fillStyle = fill;
      c.beginPath();
      c.arc(64, 64, r, 0, 7);
      c.fill();
    };
    const tri = (fill: string, m: number) => {
      c.fillStyle = fill;
      c.beginPath();
      c.moveTo(64, 2 + m * 1.9);
      c.lineTo(126 - m * 1.6, 124 - m);
      c.lineTo(2 + m * 1.6, 124 - m);
      c.fill();
    };
    const area = (fill: string, m = 0) => {
      c.fillStyle = fill;
      c.fillRect(m, m, S - 2 * m, S - 2 * m);
    };
    cell("lorry", () => {
      disc("#c8102e");
      disc("#ffffff", 49);
      c.fillStyle = "#15181a";
      c.fillRect(28, 40, 46, 26);
      c.fillRect(77, 48, 20, 18);
      for (const x of [40, 62, 87]) {
        c.beginPath();
        c.arc(x, 69, 6, 0, 7);
        c.fill();
      }
      c.font = "bold 24px system-ui, sans-serif";
      c.fillText("3,5 t", 64, 92);
    });
    cell("plate", () => {
      area("#15181a");
      area("#ffffff", 4);
      c.fillStyle = "#15181a";
      c.save();
      c.scale(1, 2.6); // the plate is three times as wide as high
      c.font = "600 21px system-ui, sans-serif";
      c.fillText("Zufahrt", 64, 15);
      c.fillText("gestattet", 64, 35);
      c.restore();
    });
    cell("nostop", () => {
      disc("#c8102e");
      disc("#1b4fa3", 50);
      c.strokeStyle = "#c8102e";
      c.lineWidth = 12;
      c.beginPath();
      c.moveTo(29, 29);
      c.lineTo(99, 99);
      c.moveTo(99, 29);
      c.lineTo(29, 99);
      c.stroke();
    });
    cell("children", () => {
      tri("#c8102e", 0);
      tri("#ffffff", 15);
      c.fillStyle = "#15181a";
      for (const [x, s] of [[54, 1], [76, 0.82]]) {
        c.beginPath();
        c.arc(x, 100 - 44 * s, 6 * s, 0, 7);
        c.fill();
        c.fillRect(x - 5 * s, 100 - 37 * s, 10 * s, 20 * s);
        c.fillRect(x - 7 * s, 100 - 18 * s, 5 * s, 18 * s);
        c.fillRect(x + 2 * s, 100 - 18 * s, 5 * s, 18 * s);
      }
    });
    cell("forty", () => {
      disc("#c8102e");
      disc("#ffffff", 49);
      c.fillStyle = "#15181a";
      c.font = "bold 58px system-ui, sans-serif";
      c.fillText("40", 64, 68);
    });
    for (const [k, back, ink, dir] of [["blue", "#1b4fa3", "#ffffff", 1], ["white", "#f4f4f1", "#15181a", 1], ["green", "#13804c", "#ffffff", -1]] as const) {
      cell(k, () => {
        area(ink);
        area(back, 5);
        c.fillStyle = ink; // an arrow and a bar where the place name would stand
        c.beginPath();
        const x = dir > 0 ? 118 : 10;
        c.moveTo(x, 64);
        c.lineTo(x - dir * 18, 28);
        c.lineTo(x - dir * 18, 100);
        c.fill();
        c.globalAlpha = 0.75;
        c.fillRect(dir > 0 ? 14 : 42, 48, 72, 30);
        c.globalAlpha = 1;
      });
    }
    cell("board", () => {
      area("#8a6f4d");
      area("#efe9d8", 8);
      [["#d9b65c", 18, 20, 40, 34], ["#7fa6b5", 66, 20, 44, 50], ["#c98b6b", 18, 62, 40, 46], ["#9db37a", 66, 78, 44, 30]].forEach(([k, x, y, w, h]) => {
        c.fillStyle = k as string;
        c.fillRect(x as number, y as number, w as number, h as number);
      });
    });
    cell("disc", () => disc("#a9aeb0"));
    cell("tri", () => tri("#a9aeb0", 0));
    cell("rect", () => area("#a9aeb0"));
    cell("keepRight", () => {
      disc("#ffffff");
      disc("#1b4fa3", 56);
      c.save();
      c.translate(64, 64);
      c.rotate(Math.PI / 4); // arrow pointing down-right
      c.fillStyle = "#ffffff";
      c.fillRect(-34, -8, 44, 16);
      c.beginPath();
      c.moveTo(40, 0);
      c.lineTo(8, -26);
      c.lineTo(8, 26);
      c.fill();
      c.restore();
    });
    cell("chevron", () => {
      area("#ffffff");
      c.fillStyle = "#c8102e";
      for (let y = -128; y < 256; y += 52) {
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(128, y + 48);
        c.lineTo(128, y + 74);
        c.lineTo(0, y + 26);
        c.fill();
      }
      c.strokeStyle = "#15181a";
      c.lineWidth = 4;
      c.strokeRect(2, 2, 124, 124);
    });
    cell("zebraSign", () => {
      area("#ffffff");
      area("#1b4fa3", 5);
      c.fillStyle = "#ffffff";
      c.beginPath();
      c.moveTo(64, 16);
      c.lineTo(112, 108);
      c.lineTo(16, 108);
      c.fill();
      c.fillStyle = "#15181a";
      // zebra bars at the bottom of the triangle
      for (const x of [34, 52, 70, 88]) c.fillRect(x, 94, 10, 10);
      // walking person
      c.beginPath();
      c.arc(64, 48, 7, 0, 7);
      c.fill();
      c.fillRect(58, 57, 12, 20);
      c.strokeStyle = "#15181a";
      c.lineWidth = 6;
      c.beginPath();
      c.moveTo(62, 75);
      c.lineTo(52, 93);
      c.moveTo(66, 75);
      c.lineTo(76, 93);
      c.stroke();
    });
    cell("schulweg", () => {
      area("#15181a");
      area("#ffffff", 4);
      c.fillStyle = "#15181a";
      c.save();
      c.scale(1, 2.5);
      c.font = "bold 22px system-ui, sans-serif";
      c.fillText("Schulweg", 64, 26, 112);
      c.restore();
    });
  }, false);
}
