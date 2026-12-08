/**
 * 3DGS 深度代理（depth prepass）
 *
 * Spark 走的是「逐点 alpha 累加 → 全屏合成」的路径，最终只在颜色缓冲里留下
 * 半透明覆盖，**从不向主深度缓冲写入点云表面深度**。于是合成器里的
 * “由深度重建世界坐标”这一步，在点云像素上拿到的是**点云背后的背景**深度，
 * 视频投影就按背景点求 UV —— 表现在画面上就是“投影穿过模型、不受遮挡”。
 *
 * 这里用 .splat 里的点中心再渲染一张纯深度贴图（只写深度、不写颜色），
 * 合成时取 min(几何深度, 点云深度)：
 *   - 点云像素 → 用点云表面深度求 UV，投影真正贴在模型上；
 *   - 点云没有覆盖的空隙 → 回落到几何深度，仍按背后表面贴合。
 */
import * as THREE from 'three';

const VERT = /* glsl */`
attribute float aScale;
uniform float uPx;     // 目标高度的半高 * P[1][1]，即像素/世界单位的换算系数
uniform float uSize;   // 额外尺度倍率（覆盖比真实 σ 略大，保证深度不留缝）
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  // 点精灵整片共用顶点的深度，所以只靠深度缓冲即可，
  // 不需要 gl_FragDepth（GLSL1 下也不可用）
  float px = aScale * uSize * uPx / max(-mv.z, 0.05);
  gl_PointSize = clamp(px, 2.0, 64.0);
}
`;

const FRAG = /* glsl */`
uniform float uLinMode;  // 0 = 直接输出 NDC 深度；1 = 输出「线性距离 / far」
uniform float uNear;
uniform float uFar;
void main() {
  // 把深度写进颜色通道（R 通道）。相比直接采样 DepthTexture，
  // 颜色纹理在合成器里采样更可靠：DepthTexture 作为 sampler2D 读取时
  // 在部分 WebGL2 组合下会返回 0，导致全屏按“最近点”求 UV → 投影错位/穿模。
  //
  // 主合成（uLinMode=0）输出的是 [0,1] 窗口深度，与 tDepth 同量纲，可直接 min()。
  // 写进投影机阴影图（uLinMode=1）时必须改存「线性距离 / far」：
  // HalfFloat 在 0.99 附近的量化步长约 5e-4，换算到 30m 处是 1m 以上的深度误差，
  // 固定/斜率 bias 都盖不住，会把整面墙系统性地判成「被遮挡」。
  //
  // 注意 gl_FragCoord.z 本身已是 [0,1]（窗口深度），直接代入透视反解即可；
  // 再乘 2 减 1 会把它当成 [-1,1] 的 NDC，导致远近关系整体反掉。
  float lin = (uNear * uFar) / max(uFar - gl_FragCoord.z * (uFar - uNear), 1e-4);
  gl_FragColor = vec4(mix(gl_FragCoord.z, lin / uFar, uLinMode), 0.0, 0.0, 1.0);
}
`;

export class SplatDepth {
  constructor(positions, scales, count) {
    this.count = count;

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uPx: { value: 600 },
        uSize: { value: 1.9 },
        uLinMode: { value: 0 },
        uNear: { value: 0.35 },
        uFar: { value: 6000 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: false,
      depthTest: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    });
    // 深度写进颜色 R 通道，因此要保留 colorWrite
    this.material.colorWrite = true;

    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.layers.set(0);

    this.scene = new THREE.Scene();
    this.scene.add(this.points);

    this.width = 2;
    this.height = 2;
    this.rt = new THREE.WebGLRenderTarget(2, 2, {
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });
    this.rt.texture.colorSpace = THREE.NoColorSpace;
    // 对外仍叫 depthTexture，保持接口不变；内部其实是存深度的颜色纹理。
    this.depthTexture = this.rt.texture;
  }

  /**
   * 读深度代理 `assets/depth.bin`（16 B/点：先 n×3 个 f32 位置，再 n 个 f32 半径）。
   * 由 tools/convert_splat.mjs 按 1/3 抽样生成，只有 .splat 的 1/6 体积。
   * 现在默认走 fromSplat() 自动生成，这个接口保留给「显式指定离线代理」的场景。
   */
  static async load(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('3DGS 深度代理加载失败: ' + res.status);
    const buf = await res.arrayBuffer();
    const n = Math.floor(buf.byteLength / 16);
    if (!n) throw new Error('3DGS 深度代理为空');

    const positions = new Float32Array(buf, 0, n * 3);
    const scales = new Float32Array(buf, n * 12, n);
    const sd = new SplatDepth(positions, scales, n);
    return sd;
  }

  /**
   * 直接从 .splat 抽样生成深度代理 —— 换模型时不再需要单独配 depth.bin。
   *
   * .splat（antimatter15 格式）是 32 B/点的定长记录：
   *   [0,12) position f32×3 / [12,24) scale f32×3 / [24,32) rgba + quat
   * 所以"每 stride 个点取 1 个"只需要文件的前 1/stride 字节，用 HTTP Range
   * 只下载这一段即可（59 MB 的模型只要下 19.7 MB）。
   *
   * 服务器不支持 Range 时（例如 `python -m http.server`）会拿到整个文件，
   * 此时从全量数据里抽样，结果一致，只是多花了带宽。
   */
  static async fromSplat(url, opts = {}) {
    const stride = Math.max(1, Math.floor(opts.stride || 3));
    const head = await fetch(url, { headers: { Range: 'bytes=0-0' } });
    if (!head.ok) throw new Error(`3DGS 模型读取失败: ${head.status}`);

    let buf;
    if (head.status === 206) {
      const total = Number((head.headers.get('content-range') || '').split('/')[1] || 0);
      head.body?.cancel().catch(() => {});
      if (total >= 32) {
        const points = Math.floor(total / 32 / stride);
        const bytes = Math.min(total, points * stride * 32);
        const res = await fetch(url, { headers: { Range: `bytes=0-${bytes - 1}` } });
        if (!res.ok) throw new Error(`3DGS 模型分段读取失败: ${res.status}`);
        buf = await res.arrayBuffer();
      } else {
        // 跨域未暴露 Content-Range 时算不出需要多少字节，退回整文件读取
        const res = await fetch(url);
        if (!res.ok) throw new Error(`3DGS 模型读取失败: ${res.status}`);
        buf = await res.arrayBuffer();
      }
    } else {
      buf = await head.arrayBuffer();
    }
    return SplatDepth.fromBuffer(buf, stride);
  }

  /** 从 .splat 的 ArrayBuffer 抽样出位置与半径（与 depth.bin 同口径） */
  static fromBuffer(buf, stride = 3) {
    const dv = new DataView(buf);
    const total = Math.floor(buf.byteLength / 32);
    const count = Math.floor(total / stride);
    if (count <= 0) throw new Error('3DGS 模型为空（不是 .splat 或文件损坏）');

    const positions = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    // 抽样越稀，单点半径放大越多（与原 depth.bin 的 sqrt(stride) 口径一致），
    // 否则投影机的深度图会在点之间留缝，遮挡判定漏光。
    const expand = Math.sqrt(stride);
    for (let k = 0; k < count; k++) {
      const off = k * stride * 32;
      positions[k * 3] = dv.getFloat32(off, true);
      positions[k * 3 + 1] = dv.getFloat32(off + 4, true);
      positions[k * 3 + 2] = dv.getFloat32(off + 8, true);
      const sx = dv.getFloat32(off + 12, true);
      const sy = dv.getFloat32(off + 16, true);
      const sz = dv.getFloat32(off + 20, true);
      scales[k] = Math.max(sx, sy, sz) * expand;
    }
    return new SplatDepth(positions, scales, count);
  }

  setSize(w, h) {
    const nw = Math.max(2, Math.floor(w));
    const nh = Math.max(2, Math.floor(h));
    if (nw === this.width && nh === this.height) return;
    this.width = nw;
    this.height = nh;
    this.rt.setSize(nw, nh);
  }

  render(renderer, camera, mesh) {
    // 与 3DGS 网格保持同一变换（左侧滑块缩放时要跟着变）
    if (mesh) {
      this.points.position.copy(mesh.position);
      this.points.quaternion.copy(mesh.quaternion);
      this.points.scale.copy(mesh.scale);
    }
    this.material.uniforms.uPx.value =
      0.5 * this.height * Math.abs(camera.projectionMatrix.elements[5]);
    // 主合成用的深度贴图：与 tDepth 同量纲（NDC 深度）
    this.material.uniforms.uLinMode.value = 0;
    this.material.uniforms.uNear.value = camera.near;
    this.material.uniforms.uFar.value = camera.far;

    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    camera.layers.set(0);
    renderer.setRenderTarget(this.rt);
    // 背景必须填深度 1.0（远），未被点覆盖的像素才不会误判成“最近点”
    renderer.setClearColor(0xffffff, 1);
    renderer.clear(true, true, false);
    renderer.render(this.scene, camera);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.autoClear = prevAutoClear;
  }

  dispose() {
    this.points.geometry.dispose();
    this.material.dispose();
    this.rt.dispose();
  }
}
