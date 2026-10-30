// User actions that touch several systems (assets, layers, selection).
import { useStore, uid, findLayer, sideKey } from './state/store.js';
import { engine } from './engine.js';
import { measureText, fontString } from './texture/compositor.js';

const S = () => useStore.getState();

/** Load an image source into the asset registry. Resolves with the asset. */
export function loadAsset(src, name = 'image', id = uid('a')) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const a = { id, name, src, w: img.naturalWidth || 512, h: img.naturalHeight || 512, img };
      S().addAsset(a);
      resolve(a);
    };
    img.onerror = () => reject(new Error(`Could not read ${name}`));
    img.src = src;
  });
}

export function fileToDataURL(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
}

/** Default spot for new artwork on a piece (chest print / centred). */
function defaultSpot(pid) {
  const g = engine.garment;
  const p = g.pieces.find((x) => x.id === pid);
  if (!p) {
    const t = g.trims.find((x) => x.id === pid);
    return { x: t.w / 2, y: t.h / 2, maxW: t.w * 0.3, maxH: t.h * 0.8 };
  }
  const neck = p.edges.find((e) => e.id === 'neck');
  const neckY = neck ? neck.pts.reduce((m, q) => Math.max(m, q.y), 0) : p.bounds.minY;
  if (pid === 'front' || pid === 'back') {
    const maxW = Math.min(290, p.bounds.w * 0.56);
    return { x: 0, y: neckY + 75, maxW, maxH: 360, topAnchored: true };
  }
  return { x: (p.bounds.minX + p.bounds.maxX) / 2, y: p.bounds.minY + p.bounds.h * 0.55, maxW: p.bounds.w * 0.32, maxH: p.bounds.h * 0.4 };
}

export function pieceForNew() {
  const s = S();
  const sel = s.ui.selection && findLayer(s.doc, s.ui.selection);
  if (sel?.piece && engine.garment?.layout.pos[sel.piece]) return sel.piece;
  return s.ui.side === 'inside' ? 'back' : 'front';
}

function pushLayer(layer) {
  const key = sideKey(S().ui.side);
  S().update((d) => { d[key].push(layer); });
  S().setUI({ selection: layer.id, tool: 'select' });
  return layer;
}

export async function addImageFromFile(file, at) {
  if (!file || !/^image\//.test(file.type)) { S().toast('That file is not an image (PNG, JPG, SVG, WebP).', 'error'); return; }
  const src = await fileToDataURL(file);
  const a = await loadAsset(src, file.name.replace(/\.[^.]+$/, ''));
  return addImageLayer(a, at);
}

export function addImageLayer(a, at) {
  const pid = at?.piece || pieceForNew();
  const spot = defaultSpot(pid);
  const k = Math.min(spot.maxW / a.w, spot.maxH / a.h);
  const w = a.w * k, h = a.h * k;
  const y = at ? at.y : spot.topAnchored ? spot.y + h / 2 : spot.y;
  return pushLayer({
    id: uid(), type: 'image', name: a.name, piece: pid, asset: a.id,
    x: at ? at.x : spot.x, y, w, h, rot: 0, opacity: 1, blend: 'source-over', visible: true, locked: false, wrap: false,
    adjust: { hue: 0, sat: 1, bright: 1, contrast: 1, invert: false, gray: false },
  });
}

export async function ensureFont(l) {
  try { await document.fonts.load(fontString(l, 40), l.text || 'A'); } catch { /* fall back */ }
}

export function addText(at, over = {}) {
  const pid = at?.piece || pieceForNew();
  const spot = defaultSpot(pid);
  const base = { id: uid(), type: 'text', name: 'Text', piece: pid, text: 'YOUR TEXT', font: 'Anton', weight: 400, italic: false, fontSize: 48, color: '#16171b', strokeColor: '#ffffff', strokeWidth: 0, letterSpacing: 0.04, lineHeight: 1.05, align: 'center', arc: 0, rot: 0, opacity: 1, blend: 'source-over', visible: true, locked: false, wrap: false, ...over };
  const m = measureText(base);
  base.w = m.w; base.h = m.h;
  base.x = at ? at.x : spot.x;
  base.y = at ? at.y : spot.topAnchored ? spot.y + m.h / 2 : spot.y;
  // ink colour that contrasts with the fabric
  const fab = S().doc.fabric.color;
  const n = parseInt(fab.slice(1), 16);
  const lum = ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114;
  if (!over.color) base.color = lum > 140 ? '#16171b' : '#f4f2ec';
  pushLayer(base);
  ensureFont(base).then(() => engine.queuePaint());
  return base;
}

/** Re-measure a text layer after its typography changed, keeping its centre. */
export function updateText(id, patch) {
  S().update((d) => {
    const l = findLayer(d, id);
    Object.assign(l, patch);
    const m = measureText(l);
    l.w = m.w; l.h = m.h;
  }, { coalesce: `text-${id}-${Object.keys(patch).join()}` });
  const l = findLayer(S().doc, id);
  ensureFont(l).then(() => {
    // fonts may change metrics once loaded
    S().update((d) => { const t = findLayer(d, id); if (!t) return; const m = measureText(t); t.w = m.w; t.h = m.h; }, { history: false });
    engine.queuePaint();
  });
}

export function addShape(kind = 'rect', at) {
  const pid = at?.piece || pieceForNew();
  const spot = defaultSpot(pid);
  const size = Math.min(160, spot.maxW * 0.6);
  return pushLayer({
    id: uid(), type: 'shape', shape: kind, name: kind[0].toUpperCase() + kind.slice(1), piece: pid,
    x: at ? at.x : spot.x, y: at ? at.y : spot.topAnchored ? spot.y + size / 2 : spot.y,
    w: kind === 'line' ? size * 1.6 : kind === 'stripes' ? size * 2 : size, h: kind === 'line' ? 6 : size,
    fill: '#ff5b3a', strokeColor: '#16171b', strokeWidth: kind === 'line' ? 6 : 0, radius: 0, points: 5, count: 3,
    rot: 0, opacity: 1, blend: 'source-over', visible: true, locked: false, wrap: false,
  });
}

/** All-over repeat print from an image asset. */
export function addRepeat(a) {
  return pushLayer({
    id: uid(), type: 'repeat', name: `${a.name} · all-over`, asset: a.id, pieces: 'all', tile: 90, rot: 0, offX: 0, offY: 0,
    stagger: true, scaleArt: 0.8, opacity: 1, blend: 'source-over', visible: true, locked: false,
    adjust: { hue: 0, sat: 1, bright: 1, contrast: 1, invert: false, gray: false },
  });
}

export function deleteLayer(id = S().ui.selection) {
  if (!id) return;
  S().update((d) => {
    d.layers = d.layers.filter((l) => l.id !== id);
    d.inside = d.inside.filter((l) => l.id !== id);
  });
  S().setUI({ selection: null });
}

export function duplicateLayer(id = S().ui.selection) {
  const l = id && findLayer(S().doc, id);
  if (!l) return;
  const copy = { ...structuredClone(l), id: uid(), name: `${l.name} copy` };
  if (copy.x !== undefined) { copy.x += 12; copy.y += 12; }
  const key = S().doc.layers.includes(l) ? 'layers' : 'inside';
  S().update((d) => {
    const i = d[key].findIndex((x) => x.id === id);
    d[key].splice(i + 1, 0, copy);
  });
  S().setUI({ selection: copy.id });
}

export function patchLayer(id, patch, coalesce) {
  S().update((d) => { Object.assign(findLayer(d, id), patch); }, coalesce ? { coalesce } : {});
}

export function moveLayer(id, dir) {
  S().update((d) => {
    for (const key of ['layers', 'inside']) {
      const arr = d[key];
      const i = arr.findIndex((l) => l.id === id);
      if (i < 0) continue;
      const j = dir === 'top' ? arr.length - 1 : dir === 'bottom' ? 0 : i + dir;
      if (j < 0 || j >= arr.length || j === i) return;
      const [l] = arr.splice(i, 1);
      arr.splice(j, 0, l);
    }
  });
}

export function reorderLayer(id, toIndex) {
  S().update((d) => {
    for (const key of ['layers', 'inside']) {
      const arr = d[key];
      const i = arr.findIndex((l) => l.id === id);
      if (i < 0) continue;
      const [l] = arr.splice(i, 1);
      arr.splice(Math.max(0, Math.min(arr.length, toIndex)), 0, l);
    }
  });
}

/** Align the selected layer on its piece. */
export function alignLayer(how, id = S().ui.selection) {
  const l = id && findLayer(S().doc, id);
  if (!l || !l.piece) return;
  const g = engine.garment;
  const p = g.pieces.find((x) => x.id === l.piece);
  const t = g.trims.find((x) => x.id === l.piece);
  if (!p && !t) return; // the layer sits on a piece this garment doesn't have
  const b = p ? p.bounds : { minX: 0, maxX: t.w, minY: 0, maxY: t.h };
  const neck = p?.edges.find((e) => e.id === 'neck');
  const neckY = neck ? neck.pts.reduce((m, q) => Math.max(m, q.y), 0) : b.minY;
  S().update((d) => {
    const L = findLayer(d, id);
    if (how === 'hcenter') L.x = p?.fold ? 0 : (b.minX + b.maxX) / 2;
    if (how === 'vcenter') L.y = (b.minY + b.maxY) / 2;
    if (how === 'chest') { L.x = p?.fold ? 0 : L.x; L.y = neckY + 75 + L.h / 2; }
    if (how === 'top') L.y = neckY + 40 + L.h / 2;
    if (how === 'fill') {
      const k = Math.min((b.maxX - b.minX) * 0.92 / L.w, (b.maxY - neckY) * 0.85 / L.h);
      L.w *= k; L.h *= k;
      if (L.fontSize) L.fontSize *= k;
      L.x = p?.fold ? 0 : (b.minX + b.maxX) / 2;
      L.y = (neckY + b.maxY) / 2;
    }
  });
}

/** Make near-white pixels transparent (logos on white backgrounds). Creates a new asset. */
export async function knockoutWhite(id = S().ui.selection, tolerance = 28) {
  const l = id && findLayer(S().doc, id);
  const a = l && S().assets[l.asset];
  if (!a) return;
  const c = document.createElement('canvas');
  c.width = a.w; c.height = a.h;
  const ctx = c.getContext('2d');
  ctx.drawImage(a.img, 0, 0);
  const img = ctx.getImageData(0, 0, a.w, a.h);
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const d = 255 * 3 - (px[i] + px[i + 1] + px[i + 2]);
    if (d < tolerance) px[i + 3] = 0;
    else if (d < tolerance * 3) px[i + 3] = Math.min(px[i + 3], Math.round(((d - tolerance) / (tolerance * 2)) * 255));
  }
  ctx.putImageData(img, 0, 0);
  const na = await loadAsset(c.toDataURL('image/png'), `${a.name} (cut out)`);
  patchLayer(id, { asset: na.id });
  S().toast('White background removed.', 'success');
}

/** Clipboard paste: images become layers. */
export async function pasteFromClipboard(e) {
  const items = e.clipboardData?.items || [];
  for (const it of items) {
    if (it.type.startsWith('image/')) {
      e.preventDefault();
      await addImageFromFile(it.getAsFile());
      return true;
    }
  }
  return false;
}
