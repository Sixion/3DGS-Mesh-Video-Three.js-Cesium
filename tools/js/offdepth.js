(() => {
  const d = window.__demo, c = d.compositor;
  const orig = c.setProjection.bind(c);
  c.setProjection = (ch, op, depth, r, t) => orig(ch, 1.0, 0, r, t);
  d.flyToView('tower');
  return 'depth off';
})()
