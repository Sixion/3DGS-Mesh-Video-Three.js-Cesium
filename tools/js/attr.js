(() => {
  const d = window.__demo;
  const g = d.lion.geometry;
  const A = g.attributes;
  const out = { keys: Object.keys(A), count: d.lion.count };
  const s = A.aScale.array, q = A.aQuat.array, p = A.position.array, c = A.aColor.array;
  out.scaleSample = [0, 1, 2].map(i => [s[i*3].toFixed(4), s[i*3+1].toFixed(4), s[i*3+2].toFixed(4)]);
  out.quatSample = [0, 1, 2].map(i => [q[i*4], q[i*4+1], q[i*4+2], q[i*4+3]]);
  out.posSample = [0, 1].map(i => [p[i*3].toFixed(2), p[i*3+1].toFixed(2), p[i*3+2].toFixed(2)]);
  out.colSample = [0, 1].map(i => [c[i*3], c[i*3+1], c[i*3+2]]);
  out.itemSize = { scale: A.aScale.itemSize, quat: A.aQuat.itemSize, quatNorm: A.aQuat.normalized };
  out.uSizeMul = d.lion.material.uniforms.uSizeMul.value;
  out.pixelScale = d.lion.material.uniforms.uPixelScale.value;
  return out;
})()
