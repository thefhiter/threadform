// Builds the scene used for studio renders from the live viewer, independent of the
// rendering backend (WebGPU or WebGL path tracer).
import * as THREE from 'three';
import { PhysicalSpotLight } from 'three-gpu-pathtracer';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/** Procedural HDR studio environment (equirect): dark-grey room, a big overhead softbox,
 *  a front-left key panel, a right fill strip and a soft floor bounce. */
export function studioEnvironment(w = 512, h = 256) {
  const data = new Float32Array(w * h * 4);
  const box = (u, v, cu, cv, su, sv) => {
    const du = Math.min(Math.abs(u - cu), 1 - Math.abs(u - cu)) / su, dv = Math.abs(v - cv) / sv;
    const d = Math.max(du, dv);
    return d < 1 ? 1 : Math.exp(-(d - 1) * 9);
  };
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1); // 0 = top
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      let r = 0.16, g = 0.16, b = 0.165;
      // vertical gradient: brighter ceiling, darker floor
      const k = 0.55 + 0.6 * (1 - v);
      r *= k; g *= k; b *= k;
      const top = box(u, v, 0.5, 0.06, 0.5, 0.08) * 3.2; // overhead softbox
      const key = box(u, v, 0.36, 0.38, 0.06, 0.12) * 5.5; // key panel (front-left)
      const fill = box(u, v, 0.66, 0.42, 0.035, 0.14) * 2.2; // fill strip (right)
      const rim = box(u, v, 0.95, 0.36, 0.03, 0.12) * 2.6; // rim (behind)
      const floor = v > 0.62 ? 0.12 : 0;
      const add = top + key + fill + rim + floor;
      const i = (y * w + x) * 4;
      data[i] = r + add; data[i + 1] = g + add * 0.98; data[i + 2] = b + add * 0.95; data[i + 3] = 1;
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/**
 * The live preview's RoomEnvironment, baked to an equirect HDR on the CPU so any backend
 * (WebGPU included) lights the render exactly like the preview. Cached per session.
 */
let roomEquirect = null;
export function previewEnvironment(glRenderer, w = 256, h = 128) {
  if (roomEquirect) return roomEquirect;
  const size = 64;
  const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.FloatType });
  const cam = new THREE.CubeCamera(0.05, 50, rt);
  const room = new RoomEnvironment();
  cam.update(glRenderer, room);
  const faces = [];
  for (let f = 0; f < 6; f++) {
    const px = new Float32Array(size * size * 4);
    glRenderer.readRenderTargetPixels(rt, 0, 0, size, size, px, f);
    faces.push(px);
  }
  room.dispose?.();
  rt.dispose();
  const data = new Float32Array(w * h * 4);
  const sample = (x, y, z) => {
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    let f, u, v, m;
    // cube face conventions (+x, -x, +y, -y, +z, -z) as rendered by CubeCamera
    if (ax >= ay && ax >= az) { m = ax; f = x > 0 ? 0 : 1; u = x > 0 ? -z : z; v = -y; }
    else if (ay >= az) { m = ay; f = y > 0 ? 2 : 3; u = x; v = y > 0 ? z : -z; }
    else { m = az; f = z > 0 ? 4 : 5; u = z > 0 ? x : -x; v = -y; }
    const s = Math.min(size - 1, Math.max(0, Math.floor(((u / m) * 0.5 + 0.5) * size)));
    const t = Math.min(size - 1, Math.max(0, Math.floor(((v / m) * 0.5 + 0.5) * size)));
    const i = ((size - 1 - t) * size + s) * 4;
    return faces[f].subarray(i, i + 3);
  };
  for (let j = 0; j < h; j++) {
    const theta = (j + 0.5) / h * Math.PI; // 0 = up
    for (let i = 0; i < w; i++) {
      const phi = (i + 0.5) / w * Math.PI * 2;
      // three.js equirect: u = atan2(dir.z, dir.x) / 2π + 0.5, v = asin(y) / π + 0.5
      const x = -Math.sin(theta) * Math.cos(phi), y = Math.cos(theta), z = -Math.sin(theta) * Math.sin(phi);
      const c = sample(x, y, z);
      const k = ((h - 1 - j) * w + i) * 4;
      data[k] = c[0]; data[k + 1] = c[1]; data[k + 2] = c[2]; data[k + 3] = 1;
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  roomEquirect = t;
  return t;
}

/** Opaque parts of a gobo pattern (dark pixels) as merged quads on a size×size plane. */
function goboGeometry(img, size, res) {
  const c = document.createElement('canvas');
  c.width = c.height = res;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, res, res);
  const px = ctx.getImageData(0, 0, res, res).data;
  const pos = [];
  const cell = size / res;
  for (let y = 0; y < res; y++) {
    let x = 0;
    while (x < res) {
      const dark = (i) => px[(y * res + i) * 4 + 1] < 128;
      if (!dark(x)) { x++; continue; }
      const x0 = x;
      while (x < res && dark(x)) x++;
      const ax = -size / 2 + x0 * cell, bx = -size / 2 + x * cell;
      const ay = size / 2 - y * cell, by = size / 2 - (y + 1) * cell;
      pos.push(ax, ay, 0, ax, by, 0, bx, by, 0, ax, ay, 0, bx, by, 0, bx, ay, 0);
    }
  }
  // the area outside the pattern square is open (light passes around the flag)
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function invertCanvas(src) {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const ctx = c.getContext('2d');
  ctx.filter = 'invert(1)';
  ctx.drawImage(src, 0, 0);
  return c;
}

/**
 * @returns { scene, camera, dispose() }
 * lightScale compensates for the path tracer's light units vs the raster preview.
 */
export function buildRenderScene(viewer, { width, height, transparent = false, lightScale = 1, envScale = 1 } = {}) {
  const dbg = (typeof window !== 'undefined' && window.__renderDebug) || {};
  const disposables = [];
  if (dbg.lightScale) { lightScale *= dbg.lightScale; envScale *= dbg.lightScale; }
  const scene = new THREE.Scene();
  scene.background = transparent ? null : viewer.scene.background.clone();
  const env = dbg.studioEnv ? studioEnvironment() : previewEnvironment(viewer.renderer);
  if (dbg.studioEnv) disposables.push(env);
  scene.environment = env;
  scene.environmentIntensity = viewer.scene.environmentIntensity * envScale;

  viewer.garmentGroup.updateMatrixWorld(true);
  const garment = viewer.garmentGroup.clone(true);
  if (dbg.noInner || dbg.noNormal || dbg.outerDouble || dbg.flipSides) {
    garment.traverse((o) => {
      if (!o.isMesh) return;
      if (dbg.outerDouble && o.material === viewer.materials.outer) { o.material = o.material.clone(); o.material.side = THREE.DoubleSide; }
      if (dbg.flipSides && o.material === viewer.materials.outer) { o.material = o.material.clone(); o.material.side = THREE.BackSide; }
      if (dbg.flipSides && o.material === viewer.materials.inner) { o.material = o.material.clone(); o.material.side = THREE.FrontSide; }
      if (dbg.noInner && o.material === viewer.materials.inner) o.visible = false;
      if (dbg.noNormal && o.material.normalMap) { o.material = o.material.clone(); o.material.normalMap = null; }
    });
  }
  scene.add(garment);
  if (!transparent) {
    for (const prop of [viewer.cyclo, viewer.table]) if (prop.visible) scene.add(prop.clone());
  }

  const k = viewer.key;
  const key = new PhysicalSpotLight(k.color, k.intensity * lightScale, 0, k.angle, k.penumbra, k.decay);
  key.position.copy(k.position);
  key.radius = k.map ? 0.012 : 0.22;
  key.target.position.copy(k.target.position);
  scene.add(key, key.target);
  for (const l of [viewer.fill, viewer.rim]) {
    const d = new THREE.DirectionalLight(l.color, l.intensity * lightScale);
    d.position.copy(l.position);
    d.target.position.copy(l.target.position);
    scene.add(d, d.target);
  }

  // gobo → a physical flag in front of the key light, built as real geometry (opaque quads
  // traced from the pattern) so any ray tracer casts it exactly
  if (k.map && k.map.image && !dbg.noGobo) {
    const dir = new THREE.Vector3().subVectors(key.target.position, key.position);
    const dist = dir.length();
    dir.normalize();
    const d = dist * 0.38;
    const size = 2 * d * Math.tan(k.angle) * 1.1;
    const geo = goboGeometry(k.map.image, size, 128);
    const mat = new THREE.MeshStandardMaterial({ color: '#050505', side: THREE.DoubleSide, roughness: 1 });
    const flag = new THREE.Mesh(geo, mat);
    flag.position.copy(key.position).addScaledVector(dir, d);
    flag.lookAt(key.position);
    scene.add(flag);
    disposables.push(mat, geo);
  }

  const camera = viewer.camera.clone();
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  scene.updateMatrixWorld(true);
  return { scene, camera, dispose: () => disposables.forEach((d) => d.dispose?.()) };
}
