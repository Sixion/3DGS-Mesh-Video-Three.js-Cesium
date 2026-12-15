# 3DGS × Mesh × 监控视频投影融合演示

> 演示场景为程序化生成的历史街区（楼阁 / 牌楼 / 店铺 / 城墙），不指向任何具体景区。

基于 **Cesium + three.js** 的同一场景融合展示：程序化 Mesh 古建（楼阁 / 牌楼 / 店铺 / 城墙）与
**3DGS 实景重建点云**（Spark 渲染）落在同一地理场景中，并把**监控相机画面按深度反投影贴合到三维表面**，
实现"场景 ↔ 视频"双向联动。

![全景](screenshots/01-全景.png)

| 3DGS 近景 | 投影贴合 |
|---|---|
| ![3DGS](screenshots/02-3DGS近景-Spark.png) | ![投影](screenshots/03-投影贴合点云.png) |

> 全部运行时资源本地化（`vendor/`），无外网依赖，`python -m http.server` 起服务即可运行。

融合能力本身已经抽成**可移植插件**（`src/plugin/`）：只依赖一个已有的 `Cesium.Viewer` + 一个经纬度原点，
不建 viewer、不接管地形影像与控件。它同时是一个 **npm 包 `@sixion/geothree-overlay`**，三种消费方式：

| 方式 | 适合 | 示例 |
| --- | --- | --- |
| **npm 包** | 已有 Vite/Webpack 等项目 | [`examples/npm-consumer/`](examples/npm-consumer/)（`npm install` 后从包名 import） |
| 整目录拷贝 | 想改插件源码 | 把 `src/plugin/` 拷进项目，相对路径 import |
| importmap + vendor | 零构建、纯静态托管 | [`examples/host-cesium.html`](examples/host-cesium.html) |

**技术路线、设计思想与实现原理见[第 2 章](#2-技术架构与设计原理)**，接入写法见 [2.9](#29-接入写法)。

---

## 1. 运行

```bash
git clone https://github.com/Sixion/3DGS-Mesh-Video-Three.js-Cesium.git
cd 3DGS-Mesh-Video-Three.js-Cesium
python -m http.server 8080     # Windows 也可双击 start.bat
# 完整演示：http://127.0.0.1:8080/index.html
# 接入示例：http://127.0.0.1:8080/examples/host-cesium.html
```

必须通过 HTTP 访问（Cesium 的 Worker/Assets 与 ES Module 都不支持 `file://`）。

想验证「深度代理用 HTTP Range 分段读取」这条路径，可以用自带的静态服务器（8898 端口，支持 Range）：

```bash
node tools/serve-range.mjs
```

### 仓库里有什么 / 没有什么

| 内容 | 是否入库 | 说明 |
|---|---|---|
| `src/`、`styles/`、`index.html`、`tools/` | ✅ | 全部源码与转换脚本 |
| `vendor/`（Cesium / three / Spark） | ✅ | 28 MB，保证 clone 下来即可运行 |
| `assets/model.splat` | ✅ | 59 MB，1,933,549 个高斯的最终渲染资产 |
| `assets/video.mp4` | ✅ | 1.8 MB 演示视频 |
| `screenshots/` | ✅ | 说明文档引用 |
| `2c11a903.ply` | ❌ | 439 MB，超出 GitHub 单文件限制；需自备 |
| `assets/gauss.bin` | ❌ | 60 MB 中间产物，可由脚本从 PLY 重建 |

换模型或重建点云时，把原始 PLY 放到仓库根目录，再跑：

```bash
node tools/convert_ply.mjs 2c11a903.ply 1947063 3.4 "0,0,-1.5707963"
node tools/convert_splat.mjs assets/gauss.bin assets/model.splat
```

> `assets/model.splat` 为 59 MB，超过 GitHub 建议的 50 MB（未超 100 MB 硬限制）。
> 若后续频繁改动，建议改用 Git LFS：`git lfs track "*.splat"`。

---

## 1.1 真实资产接入

### 3DGS：`2c11a903.ply` → `assets/model.splat`（Spark 渲染）

原始文件是 INRIA 3DGS 训练输出（1,947,063 个高斯、59 个 float 属性、459 MB）。
运行时用 **Spark**（`@sparkjsdev/spark` 2.4，World Labs 的 three.js 3DGS 渲染库）加载，
它做 EWA 协方差投影 + 全局深度排序 + 每点椭球，比手写点精灵质量高一个档次。

两步转换：

```bash
# 1) PLY → 紧凑二进制（采样 / SH-DC 转色 / 坐标转正 / 归一化）
node tools/convert_ply.mjs 2c11a903.ply 1947063 3.4 "0,0,-1.5707963"
# 2) 紧凑二进制 → 标准 .splat（32 B/点，Spark 直接吃）
node tools/convert_splat.mjs assets/gauss.bin assets/model.splat
```

这条命令**只产出 `.splat`**。深度代理（投影遮挡用）运行时直接从 `.splat` 抽样，
不再需要单独的离线文件，也就没有"模型换了、depth.bin 忘了换"的问题。
确实需要预生成时加 `--depth`，产物为同目录下的 `<同名>.depth.bin`（16 B/点，按 1/3 抽样）。

- **坐标**：三轴直方图判断原始“上”为 `-x`（地面点堆在 x 最大处），绕 Z 轴 -90° 转正后落地、按高度归一化到 3.4 m。
- **四元数**：PLY 是 `(w,x,y,z)`，three / .splat 是 `(x,y,z,w)`；顺序错了会得到针状伪影。
- **颜色**：SH DC → `0.5 + 0.28209·f_dc` 得照片值，再按 `pow(c,1.25)·0.75` 压高光——
  3DGS 直出比 PBR 场景亮一档，不压就会整片“爆白”。
- **不透明度**：`sigmoid(opacity) × 1.75`。这个扫描点密度偏低，原始 alpha 叠加后仍是半透明，
  放大后表层几个 splat 就能累积到不透明，避免“透出背面”。
- **清理 floaters**：3DGS 训练会留下尺度异常大的高斯（直径可达 1 m），在场景里表现为
  半透明白色大圆盘。按尺度分位裁剪：`> 0.05 m` 丢弃（0.7%），`0.04~0.05 m` 压到 0.04 并降 alpha。

> 换成别的 3DGS 模型只要两步：按上面的命令重新生成 `model.splat`，再到
> `src/config/scene.js` 的 `splats` 里改 `url / position / rotationY / scale`。
> 深度代理（投影遮挡用）直接从 `.splat` 自动抽样，**不需要单独的 `depth.bin`**。

#### 为什么换成 Spark

手写渲染器（`src/scene/splats.js`，仍保留作回退）用点精灵画圆盘，为了不透明必须写深度，
于是每个像素只剩最前的一个点，近景能看到“圆片鳞片”；改成半透明又会透出背面。
Spark 走标准 3DGS 路径（半透明 alpha 累积 + EWA 椭圆），同一点云细节丰富得多。

代价与对策：
- Spark 默认半透明，稀疏点云会“透”，所以转换阶段把 alpha 提高 1.75 倍；
- 需要 `three/addons/postprocessing/Pass.js`（已随 vendor 提供）；
- 193 万点排序是 CPU worker 的活，`minSortIntervalMs` 限到 120 ms；低配机器可把采样点数降到 60~80 万。

#### 视频投影的遮挡：点云深度代理（运行时自动生成）

Spark 是「逐点 alpha 累积 → 全屏合成」的路径，**从不向主深度缓冲写点云表面深度**。
而视频投影的每个像素都要**由深度反推世界坐标**再求投影机 UV：
拿不到点云深度时，模型像素会被当成"背后的墙面/地面"，UV 按背景算，
画面就贴着背景铺过去 —— 表现就是**投影穿过模型、模型像没挡住一样**。

所以单独出一张点云深度图（`src/plugin/splatDepth.js`）：

- 深度代理由 `.splat` 自动抽样（每 `depthStride` 点取 1 个，只留点中心与半径），
  运行时用 `THREE.Points` 渲一张纯深度图、一帧一次，开销很小；
- 抽样时走 HTTP Range 只下载文件前 1/3（59 MB → 19.7 MB）；服务器不支持 Range
  （如 `python -m http.server`）时退回整文件读取，结果一致；
- 点与点之间有 1~2 像素缝隙，合成里再做 3x3 最小值滤波把缝补上，遮挡边界才连续；
- 合成时取 `min(几何深度, 点云深度)` 重建世界点，点云像素于是用**自己的表面深度**求 UV；
- 图层开关关闭 3DGS 时自动停用这张贴图。

深度代理与模型同源，换 3DGS 模型时不会出现"忘了同步 depth.bin"的问题。
`splats.depth` 仍可显式写成某个 `.bin` 路径（自己用 `--depth` 预生成的），默认 `'auto'`。

同时把 `SparkRenderer` 的 `depthWrite` 关掉：它的最终产物是一张全屏 quad，
开深度写入只会把 quad 自己的 z 塞进深度纹理，反而污染主深度。

![开启点云深度遮挡：投影贴在模型表面](screenshots/03-投影贴合点云.png)
![关闭点云深度遮挡：投影穿过模型](screenshots/04-关闭点云深度对照.png)

### 投影机方向的遮挡（阴影）

上面解决的是「用哪个深度求 UV」，但投影本质上是一束光：3DGS 模型和建筑挡在
投影机与地面之间时，背后的地面应该处在阴影里，否则画面会从模型旁边"穿过去"照亮它。

`src/plugin/projectionShadow.js` 从选中通道的相机再渲一张深度图：

- 用 layer 2 单独标记投影体（Mesh / 原生点云 / 3DGS 深度代理），与场景主渲染的 0/1 图层互不干扰，
  Spark 的全屏合成、视锥、图标都不会进阴影图；
- 合成时把重建出的世界点投回投影机深度图，用**线性距离**比较（透视深度非线性，直接比
  `[0,1]` 会把近处几厘米的偏差误判成遮挡），容差 0.45 m，2×2 PCF 软化边缘；
- 关闭「深度融合」或「视频投影」时自动停用，关闭 3DGS 图层时点云也不再投影阴影。

![开启投影机遮挡](screenshots/05-投影遮挡开启.png)
![关闭投影机遮挡：模型背后的地面被照亮](screenshots/06-投影遮挡关闭.png)

### 视频：`32fd0bd5…raw.mp4` → `assets/video.mp4`

- 1280×720、8.5 s 循环；用 `<video muted loop playsinline>` 解码（Chrome 允许静音自动播放）。
- 每路通道把视频帧 `drawImage` 到 640×360 的画布，叠加时间码 / REC / PTZ 等 OSD，
  生成 `CanvasTexture` 供「视频面板」与「三维投影」共用同一份画面。
- 投影仍走深度反投影管线：视频随表面起伏贴合，随视角变化透视正确。
- 换成真实 RTSP 流时，把 `<video>` 换成 WebRTC/HLS 播放器即可，`feed.setVideo(videoEl)` 接口不变。

---

## 1.2 配置层：换模型 / 换视频 / 换场地

所有可调参数集中在 `src/config/`，业务代码里不再有模型路径与落位硬编码：

| 文件 | 管什么 |
|---|---|
| `src/config/scene.js` | 地理原点、默认视频、3DGS（url / 落位 / 姿态 / 缩放 / 深度代理）、外部 Mesh 列表、示例古树 |
| `src/config/channels.js` | 4 路相机位姿（`pos / target / fovH / far`）—— 决定视频投到哪一面 |

常见操作：

- **换 3DGS**：生成新的 `model.splat` → 改 `SCENE.splats` 的 `url` 与 `position`（可顺手调 `scale`、
  用 `rotationY` 转向）。深度代理自动跟随；场地里的采集范围框、`anchors`、监控画面里的点云团
  都从 `position` 推导，不用再改 `site.js`。
- **换 / 加 Mesh**：往 `SCENE.meshes` 数组里加一项（`url / targetHeight / position / rotationY`）。
  多个模型可共存，左侧「外部模型」开关整体控制，单项可用 `enabled: false` 默认隐藏。
- **换视频**：运行时在界面上给每一路单独选文件；换默认演示视频改 `SCENE.video.defaultSrc`
  （或直接同名覆盖 `assets/video.mp4`）。
- **换场地**：改 `SCENE.origin` 的经纬度，再把 `channels.js` 的机位调到新场地坐标。

程序化建筑群（`src/scene/site.js`）仍是代码生成、不在配置里；它接受 `gsPos / treeAt`，
用于把 3DGS 范围框与监控画面代理对齐。

> 想把「配置驱动」用到别的项目里：`src/plugin/scene.js` 的 `buildScene(overlay, config)` 吃一份
> 结构相同的 JSON（见 `examples/scene.json`），加载地面 / 3DGS / GLB / 投影机，不需要写业务代码。

## 1.3 影像底图（无高程）

只铺影像，**不引入地形高程**：`terrainProvider` 仍是 `EllipsoidTerrainProvider`，
地面还是 `y = 0` 的平面，所以三维物体的落位、视频投影、遮挡判定全都不受影响。
影像走 Cesium 自己的渲染管线，不参与 three 的深度缓冲，也就不需要同步到投影链路。

```js
// src/config/scene.js
imagery: {
  provider: 'tianditu', // 'tianditu' | 'url' | 'none'
  key: '',              // 天地图 tk
  layer: 'img',         // img 卫星影像 / vec 矢量 / ter 地形晕渲
  scheme: 'w',          // 'w' Web 墨卡托（推荐）/ 'c' 经纬度
  annotation: true,     // 叠加中文注记
  tint: { brightness: 1.5, contrast: 1.1, saturation: 1.12 }, // 影像调色
}
```

**tk 的三种填法**（优先级从高到低）：地址栏 `?tk=xxx` → `localStorage['tdt-tk']` →
配置文件的 `key`。没配 tk 时不会报错：不加图层、开关置灰、提示一次，场景保持原来的纯色地面。

**坐标系**：天地图影像本身就是 CGCS2000，与本项目 `origin` 的经纬度同一基准，
不需要额外转换（CGCS2000 与 WGS84 的椭球差异在厘米级）。`scheme: 'c'` 的经纬度瓦片同样可用。

| 俯瞰：真实航拍铺开，建筑落在影像上 | 「场地铺装」开：石板广场 |
|---|---|
| ![卫星底图俯瞰](screenshots/13-卫星底图-俯瞰.png) | ![场地铺装开](screenshots/14-场地铺装-开.png) |
| **「场地铺装」关：露出卫星影像** | 同一视角，两图只差一个开关 |
| ![场地铺装关](screenshots/15-场地铺装-关.png) | |

注意两点：

- 场地地面是 three 的几何（140×140 石板广场 + 半径 420 的外围渐隐大地），会盖住影像。
  图层控制里的 **「场地铺装」** 开关就是关它：关掉后场地内直接露出航拍，随时可再打开。
- **天地图 `img` 最高 18 级**（约 0.6 m/像素）：从几十米高看很清晰，贴到地面 1~2 m 的近景会糊，
  这是瓦片层级的上限，不是渲染问题。需要更近的细节只能换更高分辨率的影像源（`provider: 'url'`）。
-  `img` 瓦片本身偏暗（灰绿调），靠 `tint.brightness` 提亮；默认 1.5，调到 2.4 左右开始过曝。
- 没有高程，山体/坡地的影像会按椭球面铺开，起伏区域会有正射位移；平坦城区基本无感。
- 程序化建筑是**虚构布局**，不会与真实航拍里的房屋轮廓重合；要严格套合需按实景建模。

---

## 2. 技术架构与设计原理

```
Cesium Viewer（地理底图 / 相机 / 交互）      ← 地理坐标真值
        │  每帧读取 positionWC / directionWC / upWC / 投影矩阵
        ▼
three.js 叠加层（透明 canvas，与 Cesium 逐像素对齐）
        ├─ Mesh 建筑群（程序化，阴影 / PBR / 程序纹理）
        ├─ 3DGS 点云（Spark：EWA 投影 + 深度排序 + alpha 累积）
        ├─ 监控通道（视锥线框 / 图标 / 相机位姿）
        ▼
离屏 RT（HalfFloat 色彩 + DepthTexture）
        ▼
深度融合合成：用深度重建世界坐标 → 反投影到通道相机 → 叠加视频
        ▼
叠加层（视锥 / 图标 / 定位标记）→ 屏幕
```

### 关键点

| 需求 | 实现 |
| --- | --- |
| 与 Cesium 像素级对齐 | 从 `camera.frustum.projectionMatrix` 反解竖直 FOV，重建 three 相机投影（近远平面可控），位置/朝向/up 全部来自 Cesium |
| 帧驱动 | 默认 `drive:'postRender'` 寄生宿主循环（宿主什么都不用改）；换成 `'raf'` 则由插件开一条 rAF 统一驱动「先 Cesium、后 three」。`maxFps` 收口，宿主一帧多次 render 时不会重复跑整条管线 |
| 3DGS 与 Mesh 融合 | Spark 每帧按视空间深度做全局排序并与 Mesh 做深度测试；点云表面深度另由 `splatDepth` 出一张 depth 贴图，与场景深度取近者 |
| 视频投影贴合 | 屏幕像素由 `min(几何深度, 点云深度)` 重建世界点 → `P·V`（相机通道）得到画面 UV → 采样视频；因此画面随视角正确透视、随表面起伏弯折，点云也能挡住它背后的投影 |
| 深度融合 / 遮挡 | 只取最前表面深度，前景物体自然挡住后方投影；关闭"深度遮挡"后退化为固定距离的屏幕空间叠加（对比演示） |
| 投影强度 | 强度滑块是「光 → 成像」的过渡：中档只叠一层受反照率调制的投影光（保留石面细节），拉满时完全成像；同时按强度补足 alpha，避免叠加画布被 Cesium 底图稀释（这是"拉满还是透明"的真因） |
| 视锥定位 | 由相机位姿 + FOV 生成线框与半透明体，选中通道高亮并脉冲 |
| 双向联动 | 场景点→可见通道（视锥内 + 遮挡测试 + 光轴角度打分）；画面点→射线求交定位空间点 |
| 多路同时投影 | 合成器逐路做一趟全屏 pass（世界颜色经两张 RT ping-pong 接力），每路带自己的 `P·V` 与自己的投影机深度图；因此叠加后每一路的贴合与遮挡互不干扰 |
| 多路视频源 | 每个通道各持一个 `<video>`；静态服务器不支持 Range 时浏览器不可 seek，所以演示里用「同一帧取不同窗口」区分四路取景（`feed.js` 的 `VIDEO_CROPS`） |

### 分层：引擎 / 内容 分开

```
宿主 Cesium 项目（viewer、影像、地形、相机、自己的 UI 与业务）
        │  只传一个 viewer + 一个经纬度原点
        ▼
src/plugin/  ── 引擎，不含任何业务与 UI
        ├─ Overlay        透明画布 / 相机跟随 / 帧驱动 / 合成 / 拾取
        ├─ Projector      投影机（相机 + 画面 + 遮挡深度图 + 视锥）
        └─ addSplat / addMesh / buildScene   三类内容
        ▲
        │  这片街区的内容全在 demo 侧
src/main.js + src/scene/*   建筑、通道、监控画面、面板、拖动编辑
```

引擎这一层没有任何 `main.js` 的东西：不知道有 4 路通道、也不含 UI。
所以它可以整目录拷到别的项目里，用一个原生 `Cesium.Viewer` 就能跑起来。

### 2.1 设计思想：为什么是这条技术路线

这个项目要同时满足三件事，它们彼此之间有天然矛盾：

1. **地理真值**由 Cesium 提供（WGS84 坐标、影像、地形、相机交互）；
2. **精细三维内容**里有一部分是 AI 重建的 **3DGS 半透明点云**，不是传统 Mesh；
3. **视频投影**要求「每个屏幕像素反推出它落在哪个三维表面上」，这必须能逐像素采到深度。

由此确定了四条路线决策，整份代码都是这四条的自然推论：

| 决策 | 选择 | 理由 / 代价 |
| --- | --- | --- |
| 与宿主的关系 | **叠加层，不接管** | 只在 `viewer.container` 里叠一张透明 canvas（`alpha:true` + `premultipliedAlpha:true`），相机每帧同步。宿主零改动，影像/地形/控件/交互全归 Cesium。**代价**：three 内容与 Cesium 地形、Entity 之间不做深度互遮挡（见[第 5 章](#5-已知限制)）——本场景是平坦场地，可接受 |
| 两个引擎的耦合方式 | **两个 WebGL 上下文 + 相机同步** | three 用自己的 renderer/canvas，不共享 Cesium 的 GL 上下文。像素对齐靠三件事：位置/朝向/up 全取自 Cesium 相机、FOV 从 Cesium 投影矩阵反解、near/far 自己收口。这样插件与 Cesium 版本/渲染节奏彻底解耦 |
| 视频投影放哪边 | **必须在 three 侧** | 需要两样只有 three 管线才拿得到的数据：① 可采样的**主深度缓冲**（按像素反投影世界点）；② **投影机视角深度图**（判断光被谁挡）。Cesium 的模型渲染在自己的上下文里，两者都拿不到——所以外部 glTF 也要在 three 里再加载一遍（见 [4.1](#41-换成外部-mesh-模型)） |
| 3DGS 怎么渲染 | **Spark + 独立深度代理** | Spark 走 EWA 协方差投影 + 全局深度排序 + alpha 累积，比手写点精灵（写深度会看到圆片鳞片、半透明会透出背面）质量高。**代价**：Spark 不写主深度缓冲 → 必须另渲一张点云深度图，否则投影会按「点云背后的背景」求 UV，表现为穿过模型 |

一句话概括设计思想：**Cesium 管「在哪里」，three 管「是什么样」，深度把两者缝起来，而所有投影/遮挡问题最终都归结为「这个像素对应的世界点到底在哪」。**

### 2.2 坐标与相机：两套引擎如何像素级对齐

**坐标约定**：three 侧 `x = 东、y = 上、z = 南`（右手系，因为 ENU 里 `e × u = −n`）。`GeoFrame`（`geo.js`）用
`Cesium.Transforms.eastNorthUpToFixedFrame` 建 ENU ↔ ECEF 的互逆矩阵：

```
toEcef(v):  局部 (x, y, z) → ENU (x, −z, y) → 乘 enuToEcef → ECEF
toLocal(c): ECEF → 乘 ecefToEnu → ENU (e, n, u) → 局部 (x, y, z) = (e, u, −n)
```

一套场景对应一个 `origin`，所以 `GeoFrame` 做成**实例**而非模块单例——同一个页面可以挂多个不同原点的 overlay。天地图影像是 CGCS2000，与 WGS84 的椭球差异在厘米级，可直接混用；真正的误差来源是「1985 国家高程基准 vs 椭球高」，与这里的换算无关。

**相机同步**（`_syncCamera()`）每帧做三件事：

- `camera.positionWC` → `toLocal` → three 相机位置；`directionWC` / `upWC` → `dirToLocal` → `up` + `lookAt(position + direction)`；
- **FOV 反解**：从 Cesium 投影矩阵的 `P[5]` 得 `fovY = 2·atan(1/|P[5]|)`，于是屏幕映射逐像素一致；
- **深度范围自己控**：`near = 0.35`、`far = 800`（可配），不用 Cesium 的远裁剪面——Cesium 的 far 动辄上亿，会把深度精度吃光（见 [2.6](#26-深度精度为什么-far-要收为什么要存线性距离)）。

拾取用同一个 `three.camera` 发 `Raycaster`，所以「看到的」和「点到的」天然对齐；RT 尺寸取 `drawingBufferSize`，保证离屏缓冲与画布同分辨率。

### 2.3 帧驱动与一帧内的执行顺序

**两种驱动**（`drive` 参数）：

- `postRender`（默认）：寄生在宿主的 `viewer.scene.postRender` 事件上。宿主无论用默认循环、`useDefaultRenderLoop=false`、`requestRenderMode` 还是多视口，插件都能跟对帧，且**不用改宿主一行代码**。
- `raf`：插件自己开一条 `requestAnimationFrame`，先 `viewer.render()`（相机状态在这一步定稿）再跑 three 管线，两层面零延迟；此时可选择接管宿主的渲染循环。

两种模式都按 `maxFps`（默认 60）收口，并有 `_inFrame` 重入保护——宿主一帧里可能触发多次 `postRender`，不收口会把整条管线重复跑满主线程。

**一帧内的严格顺序**（`_frame()`）：

```
1. _syncCamera                          相机同步（位置 / 朝向 / FOV）
2. projectors.updateMatrices / updateViz 投影机矩阵与视锥可视化
3. emit 'beforeRender'                  宿主更新自己的内容（动画、监控画面、点云排序）
4. splatDepth.render                    3DGS 表面深度图（仅当 3DGS 可见）
5. projectionShadow.render ×N           每台参与投影的相机各出一张「投影机深度图」
6. compositor.renderWorld               layer 0 → 颜色 RT + 主深度纹理
7. compositor.composite                 逐路全屏合成视频 → 画布
8. compositor.renderOverlay             layer 1 标记（不清屏，压在最上层）
9. emit 'afterRender' / FPS 统计
```

顺序不能换：深度图必须在世界渲染前算好；合成必须读世界 RT；叠加层必须最后画且不清屏。

### 2.4 深度体系：三张深度图各管什么

这是整套设计的核心。**所有投影与遮挡问题都在这三张图上做判定**：

| 名称 | 载体 | 存的是什么 | 谁写入 | 回答的问题 |
| --- | --- | --- | --- | --- |
| `tDepth`（主深度） | `compositor.depthTexture`，`DepthTexture` / `UnsignedInt` | 窗口深度 `[0,1]` | layer 0 的 **Mesh**（3DGS 不写） | 观察方向：这个屏幕像素对应的世界点在哪 |
| `tSplatDepth`（点云深度） | `SplatDepth.rt` 的颜色纹理 R 通道，HalfFloat | 窗口深度 `gl_FragCoord.z`（`uLinMode=0`），与 `tDepth` **同量纲**，可直接 `min()` | 抽样后的点云点精灵（强制写深度） | 观察方向：3DGS 像素要用**自己的表面深度**求 UV，而不是背后背景 |
| `tProjDepth`（投影机深度） | `ProjectionShadow.rt` 的颜色纹理 R 通道，HalfFloat | **线性距离 / far**（`uLinMode=1`） | layer 2 的 Mesh + 点云代理，从**投影机视角**渲染 | 投影方向：这束光在到达该表面前有没有被挡住 |

两个关键设计点：

- **深度写进颜色纹理，而不是直接采样 DepthTexture**：部分 WebGL2 组合下 `sampler2D` 采 `DepthTexture` 会返回 0，导致遮挡判定整片失效。颜色纹理可移植得多。
- **「观察方向」与「投影方向」是两个独立问题**：前者决定视频贴在哪（贴合），后者决定哪块地面该处在阴影里（遮挡）。两者用不同的深度图、不同的比较方式，不要混为一谈。

`SplatDepth` 由 `.splat` 运行时自动生成：`depthStride=3` 抽样、点半径乘 `sqrt(stride)` 放大防漏缝，HTTP Range 只下载文件前 1/3（`tools/serve-range.mjs` 支持；普通静态服务器会回退到整文件读取，结果一致）。

### 2.5 视频空间投影：从屏幕像素到投影机 UV

合成着色器（`compositor.js` 的 `COMPOSITE_FRAG`）对**每个有几何体的像素**做下面这套计算：

**① 取该像素的最前表面深度**

```
d = tDepth(uv)
若中心像素确有点云覆盖（tSplatDepth(uv) < 0.9999）：
    d = min(d, splatDepth(uv))     // splatDepth = 3×3 邻域最小值，补点间 1~2 px 缝隙
```

注意「覆盖判定」用**中心像素**、`min` 滤波只用于**取更准确的深度**：若把滤波结果拿来扩大覆盖范围，点云深度会扩散到相邻 Mesh 像素，视频会整体错位、穿到建筑背面。

**② 由深度重建世界点**（深度融合开启时）

```
ndc   = (2u−1, 2v−1, 2d−1, 1)
view  = P⁻¹ · ndc;   view /= view.w
world = camera.matrixWorld · view        // uInvProj = P⁻¹, uInvView = matrixWorld
```

关闭深度融合时退化为 `world = 相机位置 + 视线方向 × 16 m`（固定距离的屏幕空间叠加，会穿透前景物体——这是给对比演示用的）。

**③ 投回投影机求 UV**

```
clip = P_proj · V_proj · world
uv_p = (clip.xy / clip.w) * 0.5 + 0.5       // 落在 [0,1] 内才采样视频，边缘 smoothstep 羽化
```

**④ 投影方向遮挡判定**（`projectorVisibility`）

```
recvZ = projLinear(pc.z*0.5+0.5),  projLinear(d) = n·f / (f − d·(f−n))
bz    = tProjDepth(uv_p) · far                  // 该方向记录的最近表面
bz ≈ far           → 投影机看不到这个面（背面）→ 不给投影
bz + bias < recvZ  → 被挡住（2×2 PCF 软化边缘）
bias  = clamp(0.10 + 斜率·0.5, 0.10, 0.45)      // 斜率自适应，避免墙面斜条纹
```

这里**不用 `dFdx` 求几何法线**来剔除背面：软件渲染下导数恒为 0 或 NaN，会把整面墙误剔除。改用「阴影图里有没有该面的深度」作判据，既可靠又顺带解决了背面问题（阴影图用 `FrontSide`，背面不写深度）。

**⑤ 混合**：投影亮度随投距缓慢衰减（30→100 m 降到 0.2），按表面反照率调制以保留石面纹理，强度随滑块渐进（中档只叠一层光，拉满才完全成像）。最后 `alpha = max(alpha, strength × 1.7)` 补足覆盖处的 alpha——叠加画布是与 Cesium 按 alpha 混合的，点云自身 alpha < 1 时投影会被底图稀释，这正是「强度拉满仍显透明」的真因。

### 2.6 深度精度：为什么 far 要收、为什么要存线性距离

透视投影下，窗口深度与视空间距离 `z` 的关系是：

```
d_win = f/(f−n) − f·n / ((f−n)·z)          // z = n → 0, z = f → 1
```

绝大多数精度都堆在近处，`far` 越大、远处挤得越狠：

- `far = 6000` 时，30 m 处的深度误差约 **0.9 m**，投影会系统性错位；收到 `far = 800` 后误差降到可接受范围。这就是 `Overlay.far` 默认 800、并反复强调「按场景尺度收」的原因。
- HalfFloat 存**窗口深度**时，在 0.99 附近的量化步长约 `5×10⁻⁴`，换算到 30 m 处是 **1 m 以上**的误差——固定 bias 和斜率 bias 都盖不住，会把整面墙系统性地误判成「被遮挡」。

**对策：需要比较远近的地方一律改存「线性距离 / far」**：

```
lin = n·f / (f − d_win·(f−n))       // 反解回米，再除以 far 存进 HalfFloat
30 m / far=100 m = 0.3 处，HalfFloat 精度约 2 cm —— 判定才可靠
```

有个容易踩的坑：`gl_FragCoord.z` **本身已是 `[0,1]` 窗口深度**，代入上式时不能再 `×2−1`；一旦当成 `[-1,1]` 的 NDC，远近关系会整体反掉。

于是形成两套口径：`tDepth` 用 `UnsignedInt` 的深度纹理（窗口深度精度足够，且要与点云深度直接 `min`）；`tProjDepth` 用 HalfFloat 颜色纹理存线性距离（需要跨表面比较精度）。`SplatDepth` 同一张贴图在两种场合切换 `uLinMode`：主合成输出窗口深度与 `tDepth` 同量纲，写进阴影图时切到线性距离/far，否则点云像素与 Mesh 像素量纲不一致，遮挡判定会整体错乱。

### 2.7 图层分工：layer 0 / 1 / 2

three 的 `layers` 机制把三类内容彻底隔离，避免「全屏合成 quad、视锥、图标混进深度图」：

| layer | 内容 | 渲染时机 | 特点 |
| --- | --- | --- | --- |
| **0** | Mesh 建筑、GLB、地面、3DGS | `renderWorld` → 颜色 RT + 主深度 | 唯一参与深度重建的层，写颜色 + 深度 |
| **1**（`OVERLAY_LAYER`） | 视锥线框、图标、选中环、定位标记 | `renderOverlay`，`autoClear=false` | 合成之后单独画，**刻意设计为永不被遮挡** |
| **2**（`SHADOW_LAYER`） | `markOccluder()` 标记的 Mesh、点云代理 | 每台投影机的 shadow pass | 只写深度；`FrontSide` 使背对投影机的面不写深度，从而正确判为阴影 |

同一个 Mesh 可以同时属于 0 和 2：注册时用 `layers.enable(SHADOW_LAYER)`（而非 `set`）叠加标记，主渲染与阴影渲染互不干扰。阴影图背景填 1.0（最远），未被覆盖的方向不会被误判成很近的遮挡物。

### 2.8 多路同时投影：逐路全屏 pass 与 ping-pong

多路投影**不是**把视频先拼成一张再投，而是每路各跑一趟全屏合成：

```
第 i 路：读「上一路的输出纹理」→ 叠加本路视频 → 写到下一张缓冲（ping-pong，两张 acc 交替）
最后一路 → 直接写到画布；深度纹理始终是世界 RT 的那张（重建世界点用，不随路数变）
```

每路带自己的 `P·V` 矩阵、视频纹理、投影机深度图，因此叠加后每一路的贴合与遮挡互不干扰。路数 > 1 时投影机深度图统一降到 512²（总像素量级不变），退出投影的通道会释放自己的深度图。

### 2.9 接入写法

```js
import { Overlay } from './src/plugin/index.js';

// 宿主自己的 viewer：控件、影像、地形、相机操作都归 Cesium 管，插件不碰
const viewer = new Cesium.Viewer('cesiumContainer', { /* ... */ });

const overlay = new Overlay({
  viewer,
  origin: { lon: 112.17553, lat: 37.20048 },  // 局部 ENU 原点（x 东 / y 上 / z 南）
  far: 800,          // 远裁剪按场景尺度收：越小深度精度越高，投影才不偏
  drive: 'postRender', // 寄生宿主的渲染循环；'raf' 则由插件统一驱动两层
});

await overlay.addSplat({ url: './assets/model.splat', depth: 'auto' });      // 3DGS + 自动深度代理
await overlay.addMesh({ url: './assets/mesh/building.glb', targetHeight: 12 }); // 按高度归一化、落地
const cam = overlay.addProjector({                                           // 一台投影机
  id: 'cam-01', pos: [19, 8, 18], target: [-2, 4, -6], fovH: 62, src: './assets/video.mp4',
});

cam.setSource(nextVideoEl);        // 运行时可换画面：URL / <video> / MediaStream / Texture
cam.setPose(pos, target);          // 运行时可换机位
overlay.setDepthOcclusion(false);  // 深度融合开关
```

| 你想做的事 | 调用 |
| --- | --- |
| 3DGS / GLB 进场景 | `addSplat()` / `addMesh()`，或 `buildScene(overlay, json)` 一次建场 |
| 视频投到三维表面 | `addProjector()` + `setSource()`，每路自带投影机深度图 |
| 让模型挡住光 | `overlay.markOccluder(root)`（内部打 `SHADOW_LAYER`） |
| 点选 / 反查 | `overlay.pick(x, y)`、`projectToProjector()`、`rayFromProjector()` |
| 飞行 / 定位 | `flyToPose()` / `setPose()` / `flyToDegrees()` |
| 自定义绘制 | `overlay.on('beforeRender', fn)`（动画、画面绘制放这里） |

完整的参数 API（每个类 / 方法的全部选项与默认值）与边界说明见 [`src/plugin/README.md`](src/plugin/README.md#3-api-参考)。

示例页这么跑：

```bash
python -m http.server 8080
# http://127.0.0.1:8080/examples/host-cesium.html
```

![接入示例](screenshots/16-接入示例-原生Cesium.png)

这一页面对 Cesium 侧**一行代码都没改**：控件是 Cesium 默认的、影像是 Cesium 的本地世界底图，
插件只是在 `viewer.container` 里叠了一张透明 canvas，把相机每帧同步过来。
3DGS、GLB、两路视频投影全部来自 `examples/scene.json` 这份配置。

演示页用的是同一套引擎，只是内容换成了程序化古建与 4 路通道：

![插件版 3DGS 近景](screenshots/17-插件版-3DGS近景.png)

---

### 目录

```
index.html              界面结构 / importmap
styles/main.css         深色玻璃拟态 UI
examples/               ★ 接入示例：原生 Cesium viewer + 插件（不碰宿主代码）
  host-cesium.html      无构建器版：页面骨架 + importmap
  host-cesium.js        全部逻辑：建 viewer、挂 Overlay、按 JSON 建场
  scene.json            声明式配置：原点 / 3DGS / GLB / 两路投影机
  npm-consumer/         ★ npm 包消费示例：独立 Vite 项目，从包名 import
src/
  plugin/               ★ 引擎 = npm 包 @sixion/geothree-overlay（可整目录拷贝）
    package.json         包元数据：exports / peerDependencies / files
    README.md            插件文档：npm 安装、API、移植清单、发布流程
    LICENSE              随包发布的 Apache-2.0 许可证
    overlay.js           叠加层：画布、相机跟随、帧驱动、内容注册、合成、拾取
    projector.js         投影机：相机 + 画面纹理 + 投影机深度图 + 视锥/图标
    splat.js             3DGS 内容（Spark）+ 深度代理延后加载
    mesh.js              glTF/GLB 加载与归一化
    scene.js             声明式建场：一份 JSON → 地面/3DGS/模型/投影机
    index.js             对外出口（宿主只 import 这一个文件）
    compositor.js        RT + 深度重建 + 多路视频融合
    projectionShadow.js  投影机视角深度图：谁挡住了光
    splatDepth.js        3DGS 表面深度（点云不写主深度缓冲）
    geo.js               ECEF ↔ 局部 ENU
    imagery.js           影像底图（只铺影像、不加高程）
    icon.js              投影机图标（canvas 生成）
  main.js               演示内容：这片街区的建筑、4 路通道、监控画面、面板、拖动编辑
  config/scene.js       ★ 场景配置：原点 / 视频 / 3DGS / Mesh 列表 / 古树
  config/channels.js    ★ 4 路相机位姿（决定视频投到哪一面）
  cesium.js             Cesium viewer 初始化（地理场景那一半）
  textures.js           程序化贴图（石板 / 青砖 / 木格栅 / 瓦垄 / 匾额）
  ui.js                 面板、通道列表、缩略图、时钟
  scene/site.js         楼阁 / 牌楼 / 店铺 / 城墙 / 树 / 行人（并产出监控画面用的代理体积）
  scene/splats.js       点精灵版 3DGS 渲染器（Spark 的回退实现）+ SDF 采样生成点云
  scene/channels.js     把配置里的机位转成向量，给 UI / 监控画面 / 拾取读同一份数据
                        （相机、视锥、图标这些运行时物件由插件的 Projector 提供）
  scene/feed.js         按通道位姿实时绘制"监控画面"（与三维场景共用几何，投影后自然对齐）
assets/                 model.splat（1.9M 高斯）/ video.mp4 / mesh/demo.glb
tools/                  PLY/SPLAT 转换、探测、截图等脚本
```

---

## 3. 交互

- **场景漫游**：左键拖拽环视、滚轮缩放、右键拖拽倾斜（Cesium 相机）；左侧 6 个视角预设一键飞行。
- **模型显隐**：Mesh 建筑群 / 3DGS 重建 / 示例古树 / 视频投影 / 相机视锥 / 相机标识 / 行人。示例古树为离散点精灵，近距离看边缘会有颗粒状缝隙，可用「示例古树」开关单独隐藏。
- **监控通道**：右侧点选通道 → 场景飞到该相机位姿并展开视锥；点击画面里任意像素 → 射线求交定位空间点并放置标记。
- **多路同时投影**：通道列表每行右侧的方框表示「是否参与同时投影」，可多选；点选通道会把它**叠加**进当前投影（已开的几路保留），「仅当前」只留一路，「全部投影」四路全开。底部状态栏显示 `CAM-01 + 另 3 路`。每路有自己的投影机矩阵与遮挡深度图，叠加后各自的贴合与遮挡仍然正确；多路时阴影图从 1024² 降到 512²（总像素量级不变），退出投影的通道会释放自己的深度图。
- **场景反查**：点击场景中的建筑表面 → 自动切换为覆盖该表面的相机，视频面板同步切换并在画面上标出对应像素；点击场景中的相机图标 → 面板切到该路画面。
- **融合参数**：投影强度、深度融合开关、高斯点云尺度。
- **本地视频（每路独立）**：通道列表每行左侧的胶片按钮 = 只给这一路选本机视频（mp4/webm/mov）；按钮点亮表示该路已用自定义源，鼠标悬停可看到文件名。右下角「当前通道视频…」是同一功能的入口（作用于当前选中通道），「恢复默认」只还原当前通道，「全部还原」把所有自定义源一次还原。每路各挂一个 `<video>` 与各自的 `ObjectURL`，互不干扰；用 `URL.createObjectURL` 在浏览器内引用，不上传、不落盘；重置时只释放该路的旧 URL。自定义视频按完整画幅铺满（不再套用默认演示视频的取景窗口）。
- **拖动编辑**：左侧勾选「拖动编辑模式」后，可直接用鼠标拖动 3DGS 模型或任一相机图标（拖动时场景漫游暂停）。3DGS 的扫描件与深度代理同步移动，视频投影继续贴合；相机拖动会同步平移其位姿、视锥、图标与立杆，保持朝向不变。再次取消勾选恢复漫游。

俯视对比（78% 强度）：只投 CAM-01，与四路全开。多出的几路会照亮各自机位朝向的地面与屋面。

| 单路 CAM-01 | 四路同时投影 |
|---|---|
| ![单路](screenshots/08-多路投影-单路.png) | ![四路](screenshots/09-多路投影-四路.png) |

---

## 4. 替换为真实数据

所有入口都在 `src/config/` 下（见 1.2 节），业务代码不需要改：

- **真实 3DGS**：`tools/convert_ply.mjs` → `tools/convert_splat.mjs` 换出新的 `model.splat`，
  再改 `SCENE.splats.url / position`。深度代理自动从 `.splat` 抽样，不再需要同步 `depth.bin`。
- **真实 Mesh**：往 `SCENE.meshes` 里加一项，见下节「4.1 换成外部 Mesh 模型」。
- **视频流**：当前已是真实 MP4 接入（`assets/video.mp4`），界面上可给每一路单独换成任意本地视频。
  换成 RTSP 时把 `<video>` 源换成 WebRTC/HLS 播放器，`feed.setVideo(videoEl)` 与投影管线无需改动。
- **卫星影像**：改 `SCENE.imagery`（`provider / key / layer / scheme / tint`），见 1.3 节；
  由 `applyImagery(viewer, cfg)` 建图层，不碰主相机与地形。

> 换到**别的 Cesium 项目**时这套用法不变：`src/plugin/` 与 `src/config/` 一起拷走，
> 再把 `config/scene.js` 换成自己的原点、模型和视频即可；不想写代码就用 `examples/scene.json` 那种 JSON 形态。

---

## 4.1 换成外部 Mesh 模型

> **不要用 Cesium 的 Model 加载器。** 视频投影依赖两样只有 three 管线里才有的东西：
> ① three 的深度缓冲（按像素深度反投影出世界点，投回投影机算 UV）；
> ② 投影机深度图（`SHADOW_LAYER` 单独渲染，判断光被哪个表面挡住）。
> Cesium 的模型渲染在它自己的上下文里，两者都拿不到，投影会整体错位/穿模。

### 接入步骤

1. **放模型**：`.glb`（单文件最佳）或 `.gltf + .bin + 贴图` 整个目录，放到 `assets/mesh/`。
2. **加一项配置**：`src/config/scene.js` 的 `meshes` 数组：

```js
meshes: [
  {
    id: 'screen-wall',
    url: './assets/mesh/你的模型.glb',
    targetHeight: 12,        // 归一化后的高度（米），<=0 表示保持原尺寸
    position: [-4.0, 0, 2],  // 落点（ENU：x 东、y 上、z 南）
    rotationY: 0,            // 绕竖直轴转向（弧度）
    enabled: true,           // 默认显隐（界面「外部模型」开关可整体切换）
  },
  // 再加一项就是第二个模型，可共存
],
```

`loadExternalMesh()` 会自动完成：**按包围盒缩放到 targetHeight、底部落到 y=0、水平居中**，
并把每个 Mesh 加入 `SHADOW_LAYER`、材质强制 `FrontSide + depthWrite`（保证投影遮挡判定成立）。
所以**不用手调 scale / position.y**。

3. **开关对比**：左侧「图层控制」里的「外部模型 / EXT」独立控制显隐，与「Mesh 建筑群」互不影响。

### 注意事项

- **Draco / KTX2 压缩**：需额外挂 `DRACOLoader` / `KTX2Loader` 及解码器；未挂时加载会直接报错并提示。
- **透明材质**：模型里真正的玻璃/纱帘会被强制成不透明（`transparent` 关闭、`FrontSide`），
  这是为了让投影机深度图能正确判定遮挡。需要保留透明的部件请告诉我，单独处理。
- **相机与 far**：模型尺寸变化大时，`src/scene/channels.js` 的 `CHANNEL_DEFS`（4 路相机的
  `pos/target/far`）与 `src/cesium.js` 主相机的 `far = 800` 需要相应调整。

`assets/mesh/demo.glb` 是一个 7×3.2×0.5m 的占位影壁（由 `tools/make-demo-glb.mjs` 生成），
仅用于验证管线，换成自己的模型后可直接删除。

---

## 5. 已知限制

- **3DGS 深度代理一个场景只能有一份**：`Overlay` 取第一个带深度代理的点云出图，多份点云共用一张
  深度图会互相打架（显存也翻倍）。需要多份就把点云合并成一个 `.splat`。
- **`depth:'auto'` 只认 `.splat`**（32 B/点定长记录）；`.ply` / `.spz` 需要显式给离线深度文件。
- 叠加层整体绘制在 Cesium canvas 之上，因此当相机降到地平线以下或建筑被地形遮挡时，
  三维对象不会与 Cesium 地形做深度合成（本场景为平坦场地，已对相机高度做约束）。
- 影像底图只加 `ImageryLayer`、不加地形高程（见 1.3）：地面是椭球面，
  因此有起伏的地区，影像会有正射位移，也不存在"地形遮挡三维物体"的效果。
- 点云深度代理默认按 1/3 抽样（`SCENE.splats.depthStride = 3`），投到点云上时边缘会有半个像素级的台阶；
  需要更精细把它改成 1（体积、开销各翻 3 倍），模型的下载量也会随之变成整份 `.splat`。
- **外部模型的材质会被规范化**：`SCENE.meshes` 里可以放多个模型，但加载时统一强制
  不透明 + `FrontSide + depthWrite`（见 4.1 注意事项），真正的玻璃幕墙 / 植被贴片需要单独处理。
- **一个场景一个 ENU 原点**：`Overlay` 的 `origin` 决定整层局部坐标；跨城市级的场景
  （几百公里以上）不适合用同一套局部坐标，按区域各建一层更稳。
- **插件画布默认 `z-index: 1`**：它在 Cesium 画布之上、宿主 UI 之下。宿主的浮动面板请给
  `z-index ≥ 2`，否则带 `backdrop-filter` 的面板会被画布挡住而不绘制（命中测试还在，很容易误判成"面板丢了"）。
- 多路同时投影时每路默认引用同一个演示视频，但界面已支持**每路单独换本地视频**；
  4 路各挂一个 `<video>`，同时投影就是 4 路并发解码。若视频源不可用，`SyntheticFeed` 会自动回退到
  "按相机位姿实时绘制"的模拟画面，投影管线保持不变。
- 多路同时投影时每路要各渲染一张投影机深度图：路数 > 1 时统一降到 512²，
  路数越多单路遮挡精度略降（4 路时约 0.5 m/纹素）；若只关心某一路，用「仅当前」即可恢复 1024²。
- 视频为可见光街景，与三维场景无空间对应关系，投影后是"按几何贴合"的效果演示，而非真实配准。
- 3DGS 原始模型尺度仅 0.3~0.5 单位（街道扫描），放大到 3.4 m 展示，近距离细节最佳；
  远距离观看点会退化为亚像素，属正常点云 LOD 现象。
