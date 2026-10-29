import Delaunator from 'delaunator';
import Constrainautor from '@kninnug/constrainautor';
import { draftGarment } from '../src/garment/patterns.js';
import { resample, polylineLength, pointInPolygon, distToPolygon } from '../src/garment/geom2d.js';
const g = draftGarment('tee-oversized', 'M');
const p = g.pieces[0];
const spacing = 14;
const pts = [], boundary = [];
for (const e of p.edges) {
  const n = Math.max(1, Math.round(polylineLength(e.pts) / spacing));
  const rs = resample(e.pts, n);
  rs.forEach((q, k) => { if (k === 0 && boundary.length) return; pts.push(q); boundary.push(pts.length - 1); });
}
boundary.pop(); pts.pop();
const outline = boundary.map((i) => pts[i]);
// duplicates?
for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < 0.5) console.log('near-dup', i, j, pts[i], pts[j]);
const coords = new Float64Array(pts.flatMap((q) => [q.x, q.y]));
const del = new Delaunator(coords);
const con = new Constrainautor(del);
for (let i = 0; i < boundary.length; i++) {
  const a = boundary[i], b = boundary[(i + 1) % boundary.length];
  try { con.constrainOne(a, b); } catch (e) { console.log('fail edge', i, a, b, pts[a], pts[b]); break; }
}
console.log('boundary only: done, pts', pts.length);
