// Turns a drape result into three.js geometry: the outer shell (front faces, carries the
// print), an inner shell offset by the fabric thickness (seen through the neck and hems,
// carries the inside print/label), and folded rib bands generated along sewn openings.
//
// UVs address the pattern atlas: every piece keeps its flat-pattern coordinates, so a
// design placed on the 2D pattern lands on the 3D garment at its true size.

import * as THREE from 'three';

export const MM = 0.001; // garment units (mm) → scene units (m)
const FABRIC_T = 1.1; // shell offset (mm)

/** Area-weighted vertex normals over the *welded* topology (no shading seams at seams). */
function weldedNormals(pos, tris, weld, N) {
  const acc = new Float32Array(N * 3);
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [tris[t], tris[t + 1], tris[t + 2]]) {
      const r = weld[v] * 3;
      acc[r] += nx; acc[r + 1] += ny; acc[r + 2] += nz;
    }
  }
  const out = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const r = weld[i] * 3;
    const l = Math.hypot(acc[r], acc[r + 1], acc[r + 2]) || 1;
    out[i * 3] = acc[r] / l; out[i * 3 + 1] = acc[r + 1] / l; out[i * 3 + 2] = acc[r + 2] / l;
  }
  return out;
}

/**
 * One level of smooth subdivision (each triangle → 4) with Phong tessellation: new edge
 * points are pulled onto the tangent planes of both ends, so the surface curves smoothly
 * instead of staying faceted. Fixes jagged shadow terminators on folds.
 */
function subdivide(pos, nrm, uv, idx) {
  const nv = pos.length / 3;
  const edges = new Map();
  const P = Array.from(pos), Nn = Array.from(nrm), U = Array.from(uv);
  const out = [];
  const mid = (a, b) => {
    const key = a < b ? a * 4194304 + b : b * 4194304 + a;
    let m = edges.get(key);
    if (m !== undefined) return m;
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2];
    const mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2;
    const proj = (px, py, pz, n0, n1, n2) => {
      const d = (mx - px) * n0 + (my - py) * n1 + (mz - pz) * n2;
      return [mx - d * n0, my - d * n1, mz - d * n2];
    };
    const q1 = proj(ax, ay, az, Nn[a * 3], Nn[a * 3 + 1], Nn[a * 3 + 2]);
    const q2 = proj(bx, by, bz, Nn[b * 3], Nn[b * 3 + 1], Nn[b * 3 + 2]);
    const A = 0.75;
    P.push(mx + ((q1[0] + q2[0]) / 2 - mx) * A, my + ((q1[1] + q2[1]) / 2 - my) * A, mz + ((q1[2] + q2[2]) / 2 - mz) * A);
    let nx = Nn[a * 3] + Nn[b * 3], ny = Nn[a * 3 + 1] + Nn[b * 3 + 1], nz = Nn[a * 3 + 2] + Nn[b * 3 + 2];
    const l = Math.hypot(nx, ny, nz) || 1;
    Nn.push(nx / l, ny / l, nz / l);
    U.push((U[a * 2] + U[b * 2]) / 2, (U[a * 2 + 1] + U[b * 2 + 1]) / 2);
    m = P.length / 3 - 1;
    edges.set(key, m);
    return m;
  };
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  void nv;
  return { pos: new Float32Array(P), nrm: new Float32Array(Nn), uv: new Float32Array(U), idx: new Uint32Array(out) };
}

// ---- procedural wrinkles ----------------------------------------------------------------
function hash3(x, y, z) {
  let h = x * 374761393 + y * 668265263 + z * 2147483647;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  let v = 0;
  for (let k = 0; k < 8; k++) {
    const dx = k & 1, dy = (k >> 1) & 1, dz = (k >> 2) & 1;
    const w = (dx ? sx : 1 - sx) * (dy ? sy : 1 - sy) * (dz ? sz : 1 - sz);
    v += w * hash3(xi + dx, yi + dy, zi + dz);
  }
  return v * 2 - 1;
}
/**
 * Fabric folds: low-frequency noise stretched along gravity (hanging cloth folds run
 * vertically) plus finer creases, pushed along the normal. Applied per welded vertex so
 * seams never crack.
 */
function applyWrinkles(P, normals, weld, N, amount) {
  if (!amount) return P;
  const out = Float32Array.from(P);
  const amp = amount * 7; // mm
  const done = new Map();
  for (let i = 0; i < N; i++) {
    const r = weld[i];
    let d = done.get(r);
    if (d === undefined) {
      const x = P[r * 3], y = P[r * 3 + 1], z = P[r * 3 + 2];
      const folds = vnoise(x / 38, y / 210, z / 38 + 7.1);
      const creases = vnoise(x / 17 + 3.3, y / 60, z / 17) * 0.35;
      d = (folds * 0.75 + creases) * amp;
      done.set(r, d);
    }
    out[i * 3] += normals[i * 3] * d;
    out[i * 3 + 1] += normals[i * 3 + 1] * d;
    out[i * 3 + 2] += normals[i * 3 + 2] * d;
  }
  return out;
}

/** Atlas UV for a pattern point (piece-local mm). */
export function atlasUV(layout, pieceId, x, y) {
  const o = layout.pos[pieceId];
  return [(o.x + x) / layout.w, 1 - (o.y + y) / layout.h];
}

/**
 * @param garment drafted garment (with layout)
 * @param r drape result { N, pos, uv2d, tris, piece, pieces, edgeVerts, weld }
 * @param posOverride optional live positions (sewing animation frames)
 */
export function buildGarmentGeometry(garment, r, posOverride, wrinkles = 0) {
  const N = r.N;
  const weld = r.weld || identity(N);
  let P = posOverride || r.pos;
  let normals = weldedNormals(P, r.tris, weld, N);
  if (!posOverride && wrinkles > 0) {
    P = applyWrinkles(P, normals, weld, N, wrinkles);
    normals = weldedNormals(P, r.tris, weld, N);
  }

  let position = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) position[i] = P[i] * MM;
  let uv = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const pid = r.pieces[r.piece[i]].id;
    const [u, v] = atlasUV(garment.layout, pid, r.uv2d[i * 2], r.uv2d[i * 2 + 1]);
    uv[i * 2] = u; uv[i * 2 + 1] = v;
  }
  let nrm = normals;
  let idx = r.tris;
  if (!posOverride) ({ pos: position, nrm, uv, idx } = subdivide(position, normals, uv, r.tris));
  const nTotal = position.length / 3;
  const inner = new Float32Array(nTotal * 3);
  for (let i = 0; i < nTotal * 3; i++) inner[i] = position[i] - nrm[i] * FABRIC_T * MM;

  const outerGeo = new THREE.BufferGeometry();
  outerGeo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  outerGeo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  outerGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // separate index buffers: renderers that merge geometry (path tracer) offset them in place
  outerGeo.setIndex(new THREE.BufferAttribute(idx.slice(), 1));
  outerGeo.computeBoundingBox();
  outerGeo.computeBoundingSphere();

  const innerGeo = new THREE.BufferGeometry();
  innerGeo.setAttribute('position', new THREE.BufferAttribute(inner, 3));
  innerGeo.setAttribute('normal', new THREE.BufferAttribute(nrm.slice(), 3));
  innerGeo.setAttribute('uv', new THREE.BufferAttribute(uv.slice(), 2));
  innerGeo.setIndex(new THREE.BufferAttribute(idx.slice(), 1));

  const ribs = (garment.trims || []).map((t) => buildRib(garment, r, P, normals, weld, t)).filter(Boolean);
  return { outerGeo, innerGeo, ribs, normals };
}

const identity = (N) => { const a = new Uint32Array(N); for (let i = 0; i < N; i++) a[i] = i; return a; };

/** Ordered vertex loop along the edges a trim is sewn to. */
function trimLoop(r, P, weld, along) {
  const lists = along.map(([pid, eid]) => r.edgeVerts[pid]?.[eid]).filter(Boolean);
  if (!lists.length) return null;
  const d = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
  let loop = lists[0].slice();
  if (lists.length > 1) {
    // orient the first edge so its tail meets the second edge
    const nx = lists[1], e0 = nx[0], e1 = nx[nx.length - 1];
    const tailD = Math.min(d(loop[loop.length - 1], e0), d(loop[loop.length - 1], e1));
    const headD = Math.min(d(loop[0], e0), d(loop[0], e1));
    if (headD < tailD - 1e-6) loop.reverse();
  }
  for (let k = 1; k < lists.length; k++) {
    const next = lists[k].slice();
    const tail = loop[loop.length - 1];
    if (d(tail, next[next.length - 1]) < d(tail, next[0])) next.reverse();
    loop = loop.concat(next.slice(1));
  }
  if (d(loop[0], loop[loop.length - 1]) < 2) loop.pop();
  return loop;
}

function buildRib(garment, r, P, normals, weld, trim) {
  const loop = trimLoop(r, P, weld, trim.along);
  if (!loop || loop.length < 6) return null;
  const n = loop.length;

  // inward direction (into the garment) per loop vertex from adjacent triangles
  const onLoop = new Map(loop.map((v, i) => [v, i]));
  const inward = new Float32Array(n * 3);
  const tris = r.tris;
  for (let t = 0; t < tris.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = tris[t + e], b = tris[t + ((e + 1) % 3)], c = tris[t + ((e + 2) % 3)];
      const ia = onLoop.get(a), ib = onLoop.get(b);
      if (ia === undefined || ib === undefined) continue;
      if (onLoop.has(c)) continue;
      const mx = (P[a * 3] + P[b * 3]) / 2, my = (P[a * 3 + 1] + P[b * 3 + 1]) / 2, mz = (P[a * 3 + 2] + P[b * 3 + 2]) / 2;
      for (const i of [ia, ib]) {
        inward[i * 3] += P[c * 3] - mx; inward[i * 3 + 1] += P[c * 3 + 1] - my; inward[i * 3 + 2] += P[c * 3 + 2] - mz;
      }
    }
  }
  // start the loop at the point furthest back (centre back seam of the rib)
  let start = 0;
  for (let i = 0; i < n; i++) if (P[loop[i] * 3 + 2] < P[loop[start] * 3 + 2] - 1e-6 || (Math.abs(P[loop[i] * 3 + 2] - P[loop[start] * 3 + 2]) < 1e-6 && Math.abs(P[loop[i] * 3]) < Math.abs(P[loop[start] * 3]))) start = i;
  const order = Array.from({ length: n + 1 }, (_, k) => (start + k) % n); // closed: last = first

  const h = trim.h, t = 2.4, rr = t / 2;
  // profile across the band in (up, normal) mm; v = pattern y on the rib piece (0 = fold)
  const prof = [];
  prof.push([0, 0.0, h], [h * 0.35, 0.25, h * 0.65], [h * 0.7, 0.25, h * 0.3]);
  for (let k = 0; k <= 6; k++) {
    const a = Math.PI / 2 - (k / 6) * Math.PI;
    prof.push([h - rr + rr * Math.cos(a) + rr * 0.0, -rr + rr * Math.sin(a), 0]);
  }
  prof.push([h * 0.7, -t - 0.1, h * 0.3], [h * 0.3, -t - 0.1, h * 0.7], [0.5, -t, h]);

  // arc length for the u coordinate
  const cum = [0];
  for (let k = 1; k < order.length; k++) {
    const a = loop[order[k - 1]], b = loop[order[k]];
    cum.push(cum[k - 1] + Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]));
  }
  const total = cum[cum.length - 1];
  const o = garment.layout.pos[trim.id];
  const cols = order.length, rows = prof.length;
  const pos = new Float32Array(cols * rows * 3);
  const uv = new Float32Array(cols * rows * 2);
  const lean = 0.2; // ribs lean slightly in towards the neck
  // Base frame per loop vertex (edge point, outward normal, "up" = away from the garment),
  // smoothed along the loop: a rib band gathers the fabric into a smooth ring, so wide bands
  // (waistband, cuffs) follow a smoothed path and overlap the wavy hem a little.
  // smoothing window scales with the ring (a cuff ring has only ~17 points)
  const m = Math.max(1, Math.min(h > 40 ? 5 : 2, Math.floor(n / 14)));
  const ov = h > 40 ? 14 : 0;
  const raw = new Float32Array(n * 9);
  for (let li = 0; li < n; li++) {
    const v = loop[li];
    const prev = loop[(li - 1 + n) % n], next = loop[(li + 1) % n];
    let tx = P[next * 3] - P[prev * 3], ty = P[next * 3 + 1] - P[prev * 3 + 1], tz = P[next * 3 + 2] - P[prev * 3 + 2];
    const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    const nx = normals[v * 3], ny = normals[v * 3 + 1], nz = normals[v * 3 + 2];
    let ux = -inward[li * 3], uy = -inward[li * 3 + 1], uz = -inward[li * 3 + 2];
    const dt = ux * tx + uy * ty + uz * tz; ux -= dt * tx; uy -= dt * ty; uz -= dt * tz;
    const dn = ux * nx + uy * ny + uz * nz; ux -= dn * nx; uy -= dn * ny; uz -= dn * nz;
    const ul = Math.hypot(ux, uy, uz) || 1;
    raw.set([P[v * 3], P[v * 3 + 1], P[v * 3 + 2], nx, ny, nz, ux / ul, uy / ul, uz / ul], li * 9);
  }
  const fr = new Float32Array(n * 9);
  for (let li = 0; li < n; li++) {
    for (let j = -m; j <= m; j++) {
      const q = ((li + j) % n + n) % n;
      for (let c = 0; c < 9; c++) fr[li * 9 + c] += raw[q * 9 + c] / (2 * m + 1);
    }
    for (const o3 of [3, 6]) {
      const l = Math.hypot(fr[li * 9 + o3], fr[li * 9 + o3 + 1], fr[li * 9 + o3 + 2]) || 1;
      fr[li * 9 + o3] /= l; fr[li * 9 + o3 + 1] /= l; fr[li * 9 + o3 + 2] /= l;
    }
  }
  for (let k = 0; k < cols; k++) {
    const li = order[k];
    const F = li * 9;
    const nx = fr[F + 3], ny = fr[F + 4], nz = fr[F + 5];
    const ux = fr[F + 6], uy = fr[F + 7], uz = fr[F + 8];
    // lean inwards
    let lx = ux - nx * lean, ly = uy - ny * lean, lz = uz - nz * lean;
    const ll = Math.hypot(lx, ly, lz) || 1; lx /= ll; ly /= ll; lz /= ll;
    // overlapping bands sit on top of the fabric
    const bx = fr[F] + nx * (ov ? 2 : 0) - lx * ov, by = fr[F + 1] + ny * (ov ? 2 : 0) - ly * ov, bz = fr[F + 2] + nz * (ov ? 2 : 0) - lz * ov;
    const u = (cum[k] / total) * trim.w;
    for (let j = 0; j < rows; j++) {
      const [sv, w, py] = prof[j];
      const s2 = sv * ((h + ov) / h);
      const idx = (k * rows + j) * 3;
      pos[idx] = (bx + lx * s2 + nx * w) * MM;
      pos[idx + 1] = (by + ly * s2 + ny * w) * MM;
      pos[idx + 2] = (bz + lz * s2 + nz * w) * MM;
      uv[(k * rows + j) * 2] = (o.x + u) / garment.layout.w;
      uv[(k * rows + j) * 2 + 1] = 1 - (o.y + py) / garment.layout.h;
    }
  }
  const idx = [];
  for (let k = 0; k < cols - 1; k++) {
    for (let j = 0; j < rows - 1; j++) {
      const a = k * rows + j, b = (k + 1) * rows + j, c = (k + 1) * rows + j + 1, d = k * rows + j + 1;
      idx.push(a, b, d, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // make sure faces point outward: compare the first face normal with the garment normal
  const nAttr = geo.attributes.normal;
  const v0 = loop[order[0]];
  const dot = nAttr.getX(0) * normals[v0 * 3] + nAttr.getY(0) * normals[v0 * 3 + 1] + nAttr.getZ(0) * normals[v0 * 3 + 2];
  if (dot < 0) {
    const arr = geo.index.array;
    for (let i = 0; i < arr.length; i += 3) { const tmp = arr[i + 1]; arr[i + 1] = arr[i + 2]; arr[i + 2] = tmp; }
    geo.index.needsUpdate = true;
    geo.computeVertexNormals();
  }
  return { id: trim.id, geo };
}
