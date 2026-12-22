// Zip lane: two lanes run towards the middle equally and become one. Our own proposal (widths, lengths and the sign are
// ASSUMED). The place comes from the dressing file; the paint keeps to the roadway as it is drawn.

import * as THREE from "three";
import { box, merged, rod } from "./furniture";
import { KERB_H } from "./ground";
import { canvasTexture } from "./materials";

export interface ZipJson {
  /** middle line between the two lanes, then middle of the single lane, in driving direction (network coordinates) */
  line: number[];
  /** width of each of the two lanes and of the one after them, m */
  lane: number;
  one: number;
  /** metres with two lanes, metres of taper, metres with one lane, counted from the start of `line` */
  before: number;
  taper: number;
  after: number;
}
type P = [number, number];
export interface ZipLayout {
  /** white paint: triangles in network coordinates */
  paint: [P, P, P][];
  /** whether the ordinary lane lines and arrows give way here */
  covers: (x: number, y: number) => boolean;
  sign: { at: P; face: number } | null;
}

const LINE = 0.2; // m, lines at the sides
const BAR = 0.5; // m, hatching: bar and distance from bar to bar
const STEP = 1.7;

export function layoutZip(z: ZipJson, road: (x: number, y: number) => boolean): ZipLayout {
  const n = z.line.length / 2;
  const run = [0];
  for (let i = 1; i < n; i++) run.push(run[i - 1] + Math.hypot(z.line[2 * i] - z.line[2 * i - 2], z.line[2 * i + 1] - z.line[2 * i - 1]));
  const total = Math.min(run[n - 1], z.before + z.taper + z.after);
  const on = (s: number): P => {
    let i = 1;
    while (i < n - 1 && run[i] < s) i++;
    const f = (s - run[i - 1]) / (run[i] - run[i - 1] || 1);
    return [z.line[2 * i - 2] + (z.line[2 * i] - z.line[2 * i - 2]) * f, z.line[2 * i - 1] + (z.line[2 * i + 1] - z.line[2 * i - 1]) * f];
  };
  /** s metres along, d metres to the left; the direction is taken over two metres, so bends stay smooth */
  const at = (s: number, d: number): P => {
    const [a, b] = [on(Math.max(0, s - 1)), on(Math.min(run[n - 1], s + 1))];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const p = on(s);
    return [p[0] - ((b[1] - a[1]) / L) * d, p[1] + ((b[0] - a[0]) / L) * d];
  };
  /** half the width that is driven on */
  const half = (s: number) => z.lane + (z.one / 2 - z.lane) * Math.max(0, Math.min(1, (s - z.before) / z.taper));
  const paint: [P, P, P][] = [];
  const quad = (a: P, b: P, c: P, d: P) => {
    if ([a, b, c, d].every((p) => road(...p))) paint.push([a, b, c], [a, c, d]);
  };
  const band = (s0: number, s1: number, d: (s: number) => number, w: number) => {
    const k = Math.max(1, Math.ceil(s1 - s0));
    for (let i = 0; i < k; i++) {
      const [a, b] = [s0 + ((s1 - s0) * i) / k, s0 + ((s1 - s0) * (i + 1)) / k];
      quad(at(a, d(a) - w / 2), at(b, d(b) - w / 2), at(b, d(b) + w / 2), at(a, d(a) + w / 2));
    }
  };
  for (const side of [1, -1]) {
    band(0, total, (s) => side * (half(s) - LINE / 2), LINE);
    // hatching over the spare roadway: from the line outwards and back against the driving direction
    const reach = (s: number): number => {
      let u = 0;
      while (u < z.lane && half(s) + u + 0.1 <= z.lane && road(...at(Math.max(0, s - u - 0.1), side * (half(s) + u + 0.1)))) u += 0.1;
      return u;
    };
    for (let s = z.before + 2; s + BAR < total; s += STEP) {
      const [u0, u1] = [reach(s), reach(s + BAR)];
      if (Math.min(u0, u1) < 0.2) continue;
      quad(at(s, side * half(s)), at(s + BAR, side * half(s + BAR)), at(s + BAR - u1, side * (half(s + BAR) + u1)), at(s - u0, side * (half(s) + u0)));
    }
    // two arrows one behind the other, bending from the lane's middle towards the other lane
    for (const tip of [z.before - 12, z.before - 1.5]) {
      if (tip < 7) continue;
      const path: P[] = [[tip - 6.5, 0.35], [tip - 4.2, 0.3], [tip - 2.9, 0.05], [tip - 1.7, -0.35]];
      const p = (s: number, d: number) => at(s, side * (z.lane / 2 + d));
      for (let i = 1; i < path.length; i++) {
        const [[s0, d0], [s1, d1]] = [path[i - 1], path[i]];
        quad(p(s0, d0 - 0.13), p(s1, d1 - 0.13), p(s1, d1 + 0.13), p(s0, d0 + 0.13));
      }
      const head: [P, P, P] = [p(tip, -0.92), p(tip - 2.1, -0.75), p(tip - 1.35, 0.2)];
      if (head.every((q) => road(...q))) paint.push(head);
    }
  }
  for (let s = 0; s + 3 <= z.before; s += 6) band(s, s + 3, () => 0, 0.15);

  let sign: ZipLayout["sign"] = null;
  for (let d = z.lane + 0.3; d < z.lane + 5 && !sign; d += 0.1) {
    const q = at(2, -d);
    // both posts and a little room around them have to be off the roadway
    if ([d - 1, d, d + 1].every((e) => !road(...at(2, -e)))) sign = { at: q, face: 0 };
  }
  if (sign) {
    const [a, b] = [on(1), on(3)];
    sign.face = (Math.atan2(a[1] - b[1], a[0] - b[0]) * 180) / Math.PI;
  }
  const covers = (x: number, y: number): boolean => {
    for (let i = 1; i < n; i++) {
      const [ax, ay] = [z.line[2 * i - 2], z.line[2 * i - 1]];
      const [dx, dy] = [z.line[2 * i] - ax, z.line[2 * i + 1] - ay];
      const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      if (run[i - 1] + f * (run[i] - run[i - 1]) <= total && Math.hypot(ax + dx * f - x, ay + dy * f - y) <= z.lane + 0.3) return true;
    }
    return false;
  };
  return { paint, covers, sign };
}

/** board on two posts: cars of two lanes take turns into one. Our own drawing, not an official sign */
export function zipSign(s: { at: P; face: number }, to: (x: number, y: number) => P): THREE.Group {
  const tex = canvasTexture(512, 512, (c) => {
    c.fillStyle = "#1f5f3f";
    c.fillRect(0, 0, 512, 512);
    c.fillStyle = "#fbfaf5";
    c.fillRect(16, 16, 480, 480);
    c.strokeStyle = "#c9cdc8";
    c.lineWidth = 8;
    c.lineCap = "round";
    for (const m of [-1, 1]) {
      c.beginPath();
      c.moveTo(256 + m * 128, 392);
      c.lineTo(256 + m * 128, 300);
      c.lineTo(256 + m * 44, 170);
      c.lineTo(256 + m * 44, 44);
      c.stroke();
    }
    const car = (x: number, y: number, k: string, turn = 0) => {
      c.save();
      c.translate(x, y);
      c.rotate(turn);
      c.fillStyle = k;
      c.beginPath();
      c.roundRect(-23, -36, 46, 72, 13);
      c.fill();
      c.fillStyle = "#fbfaf5";
      c.fillRect(-15, -18, 30, 13);
      c.restore();
    };
    const [a, b] = ["#1f5f3f", "#d08a1d"];
    car(256, 82, a);
    car(256, 172, b);
    car(216, 262, a, 0.5);
    car(190, 352, a);
    car(322, 330, b, -0.2);
    c.fillStyle = "#1b2426";
    c.font = "700 62px system-ui, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("Reißverschluss", 256, 446, 452);
  }, false);
  const g = new THREE.Group();
  const [W, H, Y] = [1.8, 1.8, 2.2];
  const posts = new THREE.Mesh(merged([[rod(0.05, 0, Y + H, -0.6), 0xb9bec0], [rod(0.05, 0, Y + H, 0.6), 0xb9bec0], [box(-W / 2, W / 2, Y, Y + H, 0.05, 0.08), 0xa9aeb0]]), new THREE.MeshLambertMaterial({ vertexColors: true }));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H).translate(0, Y + H / 2, 0.085), new THREE.MeshLambertMaterial({ map: tex }));
  posts.castShadow = posts.receiveShadow = true;
  g.add(posts, face);
  const [x, z] = to(...s.at);
  g.position.set(x, KERB_H, z);
  g.rotation.y = ((s.face + 90) * Math.PI) / 180;
  return g;
}
