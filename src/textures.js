/**
 * 程序化贴图：石板广场、青砖、木构、格栅窗、瓦垄、匾额、环境光
 */
import * as THREE from 'three';

function cv(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function finish(canvas, { repeat = [1, 1], srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

function rnd(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 石板地面 */
export function pavingTexture(repeat = [1, 1]) {
  const S = 1024;
  const c = cv(S, S);
  const g = c.getContext('2d');
  const R = rnd(7);
  g.fillStyle = '#8b8579';
  g.fillRect(0, 0, S, S);

  const n = 8;
  const cell = S / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const v = 0.86 + R() * 0.2;
      const base = [138, 132, 120];
      const jitter = R() * 8;
      g.fillStyle = `rgb(${(base[0] * v + jitter) | 0},${(base[1] * v + jitter) | 0},${(base[2] * v + jitter) | 0})`;
      const pad = 2 + R() * 2;
      g.fillRect(i * cell + pad, j * cell + pad, cell - pad * 2, cell - pad * 2);

      // 石面斑驳
      for (let k = 0; k < 26; k++) {
        g.fillStyle = `rgba(${60 + R() * 90 | 0},${58 + R() * 86 | 0},${50 + R() * 78 | 0},${0.05 + R() * 0.12})`;
        const rx = i * cell + pad + R() * (cell - pad * 2);
        const ry = j * cell + pad + R() * (cell - pad * 2);
        g.beginPath();
        g.ellipse(rx, ry, 2 + R() * 16, 1 + R() * 9, R() * 3.14, 0, 6.283);
        g.fill();
      }
    }
  }
  // 接缝勾灰
  g.strokeStyle = 'rgba(58,56,50,.55)';
  g.lineWidth = 3;
  for (let i = 0; i <= n; i++) {
    g.beginPath(); g.moveTo(i * cell, 0); g.lineTo(i * cell, S); g.stroke();
    g.beginPath(); g.moveTo(0, i * cell); g.lineTo(S, i * cell); g.stroke();
  }
  // 整体污渍
  for (let k = 0; k < 40; k++) {
    const grd = g.createRadialGradient(R() * S, R() * S, 0, R() * S, R() * S, 60 + R() * 160);
    grd.addColorStop(0, `rgba(40,38,32,${0.05 + R() * 0.08})`);
    grd.addColorStop(1, 'rgba(40,38,32,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
  }
  return finish(c, { repeat });
}

/** 青砖墙 */
export function brickTexture(repeat = [1, 1]) {
  const S = 512;
  const c = cv(S, S);
  const g = c.getContext('2d');
  const R = rnd(31);
  g.fillStyle = '#6e6a60';
  g.fillRect(0, 0, S, S);
  const rows = 24;
  const bh = S / rows;
  const bw = S / 6;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * bw * 0.5;
    for (let i = -1; i < 7; i++) {
      const v = 0.82 + R() * 0.28;
      const rr = (108 * v) | 0, gg = (106 * v) | 0, bb = (98 * v) | 0;
      g.fillStyle = `rgb(${rr},${gg},${bb})`;
      g.fillRect(i * bw + off + 1.5, r * bh + 1.5, bw - 3, bh - 3);
    }
  }
  for (let k = 0; k < 1600; k++) {
    g.fillStyle = `rgba(${30 + R() * 120 | 0},${30 + R() * 118 | 0},${26 + R() * 110 | 0},${0.04 + R() * 0.1})`;
    g.fillRect(R() * S, R() * S, 1 + R() * 5, 1 + R() * 2);
  }
  return finish(c, { repeat });
}

/** 木纹 */
export function woodTexture(repeat = [1, 1], tint = '#8c4a30') {
  const S = 512;
  const c = cv(S, S);
  const g = c.getContext('2d');
  const R = rnd(11);
  g.fillStyle = tint;
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = `rgba(0,0,0,${0.04 + R() * 0.1})`;
    g.lineWidth = 1 + R() * 2.4;
    const x = R() * S;
    g.beginPath();
    g.moveTo(x, 0);
    for (let y = 0; y <= S; y += 32) g.lineTo(x + Math.sin((y / S) * 6.28 + R()) * 4, y);
    g.stroke();
  }
  for (let i = 0; i < 30; i++) {
    g.strokeStyle = `rgba(255,220,180,${0.03 + R() * 0.05})`;
    g.lineWidth = 1;
    g.beginPath();
    const x = R() * S;
    g.moveTo(x, 0); g.lineTo(x, S); g.stroke();
  }
  return finish(c, { repeat });
}

/** 格栅窗（木格 + 暖光纸面） */
export function latticeTexture(repeat = [1, 1]) {
  const S = 512;
  const c = cv(S, S);
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, S);
  grd.addColorStop(0, '#3a2a20');
  grd.addColorStop(0.55, '#6b4a32');
  grd.addColorStop(1, '#33231a');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  // 暖色纸
  g.fillStyle = 'rgba(240,196,132,.16)';
  g.fillRect(0, 0, S, S);
  // 格栅
  g.strokeStyle = '#241610';
  const cells = 8;
  for (let i = 0; i <= cells; i++) {
    g.lineWidth = i % 2 === 0 ? 12 : 6;
    g.beginPath(); g.moveTo((i * S) / cells, 0); g.lineTo((i * S) / cells, S); g.stroke();
    g.beginPath(); g.moveTo(0, (i * S) / cells); g.lineTo(S, (i * S) / cells); g.stroke();
  }
  // 斜撑
  g.lineWidth = 4;
  g.strokeStyle = 'rgba(36,22,16,.8)';
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.moveTo(0, (i * S) / 4); g.lineTo(S, ((i + 1) * S) / 4);
    g.stroke();
  }
  return finish(c, { repeat });
}

/** 瓦垄（沿一个方向） */
export function roofTileTexture(hex = '#4b5358', repeat = [1, 1]) {
  const S = 512;
  const c = cv(S, S);
  const g = c.getContext('2d');
  const R = rnd(5);
  g.fillStyle = hex;
  g.fillRect(0, 0, S, S);
  const cols = 16;
  for (let i = 0; i < cols; i++) {
    const x = (i * S) / cols;
    const w = S / cols;
    const lg = g.createLinearGradient(x, 0, x + w, 0);
    lg.addColorStop(0, 'rgba(0,0,0,.42)');
    lg.addColorStop(0.35, 'rgba(255,255,255,.10)');
    lg.addColorStop(0.6, 'rgba(255,255,255,.02)');
    lg.addColorStop(1, 'rgba(0,0,0,.36)');
    g.fillStyle = lg;
    g.fillRect(x, 0, w, S);
  }
  // 横向瓦当接缝
  for (let j = 0; j < 10; j++) {
    g.fillStyle = 'rgba(0,0,0,.18)';
    g.fillRect(0, (j * S) / 10, S, 2);
    g.fillStyle = `rgba(255,255,255,${0.02 + R() * 0.02})`;
    g.fillRect(0, (j * S) / 10 + 2, S, 1);
  }
  for (let k = 0; k < 900; k++) {
    g.fillStyle = `rgba(${20 + R() * 40 | 0},${24 + R() * 40 | 0},${22 + R() * 36 | 0},${R() * 0.12})`;
    g.fillRect(R() * S, R() * S, 1 + R() * 3, 1 + R() * 3);
  }
  return finish(c, { repeat });
}

/** 匾额 */
export function plaqueTexture(text, sub = '') {
  const W = 512, H = 200;
  const c = cv(W, H);
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#1d2a2b');
  grd.addColorStop(0.5, '#12201f');
  grd.addColorStop(1, '#0d1918');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = '#c9a45c';
  g.lineWidth = 6;
  g.strokeRect(8, 8, W - 16, H - 16);
  g.lineWidth = 1.5;
  g.strokeStyle = 'rgba(201,164,92,.4)';
  g.strokeRect(18, 18, W - 36, H - 36);
  g.fillStyle = '#e8c477';
  g.font = `600 ${H * 0.5}px "Songti SC","Noto Serif SC",serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(232,196,119,.6)';
  g.shadowBlur = 18;
  g.fillText(text, W / 2, H / 2 + (sub ? -10 : 0));
  if (sub) {
    g.font = `400 ${H * 0.15}px "Songti SC",serif`;
    g.shadowBlur = 8;
    g.fillStyle = 'rgba(232,196,119,.8)';
    g.fillText(sub, W / 2, H * 0.79);
  }
  return finish(c);
}

/** 环境球（equirect 渐变天空） */
export function envTexture() {
  const W = 1024, H = 512;
  const c = cv(W, H);
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0.0, '#9fb7c8');
  grd.addColorStop(0.42, '#cfd8d4');
  grd.addColorStop(0.5, '#b9bfb0');
  grd.addColorStop(0.62, '#6d6f5e');
  grd.addColorStop(1.0, '#3c3d33');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  // 暖阳光斑
  const sun = g.createRadialGradient(W * 0.72, H * 0.3, 0, W * 0.72, H * 0.3, 220);
  sun.addColorStop(0, 'rgba(255,236,200,.85)');
  sun.addColorStop(1, 'rgba(255,236,200,0)');
  g.fillStyle = sun;
  g.fillRect(0, 0, W, H);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 相机图标（小圆环 + 相机剪影 + 标签） */
export function cameraIconTexture(label, color = '#57e3cd') {
  const W = 128, H = 96;
  const c = cv(W, H);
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

export { cv };
