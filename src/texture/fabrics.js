// Fabric materials: physical shading parameters + a procedural knit normal-map tile.
// The tile is repeated across the atlas at true stitch size (tileMM × knit size), so the
// knit reads correctly at any zoom and in the path tracer.

export const MATERIALS = {
  cotton: { name: 'Cotton jersey', knit: 'jersey', tileMM: 2.6, rough: 0.92, sheen: 0.35, sheenRough: 0.75, normal: 0.55, gsm: 180 },
  heavy: { name: 'Heavyweight cotton', knit: 'jersey', tileMM: 3.4, rough: 0.95, sheen: 0.3, sheenRough: 0.8, normal: 0.7, gsm: 260 },
  elastane: { name: 'Cotton-elastane', knit: 'jersey', tileMM: 1.9, rough: 0.82, sheen: 0.45, sheenRough: 0.6, normal: 0.4, gsm: 200 },
  interlock: { name: 'Interlock', knit: 'interlock', tileMM: 1.8, rough: 0.85, sheen: 0.4, sheenRough: 0.6, normal: 0.35, gsm: 220 },
  pique: { name: 'Piqué (polo)', knit: 'pique', tileMM: 3.2, rough: 0.9, sheen: 0.3, sheenRough: 0.75, normal: 0.9, gsm: 210 },
  rib: { name: 'Rib knit', knit: 'rib', tileMM: 3.0, rough: 0.9, sheen: 0.35, sheenRough: 0.7, normal: 1.0, gsm: 230 },
  waffle: { name: 'Waffle', knit: 'waffle', tileMM: 5.5, rough: 0.94, sheen: 0.25, sheenRough: 0.8, normal: 1.1, gsm: 240 },
  fleece: { name: 'Fleece / French terry', knit: 'fleece', tileMM: 4.0, rough: 0.98, sheen: 0.85, sheenRough: 0.9, normal: 0.45, gsm: 320 },
  poly: { name: 'Polyester sport knit', knit: 'interlock', tileMM: 1.4, rough: 0.55, sheen: 0.2, sheenRough: 0.35, normal: 0.3, gsm: 140 },
  mesh: { name: 'Athletic mesh', knit: 'mesh', tileMM: 3.0, rough: 0.6, sheen: 0.2, sheenRough: 0.4, normal: 0.8, gsm: 130 },
};

const TILE = 256;

/** Height field generators on a TILE×TILE grid, values ~0..1, seamlessly tileable. */
const KNITS = {
  // jersey: columns of V-shaped loops (two slanted ellipses per stitch)
  jersey(x, y) {
    const cols = 4, rows = 5.5;
    const u = (x / TILE) * cols, v = (y / TILE) * rows;
    const cx = u - Math.floor(u) - 0.5, cy = v - Math.floor(v) - 0.5;
    const leg = (sx) => {
      const ax = (cx - sx * 0.22) * Math.cos(sx * 0.42) - cy * Math.sin(sx * 0.42);
      const ay = (cx - sx * 0.22) * Math.sin(sx * 0.42) + cy * Math.cos(sx * 0.42);
      const d = (ax / 0.2) ** 2 + (ay / 0.55) ** 2;
      return Math.max(0, 1 - d);
    };
    return Math.pow(Math.max(leg(1), leg(-1)), 0.7);
  },
  interlock(x, y) {
    const u = (x / TILE) * 8, v = (y / TILE) * 10;
    return 0.5 + 0.25 * Math.cos(u * Math.PI * 2) * Math.cos(v * Math.PI * 2) + 0.25 * Math.cos(u * Math.PI * 2 + 1.5);
  },
  pique(x, y) {
    const u = (x / TILE) * 4, v = (y / TILE) * 4;
    const cx = u - Math.floor(u) - 0.5, cy = v - Math.floor(v) - 0.5;
    const d = Math.abs(cx) + Math.abs(cy); // diamonds
    return Math.max(0, Math.min(1, (0.5 - d) * 3.5)) ** 0.6;
  },
  rib(x) {
    const u = (x / TILE) * 4;
    const f = u - Math.floor(u);
    return f < 0.62 ? Math.sin((f / 0.62) * Math.PI) ** 0.8 : 0.05;
  },
  waffle(x, y) {
    const u = (x / TILE) * 2, v = (y / TILE) * 2;
    const fx = u - Math.floor(u), fy = v - Math.floor(v);
    // raised grid walls around sunken cells
    const inner = Math.min(1, Math.min(fx, 1 - fx, fy, 1 - fy) * 6);
    return 1 - inner * 0.85;
  },
  fleece(x, y, rnd) {
    return rnd(x, y);
  },
  mesh(x, y) {
    const u = (x / TILE) * 3, v = (y / TILE) * 3 * 1.15;
    const row = Math.floor(v);
    const cx = u - Math.floor(u + (row % 2) * 0.5) - 0.5 + (row % 2) * 0.5, cy = v - row - 0.5;
    const d = Math.hypot(cx, cy * 1.1);
    return Math.min(1, Math.max(0, (d - 0.26) * 6));
  },
};

/** Smooth tileable value noise for fleece. */
function makeNoise(seed = 7) {
  const N = 32;
  const g = new Float32Array(N * N);
  let s = seed;
  for (let i = 0; i < N * N; i++) { s = (s * 16807) % 2147483647; g[i] = (s % 1000) / 1000; }
  const at = (i, j) => g[((j % N + N) % N) * N + ((i % N + N) % N)];
  return (x, y) => {
    let v = 0, amp = 0.55, f = N / TILE;
    for (let o = 0; o < 3; o++) {
      const u = x * f, w = y * f;
      const i = Math.floor(u), j = Math.floor(w), tx = u - i, ty = w - j;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = at(i, j) + (at(i + 1, j) - at(i, j)) * sx;
      const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
      v += (a + (b - a) * sy) * amp;
      amp *= 0.5; f *= 2;
    }
    return v;
  };
}

const tileCache = new Map();

/**
 * Returns { normal: canvas, alpha: canvas|null } for a knit type. Normal maps are in
 * tangent space (OpenGL convention, +Y up), tileable.
 */
export function knitTile(knit) {
  if (tileCache.has(knit)) return tileCache.get(knit);
  const gen = KNITS[knit] || KNITS.jersey;
  const rnd = makeNoise(knit.length * 31);
  const H = new Float32Array(TILE * TILE);
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) H[y * TILE + x] = gen(x, y, rnd);
  const at = (x, y) => H[((y + TILE) % TILE) * TILE + ((x + TILE) % TILE)];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(TILE, TILE);
  const k = 4.5;
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * k;
      const dy = (at(x, y + 1) - at(x, y - 1)) * k;
      let nx = -dx, ny = dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * TILE + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  let alpha = null;
  if (knit === 'mesh') {
    alpha = document.createElement('canvas');
    alpha.width = alpha.height = TILE;
    const a = alpha.getContext('2d');
    const ai = a.createImageData(TILE, TILE);
    for (let i = 0; i < TILE * TILE; i++) {
      const v = H[i] > 0.15 ? 255 : 0;
      ai.data[i * 4] = ai.data[i * 4 + 1] = ai.data[i * 4 + 2] = v;
      ai.data[i * 4 + 3] = 255;
    }
    a.putImageData(ai, 0, 0);
  }
  const res = { normal: canvas, alpha };
  tileCache.set(knit, res);
  return res;
}
