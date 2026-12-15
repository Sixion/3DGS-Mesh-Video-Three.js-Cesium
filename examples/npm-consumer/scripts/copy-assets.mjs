/**
 * 把仓库演示资源链接到示例项目的 public/assets 下。
 * 优先用硬链接（Windows/NTFS 无需管理员权限，且与源文件共享磁盘块，
 * 60MB 的 model.splat 不会重复占用空间）；失败时回退为软链、再回退为拷贝。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const repoAssets = path.resolve(root, '..', '..', 'assets');
const out = path.join(root, 'public', 'assets');

const files = [
  ['model.splat', 'model.splat'],
  ['video.mp4', 'video.mp4'],
  ['mesh/demo.glb', 'mesh/demo.glb'],
];

fs.mkdirSync(path.join(out, 'mesh'), { recursive: true });
for (const [from, to] of files) {
  const src = path.join(repoAssets, from);
  const dst = path.join(out, to);
  if (fs.existsSync(dst)) continue;
  if (!fs.existsSync(src)) {
    console.warn('[copy-assets] 源不存在，跳过:', src);
    continue;
  }
  try {
    fs.linkSync(src, dst); // 硬链接：零额外空间
    console.log('[copy-assets] 硬链接:', to);
  } catch {
    try {
      fs.symlinkSync(src, dst, 'file');
      console.log('[copy-assets] 软链接:', to);
    } catch {
      fs.copyFileSync(src, dst);
      console.log('[copy-assets] 拷贝:', to);
    }
  }
}
