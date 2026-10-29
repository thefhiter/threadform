import { draftGarment } from '../src/garment/patterns.js';
import { makeBody, bakeBody } from '../src/garment/body.js';
import { buildCloth } from '../src/garment/builder.js';
import { drape } from '../src/garment/drape.js';
const mode = process.argv[2] || 'grid';
const g = draftGarment('tee', 'M');
const raw = makeBody('M', 'ghost');
const body = mode === 'grid' ? bakeBody(raw) : raw;
const cloth = buildCloth(g, body, 14);
// track the HPS vertices (front neck edge endpoints)
const hps = cloth.edgeVerts.front.neck[0];
drape(cloth, body, { onStep: (t, x, shrink) => {
  let maxY = -1e9, inside = 0;
  for (let i = 0; i < cloth.N; i++) { maxY = Math.max(maxY, x[i*3+1]); if (raw.sdf(x[i*3],x[i*3+1],x[i*3+2],shrink) < 0) inside++; }
  console.log(mode, 't', t.toFixed(2), 'shrink', shrink.toFixed(0), 'maxY', maxY.toFixed(0), 'HPS', [x[hps*3],x[hps*3+1],x[hps*3+2]].map(v=>v.toFixed(0)).join(','), 'inside(analytic)', inside);
}});
