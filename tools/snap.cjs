// Quick screenshot helper for development: node tools/snap.cjs <url> <out.png> [waitForReadyMs] [WxH]
const { chromium } = require('playwright');
(async () => {
  const [url, out, wait = '20000', size = '1400x900', evalJs = ''] = process.argv.slice(2);
  const [w, h] = size.split('x').map(Number);
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 300)); });
  await p.goto(url);
  try { await p.waitForFunction(() => window.__ready === true, null, { timeout: Number(wait) }); } catch (e) { errs.push('timeout waiting for __ready'); }
  await p.waitForTimeout(600);
  if (evalJs) { try { await p.evaluate(evalJs); } catch (e) { errs.push('eval: ' + e.message); } await p.waitForTimeout(1500); }
  await p.screenshot({ path: out });
  const stats = await p.evaluate(() => (document.getElementById('stats') || {}).textContent || '');
  if (stats) console.log(stats);
  if (errs.length) console.log(errs.join('\n'));
  await b.close();
})();
