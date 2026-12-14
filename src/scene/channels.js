/**
 * 监控通道的「数据」部分：位姿、视场角、画面元信息
 *
 * 相机对象、视锥线框、图标、投影机深度图这些运行时物件由插件的
 * Projector 负责（src/plugin/projector.js），这里只把配置转成向量，
 * 让 UI / 监控画面 / 拾取逻辑读取同一份数据。
 */
import * as THREE from 'three';
import { CHANNEL_DEFS } from '../config/channels.js';

export { CHANNEL_DEFS };

const toVec = (p) => (p && p.isVector3 ? p.clone() : new THREE.Vector3(p[0], p[1], p[2]));

export function createChannels(defs = CHANNEL_DEFS) {
  return defs.map((d) => ({
    ...d,
    pos: toVec(d.pos),
    target: toVec(d.target),
    camera: null,   // 由 overlay.addProjector() 之后回填
    proj: null,
  }));
}
