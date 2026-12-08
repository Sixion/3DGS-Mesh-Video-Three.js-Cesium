/**
 * 地理坐标工具：Cesium ECEF ↔ three.js 局部 ENU（东-上-南）坐标系
 * three: x=东, y=上, z=南  （右手系，ENU 中 e×u = -n）
 */
import * as THREE from 'three';
import { SCENE } from './config/scene.js';

const Cesium = window.Cesium;

// 地理原点集中在 src/config/scene.js（换场地只改那里）
export const ORIGIN = SCENE.origin;

export const originCartesian = Cesium.Cartesian3.fromDegrees(
  ORIGIN.lon, ORIGIN.lat, ORIGIN.height
);

/** ENU(东,北,上) → ECEF */
export const enuToEcef = Cesium.Transforms.eastNorthUpToFixedFrame(originCartesian);
/** ECEF → ENU */
export const ecefToEnu = Cesium.Matrix4.inverse(enuToEcef, new Cesium.Matrix4());

const _cart = new Cesium.Cartesian3();
const _cart2 = new Cesium.Cartesian3();

export function threeToEcef(v, out = new Cesium.Cartesian3()) {
  _cart.x = v.x; _cart.y = -v.z; _cart.z = v.y;
  return Cesium.Matrix4.multiplyByPoint(enuToEcef, _cart, out);
}

export function ecefToThree(c, out = new THREE.Vector3()) {
  Cesium.Matrix4.multiplyByPoint(ecefToEnu, c, _cart2);
  return out.set(_cart2.x, _cart2.z, -_cart2.y);
}

export function ecefDirToThree(c, out = new THREE.Vector3()) {
  Cesium.Matrix4.multiplyByPointAsVector(ecefToEnu, c, _cart2);
  return out.set(_cart2.x, _cart2.z, -_cart2.y).normalize();
}

export function threeDirToEcef(v, out = new Cesium.Cartesian3()) {
  _cart.x = v.x; _cart.y = -v.z; _cart.z = v.y;
  return Cesium.Matrix4.multiplyByPointAsVector(enuToEcef, _cart, out);
}

/** ENU 高度：用于状态栏显示 */
export function ecefHeightAboveOrigin(c) {
  Cesium.Matrix4.multiplyByPoint(ecefToEnu, c, _cart2);
  return _cart2.z;
}

/** 由三个坐标点构造 Cesium 相机朝向（direction/up） */
export function lookOrientation(posThree, targetThree) {
  const dir = targetThree.clone().sub(posThree).normalize();
  const dirE = threeDirToEcef(dir);
  const upE = threeDirToEcef(new THREE.Vector3(0, 1, 0));
  return { direction: dirE, up: upE };
}
