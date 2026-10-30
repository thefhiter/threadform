// Renders the BANKAI mockup kit straight from the app: path-traced product shots (front,
// back, cut-out), colourways, a 360° video, print files and the spec sheet.
//   node tools/brand-kit-export.cjs "<output folder>" [--quick]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const out = process.argv[2] || path.join(__dirname, 'out', 'bankai-kit');
const quick = process.argv.includes('--quick');
const resume = process.argv.includes('--resume');
const base = (process.argv.find((a) => a.startsWith('--url=')) || '--url=http://127.0.0.1:9113/').slice(6);
fs.mkdirSync(out, { recursive: true });
const W = quick ? 640 : 1600, H = quick ? 800 : 2000;

const SHOTS = [
  { tpl: 'bankai-classic', view: 'front', file: '01 BANKAI classic tee - front.png' },
  { tpl: 'bankai-classic', view: 'back', file: '02 BANKAI classic tee - back.png' },
  { tpl: 'bankai', view: 'front', file: '03 BANKAI First Release oversized - front.png' },
  { tpl: 'bankai', view: 'back', file: '04 BANKAI First Release oversized - back.png' },
  { tpl: 'bankai-sweat', view: 'three', file: '05 BANKAI crewneck - ghost.png' },
  { tpl: 'bankai-sweat', view: 'front', file: '06 BANKAI crewneck - storefront cut-out.png', transparent: true },
];

(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(__dirname, 'out', 'chrome-profile'), {
    channel: 'chrome', headless: true, acceptDownloads: true,
    args: ['--enable-unsafe-webgpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'],
    viewport: { width: 1500, height: 950 },
  });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await p.goto(base);
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 180000 });
  const load = (tpl) => p.evaluate(async (tpl) => {
    await __tf.templates.loadTemplate(tpl);
    await new Promise((r) => { const i = setInterval(() => { const s = __tf.store.getState(); if (s.ui.drape.status === 'ready' && s.ui.drape.key.garment === s.doc.garment) { clearInterval(i); r(); } }, 250); });
    await new Promise((r) => setTimeout(r, 1500));
  }, tpl);

  let current = null;
  for (const s of SHOTS) {
    const t0 = Date.now();
    if (resume && fs.existsSync(path.join(out, s.file))) { console.log(`${s.file}  (kept)`); continue; }
    if (s.tpl !== current) { await load(s.tpl); current = s.tpl; }
    const png = await p.evaluate(async ({ view, W, H, transparent }) => {
      window.__viewer.setView(view, false);
      const sr = await __tf.getStudioRenderer();
      await sr.setup(window.__viewer, { width: W, height: H, quality: 'good', transparent: !!transparent, denoise: true });
      const t = performance.now();
      while ((await sr.samples()) < sr.target && performance.now() - t < 1200000) {
        const f = performance.now();
        while (performance.now() - f < 80) sr.step();
        await new Promise((r) => requestAnimationFrame(r));
      }
      while (sr.denoising && performance.now() - t < 1500000) { sr.step(); await new Promise((r) => requestAnimationFrame(r)); }
      window.__viewer.setView('front', false);
      return sr.capture().toDataURL('image/png');
    }, { view: s.view, W, H, transparent: s.transparent });
    fs.writeFileSync(path.join(out, s.file), Buffer.from(png.split(',')[1], 'base64'));
    console.log(`${s.file}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }

  // exports from the classic tee
  await load('bankai-classic');
  current = 'bankai-classic';
  const grab = async (label, prep) => {
    await p.evaluate(() => __tf.store.getState().setUI({ exportOpen: true }));
    await p.waitForTimeout(500);
    if (prep) await prep();
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 600000 }), p.getByRole('button', { name: label }).click()]);
    const name = dl.suggestedFilename();
    await dl.saveAs(path.join(out, name));
    console.log(name);
    await p.keyboard.press('Escape');
    await p.waitForTimeout(500);
  };
  await grab('Download ZIP');
  await grab('Download PDF');
  await grab('Record');
  await grab('Render set');
  if (errs.length) console.log(errs.slice(0, 6).join('\n'));
  await ctx.close();
})();
