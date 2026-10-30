// Invisible mannequin as a signed distance field (mm, Y up, origin at the HPS / neck-base
// level, Z forward). Garments are draped against it; it is never rendered in the final image
// (the "ghost mannequin" look), but it can be shown for debugging.
//
// The torso, neck and shoulders are static and get baked into voxel grids for speed. The arms
// are analytic because they move: the drape starts in a near T-pose (sleeves clear of the
// torso) and the arms are lowered into the final pose while the cloth settles.

import { SIZES } from './patterns.js';

const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

function sdCapsule(px, py, pz, a, b, r) {
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  const pax = px - a[0], pay = py - a[1], paz = pz - a[2];
  let h = (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz);
  h = h < 0 ? 0 : h > 1 ? 1 : h;
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - r;
}

function sdEllipse(x, z, a, b) {
  const k0 = Math.hypot(x / a, z / b);
  const k1 = Math.hypot(x / (a * a), z / (b * b));
  return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(a, b);
}

export const POSES = {
  ghost: { depth: 1, armAngle: 56, armR: 1, shoulderR: 1, gravity: [0, -1, 0], label: 'Ghost mannequin' },
  hanger: { depth: 0.36, armAngle: 50, armR: 0.42, shoulderR: 0.62, gravity: [0, -1, 0], label: 'On hanger' },
  flat: { depth: 0.2, armAngle: 40, armR: 0.3, shoulderR: 0.6, gravity: [0, -1, 0], lay: true, label: 'Flat lay' },
};

export const START_ARM_ANGLE = 14; // degrees below horizontal at the start of a drape
export const SHRINK_MAX = 75; // mm — the thin "skeleton" body the drape starts from

/**
 * Build the body for a size and pose. Returns
 *   { sdf(x,y,z,shrink,ang), staticSdf(x,y,z,shrink), arm(x,y,z,shrink,ang), params }
 * `shrink` (mm) thins every part; `ang` is the arm angle (radians below horizontal).
 */
export function makeBody(size = 'M', poseId = 'ghost', opts = {}) {
  const pose = POSES[poseId] || POSES.ghost;
  const si = Math.max(0, SIZES.indexOf(size)) - 2; // M = 0
  const g = 1 + si * 0.055; // girth scale
  const h = 1 + si * 0.012; // height scale
  const D = pose.depth;

  // torso cross-sections: y, half-width a, half-depth b, z centre
  const levels = [
    [-6, 104, 66, -16], // shoulder yoke: holds the back neckline up (like a hanger bar)
    [-30, 128, 88, -14],
    [-95, 168, 106, -8],
    [-170, 176, 116, -2],
    [-260, 170, 120, 2],
    [-360, 158, 114, 3],
    [-470, 150, 106, 1],
    [-600, 160, 110, -4],
    [-740, 170, 114, -8],
    [-900, 168, 110, -8],
  ].map(([y, a, b, z]) => [y * h, a * g, Math.max(9, b * g * D), z * D]);
  // flat lay: the body becomes a shirt board as wide as the garment, so the side folds sit on
  // its edges and the front/back layers stay apart
  if (pose.lay && opts.boardHalfWidth) {
    for (let i = 1; i < levels.length; i++) levels[i][1] = Math.max(levels[i][1], opts.boardHalfWidth - 6);
    levels[1][1] = (levels[0][1] + levels[2][1]) / 2;
  }

  const shoulderX = 200 * g;
  const neckA = [0, -70 * h, -16 * D], neckB = [0, 130 * h, -12 * D];
  const neckR = 56 * g * Math.max(D, 0.35);
  const shL = [[34 * g, -46 * h, -14 * D], [shoulderX, -74 * h, -10 * D]];
  const shR = [[-34 * g, -46 * h, -14 * D], [-shoulderX, -74 * h, -10 * D]];
  const shoulderRad = 46 * g * pose.shoulderR;
  const jointY = -92 * h, jointZ = -8 * D;
  const upper = 300 * h, fore = 300 * h;
  const ar1 = 52 * g * pose.armR, ar2 = 40 * g * pose.armR, ar3 = 30 * g * pose.armR;
  const yTop = levels[0][0], yBot = levels[levels.length - 1][0];

  function torso(x, y, z, shrink) {
    let a, b, zc;
    if (y >= yTop) [, a, b, zc] = levels[0];
    else if (y <= yBot) [, a, b, zc] = levels[levels.length - 1];
    else {
      let i = 0;
      while (levels[i + 1][0] > y) i++;
      const L0 = levels[i], L1 = levels[i + 1];
      let t = (y - L0[0]) / (L1[0] - L0[0]);
      t = t * t * (3 - 2 * t);
      a = L0[1] + (L1[1] - L0[1]) * t;
      b = L0[2] + (L1[2] - L0[2]) * t;
      zc = L0[3] + (L1[3] - L0[3]) * t;
    }
    const d2 = sdEllipse(x, z - zc, Math.max(4, a - shrink), Math.max(3, b - shrink * D));
    const dy = Math.max(y - yTop, yBot - y, 0);
    return dy > 0 ? Math.hypot(Math.max(d2, 0), dy) : d2;
  }

  function staticSdf(x, y, z, shrink = 0) {
    let d = torso(x, y, z, shrink);
    d = smin(d, sdCapsule(x, y, z, neckA, neckB, Math.max(3, neckR - shrink)), 26);
    const sr = Math.max(3, shoulderRad - shrink);
    d = smin(d, sdCapsule(x, y, z, shL[0], shL[1], sr), 34);
    d = smin(d, sdCapsule(x, y, z, shR[0], shR[1], sr), 34);
    return d;
  }

  // Arms: two tapered capsules each (upper arm, forearm). The pose (angle + thinning) is
  // cached so per-particle queries only do the distance maths.
  const A = { ang: NaN, shrink: NaN, seg: [] };
  function armPrep(shrink, ang) {
    if (A.ang === ang && A.shrink === shrink) return;
    A.ang = ang; A.shrink = shrink;
    const s = shrink * pose.armR;
    const r1 = Math.max(3, ar1 - s), r2 = Math.max(3, ar2 - s), r3 = Math.max(2, ar3 - s);
    A.seg = [1, -1].map((side) => {
      const dx = side * Math.cos(ang), dy = -Math.sin(ang);
      const j = [side * shoulderX, jointY, jointZ];
      const e = [j[0] + dx * upper, j[1] + dy * upper, jointZ];
      const w = [e[0] + dx * fore, e[1] + dy * fore, jointZ + 14 * D];
      return [
        { a: j, b: e, ra: r1, rb: r2 },
        { a: e, b: w, ra: r2, rb: r3 },
      ].map((q) => {
        const bx = q.b[0] - q.a[0], by = q.b[1] - q.a[1], bz = q.b[2] - q.a[2];
        return { ax: q.a[0], ay: q.a[1], az: q.a[2], bx, by, bz, il2: 1 / (bx * bx + by * by + bz * bz), ra: q.ra, dr: q.rb - q.ra };
      });
    });
  }
  /** Distance to the arm on the side of x (only that arm can be close); writes the gradient. */
  function arm(x, y, z, shrink, ang, grad) {
    armPrep(shrink, ang);
    const segs = A.seg[x >= 0 ? 0 : 1];
    let best = Infinity;
    for (let k = 0; k < 2; k++) {
      const q = segs[k];
      const px = x - q.ax, py = y - q.ay, pz = z - q.az;
      let t = (px * q.bx + py * q.by + pz * q.bz) * q.il2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ox = px - q.bx * t, oy = py - q.by * t, oz = pz - q.bz * t;
      const len = Math.sqrt(ox * ox + oy * oy + oz * oz);
      const d = len - (q.ra + q.dr * t);
      if (d < best) {
        best = d;
        if (grad) { const il = len > 1e-9 ? 1 / len : 0; grad[0] = ox * il; grad[1] = oy * il; grad[2] = oz * il; }
      }
    }
    return best;
  }

  const finalAngle = (pose.armAngle * Math.PI) / 180;

  return {
    pose: poseId,
    gravity: pose.gravity,
    staticSdf,
    arm,
    armPrep,
    finalAngle,
    startAngle: (START_ARM_ANGLE * Math.PI) / 180,
    /** Full analytic field (slow; for tests and visualisation). */
    sdf: (x, y, z, shrink = 0, ang = finalAngle) => smin(staticSdf(x, y, z, shrink), arm(x, y, z, shrink, ang, null), 30),
    // flat lay: a table plane just behind the (very thin) body
    floorZ: pose.lay ? -Math.max(...levels.map((L) => L[2] - L[3])) - 8 : null,
    lay: !!pose.lay, // sewn upright, then gravity tips towards the table
    params: { levels, shoulderX, jointY, jointZ, upper, fore, g, h, D, neckR, armR: [ar1, ar2, ar3] },
  };
}

/**
 * Bake the static part of the body into two voxel grids (full body and the thin skeleton) and
 * return a fast sampler: sample(x,y,z,shrink,ang,grad) → distance, writing the outward normal.
 */
export function bakeBody(body, cell = 9, margin = 48, withThin = false) {
  const P = body.params;
  const minX = -P.shoulderX - 140, maxX = P.shoulderX + 140;
  const minY = P.levels[P.levels.length - 1][0] - margin - 30, maxY = 170;
  let maxB = 0;
  for (const L of P.levels) maxB = Math.max(maxB, L[2] + Math.abs(L[3]));
  const minZ = -maxB - margin - 30, maxZ = maxB + margin + 20;
  const nx = Math.ceil((maxX - minX) / cell) + 1, ny = Math.ceil((maxY - minY) / cell) + 1, nz = Math.ceil((maxZ - minZ) / cell) + 1;
  const S0 = SHRINK_MAX;
  const full = new Float32Array(nx * ny * nz);
  const thin = withThin ? new Float32Array(nx * ny * nz) : null;
  let k = 0;
  for (let iz = 0; iz < nz; iz++) for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++, k++) {
    const x = minX + ix * cell, y = minY + iy * cell, z = minZ + iz * cell;
    const d = body.staticSdf(x, y, z, 0);
    full[k] = d;
    if (withThin) thin[k] = d > S0 + 2 * cell ? d + S0 * 0.8 : body.staticSdf(x, y, z, S0);
  }
  const sxy = nx * ny;
  const inv = 1 / cell;
  const gtmp = [0, 0, 0];

  function tri(grid, ix, iy, iz, tx, ty, tz, grad) {
    const i0 = ix + iy * nx + iz * sxy;
    const c000 = grid[i0], c100 = grid[i0 + 1], c010 = grid[i0 + nx], c110 = grid[i0 + nx + 1];
    const c001 = grid[i0 + sxy], c101 = grid[i0 + sxy + 1], c011 = grid[i0 + sxy + nx], c111 = grid[i0 + sxy + nx + 1];
    const c00 = c000 + (c100 - c000) * tx, c10 = c010 + (c110 - c010) * tx;
    const c01 = c001 + (c101 - c001) * tx, c11 = c011 + (c111 - c011) * tx;
    const c0 = c00 + (c10 - c00) * ty, c1 = c01 + (c11 - c01) * ty;
    if (grad) {
      const dx0 = (c100 - c000) + ((c110 - c010) - (c100 - c000)) * ty;
      const dx1 = (c101 - c001) + ((c111 - c011) - (c101 - c001)) * ty;
      grad[0] = dx0 + (dx1 - dx0) * tz;
      grad[1] = (c10 - c00) + ((c11 - c01) - (c10 - c00)) * tz;
      grad[2] = c1 - c0;
    }
    return c0 + (c1 - c0) * tz;
  }

  function staticSample(x, y, z, shrink, grad) {
    const fx = (x - minX) * inv, fy = (y - minY) * inv, fz = (z - minZ) * inv;
    if (fx < 0 || fy < 0 || fz < 0 || fx >= nx - 1 || fy >= ny - 1 || fz >= nz - 1) {
      if (grad) { grad[0] = Math.sign(x) || 1; grad[1] = 0; grad[2] = 0; }
      return margin + shrink;
    }
    const ix = fx | 0, iy = fy | 0, iz = fz | 0;
    const tx = fx - ix, ty = fy - iy, tz = fz - iz;
    let d = tri(full, ix, iy, iz, tx, ty, tz, grad);
    if (shrink > 0 && !withThin) d += shrink;
    else if (shrink > 0) {
      const w = Math.min(1, shrink / S0);
      const d2 = tri(thin, ix, iy, iz, tx, ty, tz, grad ? gtmp : null);
      d += (d2 - d) * w;
      if (grad) for (let c = 0; c < 3; c++) grad[c] += (gtmp[c] - grad[c]) * w;
      if (shrink > S0) d += shrink - S0;
    }
    return d;
  }

  const ga = [0, 0, 0];
  const K = 30;
  // optional temporary head (holds a hood up while it is sewn). The solver animates it into a
  // flat cushion behind the upper back so the hood comes to rest spread out over the back.
  // Ellipsoid radii in r; r[0] = 0 disables it.
  const backAt = (y) => {
    let best = P.levels[0];
    for (const L of P.levels) if (Math.abs(L[0] - y) < Math.abs(best[0] - y)) best = L;
    return best[3] - best[2]; // z of the back surface
  };
  const head = { r: [0, 0, 0], c: [0, 190 * P.h, -18 * P.D], backZ: backAt(-110) };
  function sample(x, y, z, shrink, ang, grad) {
    let a = staticSample(x, y, z, shrink, grad);
    if (head.all && head.r[0] > 1) {
      const [rx, ry, rz] = head.r;
      const qx = (x - head.c[0]) / rx, qy = (y - head.c[1]) / ry, qz = (z - head.c[2]) / rz;
      const k0 = Math.hypot(qx, qy, qz);
      const gx = qx / rx, gy = qy / ry, gz = qz / rz;
      const k1 = Math.hypot(gx, gy, gz) || 1;
      const hd = (k0 * (k0 - 1)) / k1;
      if (hd < a) {
        a = hd;
        if (grad) { grad[0] = gx / k1; grad[1] = gy / k1; grad[2] = gz / k1; }
      }
    }
    const b = body.arm(x, y, z, shrink, ang, grad ? ga : null);
    if (b > a + K) {
      if (grad) normalize(grad);
      return a;
    }
    // smooth union, gradient blended with the same weight
    const h = Math.min(1, Math.max(0, 0.5 + (0.5 * (b - a)) / K));
    if (grad) {
      normalize(grad);
      grad[0] = ga[0] + (grad[0] - ga[0]) * h;
      grad[1] = ga[1] + (grad[1] - ga[1]) * h;
      grad[2] = ga[2] + (grad[2] - ga[2]) * h;
      normalize(grad);
    }
    return b + (a - b) * h - K * h * (1 - h);
  }

  return {
    pose: body.pose,
    gravity: body.gravity,
    params: body.params,
    finalAngle: body.finalAngle,
    startAngle: body.startAngle,
    floorZ: body.floorZ,
    lay: body.lay,
    analytic: body.sdf,
    sdf: (x, y, z, shrink = 0, ang = body.finalAngle) => sample(x, y, z, shrink, ang, null),
    sample,
    head,
    grid: { minX, minY, minZ, nx, ny, nz, cell },
  };
}

function normalize(v) {
  const l2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
  if (l2 > 0) { const il = 1 / Math.sqrt(l2); v[0] *= il; v[1] *= il; v[2] *= il; }
  return v;
}
