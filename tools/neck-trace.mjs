import { draftGarment } from '../src/garment/patterns.js';
import { makeBody, bakeBody } from '../src/garment/body.js';
import { buildCloth } from '../src/garment/builder.js';
import { drape } from '../src/garment/drape.js';
const g = draftGarment('hoodie', 'M');
const body = bakeBody(makeBody('M', 'hanger', { boardHalfWidth: g.dims.W }));
const c = buildCloth(g, body, 14);
const cf = c.edgeVerts.front.neckL[c.edgeVerts.front.neckL.length - 1];
const hoodTop = c.edgeVerts.hoodL.face[c.edgeVerts.hoodL.face.length - 1];
const hem = c.edgeVerts.front.hem[Math.floor(c.edgeVerts.front.hem.length / 2)];
drape(c, body, { stepEvery: 75, onStep: (t, x) => {
  const f = (i) => `${x[i * 3 + 1].toFixed(0)},${x[i * 3 + 2].toFixed(0)}`;
  console.log(`t ${t.toFixed(2)}  CF neck y,z ${f(cf)}   hood face top ${f(hoodTop)}   front hem ${f(hem)}   head y ${body.head.c[1].toFixed(0)} z ${body.head.c[2].toFixed(0)} r ${body.head.r.map((v) => v.toFixed(0)).join('/')}`);
} });
