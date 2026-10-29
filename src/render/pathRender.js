// Physically based studio renders on the user's own GPU (three-gpu-pathtracer).
// WebGPU backend when available (fast compile, compute "wavefront" kernels), WebGL path
// tracer as a fallback. Both trace the same scene built by renderScene.js.

import * as THREE from 'three';
import { WebGLPathTracer } from 'three-gpu-pathtracer';
import { buildRenderScene } from './renderScene.js';

// With the AI denoiser (WebGPU) far fewer samples give a clean image.
export const QUALITY = {
  draft: { label: 'Draft', samples: 16, tex: 2048, bounces: 4 },
  good: { label: 'Good', samples: 48, tex: 4096, bounces: 6 },
  high: { label: 'High', samples: 160, tex: 4096, bounces: 8 },
  max: { label: 'Maximum', samples: 500, tex: 4096, bounces: 10 },
};
const GL_SAMPLES = { draft: 48, good: 160, high: 400, max: 900 }; // no denoiser on WebGL

// Path-tracer light units vs the raster preview (calibrated so renders match the preview).
const LIGHT_SCALE = { webgpu: 1.5, webgl: 1.5 };

let gpuOK = null;
export async function webgpuAvailable() {
  if (gpuOK !== null) return gpuOK;
  try { gpuOK = !!(navigator.gpu && (await navigator.gpu.requestAdapter())); } catch { gpuOK = false; }
  return gpuOK;
}

/** Copy any canvas (WebGL/WebGPU) into a 2D canvas right away so it can be saved later. */
function snapshotCanvas(src) {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}

class GPURender {
  constructor() { this.backend = 'webgpu'; this.canvas = document.createElement('canvas'); }
  async init() {
    const { WebGPURenderer } = await import('three/webgpu');
    const { WebGPUPathTracer } = await import('three-gpu-pathtracer/webgpu');
    this.renderer = new WebGPURenderer({ canvas: this.canvas, alpha: true, antialias: false });
    await this.renderer.init();
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.setPixelRatio(1);
    this.pt = new WebGPUPathTracer(this.renderer);
    // Open Image Denoise (weights bundled in /oidn, Apache-2.0)
    try {
      const { OIDNDenoiser } = await import('three-gpu-pathtracer/webgpu');
      const { initUNetFromURL } = await import('oidn-web');
      this.denoiser = new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: './oidn/rt_hdr_alb_nrm_small.tza', colorWeightsUrl: './oidn/rt_hdr_small.tza' });
    } catch (e) {
      console.warn('denoiser unavailable', e);
      this.denoiser = null;
    }
  }
  /** true while the denoiser is still working after the samples are done */
  get denoising() { return !!(this.useDenoise && this.denoiser && !this.denoiser.complete); }
  async setup(viewer, { width, height, transparent, quality, denoise = true }) {
    const Q = QUALITY[quality] || QUALITY.good;
    this.target = Q.samples;
    this.useDenoise = denoise && !!this.denoiser;
    this.pt.setDenoiser(this.useDenoise ? this.denoiser : null);
    this.denoiser?.reset();
    this.renderer.setSize(width, height, false);
    this.renderer.toneMappingExposure = viewer.renderer.toneMappingExposure;
    this.renderer.setClearColor(0x000000, 0);
    this.built?.dispose();
    this.built = buildRenderScene(viewer, { width, height, transparent, lightScale: LIGHT_SCALE.webgpu, envScale: LIGHT_SCALE.webgpu });
    const pt = this.pt;
    pt.maxSamples = Q.samples;
    pt.maxBounces = Q.bounces;
    pt.renderDelay = 0;
    pt.fadeDuration = 0;
    pt.minSamples = 1;
    pt.dynamicLowRes = false;
    pt.filterGlossyFactor = 0.5;
    pt.setScene(this.built.scene, this.built.camera);
    this._samples = 0;
  }
  step() { this.pt.renderSample(); }
  async samples() {
    const c = await this.pt.getSampleCountsAsync();
    this._samples = c.min;
    return c.min;
  }
  capture() { this.pt.renderSample(); return snapshotCanvas(this.canvas); }
  dispose() { this.built?.dispose(); this.pt?.dispose(); this.renderer?.dispose(); }
}

class GLRender {
  constructor() {
    this.backend = 'webgl';
    this.canvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, preserveDrawingBuffer: true, alpha: true, antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.setPixelRatio(1);
    this.pt = new WebGLPathTracer(this.renderer);
  }
  async init() {}
  get compiling() { return this.pt.isCompiling; }
  get denoising() { return false; }
  async setup(viewer, { width, height, transparent, quality }) {
    const Q = QUALITY[quality] || QUALITY.good;
    this.target = GL_SAMPLES[quality] || Q.samples;
    const r = this.renderer;
    r.setSize(width, height, false);
    r.toneMappingExposure = viewer.renderer.toneMappingExposure;
    r.setClearColor(0x000000, 0);
    this.built?.dispose();
    this.built = buildRenderScene(viewer, { width, height, transparent, lightScale: LIGHT_SCALE.webgl, envScale: LIGHT_SCALE.webgl });
    const pt = this.pt;
    pt.renderDelay = 0;
    pt.minSamples = 0;
    pt.fadeDuration = 0;
    pt.dynamicLowRes = false;
    pt.rasterizeScene = false;
    pt.bounces = Q.bounces;
    pt.filterGlossyFactor = 0.5;
    pt.textureSize.set(Q.tex, Q.tex);
    const tiles = Math.max(1, Math.round(Math.sqrt((width * height) / (900 * 900))));
    pt.tiles.set(tiles, tiles);
    pt.setScene(this.built.scene, this.built.camera);
  }
  step() { this.pt.renderSample(); }
  async samples() { return this.pt.samples; }
  capture() { return snapshotCanvas(this.canvas); }
  dispose() { this.built?.dispose(); this.pt.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss?.(); }
}

// One renderer per session: the expensive kernel / shader compile happens only once.
let shared = null;
export async function getStudioRenderer() {
  if (shared) return shared;
  shared = (async () => {
    if (await webgpuAvailable()) {
      try { const r = new GPURender(); await r.init(); return r; } catch (e) { console.warn('WebGPU path tracer unavailable, using WebGL', e); }
    }
    return new GLRender();
  })();
  return shared;
}
