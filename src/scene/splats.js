/**
 * 3DGS（3D Gaussian Splatting）渲染器
 * - 点云按深度桶排序后以高斯衰减点精灵绘制
 * - 写入深度缓冲，使其与 Mesh 之间形成正确的前后遮挡（深度融合的基础）
 */
import * as THREE from 'three';

const VERT = /* glsl */`
attribute vec3 aColor;
attribute float aScale;
attribute float aOpacity;
uniform float uPixelScale;
uniform float uSizeMul;
uniform float uMinPx;
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float z = -mv.z;
  gl_Position = projectionMatrix * mv;

  // aScale 为高斯 σ；直径取 ±2.5σ（5σ），保证点与点之间互相盖住
  float px = aScale * uSizeMul * uPixelScale / max(z, 0.05);
  gl_PointSize = clamp(2.6 * px, uMinPx, 34.0);

  // 3DGS 直出颜色是“照片值”，比 PBR 场景亮；压一档并轻微降饱和，才和场景落在同一曝光
  // 降对比：把颜色往平均亮度收一点，并把纯黑点抬起来，避免缝隙像“洞”
  float lum = dot(aColor, vec3(0.299, 0.587, 0.114));
  vec3 c = mix(vec3(lum), aColor, 0.80);
  vColor = c * 0.50 + vec3(0.018);
  float fade = smoothstep(0.4, 2.0, z);
  // 不透明实体渲染：不透明度只用于裁剪弱边缘
  vAlpha = clamp(aOpacity * 2.4, 0.25, 1.0) * fade;
}
`;

const FRAG = /* glsl */`
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec2 d = (gl_PointCoord - 0.5) * 5.2;   // ±2.6σ → σ 单位
  float r2 = dot(d, d);
  if (r2 > 6.76) discard;
  float a = vAlpha * exp(-0.5 * r2);
  if (a < 0.05) discard;
  // 不透明输出：任何角度都不会透出背面（这是“实体感”的关键）
  gl_FragColor = vec4(vColor, 1.0);
}
`;


/** 各向异性（EWA 近似）：按 3D 协方差投影成屏幕椭圆，保留细节又能填缝 */
const VERT_ANISO = /* glsl */`
attribute vec3 aColor;
attribute vec3 aScale;
attribute vec4 aQuat;
attribute float aOpacity;
uniform float uPixelScale;
uniform float uSizeMul;
uniform float uMinPx;
varying vec3 vColor;
varying float vAlpha;
varying vec3 vEllipse;   // cos, sin, ratio

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;

  vec4 q = normalize(aQuat);
  float x = q.x, y = q.y, z = q.z, w = q.w;
  // 列主序：列向量即旋转矩阵的列
  mat3 R = mat3(
    1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y + z * w), 2.0 * (x * z - y * w),
    2.0 * (x * y - z * w), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z + x * w),
    2.0 * (x * z + y * w), 2.0 * (y * z - x * w), 1.0 - 2.0 * (x * x + y * y)
  );
  mat3 S = mat3(aScale.x * uSizeMul, 0.0, 0.0,
                0.0, aScale.y * uSizeMul, 0.0,
                0.0, 0.0, aScale.z * uSizeMul);
  mat3 M = R * S;
  mat3 Sigma = M * transpose(M);

  mat3 V = mat3(modelViewMatrix);
  mat3 SigmaV = V * Sigma * transpose(V);

  float zz = max(-mv.z, 0.2);
  float f = uPixelScale;
  mat3 J = mat3(
    vec3(f / zz, 0.0, 0.0),
    vec3(0.0, f / zz, 0.0),
    vec3(-f * mv.x / (zz * zz), -f * mv.y / (zz * zz), 0.0)
  );
  mat3 T = J * SigmaV * transpose(J);

  float a = T[0][0];
  float b = T[0][1];
  float c = T[1][1];
  float mid = 0.5 * (a + c);
  float rad = sqrt(max(0.0, mid * mid - abs(a * c - b * b)));
  float l1 = max(mid + rad, 0.05);
  float l2 = max(mid - rad, 0.05);
  float radius = sqrt(l1);

  // 点精灵边长取 ±3σ（6σ 直径），否则每个高斯只画出核心一小块，整片就是“纱窗”
  gl_PointSize = clamp(5.0 * radius, uMinPx, 720.0);

  // 主轴方向与轴比（过扁的椭圆会闪烁，限制最小轴比）
  vec2 dir = abs(b) < 1e-6 ? vec2(1.0, 0.0) : normalize(vec2(b, l1 - a));
  vEllipse = vec3(dir.x, dir.y, clamp(sqrt(l2 / l1), 0.35, 1.0));

  vColor = aColor;
  vAlpha = aOpacity * smoothstep(0.4, 2.2, -mv.z);
}
`;

const FRAG_ANISO = /* glsl */`
varying vec3 vColor;
varying float vAlpha;
varying vec3 vEllipse;

void main() {
  vec2 d = gl_PointCoord - 0.5;
  // 旋到椭圆主轴
  vec2 r = vec2(d.x * vEllipse.x + d.y * vEllipse.y,
               -d.x * vEllipse.y + d.y * vEllipse.x);
  // 点精灵边长 = 5σ，故 ±0.5 对应 ±2.5σ
  vec2 n = vec2(r.x * 5.0, r.y * 5.0 / vEllipse.z);
  float r2 = dot(n, n);
  if (r2 > 6.25) discard;
  float a = vAlpha * exp(-0.5 * r2);
  if (a < 0.30) discard;                  // 不透明渲染：太淡的边缘直接裁掉
  gl_FragColor = vec4(vColor, a);
}
`;

function srgbToLinear(c) {
  return c < 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export class SplatField {
  /** 从 convert_ply.mjs 产出的紧凑二进制加载真实 3DGS 模型 */
  static async fromBinary(url, opts = {}) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('3DGS 加载失败: ' + res.status);
    const buf = await res.arrayBuffer();
    const count = Math.floor(buf.byteLength / 32);
    // 紧凑格式（32B/点）：位置 f32×3 / 尺度 f32×3 / 颜色 u8×3 / 不透明度 u8 / 四元数 i8×4
    // 尺度紧接位置排布，保证 Float32 视图的 4 字节对齐
    const positions = new Float32Array(buf, 0, count * 3);
    const scalesRaw = new Float32Array(buf, count * 12, count * 3);
    const colors = new Uint8Array(buf, count * 24, count * 3);
    const opacity = new Uint8Array(buf, count * 27, count);
    const colF = new Float32Array(count * 3);
    for (let i = 0; i < count * 3; i++) colF[i] = srgbToLinear(colors[i] / 255);
    const opaF = new Float32Array(count);
    for (let i = 0; i < count; i++) opaF[i] = Math.min(1, (opacity[i] / 255) * 1.25);
    // 各向同性圆盘：取最长轴当半径（薄片点也能盖住表面，且不会拉成毛刺）
    const scales = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      scales[i] = Math.max(scalesRaw[i * 3], scalesRaw[i * 3 + 1], scalesRaw[i * 3 + 2]) * 0.85;
    }

    return new SplatField(opts.name || 'ply', {
      positions, colors: colF, scales, opacities: opaF,
    }, {
      sizeMul: opts.sizeMul ?? 1,
      depthWrite: true,
    });
  }

  constructor(name, data, opts = {}) {
    this.name = name;
    this.count = data.positions.length / 3;
    this.baseScale = opts.baseScale ?? 1;

    const aniso = !!opts.anisotropic && !!data.quats;
    this.anisotropic = aniso;

    const g = new THREE.BufferGeometry();
    const A = (arr, n, normalized = false) => new THREE.BufferAttribute(
      arr instanceof Float32Array || arr instanceof Int8Array ? arr : new Float32Array(arr), n, normalized);
    g.setAttribute('position', A(data.positions, 3));
    g.setAttribute('aColor', A(data.colors, 3));
    g.setAttribute('aScale', A(data.scales, aniso ? 3 : 1));
    g.setAttribute('aOpacity', A(data.opacities, 1));
    if (aniso) g.setAttribute('aQuat', A(data.quats, 4, true));

    const index = new Uint32Array(this.count);
    for (let i = 0; i < this.count; i++) index[i] = i;
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.boundingSphere = computeBounds(data.positions);
    this.geometry = g;
    this.indexArray = index;

    this.scaleBase = opts.sizeMul ?? (aniso ? 1 : this.baseScale);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uPixelScale: { value: 1200 },
        uSizeMul: { value: opts.sizeMul ?? (aniso ? 1 : this.baseScale) },
        uMinPx: { value: 1.8 },
      },
      vertexShader: aniso ? VERT_ANISO : VERT,
      fragmentShader: aniso ? FRAG_ANISO : FRAG,
      // 点云按“不透明实体”渲染：写深度 + 实心点
      transparent: false,
      depthTest: true,
      depthWrite: true,
      blending: THREE.NormalBlending,
      toneMapped: true,
    });

    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.points.name = `splats:${name}`;

    this._depth = new Float32Array(this.count);
    this._bucket = new Uint32Array(this.count);
    this._counts = null;
    this._lastCam = new THREE.Vector3(1e9, 0, 0);
    this._lastQ = new THREE.Quaternion().set(1e9, 0, 0, 0);
    this.dirty = true;
  }

  setScale(mul) {
    this.material.uniforms.uSizeMul.value = this.scaleBase * mul;
  }

  /** 依据当前相机做深度排序（远 → 近），仅在相机变化时执行 */
  sort(camera, force = false) {
    if (!force && !this.dirty) return;
    const p = this.geometry.attributes.position.array;
    const n = this.count;
    const e = camera.matrixWorldInverse.elements;
    const depth = this._depth;

    let min = Infinity, max = -Infinity;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      const z = e[2] * p[i3] + e[6] * p[i3 + 1] + e[10] * p[i3 + 2] + e[14];
      depth[i] = z;
      if (z < min) min = z;
      if (z > max) max = z;
    }
    const span = Math.max(max - min, 1e-4);
    const BUCKETS = 2048;
    if (!this._counts) this._counts = new Uint32Array(BUCKETS + 1);
    this._counts.fill(0);
    const scaleB = BUCKETS / span;
    for (let i = 0; i < n; i++) {
      // 远（z 更负）先绘制 → 反转桶序
      let b = ((max - depth[i]) * scaleB) | 0;
      if (b < 0) b = 0; if (b > BUCKETS - 1) b = BUCKETS - 1;
      this._bucket[i] = b;
      this._counts[b + 1]++;
    }
    for (let b = 1; b <= BUCKETS; b++) this._counts[b] += this._counts[b - 1];
    const idx = this.indexArray;
    const cursor = this._counts;
    for (let i = 0; i < n; i++) {
      const b = this._bucket[i];
      idx[cursor[b]++] = i;
    }
    this.geometry.index.needsUpdate = true;
    this.dirty = false;
  }

  updateUniforms(camera, bufferHeight) {
    // gl_PointSize 与投影矩阵保持一致的像素比例
    const p11 = camera.projectionMatrix.elements[5];
    this.material.uniforms.uPixelScale.value = 0.5 * bufferHeight * Math.abs(p11);
  }
}

function computeBounds(positions) {
  const b = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < positions.length; i += 3) {
    v.set(positions[i], positions[i + 1], positions[i + 2]);
    b.expandByPoint(v);
  }
  const s = new THREE.Sphere();
  b.getBoundingSphere(s);
  return s;
}

/* ------------------------------------------------------------------ *
 * 程序化 3DGS 资产生成（SDF 采样，模拟实景三维重建的点云）
 * ------------------------------------------------------------------ */

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const sdSphere = (x, y, z, cx, cy, cz, r) =>
  Math.hypot(x - cx, y - cy, z - cz) - r;

function sdEllipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
  const k0 = Math.hypot(px, py, pz);
  const k1 = Math.hypot(px / rx, py / ry, pz / rz);
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

function sdCapsule(x, y, z, ax, ay, az, bx, by, bz, r) {
  const pax = x - ax, pay = y - ay, paz = z - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  let h = (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz);
  h = Math.max(0, Math.min(1, h));
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - r;
}

/** 石狮 SDF（面向 +z） */
function lionSDF(x, y, z) {
  let d = 1e9;
  // 身躯
  d = Math.min(d, sdEllipsoid(x, y, z, 0, 1.0, -0.05, 0.5, 0.52, 0.78));
  // 胸
  d = Math.min(d, sdEllipsoid(x, y, z, 0, 1.2, 0.42, 0.46, 0.5, 0.42));
  // 前腿
  d = Math.min(d, sdCapsule(x, y, z, -0.3, 1.15, 0.5, -0.34, 0.02, 0.62, 0.15));
  d = Math.min(d, sdCapsule(x, y, z, 0.3, 1.15, 0.5, 0.34, 0.02, 0.62, 0.15));
  // 后腿（蹲坐）
  d = Math.min(d, sdEllipsoid(x, y, z, -0.42, 0.34, -0.42, 0.22, 0.34, 0.42));
  d = Math.min(d, sdEllipsoid(x, y, z, 0.42, 0.34, -0.42, 0.22, 0.34, 0.42));
  // 颈/鬃
  d = Math.min(d, sdSphere(x, y, z, 0, 1.62, 0.34, 0.42));
  // 头
  d = Math.min(d, sdEllipsoid(x, y, z, 0, 2.0, 0.5, 0.34, 0.32, 0.34));
  // 吻部
  d = Math.min(d, sdEllipsoid(x, y, z, 0, 1.9, 0.82, 0.22, 0.18, 0.2));
  // 鬃毛球
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const rr = 0.44;
    d = Math.min(d, sdSphere(x, y, z, Math.cos(a) * rr, 2.0 + Math.sin(a * 2) * 0.05, 0.34 + Math.sin(a) * 0.12, 0.19));
  }
  // 耳朵
  d = Math.min(d, sdSphere(x, y, z, -0.26, 2.24, 0.44, 0.09));
  d = Math.min(d, sdSphere(x, y, z, 0.26, 2.24, 0.44, 0.09));
  // 尾巴
  d = Math.min(d, sdCapsule(x, y, z, 0, 1.1, -0.68, 0, 1.5, -0.95, 0.1));
  return d;
}

function lionNormal(x, y, z, e = 0.012) {
  const dx = lionSDF(x + e, y, z) - lionSDF(x - e, y, z);
  const dy = lionSDF(x, y + e, z) - lionSDF(x, y - e, z);
  const dz = lionSDF(x, y, z + e) - lionSDF(x, y, z - e);
  const l = Math.hypot(dx, dy, dz) || 1;
  return [dx / l, dy / l, dz / l];
}

export function makeLionSplats(target = 42000, seed = 2024) {
  const R = rng(seed);
  const pos = [], col = [], scl = [], opa = [];
  const base = new THREE.Color('#9b958a');
  const moss = new THREE.Color('#6f7a5f');
  let guard = 0;
  while (pos.length / 3 < target && guard < 9e6) {
    guard++;
    const x = (R() - 0.5) * 1.5;
    const y = R() * 2.5;
    const z = (R() - 0.5) * 2.4 - 0.1;
    const d = lionSDF(x, y, z);
    if (Math.abs(d) > 0.011) continue;

    const n = lionNormal(x, y, z);
    let c = base.clone();
    // 顶部受光、底部与缝隙变暗
    const lum = 0.58 + 0.48 * Math.max(n[1], 0) + 0.2 * Math.max(n[2], 0);
    const ao = 0.42 + 0.58 * Math.min(1, y / 1.5);
    c.multiplyScalar(Math.min(1.2, lum * ao));
    // 苔痕
    if (y < 0.55 && R() < 0.35) c.lerp(moss, 0.15 + R() * 0.25);
    // 石质颗粒
    const g = (R() - 0.5) * 0.10;
    c.offsetHSL((R() - 0.5) * 0.02, 0, g);

    pos.push(x, y, z);
    col.push(c.r, c.g, c.b);
    scl.push(0.023 + R() * 0.017);
    opa.push(0.82 + R() * 0.18);
  }
  return { positions: pos, colors: col, scales: scl, opacities: opa };
}

/** 古树点云（冠层 + 主干） */
export function makeTreeSplats(target = 24000, seed = 7) {
  const R = rng(seed);
  const pos = [], col = [], scl = [], opa = [];
  const greens = ['#55693f', '#465c33', '#63764a', '#3b4f2c', '#718353'];
  const trunk = new THREE.Color('#4a3a2a');
  const H = 6.6;

  // 冠层：5 个椭球团
  const blobs = [
    [0, H * 0.72, 0, 2.3], [1.1, H * 0.62, 0.6, 1.7], [-1.2, H * 0.66, -0.4, 1.8],
    [0.3, H * 0.86, -0.9, 1.5], [-0.5, H * 0.55, 1.1, 1.5],
  ];
  let g2 = 0;
  while (pos.length / 3 < target && g2 < 4e6) {
    g2++;
    const b = blobs[(R() * blobs.length) | 0];
    const th = R() * Math.PI * 2;
    const ph = Math.acos(2 * R() - 1);
    const rr = Math.pow(R(), 0.42) * b[3];
    const x = b[0] + Math.sin(ph) * Math.cos(th) * rr;
    const y = b[1] + Math.cos(ph) * rr * 0.8;
    const z = b[2] + Math.sin(ph) * Math.sin(th) * rr;
    if (y < 2.2) continue;
    const c = new THREE.Color(greens[(R() * greens.length) | 0]);
    c.multiplyScalar(0.55 + 0.55 * Math.pow(R(), 0.6));
    pos.push(x, y, z);
    col.push(c.r, c.g, c.b);
    scl.push(0.07 + R() * 0.075);
    opa.push(0.5 + R() * 0.45);
  }
  // 主干
  for (let i = 0; i < 5000; i++) {
    const t = R();
    const a = R() * Math.PI * 2;
    const r = (0.3 - t * 0.12) * (0.6 + R() * 0.7);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = t * 3.4;
    const c = trunk.clone().multiplyScalar(0.7 + R() * 0.5);
    pos.push(x, y, z);
    col.push(c.r, c.g, c.b);
    scl.push(0.05 + R() * 0.04);
    opa.push(0.85);
  }
  return { positions: pos, colors: col, scales: scl, opacities: opa };
}
