/**
 * 古建街区 · 三维实景融合（演示场景，建筑为程序化生成）
 * Cesium（地理场景 / 相机） + three.js（3DGS + Mesh + 视频投影）
 */
import * as THREE from 'three';
import { createViewer, syncCamera, flyToPose, setPose, applyImagery } from './cesium.js';
import { ecefHeightAboveOrigin } from './geo.js';
import { buildSite, updatePeople } from './scene/site.js';
import { loadExternalMesh } from './scene/loadMesh.js';
import { SplatField, makeLionSplats, makeTreeSplats } from './scene/splats.js';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { createChannels, updateChannelMatrices, buildChannelLayer } from './scene/channels.js';
import { SyntheticFeed } from './scene/feed.js';
import { Compositor } from './render/composite.js';
import { SplatDepth } from './render/splatDepth.js';
import { ProjectionShadow, SHADOW_LAYER } from './render/projectionShadow.js';
import { createUI } from './ui.js';
import { envTexture } from './textures.js';
import { SCENE } from './config/scene.js';

const Cesium = window.Cesium;
const overlay = document.getElementById('overlay');
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));

/* =========================================================== 通道定义 */
const channels = createChannels();

/* =============================================================== UI */
const ui = createUI({
  channels,
  onChannel: (id, fromScene) => selectChannel(id, fromScene),
  onChannelProj: (id, on) => toggleProjChannel(id, on),
  onProjAll: () => {
    for (const ch of channels) addProjChannel(ch.id, false);
    ui.refreshProjState(projSet);
    ui.setProjCount(projSet.size, selected.short);
    ui.toast(`已开启全部 ${projSet.size} 路同时投影`);
  },
  onProjOne: () => {
    setOnlyProjChannel(selected.id);
    ui.toast(`仅保留 ${selected.short} 一路投影`);
  },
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
  onLocalVideo: (file, id) => loadLocalVideo(file, id),
  onResetVideo: (id) => resetChannelVideo(id),
  onResetAllVideos: () => resetAllVideos(),
  onDragMode: (on) => setDragMode(on),
  onFeedClick: (nx, ny) => handleFeedClick(nx, ny),
});

ui.setLoader(0.04, '初始化地理场景 / Cesium');
await wait();

/* =========================================================== 基础环境 */
const viewer = createViewer(document.getElementById('cesium'));

/* 影像底图：只铺影像、不加地形高程，地面仍是 y=0 的平面。
   缺 key 时保持纯色地面，不影响任何三维链路。 */
const imagery = applyImagery(viewer, SCENE.imagery);
if (imagery.ok) {
  console.info(`[影像底图] ${imagery.source} · ${imagery.layers.length} 层`);
  const credit = document.getElementById('basemapCredit');
  if (credit) credit.hidden = false;
} else if (SCENE.imagery.provider !== 'none') {
  const tgBasemap = document.getElementById('tg-basemap');
  if (tgBasemap) {
    tgBasemap.checked = false;
    tgBasemap.disabled = true;
    const lbl = tgBasemap.closest('label');
    if (lbl) lbl.title = `底图未启用：${imagery.reason}（在 src/config/scene.js 填 tk，或地址栏加 ?tk=）`;
  }
  ui.toast(`底图未启用：${imagery.reason}`, 3600);
}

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

const site = buildSite({
  // 3DGS 落位来自配置，场地里的采集范围框 / 锚点 / 监控画面代理团跟着走
  gsPos: new THREE.Vector3(...SCENE.splats.position),
  treeAt: new THREE.Vector3(...SCENE.tree.position),
});
scene.add(site.root);
// layer 2 = 参与「投影机方向遮挡」的物体（与图层显隐用的 0/1 互不影响）
site.root.traverse((o) => { if (o.isMesh) o.layers.enable(SHADOW_LAYER); });

/* ------------------------------------------- 外部 Mesh 模型（可多个） */
// 模型清单在 src/config/scene.js 的 meshes 数组里：加一项就能多接一个模型。
// 每个模型自动按 targetHeight 归一化（底部落地 + 水平居中），换模型不用手调
// scale / position.y。注意：外部模型必须走 three 的 GLTFLoader（不能用 Cesium
// 的 Model），否则拿不到深度缓冲与投影机阴影图，投影会错位/穿模，详见 loadMesh.js。
const externalMeshes = [];
let extMeshOn = true;

for (const cfg of SCENE.meshes) {
  if (!cfg.url) continue;
  loadExternalMesh(cfg.url, cfg)
    .then((m) => {
      m.group.name = cfg.id || `ext-${externalMeshes.length}`;
      m.group.userData.config = cfg;
      m.group.visible = extMeshOn && cfg.enabled !== false;
      // 独立于 site.meshGroup：这样「Mesh 建筑群」与「外部模型」可以分开开关对比
      scene.add(m.group);
      externalMeshes.push(m);
      console.info(`[外部模型] ${m.group.name} 已加载，原始尺寸`, m.size.toArray().map((v) => +v.toFixed(2)));
      ui.toast(`外部模型 ${m.group.name} 已加载`);
    })
    .catch((err) => {
      console.warn('[外部模型] 加载失败：', err.message);
      ui.toast('外部模型加载失败，已保持程序化建筑');
    });
}

/* ------------------------------------------------------- Spark 3DGS */
// World Labs 的 3DGS 渲染库：EWA 投影 + 全局深度排序 + 每点椭球，
// 比手写点精灵质量高一个档次；depthWrite 打开后与 Mesh、视频投影共享同一深度缓冲。
const SPLAT = SCENE.splats;
const USE_SPARK = SPLAT.renderer !== 'native';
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
ui.setLoader(0.26, '加载 3DGS 实景模型');
await wait();

const splatGroup = new THREE.Group();
scene.add(splatGroup);

let lion;
if (USE_SPARK) try {
  let done;
  const loaded = new Promise((res) => (done = res));
  const mesh = new SplatMesh({
    url: SPLAT.url,
    onLoad: () => done(),
  });
  await Promise.race([
    loaded,
    new Promise((_, rej) => setTimeout(() => rej(new Error('3DGS 加载超时')), 150000)),
  ]);
  mesh.position.set(...SPLAT.position);
  mesh.rotation.y = SPLAT.rotationY;
  mesh.scale.setScalar(SPLAT.scale);
  splatGroup.add(mesh);

  // 对外保持与自研 SplatField 一致的最小接口，避免改动其它模块
  lion = {
    mesh,
    points: mesh,
    get count() { return mesh.numSplats || 0; },
    setScale(mul) { mesh.scale.setScalar(SPLAT.scale * mul); },
    sort() {},
    updateUniforms() {},
  };
} catch (err) {
  console.warn('Spark 3DGS 加载失败，回退自研点云：', err);
}
if (!USE_SPARK || !lion) {
  let native;
  try {
    native = await SplatField.fromBinary(SPLAT.fallbackBin, { name: 'ply-fallback', sizeMul: 1 });
  } catch (err) {
    console.warn('真实 3DGS 加载失败，回退示例点云：', err);
    native = new SplatField('lion', makeLionSplats(42000, 20251206), { baseScale: 1 });
  }
  native.points.position.set(...SPLAT.position);
  native.points.scale.setScalar(SPLAT.scale);
  splatGroup.add(native.points);
  lion = native;
}

/* --------------------------------------- 3DGS 深度代理（投影遮挡用） */
// 后台加载，不阻塞首屏；就绪前投影回落到几何深度（不影响其它功能）。
// 延后到首屏渲染之后再拉，避免和视频抢带宽把监控面板拖成黑屏。
// depth: 'auto' 时直接从 .splat 抽样生成（与模型同源，不用再单独配 depth.bin），
// 只读文件前 1/stride 的字节（服务器支持 Range 时），见 SplatDepth.fromSplat。
let splatDepth = null;
if (lion && lion.mesh && SPLAT.depth) {
  const startDepthProxy = () => {
    const job = SPLAT.depth === 'auto'
      ? SplatDepth.fromSplat(SPLAT.url, { stride: SPLAT.depthStride })
      : SplatDepth.load(SPLAT.depth);
    job
      .then((sd) => {
        if (!sd) return;
        sd.points.layers.enable(SHADOW_LAYER);
        splatDepth = sd;
        console.info(`[3DGS 深度代理] ${sd.count} 点 · ${SPLAT.depth === 'auto' ? 'auto(1/' + SPLAT.depthStride + ')' : '离线文件'}`);
      })
      .catch((err) => console.warn('3DGS 深度代理不可用：', err.message));
  };
  if (document.readyState === 'complete') setTimeout(startDepthProxy, 1200);
  else window.addEventListener('load', () => setTimeout(startDepthProxy, 1200), { once: true });
}

ui.setLoader(0.56, '重建 3DGS 古槐点云');
await wait();

const treeData = makeTreeSplats(SCENE.tree.count, SCENE.tree.seed);
const tree = new SplatField('tree', treeData, { baseScale: 1 });
tree.points.position.set(...SCENE.tree.position);
tree.points.scale.setScalar(SCENE.tree.scale);
tree.points.layers.enable(SHADOW_LAYER);
splatGroup.add(tree.points);

/* ------------------------------------------------------------- 通道 */
ui.setLoader(0.7, '接入监控通道 / 生成实时画面');
await wait();

const layer = buildChannelLayer(channels);
scene.add(layer.group);

/* --------------------------------------------------------- 视频源 */
// 多路同时投影时每路需要一个独立的 <video>：共用同一个元素的话，
// 四路画面永远同步、看上去只像一路。这里按通道各建一个（默认同源，
// 但按序号错开播放时间点，画面内容因此不同）。
const DEFAULT_VIDEO_SRC = SCENE.video.defaultSrc;
const channelVideos = new Map();

function createChannelVideo(idx) {
  const v = document.createElement('video');
  v.src = DEFAULT_VIDEO_SRC;
  v.muted = true;
  v.loop = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.setAttribute('playsinline', '');
  v.dataset.idx = String(idx);
  v.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none;';
  document.body.appendChild(v);
  v.play().catch(() => {});
  return v;
}

/* ------------------------------------------- 本地视频源（每路独立） */
// ObjectURL 只在浏览器本地引用文件，不上传、不落盘。
// 每一路可以各挂一个文件：投影画面互不影响，也允许只有某几路换源。
const FULL_CROP = { x: 0, y: 0, w: 1, h: 1 };
const channelSources = new Map(); // id -> { url, name }
// 每次换源递增：旧源迟到的 loadedmetadata / error 回调据此作废，
// 避免连续快速换两次文件时被前一次的加载结果覆盖文件名。
const srcToken = new Map();

function bumpToken(id) {
  const t = (srcToken.get(id) || 0) + 1;
  srcToken.set(id, t);
  return t;
}

function applyChannelSrc(id, src) {
  const v = channelVideos.get(id);
  if (!v) return;
  v.src = src;
  v.load();
  v.play().catch(() => {});
}

function channelShort(id) {
  const ch = channels.find((c) => c.id === id);
  return ch ? ch.short : id;
}

function loadLocalVideo(file, id) {
  const chId = id || selected.id;
  const v = channelVideos.get(chId);
  if (!file || !v) return;
  if (file.type && !file.type.startsWith('video/')) {
    ui.toast('请选择视频文件（mp4 / webm / mov 等）');
    return;
  }

  const url = URL.createObjectURL(file);
  const prev = channelSources.get(chId);
  const token = bumpToken(chId);
  channelSources.set(chId, { url, name: file.name });
  applyChannelSrc(chId, url);
  // 只释放这一路自己的旧 ObjectURL，其它通道的自定义视频继续可用
  if (prev) URL.revokeObjectURL(prev.url);

  // 自定义视频按完整画幅铺满：默认视频才用取景窗口区分四路，
  // 用户自己准备的文件不该被裁掉一块。
  const feed = feeds.get(chId);
  if (feed) feed.crop = FULL_CROP;

  const stillCurrent = () => srcToken.get(chId) === token;
  const setMeta = () => {
    if (!stillCurrent()) return;
    const w = v.videoWidth;
    const h = v.videoHeight;
    ui.setChannelSource(chId, file.name, w && h ? `${w}×${h} · 本地文件 · ${file.name}` : `本地文件 · ${file.name}`);
  };
  v.addEventListener('loadedmetadata', setMeta, { once: true });
  // 若浏览器解码失败（格式不受支持），只回退这一路，并给明确提示而不是黑屏
  v.addEventListener('error', () => {
    if (!stillCurrent()) return;
    ui.toast(`${channelShort(chId)} 无法解码该视频，已回退默认源（请换用 H.264/MP4 等常见格式）`, 3600);
    resetChannelVideo(chId);
  }, { once: true });

  ui.setChannelSource(chId, file.name, `本地文件 · ${file.name}`);
  ui.toast(`已为 ${channelShort(chId)} 接入本地视频：${file.name}`);
}

/** 恢复某一路的默认演示视频 */
function resetChannelVideo(id) {
  const chId = id || selected.id;
  bumpToken(chId); // 该路正在加载中的自定义源回调作废
  const prev = channelSources.get(chId);
  if (prev) {
    URL.revokeObjectURL(prev.url);
    channelSources.delete(chId);
  }
  applyChannelSrc(chId, DEFAULT_VIDEO_SRC);
  const feed = feeds.get(chId);
  if (feed) feed.crop = feed.baseCrop; // 恢复该路原来的取景窗口
  ui.setChannelSource(chId, null);
  ui.toast(`${channelShort(chId)} 已恢复默认演示视频`);
}

/** 恢复全部通道的默认视频 */
function resetAllVideos() {
  let n = 0;
  for (const ch of channels) {
    if (!channelSources.has(ch.id)) continue;
    bumpToken(ch.id);
    const prev = channelSources.get(ch.id);
    if (prev) {
      URL.revokeObjectURL(prev.url);
      channelSources.delete(ch.id);
    }
    applyChannelSrc(ch.id, DEFAULT_VIDEO_SRC);
    const feed = feeds.get(ch.id);
    if (feed) feed.crop = feed.baseCrop;
    ui.setChannelSource(ch.id, null);
    n++;
  }
  ui.toast(n ? `已还原 ${n} 路自定义视频` : '当前没有自定义视频');
}

const feeds = new Map();
channels.forEach((ch, i) => {
  const v = createChannelVideo(i);
  channelVideos.set(ch.id, v);
  const f = new SyntheticFeed(ch, { proxies: site.proxies, people: site.people, blobs: site.blobs }, { cropIndex: i });
  f.setVideo(v);
  feeds.set(ch.id, f);
});

/* ------------------------------------------------- 拖动编辑：3DGS 拾取代理 */
// Spark 的 SplatMesh 无法用射线可靠拾取，用一个透明包围盒代替，
// 位置/尺寸跟随 3DGS 与深度代理，只在拖动模式下参与拾取。
const dragProxy = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshBasicMaterial({ visible: false })
);
dragProxy.visible = false; // 不渲染，但射线仍可命中
dragProxy.userData.dragTarget = 'splat';
scene.add(dragProxy);

function syncDragProxy() {
  const m = lion.mesh || (lion.points);
  if (!m) return;
  // 用深度代理的点算包围盒（与模型同源），否则退回固定尺寸
  let cx = 0, cy = 0, cz = 0, sx = 6, sy = 4, sz = 6;
  if (splatDepth) {
    const pos = splatDepth.points.geometry.attributes.position;
    if (pos && pos.count) {
      // 只按 stride 抽样遍历，避免每次开拖动都扫 64 万点
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      const step = Math.max(1, Math.floor(pos.count / 20000));
      for (let i = 0; i < pos.count; i += step) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      if (minX <= maxX) {
        cx = (minX + maxX) / 2; cy = (minY + maxY) / 2; cz = (minZ + maxZ) / 2;
        sx = maxX - minX; sy = maxY - minY; sz = maxZ - minZ;
      }
    }
  }
  // 模型实际变换（缩放 0.82 + 位置偏移），local 包围盒要跟着变
  dragProxy.scale.set(Math.max(sx, 1) * m.scale.x, Math.max(sy, 1) * m.scale.y, Math.max(sz, 1) * m.scale.z);
  dragProxy.position.set(
    m.position.x + cx * m.scale.x,
    m.position.y + cy * m.scale.y,
    m.position.z + cz * m.scale.z
  );
  dragProxy.rotation.copy(m.rotation);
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

// 每路投影各自需要一张「投影机视角深度图」：不同机位看到的遮挡关系不同。
// 单路用 1024²，多路时降到 512²（总像素量级不变），切换时重建缓存。
const shadows = new Map();
let shadowTier = 0;

function shadowFor(ch) {
  const tier = projSet.size > 1 ? 512 : 1024;
  if (tier !== shadowTier) {
    for (const s of shadows.values()) s.dispose();
    shadows.clear();
    shadowTier = tier;
  } else {
    // 已经退出投影的通道，把它的阴影图释放掉，避免多路来回切换时越攒越多
    for (const [id, s] of shadows) {
      if (!projSet.has(id)) {
        s.dispose();
        shadows.delete(id);
      }
    }
  }
  let s = shadows.get(ch.id);
  if (!s) {
    s = new ProjectionShadow(tier);
    shadows.set(ch.id, s);
  }
  return s;
}

/* ============================================================ 状态 */
let selected = channels[0];
let opacity = 0.5;
let depthOn = true;
let videoOn = true;

// 同时参与投影的通道集合。默认只有一路，点选 / 勾选可以叠加多路。
const projSet = new Set([channels[0].id]);

function addProjChannel(id, announce = true) {
  if (projSet.has(id)) return;
  projSet.add(id);
  ui.setChannelProj(id, true);
  ui.setProjCount(projSet.size, selected.short);
  if (announce) {
    const ch = channels.find((c) => c.id === id);
    ui.toast(`已叠加 ${ch ? ch.short : id} · 当前 ${projSet.size} 路同时投影`);
  }
}

function toggleProjChannel(id, on) {
  if (on) {
    addProjChannel(id, true);
    return;
  }
  projSet.delete(id);
  ui.setChannelProj(id, false);
  ui.setProjCount(projSet.size, selected.short);
  if (projSet.size === 0) {
    ui.toast('已关闭全部投影（点选通道可重新叠加）');
  }
}

function setOnlyProjChannel(id) {
  projSet.clear();
  projSet.add(id);
  for (const ch of channels) ui.setChannelProj(ch.id, ch.id === id);
  ui.setProjCount(1, selected.short);
}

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
  // 点选通道 = 把这一路叠加进同时投影（已开的几路保留，最多 4 路）
  addProjChannel(id, false);
  layer.select(id);
  ui.setActiveChannel(ch);
  ui.setProjCount(projSet.size, ch.short);
  // 直接切到投影机机位：视点与监控相机重合、朝向其 target，
  // 从投影机的角度看出去，正好覆盖它投出的画面范围。
  // 面板通道与场景相机图标走同一逻辑，点击即切换。
  flyToPose(viewer, ch.pos, ch.target, { duration: fromScene ? 1.3 : 1.6 });
  const n = projSet.size;
  ui.toast(n > 1
    ? `已切换到 ${ch.short} 投影视角 · ${n} 路同时投影`
    : `已切换至 ${ch.short} 投影视角 · 视锥已展开`);
}

function setLayer(key, on) {
  if (key === 'mesh') site.meshGroup.visible = on;
  if (key === 'splats') splatGroup.visible = on;
  // 示例古树虽然在 splatGroup 下，但用 visible 单独控制：
  // 主渲染与投影机阴影图都会跳过 visible=false 的对象。
  if (key === 'tree') tree.points.visible = on;
  if (key === 'video') { videoOn = on; ui.setProjectionState(on); }
  if (key === 'frustum') layer.frustumGroup.visible = on;
  if (key === 'icon') layer.iconGroup.visible = on;
  if (key === 'people') site.peopleGroup.visible = on;
  // 外部模型独立显隐：与「Mesh 建筑群」互不影响，方便两者对比
  if (key === 'extmesh') {
    extMeshOn = on;
    for (const m of externalMeshes) {
      m.group.visible = on && (m.group.userData.config?.enabled !== false);
    }
  }
  // 底图只切 Cesium 的影像层，three 侧不受影响
  if (key === 'basemap') for (const l of imagery.layers) l.show = on;
  // 场地铺装：石板广场 + 外围渐隐大地。两者都会盖住影像，关掉才能露出航拍。
  // 只切 visible、不删几何，随时可逆；投影遮挡不依赖它们（阴影图按需重画）。
  if (key === 'paving') {
    site.plaza.visible = on;
    site.outer.visible = on;
  }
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
  _ray.layers.enable(1); // 相机图标在 layer 1

  const iconHits = _ray.intersectObjects(layer.iconGroup.children, false);
  if (iconHits.length) {
    const id = iconHits[0].object.userData.channelId;
    selectChannel(id, true);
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
/* ============================================================ 拖动编辑 */
let dragMode = false;
let dragState = null; // { type:'splat'|'camera', id, planeY, startGround, startPos }
const _dragPlane = new THREE.Plane();
const _dragHit = new THREE.Vector3();

function setDragMode(on) {
  dragMode = on;
  const ctrl = viewer.scene.screenSpaceCameraController;
  ctrl.enableRotate = !on;
  ctrl.enableTranslate = !on;
  ctrl.enableZoom = !on;
  ctrl.enableTilt = !on;
  if (on) syncDragProxy();
  ui.toast(on
    ? '拖动编辑：拖动 3DGS 模型或相机图标可移动位置（再次点击关闭）'
    : '已退出拖动编辑，恢复场景漫游', on ? 3600 : 2200);
}

/** 屏幕点 → 指定高度水平面上的世界点 */
function groundAt(clientX, clientY, y) {
  const rect = viewer.canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );
  _ray.setFromCamera(ndc, camera);
  _dragPlane.set(new THREE.Vector3(0, 1, 0), -y);
  const hit = _ray.ray.intersectPlane(_dragPlane, _dragHit);
  return hit ? hit.clone() : null;
}

function beginDrag(clientX, clientY) {
  const rect = viewer.canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );
  _ray.setFromCamera(ndc, camera);
  // 图标在 layer 1，射线默认只测 layer 0，临时开启 layer 1 才能命中
  _ray.layers.enable(1);

  // 相机图标优先（图标在场景里是实体锚点）
  const icons = _ray.intersectObjects(layer.iconGroup.children, false);
  if (icons.length) {
    const id = icons[0].object.userData.channelId;
    const ch = channels.find((c) => c.id === id);
    const g = groundAt(clientX, clientY, ch.pos.y);
    if (g) {
      dragState = {
        type: 'camera', id, planeY: ch.pos.y, startGround: g,
        startPos: ch.pos.clone(), startTarget: ch.target.clone(),
      };
      ui.toast(`拖动相机 ${ch.short} · 松开鼠标完成`);
      return true;
    }
  }

  // 3DGS 代理盒
  dragProxy.visible = true;
  dragProxy.updateMatrixWorld(true);
  const hits = _ray.intersectObject(dragProxy, false);
  dragProxy.visible = false;
  if (hits.length) {
    const y = lion.mesh ? lion.mesh.position.y : 0;
    const g = groundAt(clientX, clientY, y);
    if (g) {
      const base = lion.mesh || lion.points;
      dragState = { type: 'splat', planeY: y, startGround: g, startPos: base.position.clone() };
      ui.toast('拖动 3DGS 模型 · 松开鼠标完成');
      return true;
    }
  }
  return false;
}

function moveDrag(clientX, clientY) {
  if (!dragState) return;
  const g = groundAt(clientX, clientY, dragState.planeY);
  if (!g) return;
  const delta = g.clone().sub(dragState.startGround);
  delta.y = 0; // 只在水平面移动

  if (dragState.type === 'splat') {
    const base = lion.mesh || lion.points;
    base.position.copy(dragState.startPos).add(delta);
    // SplatMesh 的直接子节点也要跟着移动（Spark 的 mesh 本身就是根节点）
    syncDragProxy();
  } else {
    // 绝对定位：从按下时的位置/目标点 + 当前总位移，避免逐帧累加导致漂移
    const newPos = dragState.startPos.clone().add(delta);
    const newTarget = dragState.startTarget.clone().add(delta);
    layer.setChannelPose(dragState.id, newPos, newTarget);
  }
}

let downInfo = null;
let dragged = false;
viewer.canvas.addEventListener('pointerdown', (e) => {
  if (dragMode && e.button === 0) {
    if (beginDrag(e.clientX, e.clientY)) {
      dragged = true;
      return;
    }
  }
  downInfo = { x: e.clientX, y: e.clientY, t: performance.now(), button: e.button };
});
window.addEventListener('pointermove', (e) => {
  if (dragState) moveDrag(e.clientX, e.clientY);
});
window.addEventListener('pointerup', (e) => {
  if (dragState) {
    dragState = null;
    dragged = false;
    return;
  }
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
ui.refreshProjState(projSet);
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

  // 多路投影：每路用自己的画面、自己的机位矩阵逐路叠加合成
  const projLayers = [];
  for (const ch of channels) {
    if (!projSet.has(ch.id)) continue;
    const feed = feeds.get(ch.id);
    projLayers.push({
      channel: ch,
      texture: feed ? feed.texture : null,
      opacity: videoOn ? opacity : 0,
      time: t,
      shadowTexture: null,
    });
  }
  const liveLayers = projLayers.filter((l) => l.texture && l.opacity > 0.002);

  // 点云表面深度预渲染：让视频投影贴在 3DGS 模型上，而不是穿到它背后
  const splatDepthOn = !!splatDepth && splatGroup.visible;
  if (splatDepthOn) {
    splatDepth.setSize(dbSize.x, dbSize.y);
    splatDepth.render(renderer, camera, lion.mesh);
  }
  compositor.setSplatDepth(splatDepth ? splatDepth.depthTexture : null, splatDepthOn);

  // 每路的投影机视角深度图：各自机位的遮挡关系不同，必须分别渲染
  const shadowOn = videoOn && depthOn;
  if (shadowOn) {
    for (const L of projLayers) {
      const s = shadowFor(L.channel);
      s.render(renderer, scene, L.channel.camera, splatDepthOn ? splatDepth : null);
      L.shadowTexture = s.depthTexture;
    }
  }

  compositor.renderWorld(scene, camera);
  compositor.composite(camera, liveLayers);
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

window.__demo = {
  viewer, scene, camera, channels, lion, tree, site, selectChannel, flyToView, flyToPose, setPose,
  get splatDepth() { return splatDepth; },
  compositor, feeds, layer, ui, sun, renderer, THREE, spark, marker, splatGroup,
  SCENE, externalMeshes, imagery,
  shadows, projSet, toggleProjChannel, setOnlyProjChannel, channelVideos, channelSources,
  loadLocalVideo, resetChannelVideo, resetAllVideos,
  get projectionShadow() { return shadows.get(selected.id) || null; },
  dragProxy,
  pick: handleScenePick, ray: _ray,
  getSplatDepth: () => splatDepth,
  setSplatDepth: (sd) => { splatDepth = sd; }, // 调试：A/B 对比不同深度代理
  getDragMode: () => dragMode,
  setChannelPose: (id, x, y, z) => {
    const ch = channels.find((c) => c.id === id);
    if (!ch) return;
    const np = new THREE.Vector3(x, y, z);
    const nt = ch.target.clone().add(np.clone().sub(ch.pos));
    layer.setChannelPose(id, np, nt);
  },
  syncDragProxy,
};
