// Coordinate maps between pattern pieces and the garment:
//  - seam maps: rigid 2D transforms that unfold a neighbouring piece across a shared seam,
//    used to continue artwork over seams ("wrap");
//  - garment-space affines fitted from the drape (front view, mm, y down), used for
//    garment-wide gradients and all-over repeats so they line up from piece to piece.

const inv = ([a, b, c, d, e, f]) => {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
};

/** Rigid transform (canvas order a,b,c,d,e,f) mapping segment p0→p1 onto q0→q1. */
function rigid(p0, p1, q0, q1) {
  const a1 = Math.atan2(p1.y - p0.y, p1.x - p0.x), a2 = Math.atan2(q1.y - q0.y, q1.x - q0.x);
  const r = a2 - a1, c = Math.cos(r), s = Math.sin(r);
  // q = R (p - p0) + q0
  const mp = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 }, mq = { x: (q0.x + q1.x) / 2, y: (q0.y + q1.y) / 2 };
  const e = mq.x - (c * mp.x - s * mp.y), f = mq.y - (s * mp.x + c * mp.y);
  return [c, s, -s, c, e, f];
}
const apply = (m, p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
const side = (a, b, p) => Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));

/** Distance from a point to a polyline. */
export function distToPolyline(p, pts) {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    let t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    d = Math.min(d, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  }
  return d;
}

/** The seam link from piece `from` into `piece` closest to a point on `from` (or null). */
export function nearestSeam(maps, piece, from, at) {
  let best = null, bd = Infinity;
  for (const l of maps[piece] || []) {
    if (l.from !== from) continue;
    const d = distToPolyline(at, l.edge);
    if (d < bd) { bd = d; best = l; }
  }
  return best ? { link: best, dist: bd } : null;
}

/** For each piece: [{ from, m, edge }] where m maps pattern(from) → pattern(piece) across a seam. */
export function seamMaps(garment) {
  const piece = (id) => garment.pieces.find((p) => p.id === id);
  const centroid = (p) => ({ x: (p.bounds.minX + p.bounds.maxX) / 2, y: (p.bounds.minY + p.bounds.maxY) / 2 });
  const out = {};
  for (const p of garment.pieces) out[p.id] = [];
  for (const [pa, ea, pb, eb] of garment.seams) {
    if (pa === pb) continue;
    const A = piece(pa), B = piece(pb);
    const ePa = A.edges.find((e) => e.id === ea).pts, ePb = B.edges.find((e) => e.id === eb).pts;
    const a0 = ePa[0], a1 = ePa[ePa.length - 1];
    let best = null;
    for (const flip of [false, true]) {
      const b0 = flip ? ePb[ePb.length - 1] : ePb[0], b1 = flip ? ePb[0] : ePb[ePb.length - 1];
      const m = rigid(a0, a1, b0, b1);
      // unfolded: A's centroid must land on the other side of the seam from B's centroid
      const ok = side(b0, b1, apply(m, centroid(A))) !== side(b0, b1, centroid(B));
      const err = Math.hypot(apply(m, a0).x - b0.x, apply(m, a0).y - b0.y);
      if (ok && (!best || err < best.err)) best = { m, err };
    }
    if (!best) continue;
    // each link remembers the seam edge on its source piece, so artwork can pick the seam it
    // actually crosses (front and back share four seams)
    out[pb].push({ from: pa, m: best.m, edge: ePa });
    out[pa].push({ from: pb, m: inv(best.m), edge: ePb });
  }
  return out;
}

/**
 * Least-squares affine pattern(x, y) → garment front view (X, -Y) in mm per piece, plus a
 * similarity version (unit scale) for repeats, and the garment's bounding box in that space.
 */
export function garmentAffines(garment, drape) {
  const out = {};
  const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  drape.pieces.forEach((pc, pi) => {
    // normal equations for X = a x + c y + e, Y = b x + d y + f
    let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, n = 0;
    let tX = [0, 0, 0], tY = [0, 0, 0];
    for (let i = pc.v0; i < pc.v0 + pc.nv; i++) {
      const x = drape.uv2d[i * 2], y = drape.uv2d[i * 2 + 1];
      const X = drape.pos[i * 3], Y = -drape.pos[i * 3 + 1];
      sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; n++;
      tX[0] += x * X; tX[1] += y * X; tX[2] += X;
      tY[0] += x * Y; tY[1] += y * Y; tY[2] += Y;
      box.minX = Math.min(box.minX, X); box.maxX = Math.max(box.maxX, X);
      box.minY = Math.min(box.minY, Y); box.maxY = Math.max(box.maxY, Y);
    }
    const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]];
    const solve = (rhs) => {
      // Cramer's rule, 3x3
      const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
      const D = det3(M);
      return [0, 1, 2].map((k) => det3(M.map((row, r) => row.map((v, c) => (c === k ? rhs[r] : v)))) / D);
    };
    const [a, c, e] = solve(tX);
    const [b, d, f] = solve(tY);
    const fwd = [a, b, c, d, e, f];
    // similarity: keep rotation/reflection, drop scale
    const sxl = Math.hypot(a, b) || 1, syl = Math.hypot(c, d) || 1;
    const sim = [a / sxl, b / sxl, c / syl, d / syl, e, f];
    out[pc.id] = { fwd, inv: inv(fwd), sim, simInv: inv(sim) };
  });
  return { affines: out, box };
}
