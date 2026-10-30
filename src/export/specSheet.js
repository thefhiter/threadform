// Tech-pack style PDF spec sheet: mockups, colours, fabric, placement diagrams with
// measurements from the collar / centre, a layer table and the graded size chart.
import { jsPDF } from 'jspdf';
import { engine } from '../engine.js';
import { useStore } from '../state/store.js';
import { draftGarment, SIZES } from '../garment/patterns.js';
import { MATERIALS } from '../texture/fabrics.js';
import { renderPiece } from './printFiles.js';
import { download, slug } from './download.js';
import { fmt } from '../editor2d/units.js';

// jsPDF's built-in fonts only cover WinAnsi; keep text inside it
const WINANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
function pdfSafe(str) {
  return String(str)
    .replace(/→/g, '->').replace(/←/g, '<-').replace(/≈/g, '~')
    .replace(/[^\x00-\xff]/g, (c) => (WINANSI_EXTRA.includes(c) ? c : '?'));
}
const isLatin = (str) => !/[^\x00-\xff\u2018\u2019\u201c\u201d\u2013\u2014\u2022\u2026]/.test(String(str));

const INK = [22, 23, 27];
const MUTED = [110, 116, 128];
const ACCENT = [255, 91, 58];

function viewShot(view, w, h) {
  const v = engine.viewer;
  const prev = v.view;
  v.setView(view, false);
  const c = v.snapshot(w, h);
  v.setView(prev, false);
  return c.toDataURL('image/jpeg', 0.9);
}

export async function exportSpecSheet({ unit = 'cm', onProgress } = {}) {
  const st = useStore.getState();
  const doc = st.doc;
  const g = engine.garment;
  const M = MATERIALS[doc.fabric.material] || MATERIALS.cotton;
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, H = 297, m = 14;
  const date = new Date().toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });

  const header = (title, page) => {
    pdf.setFillColor(...INK);
    pdf.rect(0, 0, W, 18, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.text('THREADFORM · SPEC SHEET', m, 11.5);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text(pdfSafe(`${title}   ·   page ${page}`), W - m, 11.5, { align: 'right' });
    pdf.setTextColor(...INK);
  };
  const label = (t, x, y) => { pdf.setFontSize(7.5); pdf.setTextColor(...MUTED); pdf.text(t.toUpperCase(), x, y); pdf.setTextColor(...INK); };

  // ---- page 1: overview -------------------------------------------------------------
  onProgress?.(0.1, 'Rendering front and back mockups…');
  await new Promise((r) => setTimeout(r, 20));
  header(doc.name, 1);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(20);
  pdf.text(pdfSafe(doc.name), m, 32);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(...MUTED);
  pdf.text(pdfSafe(`${g.name} · ${g.cutLabel || ''} · size ${doc.size} · ${date}`), m, 39);
  pdf.setTextColor(...INK);

  const front = viewShot('front', 800, 1000);
  const back = viewShot('back', 800, 1000);
  const iw = (W - m * 2 - 6) / 2, ih = iw * 1.25;
  pdf.addImage(front, 'JPEG', m, 46, iw, ih);
  pdf.addImage(back, 'JPEG', m + iw + 6, 46, iw, ih);
  label('Front', m, 46 + ih + 5);
  label('Back', m + iw + 6, 46 + ih + 5);

  let y = 46 + ih + 14;
  const rows = [
    ['Garment', `${g.name} (${g.cutLabel || ''})`],
    ['Size', doc.size],
    ['Fabric', `${M.name} · ~${M.gsm} g/m²`],
    ['Body colour', doc.fabric.mode === 'gradient' ? `Gradient: ${doc.fabric.gradient.stops.map((s) => s.c.toUpperCase()).join(' → ')}` : doc.fabric.color.toUpperCase()],
    ['Rib / trims', (doc.fabric.ribColor || 'Same as body').toUpperCase()],
    ['Colour blocking', Object.entries(doc.fabric.pieceColors || {}).map(([k, v]) => `${k}: ${v}`).join(', ') || '—'],
    ['Prints', `${doc.layers.filter((l) => l.visible).length} outside · ${doc.inside.filter((l) => l.visible).length} inside`],
  ];
  pdf.setFontSize(9.5);
  for (const [k, v] of rows) {
    pdf.setTextColor(...MUTED);
    pdf.text(k, m, y);
    pdf.setTextColor(...INK);
    pdf.text(pdfSafe(v), m + 38, y, { maxWidth: W - m * 2 - 38 });
    if (k === 'Body colour' && doc.fabric.mode !== 'gradient') {
      pdf.setFillColor(doc.fabric.color);
      pdf.rect(W - m - 10, y - 4, 10, 5, 'F');
    }
    y += 7;
  }

  // ---- page 2: placements -----------------------------------------------------------
  onProgress?.(0.4, 'Drawing placement diagrams…');
  await new Promise((r) => setTimeout(r, 20));
  pdf.addPage();
  header('Artwork placement', 2);
  const used = [...g.pieces, ...g.trims].filter((p) => doc.layers.some((l) => l.visible && l.piece === p.id) || doc.inside.some((l) => l.visible && l.piece === p.id));
  const cols = used.length > 2 ? 2 : Math.max(1, used.length);
  const cellW = (W - m * 2 - (cols - 1) * 8) / cols;
  let cx = m, cy = 26, rowH = 0;
  for (const piece of used) {
    const p = g.pieces.find((x) => x.id === piece.id);
    const b = p ? p.bounds : { minX: 0, minY: 0, w: piece.w, h: piece.h, maxX: piece.w, maxY: piece.h };
    const k = Math.min(cellW / b.w, 100 / b.h);
    // JPEG on white keeps the PDF small (PNG panels made it ~20 MB)
    const panel = renderPiece(piece.id, { dpi: 60, mode: 'panels' }).canvas;
    const flat = document.createElement('canvas');
    flat.width = panel.width; flat.height = panel.height;
    const fctx = flat.getContext('2d');
    fctx.fillStyle = '#ffffff';
    fctx.fillRect(0, 0, flat.width, flat.height);
    fctx.drawImage(panel, 0, 0);
    const img = flat.toDataURL('image/jpeg', 0.86);
    const pw = b.w * k, ph = b.h * k;
    if (cx + cellW > W - m + 1) { cx = m; cy += rowH + 16; rowH = 0; }
    if (cy + ph + 30 > H - m) { pdf.addPage(); header('Artwork placement (cont.)', pdf.getNumberOfPages()); cx = m; cy = 26; rowH = 0; }
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10);
    pdf.text(pdfSafe(piece.name), cx, cy);
    pdf.setFont('helvetica', 'normal');
    const ox = cx + (cellW - pw) / 2, oy = cy + 4;
    // the panel image includes 5 mm bleed on each side
    pdf.addImage(img, 'JPEG', ox - 5 * k, oy - 5 * k, pw + 10 * k, ph + 10 * k);
    pdf.setDrawColor(...MUTED);
    pdf.setLineWidth(0.2);
    if (p) {
      const pts = p.outline.map((q) => [ox + (q.x - b.minX) * k, oy + (q.y - b.minY) * k]);
      pdf.lines(pts.slice(1).map((q, i) => [q[0] - pts[i][0], q[1] - pts[i][1]]), pts[0][0], pts[0][1], [1, 1], 'S', true);
    }
    const neck = p?.edges.find((e) => e.id === 'neck');
    const neckY = neck ? neck.pts.reduce((mx, q) => Math.max(mx, q.y), 0) : b.minY;
    let ty = oy + ph + 6;
    pdf.setFontSize(7.5);
    for (const l of doc.layers.filter((x) => x.visible && x.piece === piece.id)) {
      // box + dimension callouts
      pdf.setDrawColor(...ACCENT);
      pdf.setLineWidth(0.3);
      pdf.rect(ox + (l.x - l.w / 2 - b.minX) * k, oy + (l.y - l.h / 2 - b.minY) * k, l.w * k, l.h * k);
      const first = String(l.text || '').split('\n')[0].slice(0, 22);
      const name = l.type === 'text' ? (isLatin(first) ? `“${first}”` : `Text in ${l.font}`) : pdfSafe(l.name);
      const fromCollar = p && neck ? `${fmt(l.y - l.h / 2 - neckY, unit)} below collar` : `top ${fmt(l.y - l.h / 2 - b.minY, unit)}`;
      const fromCentre = Math.abs(l.x) < 0.5 && p?.fold ? 'centred' : `${fmt(l.x, unit)} from centre`;
      pdf.setTextColor(...INK);
      pdf.text(pdfSafe(`${name}: ${fmt(l.w, unit)} × ${fmt(l.h, unit)} · ${fromCollar} · ${fromCentre}${l.rot ? ` · ${l.rot}°` : ''}`), cx, ty, { maxWidth: cellW });
      ty += 4.2;
    }
    rowH = Math.max(rowH, ty - cy);
    cx += cellW + 8;
  }
  if (!used.length) { pdf.setFontSize(11); pdf.text('No artwork placed yet.', m, 32); }

  // ---- page 3: size chart -----------------------------------------------------------
  onProgress?.(0.75, 'Grading the size chart…');
  await new Promise((r) => setTimeout(r, 20));
  pdf.addPage();
  header('Graded measurements', pdf.getNumberOfPages());
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(14);
  pdf.text(pdfSafe(`${g.name} — finished measurements (${unit})`), m, 32);
  const graded = SIZES.map((s) => ({ s, d: draftGarment(doc.garment, s).measures }));
  const head = ['Measurement', ...SIZES];
  const meas = [['Chest (pit to pit, flat)', 'halfChest', 0.5], ['Body length (HPS to hem)', 'length', 1], ['Sleeve length', 'sleeve', 1], ['Shoulder width', 'shoulder', 1]];
  const colW = (W - m * 2 - 52) / SIZES.length;
  let ty = 44;
  pdf.setFontSize(9);
  pdf.setFillColor(242, 243, 246);
  pdf.rect(m, ty - 5, W - m * 2, 8, 'F');
  head.forEach((h, i) => pdf.text(h, i === 0 ? m + 2 : m + 52 + (i - 1) * colW + colW / 2, ty, { align: i === 0 ? 'left' : 'center' }));
  pdf.setFont('helvetica', 'normal');
  for (const [lab, key, f] of meas) {
    ty += 9;
    pdf.text(lab, m + 2, ty);
    graded.forEach(({ s, d }, i) => {
      const v = d[key] * f;
      if (s === doc.size) { pdf.setFont('helvetica', 'bold'); pdf.setTextColor(...ACCENT); }
      pdf.text(v ? fmt(v, unit, false) : '—', m + 52 + i * colW + colW / 2, ty, { align: 'center' });
      pdf.setFont('helvetica', 'normal'); pdf.setTextColor(...INK);
    });
  }
  pdf.setFontSize(8);
  pdf.setTextColor(...MUTED);
  pdf.text('Artwork in this pack is scaled for the size shown in orange. Generated with Threadform.', m, ty + 14);

  onProgress?.(0.95, 'Saving PDF…');
  pdf.save(`${slug(doc.name)}-${doc.garment}-${doc.size}-spec-sheet.pdf`);
  onProgress?.(1, 'Done');
}

export { download };
