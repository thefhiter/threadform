import { draftGarment } from '../src/garment/patterns.js';
import { makeBody, bakeBody } from '../src/garment/body.js';
import { buildCloth } from '../src/garment/builder.js';
import { drape, drapeStats } from '../src/garment/drape.js';
const g = draftGarment('tee', 'M');
const body = bakeBody(makeBody('M', process.argv[2] || 'ghost'));
const cloth = buildCloth(g, body, 14);
for (const [steps, iters] of [[1500, 1], [900, 2], [700, 2], [600, 3], [500, 3]]) {
  const t = performance.now();
  const r = drape(cloth, body, { steps, dt: 3 / steps, iters });
  const st = drapeStats(cloth, r, body);
  console.log(`steps ${steps} iters ${iters}: ${(performance.now() - t).toFixed(0)}ms mean ${(st.meanStretch * 100).toFixed(2)}% max ${(st.maxStretch * 100).toFixed(0)}% inside ${st.insideBody} y ${st.bbox.maxY.toFixed(0)}..${st.bbox.minY.toFixed(0)} x ${st.bbox.minX.toFixed(0)}..${st.bbox.maxX.toFixed(0)}`);
}
