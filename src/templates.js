// Starter projects, including the BANKAI brand kit ("The First Release" drop).
import { useStore, newDoc, uid } from './state/store.js';
import { loadAsset } from './actions.js';
import { measureText } from './texture/compositor.js';
import { draftGarment } from './garment/patterns.js';

/** Depth of the front neckline (collar point) on a garment's front piece, in mm. */
const frontNeckDrop = (garment, size) => draftGarment(garment, size).pieces[0].edges[0].pts.reduce((m, p) => Math.max(m, p.y), 0);

const text = (o) => {
  const l = { id: uid(), type: 'text', name: 'Text', font: 'Anton', weight: 400, italic: false, fontSize: 40, color: '#16171b', strokeColor: '#000000', strokeWidth: 0, letterSpacing: 0.04, lineHeight: 1.05, align: 'center', arc: 0, rot: 0, opacity: 1, blend: 'source-over', visible: true, locked: false, wrap: false, ...o };
  const m = measureText(l);
  return { ...l, w: m.w, h: m.h };
};
const image = (a, o) => ({ id: uid(), type: 'image', name: a.name, asset: a.id, rot: 0, opacity: 1, blend: 'source-over', visible: true, locked: false, wrap: false, adjust: { hue: 0, sat: 1, bright: 1, contrast: 1, invert: false, gray: false }, ...o, h: o.w * (a.h / a.w) });

export const BRAND_KITS = [
  {
    id: 'bankai',
    name: 'BANKAI',
    tagline: '卍解 · anime streetwear',
    colors: ['#0d0d0f', '#f2efe8', '#e3262d', '#8e1f24', '#2b2d33'],
    fonts: ['Anton', 'Noto Sans JP', 'Bebas Neue'],
    assets: [
      { name: 'BANKAI logo (white)', src: './brand/bankai/logo-white.png' },
      { name: 'BANKAI logo (black)', src: './brand/bankai/logo-black.png' },
      { name: 'The First Release print', src: './brand/bankai/first-release-print.png' },
    ],
  },
];

export const TEMPLATES = [
  { id: 'bankai-classic', name: 'BANKAI · Classic tee', desc: 'Black classic tee on a hanger, poster print on the chest, leaf shadows' },
  { id: 'bankai', name: 'BANKAI · The First Release', desc: 'Oversized heavyweight tee, poster back print, 卍解 sleeve' },
  { id: 'bankai-sweat', name: 'BANKAI · Crewneck', desc: 'Black fleece sweatshirt, chest logo, 卍解 sleeve, ghost mannequin' },
  { id: 'blank', name: 'Blank tee', desc: 'Start from an empty classic tee' },
  { id: 'sunset', name: 'Sunset gradient', desc: 'Dip-dye gradient tee under palm shadows' },
];

export async function loadTemplate(id) {
  const st = useStore.getState();
  if (id === 'blank') { st.loadProject(newDoc(), {}); return; }
  if (id === 'bankai') {
    const [logo, print] = await Promise.all([
      loadAsset('./brand/bankai/logo-white.png', 'BANKAI logo'),
      loadAsset('./brand/bankai/first-release-print.png', 'The First Release'),
    ]);
    await Promise.all(['Anton', 'Noto Sans JP'].map((f) => document.fonts.load(`900 40px "${f}"`, '卍解BANKAI').catch(() => {})));
    const doc = newDoc({
      name: 'BANKAI — The First Release',
      garment: 'tee-oversized',
      size: 'L',
      pose: 'hanger',
    });
    doc.fabric = { ...doc.fabric, material: 'heavy', color: '#141416', texture: 0.6, knit: 1.2 };
    doc.scene = { ...doc.scene, backdrop: '#c9c3b8', light: 'window', keyAngle: 58, gobo: 'blinds', hanger: true, hangerStyle: 'black' };
    doc.layers = [
      image(logo, { piece: 'front', x: 0, y: 150, w: 240 }),
      text({ piece: 'front', x: 0, y: 205, text: '卍解 · THE FIRST RELEASE', font: 'Noto Sans JP', weight: 900, fontSize: 11, color: '#e3262d', letterSpacing: 0.18 }),
      image(print, { piece: 'back', x: 0, y: 0, w: 360 }),
      text({ piece: 'sleeveL', x: 0, y: 150, text: '卍解', font: 'Noto Sans JP', weight: 900, fontSize: 46, color: '#e3262d', rot: 0 }),
      text({ piece: 'sleeveR', x: 0, y: 150, text: 'DROP 01', font: 'Anton', fontSize: 26, color: '#f2efe8', letterSpacing: 0.12 }),
    ];
    const back = doc.layers[2];
    back.y = 60 + back.h / 2; // print starts 6 cm below the collar
    doc.inside = [
      text({ piece: 'back', x: 0, y: 55, text: 'BANKAI\nSIZE L · 260 GSM', font: 'Inter', weight: 800, fontSize: 9, color: '#f2efe8', letterSpacing: 0.12 }),
    ];
    st.loadProject(doc, useStore.getState().assets);
    return;
  }
  if (id === 'bankai-classic') {
    const [logo, print] = await Promise.all([
      loadAsset('./brand/bankai/logo-white.png', 'BANKAI logo'),
      loadAsset('./brand/bankai/first-release-print.png', 'The First Release'),
    ]);
    await Promise.all(['Anton', 'Noto Sans JP'].map((f) => document.fonts.load(`900 40px "${f}"`, '卍解BANKAI').catch(() => {})));
    const doc = newDoc({ name: 'BANKAI — Classic tee', garment: 'tee', size: 'M', pose: 'hanger' });
    doc.fabric = { ...doc.fabric, material: 'cotton', color: '#151517', texture: 0.55, knit: 1 };
    doc.scene = { ...doc.scene, backdrop: '#cdbfa8', light: 'softbox', keyAngle: 40, gobo: 'leaves', hanger: true, hangerStyle: 'white' };
    const chest = image(print, { piece: 'front', x: 0, y: 0, w: 255 });
    chest.y = frontNeckDrop('tee', 'M') + 70 + chest.h / 2; // 7 cm below the front collar
    doc.layers = [
      chest,
      image(logo, { piece: 'back', x: 0, y: 95, w: 230 }),
      text({ piece: 'back', x: 0, y: 140, text: '卍解 · BANKAI SUPPLY', font: 'Noto Sans JP', weight: 900, fontSize: 12, color: '#e3262d', letterSpacing: 0.2 }),
      text({ piece: 'sleeveL', x: 0, y: 140, text: '卍解', font: 'Noto Sans JP', weight: 900, fontSize: 34, color: '#e3262d' }),
    ];
    doc.inside = [
      text({ piece: 'back', x: 0, y: 55, text: 'BANKAI\nSIZE M · 100% COTTON', font: 'Inter', weight: 800, fontSize: 8, color: '#f2efe8', letterSpacing: 0.12 }),
    ];
    st.loadProject(doc, useStore.getState().assets);
    return;
  }
  if (id === 'bankai-sweat') {
    const [logo] = await Promise.all([loadAsset('./brand/bankai/logo-white.png', 'BANKAI logo')]);
    await Promise.all(['Anton', 'Noto Sans JP'].map((f) => document.fonts.load(`900 40px "${f}"`, '卍解BANKAI').catch(() => {})));
    const doc = newDoc({ name: 'BANKAI — Crewneck', garment: 'sweatshirt', size: 'L', pose: 'ghost' });
    doc.fabric = { ...doc.fabric, material: 'fleece', color: '#141416', texture: 0.6, knit: 1.1, wrinkles: 0.45 };
    doc.scene = { ...doc.scene, backdrop: '#d7d2c8', light: 'softbox', keyAngle: 36, gobo: 'window', hanger: false };
    const chest = image(logo, { piece: 'front', x: 0, y: 0, w: 210 });
    chest.y = frontNeckDrop('sweatshirt', 'L') + 85 + chest.h / 2;
    doc.layers = [
      chest,
      text({ piece: 'front', x: 0, y: chest.y + chest.h / 2 + 16, text: '卍解 · THE FIRST RELEASE', font: 'Noto Sans JP', weight: 900, fontSize: 10, color: '#e3262d', letterSpacing: 0.2 }),
      text({ piece: 'sleeveL', x: 0, y: 230, text: '卍解', font: 'Noto Sans JP', weight: 900, fontSize: 52, color: '#e3262d' }),
      text({ piece: 'back', x: 0, y: 70, text: 'BANKAI SUPPLY', font: 'Anton', fontSize: 22, color: '#f2efe8', letterSpacing: 0.18 }),
    ];
    doc.inside = [text({ piece: 'back', x: 0, y: 55, text: 'BANKAI\nSIZE L · FLEECE', font: 'Inter', weight: 800, fontSize: 8, color: '#f2efe8', letterSpacing: 0.12 })];
    st.loadProject(doc, useStore.getState().assets);
    return;
  }
  if (id === 'sunset') {
    const doc = newDoc({ name: 'Sunset dip-dye', garment: 'tee', size: 'M', pose: 'ghost' });
    doc.fabric = { ...doc.fabric, mode: 'gradient', gradient: { type: 'linear', angle: 90, stops: [{ c: '#ffd6a5', p: 0 }, { c: '#ff8c61', p: 0.45 }, { c: '#ce4257', p: 0.75 }, { c: '#4f2c5e', p: 1 }] } };
    doc.scene = { ...doc.scene, backdrop: '#e7dccd', light: 'sunset', keyAngle: 58, gobo: 'palms' };
    doc.layers = [
      text({ piece: 'front', x: 0, y: 190, text: 'golden hour', font: 'Pacifico', fontSize: 64, color: '#fff6e9', arc: 24 }),
    ];
    st.loadProject(doc, {});
  }
}
