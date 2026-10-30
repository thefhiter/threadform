import { useEffect, useRef, useState } from 'react';
import { Undo2, Redo2, Sun, Moon, Download, Sparkles, Camera, FolderOpen, ChevronDown, Columns2, Box, Scissors, Check } from 'lucide-react';
import { useStore } from '../state/store.js';
import { GARMENTS, SIZES } from '../garment/patterns.js';
import { Segmented, IconButton, Button } from './controls.jsx';
import { silhouettePath } from './silhouette.js';
import { quickSnapshot } from '../export/snapshot.js';

function Silhouette({ id, className = '' }) {
  const s = silhouettePath(id);
  return (
    <svg className={`silhouette ${className}`} viewBox={s.viewBox} aria-hidden="true">
      <path d={s.d} fillRule="nonzero" />
    </svg>
  );
}

function GarmentPicker() {
  const [open, setOpen] = useState(false);
  const garment = useStore((s) => s.doc.garment);
  const ref = useRef(null);
  const g = GARMENTS.find((x) => x.id === garment) || GARMENTS[0];
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="garment-picker" ref={ref}>
      <button type="button" className="garment-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Silhouette id={g.id} />
        <span className="garment-btn-text">
          <strong>{g.name}</strong>
          <small>{g.cut}</small>
        </span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="popover garment-pop" role="listbox" aria-label="Garment">
          <div className="pop-title">Garment</div>
          <div className="garment-grid">
            {GARMENTS.map((x) => (
              <button
                key={x.id}
                type="button"
                role="option"
                aria-selected={x.id === garment}
                className={`garment-card ${x.id === garment ? 'is-on' : ''}`}
                onClick={() => {
                  useStore.getState().update((d) => {
                    d.garment = x.id;
                    // sensible fabric for the garment (fleece for sweats), unless the user picked something else
                    if (x.material) d.fabric.material = x.material;
                    else if (d.fabric.material === 'fleece') d.fabric.material = 'cotton';
                  });
                  setOpen(false);
                }}
              >
                <Silhouette id={x.id} />
                <strong>{x.name}</strong>
                <small>{x.cut}</small>
                {x.id === garment && <Check className="garment-check" size={14} aria-hidden="true" />}
              </button>
            ))}
          </div>
          <p className="pop-note">Every garment is drafted from real sewing patterns and graded XS–3XL. All free, no watermark.</p>
        </div>
      )}
    </div>
  );
}

export default function TopBar() {
  const s = useStore();
  const { doc, ui } = s;
  const [name, setName] = useState(doc.name);
  useEffect(() => setName(doc.name), [doc.name]);
  const theme = typeof document !== 'undefined' ? document.documentElement.dataset.theme : 'dark';
  const [th, setTh] = useState(theme);
  const toggleTheme = () => {
    const t = th === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('tf.theme', t); } catch { /* ignore */ }
    setTh(t);
    window.__engine?.viewer?.requestRender();
  };
  return (
    <header className="topbar">
      <div className="brand">
        <img src="./favicon.svg" alt="" width="26" height="26" />
        <span className="brand-name">Threadform</span>
        <span className="pill">free</span>
      </div>
      <div className="tb-sep" />
      <input
        className="doc-name"
        value={name}
        aria-label="Design name"
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name !== doc.name && s.update((d) => { d.name = name || 'Untitled design'; })}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <GarmentPicker />
      <div className="select-wrap size-select">
        <select aria-label="Size" value={doc.size} onChange={(e) => s.update((d) => { d.size = e.target.value; })}>
          {SIZES.map((z) => <option key={z} value={z}>{z}</option>)}
        </select>
        <ChevronDown size={13} aria-hidden="true" />
      </div>
      <Segmented
        label="Pose"
        size="sm"
        value={doc.pose}
        onChange={(v) => s.update((d) => { d.pose = v; })}
        options={[{ value: 'hanger', label: 'Hanger' }, { value: 'ghost', label: 'Ghost' }, { value: 'flat', label: 'Flat lay' }]}
      />
      <div className="tb-spacer" />
      <Segmented
        label="Layout"
        size="sm"
        className="view-seg"
        value={ui.view}
        onChange={(v) => s.setUI({ view: v })}
        options={[{ value: 'pattern', icon: Scissors, title: 'Pattern only' }, { value: 'split', icon: Columns2, title: 'Split view' }, { value: '3d', icon: Box, title: '3D only' }]}
      />
      <div className="tb-group">
        <IconButton icon={Undo2} label="Undo (Ctrl+Z)" onClick={s.undo} disabled={!s.past.length} />
        <IconButton icon={Redo2} label="Redo (Ctrl+Shift+Z)" onClick={s.redo} disabled={!s.future.length} />
        <IconButton icon={th === 'dark' ? Sun : Moon} label={th === 'dark' ? 'Light theme' : 'Dark theme'} onClick={toggleTheme} />
        <IconButton icon={FolderOpen} label="Projects" onClick={() => s.setUI({ galleryOpen: true })} />
      </div>
      <Button icon={Camera} onClick={quickSnapshot} title="Save a PNG of the 3D view">Snapshot</Button>
      <Button icon={Download} onClick={() => s.setUI({ exportOpen: true })}>Export</Button>
      <Button icon={Sparkles} variant="primary" onClick={() => s.setUI({ renderOpen: true })}>Studio render</Button>
      <span className="sr-only" aria-live="polite">{ui.drape.status === 'running' ? 'Draping garment' : ''}</span>
    </header>
  );
}
