/**
 * 实时画面模拟：按通道相机位姿绘制“监控画面”
 * 画面中的地面、建（构）筑物、点云展项、行人均由三维场景投影而来，
 * 因此把该画面反投影回场景时能够与几何贴合。
 */
import * as THREE from 'three';
import { cv } from '../textures.js';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

function hull(points) {
  if (points.length < 3) return points;
  const pts = points.slice().sort((a, b) => (a.x - b.x) || (a.y - b.y));
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop(); lower.pop();
  return lower.concat(upper);
}

function shade(hex, mul) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(mul);
  return `#${c.getHexString()}`;
}

// 多路同时投影时，各路默认引用同一个视频文件。真实监控里每路机位看到的是
// 不同画面，这里用「同一帧取不同窗口」来区分各路的取景，避免四路画面完全一样。
// （静态服务器不支持 Range 时浏览器不可 seek，所以不能用跳转时间点来区分。）
const VIDEO_CROPS = [
  { x: 0.00, y: 0.00, w: 1.00, h: 1.00 }, // 全景
  { x: 0.14, y: 0.06, w: 0.62, h: 0.62 }, // 右前近景
  { x: 0.00, y: 0.20, w: 0.66, h: 0.66 }, // 左下近景
  { x: 0.30, y: 0.28, w: 0.62, h: 0.62 }, // 右下细节
];

export class SyntheticFeed {
  constructor(ch, world, opts = {}) {
    this.ch = ch;
    this.world = world; // { proxies, people, lion, trees }
    this.w = 640;
    this.h = 360;
    // baseCrop = 默认演示视频的取景窗口；换成自定义视频时改为完整画幅，
    // 恢复默认时再还原回这个值（见 main.js / resetChannelVideo）。
    this.baseCrop = VIDEO_CROPS[(opts.cropIndex || 0) % VIDEO_CROPS.length];
    this.crop = this.baseCrop;
    this.canvas = cv(this.w, this.h);
    this.g = this.canvas.getContext('2d', { alpha: false });
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    // 投影时画面会被缩小/放大到不同尺度：必须开 mipmap，
    // 否则线性过滤在缩小采样下会产生摩尔纹（表现为满屏竖向条纹）
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = true;
    this.texture.anisotropy = 4;
    this.lastDraw = 0;
    this.interval = 1000 / 14;
    this.video = null;
    this.hue = ch.id === 'cam-03' ? 0.04 : 0;

    // 噪点纹理（缓存）
    this.noise = cv(160, 90);
    const ng = this.noise.getContext('2d');
    const img = ng.createImageData(160, 90);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 110 + Math.random() * 120;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ng.putImageData(img, 0, 0);
  }

  seg(a, b) {
    const cam = this.ch.camera;
    let va = a.clone().applyMatrix4(cam.matrixWorldInverse);
    let vb = b.clone().applyMatrix4(cam.matrixWorldInverse);
    const N = -0.35;
    if (va.z > N && vb.z > N) return null;
    if (va.z > N) { const t = (N - vb.z) / (va.z - vb.z); va = vb.clone().lerp(va, t); }
    if (vb.z > N) { const t = (N - va.z) / (vb.z - va.z); vb = va.clone().lerp(vb, t); }
    const sa = va.clone().applyMatrix4(cam.projectionMatrix);
    const sb = vb.clone().applyMatrix4(cam.projectionMatrix);
    return {
      a: { x: (sa.x * 0.5 + 0.5) * this.w, y: (-sa.y * 0.5 + 0.5) * this.h },
      b: { x: (sb.x * 0.5 + 0.5) * this.w, y: (-sb.y * 0.5 + 0.5) * this.h },
    };
  }

  proj(p) {
    const cam = this.ch.camera;
    _v.copy(p).applyMatrix4(cam.matrixWorldInverse);
    if (_v.z > -0.2) return null;
    _v2.copy(p).project(cam);
    return {
      x: (_v2.x * 0.5 + 0.5) * this.w,
      y: (-_v2.y * 0.5 + 0.5) * this.h,
      z: -_v.z,
    };
  }

  draw(now, forced = false) {
    if (!forced && now - this.lastDraw < this.interval) return false;
    this.lastDraw = now;
    const g = this.g;
    const W = this.w, H = this.h;

    const v = this.video;
    if (v && v.readyState >= 2 && v.videoWidth) {
      // 真实视频流：按本路取景窗口裁切后等比铺满
      const s = this.crop;
      const sx = s.x * v.videoWidth, sy = s.y * v.videoHeight;
      const sw = s.w * v.videoWidth, sh = s.h * v.videoHeight;
      const k = Math.max(W / sw, H / sh);
      const dw = sw * k, dh = sh * k;
      g.fillStyle = '#05080a';
      g.fillRect(0, 0, W, H);
      g.drawImage(v, sx, sy, sw, sh, (W - dw) / 2, (H - dh) / 2, dw, dh);

      const haze = g.createLinearGradient(0, 0, 0, H);
      haze.addColorStop(0, 'rgba(196,210,208,.10)');
      haze.addColorStop(1, 'rgba(150,160,150,.05)');
      g.fillStyle = haze;
      g.fillRect(0, 0, W, H);

      g.fillStyle = 'rgba(0,0,0,.05)';
      for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);

      const vg = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.92);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(0,0,0,.4)');
      g.fillStyle = vg;
      g.fillRect(0, 0, W, H);
    } else {
      this.paintSynthetic(now);
    }

    this.paintOSD();
    this.texture.needsUpdate = true;
    return true;
  }

  /** 接入真实视频（HTMLVideoElement） */
  setVideo(v) {
    this.video = v || null;
    if (v) this.interval = 1000 / 25;
  }

  paintOSD() {
    const g = this.g;
    const W = this.w, H = this.h;
    const pad = 14;
    g.textBaseline = 'alphabetic';
    g.font = '600 13px ui-monospace, Menlo, monospace';
    g.fillStyle = 'rgba(240,255,250,.92)';
    g.shadowColor = 'rgba(0,0,0,.9)';
    g.shadowBlur = 4;
    g.fillText(this.ch.name.toUpperCase(), pad, pad + 12);

    g.font = '600 11px ui-monospace, Menlo, monospace';
    g.fillStyle = 'rgba(255,110,100,.95)';
    g.beginPath();
    g.arc(pad + 4, pad + 26, 3, 0, 6.283);
    g.fill();
    g.fillStyle = 'rgba(240,255,250,.9)';
    g.fillText('REC', pad + 12, pad + 30);

    g.textAlign = 'right';
    g.fillStyle = 'rgba(240,255,250,.72)';
    g.font = '11px ui-monospace, Menlo, monospace';
    g.fillText(`${this.ch.res} · ${this.ch.codec} · ${this.ch.fps}FPS`, W - pad, pad + 12);

    const d = new Date();
    const ts = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    g.textAlign = 'left';
    g.fillStyle = 'rgba(240,255,250,.85)';
    g.font = '12px ui-monospace, Menlo, monospace';
    g.fillText(ts, pad, H - pad);

    g.textAlign = 'right';
    g.fillStyle = 'rgba(200,225,220,.62)';
    g.font = '11px ui-monospace, Menlo, monospace';
    g.fillText('PTZ  0.0° / 0.0°   ZOOM 1.0×', W - pad, H - pad);

    // 中心准星
    g.strokeStyle = 'rgba(120,240,225,.35)';
    g.lineWidth = 1;
    const cx = W / 2, cy = H / 2;
    g.beginPath();
    g.moveTo(cx - 9, cy); g.lineTo(cx - 4, cy);
    g.moveTo(cx + 4, cy); g.lineTo(cx + 9, cy);
    g.moveTo(cx, cy - 9); g.lineTo(cx, cy - 4);
    g.moveTo(cx, cy + 4); g.lineTo(cx, cy + 9);
    g.stroke();
    g.shadowBlur = 0;
    g.textAlign = 'left';
  }

  paintSynthetic(now) {
    const g = this.g;
    const W = this.w, H = this.h;
    const cam = this.ch.camera;

    /* ---------- 天空 / 地平线 / 地面 ---------- */
    const fwd = new THREE.Vector3();
    cam.getWorldDirection(fwd);
    const pitch = Math.asin(Math.max(-0.999, Math.min(0.999, fwd.y)));
    const tanV = Math.tan((cam.fov * Math.PI) / 180 / 2);
    let yh = H * 0.5 * (1 + Math.tan(pitch) / tanV);
    yh = Math.max(-H * 2, Math.min(H * 3, yh));

    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#4d7c9d');
    sky.addColorStop(0.42, '#93b3bd');
    sky.addColorStop(0.62, '#d3ccb2');
    sky.addColorStop(1, '#c0b394');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);

    // 远山
    const hillTop = Math.max(-80, yh - 46);
    g.fillStyle = 'rgba(84,96,84,.72)';
    g.beginPath();
    g.moveTo(0, Math.min(H, Math.max(0, yh)) + 2);
    for (let x = 0; x <= W; x += 24) {
      g.lineTo(x, Math.max(-60, hillTop - Math.sin(x * 0.009 + this.ch.pos.x * 0.3) * 10 - 4));
    }
    g.lineTo(W, Math.min(H, Math.max(0, yh)) + 2);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(120,130,112,.5)';
    g.fillRect(0, Math.min(H, Math.max(0, yh)) - 3, W, 4);

    // 地面（地平线以下）
    const gTop = yh;
    if (gTop < H) {
      const gg = g.createLinearGradient(0, gTop, 0, H);
      gg.addColorStop(0, '#8b8371');
      gg.addColorStop(0.18, '#847c69');
      gg.addColorStop(0.55, '#6f6857');
      gg.addColorStop(1, '#4b463a');
      g.fillStyle = gg;
      g.fillRect(0, gTop, W, H - gTop);

      // 石板网格
      g.save();
      g.beginPath();
      g.rect(0, gTop, W, H - gTop);
      g.clip();
      g.strokeStyle = 'rgba(24,23,18,.45)';
      g.lineWidth = 1;
      const G = 90;
      const step = 8;
      for (let x = -G; x <= G; x += step) {
        const sg = this.seg(new THREE.Vector3(x, 0.02, -G), new THREE.Vector3(x, 0.02, G));
        if (!sg) continue;
        g.beginPath(); g.moveTo(sg.a.x, sg.a.y); g.lineTo(sg.b.x, sg.b.y); g.stroke();
      }
      for (let z = -G; z <= G; z += step) {
        const sg = this.seg(new THREE.Vector3(-G, 0.02, z), new THREE.Vector3(G, 0.02, z));
        if (!sg) continue;
        g.beginPath(); g.moveTo(sg.a.x, sg.a.y); g.lineTo(sg.b.x, sg.b.y); g.stroke();
      }
      // 地面污渍 / 石色变化
      for (let i = 0; i < 26; i++) {
        const px = Math.random() * W;
        const py = gTop + Math.random() * (H - gTop);
        const rr = 12 + Math.random() * 46;
        const st = g.createRadialGradient(px, py, 1, px, py, rr);
        st.addColorStop(0, `rgba(60,55,44,${0.04 + Math.random() * 0.07})`);
        st.addColorStop(1, 'rgba(60,55,44,0)');
        g.fillStyle = st;
        g.beginPath(); g.ellipse(px, py, rr, rr * 0.5, 0, 0, 6.283); g.fill();
      }
      g.restore();
    }

    /* ---------- 建筑体块 ---------- */
    const items = [];
    for (const p of this.world.proxies) {
      const d = cam.position.distanceTo(p.c);
      items.push({ p, d });
    }
    items.sort((a, b) => b.d - a.d);

    // 先铺地面阴影
    g.fillStyle = 'rgba(46,42,32,.20)';
    for (const { p } of items) {
      const sh = [];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const q = this.proj(new THREE.Vector3(
          p.c.x + sx * p.s.x / 2 - 1.6, 0.03, p.c.z + sz * p.s.z / 2 - 1.2
        ));
        if (q) sh.push(q);
      }
      if (sh.length < 3) continue;
      const shp = hull(sh);
      g.beginPath();
      shp.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
      g.closePath();
      g.fill();
    }

    for (const { p, d } of items) {
      const hx = p.s.x / 2, hy = p.s.y / 2, hz = p.s.z / 2;
      const pts = [];
      let ok = 0;
      if (p.kind === 'roof') {
        const ridge = Math.max(0.6, p.ridge || hx * 0.9);
        const baseY = p.c.y - hy;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const q = this.proj(new THREE.Vector3(p.c.x + sx * hx, baseY, p.c.z + sz * hz));
          if (q) { pts.push(q); ok++; }
        }
        for (const sx of [-1, 1]) {
          const q = this.proj(new THREE.Vector3(p.c.x + sx * ridge / 2, p.c.y + hy, p.c.z));
          if (q) { pts.push(q); ok++; }
        }
      } else {
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
          const q = this.proj(new THREE.Vector3(p.c.x + sx * hx, p.c.y + sy * hy, p.c.z + sz * hz));
          if (q) { pts.push(q); ok++; }
        }
      }
      if (ok < 4) continue;
      const poly = hull(pts);
      // 空气透视：越远越淡
      const fade = Math.min(1, 0.55 + 26 / Math.max(d, 1));
      const base = new THREE.Color(p.color);
      // 朝北/朝东的面稍亮
      const sideLit = 0.68 + 0.34 * fade;
      const c1 = base.clone().multiplyScalar(sideLit);
      const ys = poly.map((q) => q.y);
      const y0 = Math.min(...ys), y1 = Math.max(...ys);
      const grd = g.createLinearGradient(0, y0, 0, y1 + 1);
      const cTop = c1.clone().multiplyScalar(1.16);
      const cBot = c1.clone().multiplyScalar(0.82);
      grd.addColorStop(0, `rgb(${Math.min(255, cTop.r * 255) | 0},${Math.min(255, cTop.g * 255) | 0},${Math.min(255, cTop.b * 255) | 0})`);
      grd.addColorStop(1, `rgb(${cBot.r * 255 | 0},${cBot.g * 255 | 0},${cBot.b * 255 | 0})`);
      g.fillStyle = grd;
      g.beginPath();
      poly.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(28,26,22,.28)';
      g.lineWidth = 1;
      g.stroke();
      // 顶部受光面
      const top = [];
      if (p.kind !== 'roof') for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const q = this.proj(new THREE.Vector3(p.c.x + sx * hx, p.c.y + hy, p.c.z + sz * hz));
        if (q) top.push(q);
      }
      if (top.length >= 3) {
        const c2 = base.clone().multiplyScalar(sideLit * 1.22);
        g.fillStyle = `rgb(${Math.min(255, c2.r * 255) | 0},${Math.min(255, c2.g * 255) | 0},${Math.min(255, c2.b * 255) | 0})`;
        g.beginPath();
        const th = hull(top);
        th.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
        g.closePath();
        g.fill();
      }
    }

    /* ---------- 3DGS 石狮 / 古树（模糊点云团） ---------- */
    const blobs = this.world.blobs || [];
    for (const b of blobs) {
      const c = this.proj(b.p);
      if (!c) continue;
      const edge = this.proj(new THREE.Vector3(b.p.x + b.r, b.p.y, b.p.z));
      const rPx = edge ? Math.abs(edge.x - c.x) : 12;
      if (rPx < 1) continue;
      const col = new THREE.Color(b.color);
      const grd = g.createRadialGradient(c.x, c.y - rPx * 0.1, 1, c.x, c.y, rPx * 1.15);
      grd.addColorStop(0, `rgba(${col.r * 255 | 0},${col.g * 255 | 0},${col.b * 255 | 0},.96)`);
      grd.addColorStop(0.55, `rgba(${col.r * 255 | 0},${col.g * 255 | 0},${col.b * 255 | 0},.8)`);
      grd.addColorStop(1, `rgba(${col.r * 255 | 0},${col.g * 255 | 0},${col.b * 255 | 0},0)`);
      g.fillStyle = grd;
      g.beginPath();
      g.ellipse(c.x, c.y, rPx * 1.12, rPx, 0, 0, 6.283);
      g.fill();
    }

    /* ---------- 行人 ---------- */
    for (const person of this.world.people) {
      const base = person.obj.position;
      const a = this.proj(new THREE.Vector3(base.x, 0.02, base.z));
      const b = this.proj(new THREE.Vector3(base.x, 1.58, base.z));
      if (!a || !b) continue;
      const hPx = Math.abs(a.y - b.y);
      if (hPx < 2 || hPx > 300) continue;
      const wPx = hPx * 0.3;
      const col = person.color;
      // 影子
      g.fillStyle = 'rgba(30,30,26,.28)';
      g.beginPath();
      g.ellipse(a.x, a.y, wPx * 0.6, wPx * 0.22, 0, 0, 6.283);
      g.fill();
      g.fillStyle = col;
      g.beginPath();
      g.ellipse(b.x, (a.y + b.y) / 2, wPx * 0.42, hPx * 0.42, 0, 0, 6.283);
      g.fill();
      g.beginPath();
      g.arc(b.x, b.y + hPx * 0.06, wPx * 0.28, 0, 6.283);
      g.fill();
    }

    /* ---------- 画质处理 ---------- */
    // 空气透视
    const haze = g.createLinearGradient(0, 0, 0, H);
    haze.addColorStop(0, 'rgba(190,205,205,.16)');
    haze.addColorStop(1, 'rgba(150,160,150,.05)');
    g.fillStyle = haze;
    g.fillRect(0, 0, W, H);

    // 色调（略暖、略降饱和）
    g.fillStyle = 'rgba(255,198,140,.055)';
    g.fillRect(0, 0, W, H);

    // 噪点
    g.globalAlpha = 0.055;
    const nx = Math.random() * 80, ny = Math.random() * 60;
    for (let x = 0; x < W; x += 160) for (let y = 0; y < H; y += 90) {
      g.drawImage(this.noise, x - nx, y - ny);
    }
    g.globalAlpha = 1;

    // 扫描线
    g.fillStyle = 'rgba(0,0,0,.055)';
    for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);

    // 暗角
    const vg = g.createRadialGradient(W / 2, H / 2, H * 0.28, W / 2, H / 2, H * 0.85);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,.42)');
    g.fillStyle = vg;
    g.fillRect(0, 0, W, H);

    return true;
  }

  /** 画面像素 → 世界射线 */
  rayFromPixel(nx, ny) {
    const cam = this.ch.camera;
    const ndc = new THREE.Vector2(nx * 2 - 1, -(ny * 2 - 1));
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, cam);
    return ray;
  }
}
