/**
 * 3DGS 实景模型（Spark 渲染器）+ 深度代理
 *
 * 为什么需要「深度代理」：
 * Spark 走的是「逐点 alpha 累加 → 全屏合成」，最终只在颜色缓冲里留下半透明覆盖，
 * 从不向主深度缓冲写点云表面深度。视频投影要贴合模型，就必须另外有一张
 * 「点云表面深度图」；否则投影会按模型背后的背景求 UV，看起来像穿模。
 * 这里从 .splat 里抽样出点中心，渲染一张纯深度贴图（见 splatDepth.js）。
 */
import * as THREE from 'three';
import { SplatDepth } from './splatDepth.js';

export class SplatContent {
  /**
   * @param {object} opts
   * @param {string} opts.url        .splat / .ply / .spz
   * @param {number[]} [opts.position]
   * @param {number} [opts.rotationY]
   * @param {number} [opts.scale]
   * @param {'auto'|string|false} [opts.depth='auto'] 深度代理来源
   * @param {number} [opts.depthStride=3]             auto 模式的抽样步长
   * @param {number} [opts.depthDelay=1200]           首屏后多久开始拉深度代理（ms）
   * @param {() => boolean} [opts.when]               额外条件：返回 false 时暂不拉
   */
  constructor(opts) {
    this.url = opts.url;
    this.position = new THREE.Vector3(...(opts.position || [0, 0, 0]));
    this.rotationY = opts.rotationY || 0;
    this.scale = opts.scale ?? 1;
    this.depthMode = opts.depth ?? 'auto';
    this.depthStride = opts.depthStride ?? 3;
    this.depthDelay = opts.depthDelay ?? 1200;

    this.group = new THREE.Group();
    this.group.name = 'splats';
    this.mesh = null;
    this.depth = null;
    this.loading = null;
    this._scaleMul = 1;
    this._depthStarted = false;
  }

  get visible() { return this.group.visible; }
  set visible(v) { this.group.visible = !!v; }
  get count() { return this.mesh?.numSplats || 0; }

  /** 在模型自身尺寸之上再乘一个倍率（界面滑杆） */
  setScale(mul) {
    this._scaleMul = mul;
    this._applyTransform();
    return this;
  }

  _applyTransform() {
    if (!this.mesh) return;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.rotationY;
    this.mesh.scale.setScalar(this.scale * this._scaleMul);
  }

  /**
   * 深度代理是「可选增强」：没就绪时投影自动回落到几何深度，不影响其它功能。
   * 所以它不在关键路径上，延后到首屏之后再拉，避免和视频抢带宽。
   */
  startDepth({ when } = {}) {
    if (this._depthStarted || !this.depthMode) return;
    this._depthStarted = true;
    const job = this.depthMode === 'auto'
      ? SplatDepth.fromSplat(this.url, { stride: this.depthStride })
      : SplatDepth.load(this.depthMode === true ? this.url : this.depthMode);

    this.loading = new Promise((resolve) => {
      const run = () => {
        if (when && !when()) return resolve(null);
        job.then((sd) => {
          this.depth = sd;
          if (this.onDepth) this.onDepth(sd);
          console.info(`[Overlay] 3DGS 深度代理 ${sd.count} 点 · ${this.depthMode === 'auto' ? `auto(1/${this.depthStride})` : '离线文件'}`);
          resolve(sd);
        }).catch((err) => {
          console.warn('[Overlay] 3DGS 深度代理不可用：', err.message);
          resolve(null);
        });
      };
      // 首屏之后（load 事件 + 延迟）再拉，别和视频抢带宽
      if (document.readyState === 'complete') setTimeout(run, this.depthDelay);
      else window.addEventListener('load', () => setTimeout(run, this.depthDelay), { once: true });
    });
  }

  /** 用已经拿到的深度代理替换（调试 A/B 对比用） */
  setDepth(sd) {
    this.depth = sd || null;
    return this;
  }

  dispose() {
    this.mesh?.dispose?.();
    this.depth?.dispose?.();
    this.group.parent?.remove(this.group);
  }
}

/**
 * 加载一个 3DGS 模型（Spark 必需；没装 Spark 时调用方应换别的渲染器）
 * @returns {Promise<SplatContent>}
 */
export async function loadSplats(overlay, opts) {
  const { SparkRenderer, SplatMesh } = await import('@sparkjsdev/spark');

  if (!overlay.spark) {
    overlay.spark = new SparkRenderer({
      renderer: overlay.renderer,
      depthTest: true,
      // Spark 最终是「全屏合成」的 quad，写深度只会在整片区域留下 quad 自身的 z，
      // 反而污染主深度缓冲；点云表面深度改由 SplatDepth 单独出图
      depthWrite: false,
      maxStdDev: 2.15,
      minAlpha: 0.015,
      sortRadial: true,
      minSortIntervalMs: 120,
      preUpdate: true,
    });
    overlay.spark.name = 'spark';
    overlay.scene.add(overlay.spark);
  }

  const content = new SplatContent(opts);
  let settle;
  const loaded = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('3DGS 加载超时')), opts.timeout ?? 150000);
    settle = () => { clearTimeout(timeout); resolve(); };
  });
  const mesh = new SplatMesh({ url: opts.url, onLoad: () => settle() });
  content.mesh = mesh;
  content._applyTransform();
  content.group.add(mesh);
  overlay.scene.add(content.group);
  if (mesh.numSplats) settle();

  await loaded;
  content.startDepth({ when: opts.when });
  return content;
}
