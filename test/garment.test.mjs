// Garment engine tests: drafting, grading, meshing, seams, symmetry and draping.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GARMENTS, SIZES, draftGarment } from '../src/garment/patterns.js';
import { polylineLength } from '../src/garment/geom2d.js';
import { makeBody, bakeBody } from '../src/garment/body.js';
import { buildCloth } from '../src/garment/builder.js';
import { drape, drapeStats } from '../src/garment/drape.js';
import { seamMaps, nearestSeam } from '../src/garment/spaces.js';

const edge = (g, pid, eid) => g.pieces.find((p) => p.id === pid).edges.find((e) => e.id === eid).pts;

test('every garment drafts in every size with closed, chained outlines', () => {
  for (const { id } of GARMENTS) {
    for (const size of SIZES) {
      const g = draftGarment(id, size);
      assert.ok(g.pieces.length >= 2, `${id} ${size} has pieces`);
      for (const p of g.pieces) {
        for (let i = 0; i < p.edges.length; i++) {
          const a = p.edges[i].pts, b = p.edges[(i + 1) % p.edges.length].pts;
          const end = a[a.length - 1], start = b[0];
          assert.ok(Math.hypot(end.x - start.x, end.y - start.y) < 1e-6, `${id} ${size} ${p.id}: ${p.edges[i].id} → next edge is continuous`);
        }
      }
    }
  }
});

test('grading grows the garment monotonically from XS to 3XL', () => {
  for (const { id } of GARMENTS) {
    const m = SIZES.map((s) => draftGarment(id, s).measures);
    for (let i = 1; i < m.length; i++) {
      assert.ok(m[i].halfChest > m[i - 1].halfChest, `${id}: chest grows ${SIZES[i - 1]} → ${SIZES[i]}`);
      assert.ok(m[i].length > m[i - 1].length, `${id}: length grows`);
    }
  }
});

test('sleeve caps are drafted to fit their armholes (within 2 %)', () => {
  for (const id of ['tee', 'tee-oversized', 'tee-long', 'tee-crop']) {
    const g = draftGarment(id, 'M');
    const armhole = polylineLength(edge(g, 'front', 'armholeR')) + polylineLength(edge(g, 'back', 'armholeL'));
    const cap = polylineLength(edge(g, 'sleeveL', 'capA')) + polylineLength(edge(g, 'sleeveL', 'capB'));
    assert.ok(Math.abs(cap - armhole) / armhole < 0.02, `${id}: cap ${cap.toFixed(1)} vs armhole ${armhole.toFixed(1)}`);
  }
});

test('classic tee M matches its spec (53 × 73 cm front panel)', () => {
  const g = draftGarment('tee', 'M');
  const f = g.pieces.find((p) => p.id === 'front');
  assert.equal(Math.round(f.bounds.w), 530);
  assert.equal(Math.round(f.bounds.h), 730);
});

test('meshing: seams pair 1:1 and every vertex has a mirror partner', () => {
  for (const { id } of GARMENTS) {
    for (const size of ['XS', 'M', '3XL']) {
      const g = draftGarment(id, size);
      const body = bakeBody(makeBody(size, 'hanger', { boardHalfWidth: g.dims.W }), 18);
      const c = buildCloth(g, body, 14);
      for (const [pa, ea, pb, eb] of g.seams) {
        assert.equal(c.edgeVerts[pa][ea].length, c.edgeVerts[pb][eb].length, `${id} ${size} ${pa}.${ea} ↔ ${pb}.${eb}`);
      }
      assert.ok(c.mirror, `${id} ${size}: mirror map complete`);
      for (let i = 0; i < c.N; i++) assert.equal(c.mirror[c.mirror[i]], i);
    }
  }
});

test('seam maps unfold neighbouring pieces edge to edge', () => {
  const g = draftGarment('tee', 'M');
  const maps = seamMaps(g);
  // artwork near the front's right side seam continues onto the back's left side
  const p = edge(g, 'front', 'sideR')[0];
  const hit = nearestSeam(maps, 'back', 'front', { x: p.x - 20, y: p.y + 100 });
  assert.ok(hit, 'front → back seam found');
  assert.equal(hit.link.edge, edge(g, 'front', 'sideR'), 'picked the side seam, not a shoulder');
  const [a, b, c, d, e, f] = hit.link.m;
  const q = { x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f };
  const target = edge(g, 'back', 'sideL');
  const near = Math.min(...[target[0], target[target.length - 1]].map((t) => Math.hypot(t.x - q.x, t.y - q.y)));
  assert.ok(near < 12, `mapped underarm lands on the back side seam (${near.toFixed(2)} mm)`);
});

test('drape: classic tee hangs on the hanger body, seams welded, cloth barely stretched, symmetric', () => {
  const g = draftGarment('tee', 'M');
  const body = bakeBody(makeBody('M', 'hanger', { boardHalfWidth: g.dims.W }));
  const c = buildCloth(g, body, 14);
  const r = drape(c, body, { steps: 1200 });
  const st = drapeStats(c, r, body);
  assert.equal(st.insideBody, 0, 'no cloth inside the body');
  assert.ok(st.meanTension < 0.06, `mean tension ${(st.meanTension * 100).toFixed(2)} %`);
  assert.ok(st.bbox.maxY > -40 && st.bbox.maxY < 30, `shoulders stay on the hanger (top at ${st.bbox.maxY.toFixed(1)} mm)`);
  assert.ok(Math.abs(st.bbox.minX + st.bbox.maxX) < 1, 'left/right symmetric');
  for (let k = 0; k < c.seams.length; k += 2) {
    const a = c.seams[k] * 3, b = c.seams[k + 1] * 3;
    const gap = Math.hypot(r.pos[a] - r.pos[b], r.pos[a + 1] - r.pos[b + 1], r.pos[a + 2] - r.pos[b + 2]);
    assert.ok(gap < 1e-3, 'seams are welded');
  }
});
