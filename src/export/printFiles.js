// Print-ready files: every pattern piece as a PNG at true physical size (DPI written into the
// file), plus a real-scale SVG cut pattern and a README. Two modes:
//   artwork — transparent background, just the print (DTG / screen / DTF)
//   panels  — full coloured panels with 5 mm bleed (sublimation, cut & sew)

import JSZip from 'jszip';
import { engine } from '../engine.js';
import { useStore } from '../state/store.js';
import { download, slug } from './download.js';
import { fmt } from '../editor2d/units.js';

import { pngWithDpi } from './png.js';

const MAX_SIDE = 16000;
const MAX_AREA = 200e6;

/** Render one piece at a DPI. Returns { canvas, dpi } (DPI may be lowered to fit browser limits). */
export function renderPiece(id, { dpi = 300, mode = 'artwork', side = 'outside' } = {}) {
  const g = engine.garment;
  const st = useStore.getState();
  const p = g.pieces.find((x) => x.id === id);
  const t = g.trims.find((x) => x.id === id);
  const b = p ? p.bounds : { minX: 0, minY: 0, w: t.w, h: t.h };
  const bleed = mode === 'panels' ? 5 : 0;
  const W = b.w + bleed * 2, H = b.h + bleed * 2;
  let k = dpi / 25.4;
  k = Math.min(k, MAX_SIDE / W, MAX_SIDE / H, Math.sqrt(MAX_AREA / (W * H)));
  const c = document.createElement('canvas');
  c.width = Math.round(W * k);
  c.height = Math.round(H * k);
  const ctx = c.getContext('2d');
  ctx.setTransform(k, 0, 0, k, (bleed - b.minX) * k, (bleed - b.minY) * k);
  const comp = side === 'inside' ? engine.inside : engine.outside;
  comp.paintPiece(ctx, id, st.doc, st.assets, { base: mode === 'panels', side, bleed: mode === 'panels', stitches: false });
  return { canvas: c, dpi: Math.round(k * 25.4 * 10) / 10, widthMM: W, heightMM: H };
}

/** Real-scale SVG of every piece outline (mm), for cutting tables / plotters. */
export function cutPatternSVG() {
  const g = engine.garment;
  const L = g.layout;
  const parts = [];
  for (const p of g.pieces) {
    const o = L.pos[p.id];
    const d = p.outline.map((q, i) => `${i ? 'L' : 'M'}${(o.x + q.x).toFixed(2)},${(o.y + q.y).toFixed(2)}`).join('') + 'Z';
    parts.push(`<path d="${d}" fill="none" stroke="#000" stroke-width="0.3"><title>${p.name}</title></path>`);
    parts.push(`<text x="${(o.x + (p.bounds.minX + p.bounds.maxX) / 2).toFixed(1)}" y="${(o.y + (p.bounds.minY + p.bounds.maxY) / 2).toFixed(1)}" font-size="14" text-anchor="middle" font-family="sans-serif">${p.name} · cut ${p.cut || 1}</text>`);
    if (p.fold) parts.push(`<line x1="${o.x}" y1="${(o.y + p.bounds.minY + 10).toFixed(1)}" x2="${o.x}" y2="${(o.y + p.bounds.maxY - 10).toFixed(1)}" stroke="#888" stroke-width="0.3" stroke-dasharray="4 3"/>`);
  }
  for (const t of g.trims) {
    const o = L.pos[t.id];
    parts.push(`<rect x="${o.x}" y="${o.y}" width="${t.w}" height="${t.h}" fill="none" stroke="#000" stroke-width="0.3"><title>${t.name}</title></rect>`);
    parts.push(`<text x="${o.x + t.w / 2}" y="${o.y - 3}" font-size="8" text-anchor="middle" font-family="sans-serif">${t.name}</text>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${L.w.toFixed(1)}mm" height="${L.h.toFixed(1)}mm" viewBox="0 0 ${L.w.toFixed(1)} ${L.h.toFixed(1)}">\n${parts.join('\n')}\n</svg>\n`;
}

export async function exportPrintFiles({ dpi = 300, mode = 'artwork', sides = ['outside'], onProgress } = {}) {
  const g = engine.garment;
  const st = useStore.getState();
  const doc = st.doc;
  const zip = new JSZip();
  const ids = [...g.pieces.map((p) => p.id), ...g.trims.map((t) => t.id)];
  const nameOf = (id) => g.pieces.find((p) => p.id === id)?.name || g.trims.find((t) => t.id === id)?.name;
  const jobs = [];
  for (const side of sides) {
    const layers = side === 'inside' ? doc.inside : doc.layers;
    for (const id of ids) {
      const has = layers.some((l) => l.visible && (l.piece === id || l.type === 'repeat' || l.wrap));
      if (mode === 'artwork' && !has) continue;
      if (side === 'inside' && !layers.some((l) => l.piece === id)) continue;
      jobs.push({ id, side });
    }
  }
  const lines = [
    `Threadform print files — ${doc.name}`,
    `Garment: ${g.name}, size ${doc.size} (${g.cutLabel || ''})`,
    `Mode: ${mode === 'artwork' ? 'artwork only, transparent background (DTG / screen / DTF)' : 'full panels with 5 mm bleed (sublimation / cut & sew)'}`,
    `Resolution: ${dpi} DPI, physical size embedded in each PNG.`,
    '',
    'Files:',
  ];
  let i = 0;
  for (const j of jobs) {
    onProgress?.(i / (jobs.length + 1), `Rendering ${nameOf(j.id)}${j.side === 'inside' ? ' (inside)' : ''}…`);
    await new Promise((r) => setTimeout(r, 20));
    const { canvas, dpi: real, widthMM, heightMM } = renderPiece(j.id, { dpi, mode, side: j.side });
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const png = pngWithDpi(new Uint8Array(await blob.arrayBuffer()), real);
    const file = `${String(++i).padStart(2, '0')}-${slug(nameOf(j.id))}${j.side === 'inside' ? '-inside' : ''}.png`;
    zip.file(file, png, { binary: true, compression: 'STORE' });
    lines.push(`  ${file}: ${fmt(widthMM, 'cm')} × ${fmt(heightMM, 'cm')} (${canvas.width} × ${canvas.height} px @ ${real} DPI)`);
    canvas.width = canvas.height = 0;
  }
  if (!jobs.length) lines.push('  (no artwork on this garment yet)');
  zip.file('cut-pattern.svg', cutPatternSVG());
  lines.push('  cut-pattern.svg: every piece outline at real scale (mm), for cutting.');
  lines.push('', 'Made with Threadform — free 3D apparel studio.');
  zip.file('README.txt', '﻿' + lines.join('\r\n')); // BOM so Notepad shows · and — correctly
  onProgress?.(0.97, 'Packing ZIP…');
  const out = await zip.generateAsync({ type: 'blob' });
  download(out, `${slug(doc.name)}-${doc.garment}-${doc.size}-print-files-${dpi}dpi.zip`);
  onProgress?.(1, 'Done');
  return jobs.length;
}
