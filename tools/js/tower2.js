(() => {
  const d = window.__demo;
  d.layer.frustumGroup.visible = false;
  d.layer.iconGroup.visible = false;
  const c = d.compositor; const orig = c.setProjection.bind(c);
  c.setProjection = (ch, op, depth, r, t) => orig(ch, 0.0, depth, r, t);
  d.flyToView('tower');
  return 'tower';
})()
