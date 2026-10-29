import { draftGarment } from '../src/garment/patterns.js';
import { makeBody, bakeBody } from '../src/garment/body.js';
import { buildCloth } from '../src/garment/builder.js';
import { drape, drapeStats } from '../src/garment/drape.js';

const id = process.argv[2] || 'tee', size = process.argv[3] || 'M', pose = process.argv[4] || 'ghost';
const t0 = performance.now();
const g = draftGarment(id, size);
const tb = performance.now(); const body = bakeBody(makeBody(size, pose, { boardHalfWidth: g.dims.W })); console.log('bake ms', (performance.now()-tb).toFixed(0), body.grid.nx, body.grid.ny, body.grid.nz);
const cloth = buildCloth(g, body, Number(process.argv[5] || 14));
const t1 = performance.now();
console.log(`${id} ${size} ${pose}: N=${cloth.N} tris=${cloth.tris.length / 3} stretch=${cloth.stretch.i.length} bend=${cloth.bend.i.length} seamPairs=${cloth.seams.length / 2}  build ${(t1 - t0).toFixed(0)}ms`);
console.log('dims', JSON.stringify(g.dims, (k, v) => (typeof v === 'number' ? Math.round(v) : v)));
for (const p of g.pieces) console.log(`  ${p.id}: ${p.bounds.w.toFixed(0)} x ${p.bounds.h.toFixed(0)} mm`);
// seam gap before
const gap = (P) => { let m = 0; for (let k = 0; k < cloth.seams.length; k += 2) { const a = cloth.seams[k] * 3, b = cloth.seams[k + 1] * 3; m = Math.max(m, Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2])); } return m; };
console.log('initial max seam gap', gap(cloth.pos).toFixed(1));
const r = drape(cloth, body, {});
const t2 = performance.now();
console.log(`drape ${(t2 - t1).toFixed(0)}ms`);
const st = drapeStats(cloth, r, body);
console.log(JSON.stringify(st, (k, v) => (typeof v === 'number' ? +v.toFixed(4) : v)));
