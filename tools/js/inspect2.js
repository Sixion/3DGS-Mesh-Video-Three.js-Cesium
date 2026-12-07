(() => {
  const d = window.__demo;
  const M = d.site.materials;
  const out = [];
  d.site.meshGroup.traverse(o => {
    if (!o.isMesh || o.material !== M.roofGray) return;
    const g = o.geometry;
    const arr = g.attributes.normal.array;
    let s = 0, n = 0;
    for (let i = 1; i < arr.length; i += 3) { s += arr[i]; n++; }
    const uv = g.attributes.uv.array;
    let maxU = 0, minU = 9, maxV = 0;
    for (let i = 0; i < uv.length; i += 2) { maxU = Math.max(maxU, uv[i]); minU = Math.min(minU, uv[i]); maxV = Math.max(maxV, uv[i + 1]); }
    out.push({ avgNy: +(s / n).toFixed(2), verts: g.attributes.position.count, maxU: +maxU.toFixed(1), minU: +minU.toFixed(1), maxV: +maxV.toFixed(1) });
  });
  return { count: out.length, sample: out.slice(0, 6), matColor: M.roofGray.color.getHexString(), hasMap: !!M.roofGray.map, mapImg: M.roofGray.map && M.roofGray.map.image && M.roofGray.map.image.width };
})()
