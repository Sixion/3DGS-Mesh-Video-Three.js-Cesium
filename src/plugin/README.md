# GeoThree Overlay —— Cesium × three.js 融合插件

把 three.js 当成**一个可插拔的图层**挂到任意已有的 Cesium 项目上，提供三样东西：3DGS 实景、
glTF/GLB 模型、监控视频深度投影，以及配套的坐标换算、相机跟随、拾取与视锥可视化。

## 作为 npm 包安装

```bash
npm install @sixion/geothree-overlay three @sparkjsdev/spark
```

- `three` 与 `@sparkjsdev/spark` 是 **peerDependencies**（必须与宿主共享同一实例，否则 `instanceof`
  判定与全局排序会失效）；只用 Mesh、不用 3DGS 时可以不安 Spark。
- **Cesium 不由本包引入**：插件通过全局 `window.Cesium` 取类型（见 `geo.js` / `imagery.js`）。
  在宿主页面里先加载 Cesium（`<script>` 或 `import * as Cesium from 'cesium'; window.Cesium = Cesium;`），
  再 import 本包。Cesium 的静态资源（`CESIUM_BASE_URL`）也由宿主配置。
- 本包是**未打包的 ES module**，`three/addons/*` 这类裸模块名由宿主的构建器解析：
  - **Vite / Webpack / Rollup**：直接 `import { Overlay } from '@sixion/geothree-overlay'` 即可。
  - **无构建器**：用 importmap 把裸模块名映射到本地文件（见仓库根 `examples/host-cesium.html`）。

```js
import * as Cesium from 'cesium';
window.Cesium = Cesium;                       // 必须在 import 本包之前
const { Overlay } = await import('@sixion/geothree-overlay');
const viewer = new Cesium.Viewer('cesiumContainer');
const overlay = new Overlay({ viewer, origin: { lon: 112.17553, lat: 37.20048 } });
```

完整可运行示例见仓库的 [`examples/npm-consumer/`](https://github.com/Sixion/3DGS-Mesh-Video-Three.js-Cesium/tree/main/examples/npm-consumer)（Vite 项目，从包名消费本包）。

---

提供三样东西：

1. **3DGS 实景**（Spark 渲染）+ 点云表面深度（视频能贴在点云上而不是穿过去）；
2. **glTF / GLB 模型**（在 three 里加载，与 Cesium 场景同屏、同深度）；
3. **视频空间投影**（按相机位姿把画面投回三维表面，带遮挡与深度融合）。

以及配套的坐标换算、相机跟随、拾取、视锥可视化。

它**不**创建 viewer、**不**接管地形/影像/控件，也**不**改宿主的相机操作 ——
宿主照旧用 Cesium 管地理场景和自己的业务，插件只往 `viewer.container` 里
叠一张透明 canvas，并跟着 Cesium 相机每帧同步。

---

## 1. 30 秒接入

```html
<!-- 宿主的页面：照旧引 Cesium -->
<script src="./vendor/cesium/Cesium.js"></script>
<link rel="stylesheet" href="./vendor/cesium/Widgets/widgets.css" />
<script type="importmap">
  { "imports": {
      "three": "./vendor/three/three.module.js",
      "three/addons/": "./vendor/three/addons/",
      "@sparkjsdev/spark": "./vendor/spark/spark.module.js"
  } }
</script>
```

```js
import { Overlay, buildScene } from './src/plugin/index.js';

// 1) 宿主自己的 viewer（用不用控件、什么底图，都与插件无关）
const viewer = new Cesium.Viewer('cesiumContainer', { /* ... */ });

// 2) 挂插件：给一个 ENU 原点（经纬度），其余用默认值
const overlay = new Overlay({ viewer, origin: { lon: 112.17553, lat: 37.20048 } });

// 3) 按配置加载内容（也可以逐个 addSplat / addMesh / addProjector）
await buildScene(overlay, {
  splat: { url: './assets/model.splat', position: [-11.5, 0.04, 8], depth: 'auto' },
  meshes: [{ url: './assets/building.glb', targetHeight: 12, position: [0, 0, 0] }],
  projectors: [{ pos: [19, 8, 18], target: [-2, 4, -6], fovH: 62, src: './assets/cam.mp4' }],
});
```

完整示例见仓库的 [`examples/host-cesium.html`](https://github.com/Sixion/3DGS-Mesh-Video-Three.js-Cesium/blob/main/examples/host-cesium.html)：
一个**原生 Cesium Viewer**（控件、影像都是 Cesium 自己的）+ 两路投影 + 3DGS + GLB，
配置来自 `examples/scene.json`。

---

## 2. 目录

| 文件 | 职责 |
| --- | --- |
| `overlay.js` | 核心：透明画布、three 场景/相机、帧驱动、内容注册、合成、拾取、飞行 |
| `projector.js` | 一台投影机：透视相机 + 画面纹理 + 投影机深度图 + 视锥/图标/立杆 |
| `splat.js` | 3DGS 内容（Spark），以及深度代理的延后加载 |
| `mesh.js` | glTF/GLB 加载与归一化（按高度缩放、底部落地、水平居中） |
| `scene.js` | 声明式建场：一份 JSON → 地面 + 3DGS + 模型 + 投影机 |
| `compositor.js` | 合成器：深度重建 → 反投到投影机 → 采样视频 → 多路接力 |
| `projectionShadow.js` | 投影机视角的最近表面深度（谁挡住了光） |
| `splatDepth.js` | 3DGS 表面深度（点云不写主深度缓冲，得单独出一张） |
| `geo.js` | ECEF ↔ 局部 ENU（x 东 / y 上 / z 南） |
| `imagery.js` | 影像底图（天地图 / 自定义瓦片），只铺影像不加高程 |
| `icon.js` | 投影机图标（canvas 生成，不依赖图片资源） |

---

## 3. API 速查

### `new Overlay(opts)`

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `viewer` | 必填 | 已有的 `Cesium.Viewer` |
| `origin` | 必填 | `{ lon, lat, height }`，插件局部坐标的地理原点 |
| `far` | `800` | three 相机远裁剪。**越小深度精度越高**：far=6000 时 30 m 处误差约 0.9 m，投影会系统性错位 |
| `near` | `0.35` | |
| `drive` | `'postRender'` | 帧驱动：`postRender` 寄生宿主循环；`raf` 自己开一条 |
| `renderViewer` | `true` | `drive:'raf'` 时是否顺带驱动 `viewer.render()`（会关掉 Cesium 默认循环） |
| `maxFps` | `60` | 叠加层限频，防止宿主一帧多次 render 时重复跑整条管线 |
| `lights` | 默认三灯 | `false` 关闭；或传 `{ hemisphere, sun, fill }` 覆盖 |
| `environment` | – | 等距柱状环境贴图（可配 `environmentIntensity`） |
| `exposure` / `toneMapping` | `1.12` / ACES | |

暴露：`overlay.scene`、`overlay.camera`、`overlay.renderer`、`overlay.canvas`、
`overlay.fps`、`overlay.time`、`overlay.size`、`overlay.viewHeight()`。

### 内容

```js
await overlay.addSplat({ url, position, rotationY, scale, depth: 'auto', depthStride: 3 });
await overlay.addMesh({ url, targetHeight, position, rotationY, pick: true });
const proj = overlay.addProjector({ id, pos, target, fovH, far, src, opacity });
overlay.markOccluder(root);   // 参与投影遮挡（内部打到 SHADOW_LAYER）
overlay.addPickable(obj);     // 参与 overlay.pick()
```

`addSplat` 返回的对象有 `count / visible / setScale(mul) / depth / group / mesh`；
`addMesh` 返回 `{ group, root, size }`。

### 投影机

```js
proj.setPose([x,y,z], [tx,ty,tz]);  // 换机位
proj.setLens({ fovH, aspect, near, far });
proj.setSource(url | HTMLVideoElement | MediaStream);  // 换画面
proj.setTexture(threeTexture);      // 或者直接喂纹理（CanvasTexture 等）
proj.setOpacity(0.6);
proj.setEnabled(false);             // 不参与合成
proj.select(true);                  // 视锥高亮
```

### 运行时开关

```js
overlay.setProjectionEnabled(false);   // 关掉所有视频投影（几何照常渲染）
overlay.setDepthOcclusion(false);      // 关掉深度融合 = 屏幕空间叠加
overlay.setProjectorViz({ frustum, icon });
overlay.selectProjector('cam-01');
```

### 拾取与坐标

```js
overlay.pick(clientX, clientY);
// → { type:'projector', projector } | { type:'surface', point, normal, object }
overlay.rayAt(clientX, clientY);                       // 自定义拾取用
overlay.projectToProjector(point, projector);          // 世界点 → 画面 uv
overlay.rayFromProjector(projector, ndcX, ndcY);       // 画面像素 → 世界射线
overlay.geo.toEcef(v) / .toLocal(c) / .fromDegrees(lon, lat, h);
overlay.flyToPose(pos, target) / setPose(pos, target) / flyToDegrees(lon, lat, h);
overlay.on('beforeRender' | 'afterRender' | 'resize', fn);   // 返回取消函数
```

`beforeRender({ time, dt, now, camera })` 是宿主更新自己内容的钩子（动画、
画面绘制、点云排序都在这里做），它在深度/合成之前执行。

---

## 4. 为什么外部模型必须走 three 的 `GLTFLoader`

Cesium 的 `Model` 渲染在自己的 WebGL 上下文和深度缓冲里，插件拿不到两样关键数据：

1. **主深度缓冲**：视频投影要靠它反投影出「这个像素对应的世界点」；
2. **投影机深度图**：要靠它判断光被哪个表面挡住了。

少了这两样，投影会浮在空中或整体错位。同理，宿主要是本来就有一堆 Cesium `Entity`/`Model`，
想给它们加投影，正确做法是把同一份 glTF **在 three 里再加载一遍**（同一份资产，两处渲染），
而不是把 Cesium 的模型塞进 three。

---

## 5. 移植清单

- **依赖**：`three`、`@sparkjsdev/spark`（只要 3DGS 才需要）、`Cesium` 作为全局 `window.Cesium`。
  插件不做打包，直接 ES module 引用，用 importmap 映射裸模块名即可。
- **原点**：一套场景一个 `origin`。宿主数据是经纬度时，用 `overlay.geo.fromDegrees(lon, lat, h)`
  转进来，不要手算偏移。
- **深度精度**：`far` 按场景尺度收（百米量级给 800）。这一步直接影响投影是否对得上。
- **帧驱动**：宿主有自己的循环（`useDefaultRenderLoop=false`、`requestRenderMode`、离屏渲染）时，
  用 `drive:'postRender'` 即可；想让插件统一驱动两层就用 `drive:'raf'`。
- **UI**：插件不含任何 UI。宿主按钮直接调上面的开关方法就行。

---

## 6. 已知限制

- **一个场景只用一个 3DGS 深度代理**：多份点云共用一张深度图会互相打架（显存也翻倍）。
  需要多份时把点云合并成一个 `.splat`。
- **`depth:'auto'` 只支持 `.splat`**（32 B/点定长记录）。`.ply`/`.spz` 请给离线深度文件或关掉深度代理。
- **Spark 的深度写不进主缓冲**：这是点云表面深度要单独出一张图的原因，不是配置问题。
- **投影机深度图是平面透视投影**：真实投影仪的梯形校正/镜头畸变不支持，需要时在 `src` 纹理侧预畸变。
- **`premultipliedAlpha` 依赖**：叠加画布必须保持 `alpha:true` + 预乘，宿主不要把插件 canvas 的
  `z-index` 调到自己的 UI 之上（默认 1，面板用 5 即可）。

---

## 7. 发布到 npm

本目录本身就是一个包（`@sixion/geothree-overlay`，未打包的 ES module）。发布者在此目录操作：

```bash
cd src/plugin
npm version patch|minor|major     # 改版本
npm pack --dry-run                # 预览会被发布的文件（只有 *.js + README + LICENSE + package.json）
npm publish --access public       # scoped 包首次发布需 --access public
```

`peerDependencies` 只声明 `three` 与 `@sparkjsdev/spark`，**不含 cesium**——Cesium 由宿主以全局方式提供，
把它列成依赖会强制装一份用不到的副本。发布前确认：

- `index.js` 的导出清单就是对外 API，内部模块不要直接引用（没有子路径导出）；
- 裸模块名 `three` / `three/addons/*` / `@sparkjsdev/spark` 保持原样，交给宿主构建器解析；
- 不要引入任何 `src/main.js` / 演示内容 —— 引擎层不依赖业务代码。

本地验证包能否被正常消费：仓库的 [`examples/npm-consumer/`](https://github.com/Sixion/3DGS-Mesh-Video-Three.js-Cesium/tree/main/examples/npm-consumer)
用 `file:../../src/plugin` 从包名 import，跑 `npm install && npm run build && npm run dev` 即可。
