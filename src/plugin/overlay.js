/**
 * Overlay —— 把 three.js 图层挂到**任意已有 Cesium.Viewer** 上
 *
 * 它不创建 viewer、不改宿主的地形/影像/控件，只做四件事：
 *   1. 在 viewer 的容器里叠一张透明 canvas，相机每帧跟着 Cesium 相机走（像素级对齐）；
 *   2. 提供 three 场景：可以放 3DGS、glTF/GLB、程序化几何，与 Cesium 内容共存；
 *   3. 提供「投影机」：把一路视频/纹理按相机位姿投回三维表面（带深度遮挡）；
 *   4. 暴露事件与拾取：宿主项目照旧用自己的 UI 和业务逻辑。
 *
 * 接入方式（宿主什么都不用改，只要拿得到 viewer）：
 *
 *   const overlay = new Overlay({ viewer, origin: { lon, lat }, lights: true });
 *   await overlay.addMesh({ url: './building.glb', position: [0, 0, 0] });
 *   overlay.addProjector({ pos: [10, 6, 10], target: [0, 2, 0], src: './cam.mp4' });
 *
 * 帧序：Cesium 每帧渲完 → scene.postRender → 同步相机 → 内容钩子 → 点云深度
 *       → 投影机深度 → 三维层 → 视频合成 → 叠加层。
 * 之所以挂在 postRender 上而不是自己开循环：宿主可能自己控制渲染节奏
 * （useDefaultRenderLoop=false、requestRenderMode、多视口……），
 * 挂事件才能在所有这些情形下都跟对了帧。
 */
import * as THREE from 'three';
import { GeoFrame } from './geo.js';
import { Compositor } from './compositor.js';
import { Projector } from './projector.js';
import { loadSplats } from './splat.js';
import { loadExternalMesh } from './mesh.js';
import { SHADOW_LAYER } from './projectionShadow.js';

const Cesium = window.Cesium;

/** layer 1 = 合成之后单独绘制的叠加标记（图标、视锥、选中环），永不被遮挡 */
const OVERLAY_LAYER = 1;

const DEFAULT_LIGHTS = {
  hemisphere: { sky: '#d2e6f4', ground: '#44432f', intensity: 0.62 },
  sun: { color: '#ffd9a8', intensity: 3.6, position: [72, 96, 58], shadow: { mapSize: 2048, extent: 120, far: 420 } },
  fill: { color: '#bfd0e0', intensity: 0.5, position: [-80, 40, -60] },
};

export class Overlay {
  /**
   * @param {object} opts
   * @param {Cesium.Viewer} opts.viewer
   * @param {{lon:number,lat:number,height?:number}} opts.origin  ENU 原点
   * @param {number} [opts.far=800]        three 相机远裁剪（越小深度精度越高）
   * @param {number} [opts.near=0.35]
   * @param {number} [opts.pixelRatio]     默认 min(devicePixelRatio, 2)
   * @param {boolean} [opts.antialias=false]
   * @param {THREE.Texture} [opts.environment] 环境光照贴图（等距柱状）
   * @param {number} [opts.environmentIntensity=0.34]
   * @param {object|false} [opts.lights]   灯光配置，false = 不加灯
   * @param {string} [opts.toneMapping='aces']
   * @param {number} [opts.exposure=1.12]
   * @param {boolean} [opts.autoStart=true]
   * @param {number} [opts.maxFps=60]      叠加层最高渲染频率（宿主一帧多次 render 时收口）
   * @param {'postRender'|'raf'} [opts.drive='postRender'] 帧驱动方式
   * @param {boolean} [opts.renderViewer=true] drive:'raf' 时是否顺带驱动 viewer.render()
   */
  constructor(opts = {}) {
    if (!opts.viewer) throw new Error('[Overlay] 需要传入 Cesium.Viewer 实例');
    this.viewer = opts.viewer;
    this.geo = new GeoFrame(opts.origin);

    this.far = opts.far ?? 800;
    this.near = opts.near ?? 0.35;
    this.time = 0;
    this.fps = 0;

    /* ---------------------------------------------------- 叠加画布 */
    const parent = opts.container || this.viewer.container;
    this.canvas = opts.canvas || document.createElement('canvas');
    this.canvas.className = 'geo-overlay-canvas';
    this.canvas.style.cssText =
      'position:absolute;left:0;top:0;pointer-events:none;z-index:1;display:block;';
    if (!this.canvas.parentNode) parent.appendChild(this.canvas);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      premultipliedAlpha: true,
      antialias: opts.antialias === true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(opts.pixelRatio ?? Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = opts.toneMapping === 'none' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = opts.exposure ?? 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 16 / 9, this.near, this.far);

    if (opts.environment) this.setEnvironment(opts.environment, opts.environmentIntensity);

    if (opts.lights !== false) {
      const L = mergeLights(DEFAULT_LIGHTS, opts.lights || {});
      this.hemi = new THREE.HemisphereLight(L.hemisphere.sky, L.hemisphere.ground, L.hemisphere.intensity);
      this.scene.add(this.hemi);

      this.sun = new THREE.DirectionalLight(L.sun.color, L.sun.intensity);
      this.sun.position.set(...L.sun.position);
      this.sun.castShadow = true;
      const sh = L.sun.shadow || {};
      this.sun.shadow.mapSize.set(sh.mapSize ?? 2048, sh.mapSize ?? 2048);
      const e = sh.extent ?? 120;
      this.sun.shadow.camera.left = -e;
      this.sun.shadow.camera.right = e;
      this.sun.shadow.camera.top = e;
      this.sun.shadow.camera.bottom = -e;
      this.sun.shadow.camera.near = 1;
      this.sun.shadow.camera.far = sh.far ?? 420;
      this.sun.shadow.bias = -0.0008;
      this.sun.shadow.normalBias = 0.04;
      this.sun.shadow.camera.updateProjectionMatrix();
      this.scene.add(this.sun, this.sun.target);

      if (L.fill) {
        this.fill = new THREE.DirectionalLight(L.fill.color, L.fill.intensity);
        this.fill.position.set(...L.fill.position);
        this.scene.add(this.fill);
      }
    }

    /* ------------------------------------------------ 状态与注册表 */
    this.compositor = new Compositor(this.renderer);
    this.projectors = [];
    this.pickables = [];
    this.splats = [];
    this.meshes = [];

    this.maxFps = opts.maxFps ?? 60;
    this._minInterval = 1000 / Math.max(1, this.maxFps) - 0.5;
    this._renderAt = 0;

    this.projectionEnabled = true;   // 视频投影总开关
    this.depthOcclusion = true;      // 深度融合（按深度遮挡）
    this.shadowTierDefault = 1024;

    this._handlers = new Map();
    this._w = 0;
    this._h = 0;
    this._db = new THREE.Vector2();
    this._last = performance.now();
    this._inFrame = false;
    this._ray = new THREE.Raycaster();
    this._dir = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._ndc = new THREE.Vector2();

    // 两种驱动方式：
    //   postRender（默认）—— 寄生在宿主循环上，宿主照旧管自己的渲染；
    //   raf —— 插件自己开一条 rAF，并（可选）接管 Cesium 的渲染循环。
    // 有些环境（无头浏览器、非 vsync 合成器）会让 Cesium 的默认循环跑到几百帧，
    // 那种情况下让宿主合并成一条循环反而更省。
    this.drive = opts.drive === 'raf' ? 'raf' : 'postRender';
    this.renderViewer = opts.renderViewer !== false;
    this._tookOverLoop = false;
    if (this.drive === 'raf' && this.renderViewer && this.viewer.useDefaultRenderLoop) {
      this.viewer.useDefaultRenderLoop = false;
      this._tookOverLoop = true;
    }
    this._onPostRender = () => this._frame();
    if (this.drive === 'postRender') this.viewer.scene.postRender.addEventListener(this._onPostRender);
    this._onWindowResize = () => this.resize();
    window.addEventListener('resize', this._onWindowResize);
    // 宿主容器尺寸变化（侧栏开合、分屏、全屏）不一定会触发 window.resize
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.viewer.canvas);
    }
    this.resize();

    this.running = false;
    if (opts.autoStart !== false) this.start();
  }

  /* ==================================================== 生命周期 */
  start() {
    if (this.running) return this;
    this.running = true;
    this._last = performance.now();
    this._renderAt = 0;

    const tick = () => {
      if (!this.running) return;
      this._raf = requestAnimationFrame(tick);
      if (this.viewer.isDestroyed && this.viewer.isDestroyed()) { this.running = false; return; }
      if (this.drive === 'raf') {
        // 先画 Cesium（相机状态在这一步定稿），再叠 three —— 两层面零延迟对齐
        if (this.renderViewer) this.viewer.render();
        this._frame();
        return;
      }
      // postRender 模式：宿主开了 requestRenderMode 时，不主动请求就再没有下一帧
      if (this.viewer.scene.requestRenderMode) this.viewer.scene.requestRender();
    };
    tick();
    if (this.drive === 'postRender') this.viewer.scene.requestRender();
    return this;
  }

  stop() {
    this.running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
    return this;
  }

  dispose() {
    this.stop();
    this.viewer.scene.postRender.removeEventListener(this._onPostRender);
    if (this._tookOverLoop && !this.viewer.isDestroyed?.()) this.viewer.useDefaultRenderLoop = true;
    window.removeEventListener('resize', this._onWindowResize);
    this._ro?.disconnect();
    for (const p of this.projectors) p.dispose();
    for (const s of this.splats) s.dispose();
    this.projectors = [];
    this.splats = [];
    this.compositor.material.dispose();
    this.renderer.dispose();
    this.canvas.parentNode?.removeChild(this.canvas);
  }

  /* ======================================================== 事件 */
  on(type, fn) {
    if (!this._handlers.has(type)) this._handlers.set(type, new Set());
    this._handlers.get(type).add(fn);
    return () => this.off(type, fn);
  }

  off(type, fn) {
    this._handlers.get(type)?.delete(fn);
  }

  emit(type, payload) {
    const set = this._handlers.get(type);
    if (!set) return;
    for (const fn of set) {
      try { fn(payload); } catch (err) { console.error(`[Overlay] ${type} 回调异常`, err); }
    }
  }

  /* ======================================================== 尺寸 */
  resize() {
    const c = this.viewer.canvas;
    const w = Math.max(1, c.clientWidth || this.viewer.container.clientWidth || 1);
    const h = Math.max(1, c.clientHeight || this.viewer.container.clientHeight || 1);
    if (w === this._w && h === this._h) return;
    this._w = w;
    this._h = h;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.emit('resize', { width: w, height: h });
  }

  /** 上一帧的绘制尺寸（CSS 像素） */
  get size() {
    return { width: this._w, height: this._h };
  }

  /* ==================================================== 相机同步 */
  _syncCamera() {
    const c = this.viewer.camera;
    this.geo.toLocal(c.positionWC, this.camera.position);
    this.geo.dirToLocal(c.directionWC, this._dir);
    this.geo.dirToLocal(c.upWC, this._up);
    this.camera.up.copy(this._up);
    this._target.copy(this.camera.position).add(this._dir);
    this.camera.lookAt(this._target);

    // 用 Cesium 投影矩阵的竖直 FOV 重建 three 相机投影，屏幕映射逐像素一致；
    // 但深度范围自己控（Cesium 的 far 太大会把深度精度吃光）。
    const pm = c.frustum.projectionMatrix;
    let fovY;
    if (pm && Math.abs(pm[5]) > 1e-6) {
      fovY = (2 * Math.atan(1 / Math.abs(pm[5])) * 180) / Math.PI;
    } else {
      fovY = c.frustum.fov ? (c.frustum.fov * 180) / Math.PI : 60;
    }
    this.camera.fov = Math.min(140, Math.max(1, fovY));
    this.camera.near = this.near;
    this.camera.far = this.far;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
  }

  /** 相对原点的视高（米），给宿主状态栏用 */
  viewHeight() {
    return this.geo.heightOf(this.viewer.camera.positionWC);
  }

  /* ==================================================== 主循环体 */
  _frame() {
    if (!this.running || this._inFrame) return;
    // 宿主可能一帧里触发多次 postRender（多视口、手动 render、非 vsync 的
    // 无头环境……）。这里按 maxFps 收口，避免同一份 three 管线被反复执行
    // 把主线程吃满 —— 默认 60，和大多数显示器刷新率对齐。
    const stamp = performance.now();
    if (stamp - this._renderAt < this._minInterval) return;
    this._renderAt = stamp;
    this._inFrame = true;
    try {
      const now = stamp;
      const dt = Math.min(0.05, Math.max(0.0005, (now - this._last) / 1000));
      this._last = now;
      this.time += dt;

      this._syncCamera();
      for (const p of this.projectors) p.updateMatrices();
      for (const p of this.projectors) p.updateViz(this.time, this.camera);

      // 宿主在这里更新自己的内容（行人、监控画面、点云排序……）
      this.emit('beforeRender', { time: this.time, dt, now, camera: this.camera });

      /* ---------------- 点云表面深度（投影要贴合 3DGS，就得有这张图） */
      // 只取一个深度代理：多份点云共用一张深度图会互相打架（且显存翻倍），
      // 需要多份时请把点云合并成一个 .splat。
      const splat = this.splats.find((s) => s.depth);
      const splatOn = !!(splat && splat.depth && isVisible(splat.group));
      this.renderer.getDrawingBufferSize(this._db);
      this.compositor.setSize(this._db.x, this._db.y);
      if (splatOn) {
        splat.depth.setSize(this._db.x, this._db.y);
        splat.depth.render(this.renderer, this.camera, splat.mesh);
      }
      this.compositor.setSplatDepth(splatOn ? splat.depth.depthTexture : null, splatOn);

      /* ---------------------------- 参与投影的投影机 */
      const active = [];
      if (this.projectionEnabled) {
        for (const p of this.projectors) {
          if (!p.enabled) { p.disposeShadow(); continue; }
          if (!p.texture || p.opacity <= 0.002) continue;
          active.push(p);
        }
      }

      /* ---------- 每台投影机一张「投影机视角深度图」：不同机位遮挡关系不同 */
      const shadowOn = this.depthOcclusion && active.length > 0;
      const tier = active.length > 1 ? 512 : this.shadowTierDefault;
      if (shadowOn) {
        for (const p of active) {
          const s = p.ensureShadow(tier);
          s.render(this.renderer, this.scene, p.camera, splatOn ? splat.depth : null);
          p._shadowTexture = s.depthTexture;
        }
      } else {
        for (const p of active) p._shadowTexture = null;
      }

      /* ---------------------------------- 渲染：三维层 → 合成 → 叠加层 */
      this.compositor.renderWorld(this.scene, this.camera);
      this.compositor.composite(this.camera, active.map((p) => ({
        channel: p,
        texture: p.texture,
        opacity: p.opacity,
        time: this.time,
        shadowTexture: p._shadowTexture,
      })));
      this.compositor.renderOverlay(this.scene, this.camera);

      this._countFps(now);
      this.emit('afterRender', { time: this.time, dt, now, camera: this.camera });
    } catch (err) {
      console.error('[Overlay] 渲染异常', err);
      this.running = false;
    } finally {
      this._inFrame = false;
    }
  }

  _countFps(now) {
    this._frames = (this._frames || 0) + 1;
    if (!this._fpsFrom) this._fpsFrom = now;
    if (now - this._fpsFrom > 600) {
      this.fps = Math.round((this._frames * 1000) / (now - this._fpsFrom));
      this._frames = 0;
      this._fpsFrom = now;
    }
  }

  /* ======================================================== 内容 */
  /** 标记为「投影机体」：参与投影机方向遮挡判定的实体 */
  markOccluder(root) {
    root.traverse((o) => { if (o.isMesh) o.layers.enable(SHADOW_LAYER); });
    return root;
  }

  /** 注册为可拾取表面（pick() 会射线检测它） */
  addPickable(obj) {
    if (obj && !this.pickables.includes(obj)) this.pickables.push(obj);
    return obj;
  }

  /**
   * 加载 glTF / GLB 模型
   * 注意：必须走 three 的 GLTFLoader。Cesium.Model 渲染在自己的 WebGL 上下文里，
   * 拿不到 three 的深度缓冲，也就没有「按深度反投影」和「投影机遮挡」这两件事。
   */
  async addMesh(opts = {}) {
    const m = await loadExternalMesh(opts.url, opts);
    m.group.visible = opts.visible !== false;
    m.group.userData.overlay = true;
    this.scene.add(m.group);
    this.meshes.push(m);
    if (opts.pick !== false) this.addPickable(m.group);
    return m;
  }

  /** 加载 3DGS（Spark）；depth 深度代理随后自动在首屏后拉起 */
  async addSplat(opts = {}) {
    const s = await loadSplats(this, opts);
    s.onDepth = (sd) => { sd.points.layers.enable(SHADOW_LAYER); };
    this.splats.push(s);
    return s;
  }

  /** 加一台投影机 */
  addProjector(opts = {}) {
    const p = new Projector(opts);
    p.group.traverse((o) => {
      if (o === p.sprite) o.userData.projectorId = p.id;
    });
    this.scene.add(p.group);
    this.projectors.push(p);
    if (this.projectors.length === 1) p.select(true);
    return p;
  }

  removeProjector(p) {
    const i = this.projectors.indexOf(p);
    if (i >= 0) this.projectors.splice(i, 1);
    p.dispose();
  }

  getProjector(id) {
    return this.projectors.find((p) => p.id === id) || null;
  }

  /** 选中态（视锥高亮）；传 null 全部取消 */
  selectProjector(id) {
    for (const p of this.projectors) p.select(p.id === id);
    return this;
  }

  setProjectorViz({ frustum, icon } = {}) {
    for (const p of this.projectors) p.setVizVisible({ frustum, icon });
    return this;
  }

  /** 全局投影强度（各投影机一起改） */
  setProjectionOpacity(v) {
    for (const p of this.projectors) p.setOpacity(v);
    return this;
  }

  setProjectionEnabled(on) {
    this.projectionEnabled = !!on;
    return this;
  }

  setDepthOcclusion(on) {
    this.depthOcclusion = !!on;
    if (!on) for (const p of this.projectors) p.disposeShadow();
    return this;
  }

  setEnvironment(texture, intensity = 0.34) {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromEquirectangular(texture).texture;
    this.scene.environmentIntensity = intensity;
    pmrem.dispose();
    return this;
  }

  /* ======================================================== 拾取 */
  /** 屏幕坐标 → 世界射线（layer 0；overlayLayer=true 时同时命中叠加标记） */
  rayAt(clientX, clientY, { overlayLayer = false } = {}) {
    const rect = this.viewer.canvas.getBoundingClientRect();
    this._ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.layers.set(0);
    if (overlayLayer) ray.layers.enable(OVERLAY_LAYER);
    ray.setFromCamera(this._ndc, this.camera);
    return ray;
  }

  /**
   * 屏幕坐标拾取
   * @returns {null | {type:'projector', projector} | {type:'surface', point, normal, object}}
   */
  pick(clientX, clientY, { projectors = true, objects } = {}) {
    const rect = this.viewer.canvas.getBoundingClientRect();
    this._ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = this._ray;
    ray.layers.set(0);
    ray.setFromCamera(this._ndc, this.camera);

    if (projectors) {
      ray.layers.enable(OVERLAY_LAYER);
      const sprites = this.projectors.filter((p) => p.sprite.visible).map((p) => p.sprite);
      const hits = ray.intersectObjects(sprites, false);
      if (hits.length) {
        const hit = hits[0].object;
        const p = this.projectors.find((x) => x.sprite === hit);
        if (p) return { type: 'projector', projector: p };
      }
    }

    const list = objects || this.pickables;
    if (!list || !list.length) return null;
    ray.layers.set(0);
    const hits = ray.intersectObjects(list, true);
    if (!hits.length) return null;
    const h = hits[0];
    let normal = null;
    if (h.face) normal = h.face.normal.clone().transformDirection(h.object.matrixWorld);
    return { type: 'surface', point: h.point.clone(), normal, object: h.object, distance: h.distance };
  }

  /** 从某台投影机的像素坐标反出一条世界射线（点画面定位空间点用） */
  rayFromProjector(projector, ndcX, ndcY) {
    this._ndc.set(ndcX, ndcY);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this._ndc, projector.camera);
    return ray;
  }

  /** 把世界点投到某台投影机的画面 UV（判断它是否覆盖该点） */
  projectToProjector(point, projector) {
    const v = point.clone().project(projector.camera);
    return {
      u: v.x * 0.5 + 0.5,
      v: -v.y * 0.5 + 0.5,
      inside: Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1,
    };
  }

  /* ======================================================== 相机 */
  /** 飞行到某空间位姿（three 局部坐标；也接受 [x,y,z] 数组） */
  flyToPose(pos, target, { duration = 1.5 } = {}) {
    pos = toVec3(pos);
    target = toVec3(target);
    const dest = this.geo.toEcef(pos);
    const dir = new THREE.Vector3().subVectors(target, pos).normalize();
    this.viewer.camera.flyTo({
      destination: dest,
      orientation: {
        direction: this.geo.dirToEcef(dir, new Cesium.Cartesian3()),
        up: this.geo.dirToEcef(new THREE.Vector3(0, 1, 0), new Cesium.Cartesian3()),
      },
      duration,
      easingFunction: Cesium.EasingFunction.QUADRATIC_IN_OUT,
    });
  }

  /** 立即设置位姿（无动画） */
  setPose(pos, target) {
    pos = toVec3(pos);
    target = toVec3(target);
    const dest = this.geo.toEcef(pos);
    const dir = new THREE.Vector3().subVectors(target, pos).normalize();
    this.viewer.camera.setView({
      destination: dest,
      orientation: {
        direction: this.geo.dirToEcef(dir, new Cesium.Cartesian3()),
        up: this.geo.dirToEcef(new THREE.Vector3(0, 1, 0), new Cesium.Cartesian3()),
      },
    });
  }

  /** 飞行到经纬度（宿主侧数据是纯地理坐标时用这个） */
  flyToDegrees(lon, lat, height, headingDeg = 0, pitchDeg = -30, { duration = 1.5 } = {}) {
    this.viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(lon, lat, height),
      orientation: {
        heading: Cesium.Math.toRadians(headingDeg),
        pitch: Cesium.Math.toRadians(pitchDeg),
        roll: 0,
      },
      duration,
    });
  }
}

const toVec3 = (p) => (p && p.isVector3 ? p : new THREE.Vector3(p[0], p[1], p[2]));

function mergeLights(base, override) {
  const src = override && typeof override === 'object' ? override : {};
  const out = {
    hemisphere: { ...base.hemisphere, ...(src.hemisphere || {}) },
    sun: { ...base.sun, ...(src.sun || {}), shadow: { ...base.sun.shadow, ...((src.sun || {}).shadow || {}) } },
    fill: src.fill === false ? null : { ...base.fill, ...(src.fill || {}) },
  };
  return out;
}

/** 对象及其所有祖先都 visible 才算真的可见（宿主可能把内容包在自己的分组里） */
export function isVisible(obj) {
  let o = obj;
  while (o) {
    if (o.visible === false) return false;
    o = o.parent;
  }
  return true;
}
