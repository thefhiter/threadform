import { useStore } from '../state/store.js';
import { engine } from '../engine.js';
import { download, canvasToBlob, slug } from './download.js';

/** Instant raster snapshot of the 3D view (4:5 catalogue format). */
export async function quickSnapshot() {
  const v = engine.viewer;
  const s = useStore.getState();
  if (!v || !engine.drape) { s.toast('The garment is still being sewn — try again in a moment.'); return; }
  const c = v.snapshot(1600, 2000);
  download(await canvasToBlob(c), `${slug(s.doc.name)}-${s.doc.garment}-snapshot.png`);
  s.toast('Snapshot saved (1600 × 2000 PNG).', 'success');
}
