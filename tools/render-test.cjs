// Drives a real path-traced render in Chrome and saves the result + timing.
const { chromium } = require('playwright');
(async () => {
  const [out, tpl = 'bankai', quality = 'draft'] = process.argv.slice(2);
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
  const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  await p.goto('http://127.0.0.1:9113/');
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  if (tpl !== 'none') {
    await p.evaluate(async (tpl) => {
      await __tf.templates.loadTemplate(tpl);
      await new Promise((r) => { const i = setInterval(() => { const s = __tf.store.getState().ui.drape; if (s.status === 'ready' && s.key.garment === __tf.store.getState().doc.garment) { clearInterval(i); r(); } }, 200); });
    }, tpl);
  }
  await p.waitForTimeout(1500);
  await p.evaluate(() => __tf.store.getState().setUI({ renderOpen: true }));
  await p.waitForTimeout(500);
  if (quality !== 'good') await p.getByRole('radio', { name: quality[0].toUpperCase() + quality.slice(1) }).click();
  const t0 = Date.now();
  await p.getByRole('button', { name: 'Start render' }).click();
  await p.waitForFunction(() => /Done|Stopped|couldn/.test(document.querySelector('.render-msg')?.textContent || ''), null, { timeout: 600000 });
  console.log('render finished in', ((Date.now() - t0) / 1000).toFixed(1), 's:', await p.evaluate(() => document.querySelector('.render-msg').textContent));
  const data = await p.evaluate(() => document.querySelector('.render-canvas').toDataURL('image/png'));
  require('fs').writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
  await p.screenshot({ path: out.replace('.png', '-ui.png') });
  if (errs.length) console.log(errs.slice(0, 8).join('\n'));
  await b.close();
})();
