import { makeBody, bakeBody, sdfNormal } from '../src/garment/body.js';
const b = makeBody('M', 'ghost'); const g = bakeBody(b);
let maxErr = 0, worst; const n = [0,0,0], n2=[0,0,0]; let angWorst = 1;
for (let k = 0; k < 200000; k++) {
  const x = (Math.random()*2-1)*500, y = 150 - Math.random()*1100, z = (Math.random()*2-1)*200;
  const a = b.sdf(x,y,z,0);
  if (Math.abs(a) > 30) continue;
  const c = g.sample(x,y,z,0,n);
  sdfNormal(b.sdf,x,y,z,0,n2);
  const dot = n[0]*n2[0]+n[1]*n2[1]+n[2]*n2[2];
  if (Math.abs(a-c) > maxErr) { maxErr = Math.abs(a-c); worst = [x,y,z,a,c]; }
  if (dot < angWorst) { angWorst = dot; }
}
console.log('max err', maxErr.toFixed(2), worst.map(v=>v.toFixed(1)).join(' '), 'worst normal dot', angWorst.toFixed(3));
// shoulder top probe
for (const x of [0, 60, 100, 150, 200, 240]) {
  let y = 200; while (b.sdf(x, y, -10, 0) > 0 && y > -400) y -= 1;
  let yg = 200; while (g.sdf(x, yg, -10, 0) > 0 && yg > -400) yg -= 1;
  console.log('x', x, 'top surface y analytic', y, 'grid', yg);
}
