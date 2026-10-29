// Main-thread side of the drape worker: one job at a time (a new request cancels the old
// one), results cached in memory and in IndexedDB so a garment you've draped once loads
// instantly next time.

export const ENGINE_VERSION = 'drape-v8';

let worker = null;
let current = null;
const memo = new Map();

function spawn() {
  worker = new Worker(new URL('./drape.worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const m = e.data;
    if (!current || m.id !== current.id) return;
    const job = current;
    if (m.type === 'setup') {
      job.topo = m;
      job.cb.onSetup?.(m);
    } else if (m.type === 'frame') job.cb.onFrame?.(m.pos, m.t);
    else if (m.type === 'progress') job.cb.onProgress?.(m.p);
    else if (m.type === 'done') {
      const result = { ...job.topo, pos: m.pos, weld: m.weld, stats: m.stats, key: job.key };
      delete result.type;
      memo.set(job.key, result);
      idbPut(job.key, result).catch(() => {});
      current = null;
      job.resolve(result);
    } else if (m.type === 'error') {
      current = null;
      job.reject(new Error(m.message));
    }
  };
}

export const drapeKey = ({ garment, size, pose }) => `${ENGINE_VERSION}|${garment}|${size}|${pose}`;

/** Drape a garment. Resolves with the result; streams setup/frames/progress through callbacks. */
export async function requestDrape(params, cb = {}) {
  const key = drapeKey(params);
  if (memo.has(key)) return memo.get(key);
  const cached = await idbGet(key).catch(() => null);
  if (cached) { memo.set(key, cached); return cached; }
  if (current) {
    // cancel the running job: the worker is busy in a tight loop, so restart it
    worker.terminate();
    current.reject(Object.assign(new Error('cancelled'), { cancelled: true }));
    current = null;
    worker = null;
  }
  if (!worker) spawn();
  return new Promise((resolve, reject) => {
    const id = Math.random().toString(36).slice(2);
    current = { id, key, cb, resolve, reject };
    worker.postMessage({ id, ...params, frames: !!cb.onFrame });
  });
}

export const isCached = (params) => memo.has(drapeKey(params));

// ---- tiny IndexedDB cache -------------------------------------------------------------
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('threadform-drapes', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('d');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}
async function idbGet(key) {
  const d = await db();
  return new Promise((res, rej) => {
    const q = d.transaction('d').objectStore('d').get(key);
    q.onsuccess = () => res(q.result || null);
    q.onerror = () => rej(q.error);
  });
}
async function idbPut(key, val) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('d', 'readwrite');
    tx.objectStore('d').put(val, key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}
