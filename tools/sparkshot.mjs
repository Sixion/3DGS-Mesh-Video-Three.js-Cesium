import puppeteer from 'puppeteer-core';
const out = process.argv[2] || 'shots/spark1.png';
const w = +(process.argv[3] || 1400), h = +(process.argv[4] || 860);
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  defaultViewport: { width: w, height: h, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
await page.setCacheEnabled(false);
const logs = [];
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
page.on('requestfailed', (r) => logs.push('[404] ' + r.url()));
page.on('response', (r) => { if (r.status() >= 400) logs.push('[HTTP ' + r.status() + '] ' + r.url()); });
page.on('console', (m) => { if (m.type() !== 'log') logs.push('[' + m.type() + '] ' + m.text()); });
await page.goto('http://127.0.0.1:8899/sparktest.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
try {
  await page.waitForFunction('window.__ready !== undefined', { timeout: 180000 });
} catch (e) {
  console.log('NOT READY');
}
console.log('ready:', JSON.stringify(await page.evaluate(() => window.__ready || null)));
await new Promise((r) => setTimeout(r, 4000));
console.log('state:', JSON.stringify(await page.evaluate(() => {
  const s = window.__spark;
  return {
    active: s.spark.activeSplats, max: s.spark.maxSplats,
    displayCount: s.spark.display && s.spark.display.numSplats,
    meshNum: s.mesh.numSplats, visible: s.mesh.visible,
    objCount: s.spark.numSplats,
    cam: s.camera.position.toArray().map(v => +v.toFixed(1)),
  };
})));
console.log(logs.slice(0, 8).join('\n'));
await page.screenshot({ path: out });
await browser.close();
