import puppeteer from 'puppeteer-core';

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
    '--enable-webgl', '--ignore-gpu-blocklist', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1600, height: 900 },
});
const p = await b.newPage();
await p.setCacheEnabled(false);
const logs = [];
p.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
p.on('pageerror', (e) => logs.push('pageerror: ' + e.message));

await p.goto('http://127.0.0.1:8899/index.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForFunction('window.__demo!==undefined', { timeout: 90000 });
await new Promise((r) => setTimeout(r, 4200));

const initial = await p.evaluate(() => {
  const d = window.__demo;
  return {
    proj: [...d.projSet],
    shadowTier: d.shadows.size ? [...d.shadows.values()][0].size : null,
  };
});
console.log('initial', JSON.stringify(initial));

// 观察位（立即生效，不用飞行动画）
await p.evaluate(async () => {
  const d = window.__demo;
  d.setPose(d.viewer, new d.THREE.Vector3(38, 24, 44), new d.THREE.Vector3(0, 4, 4));
  await new Promise((r) => setTimeout(r, 1800));
});
await p.screenshot({ path: 'shots/mp_one.png' });

// 全部四路
const all = await p.evaluate(async () => {
  document.getElementById('btnProjAll').click();
  await new Promise((r) => setTimeout(r, 5000));
  const d = window.__demo;
  return {
    proj: [...d.projSet],
    marks: [...document.querySelectorAll('.chan-proj')].map((e) => e.classList.contains('on')),
    shadowTier: [...d.shadows.values()].map((s) => s.size),
    videos: [...d.channelVideos.values()].map((v) => ({
      t: +v.currentTime.toFixed(2), rs: v.readyState, w: v.videoWidth,
    })),
    projViews: d.channels.map((c) => [c.id, c.projView.elements[12].toFixed(2), c.projView.elements[14].toFixed(2)]),
  };
});
console.log('all', JSON.stringify(all));

await p.screenshot({ path: 'shots/mp_all.png' });

// 关掉两路，留 cam-01/cam-04
const two = await p.evaluate(async () => {
  const d = window.__demo;
  d.toggleProjChannel('cam-02', false);
  d.toggleProjChannel('cam-03', false);
  await new Promise((r) => setTimeout(r, 4000));
  return { proj: [...d.projSet], shadowTier: [...d.shadows.values()].map((s) => s.size) };
});
console.log('two', JSON.stringify(two));
await p.screenshot({ path: 'shots/mp_two.png' });

console.log('errors', JSON.stringify(logs.slice(0, 6)));
await b.close();
