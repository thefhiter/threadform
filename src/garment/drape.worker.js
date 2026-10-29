// Drapes garments off the main thread and streams the sewing animation back.
import { draftGarment } from './patterns.js';
import { makeBody, bakeBody } from './body.js';
import { buildCloth } from './builder.js';
import { drape, drapeStats } from './drape.js';

const bodies = new Map();

self.onmessage = (e) => {
  const { id, garment: gid, size, pose, frames = true } = e.data;
  try {
    const g = draftGarment(gid, size);
    const bkey = `${size}|${pose}|${pose === 'flat' ? Math.round(g.dims.W) : ''}`;
    let body = bodies.get(bkey);
    if (!body) {
      body = bakeBody(makeBody(size, pose, { boardHalfWidth: g.dims.W }));
      bodies.set(bkey, body);
    }
    const cloth = buildCloth(g, body, 14);
    self.postMessage({
      type: 'setup', id,
      N: cloth.N, tris: cloth.tris, uv2d: cloth.uv2d, piece: cloth.piece, pieces: cloth.pieces,
      edgeVerts: cloth.edgeVerts, pos: Float32Array.from(cloth.pos),
    });
    const t0 = performance.now();
    const res = drape(cloth, body, {
      stepEvery: frames ? 60 : 1e9,
      onStep: (t, x) => self.postMessage({ type: 'frame', id, t, pos: Float32Array.from(x) }),
      onProgress: (p) => self.postMessage({ type: 'progress', id, p }),
    });
    const stats = drapeStats(cloth, res, body);
    stats.ms = Math.round(performance.now() - t0);
    self.postMessage({ type: 'done', id, pos: res.pos, weld: res.weld, stats }, [res.pos.buffer, res.weld.buffer]);
  } catch (err) {
    self.postMessage({ type: 'error', id, message: String(err && err.stack || err) });
  }
};
