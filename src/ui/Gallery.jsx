import { useEffect, useRef, useState } from 'react';
import { X, Upload, Save, Trash2, FilePlus2 } from 'lucide-react';
import { useStore } from '../state/store.js';
import { listProjects, openFromGallery, deleteFromGallery, openProjectFile, saveProjectFile, saveToGallery } from '../export/project.js';
import { TEMPLATES, loadTemplate } from '../templates.js';
import { Button, IconButton } from './controls.jsx';
import { silhouettePath } from './silhouette.js';

const ago = (t) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
};

const TEMPLATE_GARMENT = { 'bankai-classic': 'tee', bankai: 'tee-oversized', 'bankai-sweat': 'sweatshirt', blank: 'tee', sunset: 'tee' };

export default function Gallery() {
  const close = () => useStore.getState().setUI({ galleryOpen: false });
  const currentId = useStore((s) => s.doc.id);
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const refresh = () => listProjects().then(setItems);
  useEffect(() => {
    saveToGallery(true).finally(refresh);
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const run = async (fn) => { setBusy(true); try { await fn(); close(); } catch (e) { useStore.getState().toast(e.message, 'error'); } finally { setBusy(false); } };
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true" aria-labelledby="gal-title" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="dialog gallery">
        <div className="dialog-head">
          <h2 id="gal-title">Projects</h2>
          <div className="grow" />
          <Button icon={Upload} size="sm" onClick={() => fileRef.current?.click()}>Open file…</Button>
          <Button icon={Save} size="sm" onClick={saveProjectFile}>Save as file</Button>
          <IconButton icon={X} label="Close" onClick={close} />
        </div>
        <input ref={fileRef} type="file" accept=".threadform,application/json" hidden onChange={(e) => { const f = e.target.files[0]; if (f) run(() => openProjectFile(f)); e.target.value = ''; }} />
        <div className="dialog-body">
          <h3 className="dialog-sub">Start new</h3>
          <div className="tpl-grid">
            {TEMPLATES.map((t) => {
              const sil = silhouettePath(TEMPLATE_GARMENT[t.id] || 'tee');
              return (
                <button key={t.id} type="button" className={`tpl-card tpl-${t.id}`} disabled={busy} onClick={() => run(() => loadTemplate(t.id))}>
                  <svg viewBox={sil.viewBox} aria-hidden="true"><path d={sil.d} /></svg>
                  <strong>{t.name}</strong>
                  <small>{t.desc}</small>
                </button>
              );
            })}
          </div>
          <h3 className="dialog-sub">Your designs <span className="muted">· saved automatically in this browser, no limit</span></h3>
          {items === null ? <p className="muted">Loading…</p> : items.length === 0 ? <p className="muted">Nothing saved yet.</p> : (
            <div className="proj-grid">
              {items.map((p) => (
                <div key={p.id} className={`proj-card ${p.id === currentId ? 'is-current' : ''}`}>
                  <button type="button" className="proj-open" disabled={busy} onClick={() => run(() => openFromGallery(p.id))}>
                    {p.thumb ? <img src={p.thumb} alt="" /> : <span className="proj-ph"><FilePlus2 size={20} /></span>}
                    <strong>{p.name}</strong>
                    <small>{p.id === currentId ? 'open now · ' : ''}{ago(p.updated)}</small>
                  </button>
                  {p.id !== currentId && (
                    <IconButton icon={Trash2} size={14} label={`Delete ${p.name}`} className="danger proj-del" onClick={async () => { if (confirm(`Delete “${p.name}”? This can't be undone.`)) { await deleteFromGallery(p.id); refresh(); } }} />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
