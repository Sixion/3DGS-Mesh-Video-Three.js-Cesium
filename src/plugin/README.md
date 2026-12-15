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

## 3. API 参考

> 坐标一律为 Overlay 局部 ENU 坐标：**x 东、y 上、z 南**，单位米，原点由构造时的 `origin` 经纬度决定。
> 标「链式」的方法返回 `this`，可连续调用。

### 3.0 导出清单

```js
import {
  Overlay,            // 核心类
  Projector,          // 投影机（一般经 overlay.addProjector 创建）
  GeoFrame,           // ENU ↔ ECEF
  applyImagery,       // 影像底图
  Compositor,         // 合成器（底层）
  ProjectionShadow, SHADOW_LAYER,  // 投影机深度图（底层）
  SplatDepth,         // 3DGS 深度代理（底层）
  SplatContent, loadSplats,        // 3DGS 内容
  loadExternalMesh,   // glTF/GLB 加载
  projectorIconTexture,            // 投影机图标纹理
  buildScene,         // 声明式建场
  isVisible,          // 对象及其祖先是否可见
} from '@sixion/geothree-overlay';
```

---

### 3.1 `new Overlay(opts)`

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `viewer` | **必填** | 已有的 `Cesium.Viewer`；插件不创建、不接管它 |
| `origin` | **必填** | `{ lon, lat, height? }`，局部 ENU 坐标原点（度 / 米） |
| `container` | `viewer.container` | 叠加 canvas 挂载的父元素 |
| `canvas` | 新建 | 传入已有 canvas 复用 |
| `far` | `800` | three 相机远裁剪。**越小深度精度越高**：far=6000 时 30 m 处误差约 0.9 m，投影会系统性错位 |
| `near` | `0.35` | three 相机近裁剪 |
| `pixelRatio` | `min(devicePixelRatio, 2)` | 渲染分辨率倍率 |
| `antialias` | `false` | MSAA，半透明叠加画布上开销明显，默认关 |
| `environment` | – | 等距柱状环境贴图（`THREE.Texture`），会做 PMREM |
| `environmentIntensity` | `0.34` | 环境光强度（配合 `environment`） |
| `lights` | 默认三灯 | `false` 关闭全部灯光；或传对象覆盖默认（见下） |
| `toneMapping` | `'aces'` | `'aces'` 或 `'none'` |
| `exposure` | `1.12` | 色调映射曝光 |
| `autoStart` | `true` | 构造后立即启动渲染循环 |
| `maxFps` | `60` | 叠加层限频（宿主一帧多次 render 时收口） |
| `drive` | `'postRender'` | 帧驱动：`'postRender'` 寄生宿主循环；`'raf'` 插件自己开 rAF |
| `renderViewer` | `true` | `drive:'raf'` 时是否顺带驱动 `viewer.render()`（会关掉 Cesium 默认循环） |

`lights` 对象结构（传对象时按字段与默认值合并，`fill: false` 可单独关补光）：

```js
lights: {
  hemisphere: { sky: '#d2e6f4', ground: '#44432f', intensity: 0.62 },
  sun: { color: '#ffd9a8', intensity: 3.6, position: [72, 96, 58],
         shadow: { mapSize: 2048, extent: 120, far: 420 } },
  fill: { color: '#bfd0e0', intensity: 0.5, position: [-80, 40, -60] },
}
```

**实例属性**

| 属性 | 说明 |
| --- | --- |
| `viewer` | 宿主传入的 Cesium viewer |
| `geo` | `GeoFrame` 实例（坐标换算） |
| `scene` / `camera` / `renderer` | three 场景、相机、渲染器 |
| `canvas` | 叠加层 canvas |
| `far` / `near` | 当前裁剪面（直接改后下一帧生效，但建议构造时定好） |
| `time` | 自启动累计时间（秒） |
| `fps` | 最近一段的渲染帧率 |
| `size` | 只读 `{ width, height }`（CSS 像素） |
| `running` | 是否在跑渲染循环 |
| `splats` / `meshes` / `projectors` | 已注册内容数组 |
| `compositor` | 底层合成器 |

`viewHeight()` → 相机相对原点的椭球高（米），给状态栏用。

**生命周期与事件**

| 方法 | 说明 |
| --- | --- |
| `start()` | 启动渲染循环（链式） |
| `stop()` | 暂停（链式） |
| `resize()` | 手动触发尺寸同步（容器变化时通常由 ResizeObserver 自动处理） |
| `dispose()` | 停循环、移除事件、释放内容与渲染器、移除 canvas |
| `on(type, fn)` | 订阅事件，**返回取消函数** |
| `off(type, fn)` | 取消订阅 |
| `emit(type, payload)` | 手动派发（一般不用） |

| 事件 | payload | 时机 |
| --- | --- | --- |
| `beforeRender` | `{ time, dt, now, camera }` | 宿主更新自己内容的钩子（动画、canvas 画面、点云排序）；在深度/投影合成之前 |
| `afterRender` | `{ time, dt, now, camera }` | 一帧全部画完之后 |
| `resize` | `{ width, height }` | 尺寸变化 |

---

### 3.2 内容：3DGS

```js
const splat = await overlay.addSplat({ /* opts */ });
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `url` | **必填** | `.splat` / `.ply` / `.spz` 地址 |
| `position` | `[0, 0, 0]` | 模型落点 `[x, y, z]`（ENU 米） |
| `rotationY` | `0` | 绕竖直轴旋转（弧度） |
| `scale` | `1` | 模型缩放倍率 |
| `depth` | `'auto'` | 深度代理来源：`'auto'` 从 `.splat` 抽样；URL 字符串 = 离线 `depth.bin`；`false` 关闭 |
| `depthStride` | `3` | `'auto'` 抽样步长（每 N 个点取 1 个） |
| `depthDelay` | `1200` | 首屏加载完成后延迟多久再拉深度代理（ms，避免抢视频带宽） |
| `when` | – | `() => boolean`，额外条件；返回 `false` 时暂不拉深度代理 |
| `timeout` | `150000` | 模型加载超时（ms） |

**返回的 `SplatContent`**

| 成员 | 说明 |
| --- | --- |
| `url` / `position` / `rotationY` / `scale` | 配置值；`position` 是 `THREE.Vector3` |
| `depthMode` / `depthStride` / `depthDelay` | 深度代理配置 |
| `group` / `mesh` | three 分组 / 内部 `SplatMesh` |
| `depth` | 已就绪的 `SplatDepth` 实例（未就绪时为 `null`） |
| `visible`（get/set） | 显隐（隐藏后不参与深度遮挡与投影） |
| `count`（get） | 点数 |
| `setScale(mul)` | 在 `scale` 基础上再乘倍率（界面滑杆用，链式） |
| `setDepth(sd)` | 手动替换深度代理（A/B 调试用，链式） |
| `startDepth({ when })` | 手动启动深度代理加载（`addSplat` 已自动调用） |
| `dispose()` | 释放模型与深度代理 |

> 运行时改位置 / 朝向：直接改字段 `splat.position.set(x, y, z)`、`splat.rotationY = rad` 后调用内部 `splat._applyTransform()` 把变换同步到 `mesh`（深度代理每帧跟随 `mesh` 变换，无需另同步）。只需缩放时用公开的 `setScale()`。

---

### 3.3 内容：glTF / GLB

```js
const mesh = await overlay.addMesh({ /* opts */ });
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `url` | **必填** | `.glb`（或 `.gltf` 连同 `.bin`/贴图一起放） |
| `targetHeight` | `12` | 归一化后的模型高度（米）；`<= 0` 保持原尺寸 |
| `position` | `[0, 0, 20]` | 落点 `[x, y, z]`（ENU 米） |
| `rotationY` | `0` | 绕竖直轴旋转（弧度） |
| `shadow` | `true` | 是否参与投影遮挡（加入 `SHADOW_LAYER`） |
| `normalizeMaterial` | `true` | 强制 FrontSide / 写深度 / 关透明队列，保证遮挡判定与阴影正确 |
| `visible` | `true` | 初始显隐 |
| `pick` | `true` | 自动注册进 `overlay.pickables` |

**返回 `{ group, root, size }`**：`group` 是外层包装（缩放 / 落点 / 转向都加在它上面，可直接改 `group.position / rotation.y`），`root` 是 glTF 场景根，`size` 是模型原始包围盒尺寸。模型已自动**底部落地（y=0）、水平居中**。

独立加载（不挂到 overlay 注册表）：`loadExternalMesh(url, opts)`，`opts` 同上，返回同样的 `{ group, root, size }`。

---

### 3.4 投影机

```js
const proj = overlay.addProjector({ /* opts */ });
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `id` | 自动 `proj-xxxxx` | 业务标识，`getProjector(id)` / `selectProjector(id)` 用 |
| `name` | `= id` | 完整名称 |
| `label` | `= name` | 图标上的短标签 |
| `color` | `'#57e3cd'` | 视锥 / 图标配色 |
| `pos` | **必填** | 机位 `[x, y, z]`（ENU 米） |
| `target` | **必填** | 对准点 `[x, y, z]` |
| `fovH` | `60` | 水平视场角（度） |
| `aspect` | `16 / 9` | 画幅比，决定竖直 FOV |
| `near` | `0.3` | 近裁剪 |
| `far` | `100` | 远裁剪，同时是视锥长度与投影裁剪距离 |
| `frustumFar` | `= far` | 视锥线框画到多远 |
| `src` | – | 画面来源：URL / `HTMLVideoElement` / `MediaStream` / `THREE.Texture` |
| `opacity` | `0.6` | 投影强度 `0~1` |
| `enabled` | `true` | 是否参与合成 |
| `showFrustum` | `true` | 显示视锥线框 / 视锥体 |
| `showIcon` | `true` | 显示投影机图标 |
| `showPole` | `true` | 显示立杆与横臂（传 `false` 隐藏；它们属于三维层，会被场景遮挡） |

**实例成员**

| 成员 | 说明 |
| --- | --- |
| `id` / `name` / `label` / `color` | 标识与配色 |
| `pos` / `target` | `THREE.Vector3` 机位与对准点 |
| `fovH` / `aspect` / `fovV` | 镜头参数（`fovV` 由 `fovH` 与 `aspect` 推出） |
| `opacity` / `enabled` / `selected` | 状态 |
| `camera` | 内部 `THREE.PerspectiveCamera`（投影用） |
| `texture` / `video`（get） | 当前画面纹理 / 视频元素 |
| `group` / `sprite` | three 分组（视锥、图标、立杆都在里面）/ 图标精灵 |

**方法**

| 方法 | 说明 |
| --- | --- |
| `setPose(pos, target)` | 换机位 / 对准点（链式；传 `null` 跳过该项） |
| `setLens({ fovH, aspect, near, far })` | 改镜头参数并重建投影矩阵（链式） |
| `setSource(src)` | 换画面来源：URL / `<video>` / `MediaStream` / `Texture` / `null`（链式；旧的自动释放） |
| `setTexture(texture)` | 直接给纹理（如 `CanvasTexture`），不接管所有权（链式） |
| `setOpacity(v)` | 设投影强度，自动 clamp 到 `0~1`（链式） |
| `setEnabled(on)` | 开关该路投影（链式；关闭时不参与合成、释放阴影图） |
| `setVizVisible({ frustum, icon })` | 分别控制视锥 / 图标显隐 |
| `select(on)` | 选中态：视锥高亮、体脉动（链式） |
| `dispose()` | 释放几何、材质、纹理、视锥与阴影图，并从场景移除 |

---

### 3.5 声明式建场 `buildScene(overlay, cfg)`

一份配置建好地面 + 3DGS + 模型 + 投影机，返回 `{ ground, splats, meshes, projectors }`。

| 字段 | 说明 |
| --- | --- |
| `cfg.ground` | `{ size = 120, color = '#8b8579', roughness = 0.92, metalness = 0.02, y = 0 }`；不给则无地面 |
| `cfg.splat` | 与 `addSplat` 参数相同（`{ url, position, rotationY, scale, depth, depthStride }`）；不给则不加载 3DGS |
| `cfg.meshes` | `addMesh` 参数数组；按顺序并行加载，每项带 `visible` 可选 |
| `cfg.projectors` | `addProjector` 参数数组；缺 `pos` 或 `target` 的项被跳过；第一个自动选中 |

```json
{
  "splat": {
    "url": "../assets/model.splat",
    "position": [-11.5, 0.04, 8],
    "rotationY": 0,
    "scale": 0.82,
    "depth": "auto",
    "depthStride": 3
  },
  "meshes": [
    { "url": "../assets/mesh/demo.glb", "targetHeight": 3.2, "position": [-4, 0, 2], "rotationY": 0 }
  ],
  "projectors": [
    { "id": "cam-a", "label": "CAM-A", "pos": [19.5, 8.4, 18], "target": [-2, 4.2, -6],
      "fovH": 62, "far": 80, "opacity": 0.55, "src": "../assets/video.mp4" }
  ]
}
```

### 3.6 运行时控制（Overlay 方法）

| 方法 | 说明 |
| --- | --- |
| `removeProjector(projector)` | 移除并释放一台投影机 |
| `getProjector(id)` | 按 id 查找投影机，找不到返回 `null` |
| `selectProjector(id)` | 只选中该 id 的投影机（链式；传 `null` 全部取消） |
| `setProjectorViz({ frustum, icon })` | 统一控制所有投影机的视锥 / 图标显隐（链式） |
| `setProjectionOpacity(v)` | 统一设置所有投影机强度（链式） |
| `setProjectionEnabled(on)` | 视频投影总开关（几何照常渲染，链式） |
| `setDepthOcclusion(on)` | 深度融合开关；`false` = 屏幕空间叠加（链式） |
| `setEnvironment(texture, intensity = 0.34)` | 设置环境贴图（链式） |
| `markOccluder(root)` | 把 `root` 下所有 Mesh 加入 `SHADOW_LAYER`，参与投影遮挡（返回 `root`） |
| `addPickable(obj)` | 注册为 `pick()` 可命中对象（返回 `obj`） |

### 3.7 拾取与投影映射

| 方法 | 返回 |
| --- | --- |
| `rayAt(clientX, clientY, { overlayLayer = false })` | `THREE.Raycaster`（从屏幕发射到场景；`overlayLayer: true` 时连带命中叠加层图标） |
| `pick(clientX, clientY, { projectors = true, objects })` | `null` \| `{ type: 'projector', projector }` \| `{ type: 'surface', point, normal, object, distance }` |
| `rayFromProjector(projector, ndcX, ndcY)` | `THREE.Raycaster`（投影机画面 NDC `[-1,1]` → 世界射线） |
| `projectToProjector(point, projector)` | `{ u, v, inside }`：世界点投到该机画面的 UV 及是否在画幅内 |

### 3.8 相机与坐标

| 方法 | 说明 |
| --- | --- |
| `overlay.flyToPose(pos, target, { duration = 1.5 })` | 飞行动画到某空间位姿（局部坐标；也接受 `Vector3`） |
| `overlay.setPose(pos, target)` | 立即跳到某位姿 |
| `overlay.flyToDegrees(lon, lat, height, headingDeg = 0, pitchDeg = -30, { duration = 1.5 })` | 按经纬度飞行（宿主数据是地理坐标时用） |

**`GeoFrame`（`overlay.geo`）**

```js
const geo = new GeoFrame({ lon, lat, height });  // height 默认 0
```

| 方法 | 说明 |
| --- | --- |
| `toEcef(v, out?)` | three 局部坐标 → `Cesium.Cartesian3` |
| `toLocal(c, out?)` | `Cesium.Cartesian3` → `THREE.Vector3` |
| `dirToLocal(c, out?)` / `dirToEcef(v, out?)` | 方向向量换算（归一化） |
| `heightOf(c)` | ECEF 点相对原点的椭球高（米） |
| `fromDegrees(lon, lat, height = 0, out?)` | 经纬度 → three 局部坐标 |
| `origin` / `cartesian` | 原点经纬度 / 原点的 ECEF 坐标 |

### 3.9 影像底图 `applyImagery(viewer, cfg)`

只往 `viewer.imageryLayers` 加影像，**不换地形**（globe 仍是椭球面，三维物体落点与深度链路不受影响）。

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `provider` | `'none'` | `'none'` / `'tianditu'` / `'url'` |
| `key` | – | 天地图 tk；优先级：地址栏 `?tk=` > `localStorage('tdt-tk')` > 此参数 |
| `scheme` | `'w'` | `'w'` 球面墨卡托 / `'c'` 经纬度 |
| `layer` | `'img'` | 天地图图层名（影像 `img`、注记 `cia` 等） |
| `annotation` | `false` | 是否叠加天地图注记层（`cia`） |
| `maximumLevel` | `18` | 最大瓦片级别 |
| `tint` | – | `{ brightness, contrast, saturation, gamma }` 图层调色 |
| `url` | – | `provider: 'url'` 时的瓦片 URL 模板 |

返回 `{ ok, reason, layers, source }`。

### 3.10 底层导出（按需使用）

| 导出 | 说明 |
| --- | --- |
| `SplatDepth.fromSplat(url, { stride = 3 })` | 从 `.splat` 抽样生成深度代理（HTTP Range 只取前 1/stride，服务器不支持 Range 时退回整文件） |
| `SplatDepth.load(url)` | 读离线 `depth.bin`（16 B/点：n×3 个 f32 位置 + n 个 f32 半径） |
| `SplatDepth.fromBuffer(arrayBuffer, stride = 3)` | 从 `.splat` 字节流抽样 |
| `SplatDepth` 实例 | `setSize(w, h)` / `render(renderer, camera, mesh)` / `depthTexture` / `dispose()` |
| `loadSplats(overlay, opts)` | 等价 `overlay.addSplat()` 但不登记到 `overlay.splats`（需要自己管生命周期时用） |
| `loadExternalMesh(url, opts)` | 只加载不注册（见 3.3） |
| `projectorIconTexture(label, color)` | 生成投影机图标纹理 |
| `ProjectionShadow` / `SHADOW_LAYER` | 投影机视角深度图与「参与遮挡」图层常量 |
| `Compositor` | 合成器（深度反投影 + 多路投影接力），一般不用直接碰 |
| `isVisible(obj)` | 对象及其所有祖先都 `visible` 才返回 `true`（隐藏父分组也会生效） |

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
