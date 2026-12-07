import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  defaultViewport: { width: 1000, height: 640, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
await page.setCacheEnabled(false);
await page.goto('http://127.0.0.1:8899/index.html', { waitUntil: 'domcontentloaded' });
await page.waitForFunction('window.__demo !== undefined', { timeout: 180000 });
await new Promise((r) => setTimeout(r, 3000));
await page.evaluate(() => window.__demo.flyToView('overview'));
await new Promise((r) => setTimeout(r, 2500));
await page.screenshot({ path: 'shots/t0-all.png' });
await page.click('label:has(#tg-video)');
await new Promise((r) => setTimeout(r, 1500));
await page.screenshot({ path: 'shots/t1-novideo.png' });
await page.click('label:has(#tg-splats)');
await new Promise((r) => setTimeout(r, 1500));
await page.screenshot({ path: 'shots/t2-nosplat.png' });
console.log('done');
await browser.close();
