// Appends a milestone to public/build-log/log.json (shown live at /build-log.html)
// and optionally captures a screenshot of the running app with real Chrome.
//
//   node tools/buildlog.cjs --title "..." [--text "..."] [--points "a|b|c"]
//        [--shot http://127.0.0.1:9113/?demo=1] [--wait 6000] [--status wip|done]
//        [--size 1600x950] [--eval "js run in page before the shot"]
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const logFile = path.join(__dirname, '..', 'public', 'build-log', 'log.json');
const log = fs.existsSync(logFile) ? JSON.parse(fs.readFileSync(logFile, 'utf8')) : { planned: 14, steps: [] };

(async () => {
  // a finished step replaces any pending "wip" entry
  log.steps = log.steps.filter((s) => s.status !== 'wip');
  const n = log.steps.length + 1;
  const step = {
    n,
    title: arg('title', 'Untitled step'),
    text: arg('text', ''),
    points: arg('points') ? arg('points').split('|') : undefined,
    status: arg('status', 'done'),
    time: new Date().toLocaleString('en-GB', { hour12: false }),
  };
  if (arg('image')) {
    const file = `step-${String(n).padStart(2, '0')}${path.extname(arg('image'))}`;
    fs.copyFileSync(arg('image'), path.join(path.dirname(logFile), file));
    step.image = file;
  }
  const url = arg('shot');
  if (url) {
    const { chromium } = require('playwright');
    const [w, h] = arg('size', '1600x950').split('x').map(Number);
    const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'] });
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(Number(arg('wait', 5000)));
    if (arg('eval')) { await page.evaluate(arg('eval')); await page.waitForTimeout(Number(arg('wait2', 1500))); }
    const file = `step-${String(n).padStart(2, '0')}.png`;
    await page.screenshot({ path: path.join(path.dirname(logFile), file) });
    step.image = file;
    await browser.close();
    if (errors.length) console.log('page errors:\n  ' + errors.join('\n  '));
  }
  log.steps.push(step);
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  fs.writeFileSync(logFile, JSON.stringify(log, null, 2));
  console.log(`logged step ${n}: ${step.title}${step.image ? ' (+ ' + step.image + ')' : ''}`);
})();
