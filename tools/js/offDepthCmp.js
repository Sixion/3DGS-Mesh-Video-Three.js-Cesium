(async () => {
  const d = window.__demo;
  const f = d.feeds.get('cam-01');
  for (let i = 0; i < 200; i++) { if (f.video && f.video.readyState >= 3) break; await new Promise((r) => setTimeout(r, 200)); }
  for (let i = 0; i < 80; i++) { if (d.getSplatDepth()) break; await new Promise((r) => setTimeout(r, 300)); }
  const c = d.compositor, orig = c.setProjection.bind(c);
  c.setProjection = (ch, op, depth, r, t) => orig(ch, 1.0, depth, r, t);
  c.setSplatDepth = (tex, on) => { c.material.uniforms.tSplatDepth.value = tex; c.material.uniforms.uSplatOn.value = 0; };
  d.selectChannel('cam-03', false);
  return { ok: true };
})()
