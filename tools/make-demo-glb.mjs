/**
 * 生成一个最小 glb 占位模型（影壁），用于验证「外部 Mesh 加载 + 投影贴合」管线。
 * 换自己的模型后这个文件可以删掉。
 *
 * 只写必要字段：一个薄长方体（长 7m × 高 3.2m × 厚 0.5m），灰石色，
 * 24 顶点（每面独立法线）+ 36 索引，输出标准 glTF 2.0 二进制。
 */
import fs from 'node:fs';
import path from 'node:path';

const W = 7.0, H = 3.2, D = 0.5;   // 宽 / 高 / 厚（米）
const hw = W / 2, hh = H / 2, hd = D / 2;

// 6 个面，每面 4 顶点（逆时针，法线朝外）
const faces = [
  { n: [0, 0, 1],  v: [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]] },   // 前 +Z
  { n: [0, 0, -1], v: [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]] }, // 后 -Z
  { n: [1, 0, 0],  v: [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]] },   // 右 +X
  { n: [-1, 0, 0], v: [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]] }, // 左 -X
  { n: [0, 1, 0],  v: [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]] },   // 上 +Y
  { n: [0, -1, 0], v: [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]] }, // 下 -Y
];

const pos = [], nrm = [], idx = [];
faces.forEach((f, fi) => {
  const base = fi * 4;
  for (const v of f.v) { pos.push(...v); nrm.push(...f.n); }
  idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
});

const positions = new Float32Array(pos);
const normals = new Float32Array(nrm);
const indices = new Uint16Array(idx);

const min = [Math.min(...positions.filter((_, i) => i % 3 === 0)),
             -hh, -hd];
const max = [Math.max(...positions.filter((_, i) => i % 3 === 0)),
             hh, hd];

// --- 拼 BIN ---
const posBuf = Buffer.from(positions.buffer);
const nrmBuf = Buffer.from(normals.buffer);
const idxBuf = Buffer.from(indices.buffer);
const bin = Buffer.concat([posBuf, nrmBuf, idxBuf]);
const posOff = 0, nrmOff = posBuf.length, idxOff = posBuf.length + nrmBuf.length;

const gltf = {
  asset: { version: '2.0', generator: 'wenlv-demo placeholder' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, name: 'ScreenWall' }],
  meshes: [{
    name: 'ScreenWall',
    primitives: [{
      attributes: { POSITION: 0, NORMAL: 1 },
      indices: 2,
      material: 0,
    }],
  }],
  materials: [{
    name: 'Stone',
    pbrMetallicRoughness: {
      baseColorFactor: [0.62, 0.60, 0.56, 1.0],
      metallicFactor: 0.0,
      roughnessFactor: 0.88,
    },
  }],
  buffers: [{ byteLength: bin.length }],
  bufferViews: [
    { buffer: 0, byteOffset: posOff, byteLength: posBuf.length, target: 34962 },
    { buffer: 0, byteOffset: nrmOff, byteLength: nrmBuf.length, target: 34962 },
    { buffer: 0, byteOffset: idxOff, byteLength: idxBuf.length, target: 34963 },
  ],
  accessors: [
    { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3', min, max },
    { bufferView: 1, componentType: 5126, count: normals.length / 3, type: 'VEC3' },
    { bufferView: 2, componentType: 5123, count: indices.length, type: 'SCALAR' },
  ],
};

// --- 拼 GLB ---
const jsonStr = JSON.stringify(gltf);
const jsonBuf = Buffer.from(jsonStr, 'utf8');
const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
const jsonChunk = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]); // 空格填充
const binPad = (4 - (bin.length % 4)) % 4;
const binChunk = Buffer.concat([bin, Buffer.alloc(binPad, 0)]);

const total = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);   // "glTF"
header.writeUInt32LE(2, 4);
header.writeUInt32LE(total, 8);

const jsonHeader = Buffer.alloc(8);
jsonHeader.writeUInt32LE(jsonChunk.length, 0);
jsonHeader.writeUInt32LE(0x4e4f534a, 4); // "JSON"

const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(binChunk.length, 0);
binHeader.writeUInt32LE(0x004e4942, 4); // "BIN"

const outPath = process.argv[2] || 'assets/mesh/demo.glb';
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, Buffer.concat([header, jsonHeader, jsonChunk, binHeader, binChunk]));
console.log(`wrote ${outPath}  ${(total / 1024).toFixed(1)} KB  ${W}×${H}×${D}m`);
