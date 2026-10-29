import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Move3d, Loader2 } from 'lucide-react';
import { useStore, findLayer } from '../state/store.js';
import { engine } from '../engine.js';
import { Viewer } from '../viewer3d/Viewer.js';
import { Segmented, Button } from './controls.jsx';

export default function ViewerPanel() {
  const hostRef = useRef(null);
  const vRef = useRef(null);
  const drape = useStore((s) => s.ui.drape);
  const camView = useStore((s) => s.ui.camView);
  const place3d = useStore((s) => s.ui.place3d);
  const selection = useStore((s) => s.ui.selection);
  const setUI = useStore((s) => s.setUI);
  const [hint, setHint] = useState(null);

  useEffect(() => {
    const v = new Viewer(hostRef.current);
    vRef.current = v;
    engine.attachViewer(v);
    window.__viewer = v;
    return () => { engine.detachViewer(); v.dispose(); };
  }, []);

  // 3D placement: drag artwork directly on the garment
  useEffect(() => {
    const v = vRef.current;
    if (!v) return;
    const el = v.renderer.domElement;
    let dragging = false;
    const toPattern = (e) => {
      const hit = v.pick(e.clientX, e.clientY);
      if (!hit || !engine.garment) return null;
      const L = engine.garment.layout;
      const X = hit.u * L.w, Y = (1 - hit.v) * L.h;
      const ed = window.__editor;
      const piece = ed?.pieceAt(X, Y);
      return piece ? { piece, x: X - L.pos[piece].x, y: Y - L.pos[piece].y } : null;
    };
    const down = (e) => {
      const s = useStore.getState();
      if (!s.ui.place3d || !s.ui.selection || e.button !== 0) return;
      const l = findLayer(s.doc, s.ui.selection);
      if (!l || l.locked || !l.piece) return;
      const p = toPattern(e);
      if (!p) return;
      dragging = true;
      v.controls.enabled = false;
      el.setPointerCapture(e.pointerId);
      s.checkpoint();
      s.update((d) => { Object.assign(findLayer(d, s.ui.selection), p); }, { history: false });
    };
    const move = (e) => {
      if (!dragging) {
        const s = useStore.getState();
        if (s.ui.place3d) el.style.cursor = v.pick(e.clientX, e.clientY) ? 'crosshair' : '';
        return;
      }
      const p = toPattern(e);
      if (!p) return;
      const s = useStore.getState();
      s.update((d) => { Object.assign(findLayer(d, s.ui.selection), p); }, { history: false });
    };
    const up = () => { dragging = false; v.controls.enabled = true; };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    return () => { el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
  }, []);

  useEffect(() => {
    if (place3d && !selection) setHint('Select a design layer first, then drag it on the garment.');
    else setHint(null);
  }, [place3d, selection]);

  const running = drape.status === 'running';
  return (
    <section className="panel panel-3d" aria-label="3D preview">
      <div className="panel-head">
        <h2>3D preview</h2>
        <div className="grow" />
        <Segmented
          label="Camera"
          size="sm"
          value={camView}
          onChange={(v) => { setUI({ camView: v }); vRef.current?.setView(v); }}
          options={[{ value: 'front', label: 'Front' }, { value: 'three', label: '¾' }, { value: 'side', label: 'Side' }, { value: 'back', label: 'Back' }]}
        />
      </div>
      <div className="viewer-body">
        <div ref={hostRef} className="viewer-host" />
        {running && (
          <div className="sewing-chip" role="status">
            <Loader2 className="spin" size={14} aria-hidden="true" />
            <span>Sewing pattern pieces · {Math.round(drape.progress * 100)}%</span>
            <div className="sewing-bar"><div style={{ width: `${Math.round(drape.progress * 100)}%` }} /></div>
          </div>
        )}
        {drape.status === 'error' && <div className="sewing-chip is-error" role="alert">Draping failed — try another size or pose.</div>}
        {!running && drape.status === 'ready' && (
          <div className="live-badge" title={drape.stats ? `Draped in ${drape.stats.ms} ms · mean fabric strain ${(drape.stats.meanTension * 100).toFixed(1)}%` : 'Live preview'}>
            <i /> Live preview
          </div>
        )}
        {hint && <div className="viewer-hint">{hint}</div>}
        <div className="viewer-bar">
          <Button icon={RotateCcw} size="sm" onClick={() => vRef.current?.setView(camView)}>Reset view</Button>
          <Button icon={Move3d} size="sm" variant={place3d ? 'selected' : 'ghost'} aria-pressed={!!place3d} onClick={() => setUI({ place3d: !place3d })} title="Drag the selected artwork directly on the 3D garment">
            Place on 3D
          </Button>
        </div>
      </div>
    </section>
  );
}
