import { draftGarment } from '../src/garment/patterns.js';
import { makeBody, bakeBody } from '../src/garment/body.js';
import { buildCloth } from '../src/garment/builder.js';
import { drape } from '../src/garment/drape.js';
const g = draftGarment(process.argv[2] || 'tee', 'M');
const body = bakeBody(makeBody('M', process.argv[3] || 'ghost'));
const cloth = buildCloth(g, body, 14);
const P = cloth.pos;
const p3 = (i) => [P[i*3],P[i*3+1],P[i*3+2]].map(v=>v.toFixed(0)).join(',');
for (const [pa, ea, pb, eb] of g.seams) {
  const A = cloth.edgeVerts[pa][ea], B = cloth.edgeVerts[pb][eb];
  console.log(`${pa}.${ea} [${p3(A[0])} → ${p3(A[A.length-1])}]  ${pb}.${eb} [${p3(B[0])} → ${p3(B[B.length-1])}] n=${A.length}`);
}
const r = drape(cloth, body, {});
const R = r.pos; const { i: SI, j: SJ, rest: SR } = cloth.stretch;
const bad = [];
for (let k = 0; k < SI.length; k++) { const a = SI[k]*3, b = SJ[k]*3; const L = Math.hypot(R[a]-R[b],R[a+1]-R[b+1],R[a+2]-R[b+2]); const e = L/SR[k]-1; if (e > 0.25) bad.push([e, SI[k], SJ[k]]); }
bad.sort((a,b)=>b[0]-a[0]);
console.log('edges >25% stretch:', bad.length);
for (const [e,i,j] of bad.slice(0,12)) console.log(' ', e.toFixed(2), cloth.pieces[cloth.piece[i]].id, 'uv', cloth.uv2d[i*2].toFixed(0), cloth.uv2d[i*2+1].toFixed(0), '3d', [R[i*3],R[i*3+1],R[i*3+2]].map(v=>v.toFixed(0)).join(','));
