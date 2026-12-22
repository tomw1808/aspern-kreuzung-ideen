// Shared 2D polyline and polygon helpers used across ground, markings, signals and dressing.

/** Even-odd point-in-polygon test on a flat coordinate ring [x0, y0, x1, y1, ...]. */
export function pointInRing(r: number[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) {
    if (r[i + 1] > y !== r[k + 1] > y && x < ((r[k] - r[i]) * (y - r[i + 1])) / (r[k + 1] - r[i + 1]) + r[i]) c = !c;
  }
  return c;
}

/** Total Euclidean length of a flat polyline [x0, y0, x1, y1, ...]. */
export function geoLen(sh: number[]): number {
  let L = 0;
  for (let i = 1; i < sh.length / 2; i++) L += Math.hypot(sh[2 * i] - sh[2 * i - 2], sh[2 * i + 1] - sh[2 * i - 1]);
  return L;
}

/** Point (x, y) and unit tangent (ux, uy) at geometric distance d along a flat polyline. */
export function pointAlong(sh: number[], d: number): [number, number, number, number] | null {
  for (let i = 1; i < sh.length / 2; i++) {
    const x0 = sh[2 * i - 2];
    const y0 = sh[2 * i - 1];
    const L = Math.hypot(sh[2 * i] - x0, sh[2 * i + 1] - y0);
    if (L < 1e-6) continue;
    const ux = (sh[2 * i] - x0) / L;
    const uy = (sh[2 * i + 1] - y0) / L;
    if (d <= L || i === sh.length / 2 - 1) return [x0 + ux * Math.min(d, L), y0 + uy * Math.min(d, L), ux, uy];
    d -= L;
  }
  return null;
}

/** Sub-polyline of a lane shape between two lane-coordinate positions a and b (out of len). */
export function subShape(sh: number[], len: number, a: number, b: number): number[] {
  const n = sh.length / 2;
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(sh[2 * i] - sh[2 * i - 2], sh[2 * i + 1] - sh[2 * i - 1]));
  const geo = cum[n - 1] || 1;
  const at = (s: number) => {
    const g = (s / len) * geo;
    let i = 1;
    while (i < n - 1 && cum[i] < g) i++;
    const f = (g - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    return [sh[2 * i - 2] + (sh[2 * i] - sh[2 * i - 2]) * f, sh[2 * i - 1] + (sh[2 * i + 1] - sh[2 * i - 1]) * f];
  };
  const out = [...at(a)];
  for (let i = 1; i < n - 1; i++) {
    const s = (cum[i] / geo) * len;
    if (s > a && s < b) out.push(sh[2 * i], sh[2 * i + 1]);
  }
  out.push(...at(b));
  return out;
}
