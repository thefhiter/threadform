// Position-based cloth drape. Small substeps with one Gauss-Seidel pass each (the "small
// steps" XPBD regime), rest lengths taken from the flat pattern so printed artwork keeps its
// real size. Seams are zipped closed over the first part of the run while the mannequin
// inflates from a thin core, then gravity takes over and the cloth settles.


/** Outward normal of an analytic SDF (tetrahedral finite differences). */
function sdfNormal(sdf, x, y, z, shrink, ang, out, eps = 1.5) {
  const a = sdf(x + eps, y - eps, z - eps, shrink, ang);
  const b = sdf(x - eps, y - eps, z + eps, shrink, ang);
  const c = sdf(x - eps, y + eps, z - eps, shrink, ang);
  const d = sdf(x + eps, y + eps, z + eps, shrink, ang);
  const nx = a - b - c + d, ny = -a - b + c + d, nz = -a + b - c + d;
  const l = Math.hypot(nx, ny, nz) || 1;
  out[0] = nx / l; out[1] = ny / l; out[2] = nz / l;
}

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

export const DRAPE_DEFAULTS = {
  steps: 1500,
  dt: 1 / 500,
  thickness: 3.5, // gap kept between cloth and body (mm)
  friction: 0.55,
  bend: 0.06, // bending stiffness (0..1) — low = soft jersey, more folds
  shrinkStart: 0, // optional body inflation (mm); 0 = full body from the start (virtual sewing)
  gravity: 9810, // mm/s²
  iters: 1, // stretch passes per substep
  relax: 40, // gravity-free projection passes at the end
};

export function drape(cloth, body, options = {}) {
  const o = { ...DRAPE_DEFAULTS, ...(cloth.drapeOpts || {}), ...options };
  const N = cloth.N;
  const x = Float64Array.from(cloth.pos);
  const p = new Float64Array(N * 3);
  const v = new Float64Array(N * 3);
  const sdf = body.sdf;
  const sample = body.sample || null; // baked grid: value + gradient in one lookup
  const g = body.gravity;
  const floorZ = body.floorZ ?? null;
  const nrm = [0, 0, 0];

  const { i: SI, j: SJ, rest: SR } = cloth.stretch;
  const { i: BI, j: BJ, rest: BR } = cloth.bend;
  const SE = cloth.seams;
  const nSeam = SE.length / 2;
  const seam0 = new Float64Array(nSeam);
  for (let k = 0; k < nSeam; k++) {
    const a = SE[2 * k] * 3, b = SE[2 * k + 1] * 3;
    seam0[k] = Math.hypot(x[a] - x[b], x[a + 1] - x[b + 1], x[a + 2] - x[b + 2]);
  }

  const solveDist = (I, J, R, n, stiff, restScale, onlyStretch) => {
    for (let k = 0; k < n; k++) {
      const a = I[k] * 3, b = J[k] * 3;
      const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len < 1e-9) continue;
      const rest = R ? R[k] * restScale : 0;
      const C = len - rest;
      if (onlyStretch && C < 0) continue;
      const s = (C / len) * 0.5 * stiff;
      p[a] += dx * s; p[a + 1] += dy * s; p[a + 2] += dz * s;
      p[b] -= dx * s; p[b + 1] -= dy * s; p[b + 2] -= dz * s;
    }
  };

  // left/right symmetry: average each vertex with its mirrored partner
  const MI = o.symmetric !== false ? cloth.mirror : null;
  const symmetrize = (q) => {
    for (let i = 0; i < N; i++) {
      const j = MI[i];
      if (j < i) continue;
      const a = i * 3, b = j * 3;
      if (i === j) { q[a] = 0; continue; }
      const xm = (q[a] - q[b]) / 2, ym = (q[a + 1] + q[b + 1]) / 2, zm = (q[a + 2] + q[b + 2]) / 2;
      q[a] = xm; q[a + 1] = ym; q[a + 2] = zm;
      q[b] = -xm; q[b + 1] = ym; q[b + 2] = zm;
    }
  };
  if (MI) symmetrize(x);

  const EX = cloth.extra || null;
  // rib bands: skip-distance constraints captured from the sewn shape (see below)
  let ribI = null, ribJ = null, ribR = null;
  const captureRibs = () => {
    const I = [], J = [], R = [];
    for (const loop of cloth.ribLoops || []) {
      const n = loop.length;
      for (const skip of [3, 6, 11]) {
        for (let k = 0; k < n; k++) {
          const a = loop[k], b = loop[(k + skip) % n];
          if (a === b) continue;
          I.push(a); J.push(b);
          R.push(Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]));
        }
      }
    }
    ribI = Uint32Array.from(I); ribJ = Uint32Array.from(J); ribR = Float32Array.from(R);
  };
  const HM = (o.head ?? cloth.head) ? cloth.hood || null : null;
  const steps = o.steps, dt = o.dt;
  const nS = SI.length, nB = BI.length;
  let lastReport = -1;
  for (let step = 0; step < steps; step++) {
    const t = step / steps;
    const shrink = o.shrinkStart * (1 - smooth(0.04, 0.42, t));
    const seamF = 1 - smooth(0.0, 0.3, t);
    const grav = smooth(0.22, 0.5, t) * o.gravity;
    const damp = t < 0.75 ? 0.985 : 0.95;
    // arms start near a T-pose and are lowered into the final pose
    const ang = body.startAngle + (body.finalAngle - body.startAngle) * smooth(0.3, 0.72, t);
    // a hood is sewn around a temporary head that then shrinks away so the hood drops
    if ((o.head ?? cloth.head) && body.head) {
      // 1) a head holds the hood up while it is sewn; 2) it slides straight back above the
      // shoulders; 3) it sinks and flattens into a cushion behind the upper back, so the hood
      // ends up lying spread over the back instead of collapsing
      const H = body.head;
      const R0 = o.headR ?? 86, Y0 = o.headY ?? 145;
      if (!o.hoodDown) {
        // hood up: an invisible head (only the hood touches it) keeps the hood's shape
        H.c[0] = 0; H.c[1] = Y0; H.c[2] = -18;
        H.r[0] = H.r[1] = H.r[2] = R0;
      } else {
        // experimental hood-down choreography: the head slides back and flattens
        const back = smooth(0.44, 0.6, t), down = smooth(0.52, 0.74, t);
        const restZ = H.backZ - 22;
        H.c[2] = -18 + (restZ + 10 - -18) * back;
        H.c[1] = Y0 - 60 * back - 130 * down;
        H.r[0] = R0 + (120 - R0) * down;
        H.r[1] = R0 + (110 - R0) * down;
        H.r[2] = R0 - (R0 - 24) * smooth(0.46, 0.7, t);
      }
    }
    // frictionless while the arms move (sleeves must slide along them), grippy once settled
    const fric = Math.min(1, o.friction) * (cloth.head ? smooth(0.82, 0.9, t) : smooth(0.7, 0.8, t));
    let gx = g[0] * grav * dt, gy = g[1] * grav * dt, gz = g[2] * grav * dt;
    if (body.lay) {
      // flat lay: sewn upright like on a hanger, then gravity tips over towards the table
      const lay = smooth(0.5, 0.62, t);
      gy *= 1 - lay;
      gz = -o.gravity * lay * dt;
    }
    const floorOn = floorZ !== null && t > 0.45;

    for (let i = 0; i < N * 3; i += 3) {
      // a hood is held by its own stiffness: lighter in the solver so it doesn't drag the neckline
      const w = HM && HM[i / 3] && o.hoodDown ? 0.22 : 1;
      v[i] = (v[i] + gx * w) * damp; v[i + 1] = (v[i + 1] + gy * w) * damp; v[i + 2] = (v[i + 2] + gz * w) * damp;
      p[i] = x[i] + v[i] * dt; p[i + 1] = x[i + 1] + v[i + 1] * dt; p[i + 2] = x[i + 2] + v[i + 2] * dt;
    }

    for (let it = 0; it < o.iters; it++) solveDist(SI, SJ, SR, nS, 1, 1, false);
    // once the garment is sewn (seams closed, before gravity has pulled it out of shape),
    // freeze each rib-trimmed opening's ring shape and keep it, like a rib band would
    if (!ribI && !body.lay && t >= 0.3 && cloth.ribLoops?.length) captureRibs();
    if (ribI) solveDist(ribI, ribJ, ribR, ribI.length, 0.5, 1, false);
    solveDist(BI, BJ, BR, nB, o.bend, 1, false);
    // seams: zip from their starting gap down to zero
    for (let k = 0; k < nSeam; k++) {
      const a = SE[2 * k] * 3, b = SE[2 * k + 1] * 3;
      const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const rest = seam0[k] * seamF;
      if (len <= rest || len < 1e-9) continue;
      const s = ((len - rest) / len) * 0.5;
      p[a] += dx * s; p[a + 1] += dy * s; p[a + 2] += dz * s;
      p[b] -= dx * s; p[b + 1] -= dy * s; p[b + 2] -= dz * s;
    }

    // body collision with friction
    const thBase = o.thickness;
    if (floorOn) {
      for (let i = 2; i < N * 3; i += 3) if (p[i] < floorZ + thBase) {
        p[i] = floorZ + thBase;
        // table friction
        p[i - 2] -= (p[i - 2] - x[i - 2]) * fric; p[i - 1] -= (p[i - 1] - x[i - 1]) * fric;
      }
    }
    for (let i = 0; i < N * 3; i += 3) {
      let d;
      const th = thBase + (EX ? EX[i / 3] : 0);
      if (sample) {
        d = sample(p[i], p[i + 1], p[i + 2], shrink, ang, nrm);
        if (d >= th) continue;
      } else {
        d = sdf(p[i], p[i + 1], p[i + 2], shrink, ang);
        if (d >= th) continue;
        sdfNormal(sdf, p[i], p[i + 1], p[i + 2], shrink, ang, nrm);
      }
      const push = th - d;
      p[i] += nrm[0] * push; p[i + 1] += nrm[1] * push; p[i + 2] += nrm[2] * push;
      // friction: damp the tangential part of this step's motion
      const mx = p[i] - x[i], my = p[i + 1] - x[i + 1], mz = p[i + 2] - x[i + 2];
      const mn = mx * nrm[0] + my * nrm[1] + mz * nrm[2];
      const tx = mx - mn * nrm[0], ty = my - mn * nrm[1], tz = mz - mn * nrm[2];
      const f = fric;
      p[i] -= tx * f; p[i + 1] -= ty * f; p[i + 2] -= tz * f;
    }
    // hood helper (head → cushion): only the hood's own cloth touches it
    if (HM && body.head && body.head.r[0] > 1) {
      const H = body.head, [rx, ry, rz] = H.r;
      for (let v = 0; v < N; v++) {
        if (!HM[v]) continue;
        const i = v * 3;
        const qx = (p[i] - H.c[0]) / rx, qy = (p[i + 1] - H.c[1]) / ry, qz = (p[i + 2] - H.c[2]) / rz;
        const k0 = Math.hypot(qx, qy, qz);
        if (k0 >= 1.04) continue;
        const gx = qx / rx, gy = qy / ry, gz = qz / rz;
        const k1 = Math.hypot(gx, gy, gz) || 1;
        const d = (k0 * (k0 - 1)) / k1 - 3;
        if (d >= 0) continue;
        p[i] -= (gx / k1) * d; p[i + 1] -= (gy / k1) * d; p[i + 2] -= (gz / k1) * d;
      }
    }

    if (MI) symmetrize(p);
    for (let i = 0; i < N * 3; i++) {
      v[i] = (p[i] - x[i]) / dt;
      x[i] = p[i];
    }

    if (o.onStep && step % (o.stepEvery || 100) === 0) o.onStep(t, x, shrink, ang);
    if (o.onProgress) {
      const pct = Math.floor((step / steps) * 100);
      if (pct !== lastReport) { lastReport = pct; o.onProgress(pct / 100); }
    }
  }

  // Relaxation: no gravity, pure constraint projection. Removes the sag a few PBD passes
  // leave behind so printed artwork keeps its true size, while the drape shape is kept.
  {
    const ang = body.finalAngle;
    for (let r = 0; r < o.relax; r++) {
      p.set(x);
      solveDist(SI, SJ, SR, nS, 1, 1, false);
      for (let k = 0; k < nSeam; k++) {
        const a = SE[2 * k] * 3, b = SE[2 * k + 1] * 3;
        const mx = (p[a] + p[b]) / 2, my = (p[a + 1] + p[b + 1]) / 2, mz = (p[a + 2] + p[b + 2]) / 2;
        p[a] = p[b] = mx; p[a + 1] = p[b + 1] = my; p[a + 2] = p[b + 2] = mz;
      }
      for (let i = 0; i < N * 3; i += 3) {
        const d = sample ? sample(p[i], p[i + 1], p[i + 2], 0, ang, nrm) : sdf(p[i], p[i + 1], p[i + 2], 0, ang);
        if (d >= o.thickness) continue;
        if (!sample) sdfNormal(sdf, p[i], p[i + 1], p[i + 2], 0, ang, nrm);
        const push = o.thickness - d;
        p[i] += nrm[0] * push; p[i + 1] += nrm[1] * push; p[i + 2] += nrm[2] * push;
      }
      if (floorZ !== null) for (let i = 2; i < N * 3; i += 3) if (p[i] < floorZ + o.thickness) p[i] = floorZ + o.thickness;
      if (MI) symmetrize(p);
      x.set(p);
    }
  }

  // weld seam clusters (union-find) so sewn vertices coincide exactly
  const parent = new Int32Array(N);
  for (let i = 0; i < N; i++) parent[i] = i;
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  for (let k = 0; k < nSeam; k++) {
    const ra = find(SE[2 * k]), rb = find(SE[2 * k + 1]);
    if (ra !== rb) parent[ra] = rb;
  }
  const acc = new Float64Array(N * 3), cnt = new Uint16Array(N);
  for (let i = 0; i < N; i++) {
    const r = find(i);
    acc[r * 3] += x[i * 3]; acc[r * 3 + 1] += x[i * 3 + 1]; acc[r * 3 + 2] += x[i * 3 + 2]; cnt[r]++;
  }
  const out = new Float32Array(N * 3);
  const weld = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const r = find(i);
    weld[i] = r;
    out[i * 3] = acc[r * 3] / cnt[r]; out[i * 3 + 1] = acc[r * 3 + 1] / cnt[r]; out[i * 3 + 2] = acc[r * 3 + 2] / cnt[r];
  }
  return { pos: out, weld };
}

/** Diagnostics used by the tests and the debug overlay. */
export function drapeStats(cloth, result, body) {
  const P = result.pos;
  let maxStretch = 0, sumStretch = 0, sumPos = 0, sumNeg = 0;
  const { i: SI, j: SJ, rest: SR } = cloth.stretch;
  for (let k = 0; k < SI.length; k++) {
    const a = SI[k] * 3, b = SJ[k] * 3;
    const L = Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]);
    const r = L / SR[k] - 1, e = Math.abs(r);
    if (r > 0) sumPos += r; else sumNeg -= r;
    sumStretch += e; if (e > maxStretch) maxStretch = e;
  }
  let inside = 0;
  for (let i = 0; i < cloth.N; i++) if (body.sdf(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], 0) < 0) inside++;
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < cloth.N; i++) {
    const X = P[i * 3], Y = P[i * 3 + 1], Z = P[i * 3 + 2];
    minX = Math.min(minX, X); maxX = Math.max(maxX, X); minY = Math.min(minY, Y); maxY = Math.max(maxY, Y); minZ = Math.min(minZ, Z); maxZ = Math.max(maxZ, Z);
  }
  return {
    meanStretch: sumStretch / SI.length,
    meanTension: sumPos / SI.length,
    meanCompression: sumNeg / SI.length,
    maxStretch,
    insideBody: inside,
    bbox: { minX, maxX, minY, maxY, minZ, maxZ },
  };
}
