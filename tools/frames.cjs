// node tools/frames.cjs <labUrl> <outPrefix> f1,f2,...  — snapshots of drape-lab frames
const { chromium } = require('playwright');
(async () => {
  const [url, out, list] = process.argv.slice(2);
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 700, height: 700 } });
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.goto(url);
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  for (const f of list.split(',')) {
    await p.evaluate((f) => window.__lab.showFrame(+f), f);
    await p.waitForTimeout(250);
    await p.screenshot({ path: `${out}-${f}.png` });
  }
  await b.close();
})();
