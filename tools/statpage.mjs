import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  defaultViewport: { width: 1400, height: 860, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:8899/index.html', { waitUntil: 'domcontentloaded' });
await page.waitForFunction('window.__demo !== undefined', { timeout: 180000 });
await new Promise((r) => setTimeout(r, 3000));
await page.evaluate(() => {
  const d = window.__demo, T = d.THREE;
  d.flyToPose(d.viewer, new T.Vector3(-9.5, 6.2, 16.5), new T.Vector3(-11.5, 1.5, 8), { duration: 0.1 });
});
await new Promise((r) => setTimeout(r, 2500));
console.log(JSON.stringify(await page.evaluate(() => {
  const f = new Function('return ' + document.querySelector('script[data-stat]') ? '1' : '1');
  return null;
})));
// 直接注入
const res = await page.evaluate(await import('node:fs').then(fs => fs.readFileSync('tools/js/stat.js', 'utf8')));
console.log(JSON.stringify(res, null, 1));
await browser.close();
