(() => {
  const d = window.__demo, c = d.compositor;
  const orig = c.setProjection.bind(c);
  c.setProjection = (ch, op, depth, r, t) => orig(ch, 1.0, 1, r, t);
  d.flyToView('tower');
  const gl = c.renderer.getContext();
  return { depthTex: !!c.rt.depthTexture, w: c.rt.width, h: c.rt.height };
})()
