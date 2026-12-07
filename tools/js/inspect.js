(() => {
  const d = window.__demo;
  const out = [];
  const tower = d.site.meshGroup.children[0];
  tower.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry;
    let avgY = null;
    if (g.attributes.normal) {
      let s = 0, n = 0;
      const arr = g.attributes.normal.array;
      for (let i = 1; i < arr.length; i += 3) { s += arr[i]; n++; }
      avgY = +(s / n).toFixed(2);
    }
    out.push({
      geo: g.type,
      mat: o.material.type,
      color: o.material.color ? o.material.color.getHexString() : null,
      hasMap: !!o.material.map,
      side: o.material.side,
      avgNormalY: avgY,
      verts: g.attributes.position.count,
    });
  });
  return out.slice(0, 12);
})()
