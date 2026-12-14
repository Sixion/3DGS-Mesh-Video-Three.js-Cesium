/**
 * GeoThree Overlay —— Cesium × three.js 融合插件
 *
 * 一句话：把 three.js 当作一个可插拔的图层，挂到任意已有的 Cesium 项目上，
 * 提供「3DGS 实景 + glTF/GLB 模型 + 监控视频空间投影」三类内容与深度遮挡。
 *
 * @example
 *   import { Overlay, applyImagery } from './plugin/index.js';
 *   const overlay = new Overlay({ viewer, origin: { lon: 112.17553, lat: 37.20048 } });
 *   await overlay.addSplat({ url: './assets/model.splat' });
 *   overlay.addProjector({ pos: [10, 6, 10], target: [0, 2, 0], src: './assets/cam.mp4' });
 */
export { Overlay } from './overlay.js';
export { Projector } from './projector.js';
export { GeoFrame } from './geo.js';
export { applyImagery } from './imagery.js';
export { Compositor } from './compositor.js';
export { ProjectionShadow, SHADOW_LAYER } from './projectionShadow.js';
export { SplatDepth } from './splatDepth.js';
export { SplatContent, loadSplats } from './splat.js';
export { loadExternalMesh } from './mesh.js';
export { projectorIconTexture } from './icon.js';
export { buildScene } from './scene.js';
export { isVisible } from './overlay.js';
