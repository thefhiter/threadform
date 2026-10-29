const { chromium } = require('playwright');
(async () => {
  for (const args of [['--enable-unsafe-webgpu'], ['--enable-unsafe-webgpu', '--use-angle=d3d11', '--enable-features=WebGPU']]) {
    const b = await chromium.launch({ channel: 'chrome', headless: true, args });
    const p = await b.newPage();
    await p.goto('http://127.0.0.1:9113/build-log.html');
    const r = await p.evaluate(async () => { if (!navigator.gpu) return 'no navigator.gpu'; const a = await navigator.gpu.requestAdapter(); if (!a) return 'no adapter'; const info = a.info || {}; return `adapter ok: ${info.vendor} ${info.architecture} ${info.description}`; });
    console.log(args.join(' '), '→', r);
    await b.close();
  }
})();
