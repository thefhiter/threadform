// 2D geometry helpers for sewing patterns. Units are millimetres, x → right, y → down
// (the same orientation as the pattern canvas, seen from the outside / face side).

export const v2 = (x, y) => ({ x, y });
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerp2 = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });
export const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

/** Sample a cubic bezier into a dense polyline (including both ends). */
export function cubic(p0, p1, p2, p3, n = 32) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return out;
}

/** Straight segment as a polyline. */
export const line = (a, b) => [{ ...a }, { ...b }];

/** Concatenate polylines, dropping duplicated joints. */
export function chain(...parts) {
  const out = [];
  for (const p of parts) {
    for (const q of p) {
      const last = out[out.length - 1];
      if (!last || Math.hypot(last.x - q.x, last.y - q.y) > 1e-6) out.push({ ...q });
    }
  }
  return out;
}

export function polylineLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
  return L;
}

/** Resample a polyline into `segments` equal arc-length segments (segments+1 points). */
export function resample(pts, segments) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1];
  const out = [];
  let j = 1;
  for (let k = 0; k <= segments; k++) {
    const s = (total * k) / segments;
    while (j < pts.length - 1 && cum[j] < s) j++;
    const s0 = cum[j - 1], s1 = cum[j];
    const t = s1 > s0 ? (s - s0) / (s1 - s0) : 0;
    out.push(lerp2(pts[j - 1], pts[j], Math.min(1, Math.max(0, t))));
  }
  return out;
}

/** Point-in-polygon (even-odd). */
export function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function distToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function distToPolygon(p, poly) {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, distToSegment(p, poly[j], poly[i]));
  return d;
}

/** Signed area (y-down screen coordinates: negative = counter-clockwise on screen). */
export function signedArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j].x * poly[i].y - poly[i].x * poly[j].y;
  return a / 2;
}

export function bounds(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

/** Mirror a polyline across x = 0 and reverse it (so a right half becomes the matching left half). */
export const mirrorX = (pts) => pts.map((p) => ({ x: -p.x, y: p.y })).reverse();
