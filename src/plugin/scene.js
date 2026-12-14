/**
 * 声明式建场：把一份 JSON 配置变成场景内容
 *
 * 适合「内容由后端/配置文件下发」的场景：宿主只把 viewer 交出来，
 * 剩下加载什么、投哪一路，全在这份配置里。需要更细的控制
 * （自定义 CanvasTexture、拖动编辑、按业务改机位）时，直接用 overlay 的命令式 API。
 *
 * 配置示例见 examples/scene.json。
 */
import * as THREE from 'three';

/**
 * @param {import('./overlay.js').Overlay} overlay
 * @param {object} cfg
 * @param {object} [cfg.ground]      地面（承影面）：{ size, color, y }
 * @param {object} [cfg.splat]       3DGS：{ url, position, rotationY, scale, depth, depthStride }
 * @param {object[]} [cfg.meshes]    glTF/GLB：{ url, targetHeight, position, rotationY }
 * @param {object[]} [cfg.projectors] 投影机：{ id, pos, target, fovH, far, src, opacity }
 * @returns {Promise<{ground, splats, meshes, projectors}>}
 */
export async function buildScene(overlay, cfg = {}) {
  const out = { ground: null, splats: [], meshes: [], projectors: [] };

  if (cfg.ground) {
    const g = cfg.ground;
    const size = g.size ?? 120;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(g.color || '#8b8579'),
        roughness: g.roughness ?? 0.92,
        metalness: g.metalness ?? 0.02,
        // 双面：从地下看也能接住投影，省得用户把相机钻到地面以下时画面消失
        side: THREE.DoubleSide,
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = g.y ?? 0;
    mesh.receiveShadow = true;
    mesh.name = 'ground';
    overlay.scene.add(mesh);
    overlay.markOccluder(mesh);
    overlay.addPickable(mesh);
    out.ground = mesh;
  }

  // 3DGS 与 Mesh 并行加载：两者没有依赖，串行只会多等一倍
  const jobs = [];
  if (cfg.splat && cfg.splat.url) {
    jobs.push(overlay.addSplat(cfg.splat).then((s) => out.splats.push(s)));
  }
  for (const m of cfg.meshes || []) {
    if (!m.url) continue;
    jobs.push(overlay.addMesh(m).then((mm) => {
      mm.group.visible = m.visible !== false;
      out.meshes.push(mm);
    }));
  }
  await Promise.all(jobs);

  for (const p of cfg.projectors || []) {
    if (!p.pos || !p.target) continue;
    out.projectors.push(overlay.addProjector(p));
  }
  if (out.projectors.length) out.projectors[0].select(true);

  return out;
}
