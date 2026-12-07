(() => {
  const d = window.__demo;
  const A = d.lion.geometry.attributes;
  const s = A.aScale.array;
  const n = 2000; let avg = 0, mx = 0;
  for (let i = 0; i < n; i++) { avg += s[i]; if (s[i] > mx) mx = s[i]; }
  avg /= n;
  return {
    itemSize: A.aScale.itemSize, len: s.length, count: d.lion.count,
    avg: +avg.toFixed(4), max: +mx.toFixed(4),
    uSizeMul: d.lion.material.uniforms.uSizeMul.value,
    pxAt5m: +(avg * d.lion.material.uniforms.uSizeMul.value * d.lion.material.uniforms.uPixelScale.value / 5).toFixed(2),
    aniso: d.lion.anisotropic,
    shaderHead: d.lion.material.vertexShader.slice(0, 80).replace(/\n/g, ' '),
  };
})()
