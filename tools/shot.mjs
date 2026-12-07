import puppeteer from 'puppeteer-core';

const url = process.argv[2] || 'http://127.0.0.1:8899/index.html';
const out = process.argv[3] || 'shots/shot.png';
const width = +(process.argv[4] || 1600);
const height = +(process.argv[5] || 900);

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: [
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--hide-scrollbars',
    `--window-size=${width},${height}`,
  ],
  defaultViewport: { width, height, deviceScaleFactor: 1 },
});

const page = await browser.newPage();
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('requestfailed', (r) => logs.push(`[reqfail] ${r.url()} ${r.failure()?.errorText}`));

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
try {
  await page.waitForFunction('window.__demo !== undefined', { timeout: 90000 });
} catch (e) {
  logs.push('[warn] __demo 未就绪: ' + e.message);
}
await new Promise((r) => setTimeout(r, 4000));
await page.screenshot({ path: out });
console.log(logs.slice(-60).join('\n'));
await browser.close();
