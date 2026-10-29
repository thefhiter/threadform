// Orchestrates everything that isn't React: pattern drafting, the drape worker, the atlas
// compositor and the 3D viewer. Subscribes to the store and pushes changes through.

import { useStore } from './state/store.js';
import { draftGarment } from './garment/patterns.js';
import { requestDrape, isCached } from './garment/drapeClient.js';
import { garmentAffines } from './garment/spaces.js';
import { Compositor } from './texture/compositor.js';

class Engine {
  constructor() {
    this.outside = new Compositor();
    this.inside = new Compositor();
    this.viewer = null;
    this.garment = null;
    this.drape = null;
    this.listeners = new Set(); // repaint listeners (pattern editor)
    this._paintQueued = false;
    this.version = 0;
    this.prev = {};
    useStore.subscribe((s) => this.onState(s));
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(what) { for (const fn of this.listeners) fn(what); }

  attachViewer(viewer) {
    this.viewer = viewer;
    const s = useStore.getState();
    viewer.setPose(s.doc.pose);
    if (this.garment) {
      viewer.setAtlases(this.outside.canvas, this.inside.canvas);
      viewer.setFabric(s.doc.fabric, this.garment.layout);
      viewer.wrinkles = s.doc.fabric.wrinkles;
      if (this.drape) viewer.setGarment(this.garment, this.drape, null, { hanger: s.doc.scene.hanger ? s.doc.scene.hangerStyle || 'wood' : 'none' });
    }
    viewer.setScene(s.doc.scene);
  }

  detachViewer() { this.viewer = null; }

  start() { this.onState(useStore.getState(), true); }

  onState(s, force = false) {
    const d = s.doc, p = this.prev;
    // record first: side effects below update the store and re-enter this handler
    this.prev = { garment: d.garment, size: d.size, pose: d.pose, fabric: d.fabric, layers: d.layers, inside: d.inside, scene: d.scene, assets: s.assets };
    const garmentChanged = force || d.garment !== p.garment || d.size !== p.size;
    const poseChanged = force || d.pose !== p.pose;
    if (garmentChanged) {
      this.garment = draftGarment(d.garment, d.size);
      this.outside.setGarment(this.garment);
      this.inside.setGarment(this.garment);
      // canvases were resized: swap in fresh GPU textures before anything renders
      this.viewer?.setAtlases(this.outside.canvas, this.inside.canvas);
      this.drape = null;
      this.outside.setSpaces(null);
      this.inside.setSpaces(null);
      this.emit('garment');
    }
    if (garmentChanged || poseChanged) {
      this.viewer?.setPose(d.pose);
      this.runDrape(d);
    }
    if (garmentChanged || d.fabric !== p.fabric || d.layers !== p.layers || d.inside !== p.inside || s.assets !== p.assets) this.queuePaint();
    if (this.viewer && this.garment && (garmentChanged || d.fabric !== p.fabric)) this.viewer.setFabric(d.fabric, this.garment.layout);
    if (this.viewer && this.drape && !garmentChanged && p.fabric && d.fabric.wrinkles !== p.fabric.wrinkles) this.rebuildMesh();
    if (this.viewer && (force || d.scene !== p.scene || poseChanged)) {
      if (d.scene.hanger !== p.scene?.hanger || d.scene.hangerStyle !== p.scene?.hangerStyle) this.viewer.placeProps(d.scene.hanger ? d.scene.hangerStyle || 'wood' : 'none');
      this.viewer.setScene(d.scene);
    }
  }

  async runDrape(d) {
    const params = { garment: d.garment, size: d.size, pose: d.pose };
    const setUI = useStore.getState().setUI;
    const cached = isCached(params);
    setUI({ drape: { status: cached ? 'ready' : 'running', progress: 0, key: params } });
    const garment = this.garment;
    let topo = null;
    try {
      const res = await requestDrape(params, {
        onSetup: (t) => {
          topo = t;
          if (this.viewer && this.garment === garment) this.viewer.setGarment(garment, { ...t, weld: null }, t.pos, { live: true });
        },
        onFrame: (pos) => {
          if (this.viewer && topo && this.garment === garment) this.viewer.setGarment(garment, { ...topo, weld: null }, pos, { live: true });
        },
        onProgress: (p) => setUI({ drape: { status: 'running', progress: p, key: params } }),
      });
      if (this.garment !== garment) return; // superseded
      this.drape = res;
      const spaces = garmentAffines(garment, res);
      this.outside.setSpaces(spaces);
      this.inside.setSpaces(spaces);
      this.queuePaint();
      const sc = useStore.getState().doc.scene;
      if (this.viewer) this.viewer.wrinkles = useStore.getState().doc.fabric.wrinkles;
      this.viewer?.setPose(d.pose);
      this.viewer?.setGarment(garment, res, null, { hanger: sc.hanger ? sc.hangerStyle || 'wood' : 'none' });
      this.viewer?.setScene(sc);
      setUI({ drape: { status: 'ready', progress: 1, key: params, stats: res.stats } });
      this.emit('drape');
      window.__ready = true;
    } catch (e) {
      if (e.cancelled) return;
      console.error(e);
      setUI({ drape: { status: 'error', progress: 0, key: params, error: e.message } });
    }
  }

  /** Re-mesh the garment (e.g. wrinkles changed); debounced so sliders stay smooth. */
  rebuildMesh() {
    clearTimeout(this._rebuild);
    this._rebuild = setTimeout(() => {
      const st = useStore.getState();
      if (!this.viewer || !this.drape) return;
      this.viewer.wrinkles = st.doc.fabric.wrinkles;
      this.viewer.setGarment(this.garment, this.drape, null, { hanger: st.doc.scene.hanger ? st.doc.scene.hangerStyle || 'wood' : 'none', frame: false });
    }, 120);
  }

  queuePaint() {
    if (this._paintQueued) return;
    this._paintQueued = true;
    requestAnimationFrame(() => {
      this._paintQueued = false;
      this.paint();
    });
  }

  paint() {
    const s = useStore.getState();
    if (!this.garment) return;
    this.outside.draw(s.doc, s.assets, 'outside');
    this.inside.draw(s.doc, s.assets, 'inside');
    this.version++;
    if (this.viewer) this.viewer.setAtlases(this.outside.canvas, this.inside.canvas);
    this.emit('paint');
  }
}

export const engine = new Engine();
if (typeof window !== 'undefined') window.__engine = engine;
