const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [out, w = '640', h = '800', quality = 'draft', tpl = 'bankai', dbg = '{}'] = process.argv.slice(2);
  const b = await chromium.launchPersistentContext(require('path').join(__dirname, 'out', 'chrome-profile'), { channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'], viewport: { width: 1400, height: 900 } });
  const p = await b.newPage();
  const logs = [];
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/X4122|TextureSource|deprecated/.test(m.text())) logs.push(m.type() + ': ' + m.text().slice(0, 240)); });
  p.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  await p.goto('http://127.0.0.1:9113/');
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  if (tpl !== 'none') await p.evaluate(async (tpl) => {
    await __tf.templates.loadTemplate(tpl);
    await new Promise((r) => { const i = setInterval(() => { const s = __tf.store.getState().ui.drape; if (s.status === 'ready' && s.key.garment === __tf.store.getState().doc.garment) { clearInterval(i); r(); } }, 200); });
    await new Promise((r) => setTimeout(r, 800));
  }, tpl);
  await p.evaluate((d) => { window.__renderDebug = JSON.parse(d); }, dbg);
  const res = await p.evaluate(async ({ w, h, quality }) => {
    const { getStudioRenderer } = await import('/src/render/pathRender.js');
    const t0 = performance.now();
    const sr = await getStudioRenderer();
    const tInit = performance.now() - t0;
    await sr.setup(window.__viewer, { width: w, height: h, quality });
    const tSetup = performance.now() - t0;
    let s = 0, first = null;
    while (s < sr.target && performance.now() - t0 < 400000) {
      const t = performance.now();
      while (performance.now() - t < 60) sr.step();
      await new Promise((r) => requestAnimationFrame(r));
      s = await sr.samples();
      if (s > 0 && first === null) first = performance.now() - t0;
    }
    const tSamples = performance.now() - t0;
    while (sr.denoising && performance.now() - t0 < 600000) { sr.step(); await new Promise((r) => requestAnimationFrame(r)); }
    const c = sr.capture();
    return { tSamples: Math.round(tSamples), backend: sr.backend, samples: s, tInit: Math.round(tInit), tSetup: Math.round(tSetup), firstSample: Math.round(first), total: Math.round(performance.now() - t0), png: c.toDataURL('image/png') };
  }, { w: +w, h: +h, quality });
  fs.writeFileSync(out, Buffer.from(res.png.split(',')[1], 'base64'));
  delete res.png;
  console.log(JSON.stringify(res));
  console.log(logs.slice(0, 12).join('\n'));
  await b.close();
})();
