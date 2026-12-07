/**
 * 投影机视角深度图（shadow map）
 *
 * 之前只解决了「用哪个表面深度求视频 UV」，但视频投影本质上是一束光：
 * 3DGS 模型 / 建筑挡在投影机和地面之间时，后面的地面应该处在阴影里。
 * 没做这一步，画面就会从模型旁边"穿过去"照亮它背后的地面。
 *
 * 做法：从选中通道的相机渲染一张深度图（只关心深度，不关心颜色），
 * 合成时把重建出的世界点投到该相机，若它的深度大于该方向记录的最近深度，
 * 说明被挡住，就不给它投影。
 *
 * 用 layer 2 标记投影体（Mesh、原生点云、3DGS 深度代理），
 * 与场景主渲染（layer 0/1）完全隔离：Spark 的全屏合成、相机图标、视锥都不会进阴影图。
 */
import * as THREE from 'three';

export const SHADOW_LAYER = 2;

// 只写深度到颜色 R 通道的替换材质。
// 之前把深度存进 DepthTexture 再在合成器里用 texture2D 采样，在部分
// WebGL2 组合下会读回 0/背景值，导致遮挡判定整片失效（投影穿到背面）。
// 改用 HalfFloat 颜色纹理存 gl_FragCoord.z，采样稳定。
const DEPTH_ONLY_VERT = /* glsl */`
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const DEPTH_ONLY_FRAG = /* glsl */`
void main() {
  gl_FragColor = vec4(gl_FragCoord.z, 0.0, 0.0, 1.0);
}
`;

export class ProjectionShadow {
  constructor(size = 1024) {
    this.size = size;
    this.rt = new THREE.WebGLRenderTarget(size, size, {
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });
    this.rt.texture.colorSpace = THREE.NoColorSpace;
    // 对外仍叫 depthTexture，接口不变；实际是存深度的颜色纹理。
    this.depthTexture = this.rt.texture;
    this.depthMaterial = new THREE.ShaderMaterial({
      vertexShader: DEPTH_ONLY_VERT,
      fragmentShader: DEPTH_ONLY_FRAG,
      side: THREE.FrontSide,
    });
  }

  /**
   * @param scene      主场景（里面只有 layer 2 的物体会被画）
   * @param camera     通道相机（投影机）
   * @param splatDepth 3DGS 深度代理（它不在主场景里，单独再画一次）
   */
  render(renderer, scene, camera, splatDepth) {
    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    const prevOverride = scene.overrideMaterial;

    // 必须关掉 autoClear：上一帧 renderOverlay 会把 autoClear 恢复成 true，
    // 若不处理，下面渲染点云那次 render 会自动清屏，把 Mesh 阴影深度全部抹掉。
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;

    camera.layers.set(SHADOW_LAYER);
    renderer.setRenderTarget(this.rt);
    // 背景填深度 1.0（最远），未覆盖方向不会被误判为“很近的遮挡物”
    renderer.setClearColor(0xffffff, 1);
    renderer.clear(true, true, false);
    // 阴影图只需要“物体在投影机方向的最近深度”，不必再算一遍太阳阴影
    renderer.shadowMap.autoUpdate = false;
    // 所有 Mesh 统一换成“只输出深度”的材质（FrontSide：背对投影机的面不写深度，
    // 这样它们遮不住背后表面 → 背后表面会因 recvZ > bz 被判为阴影，正确）
    scene.overrideMaterial = this.depthMaterial;
    renderer.render(scene, camera);
    scene.overrideMaterial = prevOverride;

    // 3DGS 用代理点参与遮挡：点精灵尺寸按投影机的投影矩阵换算
    if (splatDepth) {
      const u = splatDepth.material.uniforms.uPx;
      const saved = u.value;
      u.value = 0.5 * this.size * Math.abs(camera.projectionMatrix.elements[5]);
      renderer.render(splatDepth.scene, camera);   // autoClear=false，不清已有深度
      u.value = saved;
    }

    renderer.shadowMap.autoUpdate = prevShadowAuto;
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.autoClear = prevAutoClear;
    camera.layers.set(0);
  }

  dispose() {
    this.rt.dispose();
  }
}
