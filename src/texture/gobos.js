// Procedural gobo textures (what a studio light shines through): blinds, window frames,
// leaves and palm fronds. White = light passes, black = shadow. Soft edges via blur.

const cache = new Map();

function rng(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

function leaf(ctx, x, y, len, wid, ang) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.5, -wid, len, 0);
  ctx.quadraticCurveTo(len * 0.5, wid, 0, 0);
  ctx.fill();
  ctx.restore();
}

export function goboCanvas(kind, size = 1024) {
  const key = kind + size;
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const raw = document.createElement('canvas');
  raw.width = raw.height = size;
  const r = raw.getContext('2d');
  r.fillStyle = '#fff';
  r.fillRect(0, 0, size, size);
  r.fillStyle = '#000';
  const R = rng(kind.length * 97 + 13);
  let blur = 6;
  if (kind === 'blinds') {
    const n = 14;
    r.save();
    r.translate(size / 2, size / 2);
    r.rotate(-0.12);
    for (let i = -n; i < n; i++) r.fillRect(-size, i * (size / n) * 0.9, size * 2, (size / n) * 0.42);
    r.restore();
    blur = 5;
  } else if (kind === 'window') {
    // a big window: dark surround, four panes split by mullions
    r.fillRect(0, 0, size, size);
    r.fillStyle = '#fff';
    const m = size * 0.16, w = size - 2 * m, bar = size * 0.035;
    r.fillRect(m, m, w, w);
    r.fillStyle = '#000';
    r.fillRect(size / 2 - bar / 2, m, bar, w);
    r.fillRect(m, size / 2 - bar / 2, w, bar);
    blur = 9;
  } else if (kind === 'leaves') {
    for (let i = 0; i < 70; i++) {
      const x = R() * size, y = R() * size;
      leaf(r, x, y, size * (0.06 + R() * 0.08), size * (0.02 + R() * 0.025), R() * Math.PI * 2);
    }
    // a few branches
    r.strokeStyle = '#000';
    r.lineWidth = size * 0.008;
    for (let i = 0; i < 6; i++) {
      r.beginPath();
      r.moveTo(R() * size, R() * size);
      r.quadraticCurveTo(R() * size, R() * size, R() * size, R() * size);
      r.stroke();
    }
    blur = 10;
  } else if (kind === 'palms') {
    for (let f = 0; f < 4; f++) {
      const ox = size * (0.15 + R() * 0.7), oy = size * (R() < 0.5 ? -0.05 : 1.05);
      const ang = Math.atan2(size / 2 - oy, size / 2 - ox) + (R() - 0.5) * 0.8;
      const L = size * (0.7 + R() * 0.3);
      r.strokeStyle = '#000';
      r.lineWidth = size * 0.01;
      r.beginPath();
      r.moveTo(ox, oy);
      const ex = ox + Math.cos(ang) * L, ey = oy + Math.sin(ang) * L;
      r.lineTo(ex, ey);
      r.stroke();
      for (let k = 0.08; k < 1; k += 0.035) {
        const px = ox + (ex - ox) * k, py = oy + (ey - oy) * k;
        const ll = size * 0.17 * Math.sin(Math.PI * Math.min(1, k * 1.15));
        leaf(r, px, py, ll, size * 0.012, ang + 0.75);
        leaf(r, px, py, ll, size * 0.012, ang - 0.75);
      }
    }
    blur = 8;
  }
  ctx.filter = `blur(${blur * (size / 1024)}px)`;
  ctx.drawImage(raw, 0, 0);
  ctx.filter = 'none';
  cache.set(key, c);
  return c;
}

export const GOBOS = [
  { id: 'none', name: 'None' },
  { id: 'window', name: 'Window' },
  { id: 'blinds', name: 'Blinds' },
  { id: 'leaves', name: 'Leaves' },
  { id: 'palms', name: 'Palm fronds' },
];
