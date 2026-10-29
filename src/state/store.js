// Central app state (zustand + immer). `doc` is the design document — everything in it is
// undoable and saved with the project. Assets (uploaded images) live beside it so history
// snapshots stay small. `ui` is view state that is never saved into the project.

import { create } from 'zustand';
import { produce } from 'immer';

export const uid = (p = 'l') => `${p}${Math.random().toString(36).slice(2, 9)}`;

export const FABRIC_DEFAULT = {
  material: 'cotton',
  color: '#ece9e2',
  mode: 'solid', // solid | gradient
  gradient: { type: 'linear', angle: 90, stops: [{ c: '#ff5b3a', p: 0 }, { c: '#1d1f26', p: 1 }] },
  pieceColors: {}, // colour blocking: piece id → colour
  ribColor: null, // null = same as body
  wrinkles: 0.5,
  texture: 0.5,
  knit: 1,
  brightness: 1,
};

export const SCENE_DEFAULT = {
  backdrop: '#d8d4cc',
  light: 'softbox', // softbox | window | dramatic | flat | sunset
  gobo: 'none', // none | blinds | leaves | palms | window
  goboStrength: 0.65,
  keyAngle: 35,
  keyIntensity: 1,
  exposure: 1,
  shadow: true,
  hanger: true,
};

export function newDoc(over = {}) {
  return {
    v: 1,
    id: uid('p'),
    name: 'Untitled design',
    garment: 'tee',
    size: 'M',
    pose: 'hanger',
    fabric: { ...FABRIC_DEFAULT, gradient: { ...FABRIC_DEFAULT.gradient, stops: FABRIC_DEFAULT.gradient.stops.map((s) => ({ ...s })) }, pieceColors: {} },
    layers: [],
    inside: [],
    scene: { ...SCENE_DEFAULT },
    ...over,
  };
}

const HISTORY_LIMIT = 120;

export const useStore = create((set, get) => ({
  doc: newDoc(),
  assets: {}, // id → { id, name, src (dataURL), w, h, img (HTMLImageElement, runtime) }
  past: [],
  future: [],
  _coalesce: null,
  ui: {
    selection: null, // layer id
    side: 'outside', // outside | inside (which print side the pattern editor edits)
    tool: 'select',
    unit: 'cm',
    view: 'split', // pattern | split | 3d
    tab: 'design',
    camView: 'front',
    renderOpen: false,
    exportOpen: false,
    galleryOpen: false,
    toast: null,
    drape: { status: 'idle', progress: 0, key: '' },
  },

  /**
   * Change the document. `recipe(draft)` mutates an immer draft.
   * opts.history=false skips the undo stack (live drags); opts.coalesce merges rapid edits
   * with the same key (sliders) into one undo step.
   */
  update(recipe, opts = {}) {
    const { doc, past, _coalesce } = get();
    const next = produce(doc, recipe);
    if (next === doc) return;
    const now = performance.now();
    let push = opts.history !== false;
    if (push && opts.coalesce && _coalesce && _coalesce.key === opts.coalesce && now - _coalesce.t < 900) push = false;
    set({
      doc: next,
      past: push ? [...past, doc].slice(-HISTORY_LIMIT) : past,
      future: push ? [] : get().future,
      _coalesce: opts.coalesce ? { key: opts.coalesce, t: now } : null,
    });
  },

  /** Push the current doc onto the undo stack (call once before a live gesture). */
  checkpoint() {
    const { doc, past } = get();
    set({ past: [...past, doc].slice(-HISTORY_LIMIT), future: [], _coalesce: null });
  },

  undo() {
    const { past, future, doc } = get();
    if (!past.length) return;
    set({ doc: past[past.length - 1], past: past.slice(0, -1), future: [doc, ...future], _coalesce: null });
  },
  redo() {
    const { past, future, doc } = get();
    if (!future.length) return;
    set({ doc: future[0], future: future.slice(1), past: [...past, doc], _coalesce: null });
  },

  setUI(patch) {
    set((s) => ({ ui: { ...s.ui, ...(typeof patch === 'function' ? patch(s.ui) : patch) } }));
  },

  toast(msg, kind = 'info') {
    const id = Math.random();
    set((s) => ({ ui: { ...s.ui, toast: { msg, kind, id } } }));
    setTimeout(() => { if (get().ui.toast?.id === id) get().setUI({ toast: null }); }, 3600);
  },

  addAsset(asset) {
    set((s) => ({ assets: { ...s.assets, [asset.id]: asset } }));
    return asset.id;
  },

  loadProject(doc, assets) {
    set({ doc, assets, past: [], future: [], _coalesce: null });
    get().setUI({ selection: null });
  },
}));

/** Layers of the side currently being edited. */
export const sideKey = (side) => (side === 'inside' ? 'inside' : 'layers');

export function findLayer(doc, id) {
  return doc.layers.find((l) => l.id === id) || doc.inside.find((l) => l.id === id) || null;
}
