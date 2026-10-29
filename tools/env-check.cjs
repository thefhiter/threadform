const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const p = await b.newPage();
  await p.goto('http://127.0.0.1:9113/');
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  const r = await p.evaluate(async () => {
    const { previewEnvironment } = await import('/src/render/renderScene.js');
    const t = previewEnvironment(window.__viewer.renderer);
    const { width: w, height: h, data } = t.image;
    const band = (r0, r1) => { let s = 0, n = 0; for (let y = r0; y < r1; y++) for (let x = 0; x < w; x++) { s += data[(y * w + x) * 4 + 1]; n++; } return +(s / n).toFixed(3); };
    // brightest direction
    let best = 0, bi = 0; for (let i = 0; i < w * h; i++) if (data[i * 4 + 1] > best) { best = data[i * 4 + 1]; bi = i; }
    const by = Math.floor(bi / w), bx = bi % w;
    return { top: band(h - 12, h), upper: band(Math.floor(h * 0.6), Math.floor(h * 0.8)), middle: band(Math.floor(h * 0.45), Math.floor(h * 0.55)), bottom: band(0, 12), max: +best.toFixed(2), maxAt: { row: by, col: bx, h, w } };
  });
  console.log(JSON.stringify(r));
  await b.close();
})();
