import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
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
await new Promise((r) => setTimeout(r, 4000));
const dataUrl = await page.evaluate(() => {
  const d = window.__demo;
  const f = d.feeds.get('cam-01');
  f.draw(performance.now(), true);
  return f.canvas.toDataURL('image/png');
});
fs.writeFileSync('shots/feedcanvas.png', Buffer.from(dataUrl.split(',')[1], 'base64'));
console.log('saved', dataUrl.length);
await browser.close();
