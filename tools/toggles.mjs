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
await new Promise((r) => setTimeout(r, 2000));
// 关闭 mesh + 3DGS + 视频
for (const id of ['tg-mesh', 'tg-splats', 'tg-video']) {
  await page.click(`label:has(#${id})`);
  await new Promise((r) => setTimeout(r, 700));
}
const st = await page.evaluate(() => ({
  mesh: window.__demo.site.meshGroup.visible,
  splats: window.__demo.scene.children.filter(c => c.type === 'Group').map(g => g.visible),
  btn: document.getElementById('btnProj').textContent,
  videoUniform: window.__demo.compositor.material.uniforms.uHasVideo.value,
}));
console.log(JSON.stringify(st));
await page.screenshot({ path: 'shots/t1-off.png' });
await page.click('label:has(#tg-splats)');
await new Promise((r) => setTimeout(r, 800));
await page.screenshot({ path: 'shots/t2-splats.png' });
console.log('errors', errs);
await browser.close();
