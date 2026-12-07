(() => {
  const d = window.__demo;
  d.sun.castShadow = false;
  d.layer.frustumGroup.visible = false;
  d.layer.iconGroup.visible = false;
  const c = d.compositor; const orig = c.setProjection.bind(c);
  c.setProjection = (ch, op, depth, r, t) => orig(ch, 0.0, depth, r, t);
  d.flyToView('overview');
  const sc = d.sun.shadow.camera;
  return { pos: [sc.position.x, sc.position.y, sc.position.z], map: !!d.sun.shadow.map, bias: d.sun.shadow.bias };
})()
