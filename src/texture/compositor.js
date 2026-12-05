// Paints the pattern atlas: one canvas holding every pattern piece at true scale, laid out
// exactly like the pattern editor. The same pixels texture the 3D garment (UVs = pattern
// coordinates) and are cut out per piece for print files.

import { resample, polylineLength } from '../garment/geom2d.js';
import { seamMaps, nearestSeam } from '../garment/spaces.js';

export const FONT_STACKS = {
  'Inter': "'Inter Variable', Inter, system-ui, sans-serif",
  'Space Grotesk': "'Space Grotesk', system-ui, sans-serif",
  'Anton': "Anton, Impact, 'Arial Narrow', sans-serif",
  'Bebas Neue': "'Bebas Neue', Impact, sans-serif",
  'Archivo Black': "'Archivo Black', 'Arial Black', sans-serif",
  'Playfair Display': "'Playfair Display', Georgia, serif",
  'Permanent Marker': "'Permanent Marker', 'Comic Sans MS', cursive",
  'Rubik Mono One': "'Rubik Mono One', monospace",
  'Pacifico': "Pacifico, 'Brush Script MT', cursive",
  'Oswald': "Oswald, 'Arial Narrow', sans-serif",
  'JetBrains Mono': "'JetBrains Mono', ui-monospace, monospace",
  'UnifrakturMaguntia': "UnifrakturMaguntia, 'Old English Text MT', serif",
  'Cairo': "Cairo, 'Segoe UI', Tahoma, sans-serif",
  'Noto Sans JP': "'Noto Sans JP', 'Yu Gothic', 'Meiryo', sans-serif",
};

/** Outline offset outwards by d mm (print bleed / texture padding). */
export function offsetOutline(outline, d) {
  const n = outline.length;
  // signed area tells us which side is outside
  let A = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) A += outline[j].x * outline[i].y - outline[i].x * outline[j].y;
  const s = A > 0 ? -1 : 1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = outline[(i - 1 + n) % n], p1 = outline[i], p2 = outline[(i + 1) % n];
    let ax = p1.x - p0.x, ay = p1.y - p0.y, bx = p2.x - p1.x, by = p2.y - p1.y;
    const la = Math.hypot(ax, ay) || 1, lb = Math.hypot(bx, by) || 1;
    ax /= la; ay /= la; bx /= lb; by /= lb;
    let nx = -(ay + by), ny = ax + bx;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl; ny /= nl;
    const miter = Math.min(3, 1 / Math.max(0.3, nx * -ay + ny * ax));
    out.push({ x: p1.x + s * nx * d * miter, y: p1.y + s * ny * d * miter });
  }
  return out;
}

const pathFrom = (ctx, pts) => {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
};

/** Shade a hex colour (k < 1 darker). */
export function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

export function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255);
}

export function filterFor(adj) {
  if (!adj) return 'none';
  const f = [];
  if (adj.hue) f.push(`hue-rotate(${adj.hue}deg)`);
  if (adj.sat !== undefined && adj.sat !== 1) f.push(`saturate(${adj.sat})`);
  if (adj.bright !== undefined && adj.bright !== 1) f.push(`brightness(${adj.bright})`);
  if (adj.contrast !== undefined && adj.contrast !== 1) f.push(`contrast(${adj.contrast})`);
  if (adj.gray) f.push('grayscale(1)');
  if (adj.invert) f.push('invert(1)');
  return f.length ? f.join(' ') : 'none';
}

// ---------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------

const measureCanvas = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;

export function fontString(l, sizeMM) {
  return `${l.italic ? 'italic ' : ''}${l.weight || 700} ${sizeMM}px ${FONT_STACKS[l.font] || FONT_STACKS.Inter}`;
}

/** Natural size (mm) of a text layer at its font size. */
export function measureText(l) {
  const ctx = measureCanvas;
  const size = l.fontSize || 40;
  ctx.font = fontString(l, 100);
  const k = size / 100;
  const lines = String(l.text || ' ').split('\n');
  const ls = (l.letterSpacing || 0) * 100;
  let w = 0;
  for (const line of lines) w = Math.max(w, (ctx.measureText(line).width + ls * Math.max(0, [...line].length - 1)) * k);
  const lh = size * (l.lineHeight || 1.05);
  let h = lh * lines.length;
  const arc = ((l.arc || 0) * Math.PI) / 180;
  if (Math.abs(arc) > 0.01) {
    const R = w / Math.abs(arc);
    const sag = R * (1 - Math.cos(Math.min(Math.PI, Math.abs(arc)) / 2));
    const chord = Math.abs(arc) >= Math.PI ? 2 * R : 2 * R * Math.sin(Math.abs(arc) / 2);
    w = Math.max(chord + size * 0.6, size);
    h = h + sag;
  }
  return { w: Math.max(1, w + (l.strokeWidth || 0) * 2), h: Math.max(1, h + (l.strokeWidth || 0) * 2) };
}

const JOINED = /[֐-ࣿऀ-෿יִ-﷿ﹰ-﻿]/;

function drawText(ctx, l) {
  const size = l.fontSize || 40;
  const nat = measureText(l);
  // the layer box may have been resized: scale uniformly from the natural size
  const sx = l.w / nat.w, sy = l.h / nat.h;
  ctx.scale(sx, sy);
  ctx.font = fontString(l, size);
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const lines = String(l.text || '').split('\n');
  const ls = (l.letterSpacing || 0) * size;
  const lh = size * (l.lineHeight || 1.05);
  const arc = ((l.arc || 0) * Math.PI) / 180;
  const paint = (fn) => {
    if (l.strokeWidth > 0) {
      ctx.strokeStyle = l.strokeColor || '#000';
      ctx.lineWidth = l.strokeWidth * 2;
      fn((s, x, y) => ctx.strokeText(s, x, y));
    }
    ctx.fillStyle = l.color || '#111';
    fn((s, x, y) => ctx.fillText(s, x, y));
  };
  if (Math.abs(arc) > 0.01 && lines.length === 1) {
    const chars = [...lines[0]];
    const widths = chars.map((c) => ctx.measureText(c).width + ls);
    const total = widths.reduce((a, b) => a + b, 0) - ls;
    const R = total / Math.abs(arc);
    const sgn = Math.sign(arc);
    const sag = R * (1 - Math.cos(Math.abs(arc) / 2));
    // circle centre below (arc > 0, smile-down "rainbow") or above
    const cy = sgn > 0 ? -nat.h / 2 + size / 2 + R : nat.h / 2 - size / 2 - R;
    ctx.textAlign = 'center';
    paint((op) => {
      let a = -total / 2;
      chars.forEach((c, i) => {
        const mid = a + widths[i] / 2 - ls / 2;
        const th = mid / R;
        ctx.save();
        ctx.translate(0, cy);
        ctx.rotate(sgn * th);
        ctx.translate(0, -sgn * R);
        op(c, 0, 0);
        ctx.restore();
        a += widths[i];
      });
    });
    void sag;
    return;
  }
  const align = l.align || 'center';
  ctx.textAlign = align === 'left' ? 'left' : align === 'right' ? 'right' : 'center';
  const x0 = align === 'left' ? -nat.w / 2 + (l.strokeWidth || 0) : align === 'right' ? nat.w / 2 - (l.strokeWidth || 0) : 0;
  const top = -((lines.length - 1) * lh) / 2;
  paint((op) => {
    lines.forEach((line, i) => {
      // joined scripts (Arabic, Hebrew, Indic…) must be drawn as a whole line so the browser
      // shapes them; per-letter drawing would break every connection
      if (!ls || JOINED.test(line)) { op(line, x0, top + i * lh); return; }
      // manual letter spacing
      const chars = [...line];
      const widths = chars.map((c) => ctx.measureText(c).width);
      const total = widths.reduce((a, b) => a + b, 0) + ls * (chars.length - 1);
      let x = align === 'left' ? x0 : align === 'right' ? x0 - total : -total / 2;
      ctx.save();
      ctx.textAlign = 'left';
      chars.forEach((c, k) => { op(c, x, top + i * lh); x += widths[k] + ls; });
      ctx.restore();
    });
  });
}

// ---------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------

function drawShape(ctx, l) {
  const w = l.w, h = l.h;
  ctx.beginPath();
  switch (l.shape) {
    case 'ellipse': ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case 'triangle': ctx.moveTo(0, -h / 2); ctx.lineTo(w / 2, h / 2); ctx.lineTo(-w / 2, h / 2); ctx.closePath(); break;
    case 'star': {
      const n = l.points || 5;
      for (let i = 0; i < n * 2; i++) {
        const r = i % 2 ? 0.45 : 1;
        const a = -Math.PI / 2 + (i * Math.PI) / n;
        ctx.lineTo((Math.cos(a) * r * w) / 2, (Math.sin(a) * r * h) / 2);
      }
      ctx.closePath();
      break;
    }
    case 'line': ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); break;
    case 'stripes': {
      const n = Math.max(1, l.count || 3);
      const sh = h / (n * 2 - 1);
      for (let i = 0; i < n; i++) ctx.rect(-w / 2, -h / 2 + i * 2 * sh, w, sh);
      break;
    }
    default: {
      const r = Math.min(l.radius || 0, w / 2, h / 2);
      ctx.roundRect(-w / 2, -h / 2, w, h, r);
    }
  }
  if (l.shape !== 'line' && l.fill !== 'none') { ctx.fillStyle = l.fill || '#ff5b3a'; ctx.fill(); }
  if (l.strokeWidth > 0 || l.shape === 'line') {
    ctx.strokeStyle = l.strokeColor || l.fill || '#111';
    ctx.lineWidth = Math.max(0.5, l.strokeWidth || 4);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------------------
// Layers
// ---------------------------------------------------------------------------------------

export function drawLayer(ctx, l, assets) {
  if (!l.visible) return;
  ctx.save();
  ctx.translate(l.x, l.y);
  if (l.rot) ctx.rotate((l.rot * Math.PI) / 180);
  if (l.flipX || l.flipY) ctx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
  ctx.globalAlpha = l.opacity ?? 1;
  ctx.globalCompositeOperation = l.blend || 'source-over';
  if (l.type === 'image') {
    const a = assets[l.asset];
    if (a && a.img && a.img.complete && a.img.naturalWidth) {
      ctx.filter = filterFor(l.adjust);
      ctx.drawImage(a.img, -l.w / 2, -l.h / 2, l.w, l.h);
      ctx.filter = 'none';
    }
  } else if (l.type === 'text') {
    drawText(ctx, l);
  } else if (l.type === 'shape') {
    drawShape(ctx, l);
  }
  ctx.restore();
}

/** All-over repeat pattern, phase-aligned in garment space so it continues across seams. */
function drawRepeat(ctx, l, assets, piece, affine) {
  const a = assets[l.asset];
  if (!a || !a.img || !a.img.naturalWidth || !l.visible) return;
  const tile = l.tile || 80;
  const th = tile * (a.h / a.w);
  ctx.save();
  ctx.globalAlpha = l.opacity ?? 1;
  ctx.globalCompositeOperation = l.blend || 'source-over';
  ctx.filter = filterFor(l.adjust);
  // work in garment space (true scale) so neighbouring pieces line up
  if (affine) ctx.transform(...affine.simInv);
  ctx.rotate(((l.rot || 0) * Math.PI) / 180);
  const b = piece.worldBox || { minX: -800, maxX: 800, minY: -200, maxY: 1200 };
  const R = Math.hypot(b.maxX - b.minX, b.maxY - b.minY) + tile * 2;
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const ox = ((l.offX || 0) % tile + tile) % tile, oy = ((l.offY || 0) % th + th) % th;
  const stagger = l.stagger ? tile / 2 : 0;
  let row = 0;
  for (let y = Math.floor((cy - R) / th) * th + oy; y < cy + R; y += th, row++) {
    for (let x = Math.floor((cx - R) / tile) * tile + ox + (row % 2 ? stagger : 0); x < cx + R; x += tile) {
      ctx.drawImage(a.img, x, y, tile * (l.scaleArt || 0.9), th * (l.scaleArt || 0.9));
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------------------
// Atlas
// ---------------------------------------------------------------------------------------

export class Compositor {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: false });
    this.garment = null;
    this.scale = 1;
  }

  /** Size the atlas for a garment: px per mm chosen so the longest side fits maxPx. */
  setGarment(garment, maxPx = 4096) {
    this.garment = garment;
    const L = garment.layout;
    this.scale = Math.min(maxPx / L.w, maxPx / L.h, 6);
    this.canvas.width = Math.round(L.w * this.scale);
    this.canvas.height = Math.round(L.h * this.scale);
    for (const p of garment.pieces) {
      p.bleed = offsetOutline(p.outline, 5);
    }
    this.seams = seamMaps(garment);
  }

  /** Per-piece garment-space maps from the drape (gradients, repeats). */
  setSpaces(spaces) {
    this.affines = spaces?.affines || null;
    this.garmentBox = spaces?.box || null;
  }

  /**
   * Paint the atlas.
   * @param doc design document
   * @param assets asset registry (with loaded images)
   * @param side 'outside' | 'inside'
   * @param affines optional per-piece pattern→garment-space affine maps (from the drape)
   */
  draw(doc, assets, side = 'outside') {
    const affines = this.affines;
    const g = this.garment;
    if (!g) return;
    const ctx = this.ctx;
    const s = this.scale;
    const L = g.layout;
    const F = doc.fabric;
    const inside = side === 'inside';
    const layers = inside ? doc.inside : doc.layers;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = F.color;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    for (const p of g.pieces) {
      const o = L.pos[p.id];
      ctx.save();
      ctx.setTransform(s, 0, 0, s, o.x * s, o.y * s);
      if (inside) ctx.scale(-1, 1); // inside is seen mirrored
      pathFrom(ctx, p.bleed);
      ctx.clip();
      this.paintBase(ctx, p, F, affines?.[p.id], inside);
      for (const l of layers) {
        if (l.type === 'repeat') { if (l.pieces === 'all' || (l.pieces || []).includes(p.id)) drawRepeat(ctx, l, assets, p, affines?.[p.id]); continue; }
        if (l.piece === p.id) drawLayer(ctx, l, assets);
        else if (l.wrap && l.piece) this.drawWrapped(ctx, l, p, assets);
      }
      if (!inside) this.paintStitches(ctx, p, F);
      ctx.restore();
    }
    // rib trims: plain rectangles
    for (const t of g.trims) {
      const o = L.pos[t.id];
      ctx.save();
      ctx.setTransform(s, 0, 0, s, o.x * s, o.y * s);
      ctx.beginPath();
      ctx.rect(-4, -4, t.w + 8, t.h + 8);
      ctx.clip();
      const c = F.ribColor || F.pieceColors?.[t.id] || F.color;
      ctx.fillStyle = inside ? shade(c, 0.93) : c;
      ctx.fillRect(-4, -4, t.w + 8, t.h + 8);
      for (const l of layers) if (l.piece === t.id) drawLayer(ctx, l, assets);
      ctx.restore();
    }
  }

  /**
   * Paint one piece (or trim) into any context that is already transformed so 1 unit = 1 mm
   * in piece coordinates. Used for print files at full resolution.
   * opts.base=false → artwork only (transparent background, no stitches).
   */
  paintPiece(ctx, pieceId, doc, assets, opts = {}) {
    const g = this.garment;
    const F = doc.fabric;
    const layers = opts.side === 'inside' ? doc.inside : doc.layers;
    const p = g.pieces.find((x) => x.id === pieceId);
    ctx.save();
    if (p) {
      pathFrom(ctx, opts.bleed === false ? p.outline : p.bleed);
      ctx.clip();
      if (opts.base !== false) this.paintBase(ctx, p, F, this.affines?.[p.id], false);
      for (const l of layers) {
        if (l.type === 'repeat') { if (l.pieces === 'all' || (l.pieces || []).includes(p.id)) drawRepeat(ctx, l, assets, p, this.affines?.[p.id]); continue; }
        if (l.piece === p.id) drawLayer(ctx, l, assets);
        else if (l.wrap && l.piece) this.drawWrapped(ctx, l, p, assets);
      }
      if (opts.base !== false && opts.stitches) this.paintStitches(ctx, p, F);
    } else {
      const t = g.trims.find((x) => x.id === pieceId);
      ctx.beginPath();
      ctx.rect(-4, -4, t.w + 8, t.h + 8);
      ctx.clip();
      if (opts.base !== false) {
        ctx.fillStyle = F.ribColor || F.pieceColors?.[t.id] || F.color;
        ctx.fillRect(-4, -4, t.w + 8, t.h + 8);
      }
      for (const l of layers) if (l.piece === t.id) drawLayer(ctx, l, assets);
    }
    ctx.restore();
  }

  paintBase(ctx, p, F, affine, inside) {
    const base = F.pieceColors?.[p.id] || F.color;
    const b = p.bounds;
    if (F.mode === 'gradient' && !F.pieceColors?.[p.id]) {
      ctx.save();
      if (affine) ctx.transform(...affine.inv);
      const gb = this.garmentBox || { minX: -400, maxX: 400, minY: 0, maxY: 800 };
      const gr = F.gradient;
      const cx = (gb.minX + gb.maxX) / 2, cy = (gb.minY + gb.maxY) / 2;
      let grad;
      if (gr.type === 'radial') {
        const R = Math.hypot(gb.maxX - gb.minX, gb.maxY - gb.minY) / 2;
        grad = ctx.createRadialGradient(cx, cy - (gb.maxY - gb.minY) * 0.12, 0, cx, cy, R);
      } else {
        const a = ((gr.angle ?? 90) * Math.PI) / 180;
        const dx = Math.cos(a), dy = Math.sin(a);
        const half = (Math.abs(dx) * (gb.maxX - gb.minX) + Math.abs(dy) * (gb.maxY - gb.minY)) / 2;
        grad = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
      }
      for (const st of gr.stops) grad.addColorStop(Math.min(1, Math.max(0, st.p)), inside ? shade(st.c, 0.93) : st.c);
      ctx.fillStyle = grad;
      ctx.fillRect(-5000, -5000, 10000, 10000);
      ctx.restore();
    } else {
      ctx.fillStyle = inside ? shade(base, 0.93) : base;
      ctx.fillRect(b.minX - 20, b.minY - 20, b.w + 40, b.h + 40);
    }
  }

  /** Double-needle topstitching along hems. */
  paintStitches(ctx, p, F) {
    const g = this.garment;
    const lum = luminance(F.pieceColors?.[p.id] || F.color);
    ctx.save();
    ctx.strokeStyle = lum > 0.35 ? 'rgba(0,0,0,0.20)' : 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 0.45;
    ctx.setLineDash([2.2, 1.1]);
    for (const [pid, eid, off] of g.stitch || []) {
      if (pid !== p.id) continue;
      const e = p.edges.find((x) => x.id === eid);
      if (!e) continue;
      // hems are horizontal: offset straight up into the piece
      for (const d of [off - 6.5, off]) {
        const pts = resample(e.pts, Math.max(2, Math.round(polylineLength(e.pts) / 4)));
        ctx.beginPath();
        pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y - d) : ctx.moveTo(q.x, q.y - d)));
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Continue a layer from a neighbouring piece across a seam (pieces unfolded flat). */
  drawWrapped(ctx, l, p, assets) {
    // the seam this artwork actually crosses: the one nearest to it, within its reach
    const hit = this.seams && nearestSeam(this.seams, p.id, l.piece, { x: l.x, y: l.y });
    if (!hit || hit.dist > Math.hypot(l.w, l.h) / 2 + 2) return;
    const link = hit.link;
    ctx.save();
    ctx.transform(...link.m);
    drawLayer(ctx, l, assets);
    ctx.restore();
  }
}
