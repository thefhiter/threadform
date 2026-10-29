import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { GARMENTS, SIZES, draftGarment } from '../garment/patterns.js';
import { makeBody, bakeBody, POSES } from '../garment/body.js';
import { buildCloth } from '../garment/builder.js';
import { drape, drapeStats } from '../garment/drape.js';

const $ = (id) => document.getElementById(id);
const fill = (sel, items) => { sel.innerHTML = items.map(([v, t]) => `<option value="${v}">${t}</option>`).join(''); };
fill($('garment'), GARMENTS.map((g) => [g.id, g.name]));
fill($('size'), SIZES.map((s) => [s, s])); $('size').value = 'M';
fill($('pose'), Object.entries(POSES).map(([k, v]) => [k, v.label]));
const qs = new URLSearchParams(location.search);
for (const k of ['garment', 'size', 'pose', 'show']) if (qs.get(k)) $(k).value = qs.get(k);
if (qs.has('clean')) $('ui').style.display = 'none';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#15171c');
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 10, 20000);
const view = qs.get('view') || 'front';
const camPos = { front: [0, -300, 2600], side: [2600, -300, 0], back: [0, -300, -2600], top: [0, 2400, 400], q: [1600, 200, 2000] }[view];
camera.position.set(...camPos);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, -330, 0);
controls.update();
scene.add(new THREE.HemisphereLight('#ffffff', '#30343c', 1.6));
const key = new THREE.DirectionalLight('#ffffff', 2.2); key.position.set(800, 1200, 1500); scene.add(key);
const rim = new THREE.DirectionalLight('#9fc4ff', 0.8); rim.position.set(-1200, 400, -800); scene.add(rim);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

let clothMesh, bodyMesh, frames = [], cloth, garment, body;
const PIECE_COLORS = ['#e9e4da', '#c9d4e6', '#ff8a65', '#7bc8a4', '#f2c14e', '#b39ddb'];

function buildBodyMesh(raw, ang) {
  if (bodyMesh) { scene.remove(bodyMesh); bodyMesh.geometry.dispose(); }
  const res = 90;
  const mc = new MarchingCubes(res, new THREE.MeshStandardMaterial({ color: '#5a606c', roughness: 0.8, transparent: true, opacity: 0.5 }), false, false, 400000);
  const half = 640, cy = -380;
  mc.isolation = 0;
  for (let k = 0; k < res; k++) for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const x = (i / (res - 1)) * 2 * half - half, y = cy + (j / (res - 1)) * 2 * half - half, z = (k / (res - 1)) * 2 * half - half;
    mc.field[i + j * res + k * res * res] = -raw.sdf(x, y, z, 0, ang);
  }
  mc.update();
  mc.scale.setScalar(half);
  mc.position.set(0, cy, 0);
  bodyMesh = mc;
  bodyMesh.visible = $('body').checked;
  scene.add(bodyMesh);
}

function showFrame(i) {
  const f = frames[i];
  if (!f || !clothMesh) return;
  const pos = clothMesh.geometry.attributes.position;
  pos.array.set(f.pos);
  pos.needsUpdate = true;
  clothMesh.geometry.computeVertexNormals();
  colorize(f.pos);
  $('stats').dataset.frame = `frame ${i}/${frames.length - 1} t=${(f.t ?? 1).toFixed(2)}`;
}

function colorize(P) {
  const col = clothMesh.geometry.attributes.color;
  if ($('show').value === 'piece') {
    const c = new THREE.Color();
    for (let i = 0; i < cloth.N; i++) { c.set(PIECE_COLORS[cloth.piece[i] % PIECE_COLORS.length]); col.setXYZ(i, c.r, c.g, c.b); }
  } else {
    const acc = new Float32Array(cloth.N), cnt = new Float32Array(cloth.N);
    const { i: SI, j: SJ, rest: SR } = cloth.stretch;
    for (let k = 0; k < SI.length; k++) {
      const a = SI[k] * 3, b = SJ[k] * 3;
      const e = Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]) / SR[k] - 1;
      acc[SI[k]] += e; acc[SJ[k]] += e; cnt[SI[k]]++; cnt[SJ[k]]++;
    }
    const c = new THREE.Color();
    for (let i = 0; i < cloth.N; i++) {
      const e = acc[i] / Math.max(1, cnt[i]);
      // blue = compressed, white = rest, red = stretched (±10%)
      const t = Math.max(-1, Math.min(1, e / 0.1));
      if (t > 0) c.setRGB(1, 1 - t, 1 - t); else c.setRGB(1 + t, 1 + t, 1);
      col.setXYZ(i, c.r, c.g, c.b);
    }
  }
  col.needsUpdate = true;
}

function run() {
  const t0 = performance.now();
  garment = draftGarment($('garment').value, $('size').value);
  const raw = makeBody($('size').value, $('pose').value, { boardHalfWidth: garment.dims.W });
  body = bakeBody(raw);
  cloth = buildCloth(garment, body, 14);
  const t1 = performance.now();
  frames = [{ pos: Float32Array.from(cloth.pos), t: 0 }];
  const res = drape(cloth, body, { stepEvery: 50, onStep: (t, x) => frames.push({ pos: Float32Array.from(x), t }) });
  frames.push({ pos: res.pos, t: 1 });
  const t2 = performance.now();
  const st = drapeStats(cloth, res, body);
  $('stats').textContent = `N ${cloth.N} · tris ${cloth.tris.length / 3}\nbuild ${(t1 - t0).toFixed(0)} ms · drape ${(t2 - t1).toFixed(0)} ms\nmean stretch ${(st.meanStretch * 100).toFixed(2)}% · max ${(st.maxStretch * 100).toFixed(0)}%\ninside body ${st.insideBody}`;
  window.__lab = { garment, cloth, res, st, frames, showFrame };

  if (clothMesh) { scene.remove(clothMesh); clothMesh.geometry.dispose(); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cloth.N * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cloth.N * 3), 3));
  geo.setIndex(new THREE.BufferAttribute(cloth.tris, 1));
  clothMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
  scene.add(clothMesh);
  buildBodyMesh(raw, raw.finalAngle);
  $('frame').max = frames.length - 1;
  const f = qs.get('frame') ? Math.min(frames.length - 1, +qs.get('frame')) : frames.length - 1;
  $('frame').value = f;
  showFrame(f);
  window.__ready = true;
}

$('run').onclick = run;
$('frame').oninput = () => showFrame(+$('frame').value);
$('show').onchange = () => showFrame(+$('frame').value);
$('body').onchange = () => { if (bodyMesh) bodyMesh.visible = $('body').checked; };
renderer.setAnimationLoop(() => renderer.render(scene, camera));
setTimeout(run, 50);
