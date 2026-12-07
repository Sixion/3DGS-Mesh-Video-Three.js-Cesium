/**
 * 监控相机通道：位姿、视锥、图标、投影相机
 */
import * as THREE from 'three';
import { cameraIconTexture } from '../textures.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export const CHANNEL_DEFS = [
  {
    id: 'cam-01', name: 'CAM-01 广场全景', short: 'CAM-01',
    sub: '东南立杆 · 8.6m · 全景', color: '#57e3cd',
    pos: V(19.5, 8.4, 18), target: V(-2, 4.2, -6), fovH: 62, far: 80,
    res: '1920×1080', codec: 'H.265', fps: 25,
  },
  {
    id: 'cam-02', name: 'CAM-02 牌楼正面', short: 'CAM-02',
    sub: '南广场 · 5.2m · 牌楼', color: '#ffb257',
    pos: V(0.5, 5.2, 13.5), target: V(0, 4.6, 27), fovH: 66, far: 50,
    res: '1920×1080', codec: 'H.265', fps: 25,
  },
  {
    id: 'cam-03', name: 'CAM-03 实景重建特写', short: 'CAM-03',
    sub: '3DGS 展区 · 2.6m · 近景', color: '#ff8aa8',
    pos: V(-7.4, 2.1, 13.4), target: V(-11.2, 1.5, 8), fovH: 50, far: 40,
    res: '2560×1440', codec: 'H.265', fps: 30,
  },
  {
    id: 'cam-04', name: 'CAM-04 楼阁北望', short: 'CAM-04',
    sub: '北城墙 · 8.8m · 长焦', color: '#7fb6ff',
    pos: V(0, 8.8, -38), target: V(0, 6.5, -8), fovH: 36, far: 100,
    res: '1920×1080', codec: 'H.264', fps: 25,
  },
];

export function createChannels(defs = CHANNEL_DEFS) {
  return defs.map((d) => {
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.3, d.far ?? 100);
    camera.position.copy(d.pos);
    camera.up.set(0, 1, 0);
    camera.lookAt(d.target);
    const fovV = (2 * Math.atan(Math.tan((d.fovH * Math.PI) / 180 / 2) / (16 / 9)) * 180) / Math.PI;
    camera.fov = fovV;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    return { ...d, camera, fovV, projView: new THREE.Matrix4() };
  });
}

export function updateChannelMatrices(channels) {
  for (const ch of channels) {
    ch.camera.updateMatrixWorld(true);
    ch.camera.updateProjectionMatrix();
    ch.projView.multiplyMatrices(ch.camera.projectionMatrix, ch.camera.matrixWorldInverse);
  }
}

/** 由通道当前位姿生成视锥线段顶点（相机被拖动后需重算） */
function frustumLineVerts(ch) {
  const { near, far, apex } = frustumCorners(ch);
  const verts = [];
  const pushSeg = (a, b) => verts.push(a.x, a.y, a.z, b.x, b.y, b.z);
  for (let i = 0; i < 4; i++) {
    pushSeg(apex, far[i]);
    pushSeg(near[i], near[(i + 1) % 4]);
    pushSeg(far[i], far[(i + 1) % 4]);
    pushSeg(near[i], far[i]);
  }
  pushSeg(apex, far[0].clone().lerp(far[2], 0.5)); // 十字参考线
  return { verts, far, apex };
}

function frustumVolumeVerts(ch) {
  const { far, apex } = frustumCorners(ch);
  const volVerts = [];
  for (let i = 0; i < 4; i++) {
    const a = far[i], b = far[(i + 1) % 4];
    volVerts.push(apex.x, apex.y, apex.z, a.x, a.y, a.z, b.x, b.y, b.z);
  }
  return volVerts;
}

function frustumCorners(ch, near = 0.45, far = 26) {
  const cam = ch.camera;
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  cam.getWorldDirection(fwd);
  right.set(1, 0, 0).applyQuaternion(cam.quaternion);
  up.set(0, 1, 0).applyQuaternion(cam.quaternion);
  const tanV = Math.tan((ch.fovV * Math.PI) / 180 / 2);
  const tanH = tanV * (16 / 9);
  const mk = (d) => {
    const c = cam.position.clone().addScaledVector(fwd, d);
    const hh = tanV * d, hw = tanH * d;
    return [
      c.clone().addScaledVector(right, -hw).addScaledVector(up, -hh),
      c.clone().addScaledVector(right, hw).addScaledVector(up, -hh),
      c.clone().addScaledVector(right, hw).addScaledVector(up, hh),
      c.clone().addScaledVector(right, -hw).addScaledVector(up, hh),
    ];
  };
  return { near: mk(near), far: mk(far), apex: cam.position.clone() };
}

export function buildChannelLayer(channels) {
  const group = new THREE.Group();
  const frustumGroup = new THREE.Group();
  const iconGroup = new THREE.Group();
  const poleGroup = new THREE.Group();
  group.add(frustumGroup, iconGroup, poleGroup);
  // 图层 0：实体（受遮挡、写深度）；图层 1：叠加标记（永远可见）
  poleGroup.traverse((o) => o.layers.set(0));

  const items = [];

  for (const ch of channels) {
    const { verts } = frustumLineVerts(ch);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    const mat = new THREE.LineBasicMaterial({
      color: new THREE.Color(ch.color), transparent: true, opacity: 0.22,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const lines = new THREE.LineSegments(geo, mat);
    lines.renderOrder = 6;
    frustumGroup.add(lines);

    // 视锥体（仅选中时可见）
    const volGeo = new THREE.BufferGeometry();
    volGeo.setAttribute('position', new THREE.Float32BufferAttribute(frustumVolumeVerts(ch), 3));
    volGeo.computeVertexNormals();
    const volMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(ch.color), transparent: true, opacity: 0.0,
      side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const vol = new THREE.Mesh(volGeo, volMat);
    vol.renderOrder = 5;
    frustumGroup.add(vol);

    // 图标
    const iconTex = cameraIconTexture(ch.short, ch.color);
    const spriteMat = new THREE.SpriteMaterial({
      map: iconTex, transparent: true, depthTest: false, depthWrite: false,
      sizeAttenuation: true, alphaTest: 0.02,
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.copy(ch.pos).add(new THREE.Vector3(0, 0.7, 0));
    sprite.scale.set(1.6, 1.2, 1);
    sprite.renderOrder = 20;
    sprite.userData.channelId = ch.id;
    iconGroup.add(sprite);

    // 立杆
    const poleH = Math.max(ch.pos.y - 0.4, 0.5);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.1, poleH, 8),
      new THREE.MeshStandardMaterial({ color: 0x2d3336, roughness: 0.7, metalness: 0.4 })
    );
    pole.position.set(ch.pos.x, poleH / 2, ch.pos.z);
    pole.castShadow = true;
    poleGroup.add(pole);
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.16, 0.22),
      new THREE.MeshStandardMaterial({ color: 0x1e2426, roughness: 0.6, metalness: 0.5 })
    );
    arm.position.copy(ch.pos).add(new THREE.Vector3(0, 0.06, 0));
    arm.rotation.y = Math.atan2(ch.target.x - ch.pos.x, ch.target.z - ch.pos.z);
    poleGroup.add(arm);

    items.push({ ch, lines, vol, volMat, sprite, mat, pole, arm });
  }

  for (const it of items) {
    it.lines.layers.set(1);
    it.vol.layers.set(1);
    it.sprite.layers.set(1);
  }

  let selectedId = channels[0]?.id;

  function select(id) {
    selectedId = id;
    for (const it of items) {
      const on = it.ch.id === id;
      it.mat.opacity = on ? 0.7 : 0.1;
      it.volMat.opacity = 0;
      it.sprite.material.color.set(on ? 0xffffff : 0x9fb0b4);
    }
  }

  function update(t, camera) {
    for (const it of items) {
      const on = it.ch.id === selectedId;
      if (on) {
        const pulse = 0.055 + Math.sin(t * 2.2) * 0.022;
        it.volMat.opacity = pulse;
      }
      if (camera) {
        // 图标保持近似恒定的屏幕尺寸
        const d = camera.position.distanceTo(it.sprite.position);
        const s = Math.min(4.4, Math.max(0.55, d * 0.048));
        it.sprite.scale.set(s * 1.34, s, 1);
        const fade = Math.max(0, Math.min(1, (d - 2.2) / 3.5));
        it.sprite.material.opacity = fade;
        it.sprite.visible = fade > 0.02 && iconGroup.visible;
      }
    }
  }

  /**
   * 绝对定位一个通道（拖动编辑用）：直接设置 pos 与 target（保持朝向由调用方保证）。
   * 必须是绝对设置而非累加 delta —— 拖动时每帧传入的是「相对按下点的总位移」，
   * 若在这里累加会造成平方级漂移（相机乱飞）。
   * 同步更新相机位姿、视锥几何、图标、立杆与投影矩阵。
   */
  function setChannelPose(id, newPos, newTarget) {
    const it = items.find((x) => x.ch.id === id);
    if (!it || !newPos || !newTarget) return;
    const { ch } = it;
    ch.pos.copy(newPos);
    ch.target.copy(newTarget);
    ch.camera.position.copy(ch.pos);
    ch.camera.lookAt(ch.target);
    ch.camera.updateMatrixWorld(true);
    ch.projView.multiplyMatrices(ch.camera.projectionMatrix, ch.camera.matrixWorldInverse);

    // 视锥线段与实体重算
    it.lines.geometry.setAttribute('position',
      new THREE.Float32BufferAttribute(frustumLineVerts(ch).verts, 3));
    it.lines.geometry.attributes.position.needsUpdate = true;
    const vv = frustumVolumeVerts(ch);
    it.vol.geometry.setAttribute('position', new THREE.Float32BufferAttribute(vv, 3));
    it.vol.geometry.attributes.position.needsUpdate = true;

    // 图标与立杆
    it.sprite.position.copy(ch.pos).add(new THREE.Vector3(0, 0.7, 0));
    it.pole.position.x = ch.pos.x;
    it.pole.position.z = ch.pos.z;
    it.arm.position.copy(ch.pos).add(new THREE.Vector3(0, 0.06, 0));
    it.arm.rotation.y = Math.atan2(ch.target.x - ch.pos.x, ch.target.z - ch.pos.z);
  }

  select(selectedId);

  return {
    group, frustumGroup, iconGroup, poleGroup, items,
    select, update, setChannelPose,
    get selected() { return selectedId; },
  };
}
