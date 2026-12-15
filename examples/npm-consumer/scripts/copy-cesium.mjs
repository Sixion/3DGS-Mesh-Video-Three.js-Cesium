/**
 * 把 Cesium 的静态资源从 node_modules 拷到 public/cesium。
 * Cesium 用 <script> 全局脚本方式加载（插件要求 window.Cesium），
 * 其 Workers / Assets / Widgets / ThirdParty 必须能被 HTTP 访问到。
 * 幂等：目标已存在且有 Cesium.js 时跳过。
 *
 * 用 shell 的 cp -r 而不是 fs.cpSync：后者在本机 Node 22 + Windows 上递归拷
 * Cesium 的几百个文件时会触发原生层崩溃（0xC0000409）。
 */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const src = path.join(path.dirname(require.resolve('cesium/package.json')), 'Build', 'Cesium');
const dst = path.join(root, 'public', 'cesium');

if (fs.existsSync(path.join(dst, 'Cesium.js'))) {
  console.log('[copy-cesium] 已存在，跳过');
  process.exit(0);
}
fs.mkdirSync(dst, { recursive: true });
for (const dir of ['Assets', 'ThirdParty', 'Widgets', 'Workers']) {
  execFileSync('cp', ['-r', path.join(src, dir), dst], { stdio: 'inherit' });
}
fs.copyFileSync(path.join(src, 'Cesium.js'), path.join(dst, 'Cesium.js'));
console.log('[copy-cesium] 静态资源就绪:', dst);
