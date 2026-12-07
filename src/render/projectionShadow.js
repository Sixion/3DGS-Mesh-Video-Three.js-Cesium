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
// 改用颜色纹理存深度后，仍要解决精度问题：HalfFloat 存 [0,1] 非线性深度时，
// 0.99 附近的量化步长约 5e-4，换算到 30m 处是 1m 以上的误差，
// 足以把整面墙误判成「被遮挡」。因此这里存「线性距离 / far」，
// 30m/100m=0.3 处在 HalfFloat 下精度约 2cm，遮挡判定才可靠。
const DEPTH_ONLY_VERT = /* glsl */`
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const DEPTH_ONLY_FRAG = /* glsl */`
uniform float uNear;
uniform float uFar;
void main() {
  // gl_FragCoord.z 已是 [0,1] 窗口深度，直接用它做透视反解；
  // 若再 *2-1 会把它当成 [-1,1] NDC，远近关系会整体反掉。
  float lin = (uNear * uFar) / max(uFar - gl_FragCoord.z * (uFar - uNear), 1e-4);
  gl_FragColor = vec4(lin / uFar, 0.0, 0.0, 1.0);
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
      uniforms: {
        uNear: { value: 0.3 },
        uFar: { value: 100 },
      },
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
    // 深度材质按投影机的 near/far 转成线性距离，保证量化精度
    this.depthMaterial.uniforms.uNear.value = camera.near;
    this.depthMaterial.uniforms.uFar.value = camera.far;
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
      // 同一张贴图要存进阴影图，必须切换成「线性距离 / far」并与投影机 near/far 对齐，
      // 否则点云像素与 Mesh 像素量纲不一致，遮挡判定会整体错乱。
      const savedLin = splatDepth.material.uniforms.uLinMode.value;
      const savedNear = splatDepth.material.uniforms.uNear.value;
      const savedFar = splatDepth.material.uniforms.uFar.value;
      splatDepth.material.uniforms.uLinMode.value = 1;
      splatDepth.material.uniforms.uNear.value = camera.near;
      splatDepth.material.uniforms.uFar.value = camera.far;
      renderer.render(splatDepth.scene, camera);   // autoClear=false，不清已有深度
      splatDepth.material.uniforms.uLinMode.value = savedLin;
      splatDepth.material.uniforms.uNear.value = savedNear;
      splatDepth.material.uniforms.uFar.value = savedFar;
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
