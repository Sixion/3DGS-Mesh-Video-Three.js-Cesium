(async () => {
  const d = window.__demo;
  const f = d.feeds.get('cam-01');
  for (let i = 0; i < 200; i++) {
    if (f.video && f.video.readyState >= 3) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  for (let i = 0; i < 100; i++) { if (d.getSplatDepth()) break; await new Promise((r) => setTimeout(r, 300)); }
  const c = d.compositor, orig = c.setProjection.bind(c);
  c.setProjection = (ch, op, depth, r, t) => orig(ch, 1.0, depth, r, t);
  d.selectChannel('cam-03', false);
  return { videoReady: f.video && f.video.readyState, depth: !!d.getSplatDepth() };
})()
