(() => {
  const d = window.__demo, c = d.compositor;
  const orig = c.setProjection.bind(c);
  c.setProjection = (ch, op, depth, r, t) => orig(ch, 1.0, depth, r, t);
  d.flyToView('overview');
  return 'opacity 1';
})()
