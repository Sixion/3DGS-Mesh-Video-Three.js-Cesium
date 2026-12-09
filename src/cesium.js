/**
 * Cesium 场景：地理底图 + 相机（作为 three.js 叠加层的“地理相机”）
 */
import * as THREE from 'three';
import { threeToEcef, threeDirToEcef, ecefToThree, ecefDirToThree } from './geo.js';

const Cesium = window.Cesium;

export const PALETTE = {
  ground: '#6f7c69',
  haze: '#93a08f',
  sky: '#0a1218',
};

export function createViewer(el) {
  const credit = document.createElement('div');
  credit.style.display = 'none';
  document.body.appendChild(credit);

  const viewer = new Cesium.Viewer(el, {
    baseLayer: false,
    terrainProvider: new Cesium.EllipsoidTerrainProvider(),
    animation: false,
    timeline: false,
    baseLayerPicker: false,
    geocoder: false,
    homeButton: false,
    navigationHelpButton: false,
    sceneModePicker: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false,
    vrButton: false,
    creditContainer: credit,
    contextOptions: {
      webgl: { alpha: false, antialias: true, powerPreference: 'high-performance' },
    },
  });

  const scene = viewer.scene;
  // 固定一个午后时间，避免按真实时间回放导致天空全黑
  viewer.clock.currentTime = Cesium.JulianDate.fromIso8601('2026-06-21T16:20:00+08:00');
  viewer.clock.shouldAnimate = false;
  scene.backgroundColor = Cesium.Color.fromCssColorString(PALETTE.sky);
  scene.globe.baseColor = Cesium.Color.fromCssColorString(PALETTE.ground);
  scene.globe.showGroundAtmosphere = true;
  scene.skyAtmosphere.show = true;
  scene.skyAtmosphere.brightnessShift = 0.02;
  scene.fog.enabled = true;
  scene.fog.density = 0.00019;
  // 允许手动滚轮贴近到 0.5m：3DGS 近景机位本身在 1.8~2.1m，
  // 若最小缩放距离设成 2.5 会把用户卡在模型外，无法凑近看清扫描件细节。
  scene.screenSpaceCameraController.minimumZoomDistance = 0.5;
  scene.screenSpaceCameraController.maximumZoomDistance = 2600;
  // 关闭 Cesium 默认渲染循环，由主循环统一驱动
  viewer.useDefaultRenderLoop = false;

  const ctrl = scene.screenSpaceCameraController;
  ctrl.enableCollisionDetection = true;
  ctrl.inertiaSpin = 0.86;
  ctrl.inertiaTranslate = 0.86;
  ctrl.inertiaZoom = 0.72;

  return viewer;
}

/* ---------------------------------------------------------------- 影像底图 */
/**
 * 只铺影像，不引入地形高程：globe 仍是 `EllipsoidTerrainProvider` 的椭球面，
 * 三维物体依旧落在 y=0 的平面上。影像在 Cesium 的渲染管线里，
 * 不参与 three 的深度/遮挡，所以视频投影、3DGS 贴合链路完全不受影响。
 *
 * 返回 `{ ok, reason, layers, source }`：ok=false 时调用方可以给用户提示，
 * 场景保持原来的纯色地面（不会因为缺 key 而白屏或报错）。
 */
export function applyImagery(viewer, cfg = {}) {
  const info = { ok: false, reason: '', layers: [], source: '' };
  const kind = cfg.provider || 'none';
  if (kind === 'none') {
    info.reason = '配置为 none';
    return info;
  }

  const key = kind === 'tianditu' ? readTiandituKey(cfg.key) : '';
  if (kind === 'tianditu' && !key) {
    info.reason = '缺少天地图 tk';
    return info;
  }

  const scheme = cfg.scheme === 'c' ? 'c' : 'w';
  const tilingScheme =
    scheme === 'c' ? new Cesium.GeographicTilingScheme() : new Cesium.WebMercatorTilingScheme();

  /** 天地图 WMTS：同一套参数，换图层名（img 影像 / cia 注记）即可 */
  const tdt = (name) =>
    `https://t{s}.tianditu.gov.cn/${name}_${scheme}/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0` +
    `&LAYER=${name}&STYLE=default&TILEMATRIXSET=${scheme}&FORMAT=tiles` +
    `&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${encodeURIComponent(key)}`;

  const opts = (url) => ({
    url,
    subdomains: ['0', '1', '2', '3', '4', '5', '6', '7'],
    tilingScheme,
    // 天地图瓦片从第 1 级开始，第 0 级请求会 400，直接跳过
    minimumLevel: 1,
    maximumLevel: cfg.maximumLevel || 18,
    credit: new Cesium.Credit('影像 © 天地图', false),
  });

  try {
    if (kind === 'tianditu') {
      const layer = cfg.layer || 'img';
      const img = viewer.imageryLayers.addImageryProvider(new Cesium.UrlTemplateImageryProvider(opts(tdt(layer))));
      // 瓦片本身偏暗时靠图层调色补偿，注记层不参与，免得过曝
      const t = cfg.tint || {};
      if (typeof t.brightness === 'number') img.brightness = t.brightness;
      if (typeof t.contrast === 'number') img.contrast = t.contrast;
      if (typeof t.saturation === 'number') img.saturation = t.saturation;
      if (typeof t.gamma === 'number') img.gamma = t.gamma;
      info.layers.push(img);
      if (cfg.annotation) {
        info.layers.push(viewer.imageryLayers.addImageryProvider(new Cesium.UrlTemplateImageryProvider(opts(tdt('cia')))));
      }
      info.source = `天地图 ${layer}${cfg.annotation ? '+注记' : ''}（CGCS2000）`;
    } else if (kind === 'url' && cfg.url) {
      info.layers.push(viewer.imageryLayers.addImageryProvider(new Cesium.UrlTemplateImageryProvider(opts(cfg.url))));
      info.source = '自定义瓦片';
    } else {
      info.reason = kind === 'url' ? '未配置瓦片地址' : `未知 provider: ${kind}`;
      return info;
    }
  } catch (err) {
    info.reason = err && err.message ? err.message : String(err);
    return info;
  }

  info.ok = info.layers.length > 0;
  return info;
}

/** 天地图 tk：地址栏 ?tk= > localStorage > 配置文件 */
function readTiandituKey(fallback) {
  try {
    const q = new URLSearchParams(window.location.search).get('tk');
    if (q && q.trim()) return q.trim();
    const ls = window.localStorage.getItem('tdt-tk');
    if (ls && ls.trim()) return ls.trim();
  } catch (e) {
    /* 隐私模式下 localStorage 可能不可用，忽略 */
  }
  return (fallback || '').trim();
}


const _v3 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3();
const _target = new THREE.Vector3();

/** 把 Cesium 相机状态同步到 three.js 相机（含投影矩阵，保证像素级对齐） */
export function syncCamera(viewer, camera) {
  const c = viewer.camera;
  ecefToThree(c.positionWC, _v3);
  ecefDirToThree(c.directionWC, _dir);
  ecefDirToThree(c.upWC, _up);

  camera.position.copy(_v3);
  camera.up.copy(_up);
  _target.copy(_v3).add(_dir);
  camera.lookAt(_target);
  // 用 Cesium 投影矩阵的竖直 FOV 重建 three 相机投影：
  // 屏幕映射与 Cesium 完全一致，但深度范围可控（避免 Cesium 的超大 far 破坏深度精度）
  const pm = c.frustum.projectionMatrix;
  if (pm) {
    const p11 = Math.abs(pm[5]);
    const fovY = (2 * Math.atan(1 / p11) * 180) / Math.PI;
    camera.fov = fovY;
    camera.near = 0.35;
    // 深度重建精度直接取决于 far：far=6000 时 24 位深度在 30m 处约 0.9m 误差，
    // 反投影出的世界点会整体偏，投回投影机做遮挡比较时就系统性失准
    // （表现为整面墙被判成“被遮挡”、投影消失或条纹）。
    // 场景本身在百米量级，收紧到 800 即可，30m 处误差降到约 0.1m。
    camera.far = 800;
    camera.aspect = camera.aspect || 16 / 9;
    camera.updateProjectionMatrix();
  } else {
    camera.near = Math.max(0.05, c.frustum.near);
    camera.far = c.frustum.far;
    camera.updateProjectionMatrix();
  }
  camera.updateMatrixWorld(true);
}

/** 飞行到一个空间位姿（three 坐标） */
export function flyToPose(viewer, pos, target, opts = {}) {
  const dest = threeToEcef(pos);
  const dir = new THREE.Vector3().subVectors(target, pos).normalize();
  const direction = threeDirToEcef(dir, new Cesium.Cartesian3());
  const up = threeDirToEcef(new THREE.Vector3(0, 1, 0), new Cesium.Cartesian3());
  viewer.camera.flyTo({
    destination: dest,
    orientation: { direction, up },
    duration: opts.duration ?? 1.5,
    easingFunction: Cesium.EasingFunction.QUADRATIC_IN_OUT,
  });
}

/** 飞到某点外侧俯视 */
export function flyToFocus(viewer, point, opts = {}) {
  const dist = opts.distance ?? 24;
  const height = opts.height ?? 12;
  const ang = opts.angle ?? Math.PI * 0.28;
  const pos = new THREE.Vector3(
    point.x + Math.cos(ang) * dist,
    Math.max(5, point.y + height),
    point.z + Math.sin(ang) * dist
  );
  flyToPose(viewer, pos, point, { duration: opts.duration ?? 1.5 });
}

/** 立即设置（无动画） */
export function setPose(viewer, pos, target) {
  const dest = threeToEcef(pos);
  const dir = new THREE.Vector3().subVectors(target, pos).normalize();
  viewer.camera.setView({
    destination: dest,
    orientation: {
      direction: threeDirToEcef(dir, new Cesium.Cartesian3()),
      up: threeDirToEcef(new THREE.Vector3(0, 1, 0), new Cesium.Cartesian3()),
    },
  });
}

export { Cesium };
