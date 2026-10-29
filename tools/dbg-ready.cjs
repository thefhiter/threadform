const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launchPersistentContext(require('path').join(__dirname, 'out', 'chrome-profile'), { channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'], viewport: { width: 1400, height: 900 } });
  const p = await b.newPage();
  p.on('console', (m) => console.log(m.type(), m.text().slice(0, 200)));
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.goto('http://127.0.0.1:9113/');
  await p.waitForTimeout(15000);
  console.log(await p.evaluate(() => JSON.stringify({ ready: window.__ready, drape: window.__tf?.store.getState().ui.drape })));
  await p.screenshot({ path: process.argv[2] });
  await b.close();
})();
