/**
 * 配置层与 3DGS 深度代理自生成的回归探针。
 * 1. 模型/视频/通道位姿全部来自 SCENE
 * 2. 深度代理由 .splat 自动抽样（不再依赖 assets/depth.bin）
 * 3. 深度代理进入 SHADOW_LAYER，投影贴合点云
 */
import puppeteer from 'puppeteer-core';

const url = process.argv[2] || 'http://127.0.0.1:8899/index.html';
const out = process.argv[3] || 'screenshots/12-配置层-3DGS投影贴合.png';

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1600, height: 900, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
try {
  await page.waitForFunction('window.__demo !== undefined', { timeout: 45000 });
} catch (e) {
  console.log('__demo 未就绪，控制台日志：');
  console.log(logs.join('\n'));
  await browser.close();
  process.exit(1);
}

// 深度代理是首屏之后 1.2s 才开始的，59MB 抽样读要一点时间
let depthOk = true;
try {
  await page.waitForFunction('window.__demo.splatDepth !== null', { timeout: 90000 });
} catch { depthOk = false; }

await new Promise((r) => setTimeout(r, 2500));

const state = await page.evaluate(() => {
  const d = __demo;
  const sd = d.splatDepth;
  return {
    scene: {
      splatUrl: d.SCENE.splats.url,
      splatPos: d.SCENE.splats.position,
      splatScale: d.SCENE.splats.scale,
      depthMode: d.SCENE.splats.depth,
      video: d.SCENE.video.defaultSrc,
      meshes: d.SCENE.meshes.length,
    },
    mesh: { pos: d.lion.mesh.position.toArray(), scale: d.lion.mesh.scale.x },
    gsMarkXZ: [d.site.anchors.lion.x, d.site.anchors.lion.z],
    depth: sd ? {
      count: sd.count,
      shadowLayer: !!(sd.points.layers.mask & 4),
      first: [sd.points.geometry.attributes.position.getX(0), sd.points.geometry.attributes.position.getY(0), sd.points.geometry.attributes.position.getZ(0)],
    } : null,
    ext: d.externalMeshes.map((m) => ({ name: m.group.name, visible: m.group.visible })),
    videoSrc: d.channelVideos.get('cam-01').src,
    channels: d.channels.map((c) => [c.id, c.pos.toArray()]),
  };
});

// 3DGS 正面视角（与左侧「3DGS」预设一致），看投影是否贴在点云上
await page.evaluate(() => {
  __demo.selectChannel('cam-03', false);
  __demo.setPose(__demo.viewer,
    new __demo.THREE.Vector3(-6.9, 1.85, 12.4),
    new __demo.THREE.Vector3(-11.2, 1.6, 8));
});
await new Promise((r) => setTimeout(r, 3000));
await page.screenshot({ path: out });

const errs = logs.filter((l) => l.startsWith('[pageerror]') || l.startsWith('[error]'));
console.log('depthReady:', depthOk);
console.log(JSON.stringify(state, null, 2));
console.log('--- errors ---');
console.log(errs.length ? errs.join('\n') : '无');
console.log('--- info/console 尾部 ---');
console.log(logs.filter((l) => /深度代理|外部模型|3DGS/.test(l)).join('\n') || '(none)');

await browser.close();
