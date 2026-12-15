# npm 包消费示例（Vite）

这个独立项目演示如何以 **npm 包**方式使用 `@sixion/geothree-overlay`，而不是 import 仓库里的源码。
它有自己的 `package.json` 与 `node_modules`，通过包名引用插件：

```js
import { Overlay, buildScene } from '@sixion/geothree-overlay';
```

## 运行

```bash
cd examples/npm-consumer
npm install          # 安装依赖；@sixion/geothree-overlay 来自 file:../../src/plugin
npm run dev          # http://localhost:5180
npm run build        # 产物在 dist/
```

首次运行 `npm run dev` / `build` 会先执行 `npm run assets`：

- `scripts/copy-cesium.mjs` 把 Cesium 的 `Assets/ThirdParty/Widgets/Workers` 从 `node_modules`
  拷到 `public/cesium`（Cesium 用全局脚本加载，静态资源必须可被 HTTP 访问）；
- `scripts/copy-assets.mjs` 把仓库 `assets/` 下的演示资源**硬链接**到 `public/assets`
  （60MB 的 `.splat` 不重复占用磁盘）。两者都幂等且已加入 `.gitignore`。

> 发布到 npm 后，把 `package.json` 里的 `"@sixion/geothree-overlay": "file:../../src/plugin"`
> 改成 `"^1.0.0"` 即可直接从 registry 安装，其余不变。

## 依赖角色

| 依赖 | 为什么需要 |
| --- | --- |
| `@sixion/geothree-overlay` | 插件本体（peer：three、@sparkjsdev/spark） |
| `three` | 三维渲染；插件与宿主必须共享同一实例 |
| `@sparkjsdev/spark` | 3DGS 渲染；只用 Mesh 时可省 |
| `cesium` | 宿主地理场景；插件通过全局 `window.Cesium` 取类型，需先于插件加载 |

## 代码做了什么

[`src/main.js`](src/main.js) 是最小的四步接入：

1. 建宿主自己的 `Cesium.Viewer`（控件、影像、交互全归 Cesium）；
2. `new Overlay({ viewer, origin })` 挂叠加层；
3. `buildScene(overlay, {...})` 声明式加入 3DGS、外部 GLB、一台视频投影机；
4. `flyToPose()` 定位视角，并把 `overlay` 暴露到 `window` 方便在控制台调试。

换内容不必改代码：编辑第 3 步的配置即可（删掉 `splat` / `meshes` / `projectors` 对应项就是单一内容演示）。

## 与无构建器示例的区别

仓库根目录的 [`examples/host-cesium.html`](../host-cesium.html) 是**无构建器**版本：
用 importmap 把裸模块名映射到 `vendor/`，适合零依赖、纯静态托管。
本示例是**有构建器**版本：用 Vite 解析裸模块名，适合已经用打包工具的真实项目。
两者消费的是同一份插件 API。
