import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  defaultViewport: { width: 1400, height: 860, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto('http://127.0.0.1:8899/index.html', { waitUntil: 'domcontentloaded' });
await page.waitForFunction('window.__demo !== undefined', { timeout: 90000 });
await page.evaluate(() => window.__demo.flyToView('street'));
await new Promise((r) => setTimeout(r, 2600));

for (const [x, y] of [[900, 700], [640, 430], [500, 620]]) {
  const res = await page.evaluate(([x, y]) => {
    const d = window.__demo;
    d.pick(x, y);
    return {
      toast: document.getElementById('toast').textContent,
      markerVisible: d.marker.visible,
      markerPos: d.marker.visible ? [d.marker.position.x.toFixed(1), d.marker.position.y.toFixed(1), d.marker.position.z.toFixed(1)] : null,
      active: document.querySelector('.chan.on')?.dataset.id,
    };
  }, [x, y]);
  console.log(x, y, JSON.stringify(res));
  await new Promise((r) => setTimeout(r, 400));
}
await page.mouse.click(700, 640);
await new Promise((r) => setTimeout(r, 600));
console.log('real mouse click toast:', await page.evaluate(() => document.getElementById('toast').textContent));
console.log('errors', errs);
await page.screenshot({ path: 'shots/pick.png' });
await browser.close();
