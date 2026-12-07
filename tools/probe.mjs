import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const url = 'http://127.0.0.1:8899/index.html';
const out = process.argv[2] || 'shots/probe.png';
const width = +(process.argv[3] || 1600);
const height = +(process.argv[4] || 900);
const jsFile = process.argv[5];

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
    '--enable-webgl', '--ignore-gpu-blocklist', '--hide-scrollbars'],
  defaultViewport: { width, height, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
// 关掉缓存：否则改了 src/*.js 浏览器仍用旧副本，截图永远不变
await page.setCacheEnabled(false);
const logs = [];
page.on('console', (m) => { if (m.type() !== 'debug') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
try {
  await page.waitForFunction('window.__demo !== undefined', { timeout: 90000 });
} catch (e) {
  console.log('NOT READY');
  console.log(logs.join('\n'));
  await page.screenshot({ path: out });
  await browser.close();
  process.exit(1);
}
await new Promise((r) => setTimeout(r, 2500));

if (jsFile) {
  const code = fs.readFileSync(jsFile, 'utf8');
  const res = await page.evaluate(code);
  if (res !== undefined) console.log('eval =>', JSON.stringify(res));
}
await new Promise((r) => setTimeout(r, 2500));
await page.screenshot({ path: out });
console.log(logs.slice(-30).join('\n'));
await browser.close();
