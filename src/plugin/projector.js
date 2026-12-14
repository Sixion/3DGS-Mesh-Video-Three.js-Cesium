/**
 * 投影机（一台监控相机 / 一台真实投影仪）
 *
 * 一台投影机 = 一个 three 透视相机 + 一张可换的画面纹理 + 一张「投影机视角深度图」。
 * 插件按它的位姿把画面从相机位置投回三维场景：画面落在世界空间的哪个表面，
 * 由主渲染的深度反投影决定，被挡住的地方由深度图判掉（见 compositor.js）。
 *
 * 它同时自带场景里的可视化：视锥线框、视锥体、图标、立杆 —— 这三样都在
 * OVERLAY_LAYER（layer 1）上，由合成之后的叠加趟渲染，永远不被地形遮挡。
 *
 * 位姿、视场角、画面都能在运行时改：换机位就是改 pos/target，换画面就是
 * setSource()/setTexture()，不需要重建任何 GPU 资源。
 */
import * as THREE from 'three';
import { ProjectionShadow } from './projectionShadow.js';
import { projectorIconTexture } from './icon.js';

/** 叠加层：合成之后单独渲染，不受深度遮挡 */
const OVERLAY_LAYER = 1;

const toVec = (p) => (p && p.isVector3 ? p.clone() : new THREE.Vector3(p[0], p[1], p[2]));

export class Projector {
  /**
   * @param {object} opts
   * @param {string}   [opts.id]       业务标识（回调用）
   * @param {string}   [opts.name]     完整名称
   * @param {string}   [opts.label]    图标上的短标签
   * @param {string}   [opts.color]    视锥 / 图标配色
   * @param {number[]} opts.pos        机位 [x,y,z]（ENU，米）
   * @param {number[]} opts.target     对准点 [x,y,z]
   * @param {number}   [opts.fovH=60]  水平视场角（度）
   * @param {number}   [opts.aspect=16/9] 画幅比，决定竖直 FOV
   * @param {number}   [opts.near=0.3]
   * @param {number}   [opts.far=100]  视锥长度，同时是投影裁剪距离
   * @param {string|HTMLVideoElement|MediaStream|THREE.Texture} [opts.src] 画面来源
   * @param {number}   [opts.opacity=0.6] 投影强度
   * @param {boolean}  [opts.showFrustum=true]
   * @param {boolean}  [opts.showIcon=true]
   * @param {boolean}  [opts.showPole=false]
   * @param {number}   [opts.frustumFar] 视锥线框画到多远（默认 far）
   */
  constructor(opts = {}) {
    if (!opts.pos || !opts.target) throw new Error('[Projector] 需要 pos 与 target');

    this.id = opts.id || `proj-${Math.random().toString(36).slice(2, 7)}`;
    this.name = opts.name || this.id;
    this.label = opts.label || this.name;
    this.color = opts.color || '#57e3cd';

    this.pos = toVec(opts.pos);
    this.target = toVec(opts.target);
    this.fovH = opts.fovH ?? 60;
    this.aspect = opts.aspect ?? 16 / 9;
    this.frustumFar = opts.frustumFar ?? opts.far ?? 100;

    this.camera = new THREE.PerspectiveCamera(
      50, this.aspect, opts.near ?? 0.3, opts.far ?? 100
    );
    this.camera.up.set(0, 1, 0);
    this.projView = new THREE.Matrix4();
    this.opacity = opts.opacity ?? 0.6;
    this.enabled = opts.enabled !== false;

    this._texture = null;
    this._video = null;
    this._ownTexture = false;
    this.shadow = null;
    this.shadowTier = 0;

    this.selected = false;

    // 先把镜头参数算好，再建可视化几何：视锥角落要用 fovV 推，
    // 顺序反了会算出 NaN（顶点全成 NaN → 包围球半径 NaN）。
    const fovV = (2 * Math.atan(Math.tan((this.fovH * Math.PI) / 180 / 2) / this.aspect) * 180) / Math.PI;
    this.fovV = fovV;
    this.camera.fov = fovV;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();

    this._buildViz(opts);
    this.setPose(this.pos, this.target);
    this.setSource(opts.src ?? null);
  }

  /* ------------------------------------------------------------ 位姿 */
  setPose(pos, target) {
    if (pos) this.pos.copy(toVec(pos));
    if (target) this.target.copy(toVec(target));
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld(true);
    this.projView.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this._updateVizGeometry();
  }

  /** 视场角 / 画幅 / 裁剪面改动后调用 */
  setLens({ fovH, aspect, near, far } = {}) {
    if (fovH != null) this.fovH = fovH;
    if (aspect != null) this.aspect = aspect;
    if (near != null) this.camera.near = near;
    if (far != null) {
      this.camera.far = far;
      this.frustumFar = far;
    }
    this.fovV = (2 * Math.atan(Math.tan((this.fovH * Math.PI) / 180 / 2) / this.aspect) * 180) / Math.PI;
    this.camera.fov = this.fovV;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    this.setPose(this.pos, this.target);
    return this;
  }

  updateMatrices() {
    this.camera.updateMatrixWorld(true);
    this.projView.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
  }

  /* ------------------------------------------------------------ 画面 */
  /** @param {string|HTMLVideoElement|MediaStream|THREE.Texture|null} src */
  setSource(src) {
    this._releaseOwnTexture();
    if (!src) {
      this._texture = null;
      return this;
    }
    if (src.isTexture) {
      this._texture = src;
      return this;
    }

    let video = src;
    if (typeof src === 'string' || src instanceof MediaStream) {
      video = document.createElement('video');
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.setAttribute('playsinline', '');
      // 1×1 隐藏元素：只是解码器载体，画面由 VideoTexture 进 GPU
      video.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none;';
      video.src = typeof src === 'string' ? src : '';
      if (src instanceof MediaStream) video.srcObject = src;
      document.body.appendChild(video);
      video.play().catch(() => {});
      this._video = video;
      this._ownTexture = true;
      this._texture = new THREE.VideoTexture(video);
      this._texture.colorSpace = THREE.SRGBColorSpace;
      this._texture.minFilter = THREE.LinearFilter;
      this._texture.magFilter = THREE.LinearFilter;
      return this;
    }

    if (video && video.tagName === 'VIDEO') {
      this._video = video;
      this._ownTexture = true;
      this._texture = new THREE.VideoTexture(video);
      this._texture.colorSpace = THREE.SRGBColorSpace;
      this._texture.minFilter = THREE.LinearFilter;
      return this;
    }

    throw new Error('[Projector] 无法识别的画面来源（支持 URL / <video> / MediaStream / Texture）');
  }

  /** 直接给一张纹理（例如由 canvas 生成的多路模拟画面） */
  setTexture(texture) {
    this._releaseOwnTexture();
    this._texture = texture || null;
    return this;
  }

  get texture() { return this._texture; }
  get video() { return this._video; }

  setOpacity(v) {
    this.opacity = Math.max(0, Math.min(1, v));
    return this;
  }

  setEnabled(on) {
    this.enabled = !!on;
    return this;
  }

  /* ------------------------------------------------------- 可视化 */
  _buildViz(opts) {
    const color = new THREE.Color(this.color);

    this.group = new THREE.Group();
    this.group.name = `projector:${this.id}`;

    this.lineMat = new THREE.LineBasicMaterial({
      color, transparent: true, opacity: 0.22,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), this.lineMat);
    this.lines.renderOrder = 6;
    this.lines.frustumCulled = false;

    this.volMat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0,
      side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.vol = new THREE.Mesh(new THREE.BufferGeometry(), this.volMat);
    this.vol.renderOrder = 5;
    this.vol.frustumCulled = false;

    const tex = projectorIconTexture(this.label, this.color);
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, transparent: true, depthTest: false, depthWrite: false,
      sizeAttenuation: true, alphaTest: 0.02,
    }));
    this.sprite.scale.set(1.6, 1.2, 1);
    this.sprite.renderOrder = 20;
    this.sprite.userData.projectorId = this.id;

    for (const o of [this.lines, this.vol, this.sprite]) o.layers.set(OVERLAY_LAYER);
    this.group.add(this.lines, this.vol, this.sprite);

    if (opts.showPole !== false) {
      const poleH = Math.max(this.pos.y - 0.4, 0.5);
      this.pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.07, 0.1, poleH, 8),
        new THREE.MeshStandardMaterial({ color: 0x2d3336, roughness: 0.7, metalness: 0.4 })
      );
      this.pole.castShadow = true;
      this.arm = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.16, 0.22),
        new THREE.MeshStandardMaterial({ color: 0x1e2426, roughness: 0.6, metalness: 0.5 })
      );
      this.pole.layers.set(0);
      this.arm.layers.set(0);
      this.group.add(this.pole, this.arm);
    }

    this.setVizVisible({ frustum: opts.showFrustum !== false, icon: opts.showIcon !== false });
  }

  setVizVisible({ frustum, icon } = {}) {
    if (frustum != null) {
      this._frustumOn = !!frustum;
      this.lines.visible = this._frustumOn;
      this.vol.visible = this._frustumOn;
    }
    if (icon != null) {
      this._iconOn = !!icon;
      this.sprite.visible = this._iconOn;
    }
  }

  _corners(near, far) {
    const cam = this.camera;
    const fwd = new THREE.Vector3();
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    cam.getWorldDirection(fwd);
    right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    const tanV = Math.tan((this.fovV * Math.PI) / 180 / 2);
    const tanH = tanV * this.aspect;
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
    return { near: mk(Math.max(0.45, this.camera.near * 1.5)), far: mk(this.frustumFar), apex: cam.position.clone() };
  }

  _updateVizGeometry() {
    const { near, far, apex } = this._corners();
    const segs = [];
    const push = (a, b) => segs.push(a.x, a.y, a.z, b.x, b.y, b.z);
    for (let i = 0; i < 4; i++) {
      push(apex, far[i]);
      push(near[i], near[(i + 1) % 4]);
      push(far[i], far[(i + 1) % 4]);
      push(near[i], far[i]);
    }
    push(apex, far[0].clone().lerp(far[2], 0.5)); // 十字参考线
    this.lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
    this.lines.geometry.attributes.position.needsUpdate = true;

    const vol = [];
    for (let i = 0; i < 4; i++) {
      const a = far[i], b = far[(i + 1) % 4];
      vol.push(apex.x, apex.y, apex.z, a.x, a.y, a.z, b.x, b.y, b.z);
    }
    this.vol.geometry.setAttribute('position', new THREE.Float32BufferAttribute(vol, 3));
    this.vol.geometry.attributes.position.needsUpdate = true;

    this.sprite.position.copy(this.pos).add(new THREE.Vector3(0, 0.7, 0));

    if (this.pole) {
      const poleH = Math.max(this.pos.y - 0.4, 0.5);
      this.pole.geometry.dispose();
      this.pole.geometry = new THREE.CylinderGeometry(0.07, 0.1, poleH, 8);
      this.pole.position.set(this.pos.x, poleH / 2, this.pos.z);
      this.arm.position.copy(this.pos).add(new THREE.Vector3(0, 0.06, 0));
      this.arm.rotation.y = Math.atan2(this.target.x - this.pos.x, this.target.z - this.pos.z);
    }
  }

  /** 每帧的视觉状态：选中高亮、图标按距离保持屏幕上大小 */
  updateViz(t, viewCamera) {
    const on = this.selected;
    this.lineMat.opacity = on ? 0.7 : 0.1;
    if (on) this.volMat.opacity = 0.055 + Math.sin(t * 2.2) * 0.022;
    else this.volMat.opacity = 0;

    if (viewCamera) {
      const d = viewCamera.position.distanceTo(this.sprite.position);
      const s = Math.min(4.4, Math.max(0.55, d * 0.048));
      this.sprite.scale.set(s * 1.34, s, 1);
      const fade = Math.max(0, Math.min(1, (d - 2.2) / 3.5));
      this.sprite.material.opacity = fade;
      this.sprite.visible = fade > 0.02 && this._iconOn;
    }
  }

  /** 选中态：视锥线框变亮、视锥体脉动 */
  select(on) {
    this.selected = !!on;
    return this;
  }

  /* ------------------------------------------------------ 深度图 */
  /** 投影机视角最近表面深度（多路时降档，控制总显存） */
  ensureShadow(tier = 1024) {
    if (this.shadow && this.shadowTier === tier) return this.shadow;
    if (this.shadow) this.shadow.dispose();
    this.shadow = new ProjectionShadow(tier);
    this.shadowTier = tier;
    return this.shadow;
  }

  disposeShadow() {
    if (this.shadow) this.shadow.dispose();
    this.shadow = null;
    this.shadowTier = 0;
  }

  _releaseOwnTexture() {
    if (this._ownTexture && this._texture) this._texture.dispose();
    if (this._video) {
      this._video.pause();
      if (this._video.parentNode) this._video.parentNode.removeChild(this._video);
    }
    this._video = null;
    this._ownTexture = false;
    this._texture = null;
  }

  dispose() {
    this.disposeShadow();
    this._releaseOwnTexture();
    this.lines.geometry.dispose();
    this.vol.geometry.dispose();
    this.lineMat.dispose();
    this.volMat.dispose();
    this.sprite.material.map?.dispose();
    this.sprite.material.dispose();
    this.group.parent?.remove(this.group);
  }
}
