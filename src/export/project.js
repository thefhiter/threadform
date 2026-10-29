// Projects: .threadform files (JSON with embedded artwork) and an unlimited local gallery in
// IndexedDB with autosave. Nothing leaves the user's machine.
import { useStore, newDoc, uid } from '../state/store.js';
import { loadAsset } from '../actions.js';
import { engine } from '../engine.js';
import { download, slug } from './download.js';

const DB = 'threadform-projects';
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('p', { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('p', mode);
    const out = fn(t.objectStore('p'));
    t.oncomplete = () => res(out?.result ?? out);
    t.onerror = () => rej(t.error);
  });
};

export function serialize() {
  const { doc, assets } = useStore.getState();
  const used = new Set([...doc.layers, ...doc.inside].map((l) => l.asset).filter(Boolean));
  const outAssets = {};
  for (const id of used) {
    const a = assets[id];
    if (a) outAssets[id] = { id, name: a.name, src: a.src, w: a.w, h: a.h };
  }
  return { app: 'threadform', v: 1, doc, assets: outAssets };
}

export async function deserialize(data) {
  if (!data || data.app !== 'threadform' || !data.doc) throw new Error('Not a Threadform project file.');
  const assets = {};
  await Promise.all(Object.values(data.assets || {}).map(async (a) => {
    const loaded = await loadAsset(a.src, a.name, a.id);
    assets[a.id] = loaded;
  }));
  const doc = { ...newDoc(), ...data.doc };
  if (!doc.id) doc.id = uid('p');
  useStore.getState().loadProject(doc, { ...useStore.getState().assets, ...assets });
  remember(doc.id);
}

export function saveProjectFile() {
  const data = serialize();
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${slug(data.doc.name)}.threadform`);
  saveToGallery(true);
  useStore.getState().toast('Project saved to a .threadform file and to your gallery.', 'success');
}

export async function openProjectFile(file) {
  const text = await file.text();
  await deserialize(JSON.parse(text));
  useStore.getState().toast(`Opened “${useStore.getState().doc.name}”.`, 'success');
}

function thumbnail() {
  try {
    const v = engine.viewer;
    if (!v || !engine.drape) return null;
    return v.snapshot(240, 300).toDataURL('image/jpeg', 0.8);
  } catch { return null; }
}

let lastThumb = 0;
export async function saveToGallery(withThumb = false) {
  const data = serialize();
  if (!data.doc.id) return;
  const prev = await tx('readonly', (s) => s.get(data.doc.id)).catch(() => null);
  let thumb = prev?.thumb || null;
  if (withThumb || !thumb || performance.now() - lastThumb > 45000) {
    const t = thumbnail();
    if (t) { thumb = t; lastThumb = performance.now(); }
  }
  await tx('readwrite', (s) => s.put({ id: data.doc.id, name: data.doc.name, garment: data.doc.garment, updated: Date.now(), thumb, data }));
  remember(data.doc.id);
}

export async function listProjects() {
  const all = await tx('readonly', (s) => s.getAll()).catch(() => []);
  return (all || []).sort((a, b) => b.updated - a.updated);
}

export async function openFromGallery(id) {
  const p = await tx('readonly', (s) => s.get(id));
  if (p) await deserialize(p.data);
}

export async function deleteFromGallery(id) {
  await tx('readwrite', (s) => s.delete(id));
}

function remember(id) { try { localStorage.setItem('tf.last', id); } catch { /* private mode */ } }

/** Restore the last project (or start the brand template) and autosave from then on. */
export async function autosaveInit(firstRun) {
  let restored = false;
  try {
    const last = localStorage.getItem('tf.last');
    if (last) {
      const p = await tx('readonly', (s) => s.get(last));
      if (p) { await deserialize(p.data); restored = true; }
    }
  } catch { /* storage unavailable */ }
  if (!restored) await firstRun?.();
  let timer = 0;
  let prevDoc = useStore.getState().doc;
  useStore.subscribe((s) => {
    if (s.doc === prevDoc) return;
    prevDoc = s.doc;
    clearTimeout(timer);
    timer = setTimeout(() => saveToGallery(false).catch(() => {}), 1500);
  });
}
