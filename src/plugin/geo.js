/**
 * 局部 ENU 坐标系 ↔ 地心直角坐标（ECEF）
 *
 * 约定：three 侧 x = 东、y = 上、z = 南（右手系，ENU 里 e × u = −n）。
 * 原点由经纬度给出，一套场景只对应一个原点，所以这里做成实例（GeoFrame），
 * 而不是模块级单例 —— 插件要能同时挂到不同原点的多个 Cesium 场景上。
 *
 * 基准：Cesium 内部一律 WGS84/ECEF；天地图影像为 CGCS2000，
 * 两者椭球长半轴相同、扁率差 1.6e-11（厘米级），可直接混用，
 * 真正的误差源是「1985 国家高程基准 vs 椭球高」，与坐标系换算无关。
 */
import * as THREE from 'three';

const Cesium = window.Cesium;

export class GeoFrame {
  /** @param {{lon:number, lat:number, height?:number}} origin 经纬度（度）+ 椭球高（米） */
  constructor(origin) {
    if (!origin || typeof origin.lon !== 'number' || typeof origin.lat !== 'number') {
      throw new Error('[Overlay] 缺少 origin：{ lon, lat, height }');
    }
    this.origin = { lon: origin.lon, lat: origin.lat, height: origin.height || 0 };
    this.cartesian = Cesium.Cartesian3.fromDegrees(
      this.origin.lon, this.origin.lat, this.origin.height
    );
    this.enuToEcef = Cesium.Transforms.eastNorthUpToFixedFrame(this.cartesian);
    this.ecefToEnu = Cesium.Matrix4.inverse(this.enuToEcef, new Cesium.Matrix4());

    this._cart = new Cesium.Cartesian3();
    this._cart2 = new Cesium.Cartesian3();
  }

  /** three 局部坐标 → ECEF */
  toEcef(v, out = new Cesium.Cartesian3()) {
    const c = this._cart;
    c.x = v.x; c.y = -v.z; c.z = v.y;
    return Cesium.Matrix4.multiplyByPoint(this.enuToEcef, c, out);
  }

  /** ECEF → three 局部坐标 */
  toLocal(c, out = new THREE.Vector3()) {
    const c2 = Cesium.Matrix4.multiplyByPoint(this.ecefToEnu, c, this._cart2);
    return out.set(c2.x, c2.z, -c2.y);
  }

  /** ECEF 方向（单位，非位置）→ three 局部方向 */
  dirToLocal(c, out = new THREE.Vector3()) {
    const c2 = Cesium.Matrix4.multiplyByPointAsVector(this.ecefToEnu, c, this._cart2);
    return out.set(c2.x, c2.z, -c2.y).normalize();
  }

  /** three 局部方向 → ECEF 方向 */
  dirToEcef(v, out = new Cesium.Cartesian3()) {
    const c = this._cart;
    c.x = v.x; c.y = -v.z; c.z = v.y;
    return Cesium.Matrix4.multiplyByPointAsVector(this.enuToEcef, c, out);
  }

  /** 某 ECEF 位置相对原点的椭球高（米），用于状态栏「视高」 */
  heightOf(c) {
    const c2 = Cesium.Matrix4.multiplyByPoint(this.ecefToEnu, c, this._cart2);
    return c2.z;
  }

  /** 经纬度 → three 局部坐标（把 Cesium 侧的数据搬进 three 时用） */
  fromDegrees(lon, lat, height = 0, out = new THREE.Vector3()) {
    return this.toLocal(Cesium.Cartesian3.fromDegrees(lon, lat, height), out);
  }
}
