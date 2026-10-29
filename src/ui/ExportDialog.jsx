import { useEffect, useState } from 'react';
import { X, FileArchive, FileText, Film, Palette, Sparkles, Save, Plus } from 'lucide-react';
import { useStore } from '../state/store.js';
import { Button, IconButton, Segmented, SWATCHES } from './controls.jsx';
import { exportPrintFiles } from '../export/printFiles.js';
import { exportSpecSheet } from '../export/specSheet.js';
import { recordTurntable, exportColourways } from '../export/media.js';
import { saveProjectFile } from '../export/project.js';

function Card({ icon: Icon, title, desc, children, action, busy, onRun, progress }) {
  return (
    <section className="exp-card">
      <div className="exp-icon"><Icon size={20} aria-hidden="true" /></div>
      <div className="exp-main">
        <h3>{title}</h3>
        <p>{desc}</p>
        {children}
        {progress && <div className="exp-progress" role="status"><div className="render-bar"><div style={{ width: `${Math.round(progress.p * 100)}%` }} /></div><span>{progress.msg}</span></div>}
      </div>
      <Button variant="primary" size="sm" onClick={onRun} disabled={busy}>{action}</Button>
    </section>
  );
}

export default function ExportDialog() {
  const close = () => useStore.getState().setUI({ exportOpen: false });
  const unit = useStore((s) => s.ui.unit);
  const fabricColor = useStore((s) => s.doc.fabric.color);
  const [busy, setBusy] = useState(null);
  const [progress, setProgress] = useState({});
  const [dpi, setDpi] = useState(300);
  const [mode, setMode] = useState('artwork');
  const [inside, setInside] = useState(true);
  const [vid, setVid] = useState('portrait');
  const [colors, setColors] = useState(() => [...new Set([fabricColor, '#f4f2ec', '#1a1b1f', '#3d4a35', '#8e1f24'])].slice(0, 5));
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy]);
  const run = (key, fn) => async () => {
    setBusy(key);
    const onProgress = (p, msg) => setProgress((s) => ({ ...s, [key]: { p, msg } }));
    try {
      await fn(onProgress);
      useStore.getState().toast('Export ready — check your downloads.', 'success');
    } catch (e) {
      console.error(e);
      useStore.getState().toast(`Export failed: ${e.message}`, 'error');
    } finally {
      setBusy(null);
      setTimeout(() => setProgress((s) => ({ ...s, [key]: null })), 1200);
    }
  };
  const VIDEO = { portrait: [1080, 1350], square: [1080, 1080], story: [1080, 1920] };
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true" aria-labelledby="exp-title" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <div className="dialog export">
        <div className="dialog-head">
          <h2 id="exp-title">Export</h2>
          <span className="pill">all free · no watermark</span>
          <div className="grow" />
          <IconButton icon={X} label="Close" onClick={close} disabled={!!busy} />
        </div>
        <div className="dialog-body">
          <Card icon={FileArchive} title="Print files" desc="Every pattern piece as a PNG at true size, DPI embedded, plus a real-scale SVG cut pattern." action="Download ZIP" busy={busy} progress={progress.print}
            onRun={run('print', (cb) => exportPrintFiles({ dpi, mode, sides: inside ? ['outside', 'inside'] : ['outside'], onProgress: cb }))}>
            <div className="exp-opts">
              <Segmented label="Content" size="sm" value={mode} onChange={setMode} options={[{ value: 'artwork', label: 'Artwork only' }, { value: 'panels', label: 'Full panels' }]} />
              <Segmented label="Resolution" size="sm" value={dpi} onChange={setDpi} options={[{ value: 150, label: '150 dpi' }, { value: 200, label: '200' }, { value: 300, label: '300' }]} />
              <label className="check"><input type="checkbox" checked={inside} onChange={(e) => setInside(e.target.checked)} /> include inside prints</label>
            </div>
            <p className="muted small">{mode === 'artwork' ? 'Transparent background — for DTG, screen printing and DTF.' : 'Fabric colour + artwork with 5 mm bleed — for sublimation and cut & sew.'}</p>
          </Card>
          <Card icon={FileText} title="Spec sheet (PDF)" desc="Tech pack for your printer: front/back mockups, colours, fabric, placement measurements from the collar, and the graded size chart." action="Download PDF" busy={busy} progress={progress.spec}
            onRun={run('spec', (cb) => exportSpecSheet({ unit, onProgress: cb }))} />
          <Card icon={Film} title="360° video" desc="The garment turns once under your studio lights — ready for Instagram, TikTok or a product page." action="Record" busy={busy} progress={progress.video}
            onRun={run('video', (cb) => recordTurntable({ width: VIDEO[vid][0], height: VIDEO[vid][1], onProgress: cb }))}>
            <div className="exp-opts">
              <Segmented label="Video format" size="sm" value={vid} onChange={setVid} options={[{ value: 'portrait', label: '4:5' }, { value: 'square', label: '1:1' }, { value: 'story', label: '9:16' }]} />
            </div>
          </Card>
          <Card icon={Palette} title="Colourways" desc="One image per fabric colour plus a contact sheet — see the whole range at once." action="Render set" busy={busy} progress={progress.cw}
            onRun={run('cw', (cb) => exportColourways(colors, { onProgress: cb }))}>
            <div className="swatches">
              {colors.map((c, i) => (
                <label key={i} className="swatch swatch-custom" style={{ '--sw': c }} title={`${c} — click to change`}>
                  <input type="color" value={c} aria-label={`Colourway ${i + 1}`} onChange={(e) => setColors((cs) => cs.map((x, j) => (j === i ? e.target.value : x)))} />
                </label>
              ))}
              {colors.length < 8 && <button type="button" className="swatch swatch-eye" aria-label="Add a colour" onClick={() => setColors((cs) => [...cs, SWATCHES[(cs.length * 3) % SWATCHES.length]])}><Plus size={13} /></button>}
              {colors.length > 1 && <button type="button" className="link-btn" onClick={() => setColors((cs) => cs.slice(0, -1))}>remove last</button>}
            </div>
          </Card>
          <Card icon={Sparkles} title="Studio render" desc="Photoreal, path-traced product photos with AI denoising, any size, transparent background optional." action="Open studio" busy={busy}
            onRun={async () => { close(); useStore.getState().setUI({ renderOpen: true }); }} />
          <Card icon={Save} title="Project file" desc="Everything — garment, artwork, fabric, scene — in one .threadform file you can reopen or share." action="Save file" busy={busy}
            onRun={async () => saveProjectFile()} />
        </div>
      </div>
    </div>
  );
}
