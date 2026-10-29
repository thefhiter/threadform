const { chromium } = require('playwright');
(async () => {
  // persistent profile so Chrome's GPU shader cache survives between runs
  const b = await chromium.launchPersistentContext(require('path').join(__dirname, 'out', 'chrome-profile'), { channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'], viewport: { width: 1200, height: 800 } });
  const p = await b.newPage();
  const logs = [];
  p.on('console', (m) => logs.push(m.type() + ': ' + m.text().slice(0, 200)));
  p.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  await p.goto('http://127.0.0.1:9113/');
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  const res = await p.evaluate(async () => {
    const { StudioRender } = await import('/src/render/pathRender.js');
    const c = document.createElement('canvas');
    document.body.appendChild(c);
    const sr = new StudioRender(c);
    await sr.setup(window.__viewer, { width: 400, height: 500, quality: 'draft' });
    const t0 = performance.now();
    while (sr.samples < 6 && performance.now() - t0 < 150000) { sr.step(); await new Promise((r) => setTimeout(r, 16)); }
    window.__sr = sr; const compileMs = performance.now() - t0;
    const t = document.createElement('canvas'); t.width = 400; t.height = 500;
    const ctx = t.getContext('2d'); ctx.drawImage(c, 0, 0);
    const px = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);
    // raw GL read
    const gl = sr.renderer.getContext();
    const buf = new Uint8Array(4); gl.readPixels(200, 250, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const pt = sr.pathTracer;
    const tgt = pt._pathTracer.target;
    const fb = new Float32Array(4);
    sr.renderer.readRenderTargetPixels(tgt, 200, 250, 1, 1, fb);
    return { waitedMs: Math.round(compileMs), compiling: pt.isCompiling, ptSamples: pt._pathTracer.samples, target: Array.from(fb), alphaMode: pt._pathTracer.alpha, bgAlpha: pt._pathTracer.material.backgroundAlpha, opacity: pt._quad.material.opacity, samples: sr.samples, center: px(200, 250), corner: px(10, 10), gl: Array.from(buf), ctxAttr: gl.getContextAttributes() };
  });
  console.log(JSON.stringify(res));
  console.log(logs.filter((l) => !/X4122|deprecated/.test(l)).slice(0, 15).join('\n'));
  await b.close();
})();
