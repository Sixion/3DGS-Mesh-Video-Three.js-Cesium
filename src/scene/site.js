/**
 * 场景构建：楼阁、牌楼、店铺、城墙、地面、古树、行人
 * 全部为程序化 Mesh（无外部资源），并同步产出用于视频画面的“代理体积”
 */
import * as THREE from 'three';
import {
  pavingTexture, brickTexture, woodTexture, latticeTexture, roofTileTexture, plaqueTexture,
} from '../textures.js';

const M = {};

function loadMaterials() {
  M.paving = new THREE.MeshStandardMaterial({
    map: pavingTexture([23, 23]), roughness: 0.92, metalness: 0.02, color: 0xd6d0c2,
  });
  M.brick = new THREE.MeshStandardMaterial({
    map: brickTexture([4, 2]), roughness: 0.95, metalness: 0.0, color: 0xb9b3a6,
  });
  M.brickDark = new THREE.MeshStandardMaterial({
    map: brickTexture([4, 2]), roughness: 0.95, color: 0x8d8a80,
  });
  M.stone = new THREE.MeshStandardMaterial({
    map: brickTexture([3, 1]), roughness: 0.9, color: 0xa8a294,
  });
  M.wood = new THREE.MeshStandardMaterial({
    map: woodTexture([2, 1], '#7d3d28'), roughness: 0.82, color: 0xc9b3a0,
  });
  M.woodDark = new THREE.MeshStandardMaterial({
    map: woodTexture([2, 1], '#3a2118'), roughness: 0.85, color: 0xa89890,
  });
  M.lattice = new THREE.MeshStandardMaterial({
    map: latticeTexture([2, 1]), roughness: 0.72, emissive: 0x1d120b, emissiveIntensity: 0.25, color: 0xbdb6ad,
  });
  M.roofGray = new THREE.MeshStandardMaterial({
    map: roofTileTexture('#727c80', [1, 1]), roughness: 0.55, metalness: 0.12,
  });
  M.roofGreen = new THREE.MeshStandardMaterial({
    map: roofTileTexture('#3f6a5b', [1, 1]), roughness: 0.34, metalness: 0.24, color: 0xe6ece2,
  });
  M.soffit = new THREE.MeshStandardMaterial({ color: 0x2a1c16, roughness: 0.9, side: THREE.DoubleSide });
  M.gold = new THREE.MeshStandardMaterial({ color: 0xb9882f, roughness: 0.3, metalness: 0.85 });
  M.lantern = new THREE.MeshStandardMaterial({
    color: 0x8e1f16, emissive: 0xff4a2a, emissiveIntensity: 1.35, roughness: 0.6,
  });
  M.plaque = new THREE.MeshStandardMaterial({ map: plaqueTexture('市 楼', '平 遥 古 城'), roughness: 0.55, metalness: 0.2 });
  M.plaque2 = new THREE.MeshStandardMaterial({ map: plaqueTexture('古街'), roughness: 0.55, metalness: 0.2 });
  M.trunk = new THREE.MeshStandardMaterial({ color: 0x4a3b2c, roughness: 0.95 });
  M.leaf = new THREE.MeshStandardMaterial({ color: 0x53663f, roughness: 0.9, flatShading: true });
  M.leafDark = new THREE.MeshStandardMaterial({ color: 0x3f5233, roughness: 0.9, flatShading: true });
  M.dark = new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.8, metalness: 0.3 });
  M.cloth = new THREE.MeshStandardMaterial({ color: 0x6b6f78, roughness: 0.9 });
}

/* ---------------------------------------------------------------- roof */
function buildRoof(w, d, rise, ridgeLen, lift = 0.42, mat = M.roofGray) {
  const hw = w / 2, hd = d / 2;
  const hr = Math.min(ridgeLen, w) / 2;
  const pos = [], uvs = [], idx = [];
  const yOf = (u, v) => rise * Math.pow(v, 1.55) + lift * Math.pow(Math.abs(u), 5) * Math.pow(1 - v, 1.8);

  function patch(nu, nv, f) {
    const start = pos.length / 3;
    for (let j = 0; j <= nv; j++) {
      const v = j / nv;
      for (let i = 0; i <= nu; i++) {
        const u = (i / nu) * 2 - 1;
        const p = f(u, v);
        pos.push(p[0], p[1], p[2]);
        uvs.push(p[3], p[4]);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = start + j * (nu + 1) + i;
        const b = a + 1, c = a + nu + 1, e = c + 1;
        idx.push(a, c, b, b, c, e);
      }
    }
  }

  const tileU = w / 4.6;
  const tileV = (d / 2) / 5.5;
  // 前坡
  patch(16, 9, (u, v) => {
    const x = u * (hw + (hr - hw) * v);
    const y = yOf(u, v);
    const z = hd * (1 - v);
    return [x, y, z, ((u + 1) / 2) * tileU, v * tileV];
  });
  // 后坡
  patch(16, 9, (u, v) => {
    const x = u * (hw + (hr - hw) * v);
    const y = yOf(u, v);
    const z = -hd * (1 - v);
    return [-x, y, z, ((u + 1) / 2) * tileU, v * tileV];
  });
  // 左歇山（三角）
  patch(12, 9, (u, v) => {
    const z = u * hd * (1 - v);
    const x = -hw - (hr - hw) * 0;
    const xx = -hw + (hw - hr) * v;
    const y = yOf(u, v);
    return [xx, y, z, ((u + 1) / 2) * tileU * (d / w), v * tileV * (d / w)];
  });
  // 右歇山
  patch(12, 9, (u, v) => {
    const z = -u * hd * (1 - v);
    const xx = hw - (hw - hr) * v;
    const y = yOf(u, v);
    return [xx, y, z, ((u + 1) / 2) * tileU * (d / w), v * tileV * (d / w)];
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);

  // 屋面（法线朝上）
  const up = geo.clone();
  const iu = up.index.array;
  for (let i = 0; i < iu.length; i += 3) {
    const tmp = iu[i]; iu[i] = iu[i + 2]; iu[i + 2] = tmp;
  }
  up.index.needsUpdate = true;
  up.computeVertexNormals();

  const group = new THREE.Group();
  const top = new THREE.Mesh(up, mat);
  top.castShadow = true;
  top.receiveShadow = true;
  group.add(top);

  // 屋面内侧（朝下、深色椽子），避免从下方看到亮瓦
  const underGeo = geo.clone();
  underGeo.translate(0, -0.18, 0);
  underGeo.computeVertexNormals();
  const under = new THREE.Mesh(underGeo, M.soffit);
  under.castShadow = true;
  group.add(under);

  // 檐口（厚度 + 深色木檐）
  const rim = [];
  const rimIdx = [];
  const seg = 8;
  const pushRim = (p, th) => { rim.push(p[0], p[1] + th, p[2]); };
  const rimPts = [];
  const eaveY = (u) => lift * Math.pow(Math.abs(u), 5);
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const u = t * 2 - 1;
    rimPts.push([u * hw, eaveY(u), hd]);
  }
  for (let i = 1; i <= seg; i++) {
    const t = i / seg;
    const u = t * 2 - 1;
    rimPts.push([hw, eaveY(u), hd * (1 - t * 2) * 0 + hd - t * 2 * hd]);
  }
  for (let i = 1; i <= seg; i++) {
    const t = i / seg;
    const u = t * 2 - 1;
    rimPts.push([-u * hw, eaveY(u), -hd]);
  }
  for (let i = 1; i <= seg; i++) {
    const t = i / seg;
    const u = t * 2 - 1;
    rimPts.push([-hw, eaveY(u), -hd + t * 2 * hd]);
  }
  for (let i = 0; i < rimPts.length; i++) {
    const p = rimPts[i];
    rim.push(p[0], p[1], p[2]);
    rim.push(p[0], p[1] - 0.34, p[2]);
  }
  for (let i = 0; i < rimPts.length; i++) {
    const a = i * 2, b = ((i + 1) % rimPts.length) * 2;
    rimIdx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const rimGeo = new THREE.BufferGeometry();
  rimGeo.setAttribute('position', new THREE.Float32BufferAttribute(rim, 3));
  rimGeo.setIndex(rimIdx);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, M.soffit);
  rimMesh.castShadow = true;
  group.add(rimMesh);

  // 正脊
  const ridge = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(hr * 2 + 0.3, 0.4), 0.34, 0.5),
    mat === M.roofGreen ? M.gold : M.dark
  );
  ridge.position.set(0, rise + 0.1, 0);
  ridge.castShadow = true;
  group.add(ridge);

  // 鸱吻
  const orn = new THREE.SphereGeometry(0.26, 8, 6);
  for (const s of [-1, 1]) {
    const o = new THREE.Mesh(orn, mat === M.roofGreen ? M.gold : M.dark);
    o.position.set(s * hr, rise + 0.32, 0);
    o.scale.set(1, 1.5, 1);
    group.add(o);
  }

  group.userData.rise = rise;
  group.userData.dims = { w, d };
  return group;
}

/* -------------------------------------------------------------- helpers */
function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function lantern(x, y, z, r = 0.3) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), M.lantern);
  body.scale.set(1, 1.16, 1);
  body.position.set(0, -r * 1.3, 0);
  g.add(body);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.34, r * 0.42, 0.09, 8), M.gold);
  cap.position.set(0, -r * 0.12, 0);
  g.add(cap);
  const tassel = new THREE.Mesh(new THREE.ConeGeometry(r * 0.16, r * 0.7, 6), M.lantern);
  tassel.position.set(0, -r * 2.6, 0);
  g.add(tassel);
  g.position.set(x, y, z);
  return g;
}

/* --------------------------------------------------------------- tower */
function buildTower() {
  const g = new THREE.Group();
  // 台基
  g.add(box(13.6, 1.0, 13.6, M.stone, 0, 0, 0));
  g.add(box(12.8, 0.24, 12.8, M.stone, 0, 1.0, 0));
  // 台阶（南向）
  for (let i = 0; i < 4; i++) {
    g.add(box(3.6, 0.18, 0.5, M.stone, 0, 0.18 * (i + 1) + 0.0, 6.9 + (3 - i) * 0.55));
  }
  // 一层
  const g1 = box(10.6, 4.8, 10.6, M.brick, 0, 1.24, 0);
  g.add(g1);
  // 一层门窗（南立面）
  const door = box(2.4, 3.0, 0.14, M.lattice, 0, 1.24, 5.33);
  g.add(door);
  for (const s of [-1, 1]) {
    g.add(box(2.2, 2.2, 0.14, M.lattice, s * 3.4, 2.0, 5.33));
    g.add(box(2.2, 2.2, 0.14, M.lattice, s * 3.4, 2.0, -5.33));
  }
  // 角柱
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 4.8, 10), M.woodDark);
    c.position.set(sx * 5.5, 1.24 + 2.4, sz * 5.5);
    c.castShadow = true;
    g.add(c);
  }
  // 腰檐
  const r1 = buildRoof(12.4, 12.4, 1.35, 5.2, 0.5, M.roofGray);
  r1.position.y = 6.04;
  g.add(r1);
  // 平座栏杆
  const railY = 6.55;
  const railMat = M.wood;
  for (const s of [-1, 1]) {
    g.add(box(8.6, 0.5, 0.12, railMat, 0, railY, s * 4.4));
    g.add(box(0.12, 0.5, 8.6, railMat, s * 4.4, railY, 0));
  }
  // 二层
  const g2 = box(7.8, 3.4, 7.8, M.wood, 0, 7.05, 0);
  g.add(g2);
  for (const s of [-1, 1]) {
    g.add(box(5.4, 2.4, 0.12, M.lattice, 0, 7.55, s * 3.93));
    g.add(box(0.12, 2.4, 5.4, M.lattice, s * 3.93, 7.55, 0));
  }
  // 匾额
  const pl = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.25), M.plaque);
  pl.position.set(0, 8.85, 4.05);
  g.add(pl);
  const pl2 = pl.clone();
  pl2.position.set(0, 8.85, -4.05);
  pl2.rotation.y = Math.PI;
  g.add(pl2);
  // 顶层
  const r2 = buildRoof(11.2, 11.2, 2.35, 3.4, 0.95, M.roofGreen);
  r2.position.y = 10.4;
  g.add(r2);
  // 宝顶
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), M.gold);
  ball.position.set(0, 13.15, 0);
  g.add(ball);
  const spike = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.9, 8), M.gold);
  spike.position.set(0, 13.75, 0);
  g.add(spike);
  // 灯笼
  g.add(lantern(-5.9, 5.6, 5.9, 0.34));
  g.add(lantern(5.9, 5.6, 5.9, 0.34));
  g.add(lantern(-5.9, 5.6, -5.9, 0.34));
  g.add(lantern(5.9, 5.6, -5.9, 0.34));
  return g;
}

/* ------------------------------------------------------------- paifang */
function buildPaifang() {
  const g = new THREE.Group();
  const xs = [-6.4, -2.2, 2.2, 6.4];
  for (const x of xs) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 5.9, 12), M.wood);
    p.position.set(x, 2.95, 0);
    p.castShadow = true;
    g.add(p);
    g.add(box(0.95, 0.5, 0.95, M.stone, x, 0, 0));
    // 抱鼓石
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.24, 12), M.stone);
    d.rotation.z = Math.PI / 2;
    d.position.set(x, 0.62, 0.62);
    g.add(d);
  }
  // 额枋
  g.add(box(14.4, 0.55, 0.55, M.woodDark, 0, 4.55, 0));
  g.add(box(14.0, 0.3, 0.4, M.wood, 0, 5.1, 0));
  // 斗拱（简化）
  for (let i = -3; i <= 3; i++) {
    g.add(box(0.5, 0.34, 0.5, M.woodDark, i * 2.0, 5.4, 0));
  }
  // 屋顶
  const mid = buildRoof(5.6, 3.2, 1.15, 2.0, 0.5, M.roofGray);
  mid.position.set(0, 5.75, 0);
  g.add(mid);
  for (const s of [-1, 1]) {
    const side = buildRoof(4.4, 2.7, 0.9, 1.4, 0.42, M.roofGray);
    side.position.set(s * 4.55, 5.55, 0);
    g.add(side);
  }
  // 匾额
  const pl = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.0), M.plaque2);
  pl.position.set(0, 4.95, 0.3);
  g.add(pl);
  g.add(lantern(-3.0, 4.3, 0.4, 0.26));
  g.add(lantern(3.0, 4.3, 0.4, 0.26));
  return g;
}

/* -------------------------------------------------------------- shops */
function buildShop(w = 9.6, d = 7.2, h = 3.8, seed = 0) {
  const g = new THREE.Group();
  g.add(box(w + 0.5, 0.35, d + 0.5, M.stone, 0, 0, 0));
  const body = box(w, h, d, M.brick, 0, 0.35, 0);
  g.add(body);
  // 前立面：木格栅
  g.add(box(w - 0.9, h - 1.1, 0.16, M.lattice, 0, 0.9, d / 2 + 0.02));
  // 木柱
  for (const sx of [-1, 1]) {
    g.add(box(0.32, h, 0.32, M.woodDark, sx * (w / 2 - 0.25), 0.35, d / 2 + 0.16));
  }
  // 檐下额枋
  g.add(box(w + 0.4, 0.34, 0.3, M.wood, 0, h + 0.2, d / 2 + 0.14));
  // 屋顶
  const r = buildRoof(w + 1.5, d + 1.4, 1.35, w * 0.52, 0.38, seed % 2 ? M.roofGray : M.roofGray);
  r.position.y = h + 0.45;
  g.add(r);
  // 灯笼
  g.add(lantern(-w * 0.3, h + 0.1, d / 2 + 0.4, 0.26));
  g.add(lantern(w * 0.3, h + 0.1, d / 2 + 0.4, 0.26));
  return g;
}

/* ---------------------------------------------------------- city wall */
function buildWall(len = 96, h = 9.2) {
  const g = new THREE.Group();
  g.add(box(len, h, 6.4, M.brickDark, 0, 0, 0));
  // 垛口
  for (let i = 0; i < Math.floor(len / 3.2); i++) {
    const x = -len / 2 + 1.6 + i * 3.2;
    g.add(box(2.0, 1.1, 0.7, M.brick, x, h, 2.6));
  }
  // 女墙（内侧）
  g.add(box(len, 0.9, 0.5, M.brickDark, 0, h, -2.6));
  return g;
}

/* --------------------------------------------------------------- trees */
function buildTree(h = 6, r = 2.6, seed = 1) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.34, h * 0.55, 8), M.trunk);
  trunk.position.y = h * 0.275;
  trunk.castShadow = true;
  g.add(trunk);
  const blobs = 5;
  for (let i = 0; i < blobs; i++) {
    const a = (i / blobs) * Math.PI * 2 + seed;
    const rr = r * (0.55 + 0.3 * Math.sin(i * 2.1 + seed));
    const b = new THREE.Mesh(
      new THREE.IcosahedronGeometry(rr, 1),
      i % 2 ? M.leaf : M.leafDark
    );
    b.position.set(Math.cos(a) * r * 0.45, h * 0.62 + Math.sin(i * 1.7) * r * 0.35, Math.sin(a) * r * 0.45);
    b.scale.set(1, 0.82, 1);
    b.castShadow = true;
    b.receiveShadow = true;
    g.add(b);
  }
  return g;
}

/* ------------------------------------------------------------- people */
function buildPerson(color) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.19, 0.72, 4, 8),
    new THREE.MeshStandardMaterial({ color, roughness: 0.9 })
  );
  body.position.y = 0.86;
  body.castShadow = true;
  g.add(body);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xd8b295, roughness: 0.8 })
  );
  head.position.y = 1.44;
  head.castShadow = true;
  g.add(head);
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.62, 6), M.dark);
  legs.position.y = 0.31;
  g.add(legs);
  return g;
}

/* --------------------------------------------------------------- site */
/**
 * @param {object} [opts]
 * @param {THREE.Vector3} [opts.gsPos] 3DGS 落位（ENU）。场地里的采集范围框、
 *   锚点与「监控画面里的点云团」都会跟着这个位置走，换模型位置不用再改这里。
 * @param {THREE.Vector3} [opts.treeAt] 示例古槐落位（监控画面里的点云团跟随）
 */
export function buildSite(opts = {}) {
  const gsPos = opts.gsPos || new THREE.Vector3(-11.5, 0, 8);
  const treeAt = opts.treeAt || new THREE.Vector3(-15.5, 0, -3);
  loadMaterials();
  const root = new THREE.Group();
  const meshGroup = new THREE.Group();      // 可显隐的建筑 Mesh
  const peopleGroup = new THREE.Group();
  const proxies = [];                       // 供视频画面使用的代理体积
  const anchors = {};

  const addProxy = (center, size, color, kind = 'box', ridge = 0) => {
    proxies.push({ c: center.clone(), s: size.clone(), color, kind, ridge });
  };

  /* 地面 */
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(140, 140, 1, 1), M.paving);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.02;
  plaza.receiveShadow = true;
  root.add(plaza);

  // 外围大地（渐隐到 Cesium 底图）
  const alphaCanvas = document.createElement('canvas');
  alphaCanvas.width = alphaCanvas.height = 512;
  const actx = alphaCanvas.getContext('2d');
  const ag = actx.createRadialGradient(256, 256, 90, 256, 256, 254);
  ag.addColorStop(0, '#ffffff');
  ag.addColorStop(0.5, '#ffffff');
  ag.addColorStop(0.8, 'rgba(255,255,255,.5)');
  ag.addColorStop(1, 'rgba(255,255,255,0)');
  actx.fillStyle = ag;
  actx.fillRect(0, 0, 512, 512);
  const alphaTex = new THREE.CanvasTexture(alphaCanvas);

  const outer = new THREE.Mesh(
    new THREE.CircleGeometry(420, 72),
    new THREE.MeshStandardMaterial({
      color: 0x8b8474, roughness: 1, transparent: true, alphaMap: alphaTex,
      map: pavingTexture([64, 64]), depthWrite: true, side: THREE.DoubleSide,
    })
  );
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.05;
  outer.receiveShadow = true;
  root.add(outer);

  const blobs = [];   // 3DGS / 植被：在监控画面中以点云团呈现

  /* 中心楼阁 */
  const tower = buildTower();
  tower.position.set(0, 0, -8);
  meshGroup.add(tower);
  anchors.tower = new THREE.Vector3(0, 7, -8);
  addProxy(new THREE.Vector3(0, 3.4, -8), new THREE.Vector3(11, 6.8, 11), '#8b8577');
  addProxy(new THREE.Vector3(0, 7.2, -8), new THREE.Vector3(14, 2.4, 14), '#46504b', 'roof', 5.2);
  addProxy(new THREE.Vector3(0, 11.7, -8), new THREE.Vector3(12, 3.2, 12), '#2f4f45', 'roof', 3.4);

  /* 牌楼 */
  const paifang = buildPaifang();
  paifang.position.set(0, 0, 27);
  meshGroup.add(paifang);
  anchors.paifang = new THREE.Vector3(0, 4.5, 27);
  for (const px of [-6.4, -2.2, 2.2, 6.4]) {
    addProxy(new THREE.Vector3(px, 2.95, 27), new THREE.Vector3(0.8, 5.9, 0.8), '#7c3a26');
  }
  addProxy(new THREE.Vector3(0, 4.95, 27), new THREE.Vector3(14.4, 0.9, 0.6), '#5d3524');
  addProxy(new THREE.Vector3(0, 6.4, 27), new THREE.Vector3(5.8, 2.3, 3.2), '#4a5053', 'roof', 2.0);
  for (const sx of [-1, 1]) {
    addProxy(new THREE.Vector3(sx * 4.55, 6.1, 27), new THREE.Vector3(4.6, 1.9, 2.7), '#4a5053', 'roof', 1.4);
  }

  /* 店铺（东西两侧） */
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const sh = buildShop(10.5, 7.6, 3.9 + (i % 2) * 0.3, i + (side > 0 ? 2 : 0));
      const z = -26 + i * 13.2;
      sh.position.set(side * 22.5, 0, z);
      sh.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      meshGroup.add(sh);
      addProxy(new THREE.Vector3(side * 22.5, 2.4, z), new THREE.Vector3(8.2, 4.8, 11), '#877f70');
      addProxy(new THREE.Vector3(side * 22.5, 5.4, z), new THREE.Vector3(9.4, 1.6, 12), '#4a5054', 'roof', 4.2);
    }
  }

  /* 城墙（北侧背景） */
  const wall = buildWall(104, 9.4);
  wall.position.set(0, 0, -47);
  meshGroup.add(wall);
  anchors.wall = new THREE.Vector3(0, 6, -47);
  addProxy(new THREE.Vector3(0, 4.7, -47), new THREE.Vector3(104, 9.4, 6.4), '#78736a');

  /* 古树（Mesh） */
  const treePos = [[-17.5, 12, 1.0], [18, -15, 2.0]];
  for (const [x, z, sd] of treePos) {
    const t = buildTree(7.0 + sd * 0.4, 2.8, sd);
    t.position.set(x, 0, z);
    meshGroup.add(t);
    blobs.push({ p: new THREE.Vector3(x, 4.9, z), r: 2.7, color: '#4c5e39' });
  }
  /* 3DGS 古槐 */
  blobs.push({ p: new THREE.Vector3(treeAt.x, 4.9, treeAt.z), r: 3.1, color: '#51643c' });

  /* 3DGS 实景模型：采集范围框（真实点云落位处） */
  const markMat = new THREE.MeshBasicMaterial({
    color: 0x57e3cd, transparent: true, opacity: 0.42, depthWrite: false,
  });
  const gsMark = new THREE.Group();
  for (const [w, d, x, z] of [[3.5, 0.1, 0, -2.9], [3.5, 0.1, 0, 2.9], [0.1, 5.9, -1.75, 0], [0.1, 5.9, 1.75, 0]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), markMat);
    m.position.set(x, 0.03, z);
    gsMark.add(m);
  }
  gsMark.position.set(gsPos.x, 0, gsPos.z);
  meshGroup.add(gsMark);
  anchors.lion = new THREE.Vector3(gsPos.x, 1.6, gsPos.z);
  blobs.push({ p: new THREE.Vector3(gsPos.x, 1.4, gsPos.z), r: 2.4, color: '#9a9488' });

  /* 市集摊位 */
  for (const [x, z, rot] of [[-4.5, 15.5, 0.2], [7.5, -16, -0.3], [-8, -14, 0.5]]) {
    const stall = new THREE.Group();
    stall.add(box(2.6, 0.85, 1.4, M.wood, 0, 0, 0));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6), M.woodDark);
      pole.position.set(sx * 1.2, 1.1, sz * 0.62);
      stall.add(pole);
    }
    const canopy = box(3.0, 0.12, 1.9, new THREE.MeshStandardMaterial({ color: 0xa8402f, roughness: 0.85 }), 0, 2.15, 0);
    canopy.rotation.z = -0.06;
    stall.add(canopy);
    stall.position.set(x, 0, z);
    stall.rotation.y = rot;
    meshGroup.add(stall);
    addProxy(new THREE.Vector3(x, 1.2, z), new THREE.Vector3(3.0, 2.4, 1.9), '#9c3f2e');
  }

  /* 石墩 */
  for (const [x, z] of [[-4.5, 8.5], [4.2, 6.5], [-9, -0.5]]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.62, 10), M.stone);
    b.position.set(x, 0.31, z);
    b.castShadow = true; b.receiveShadow = true;
    meshGroup.add(b);
  }

  /* 行人 */
  const people = [];
  const paths = [
    [[-10, 0, 15], [9, 0, 16], [11, 0, -2], [-7, 0, -3]],
    [[-12, 0, -16], [5, 0, -18], [7, 0, 9], [-11, 0, 7]],
    [[15, 0, 11], [15.5, 0, -11]],
    [[-15, 0, 3], [-3, 0, 3], [-3, 0, 11]],
    [[2, 0, 21], [2, 0, 7], [-2, 0, 3]],
  ];
  const COLORS = ['#5b6472', '#7c5a4a', '#4c6156', '#8a7a5e', '#3f4a58', '#6d4a52', '#5d6b4d', '#7a6a7a'];
  for (let i = 0; i < 10; i++) {
    const p = buildPerson(COLORS[i % COLORS.length]);
    const path = paths[i % paths.length].map(([x, , z]) => new THREE.Vector3(x, 0, z));
    const t = (i / 10) * path.length;
    const pos = samplePath(path, t);
    p.position.copy(pos);
    p.position.x += Math.random() * 3 - 1.5;
    peopleGroup.add(p);
    people.push({
      obj: p, path, t, speed: 1.1 + Math.random() * 0.6, dir: i % 2 ? 1 : -1,
      bob: Math.random() * 6.28, color: COLORS[i % COLORS.length],
    });
  }

  root.add(meshGroup);
  root.add(peopleGroup);

  return {
    root, meshGroup, peopleGroup, proxies, anchors, plaza, outer,
    materials: M, people, blobs,
  };
}

export function samplePath(path, t) {
  const n = path.length;
  const i = Math.floor(t) % n;
  const j = (i + 1) % n;
  const f = t - Math.floor(t);
  return new THREE.Vector3().lerpVectors(path[i], path[j], f);
}

/** 行人动画 + 路径方向 */
export function updatePeople(people, dt) {
  for (const p of people) {
    p.t += (dt * p.speed * 0.055) * p.dir;
    if (p.t > p.path.length) p.t -= p.path.length;
    if (p.t < 0) p.t += p.path.length;
    const pos = samplePath(p.path, p.t);
    p.obj.position.set(pos.x, 0, pos.z);
    p.bob += dt * 7;
    p.obj.position.y = Math.abs(Math.sin(p.bob)) * 0.035;
    const ahead = samplePath(p.path, p.t + 0.08);
    const ang = Math.atan2(ahead.x - pos.x, ahead.z - pos.z);
    p.obj.rotation.y = ang;
  }
}

export { M as materials, buildRoof };
