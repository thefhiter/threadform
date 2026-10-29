const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [tpl = 'blank', scaleArg = '1', out = ''] = process.argv.slice(2);
  const b = await chromium.launchPersistentContext(require('path').join(__dirname, 'out', 'chrome-profile'), { channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'], viewport: { width: 1400, height: 900 } });
  const p = await b.newPage();
  await p.goto('http://127.0.0.1:9113/');
  await p.evaluate((x) => localStorage.setItem('dbgExtra', x), process.argv[5] || '{}');
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  await p.evaluate(async (tpl) => {
    await __tf.templates.loadTemplate(tpl);
    await new Promise((r) => { const i = setInterval(() => { const s = __tf.store.getState().ui.drape; if (s.status === 'ready' && s.key.garment === __tf.store.getState().doc.garment) { clearInterval(i); r(); } }, 200); });
    await new Promise((r) => setTimeout(r, 800));
  }, tpl);
  const res = await p.evaluate(async (scale) => {
    const lum = (c) => {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
      return s / (d.length / 4);
    };
    const raster = window.__viewer.snapshot(320, 400);
    window.__renderDebug = Object.assign({ lightScale: scale }, JSON.parse(localStorage.getItem('dbgExtra') || '{}'));
    const { getStudioRenderer } = await import('/src/render/pathRender.js');
    const sr = await getStudioRenderer();
    await sr.setup(window.__viewer, { width: 320, height: 400, quality: 'draft' });
    let s = 0; const t0 = performance.now();
    while (s < sr.target && performance.now() - t0 < 300000) { const t = performance.now(); while (performance.now() - t < 60) sr.step(); await new Promise((r) => requestAnimationFrame(r)); s = await sr.samples(); }
    const pt = sr.capture();
    return { raster: lum(raster), traced: lum(pt), rasterPng: raster.toDataURL(), tracedPng: pt.toDataURL() };
  }, +scaleArg);
  console.log(JSON.stringify({ raster: res.raster.toFixed(4), traced: res.traced.toFixed(4), ratio: (res.raster / res.traced).toFixed(3) }));
  if (out) { fs.writeFileSync(out + '-raster.png', Buffer.from(res.rasterPng.split(',')[1], 'base64')); fs.writeFileSync(out + '-traced.png', Buffer.from(res.tracedPng.split(',')[1], 'base64')); }
  await b.close();
})();
