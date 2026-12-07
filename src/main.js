/**
 * 古建街区 · 三维实景融合（演示场景，建筑为程序化生成）
 * Cesium（地理场景 / 相机） + three.js（3DGS + Mesh + 视频投影）
 */
import * as THREE from 'three';
import { createViewer, syncCamera, flyToPose, setPose } from './cesium.js';
import { ecefHeightAboveOrigin } from './geo.js';
import { buildSite, updatePeople } from './scene/site.js';
import { SplatField, makeLionSplats, makeTreeSplats } from './scene/splats.js';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { createChannels, updateChannelMatrices, buildChannelLayer } from './scene/channels.js';
import { SyntheticFeed } from './scene/feed.js';
import { Compositor } from './render/composite.js';
import { SplatDepth } from './render/splatDepth.js';
import { ProjectionShadow, SHADOW_LAYER } from './render/projectionShadow.js';
import { createUI } from './ui.js';
import { envTexture } from './textures.js';

const Cesium = window.Cesium;
const overlay = document.getElementById('overlay');
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));

/* =========================================================== 通道定义 */
const channels = createChannels();

/* =============================================================== UI */
const ui = createUI({
  channels,
  onChannel: (id, fromScene) => selectChannel(id, fromScene),
  onView: (k) => flyToView(k),
  onLayer: (key, on) => setLayer(key, on),
  onOpacity: (v) => { opacity = v; },
  onDepth: (on) => {
    depthOn = on;
    ui.toast(on ? '深度融合开启：按场景深度重建空间点，贴合表面' : '深度融合关闭：退化为屏幕空间叠加');
  },
  onScale: (v) => { lion.setScale(v); tree.setScale(v); },
  onFly: () => selectChannel(selected.id, false),
  onProjection: (on) => { videoOn = on; },
  onLocalVideo: (file) => loadLocalVideo(file),
  onResetVideo: () => resetVideo(),
  onFeedClick: (nx, ny) => handleFeedClick(nx, ny),
});

ui.setLoader(0.04, '初始化地理场景 / Cesium');
await wait();

/* =========================================================== 基础环境 */
const viewer = createViewer(document.getElementById('cesium'));

const renderer = new THREE.WebGLRenderer({
  canvas: overlay,
  alpha: true,
  premultipliedAlpha: true,
  antialias: false,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.autoClear = false;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xaab4a2, 90, 480);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 12000);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromEquirectangular(envTexture()).texture;
scene.environmentIntensity = 0.34;

const hemi = new THREE.HemisphereLight(0xd2e6f4, 0x44432f, 0.62);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xffd9a8, 3.6);
sun.position.set(72, 96, 58);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -120;
sun.shadow.camera.right = 120;
sun.shadow.camera.top = 120;
sun.shadow.camera.bottom = -120;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 420;
sun.shadow.bias = -0.0008;
sun.shadow.normalBias = 0.04;
sun.shadow.camera.updateProjectionMatrix();
scene.add(sun);
scene.add(sun.target);

const fill = new THREE.DirectionalLight(0xbfd0e0, 0.5);
fill.position.set(-80, 40, -60);
scene.add(fill);

/* =============================================================== 场景 */
ui.setLoader(0.12, '构建 Mesh 建筑群 / 地面');
await wait();

const site = buildSite();
scene.add(site.root);
// layer 2 = 参与「投影机方向遮挡」的物体（与图层显隐用的 0/1 互不影响）
site.root.traverse((o) => { if (o.isMesh) o.layers.enable(SHADOW_LAYER); });

/* ------------------------------------------------------- Spark 3DGS */
// World Labs 的 3DGS 渲染库：EWA 投影 + 全局深度排序 + 每点椭球，
// 比手写点精灵质量高一个档次；depthWrite 打开后与 Mesh、视频投影共享同一深度缓冲。
const USE_SPARK = true;
const spark = USE_SPARK ? new SparkRenderer({
  renderer,
  depthTest: true,
  // Spark 最终是“全屏合成”的 quad，写深度只会在整片区域留下 quad 自身的 z，
  // 反而污染主深度缓冲；点云表面深度改由 SplatDepth 单独出图（见下）
  depthWrite: false,
  maxStdDev: 2.15,
  minAlpha: 0.015,
  sortRadial: true,
  minSortIntervalMs: 120,
  preUpdate: true,
}) : null;
if (spark) { spark.name = 'spark'; scene.add(spark); }

/* ---------------------------------------------------------------- 3DGS */
ui.setLoader(0.26, '加载 3DGS 实景模型（2c11a903.ply）');
await wait();

const splatGroup = new THREE.Group();
scene.add(splatGroup);

const GS_BASE = 0.82;
let lion;
if (USE_SPARK) try {
  let done;
  const loaded = new Promise((res) => (done = res));
  const mesh = new SplatMesh({
    url: './assets/model.splat',
    onLoad: () => done(),
  });
  await Promise.race([
    loaded,
    new Promise((_, rej) => setTimeout(() => rej(new Error('3DGS 加载超时')), 150000)),
  ]);
  mesh.position.set(-11.5, 0.04, 8);
  mesh.rotation.y = 0;
  mesh.scale.setScalar(GS_BASE);
  splatGroup.add(mesh);

  // 对外保持与自研 SplatField 一致的最小接口，避免改动其它模块
  lion = {
    mesh,
    points: mesh,
    get count() { return mesh.numSplats || 0; },
    setScale(mul) { mesh.scale.setScalar(GS_BASE * mul); },
    sort() {},
    updateUniforms() {},
  };
} catch (err) {
  console.warn('Spark 3DGS 加载失败，回退自研点云：', err);
}
if (!USE_SPARK || !lion) {
  let native;
  try {
    native = await SplatField.fromBinary('./assets/gauss.bin', { name: 'ply-2c11a903', sizeMul: 1 });
  } catch (err) {
    console.warn('真实 3DGS 加载失败，回退示例点云：', err);
    native = new SplatField('lion', makeLionSplats(42000, 20251206), { baseScale: 1 });
  }
  native.points.position.set(-11.5, 0.04, 8);
  native.points.scale.setScalar(0.82);
  splatGroup.add(native.points);
  lion = native;
}

/* --------------------------------------- 3DGS 深度代理（投影遮挡用） */
// 后台加载，不阻塞首屏；就绪前投影回落到几何深度（不影响其它功能）。
// 延后到首屏渲染之后再拉：单线程静态服务器上，9.8MB 的代理会和视频抢带宽，
// 抢在前面会让监控面板先黑屏几秒。
let splatDepth = null;
if (lion && lion.mesh) {
  const startDepthProxy = () => {
    SplatDepth.load('./assets/depth.bin')
      .then((sd) => { sd.points.layers.enable(SHADOW_LAYER); splatDepth = sd; })
      .catch((err) => console.warn('3DGS 深度代理不可用：', err));
  };
  if (document.readyState === 'complete') setTimeout(startDepthProxy, 1200);
  else window.addEventListener('load', () => setTimeout(startDepthProxy, 1200), { once: true });
}

ui.setLoader(0.56, '重建 3DGS 古槐点云');
await wait();

const treeData = makeTreeSplats(26000, 9);
const tree = new SplatField('tree', treeData, { baseScale: 1 });
tree.points.position.set(-15.5, 0, -3);
tree.points.layers.enable(SHADOW_LAYER);
splatGroup.add(tree.points);

/* ------------------------------------------------------------- 通道 */
ui.setLoader(0.7, '接入监控通道 / 生成实时画面');
await wait();

const layer = buildChannelLayer(channels);
scene.add(layer.group);

// 真实监控视频（32fd0bd5...raw.mp4）
const videoEl = document.createElement('video');
videoEl.src = './assets/video.mp4';
videoEl.muted = true;
videoEl.loop = true;
videoEl.playsInline = true;
videoEl.setAttribute('playsinline', '');
videoEl.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none;';
document.body.appendChild(videoEl);
videoEl.play().catch(() => {});

/* ------------------------------------------- 本地视频源切换 */
// 所有通道共用同一个 videoEl：换源后画面面板与三维投影同步更新。
// ObjectURL 只在浏览器本地引用文件，不上传、不落盘。
const DEFAULT_VIDEO_SRC = './assets/video.mp4';
let currentObjectUrl = null;

function loadLocalVideo(file) {
  if (!file) return;
  if (file.type && !file.type.startsWith('video/')) {
    ui.toast('请选择视频文件（mp4 / webm / mov 等）');
    return;
  }
  const url = URL.createObjectURL(file);
  const prev = currentObjectUrl;
  currentObjectUrl = url;
  videoEl.src = url;
  videoEl.load();
  videoEl.play().catch(() => {});
  // 释放上一次的 ObjectURL，避免大文件占用的内存无法回收
  if (prev) URL.revokeObjectURL(prev);

  const resetMeta = () => {
    const w = videoEl.videoWidth, h = videoEl.videoHeight;
    ui.setVideoSource(file.name, w && h ? `${w}×${h} · 本地文件 · ${file.name}` : `本地文件 · ${file.name}`);
  };
  videoEl.addEventListener('loadedmetadata', resetMeta, { once: true });
  // 若浏览器解码失败（格式不受支持），给明确提示而不是黑屏
  videoEl.addEventListener('error', () => {
    ui.toast('无法解码该视频，请换用 H.264/MP4 等常见格式', 3200);
    resetVideo();
  }, { once: true });
  ui.setVideoSource(file.name, `本地文件 · ${file.name}`);
  ui.toast(`已接入本地视频：${file.name}`);
}

function resetVideo() {
  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = null;
  }
  videoEl.src = DEFAULT_VIDEO_SRC;
  videoEl.load();
  videoEl.play().catch(() => {});
  ui.setVideoSource(null);
  ui.toast('已恢复默认演示视频');
}

const feeds = new Map();
for (const ch of channels) {
  const f = new SyntheticFeed(ch, { proxies: site.proxies, people: site.people, blobs: site.blobs });
  f.setVideo(videoEl);
  feeds.set(ch.id, f);
}

/* ------------------------------------------------------------ 选中标记 */
const marker = new THREE.Group();
{
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.3, 0.44, 32),
    new THREE.MeshBasicMaterial({ color: 0x57e3cd, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthTest: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  const ring2 = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.67, 40),
    new THREE.MeshBasicMaterial({ color: 0x57e3cd, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthTest: false })
  );
  ring2.rotation.x = -Math.PI / 2;
  ring2.position.y = 0.06;
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 2.4, 6),
    new THREE.MeshBasicMaterial({ color: 0x57e3cd, transparent: true, opacity: 0.45, depthTest: false })
  );
  beam.position.y = 1.2;
  marker.add(ring, ring2, beam);
  marker.userData.ring2 = ring2;
  marker.visible = false;
  marker.traverse((o) => o.layers.set(1));
  scene.add(marker);
}

const compositor = new Compositor(renderer);
const projectionShadow = new ProjectionShadow(1024);

/* ============================================================ 状态 */
let selected = channels[0];
let opacity = 0.5;
let depthOn = true;
let videoOn = true;

/* =========================================================== 视角 */
const VIEWS = {
  overview: { pos: new THREE.Vector3(45, 30, 50), target: new THREE.Vector3(0, 6.5, -6) },
  tower: { pos: new THREE.Vector3(22, 9.0, 10), target: new THREE.Vector3(0, 7.2, -8) },
  gate: { pos: new THREE.Vector3(2, 7.4, 13), target: new THREE.Vector3(0, 4.4, 27) },
  lion: { pos: new THREE.Vector3(-6.9, 1.85, 12.4), target: new THREE.Vector3(-11.2, 1.6, 8) },
  top: { pos: new THREE.Vector3(0.5, 92, 20), target: new THREE.Vector3(0, 0, -6) },
  street: { pos: new THREE.Vector3(-15, 1.75, 15), target: new THREE.Vector3(0, 6.6, -8) },
};

function flyToView(key) {
  const v = VIEWS[key];
  if (!v) return;
  flyToPose(viewer, v.pos, v.target, { duration: 1.6 });
}

/* =========================================================== 交互逻辑 */
function selectChannel(id, fromScene = false) {
  const ch = channels.find((c) => c.id === id);
  if (!ch) return;
  selected = ch;
  layer.select(id);
  ui.setActiveChannel(ch);
  if (!fromScene) {
    const dir = ch.target.clone().sub(ch.pos).normalize();
    const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
    // 侧后方观察：避免相机立杆挡住视线
    const pos = ch.pos.clone()
      .addScaledVector(dir, -6.2)
      .addScaledVector(right, 2.4)
      .add(new THREE.Vector3(0, 1.9, 0));
    flyToPose(viewer, pos, ch.target, { duration: 1.8 });
    ui.toast(`已定位至 ${ch.name} · 视锥已展开`);
  }
}

function setLayer(key, on) {
  if (key === 'mesh') site.meshGroup.visible = on;
  if (key === 'splats') splatGroup.visible = on;
  if (key === 'video') { videoOn = on; ui.setProjectionState(on); }
  if (key === 'frustum') layer.frustumGroup.visible = on;
  if (key === 'icon') layer.iconGroup.visible = on;
  if (key === 'people') site.peopleGroup.visible = on;
}

function projectToChannel(p, ch) {
  const v = p.clone().project(ch.camera);
  return {
    x: v.x * 0.5 + 0.5,
    y: -v.y * 0.5 + 0.5,
    inside: Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1,
  };
}

const _ray = new THREE.Raycaster();
const _n = new THREE.Vector3();

const _fwd = new THREE.Vector3();
function coveringCamera(point) {
  let best = null;
  let bestScore = Infinity;
  for (const ch of channels) {
    const pr = projectToChannel(point, ch);
    if (!pr.inside) continue;
    const dir = point.clone().sub(ch.camera.position);
    const dist = dir.length();
    if (dist < 1.2 || dist > (ch.far || 100)) continue;
    dir.normalize();
    // 遮挡检测：相机到该点之间不应有别的实体
    _ray.set(ch.camera.position, dir);
    _ray.far = dist - 0.35;
    if (_ray.intersectObjects(site.meshGroup.children, true).length) continue;
    // 打分：视线越接近相机主光轴、距离越近越优
    ch.camera.getWorldDirection(_fwd);
    const angle = Math.acos(Math.min(1, Math.max(-1, _fwd.dot(dir))));
    const score = angle * 12 + dist * 0.02;
    if (score < bestScore) { bestScore = score; best = ch; }
  }
  return best;
}

function placeMarker(p) {
  marker.position.copy(p);
  marker.visible = true;
}

function handleScenePick(clientX, clientY) {
  const rect = viewer.canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );
  _ray.setFromCamera(ndc, camera);

  const iconHits = _ray.intersectObjects(layer.iconGroup.children, false);
  if (iconHits.length) {
    const id = iconHits[0].object.userData.channelId;
    selectChannel(id, true);
    ui.toast(`视频面板已切换至 ${channels.find((c) => c.id === id).name}`);
    return;
  }

  const hits = _ray.intersectObjects([site.plaza, ...site.meshGroup.children], true);
  if (!hits.length) return;
  const p = hits[0].point.clone();
  if (hits[0].face) {
    _n.copy(hits[0].face.normal).transformDirection(hits[0].object.matrixWorld);
    p.addScaledVector(_n, 0.03);
  }
  placeMarker(p);

  const ch = coveringCamera(p);
  if (ch) {
    selectChannel(ch.id, true);
    const pr = projectToChannel(p, ch);
    ui.setReticle(pr.x, pr.y);
    ui.toast(`${ch.short} 覆盖该表面 · 视频面板已切换`);
  } else {
    ui.toast('该表面不在任何相机视锥内');
  }
}

function groundHit(ray) {
  const o = ray.ray.origin, d = ray.ray.direction;
  if (Math.abs(d.y) < 1e-4) return null;
  const t = -o.y / d.y;
  if (t < 0) return null;
  return o.clone().addScaledVector(d, t);
}

function handleFeedClick(nx, ny) {
  const feed = feeds.get(selected.id);
  if (!feed) return;
  const ray = feed.rayFromPixel(nx, ny);
  const hits = ray.intersectObjects([site.plaza, ...site.meshGroup.children], true);
  const p = hits.length ? hits[0].point.clone() : groundHit(ray);
  if (!p) {
    ui.toast('该像素方向上没有可定位表面');
    return;
  }
  placeMarker(p);
  const ch = selected;
  const d = p.distanceTo(ch.camera.position);
  const dir = p.clone().sub(ch.camera.position).normalize();
  const back = Math.min(24, Math.max(9, d * 0.85));
  const pos = p.clone().addScaledVector(dir, -back).add(new THREE.Vector3(0, 5.5, 0));
  flyToPose(viewer, pos, p, { duration: 1.5 });
  ui.toast(`已定位至画面空间点 · E${p.x.toFixed(1)} S${p.z.toFixed(1)} m`);
}

/* ---------------------------------------------------------- 事件绑定 */
let downInfo = null;
viewer.canvas.addEventListener('pointerdown', (e) => {
  downInfo = { x: e.clientX, y: e.clientY, t: performance.now(), button: e.button };
});
window.addEventListener('pointerup', (e) => {
  const info = downInfo;
  downInfo = null;
  if (!info || info.button !== 0) return;
  if (Math.hypot(e.clientX - info.x, e.clientY - info.y) > 6) return;
  if (performance.now() - info.t > 600) return;
  handleScenePick(e.clientX, e.clientY);
});

/* ============================================================ 尺寸 */
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  viewer.resize();
}
window.addEventListener('resize', resize);
resize();

layer.select(selected.id);
ui.setActiveChannel(selected);
ui.setProjectionState(true);
const ovBtn = document.querySelector('#viewGrid button[data-view="overview"]');
if (ovBtn) ovBtn.classList.add('on');

/* ============================================================ 主循环 */
const dbSize = new THREE.Vector2();
let last = performance.now();
let t = 0;
let frames = 0;
let fpsTimer = 0;
let fps = 0;
let thumbTimer = 0;
let lastCamKey = -1e9;
let sortTick = 0;

setPose(viewer, VIEWS.overview.pos, VIEWS.overview.target);
ui.setLoader(0.92, '预热渲染管线');
await wait(40);

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  t += dt;

  updatePeople(site.people, dt);
  marker.userData.ring2.scale.setScalar(1 + Math.sin(t * 3) * 0.06);

  viewer.render();
  syncCamera(viewer, camera);
  updateChannelMatrices(channels);
  layer.update(t, camera);

  let previewFeed = null;
  for (const ch of channels) {
    const feed = feeds.get(ch.id);
    feed.draw(now);
    if (ch.id === selected.id) previewFeed = feed;
  }

  renderer.getDrawingBufferSize(dbSize);
  compositor.setSize(dbSize.x, dbSize.y);
  // 相机位姿变化时才重排高斯点（深度排序）
  const camKey = camera.position.x + camera.position.y * 3.1 + camera.position.z * 7.7
    + camera.quaternion.x * 13.3 + camera.quaternion.y * 17.1 + camera.quaternion.z * 23.7;
  const moved = Math.abs(camKey - lastCamKey) > 0.02;
  if (moved) lastCamKey = camKey;
  sortTick++;
  const doSort = moved && (sortTick % 2 === 0);
  lion.sort(camera, doSort);
  tree.sort(camera, doSort);
  lion.updateUniforms(camera, dbSize.y);
  tree.updateUniforms(camera, dbSize.y);

  compositor.setProjection(selected, videoOn ? opacity : 0, depthOn, 62, t);
  compositor.setVideo(previewFeed ? previewFeed.texture : null, videoOn);

  // 点云表面深度预渲染：让视频投影贴在 3DGS 模型上，而不是穿到它背后
  const splatDepthOn = !!splatDepth && splatGroup.visible;
  if (splatDepthOn) {
    splatDepth.setSize(dbSize.x, dbSize.y);
    splatDepth.render(renderer, camera, lion.mesh);
  }
  compositor.setSplatDepth(splatDepth ? splatDepth.depthTexture : null, splatDepthOn);

  // 投影机视角深度图：让 3DGS / 建筑挡住投向它们背后的光
  const shadowOn = videoOn && depthOn;
  if (shadowOn) projectionShadow.render(renderer, scene, selected.camera, splatDepthOn ? splatDepth : null);
  compositor.setProjectionShadow(projectionShadow.depthTexture, shadowOn);
  compositor.setProjClip(selected.camera.near, selected.camera.far);

  compositor.renderWorld(scene, camera);
  compositor.composite(camera);
  compositor.renderOverlay(scene, camera);

  if (previewFeed) ui.drawFeed(previewFeed);
  if (now - thumbTimer > 140) {
    thumbTimer = now;
    for (const ch of channels) {
      if (ch.id === selected.id) continue;
      ui.drawThumb(ch.id, feeds.get(ch.id));
    }
  }

  frames++;
  if (now - fpsTimer > 600) {
    fps = Math.round((frames * 1000) / (now - fpsTimer));
    frames = 0;
    fpsTimer = now;
    ui.setStats({
      fps,
      gauss: lion.count + tree.count,
      view: `视高 ${Math.round(ecefHeightAboveOrigin(viewer.camera.positionWC))} m`,
    });
  }

  requestAnimationFrame(frame);
}

ui.finishLoading();
requestAnimationFrame(frame);

window.__demo = { viewer, scene, camera, channels, lion, tree, site, selectChannel, flyToView, flyToPose, splatDepth,compositor, feeds, layer, ui, sun, renderer, THREE, spark, marker, splatGroup, projectionShadow, pick: handleScenePick, ray: _ray, getSplatDepth: () => splatDepth };
