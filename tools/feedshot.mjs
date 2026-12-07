import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const id = process.argv[2] || 'cam-01';
const out = process.argv[3] || 'shots/feed.png';

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  defaultViewport: { width: 1200, height: 760, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const logs = [];
page.on('pageerror', (e) => logs.push('[err] ' + e.message));
await page.goto('http://127.0.0.1:8899/index.html', { waitUntil: 'domcontentloaded' });
await page.waitForFunction('window.__demo !== undefined', { timeout: 90000 });
await page.evaluate((cid) => window.__demo.selectChannel(cid, true), id);
await new Promise((r) => setTimeout(r, 2000));
const data = await page.evaluate((cid) => window.__demo.feeds.get(cid).canvas.toDataURL('image/png'), id);
fs.writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
console.log('saved', out, logs.join(' '));
await browser.close();
