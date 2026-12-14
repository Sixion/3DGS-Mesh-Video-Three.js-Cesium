/**
 * 投影机图标贴图（小圆环 + 相机剪影 + 标签）
 *
 * 纯 canvas 生成，不依赖任何图片资源 —— 插件拷到别的项目里不需要带 assets。
 */
import * as THREE from 'three';

export function projectorIconTexture(label, color = '#57e3cd') {
  const W = 128, H = 96;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  const cx = W / 2, cy = 34;

  // 光晕
  const glow = g.createRadialGradient(cx, cy, 10, cx, cy, 30);
  glow.addColorStop(0, 'rgba(6,16,18,.55)');
  glow.addColorStop(1, 'rgba(6,16,18,0)');
  g.fillStyle = glow;
  g.beginPath(); g.arc(cx, cy, 30, 0, 6.283); g.fill();

  // 圆环
  g.beginPath();
  g.arc(cx, cy, 17, 0, 6.283);
  g.strokeStyle = color;
  g.lineWidth = 2;
  g.stroke();
  g.beginPath();
  g.arc(cx, cy, 17, 0, 6.283);
  g.strokeStyle = 'rgba(255,255,255,.25)';
  g.lineWidth = 0.8;
  g.stroke();

  // 相机图形
  g.save();
  g.translate(cx, cy);
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(-9, -5.5, 18, 11, 2);
  g.fill();
  g.fillStyle = 'rgba(4,12,14,.95)';
  g.beginPath(); g.arc(0, 0, 3.6, 0, 6.283); g.fill();
  g.fillStyle = color;
  g.beginPath(); g.arc(0, 0, 1.9, 0, 6.283); g.fill();
  g.beginPath(); g.roundRect(-6, -8, 5, 3, 1); g.fill();
  g.restore();

  // 标签
  g.font = '600 15px ui-monospace, Menlo, monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(232,250,248,.92)';
  g.shadowColor = 'rgba(0,0,0,.85)';
  g.shadowBlur = 6;
  g.fillText(label, cx, 60);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  return t;
}
