(() => {
  const d = window.__demo, c = d.compositor;
  const orig = c.setProjection.bind(c);
  c.setProjection = (ch, op, depth, r, t) => orig(ch, 0.9, 0, r, t);
  d.flyToView('overview');
  return 'depth off, op 0.9';
})()
