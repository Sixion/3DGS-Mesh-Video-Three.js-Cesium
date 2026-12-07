/**
 * 3DGS PLY → 浏览器友好二进制
 * 输入：INRIA 3D Gaussian Splatting 训练输出（含 f_dc / f_rest / opacity / scale / rot）
 * 输出：assets/gauss.bin + assets/gauss.json（位置 f32×3 / 颜色 u8×3 / 尺度 f32×3 / 不透明度 u8 / 四元数 i8×4）
 */
import fs from 'node:fs';

const IN = process.argv[2] || '2c11a903.ply';
const OUT_BIN = 'assets/gauss.bin';
const OUT_META = 'assets/gauss.json';
const MAX_POINTS = +(process.argv[3] || 760000);
const TARGET = +(process.argv[4] || 7.2);   // 目标高度（米）
const ROT = (process.argv[5] || '0,0,0').split(',').map(Number); // 欧拉角(弧度) rx,ry,rz

const SH_C0 = 0.28209479177387814;

const buf = fs.readFileSync(IN);
const headerEnd = buf.indexOf('end_header\n') + 11;
const header = buf.subarray(0, headerEnd).toString('utf8');
const n = +header.match(/element vertex (\d+)/)[1];
const propNames = [...header.matchAll(/property float (\w+)/g)].map((m) => m[1]);
const stride = propNames.length * 4;
const idx = (name) => propNames.indexOf(name);

const OFF_X = idx('x'), OFF_S0 = idx('scale_0'), OFF_DC = idx('f_dc_0'),
  OFF_A = idx('opacity'), OFF_R = idx('rot_0');

console.log(`vertices=${n} props=${propNames.length} stride=${stride}B`);

/** 读取第 i 个顶点的 float32 视图 */
const body = Buffer.from(buf.subarray(headerEnd)); // 复制一份，保证 4 字节对齐
const f32 = new Float32Array(body.buffer, body.byteOffset, n * propNames.length);
const at = (i, o) => f32[i * propNames.length + o];

// 1) 采样下标
let seed = 20261206;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const step = n / MAX_POINTS;
const picks = [];
for (let k = 0; k < MAX_POINTS; k++) {
  let i = Math.floor(k * step + (rnd() - 0.5) * step * 0.9);
  if (i < 0) i = 0;
  if (i >= n) i = n - 1;
  picks.push(i);
}
const m = picks.length;

// 2) 读出采样点（按欧拉角旋转，顺序 Z→Y→X）+ 计算包围盒
const [rx, ry, rz] = ROT;
const cz = Math.cos(rz), sz = Math.sin(rz);
const cy = Math.cos(ry), sy = Math.sin(ry);
const cx = Math.cos(rx), sx = Math.sin(rx);
const rot = (x, y, z) => {
  // Z
  let x1 = x * cz - y * sz, y1 = x * sz + y * cz, z1 = z;
  // Y
  let x2 = x1 * cy + z1 * sy, y2 = y1, z2 = -x1 * sy + z1 * cy;
  // X
  let x3 = x2, y3 = y2 * cx - z2 * sx, z3 = y2 * sx + z2 * cx;
  return [x3, y3, z3];
};
const raw = new Float32Array(m * 3);
let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
for (let k = 0; k < m; k++) {
  const i = picks[k];
  const [x, yr, zr] = rot(at(i, OFF_X), at(i, OFF_X + 1), at(i, OFF_X + 2));
  raw[k * 3] = x; raw[k * 3 + 1] = yr; raw[k * 3 + 2] = zr;
  if (x < mn[0]) mn[0] = x; if (x > mx[0]) mx[0] = x;
  if (yr < mn[1]) mn[1] = yr; if (yr > mx[1]) mx[1] = yr;
  if (zr < mn[2]) mn[2] = zr; if (zr > mx[2]) mx[2] = zr;
}
const size = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
console.log('rotated bounds size', size.map((v) => v.toFixed(3)), 'mn', mn.map((v) => v.toFixed(3)));

// 3) 归一化：x/z 居中、y 落地，按高度缩放到 TARGET
const baseScale = TARGET / Math.max(size[1], 1e-6);
const midX = (mn[0] + mx[0]) / 2, midZ = (mn[2] + mx[2]) / 2, baseY = mn[1];

const positions = new Float32Array(m * 3);
const scales = new Float32Array(m * 3);
const colors = new Uint8Array(m * 3);
const opacity = new Uint8Array(m);
const quats = new Int8Array(m * 4);
const cLevels = new Uint32Array(8);

for (let k = 0; k < m; k++) {
  const i = picks[k];
  positions[k * 3] = (raw[k * 3] - midX) * baseScale;
  positions[k * 3 + 1] = (raw[k * 3 + 1] - baseY) * baseScale;
  positions[k * 3 + 2] = (raw[k * 3 + 2] - midZ) * baseScale;

  const s0 = Math.exp(at(i, OFF_S0)) * baseScale;
  const s1 = Math.exp(at(i, OFF_S0 + 1)) * baseScale;
  const s2 = Math.exp(at(i, OFF_S0 + 2)) * baseScale;
  scales[k * 3] = s0; scales[k * 3 + 1] = s1; scales[k * 3 + 2] = s2;

  const cr = Math.min(255, Math.max(0, Math.round(255 * (0.5 + SH_C0 * at(i, OFF_DC)))));
  const cg = Math.min(255, Math.max(0, Math.round(255 * (0.5 + SH_C0 * at(i, OFF_DC + 1)))));
  const cb = Math.min(255, Math.max(0, Math.round(255 * (0.5 + SH_C0 * at(i, OFF_DC + 2)))));
  colors[k * 3] = cr; colors[k * 3 + 1] = cg; colors[k * 3 + 2] = cb;
  cLevels[Math.min(7, Math.floor((((cr + cg + cb) / 3) / 256) * 8))]++;

  const op = 1 / (1 + Math.exp(-at(i, OFF_A)));
  opacity[k] = Math.min(255, Math.max(0, Math.round(op * 255)));

  // PLY 中 rot_0..3 = (w, x, y, z)；three 使用 (x, y, z, w)
  const qw = at(i, OFF_R), qx = at(i, OFF_R + 1), qy = at(i, OFF_R + 2), qz = at(i, OFF_R + 3);
  const ql = Math.hypot(qx, qy, qz, qw) || 1;
  quats[k * 4] = Math.round((qx / ql) * 127);
  quats[k * 4 + 1] = Math.round((qy / ql) * 127);
  quats[k * 4 + 2] = Math.round((qz / ql) * 127);
  quats[k * 4 + 3] = Math.round((qw / ql) * 127);
}

fs.mkdirSync('assets', { recursive: true });
const parts = [
  Buffer.from(positions.buffer),
  Buffer.from(scales.buffer),   // 尺度紧随位置，保证 Float32 视图 4 字节对齐
  Buffer.from(colors.buffer),
  Buffer.from(opacity.buffer),
  Buffer.from(quats.buffer),
];
const bin = Buffer.concat(parts);
fs.writeFileSync(OUT_BIN, bin);
fs.writeFileSync(OUT_META, JSON.stringify({
  source: IN,
  total: n,
  count: m,
  layout: { positions: 0, scales: m * 12, colors: m * 24, opacity: m * 27, quats: m * 28, stride: 32 },
  unitHeight: TARGET,
  rotation: ROT,
  boundsSize: size,
}, null, 2));

console.log(`wrote ${OUT_BIN} (${(bin.length / 1e6).toFixed(1)} MB) count=${m} height=${TARGET}m brightness分布=${Array.from(cLevels).join(',')}`);
