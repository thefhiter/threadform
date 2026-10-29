// Clicks every exporter in the real UI and saves the downloads to tools/out/exports.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const outDir = path.join(__dirname, 'out', 'exports');
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  await p.goto('http://127.0.0.1:9113/');
  await p.waitForFunction(() => window.__ready === true && __tf.store.getState().doc.name.includes('BANKAI'), null, { timeout: 120000 });
  await p.waitForTimeout(1500);
  const which = (process.argv[2] || 'print,spec,video,cw').split(',');
  const labels = { print: 'Download ZIP', spec: 'Download PDF', video: 'Record', cw: 'Render set' };
  for (const k of which) {
    await p.evaluate(() => __tf.store.getState().setUI({ exportOpen: true }));
    await p.waitForTimeout(400);
    const t0 = Date.now();
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 300000 }), p.getByRole('button', { name: labels[k] }).click()]);
    const file = path.join(outDir, dl.suggestedFilename());
    await dl.saveAs(file);
    console.log(`${k}: ${dl.suggestedFilename()} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    await p.waitForTimeout(800);
    await p.keyboard.press('Escape');
  }
  if (errs.length) console.log(errs.slice(0, 10).join('\n'));
  await b.close();
})();
