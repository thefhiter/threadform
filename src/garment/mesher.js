// Triangulates a pattern piece: resampled boundary + hex-grid interior, constrained
// Delaunay (Delaunator + Constrainautor), triangles outside the outline removed.

import Delaunator from 'delaunator';
import Constrainautor from '@kninnug/constrainautor';
import { resample, polylineLength, pointInPolygon, distToPolygon } from './geom2d.js';

const frac = (v) => v - Math.floor(v);

/**
 * @param {Array<{id:string, pts:Array<{x,y}>}>} edges ordered closed loop
 * @param {Object<string, number>} segCount number of segments per edge id
 * @param {number} spacing target edge length (mm)
 */
export function meshPiece(edges, segCount, spacing) {
  // exact lattices make Delaunay ties; retry with a different (still mirror-symmetric) jitter
  let err;
  for (let attempt = 0; attempt < 4; attempt++) {
    try { return meshPieceOnce(edges, segCount, spacing, attempt); } catch (e) { err = e; }
  }
  throw err;
}

function meshPieceOnce(edges, segCount, spacing, attempt) {
  const pts = [];
  const edgeVerts = {};
  const boundary = [];
  for (const e of edges) {
    const n = segCount[e.id] ?? Math.max(1, Math.round(polylineLength(e.pts) / spacing));
    const rs = resample(e.pts, n);
    // a microscopic bow (mirror-symmetric) so straight runs aren't exactly collinear —
    // exact collinearity on the hull trips the constrained triangulation
    const bow = 0.03 * (attempt + 1);
    for (let k = 1; k < rs.length - 1; k++) {
      const dx = rs[k + 1].x - rs[k - 1].x, dy = rs[k + 1].y - rs[k - 1].y;
      const l = Math.hypot(dx, dy) || 1;
      const o = bow * Math.sin((Math.PI * k) / n);
      rs[k] = { x: rs[k].x - (dy / l) * o, y: rs[k].y + (dx / l) * o };
    }
    const ids = [];
    for (let k = 0; k < rs.length; k++) {
      if (k === 0 && boundary.length) { ids.push(boundary[boundary.length - 1]); continue; }
      pts.push(rs[k]);
      const id = pts.length - 1;
      ids.push(id);
      boundary.push(id);
    }
    edgeVerts[e.id] = ids;
  }
  // close the loop: the last point of the last edge is the first boundary point
  const last = boundary.pop();
  pts.pop();
  const lastEdge = edgeVerts[edges[edges.length - 1].id];
  lastEdge[lastEdge.length - 1] = boundary[0];
  if (last !== pts.length) throw new Error('mesher: boundary bookkeeping mismatch');

  const outline = boundary.map((i) => pts[i]);
  const nBoundary = pts.length;

  // interior hex grid, anchored at x = 0 so symmetric pieces get mirror-symmetric meshes
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of outline) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const dy = spacing * Math.sqrt(3) / 2;
  const sym = Math.abs(minX + maxX) < 0.5; // symmetric about x = 0 → build a mirrored interior
  let row = 0;
  for (let y = minY + dy * 0.5; y < maxY; y += dy, row++) {
    const off = row % 2 ? spacing / 2 : 0;
    for (let x = Math.floor((minX - off) / spacing) * spacing + off; x < maxX; x += spacing) {
      // mirror-symmetric jitter (x = 0 stays on the centre line)
      const ax = Math.abs(x);
      const j = 0.019 * (attempt + 1) * spacing;
      const p = {
        x: Math.sign(x) * (ax + j * frac(ax * 0.137 + y * 0.071 + attempt * 0.31) * (ax > 1e-9 ? 1 : 0)),
        y: y + j * (frac(ax * 0.093 + y * 0.157 + attempt * 0.53) - 0.5),
      };
      if (sym && p.x < -1e-9) continue; // left half is mirrored from the right
      if (pointInPolygon(p, outline) && distToPolygon(p, outline) > spacing * 0.55) {
        pts.push(p);
        if (sym && p.x > 1e-9) pts.push({ x: -p.x, y: p.y });
      }
    }
  }

  const coords = new Float64Array(pts.length * 2);
  pts.forEach((p, i) => { coords[2 * i] = p.x; coords[2 * i + 1] = p.y; });
  const del = new Delaunator(coords);
  const cons = [];
  for (let i = 0; i < boundary.length; i++) cons.push([boundary[i], boundary[(i + 1) % boundary.length]]);
  const con = new Constrainautor(del);
  for (const [a, b] of cons) con.constrainOne(a, b);

  const tris = [];
  const T = del.triangles;
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t], b = T[t + 1], c = T[t + 2];
    const cx = (pts[a].x + pts[b].x + pts[c].x) / 3, cy = (pts[a].y + pts[b].y + pts[c].y) / 3;
    if (!pointInPolygon({ x: cx, y: cy }, outline)) continue;
    // y-down coordinates: we want counter-clockwise on screen => negative cross product
    const cr = (pts[b].x - pts[a].x) * (pts[c].y - pts[a].y) - (pts[b].y - pts[a].y) * (pts[c].x - pts[a].x);
    if (Math.abs(cr) < 1e-9) continue;
    if (cr < 0) tris.push(a, b, c); else tris.push(a, c, b);
  }
  return { pts, tris: Uint32Array.from(tris), edgeVerts, boundary, nBoundary };
}
