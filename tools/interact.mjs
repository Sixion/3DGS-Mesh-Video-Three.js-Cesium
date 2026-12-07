import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  defaultViewport: { width: 1400, height: 860, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const logs = [];
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') logs.push('[console] ' + m.text()); });
await page.goto('http://127.0.0.1:8899/index.html', { waitUntil: 'domcontentloaded' });
await page.waitForFunction('window.__demo !== undefined', { timeout: 90000 });
await new Promise((r) => setTimeout(r, 3000));

const state = () => page.evaluate(() => ({
  active: document.querySelector('.chan.on')?.dataset.id,
  feedName: document.getElementById('feedName').textContent,
  toast: document.getElementById('toast').textContent,
  reticle: document.getElementById('reticle').classList.contains('on'),
}));

// 1. 点击通道列表 -> CAM-03
await page.click('#chanList .chan:nth-child(3)');
await new Promise((r) => setTimeout(r, 2600));
console.log('after channel click', await state());
await page.screenshot({ path: 'shots/i1-channel.png' });

// 2. 点击画面 -> 定位空间点
const box = await page.evaluate(() => {
  const r = document.getElementById('feedCanvas').getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
});
await page.mouse.click(box.x + box.w * 0.45, box.y + box.h * 0.72);
await new Promise((r) => setTimeout(r, 2600));
console.log('after feed click', await state());
await page.screenshot({ path: 'shots/i2-feedclick.png' });

// 3. 点击场景中的相机图标
const icon = await page.evaluate(() => {
  const d = window.__demo;
  const ch = d.channels.find((c) => c.id === 'cam-01');
  const p = ch.pos.clone(); p.y += 0.7;
  p.project(d.camera);
  if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;
  return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight };
});
console.log('icon screen pos', icon);
if (icon) {
  await page.mouse.click(icon.x, icon.y);
  await new Promise((r) => setTimeout(r, 1600));
  console.log('after icon click', await state());
  await page.screenshot({ path: 'shots/i3-icon.png' });
}

// 4. 点击场景表面
await page.evaluate(() => window.__demo.flyToView('street'));
await new Promise((r) => setTimeout(r, 2400));
await page.mouse.click(700, 480);
await new Promise((r) => setTimeout(r, 1600));
console.log('after surface click', await state());
await page.screenshot({ path: 'shots/i4-surface.png' });

console.log('errors:', logs.slice(-10));
await browser.close();
