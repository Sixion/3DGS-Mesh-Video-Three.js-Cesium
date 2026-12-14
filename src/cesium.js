/**
 * 本演示用的 Cesium 场景初始化
 *
 * 注意这里只负责「Cesium 那一半」（地理场景、影像、相机控制手感）。
 * three.js 那一半（3DGS / Mesh / 视频投影）全部在 src/plugin 里，
 * 宿主项目换成自己的 viewer 也能直接用 —— 见 examples/host-cesium.html。
 */
const Cesium = window.Cesium;

export const PALETTE = {
  ground: '#6f7c69',
  haze: '#93a08f',
  sky: '#0a1218',
};

export function createViewer(el) {
  // Credits 放到一个隐藏容器里：这几块 UI 不属于演示界面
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
  // 渲染节奏交给插件：Overlay({ drive:'raf', renderViewer:true }) 会把
  // Cesium 的默认循环关掉，改由自己那条 rAF 统一驱动两层。
  const ctrl = scene.screenSpaceCameraController;
  ctrl.enableCollisionDetection = true;
  ctrl.inertiaSpin = 0.86;
  ctrl.inertiaTranslate = 0.86;
  ctrl.inertiaZoom = 0.72;

  return viewer;
}

export { Cesium };
