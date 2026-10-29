// Garment silhouettes for menus, generated from the real pattern pieces: the front panel
// with both sleeves swung out from the shoulder points.
import { draftGarment } from '../garment/patterns.js';

const cache = new Map();

export function silhouettePath(id) {
  if (cache.has(id)) return cache.get(id);
  const g = draftGarment(id, 'M');
  const front = g.pieces.find((p) => p.id === 'front');
  const sleeve = g.pieces.find((p) => p.id === 'sleeveR');
  const toPath = (pts) => `M${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('L')}Z`;
  let d = toPath(front.outline);
  let { minX, maxX, minY, maxY } = front.bounds;
  if (sleeve) {
    const { sx, sd } = g.dims;
    const a = (58 * Math.PI) / 180; // sleeve axis swung 58° out from vertical
    const dv = { x: Math.sin(a), y: Math.cos(a) }; // down the sleeve
    const du = { x: dv.y, y: -dv.x }; // across the sleeve
    const right = sleeve.outline.map((p) => ({ x: sx + du.x * p.x + dv.x * p.y, y: sd + du.y * p.x + dv.y * p.y }));
    const left = right.map((p) => ({ x: -p.x, y: p.y }));
    for (const pts of [right, left]) {
      for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
      d += toPath(pts);
    }
  }
  const pad = 20;
  const res = { d, viewBox: `${(minX - pad).toFixed(0)} ${(minY - pad).toFixed(0)} ${(maxX - minX + pad * 2).toFixed(0)} ${(maxY - minY + pad * 2).toFixed(0)}` };
  cache.set(id, res);
  return res;
}
