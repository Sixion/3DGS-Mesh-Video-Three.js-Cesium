/**
 * 验证「每一路视频可自定义」：
 * 1. 用页面内 MediaRecorder 生成一段彩条测试视频，只挂到 CAM-02
 * 2. 检查其余三路 src 仍指向默认视频
 * 3. 检查通道行按源按钮点亮状态、底部按钮文案、恢复按钮显隐
 * 4. 截图（四路同时投影，其中 CAM-02 为彩条）
 * 5. 恢复 CAM-02 默认源，确认状态回收
 */
import puppeteer from 'puppeteer-core';

const url = process.argv[2] || 'http://127.0.0.1:8899/index.html';
const out = process.argv[3] || 'screenshots/11-每路自定义视频.png';

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: [
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--hide-scrollbars',
    '--autoplay-policy=no-user-gesture-required',
  ],
  defaultViewport: { width: 1600, height: 900, deviceScaleFactor: 1 },
});

const page = await browser.newPage();
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction('window.__demo !== undefined', { timeout: 120000 });
await new Promise((r) => setTimeout(r, 3500));

const readState = () => page.evaluate(() => ({
  srcs: Object.fromEntries([...__demo.channelVideos].map(([id, v]) => [id, v.src.slice(0, 48)])),
  srcBtnOn: Object.fromEntries([...document.querySelectorAll('.chan')]
    .map((b) => [b.dataset.id, b.querySelector('.chan-src').classList.contains('on')])),
  btnText: document.getElementById('btnLocalVideo').textContent,
  resetShown: !document.getElementById('btnResetVideo').hidden,
  allShown: !document.getElementById('btnResetAll').hidden,
  feedMeta: document.getElementById('feedMeta').textContent,
  active: document.querySelector('.chan.on')?.dataset.id,
  custom: [...__demo.channelSources.keys()],
}));

const before = await readState();

// 生成彩条测试视频：CAM-02 一套色相，CAM-04 另一套色相（两个不同文件互不影响）
const makeAndBind = (id, hue, label) => page.evaluate(async ({ id, hue, label }) => {
  const c = document.createElement('canvas');
  c.width = 640; c.height = 360;
  const g = c.getContext('2d');
  const rec = new MediaRecorder(c.captureStream(25), { mimeType: 'video/webm;codecs=vp8' });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise((r) => { rec.onstop = r; });
  rec.start();
  const t0 = performance.now();
  await new Promise((res) => {
    const draw = () => {
      const t = (performance.now() - t0) / 1000;
      for (let i = 0; i < 8; i++) {
        g.fillStyle = `hsl(${hue + i * 45 + t * 40},72%,52%)`;
        g.fillRect(i * 80, 0, 80, 360);
      }
      g.fillStyle = 'rgba(0,0,0,.75)';
      g.fillRect(((t * 240) % 760) - 70, 150, 140, 64);
      g.fillStyle = '#f6fffb';
      g.font = 'bold 34px monospace';
      g.fillText(label + ' ' + t.toFixed(1), 34, 62);
      if (t < 3.2) requestAnimationFrame(draw); else res();
    };
    draw();
  });
  rec.stop();
  await stopped;
  const blob = new Blob(chunks, { type: 'video/webm' });
  const file = new File([blob], label + '.webm', { type: 'video/webm' });
  __demo.loadLocalVideo(file, id);
  return file.name;
}, { id, hue, label });

await makeAndBind('cam-02', 0, '彩条A');
await makeAndBind('cam-04', 180, '彩条B');
await page.evaluate(() => __demo.selectChannel('cam-02', false));

await new Promise((r) => setTimeout(r, 2400));
const afterOne = await readState();

// 四路同时投影 + 回到全景视角
await page.evaluate(() => {
  for (const ch of __demo.channels) __demo.toggleProjChannel(ch.id, true);
  __demo.setPose(__demo.viewer, new __demo.THREE.Vector3(45, 30, 50), new __demo.THREE.Vector3(0, 6.5, -6));
});
await new Promise((r) => setTimeout(r, 3200));
await page.screenshot({ path: out });

// 从 CAM-02 投影机方向看牌楼正面：确认投上去的就是那一路的自定义画面
await page.evaluate(() => {
  const ch = __demo.channels.find((c) => c.id === 'cam-02');
  const dir = ch.target.clone().sub(ch.pos).normalize();
  const p = ch.pos.clone().addScaledVector(dir, -7).add(new __demo.THREE.Vector3(0, 0.8, 0));
  __demo.setPose(__demo.viewer, p, ch.target);
});
await new Promise((r) => setTimeout(r, 3000));
await page.screenshot({ path: out.replace(/\.png$/, '-牌楼正面.png') });

// 连续换源竞态：同一路连选两个文件，最终应保留后一个的名字
const race = await page.evaluate(async () => {
  const v = __demo.channelVideos.get('cam-02');
  const blob = await (await fetch(v.src)).blob();
  __demo.loadLocalVideo(new File([blob], '先选.webm', { type: 'video/webm' }), 'cam-03');
  __demo.loadLocalVideo(new File([blob], '后选.webm', { type: 'video/webm' }), 'cam-03');
  await new Promise((r) => setTimeout(r, 1800));
  return {
    name: __demo.channelSources.get('cam-03')?.name,
    isBlob: __demo.channelVideos.get('cam-03').src.startsWith('blob:'),
  };
});
console.log('--- 连续换源竞态 ---');
console.log(JSON.stringify(race, null, 2));

// 再单独验证「全部还原」
const restored = await page.evaluate(() => {
  __demo.resetAllVideos();
  return {
    custom: [...__demo.channelSources.keys()],
    srcs: Object.fromEntries([...__demo.channelVideos].map(([id, v]) => [id, v.src.slice(-24)])),
  };
});
await new Promise((r) => setTimeout(r, 900));
const afterReset = await readState();
const errs = logs.filter((l) => l.startsWith('[pageerror]') || l.startsWith('[error]'));

console.log('--- 初始 ---');
console.log(JSON.stringify(before, null, 2));
console.log('--- 仅 CAM-02 自定义后 ---');
console.log(JSON.stringify(afterOne, null, 2));
console.log('--- resetAllVideos() ---');
console.log(JSON.stringify(restored, null, 2));
console.log('--- 全部还原后 ---');
console.log(JSON.stringify(afterReset, null, 2));
console.log('--- 错误 ---');
console.log(errs.length ? errs.join('\n') : '无');

await browser.close();
