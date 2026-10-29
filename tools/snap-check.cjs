const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  await p.goto('http://127.0.0.1:9113/');
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  const r = await p.evaluate(async () => {
    await __tf.templates.loadTemplate('bankai');
    await new Promise((r) => { const i = setInterval(() => { const s = __tf.store.getState().ui.drape; if (s.status === 'ready' && s.key.garment === 'tee-oversized') { clearInterval(i); r(); } }, 200); });
    await new Promise((r) => setTimeout(r, 1500));
    const v = window.__viewer;
    const m = v.materials.outer;
    const info = { mapW: m.map?.image?.width, texW: m.map?.userData.w, ver: m.map?.version, sameCanvas: m.map?.image === window.__engine.outside.canvas };
    const c = v.snapshot(400, 500);
    return { info, png: c.toDataURL() };
  });
  console.log(JSON.stringify(r.info));
  fs.writeFileSync(process.argv[2], Buffer.from(r.png.split(',')[1], 'base64'));
  await b.close();
})();
