// Fast raster checks: node tools/quick-shots.cjs <out.png> tpl:view,tpl:view,...
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [out, list] = process.argv.slice(2);
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  await p.goto('http://127.0.0.1:9113/');
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  const shots = [];
  let cur = null;
  for (const item of list.split(',')) {
    const [tpl, view] = item.split(':');
    const png = await p.evaluate(async ({ tpl, view, load }) => {
      if (load) {
        await __tf.templates.loadTemplate(tpl);
        await new Promise((r) => { const i = setInterval(() => { const s = __tf.store.getState(); if (s.ui.drape.status === 'ready' && s.ui.drape.key.garment === s.doc.garment) { clearInterval(i); r(); } }, 250); });
        await new Promise((r) => setTimeout(r, 1200));
      }
      window.__viewer.setView(view, false);
      return window.__viewer.snapshot(400, 500).toDataURL('image/png');
    }, { tpl, view, load: tpl !== cur });
    cur = tpl;
    shots.push(Buffer.from(png.split(',')[1], 'base64'));
  }
  shots.forEach((b2, i) => fs.writeFileSync(out.replace('.png', `-${i}.png`), b2));
  await b.close();
})();
