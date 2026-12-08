/**
 * gauss.bin（32B/点：pos f32×3 / scale f32×3 / color u8×3 / opacity u8 / quat i8×4）
 *   → .splat（antimatter15 格式，32B/点：pos f32×3 / scale f32×3 / rgba u8×4 / rot u8×4）
 *
 * 供 Spark（@sparkjsdev/spark）等标准 3DGS 渲染器直接加载。
 *
 * 用法：node tools/convert_splat.mjs [输入] [输出] [--depth]
 *
 * 深度代理（投影遮挡用）默认**不生成**：运行时 SplatDepth 直接从 .splat 抽样，
 * 少一个文件就不会出现「模型换了、depth.bin 忘了换」的错配。
 * 只有服务器不支持 HTTP Range、又不想整包下载 .splat 时才需要 `--depth` 预生成。
 */
import fs from 'node:fs';
import path from 'node:path';

const wantDepth = process.argv.includes('--depth');
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const src = args[0] || 'assets/gauss.bin';
const dst = args[1] || 'assets/model.splat';

const buf = fs.readFileSync(src);
const n = Math.floor(buf.length / 32);
if (!n) throw new Error('输入文件为空或格式不符');

const pos = new Float32Array(buf.buffer, buf.byteOffset, n * 3);
const scl = new Float32Array(buf.buffer, buf.byteOffset + n * 12, n * 3);
const col = new Uint8Array(buf.buffer, buf.byteOffset + n * 24, n * 3);
const opa = new Uint8Array(buf.buffer, buf.byteOffset + n * 27, n);
const quat = new Int8Array(buf.buffer, buf.byteOffset + n * 28, n * 4);

// --- 清理 floaters：3DGS 训练会留下少量“尺度异常大”的高斯（直径可达 1m），
//     在场景里表现为半透明白色大圆盘。按尺度分位裁剪，避免“白雾/白球”。
const SCALE_KILL = 0.05;    // 超过此半径（米）的点直接丢弃
const SCALE_CLAMP = 0.04;   // 介于两者之间的点：压到该半径，同时压低不透明度
const keep = [];
for (let i = 0; i < n; i++) {
  const mx = Math.max(scl[i * 3], scl[i * 3 + 1], scl[i * 3 + 2]);
  if (mx <= SCALE_KILL) keep.push(i);
}
const m = keep.length;

const out = Buffer.allocUnsafe(m * 32);
const f32 = new Float32Array(out.buffer, out.byteOffset, m * 8);
const u8 = new Uint8Array(out.buffer, out.byteOffset, m * 32);

for (let k = 0; k < m; k++) {
  const i = keep[k];
  const i3 = i * 3;
  const i4 = i * 4;
  const b = k * 32;

  // position（.splat 与 three 相同：x 右 / y 上 / z 朝观察者）
  f32[k * 8] = pos[i3];
  f32[k * 8 + 1] = pos[i3 + 1];
  f32[k * 8 + 2] = pos[i3 + 2];

  // scale：antimatter15 的 .splat 存的是已经 exp 过的绝对尺度
  const mx = Math.max(scl[i3], scl[i3 + 1], scl[i3 + 2]);
  const k2 = mx > SCALE_CLAMP ? SCALE_CLAMP / mx : 1;
  f32[k * 8 + 3] = scl[i3] * k2;
  f32[k * 8 + 4] = scl[i3 + 1] * k2;
  f32[k * 8 + 5] = scl[i3 + 2] * k2;

  // color：RGB + A（A 为不透明度）
  // 3DGS 的 SH-DC 颜色是“照片值”，在 PBR 场景里会明显偏亮；
  // 统一压一档，让点云和阳光下的石面/木构落在同一曝光上。
  // gamma 压缩 + 整体压暗：高光不再“爆白”，中间调仍然保留
  u8[b + 24] = Math.round(Math.pow(col[i3] / 255, 1.25) * 191);
  u8[b + 25] = Math.round(Math.pow(col[i3 + 1] / 255, 1.25) * 191);
  u8[b + 26] = Math.round(Math.pow(col[i3 + 2] / 255, 1.25) * 191);
  // 被压过尺度的点同时压低 alpha，避免缩成小点后仍很“实”
  // 提高每点不透明度：这个扫描点密度偏低，原始 alpha 叠加后仍是半透明，
  // 放大 alpha 让表层几个 splat 就能累积到不透明，避免“透出背面”。
  const op = Math.min(255, Math.round(opa[i] * 1.75));
  u8[b + 27] = mx > SCALE_CLAMP ? Math.round(op * 0.45) : op;

  // rotation：.splat 用 (q + 1) * 128 的 uint8 量化
  u8[b + 28] = quat[i4] + 128;
  u8[b + 29] = quat[i4 + 1] + 128;
  u8[b + 30] = quat[i4 + 2] + 128;
  u8[b + 31] = quat[i4 + 3] + 128;
}

fs.writeFileSync(dst, out);
const mb = (out.length / 1048576).toFixed(1);
console.log(`wrote ${dst}  ${m}/${n} splats  ${mb} MB  (dropped ${n - m} oversized)`);

/* ---------------------------------------------------------------
 * 深度代理（可选，--depth）：只保留点中心与半径，供视频投影做遮挡。
 * 16 B/点（pos f32×3 + radius f32×1），按 stride 抽样。
 * 注意：运行时默认已从 .splat 自动抽样，这里只是「无 Range 环境」的预生成备选。
 * 输出名由 .splat 的文件名派生（xxx.splat → xxx.depth.bin），
 * 不能用字面量替换 —— 输出名不叫 model.splat 时会把 .splat 覆盖掉。
 * --------------------------------------------------------------- */
if (wantDepth) {
  const DEPTH_STRIDE = 3;
  const dCount = Math.floor(m / DEPTH_STRIDE);
  const depth = Buffer.allocUnsafe(dCount * 16);
  const dPos = new Float32Array(depth.buffer, depth.byteOffset, dCount * 3);
  const dRad = new Float32Array(depth.buffer, depth.byteOffset + dCount * 12, dCount);
  const expand = Math.sqrt(DEPTH_STRIDE);

  for (let k = 0; k < dCount; k++) {
    const s = k * DEPTH_STRIDE;
    dPos[k * 3] = f32[s * 8];
    dPos[k * 3 + 1] = f32[s * 8 + 1];
    dPos[k * 3 + 2] = f32[s * 8 + 2];
    dRad[k] = Math.max(f32[s * 8 + 3], f32[s * 8 + 4], f32[s * 8 + 5]) * expand;
  }

  const parsed = path.parse(dst);
  const depthDst = path.join(parsed.dir, `${parsed.name}.depth.bin`);
  if (path.resolve(depthDst) === path.resolve(dst)) throw new Error('深度代理输出名与 .splat 相同，拒绝写入');
  fs.writeFileSync(depthDst, depth);
  console.log(`wrote ${depthDst}  ${dCount} points  ${(depth.length / 1048576).toFixed(1)} MB  (1/${DEPTH_STRIDE})`);
} else {
  console.log('未生成 depth.bin（运行时默认从 .splat 自动抽样；确实需要请加 --depth）');
}
