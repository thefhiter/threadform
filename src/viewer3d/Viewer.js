// The live 3D studio: garment, backdrop, lights, gobos, camera. Imperative three.js wrapped
// in a class so React only feeds it state. Renders on demand.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildGarmentGeometry, MM } from '../garment/garmentMesh.js';
import { MATERIALS, knitTile } from '../texture/fabrics.js';
import { goboCanvas } from '../texture/gobos.js';
import { makeCyclorama, makeHanger } from './props.js';

export const HPS_Y = 1.42; // garment neck point height in the studio (m)

export const LIGHTS = {
  softbox: { name: 'Softbox', key: [1.0, 38, 32], fill: 0.55, rim: 0.7, env: 0.55, keyColor: '#fff8f0', spot: 22, penumbra: 0.9 },
  window: { name: 'Window light', key: [1.25, 62, 24], fill: 0.3, rim: 0.35, env: 0.35, keyColor: '#fff4e6', spot: 18, penumbra: 0.55 },
  dramatic: { name: 'Dramatic', key: [1.35, 70, 18], fill: 0.08, rim: 1.4, env: 0.12, keyColor: '#fff1e2', spot: 16, penumbra: 0.45 },
  flat: { name: 'Bright e-commerce', key: [0.75, 18, 26], fill: 0.85, rim: 0.4, env: 0.95, keyColor: '#ffffff', spot: 26, penumbra: 1 },
  sunset: { name: 'Golden hour', key: [1.3, 58, 12], fill: 0.25, rim: 0.6, env: 0.3, keyColor: '#ffc38a', spot: 18, penumbra: 0.6, fillColor: '#8fb2ff' },
};

// Product-photo views turn the garment on its hanger/form; the camera, backdrop and lights
// stay where they are, as in a real studio.
const VIEWS = {
  front: { turn: 0, el: 4 },
  three: { turn: -0.56, el: 6 },
  side: { turn: -Math.PI / 2, el: 4 },
  back: { turn: Math.PI, el: 4 },
};

export class Viewer {
  constructor(container) {
    this.container = container;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(r.domElement);
    r.domElement.style.display = 'block';

    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color('#d8d4cc');
    const pmrem = new THREE.PMREMGenerator(r);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = this.envTex;
    scene.environmentIntensity = 0.5;

    this.camera = new THREE.PerspectiveCamera(26, 1, 0.05, 50);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.minDistance = 0.45;
    this.controls.maxDistance = 6;
    this.controls.maxPolarAngle = Math.PI * 0.62;
    this.controls.addEventListener('change', () => this.requestRender());

    // lights
    this.key = new THREE.SpotLight('#ffffff', 60, 0, THREE.MathUtils.degToRad(22), 0.9, 1.6);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0002;
    this.key.shadow.normalBias = 0.012;
    this.key.shadow.radius = 4;
    scene.add(this.key, this.key.target);
    this.fill = new THREE.DirectionalLight('#ffffff', 0.5);
    scene.add(this.fill);
    this.rim = new THREE.DirectionalLight('#ffffff', 0.7);
    scene.add(this.rim);

    // backdrop + flat-lay table
    this.backdropMat = new THREE.MeshStandardMaterial({ color: '#d8d4cc', roughness: 0.96 });
    this.cyclo = new THREE.Mesh(makeCyclorama(), this.backdropMat);
    this.cyclo.position.z = -0.75;
    this.cyclo.receiveShadow = true;
    scene.add(this.cyclo);
    this.table = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), this.backdropMat);
    this.table.receiveShadow = true;
    this.table.visible = false;
    scene.add(this.table);

    // garment
    this.garmentGroup = new THREE.Group();
    this.garmentGroup.position.y = HPS_Y;
    scene.add(this.garmentGroup);
    this.materials = this.makeMaterials();

    this.size = { w: 1, h: 1 };
    this.dirty = true;
    this.view = 'front';
    this.pose = 'hanger';
    this._raf = 0;
    const loop = () => {
      this._raf = requestAnimationFrame(loop);
      if (this.paused) return; // video capture drives rendering itself
      const moved = this.controls.update();
      if (this.tween) this.stepTween();
      if (moved || this.dirty) {
        this.dirty = false;
        this.renderer.render(this.scene, this.camera);
        this.onRender?.();
      }
    };
    loop();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    this.setView('front', false);
  }

  requestRender() { this.dirty = true; }

  resize() {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.size = { w, h };
    this.renderer.setSize(w, h, true);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  makeMaterials() {
    const outer = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.92, sheen: 0.35, sheenRoughness: 0.75, sheenColor: new THREE.Color('#ffffff'), side: THREE.FrontSide });
    const inner = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.95, sheen: 0.2, sheenRoughness: 0.8, side: THREE.BackSide });
    const rib = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.92, sheen: 0.3, sheenRoughness: 0.75, side: THREE.DoubleSide });
    return { outer, inner, rib };
  }

  /** Atlas canvases for the outside / inside prints. */
  setAtlases(outsideCanvas, insideCanvas) {
    const mk = (c, old) => {
      // reuse only if the canvas is the same size (resizing needs a fresh GPU texture)
      if (old && old.image === c && old.userData.w === c.width && old.userData.h === c.height) { old.needsUpdate = true; return old; }
      old?.dispose();
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.userData.w = c.width;
      t.userData.h = c.height;
      return t;
    };
    this.outTex = mk(outsideCanvas, this.outTex);
    this.inTex = mk(insideCanvas, this.inTex);
    const m = this.materials;
    if (m.outer.map !== this.outTex) { m.outer.map = this.outTex; m.rib.map = this.outTex; m.outer.needsUpdate = m.rib.needsUpdate = true; }
    if (m.rib.map !== this.outTex) { m.rib.map = this.outTex; m.rib.needsUpdate = true; }
    if (m.inner.map !== this.inTex) { m.inner.map = this.inTex; m.inner.needsUpdate = true; }
    this.requestRender();
  }

  /** Mark atlas textures as changed (after the compositor repainted). */
  atlasChanged() {
    if (this.outTex) this.outTex.needsUpdate = true;
    if (this.inTex) this.inTex.needsUpdate = true;
    this.requestRender();
  }

  setFabric(fabric, layout) {
    const M = MATERIALS[fabric.material] || MATERIALS.cotton;
    const m = this.materials;
    const tile = knitTile(M.knit);
    const ribTile = knitTile('rib');
    const tileMM = M.tileMM * (fabric.knit || 1);
    const mkNormal = (canvas, old, mm) => {
      let t = old;
      if (!t || t.image !== canvas) {
        old?.dispose();
        t = new THREE.CanvasTexture(canvas);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = THREE.NoColorSpace;
        t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      }
      if (layout) t.repeat.set(layout.w / mm, layout.h / mm);
      return t;
    };
    this.knitTex = mkNormal(tile.normal, this.knitTex, tileMM);
    this.ribTex = mkNormal(ribTile.normal, this.ribTex, 3.0 * (fabric.knit || 1));
    const strength = M.normal * (fabric.texture ?? 0.5) * 2;
    // sheen on a dark fabric reads as grey haze: scale it with the fabric's lightness
    const hex = fabric.mode === 'gradient' ? fabric.gradient.stops[0].c : fabric.color;
    const n = parseInt(hex.slice(1), 16);
    const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    const sheenK = 0.08 + 0.92 * lum; // near-black fabric gets almost no sheen
    const sheenColor = new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), 0.25 + 0.5 * lum);
    for (const [mat, tex] of [[m.outer, this.knitTex], [m.inner, this.knitTex], [m.rib, this.ribTex]]) {
      if (mat.normalMap !== tex) { mat.normalMap = tex; mat.needsUpdate = true; }
      mat.normalScale.set(strength, strength);
      mat.roughness = M.rough;
      mat.sheen = M.sheen * sheenK;
      mat.sheenColor.copy(sheenColor);
      mat.sheenRoughness = M.sheenRough;
      const b = fabric.brightness ?? 1;
      mat.color.setRGB(b, b, b);
    }
    // athletic mesh: real holes
    if (tile.alpha) {
      if (!this.alphaTex || this.alphaTex.image !== tile.alpha) {
        this.alphaTex = new THREE.CanvasTexture(tile.alpha);
        this.alphaTex.wrapS = this.alphaTex.wrapT = THREE.RepeatWrapping;
        this.alphaTex.colorSpace = THREE.NoColorSpace;
      }
      if (layout) this.alphaTex.repeat.set(layout.w / tileMM, layout.h / tileMM);
      for (const mat of [m.outer, m.inner]) { mat.alphaMap = this.alphaTex; mat.alphaTest = 0.5; mat.needsUpdate = true; }
    } else {
      for (const mat of [m.outer, m.inner]) if (mat.alphaMap) { mat.alphaMap = null; mat.alphaTest = 0; mat.needsUpdate = true; }
    }
    this.requestRender();
  }

  /** Build (or rebuild) the garment meshes from a drape result (or a live sewing frame). */
  setGarment(garment, drape, livePos = null, opts = {}) {
    this.clearGarment();
    const { outerGeo, innerGeo, ribs } = buildGarmentGeometry(garment, drape, livePos, opts.wrinkles ?? this.wrinkles ?? 0);
    const outer = new THREE.Mesh(outerGeo, this.materials.outer);
    const inner = new THREE.Mesh(innerGeo, this.materials.inner);
    outer.castShadow = inner.castShadow = true;
    outer.receiveShadow = inner.receiveShadow = true;
    outer.name = 'garment-outer';
    this.garmentGroup.add(outer, inner);
    this.pickables = [outer];
    for (const rb of ribs) {
      const m = new THREE.Mesh(rb.geo, this.materials.rib);
      m.castShadow = m.receiveShadow = true;
      m.userData.trim = rb.id;
      this.garmentGroup.add(m);
      this.pickables.push(m);
    }
    this.garment = garment;
    this.drape = drape;
    if (!opts.live) {
      this.garmentGroup.updateMatrixWorld(true);
      this.bounds = new THREE.Box3().setFromObject(outer);
      this.placeProps(opts.hanger);
      if (opts.frame !== false) this.frameGarment(false);
    }
    this.requestRender();
  }

  clearGarment() {
    for (const c of [...this.garmentGroup.children]) {
      if (c.name === 'hanger') continue;
      this.garmentGroup.remove(c);
      c.geometry?.dispose();
    }
  }

  setPose(pose) { this.pose = pose; }

  /** Hanger + backdrop / table placement for the current pose. */
  placeProps(hangerStyle) {
    const old = this.garmentGroup.getObjectByName('hanger');
    if (old) this.garmentGroup.remove(old);
    if (this.pose === 'hanger' && hangerStyle && hangerStyle !== 'none' && this.garment) {
      const h = makeHanger(hangerStyle, this.garment.dims.sx * 0.88);
      this.garmentGroup.add(h);
    }
    const flat = this.pose === 'flat';
    this.cyclo.visible = !flat;
    this.table.visible = flat;
    if (flat && this.bounds) {
      this.table.position.set(0, (this.bounds.min.y + this.bounds.max.y) / 2, this.bounds.min.z - 0.0015);
    }
    this.requestRender();
  }

  setScene(sc) {
    const L = LIGHTS[sc.light] || LIGHTS.softbox;
    this.scene.background = new THREE.Color(sc.backdrop);
    this.backdropMat.color.set(sc.backdrop);
    this.scene.environmentIntensity = L.env * (sc.exposure ?? 1);
    this.renderer.toneMappingExposure = sc.exposure ?? 1;
    const flat = this.pose === 'flat';
    const center = this.bounds ? this.bounds.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, HPS_Y - 0.35, 0);
    // key light: spherical around the garment (az from front, el up), on the left
    const [dist, az0, el0] = L.key;
    const az = THREE.MathUtils.degToRad(-(sc.keyAngle ?? az0)), el = THREE.MathUtils.degToRad(el0);
    const d = dist * 2.4;
    if (flat) {
      // flat lay: "above" is in front of the table
      this.key.position.set(center.x + Math.sin(az) * d * 0.5, center.y + Math.cos(el) * d * 0.45, center.z + d);
    } else {
      this.key.position.set(center.x + Math.sin(az) * Math.cos(el) * d, center.y + Math.sin(el) * d, center.z + Math.cos(az) * Math.cos(el) * d);
    }
    this.key.target.position.copy(center);
    this.key.color.set(L.keyColor);
    this.key.angle = THREE.MathUtils.degToRad(L.spot);
    this.key.penumbra = sc.gobo !== 'none' ? Math.min(0.35, L.penumbra) : L.penumbra;
    this.key.intensity = 34 * (sc.keyIntensity ?? 1) * L.key[0] * (sc.gobo !== 'none' ? 1.25 : 1);
    this.key.castShadow = sc.shadow !== false;
    if (sc.gobo && sc.gobo !== 'none') {
      const c = goboCanvas(sc.gobo);
      if (!this.goboTex || this.goboTex.image !== c) {
        this.goboTex?.dispose();
        this.goboTex = new THREE.CanvasTexture(c);
        this.goboTex.colorSpace = THREE.SRGBColorSpace;
      }
      // blend gobo strength by lifting the blacks
      this.key.map = this.goboTex;
      this.goboStrength = sc.goboStrength;
    } else {
      this.key.map = null;
    }
    this.fill.color.set(L.fillColor || '#ffffff');
    this.fill.intensity = L.fill * 1.6;
    this.fill.position.set(center.x + 3, center.y + 0.6, center.z + 2.2);
    this.rim.intensity = L.rim * 1.8;
    this.rim.position.set(center.x - 1.5, center.y + 2.2, center.z - 3);
    this.requestRender();
  }

  frameGarment(animate = true) { this.setView(this.view, animate); }

  setView(name, animate = true) {
    this.view = name;
    const v = VIEWS[name] || VIEWS.front;
    const b = this.bounds;
    const center = b ? b.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, HPS_Y - 0.35, 0);
    const size = b ? b.getSize(new THREE.Vector3()) : new THREE.Vector3(0.7, 0.8, 0.3);
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const fitH = (size.y * 1.18) / 2 / Math.tan(fov / 2);
    const fitW = (Math.max(size.x, size.z) * 1.15) / 2 / Math.tan(fov / 2) / this.camera.aspect;
    const dist = Math.max(fitH, fitW, 0.8);
    const el = THREE.MathUtils.degToRad(v.el);
    const to = new THREE.Vector3(center.x, center.y + Math.sin(el) * dist, center.z + Math.cos(el) * dist);
    const turn = v.turn;
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.camera.position.copy(to);
      this.controls.target.copy(center);
      this.garmentGroup.rotation.y = turn;
      this.updateTable();
      this.controls.update();
      this.requestRender();
      return;
    }
    // shortest way round
    let from = this.garmentGroup.rotation.y;
    while (turn - from > Math.PI) from += Math.PI * 2;
    while (from - turn > Math.PI) from -= Math.PI * 2;
    this.tween = { t0: performance.now(), dur: 620, fromP: this.camera.position.clone(), fromT: this.controls.target.clone(), toP: to, toT: center, fromR: from, toR: turn };
  }

  stepTween() {
    const tw = this.tween;
    let t = Math.min(1, (performance.now() - tw.t0) / tw.dur);
    const e = 1 - Math.pow(1 - t, 3);
    // orbit-ish interpolation: lerp then keep distance
    this.camera.position.lerpVectors(tw.fromP, tw.toP, e);
    this.controls.target.lerpVectors(tw.fromT, tw.toT, e);
    if (tw.toR !== undefined) this.garmentGroup.rotation.y = tw.fromR + (tw.toR - tw.fromR) * e;
    this.controls.update();
    this.requestRender();
    if (t >= 1) { this.tween = null; this.updateTable(); }
  }

  /** Flat lay: keep the table just behind the garment whichever side faces up. */
  updateTable() {
    if (this.pose !== 'flat' || !this.pickables?.length) return;
    this.garmentGroup.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.pickables[0]);
    this.table.position.set(0, (box.min.y + box.max.y) / 2, box.min.z - 0.0015);
  }

  /** Raycast the garment. Returns { u, v, trim } in atlas UV space, or null. */
  pick(clientX, clientY) {
    if (!this.pickables) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = ray.intersectObjects(this.pickables, false)[0];
    if (!hit || !hit.uv) return null;
    return { u: hit.uv.x, v: hit.uv.y, trim: hit.object.userData.trim || null, point: hit.point };
  }

  /**
   * Render a still at an arbitrary size. Returns a canvas. Renders through the real canvas
   * (temporarily resized) because three.js only applies tone mapping when drawing to screen.
   */
  snapshot(w, h, { transparent = false } = {}) {
    const r = this.renderer;
    const max = r.capabilities.maxRenderbufferSize || 8192;
    const k = Math.min(1, max / Math.max(w, h));
    w = Math.round(w * k); h = Math.round(h * k);
    const cam = this.camera.clone();
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    const bg = this.scene.background;
    const vis = [this.cyclo.visible, this.table.visible];
    const pr = r.getPixelRatio();
    if (transparent) { this.scene.background = null; this.cyclo.visible = false; this.table.visible = false; }
    r.setPixelRatio(1);
    r.setSize(w, h, false);
    r.setClearColor(0x000000, transparent ? 0 : 1);
    r.clear();
    r.render(this.scene, cam);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(r.domElement, 0, 0);
    this.scene.background = bg;
    [this.cyclo.visible, this.table.visible] = vis;
    r.setClearColor(0x000000, 1);
    r.setPixelRatio(pr);
    r.setSize(this.size.w, this.size.h, false);
    this.dirty = true;
    this.renderer.render(this.scene, this.camera);
    return c;
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    this.ro.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

export { MM };
