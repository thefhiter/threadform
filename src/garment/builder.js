// Turns a drafted garment into a simulation-ready cloth: meshes every piece, wraps the flat
// pieces loosely around the mannequin and pairs up seam vertices.

import { meshPiece } from './mesher.js';
import { polylineLength } from './geom2d.js';

const LIFT = 30; // pieces start slightly above their final height and settle onto the shoulders

/** Arc-length table for an ellipse x = a sinθ, z = b cosθ (θ from the front centre). */
function ellipseTable(a, b, n = 1024) {
  const th = new Float64Array(n + 1), s = new Float64Array(n + 1);
  let acc = 0, px = 0, pz = b;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI;
    const x = a * Math.sin(t), z = b * Math.cos(t);
    if (i) acc += Math.hypot(x - px, z - pz);
    th[i] = t; s[i] = acc; px = x; pz = z;
  }
  return {
    half: acc,
    theta(sv) {
      const sg = Math.sign(sv) || 1;
      let v = Math.abs(sv);
      if (v >= acc) return sg * (Math.PI + (v - acc) / ((a + b) / 2));
      let lo = 0, hi = n;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m] < v) lo = m; else hi = m; }
      const t = (v - s[lo]) / (s[hi] - s[lo] || 1);
      return sg * (th[lo] + (th[hi] - th[lo]) * t);
    },
  };
}

/**
 * Initial torso placement: an elliptic "barrel" that clears the whole body (shoulders included)
 * so no cloth starts inside it. The panels only cover part of it; the seams then zip the
 * garment closed around the body (virtual sewing), so front and back layers never cross.
 */
function torsoWrap(garment, body) {
  const P = body.params;
  let maxB = 0;
  for (const L of P.levels) maxB = Math.max(maxB, L[2] + Math.abs(L[3]));
  const shoulderReach = P.shoulderX + 46 * P.g;
  const a = Math.max(shoulderReach + 28, garment.dims.W * 0.98);
  const b = Math.max(maxB + 30, 34);
  return { a, b, tbl: ellipseTable(a, b) };
}

function sleeveFrame(body, side) {
  const ang = body.startAngle;
  const d = [side * Math.cos(ang), -Math.sin(ang), 0];
  const u = [side * Math.sin(ang), Math.cos(ang), 0];
  const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
  return { d, u, w };
}

/**
 * @returns cloth = {
 *   N, pos: Float32Array(3N), uv2d: Float32Array(2N) (pattern mm, piece-local),
 *   piece: Uint8Array(N), pieces: [{id, v0, nv, t0, nt}], tris: Uint32Array,
 *   stretch: {i,j,rest}, bend: {i,j,rest}, seams: Uint32Array pairs, edgeVerts }
 */
export function buildCloth(garment, body, spacing = 14) {
  // patch pieces (pockets) are not simulated: they are laid onto their host panel afterwards
  const simPieces = garment.pieces.filter((p) => !p.patch);
  // shared segment counts for seam-paired edges
  const segCount = {};
  for (const p of simPieces) segCount[p.id] = {};
  const edgeOf = (pid, eid) => garment.pieces.find((p) => p.id === pid).edges.find((e) => e.id === eid);
  for (const [pa, ea, pb, eb] of garment.seams) {
    const L = (polylineLength(edgeOf(pa, ea).pts) + polylineLength(edgeOf(pb, eb).pts)) / 2;
    const n = Math.max(2, Math.round(L / spacing));
    segCount[pa][ea] = n;
    segCount[pb][eb] = n;
  }

  const meshes = simPieces.map((p) => ({ p, m: meshPiece(p.edges, segCount[p.id], spacing) }));
  const N = meshes.reduce((s, x) => s + x.m.pts.length, 0);
  const NT = meshes.reduce((s, x) => s + x.m.tris.length, 0);
  const pos = new Float32Array(N * 3);
  const uv2d = new Float32Array(N * 2);
  const pieceIdx = new Uint8Array(N);
  const tris = new Uint32Array(NT);
  const pieces = [];
  const edgeVerts = {};

  const tw = torsoWrap(garment, body);
  const { sd } = garment.dims;
  const sx = garment.dims.sx;

  let v0 = 0, t0 = 0;
  meshes.forEach(({ p, m }, pi) => {
    const rig = garment.rig[p.id];
    const nv = m.pts.length;
    let place;
    if (rig.wrap === 'hood') {
      // two flat panels either side of a (temporary) head, crown seams facing each other
      const side = rig.side;
      const gap = 74;
      const top = 300; // hood top above the neck point
      const hb = p.bounds;
      // the neck edge starts tilted like the neckline: low at the throat, high at the nape
      place = (x, y) => [side * gap, top - (y - hb.minY) * 0.92 - 75 * Math.max(0, 1 - Math.abs(x) / hb.w) * Math.min(1, (y - hb.minY) / hb.h), 92 - Math.abs(x) * 0.95];
    } else if (rig.wrap === 'front' || rig.wrap === 'back') {
      const sgn = rig.wrap === 'front' ? 1 : -1;
      place = (x, y) => {
        const th = tw.tbl.theta(x);
        return [sgn * tw.a * Math.sin(th), LIFT - y, sgn * tw.b * Math.cos(th)];
      };
    } else {
      const side = rig.side;
      const { d, u, w } = sleeveFrame(body, side);
      const wb = garment.dims.wb;
      const r = (2 * wb) / (2 * Math.PI) * 1.04;
      const top = [side * (Math.max(sx, tw.a - 20) + 6), LIFT - sd + 6, 0];
      const O = [top[0] - u[0] * r, top[1] - u[1] * r, top[2] - u[2] * r];
      place = (x, y) => {
        const ph = x / r;
        const c = Math.cos(ph) * r, s = Math.sin(ph) * r;
        return [O[0] + d[0] * y + u[0] * c - w[0] * s, O[1] + d[1] * y + u[1] * c - w[1] * s, O[2] + d[2] * y + u[2] * c - w[2] * s];
      };
    }
    for (let i = 0; i < nv; i++) {
      const q = m.pts[i];
      const P = place(q.x, q.y);
      pos.set(P, (v0 + i) * 3);
      uv2d[(v0 + i) * 2] = q.x;
      uv2d[(v0 + i) * 2 + 1] = q.y;
      pieceIdx[v0 + i] = pi;
    }
    for (let k = 0; k < m.tris.length; k++) tris[t0 + k] = m.tris[k] + v0;
    edgeVerts[p.id] = {};
    for (const eid in m.edgeVerts) edgeVerts[p.id][eid] = m.edgeVerts[eid].map((i) => i + v0);
    pieces.push({ id: p.id, v0, nv, t0, nt: m.tris.length, boundary: m.boundary.map((i) => i + v0) });
    v0 += nv;
    t0 += m.tris.length;
  });

  // stretch + bending constraints (rest state = flat pattern)
  const edgeMap = new Map();
  const sI = [], sJ = [], bI = [], bJ = [];
  const key = (a, b) => (a < b ? a * 1048576 + b : b * 1048576 + a);
  for (let t = 0; t < NT; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = tris[t + e], b = tris[t + ((e + 1) % 3)], c = tris[t + ((e + 2) % 3)];
      const k = key(a, b);
      const prev = edgeMap.get(k);
      if (prev === undefined) { edgeMap.set(k, c); sI.push(a); sJ.push(b); }
      else if (prev >= 0) { bI.push(prev); bJ.push(c); edgeMap.set(k, -1); }
    }
  }
  const rest2 = (I, J) => {
    const out = new Float32Array(I.length);
    for (let k = 0; k < I.length; k++) out[k] = Math.hypot(uv2d[I[k] * 2] - uv2d[J[k] * 2], uv2d[I[k] * 2 + 1] - uv2d[J[k] * 2 + 1]);
    return out;
  };

  // seam vertex pairs with automatic direction matching
  const seamPairs = [];
  const P3 = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (const [pa, ea, pb, eb] of garment.seams) {
    const A = edgeVerts[pa][ea], B = edgeVerts[pb][eb].slice();
    if (A.length !== B.length) throw new Error(`seam ${pa}.${ea} ↔ ${pb}.${eb}: ${A.length} vs ${B.length}`);
    const same = d3(P3(A[0]), P3(B[0])) + d3(P3(A[A.length - 1]), P3(B[B.length - 1]));
    const rev = d3(P3(A[0]), P3(B[B.length - 1])) + d3(P3(A[A.length - 1]), P3(B[0]));
    if (rev < same) B.reverse();
    for (let k = 0; k < A.length; k++) if (A[k] !== B[k]) seamPairs.push(A[k], B[k]);
  }

  // left/right mirror partner of every vertex (garment and body are symmetric about x = 0)
  const mirrorPiece = {};
  for (const p of simPieces) {
    const r = garment.rig[p.id];
    if (r.side) mirrorPiece[p.id] = simPieces.find((q) => garment.rig[q.id].wrap === r.wrap && garment.rig[q.id].side === -r.side)?.id;
    else mirrorPiece[p.id] = p.id;
  }
  // tolerance match through a coarse spatial hash (rounded keys break on .5 boundaries)
  const cell = (v) => Math.floor(v * 4);
  const buckets = new Map();
  for (let i = 0; i < N; i++) {
    const k = `${pieceIdx[i]}|${cell(uv2d[i * 2])}|${cell(uv2d[i * 2 + 1])}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(i);
  }
  const pieceIndex = Object.fromEntries(pieces.map((p, k) => [p.id, k]));
  const find = (pi, x, y) => {
    let best = -1, bd = 0.05;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of buckets.get(`${pi}|${cell(x) + dx}|${cell(y) + dy}`) || []) {
        const d = Math.hypot(uv2d[j * 2] - x, uv2d[j * 2 + 1] - y);
        if (d < bd) { bd = d; best = j; }
      }
    }
    return best;
  };
  let mirror = new Int32Array(N);
  let complete = true;
  for (let i = 0; i < N; i++) {
    const mp = mirrorPiece[pieces[pieceIdx[i]].id];
    const j = mp ? find(pieceIndex[mp], -uv2d[i * 2], uv2d[i * 2 + 1]) : -1;
    if (j < 0) { complete = false; break; }
    mirror[i] = j;
  }
  if (!complete) mirror = null;

  // extra collision thickness per vertex: a hood rests on top of the back panel, so it keeps
  // a few mm more distance from the body than the panel underneath it
  const extra = new Float32Array(N);
  const hood = new Uint8Array(N);
  pieces.forEach((pc) => {
    if (garment.rig[pc.id]?.wrap === 'hood') { extra.fill(6, pc.v0, pc.v0 + pc.nv); hood.fill(1, pc.v0, pc.v0 + pc.nv); }
  });

  // vertex loops of rib-trimmed openings (neck, waistband, cuffs): the solver stiffens them
  // like a real rib band once the seams have closed
  const ribLoops = [];
  for (const t of garment.trims || []) {
    const lists = t.along.map(([pid, eid]) => edgeVerts[pid]?.[eid]).filter(Boolean);
    if (!lists.length) continue;
    const P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    const d = (a, b) => { const A = P(a), B = P(b); return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]); };
    let loop = lists[0].slice();
    for (let k = 1; k < lists.length; k++) {
      const next = lists[k].slice();
      const tail = loop[loop.length - 1];
      if (k === 1) {
        const e0 = next[0], e1 = next[next.length - 1];
        if (Math.min(d(loop[0], e0), d(loop[0], e1)) < Math.min(d(tail, e0), d(tail, e1))) loop.reverse();
      }
      const t2 = loop[loop.length - 1];
      if (d(t2, next[next.length - 1]) < d(t2, next[0])) next.reverse();
      loop = loop.concat(next.slice(1));
    }
    if (loop.length >= 8) ribLoops.push(Uint32Array.from(loop));
  }

  return {
    drapeOpts: garment.drape || null,
    ribLoops,
    head: !!garment.head,
    extra,
    hood,
    N, pos, uv2d, piece: pieceIdx, pieces, tris, mirror,
    stretch: { i: Uint32Array.from(sI), j: Uint32Array.from(sJ), rest: rest2(sI, sJ) },
    bend: { i: Uint32Array.from(bI), j: Uint32Array.from(bJ), rest: rest2(bI, bJ) },
    seams: Uint32Array.from(seamPairs),
    edgeVerts,
  };
}
