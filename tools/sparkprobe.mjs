import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  defaultViewport: { width: 1200, height: 760, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
await page.setCacheEnabled(false);
const errs = [];
page.on('pageerror', (e) => errs.push('[err] ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('[console] ' + m.text()); });
await page.goto('http://127.0.0.1:8899/index.html', { waitUntil: 'domcontentloaded' });
await page.waitForFunction('window.__demo !== undefined', { timeout: 200000 });
await page.evaluate(() => window.__demo.flyToView('lion'));
for (let i = 0; i < 6; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const st = await page.evaluate(() => ({
    active: window.__demo.spark?.activeSplats,
    display: window.__demo.spark?.display?.numSplats,
    dirty: window.__demo.spark?.dirty,
    sorting: window.__demo.spark?.sorting,
  }));
  console.log(i, JSON.stringify(st));
}
await page.screenshot({ path: 'shots/s14.png' });
console.log(errs.slice(0, 6).join('\n'));
await browser.close();
