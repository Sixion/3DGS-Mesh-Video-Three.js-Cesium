/**
 * 接入示例 —— 「别人的 Cesium 项目」怎么用这套插件
 *
 * 前提：项目里已经有 `window.Cesium` 和一个 Cesium.Viewer（这里用原生 Viewer，
 * 控件、影像、地形都是 Cesium 自己的，一行没改）。
 * 需要补的只有三件事：装 three/spark 依赖、给一个 ENU 原点、挂 Overlay。
 *
 * 换成你自己的项目时，把 CONFIG（examples/scene.json）换成你们的配置即可：
 * 加模型就往 meshes 里加一项，换机位就改 projectors 里的 pos/target。
 */
import * as THREE from 'three';
import { Overlay, buildScene } from '../src/plugin/index.js';

const Cesium = window.Cesium;
const $ = (s) => document.querySelector(s);

/* ---------------------------------------------------------- 宿主自己的 viewer */
const viewer = new Cesium.Viewer('cesiumContainer', {
  // 用 Cesium 自带的本地世界底图（离线可用，不需要 ion token）
  baseLayer: Cesium.ImageryLayer.fromProviderAsync(
    Cesium.TileMapServiceImageryProvider.fromUrl('../vendor/cesium/Assets/Textures/NaturalEarthII')
  ),
  baseLayerPicker: false,
  geocoder: false,
  animation: false,
  timeline: false,
  infoBox: false,
  selectionIndicator: false,
  // navigationHelpButton 保持默认开启：证明这就是一个普通 Cesium 项目
});

/* ---------------------------------------------------------------- 配置 */
const CONFIG = await (await fetch('./scene.json')).json();

/* -------------------------------------------------------------- 挂插件 */
const overlay = new Overlay({
  viewer,
  origin: CONFIG.origin,      // ENU 原点（经纬度）
  far: 800,                   // 收紧 far 换深度精度
  maxFps: 60,
  // 宿主可以整套替换灯光；这里只改太阳位置，其余用默认值
  lights: { sun: { position: [60, 92, 44] } },
  // 默认 drive:'postRender' —— 寄生在 Cesium 自己的渲染循环上，不改宿主的节奏
});

const built = await buildScene(overlay, CONFIG.scene);

/* -------------------------------------------------- 宿主自己造内容：承影面 */
// 插件只管「叠层 + 相机 + 投影」，场景里放什么由宿主决定。
// 这里铺一块带网格的地面，投影贴上去时畸变一眼就能看出来（投影标定常用这种面）。
function makeGridGround(size = 90) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#4b4a45';
  g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(200, 205, 195, .35)';
  g.lineWidth = 2;
  for (let i = 0; i <= 8; i++) {
    const p = (i / 8) * S;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, S); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(S, p); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 8;

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0, side: THREE.DoubleSide })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  overlay.scene.add(mesh);
  overlay.markOccluder(mesh);   // 参与投影遮挡
  overlay.addPickable(mesh);    // 可被拾取
  return mesh;
}
const ground = makeGridGround(CONFIG.groundSize || 90);

/* 相机：直接用一个 three 空间位姿，和插件坐标同一套 ENU */
if (CONFIG.camera) overlay.setPose(CONFIG.camera.pos, CONFIG.camera.target);

/* ------------------------------------------------------------ 宿主 UI */
$('#tg-prj').addEventListener('change', (e) => overlay.setProjectionEnabled(e.target.checked));
$('#tg-depth').addEventListener('change', (e) => overlay.setDepthOcclusion(e.target.checked));
$('#tg-gs').addEventListener('change', (e) => {
  for (const s of built.splats) s.visible = e.target.checked;
});
$('#tg-mesh').addEventListener('change', (e) => {
  for (const m of built.meshes) m.group.visible = e.target.checked;
});

let camIdx = 0;
$('#btn-cam').addEventListener('click', () => {
  if (!built.projectors.length) return;
  camIdx = (camIdx + 1) % built.projectors.length;
  const p = built.projectors[camIdx];
  overlay.selectProjector(p.id);
  overlay.flyToPose(p.pos, p.target, { duration: 1.2 });
});
$('#btn-home').addEventListener('click', () => {
  if (CONFIG.camera) overlay.flyToPose(CONFIG.camera.pos, CONFIG.camera.target, { duration: 1.2 });
});

/* 状态栏：插件把自己的 FPS / 视高直接读出来就行 */
setInterval(() => {
  const gauss = built.splats.reduce((n, s) => n + s.count, 0);
  $('#stat').textContent =
    `${overlay.fps} FPS · 视高 ${Math.round(overlay.viewHeight())} m · ${gauss.toLocaleString()} 高斯点 · `
    + `${built.projectors.length} 路投影`;
}, 700);

/* 宿主自己的拾取：插件把射线和投影机的投影关系都暴露出来了 */
viewer.canvas.addEventListener('dblclick', (e) => {
  const hit = overlay.pick(e.clientX, e.clientY);
  if (hit && hit.type === 'projector') {
    overlay.flyToPose(hit.projector.pos, hit.projector.target, { duration: 1.2 });
  } else if (hit && hit.type === 'surface') {
    // 双击表面 → 飞到该点外侧俯视
    const p = hit.point;
    overlay.flyToPose([p.x + 22, p.y + 14, p.z + 22], p, { duration: 1.2 });
  }
});

window.__host = { viewer, overlay, built, ground, THREE, Cesium };
console.info('[示例] 已接入：', built);
