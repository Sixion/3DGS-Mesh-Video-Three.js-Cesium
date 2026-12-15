/**
 * @sixion/geothree-overlay 的最小接入示例。
 *
 * 这个独立项目只依赖 npm 包（不 import 仓库里的 src/plugin 源码），
 * 演示三件事：建 viewer → 挂 Overlay → 加内容（3DGS / GLB / 视频投影）。
 */
import { Overlay, buildScene } from '@sixion/geothree-overlay';

// 1) 宿主自己的 Cesium Viewer —— 控件、影像、相机交互全归 Cesium
const viewer = new Cesium.Viewer('cesiumContainer', {
  baseLayerPicker: false,
  geocoder: false,
  animation: false,
  timeline: false,
  infoBox: false,
  // 本地世界底图，避免外网依赖；也可换成自己的影像配置
  baseLayer: Cesium.ImageryLayer.fromWorldImagery(),
});
viewer.cesiumWidget.creditContainer.style.display = 'none';

// 2) 挂插件：只需一个 viewer + 一个 ENU 原点
const overlay = new Overlay({
  viewer,
  origin: { lon: 112.17553, lat: 37.20048 },
  far: 800,            // 深度精度：百米量级场景给 800
  drive: 'postRender', // 寄生宿主循环，宿主无需改渲染代码
});

async function main() {
  // 3) 声明式建场：3DGS + 外部 GLB + 一台投影机
  //    资源路径按需替换；没有 3DGS / GLB 时可删掉对应项
  await buildScene(overlay, {
    splat: {
      url: '/assets/model.splat',
      position: [-11.5, 0.04, 8],
      rotationY: 0,
      scale: 1,
      depth: 'auto',     // 从 .splat 自动抽样深度代理
    },
    meshes: [
      {
        url: '/assets/mesh/demo.glb',
        targetHeight: 12, // 按高度归一化、底部落地、水平居中
        position: [0, 0, 0],
      },
    ],
    projectors: [
      {
        id: 'cam-01',
        pos: [19, 8, 18],
        target: [-2, 4, -6],
        fovH: 62,
        src: '/assets/video.mp4',
      },
    ],
  });

  // 4) 飞到合适视角
  overlay.flyToPose([34, 22, 40], [-4, 2, 2]);
  console.log('[npm-consumer] overlay 就绪，可用 window.overlay 调试');
}

// 暴露到控制台，方便调试：overlay.setDepthOcclusion(false)、cam.setSource(...) 等
window.overlay = overlay;
main().catch((err) => console.error('[npm-consumer] 建场失败', err));
