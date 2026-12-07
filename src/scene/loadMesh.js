/**
 * 外部 Mesh 模型加载（glTF / GLB）
 *
 * 为什么不直接用 Cesium 的 Model 加载器：
 * 本工程的视频投影完全是 three.js 管线内合成的，它依赖两样东西
 *   1) three 的深度缓冲（tDepth）：由每个像素的深度反投影出世界点，
 *      再投回投影机求 UV —— 投影才能贴在模型表面而不是浮在空中；
 *   2) 投影机深度图（SHADOW_LAYER 单独渲染的 RT）：判断光被哪个表面挡住。
 * Cesium 的模型渲染在它自己的 WebGL 上下文与深度缓冲里，上面两样都拿不到，
 * 结果就是投影整体错位/穿模。所以外部模型必须由 three 加载进同一个场景。
 *
 * 归一化：按包围盒把模型缩放到指定高度、底部落到 y=0、水平居中，
 * 这样换任何模型都不用手工去试 scale / position.y。
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SHADOW_LAYER } from '../render/projectionShadow.js';

/**
 * @param {string} url           模型地址（.glb 最佳；.gltf 需连同 .bin/贴图一起放置）
 * @param {object} opts
 * @param {number} opts.targetHeight  归一化后的模型高度（米），<=0 表示保持原尺寸
 * @param {number[]} opts.position    落点 [x, y, z]（ENU：x 东、y 上、z 南）
 * @param {number} opts.rotationY     绕竖直轴旋转（弧度）
 * @param {boolean} opts.shadow       是否参与投影遮挡（加入 SHADOW_LAYER）
 * @param {boolean} opts.normalizeMaterial 是否强制规范材质（默认 true）
 * @returns {Promise<{group: THREE.Group, root: THREE.Object3D, size: THREE.Vector3}>}
 */
export async function loadExternalMesh(url, opts = {}) {
  const {
    targetHeight = 12,
    position = [0, 0, 20],
    rotationY = 0,
    shadow = true,
    normalizeMaterial = true,
  } = opts;

  const loader = new GLTFLoader();
  let gltf;
  try {
    gltf = await loader.loadAsync(url);
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    // 常见失败原因给一句可操作的提示，别让人对着 404 发呆
    if (/DRACOLoader|draco/i.test(msg)) {
      throw new Error(`模型用了 Draco 压缩，需额外挂 DRACOLoader 与解码器 wasm（${url}）`);
    }
    if (/KTX2|ktx/i.test(msg)) {
      throw new Error(`模型用了 KTX2 压缩纹理，需额外挂 KTX2Loader（${url}）`);
    }
    throw new Error(`模型加载失败：${msg}（检查路径、CORS、或 gltf 的 .bin/贴图是否齐）`);
  }

  const root = gltf.scene || gltf.scenes[0];
  if (!root) throw new Error('glTF 里没有可用的场景节点');

  // ---- 材质与图层规范化 ----
  // 投影遮挡靠「投影机方向用 FrontSide 只写正面深度」来判定，
  // 双面/透明/不写深度的材质会让遮挡判定失效（投影穿过去或整片消失）。
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (shadow) o.layers.enable(SHADOW_LAYER);
    o.castShadow = true;
    o.receiveShadow = true;
    if (!normalizeMaterial) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      m.side = THREE.FrontSide;
      m.depthWrite = true;
      m.depthTest = true;
      // 只是"看起来不透明"的材质要关掉 transparent：透明队列会延后渲染且默认不写深度
      if (m.transparent && (m.opacity === undefined || m.opacity >= 0.999)) {
        m.transparent = false;
      }
      m.needsUpdate = true;
    }
  });

  // ---- 归一化：底部落地、水平居中、按高度缩放 ----
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  // pivot 负责把模型挪到「底部 y=0、水平中心在原点」
  const pivot = new THREE.Group();
  pivot.position.set(-center.x, -box.min.y, -center.z);
  pivot.add(root);

  // wrap 负责整体缩放 / 摆放 / 转向；缩放以 pivot 原点（底面中心）为基准，
  // 所以缩放后模型仍然贴着地面，不会陷进去或飘起来。
  const wrap = new THREE.Group();
  wrap.add(pivot);
  if (targetHeight > 0 && size.y > 1e-6) {
    wrap.scale.setScalar(targetHeight / size.y);
  }
  wrap.position.set(position[0], position[1], position[2]);
  wrap.rotation.y = rotationY;
  wrap.userData.externalMesh = true;
  wrap.userData.naturalSize = size.clone();

  return { group: wrap, root, size };
}
