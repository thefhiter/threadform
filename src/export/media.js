// 360° turntable video and colourway batches from the live 3D studio.
import JSZip from 'jszip';
import { engine } from '../engine.js';
import { useStore } from '../state/store.js';
import { download, slug, canvasToBlob } from './download.js';

function pickMime() {
  const opts = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  return opts.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || 'video/webm';
}

/** Records a turntable: the garment spins once while lights and backdrop stay put. */
export async function recordTurntable({ width = 1080, height = 1350, seconds = 6, fps = 30, onProgress } = {}) {
  const v = engine.viewer;
  const st = useStore.getState();
  if (!v || !engine.drape) throw new Error('The garment is still being sewn.');
  const r = v.renderer;
  const mime = pickMime();
  const pr = r.getPixelRatio();
  const cam = v.camera.clone();
  cam.aspect = width / height;
  cam.updateProjectionMatrix();
  r.setPixelRatio(1);
  r.setSize(width, height, false);
  v.paused = true;
  const stream = r.domElement.captureStream(fps);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 12_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise((res) => { rec.onstop = res; });
  const g = v.garmentGroup;
  const rot0 = g.rotation.y;
  rec.start();
  const total = seconds * fps;
  await new Promise((resolve) => {
    let f = 0;
    const t0 = performance.now();
    const tick = () => {
      // pace by wall clock so the video plays at real speed
      const target = Math.min(total, Math.floor(((performance.now() - t0) / 1000) * fps));
      if (target > f || f === 0) {
        f = Math.max(f + 1, target);
        const t = Math.min(1, f / total);
        const e = t; // constant speed reads best for turntables
        g.rotation.y = rot0 + e * Math.PI * 2;
        r.render(v.scene, cam);
        onProgress?.(t, `Recording ${Math.round(t * 100)}%`);
      }
      if (f >= total) return resolve();
      requestAnimationFrame(tick);
    };
    tick();
  });
  rec.stop();
  await done;
  g.rotation.y = rot0;
  r.setPixelRatio(pr);
  r.setSize(v.size.w, v.size.h, false);
  v.paused = false;
  v.requestRender();
  const blob = new Blob(chunks, { type: mime.split(';')[0] });
  const ext = mime.includes('mp4') ? 'mp4' : 'webm';
  download(blob, `${slug(st.doc.name)}-${st.doc.garment}-360.${ext}`);
  onProgress?.(1, 'Done');
  return ext;
}

/** One render per fabric colour, zipped, plus a contact sheet. */
export async function exportColourways(colors, { width = 1200, height = 1500, onProgress } = {}) {
  const st = useStore.getState();
  const v = engine.viewer;
  if (!v || !engine.drape) throw new Error('The garment is still being sewn.');
  const original = st.doc.fabric.color;
  const mode = st.doc.fabric.mode;
  const zip = new JSZip();
  const shots = [];
  for (let i = 0; i < colors.length; i++) {
    const c = colors[i];
    onProgress?.(i / (colors.length + 1), `Rendering ${c}…`);
    useStore.getState().update((d) => { d.fabric.color = c; d.fabric.mode = 'solid'; }, { history: false });
    engine.paint();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const shot = v.snapshot(width, height);
    shots.push({ c, shot });
    zip.file(`${String(i + 1).padStart(2, '0')}-${c.replace('#', '')}.png`, await canvasToBlob(shot), { binary: true, compression: 'STORE' });
  }
  useStore.getState().update((d) => { d.fabric.color = original; d.fabric.mode = mode; }, { history: false });
  engine.paint();
  // contact sheet
  const cols = Math.min(4, shots.length), rows = Math.ceil(shots.length / cols);
  const tw = 400, th = 500, pad = 24, lab = 36;
  const sheet = document.createElement('canvas');
  sheet.width = cols * tw + (cols + 1) * pad;
  sheet.height = rows * (th + lab) + (rows + 1) * pad + 60;
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = '#f4f2ec';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  ctx.fillStyle = '#16171b';
  ctx.font = '700 28px Inter, sans-serif';
  ctx.fillText(`${st.doc.name} — colourways`, pad, 46);
  shots.forEach(({ c, shot }, i) => {
    const x = pad + (i % cols) * (tw + pad), y = 60 + pad + Math.floor(i / cols) * (th + lab + pad);
    ctx.drawImage(shot, x, y, tw, th);
    ctx.fillStyle = c;
    ctx.fillRect(x, y + th + 10, 22, 22);
    ctx.strokeStyle = 'rgba(0,0,0,.25)';
    ctx.strokeRect(x + 0.5, y + th + 10.5, 21, 21);
    ctx.fillStyle = '#16171b';
    ctx.font = '600 18px Inter, sans-serif';
    ctx.fillText(c.toUpperCase(), x + 32, y + th + 27);
  });
  zip.file('00-contact-sheet.png', await canvasToBlob(sheet), { binary: true });
  onProgress?.(0.97, 'Packing ZIP…');
  download(await zip.generateAsync({ type: 'blob' }), `${slug(st.doc.name)}-colourways.zip`);
  onProgress?.(1, 'Done');
}
