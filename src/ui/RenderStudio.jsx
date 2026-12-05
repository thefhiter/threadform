import { useEffect, useRef, useState } from 'react';
import { X, Play, Square, Download, Zap, Sparkles } from 'lucide-react';
import { useStore } from '../state/store.js';
import { engine } from '../engine.js';
import { getStudioRenderer, QUALITY } from '../render/pathRender.js';
import { Segmented, Toggle, Button, IconButton, NumberField } from './controls.jsx';
import { download, slug, canvasToBlob } from '../export/download.js';

const SIZES = [
  { id: 'cat', label: 'Catalogue 4:5', w: 1600, h: 2000 },
  { id: 'cat-l', label: 'Catalogue large', w: 2400, h: 3000 },
  { id: 'sq', label: 'Square', w: 2048, h: 2048 },
  { id: 'story', label: 'Story 9:16', w: 1080, h: 1920 },
  { id: 'wide', label: 'Banner 16:9', w: 1920, h: 1080 },
  { id: 'custom', label: 'Custom', w: 1600, h: 2000 },
];

const fmtTime = (s) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);

export default function RenderStudio() {
  const close = () => useStore.getState().setUI({ renderOpen: false });
  const docName = useStore((s) => s.doc.name);
  const garment = useStore((s) => s.doc.garment);
  const [sizeId, setSizeId] = useState('cat');
  const [custom, setCustom] = useState({ w: 1600, h: 2000 });
  const [quality, setQuality] = useState('good');
  const [transparent, setTransparent] = useState(false);
  const [format, setFormat] = useState('png');
  const [mode, setMode] = useState('path');
  const [status, setStatus] = useState('idle'); // idle | preparing | rendering | done | error
  const [msg, setMsg] = useState('');
  const [samples, setSamples] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const canvasHost = useRef(null);
  const job = useRef(null);
  const size = sizeId === 'custom' ? custom : SIZES.find((s) => s.id === sizeId);
  const [denoise, setDenoise] = useState(true);
  const [backend, setBackend] = useState(''); // must exist before the effect below reads it
  const [target, setTarget] = useState(QUALITY[quality].samples);
  useEffect(() => setTarget(backend === 'webgl' ? ({ draft: 48, good: 160, high: 400, max: 900 })[quality] : QUALITY[quality].samples), [quality, backend]);

  const stop = () => {
    if (job.current) job.current.stop = true;
  };

  useEffect(() => {
    // start the GPU renderer as soon as the studio opens (kernels compile once per session)
    getStudioRenderer().then((r) => setBackend(r.backend)).catch(() => {});
    return () => stop();
  }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const start = async () => {
    const viewer = engine.viewer;
    if (!viewer || !engine.drape) { setMsg('The garment is still being sewn — try again in a moment.'); return; }
    stop();
    job.current?.sr?.dispose();
    canvasHost.current.innerHTML = '';
    const w = Math.round(size.w), h = Math.round(size.h);
    if (mode === 'raster') {
      const c = viewer.snapshot(w, h, { transparent });
      c.className = 'render-canvas';
      canvasHost.current.appendChild(c);
      job.current = { canvas: c };
      setSamples(1);
      setStatus('done');
      setMsg('Instant render ready.');
      return;
    }
    setStatus('preparing');
    setSamples(0);
    setMsg('Starting the ray tracer…');
    const j = { stop: false, t0: performance.now() };
    job.current = j;
    let sr;
    try {
      sr = await getStudioRenderer();
      j.sr = sr;
      setBackend(sr.backend);
      setMsg('Building ray-tracing structures…');
      await new Promise((r) => setTimeout(r, 30));
      await sr.setup(viewer, { width: w, height: h, transparent, quality, denoise });
      setTarget(sr.target);
    } catch (e) {
      console.error(e);
      setStatus('error');
      setMsg(`Your GPU couldn't start the path tracer (${e.message}). Try "Instant" mode.`);
      return;
    }
    sr.canvas.className = 'render-canvas';
    canvasHost.current.appendChild(sr.canvas);
    j.canvas = sr.canvas;
    setStatus('rendering');
    j.t0 = performance.now();
    let lastPoll = 0, s = 0;
    const loop = async () => {
      if (j.stop) { setStatus('done'); setMsg(`Stopped at ${Math.floor(s)} samples.`); j.final = sr.capture(); return; }
      const t = performance.now();
      while (performance.now() - t < 45) sr.step();
      if (sr.compiling) setMsg('Compiling the ray tracer for your graphics card (one-time, can take a minute)…');
      if (performance.now() - lastPoll > 400) {
        lastPoll = performance.now();
        s = await sr.samples();
        setSamples(Math.floor(s));
        setElapsed((performance.now() - j.t0) / 1000);
      }
      if (s >= sr.target && sr.denoising) {
        setMsg('Removing noise with AI denoiser…');
        requestAnimationFrame(loop);
        return;
      }
      if (s >= sr.target) {
        j.final = sr.capture();
        setStatus('done');
        setMsg(`Done — ${Math.floor(s)} samples in ${fmtTime((performance.now() - j.t0) / 1000)} (${sr.backend === 'webgpu' ? 'WebGPU' : 'WebGL'}).`);
        return;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  };

  const save = async () => {
    const c = job.current?.final || job.current?.canvas;
    if (!c) return;
    const type = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
    let src = c;
    if (format === 'jpg' && transparent) {
      // JPEG has no alpha: flatten on white
      src = document.createElement('canvas');
      src.width = c.width; src.height = c.height;
      const ctx = src.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(c, 0, 0);
    }
    const blob = await canvasToBlob(src, type, 0.93);
    download(blob, `${slug(docName)}-${garment}-${c.width}x${c.height}.${format}`);
    useStore.getState().toast(`Saved ${c.width} × ${c.height} ${format.toUpperCase()}.`, 'success');
  };

  const pct = mode === 'raster' ? (status === 'done' ? 100 : 0) : Math.min(100, (samples / target) * 100);
  const eta = samples > 2 && status === 'rendering' ? (elapsed / samples) * (target - samples) : null;

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true" aria-labelledby="rs-title" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="render-studio">
        <div className={`render-stage ${transparent ? 'is-transparent' : ''}`}>
          <div ref={canvasHost} className="render-host" />
          {status === 'idle' && (
            <div className="render-empty">
              <Sparkles size={28} aria-hidden="true" />
              <p>Studio renders trace real light bounces through your scene on your own graphics card — no queue, no credits, no watermark.</p>
            </div>
          )}
          {(status === 'rendering' || status === 'preparing') && (
            <div className="render-progress" role="status">
              <div className="render-bar"><div style={{ width: `${pct}%` }} /></div>
              <span>{status === 'preparing' || samples === 0 || (samples >= target && msg.startsWith('Removing')) ? msg : `${samples} / ${target} samples · ${fmtTime(elapsed)}${eta ? ` · ~${fmtTime(eta)} left` : ''}`}</span>
            </div>
          )}
        </div>
        <aside className="render-side">
          <div className="render-head">
            <h2 id="rs-title">Studio render</h2>
            <IconButton icon={X} label="Close" onClick={close} />
          </div>
          <div className="render-body">
            <div className="field-label">Engine</div>
            <Segmented label="Engine" value={mode} onChange={setMode} options={[{ value: 'path', label: 'Path traced', icon: Sparkles }, { value: 'raster', label: 'Instant', icon: Zap }]} />
            <div className="field-label">Size</div>
            <div className="size-grid">
              {SIZES.map((s) => (
                <button key={s.id} type="button" className={`size-card ${sizeId === s.id ? 'is-on' : ''}`} onClick={() => setSizeId(s.id)} aria-pressed={sizeId === s.id}>
                  <span className="ratio" style={{ aspectRatio: `${s.id === 'custom' ? custom.w / custom.h : s.w / s.h}` }} aria-hidden="true" />
                  <strong>{s.label}</strong>
                  <small>{s.id === 'custom' ? 'any size' : `${s.w} × ${s.h}`}</small>
                </button>
              ))}
            </div>
            {sizeId === 'custom' && (
              <div className="grid2">
                <NumberField label="W" value={custom.w} min={64} max={6000} onChange={(v) => setCustom((c) => ({ ...c, w: Math.round(v) }))} unit="px" />
                <NumberField label="H" value={custom.h} min={64} max={6000} onChange={(v) => setCustom((c) => ({ ...c, h: Math.round(v) }))} unit="px" />
              </div>
            )}
            {mode === 'path' && (
              <>
                {backend && <p className="muted small">Renderer: {backend === 'webgpu' ? 'WebGPU path tracer (fast)' : 'WebGL path tracer'}</p>}
                <div className="field-label">Quality</div>
                <Segmented label="Quality" size="sm" value={quality} onChange={setQuality} options={Object.entries(QUALITY).map(([k, q]) => ({ value: k, label: q.label, title: `${q.samples} samples` }))} />
                <p className="muted small">{target} samples per pixel · {QUALITY[quality].bounces} light bounces</p>
                {backend === 'webgpu' && <Toggle label="AI denoise (Open Image Denoise)" checked={denoise} onChange={setDenoise} hint="Removes the last grain — clean images from far fewer samples" />}
              </>
            )}
            <Toggle label="Transparent background" checked={transparent} onChange={setTransparent} hint="Cut-out PNG / WebP for your storefront" />
            <div className="field-label">Format</div>
            <Segmented label="Format" size="sm" value={format} onChange={setFormat} options={[{ value: 'png', label: 'PNG' }, { value: 'webp', label: 'WebP' }, { value: 'jpg', label: 'JPEG' }]} />
            {msg && status !== 'rendering' && status !== 'preparing' && <p className={`render-msg ${status === 'error' ? 'is-error' : ''}`}>{msg}</p>}
          </div>
          <div className="render-foot">
            {status === 'rendering' || status === 'preparing' ? (
              <Button icon={Square} onClick={stop}>Stop</Button>
            ) : (
              <Button icon={Play} variant="primary" onClick={start}>{status === 'done' ? 'Render again' : 'Start render'}</Button>
            )}
            <Button icon={Download} onClick={save} disabled={!job.current?.canvas || samples < 1}>Save {format.toUpperCase()}</Button>
          </div>
        </aside>
      </div>
    </div>
  );
}
