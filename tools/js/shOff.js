(async () => {
  const d = window.__demo;
  const f = d.feeds.get('cam-01');
  for (let i = 0; i < 200; i++) { if (f.video && f.video.readyState >= 3) break; await new Promise((r) => setTimeout(r, 200)); }
  for (let i = 0; i < 100; i++) { if (d.getSplatDepth()) break; await new Promise((r) => setTimeout(r, 300)); }
  // 固定到同一帧，保证两次截图用的是同一画面
  const v = f.video;
  v.pause();
  v.currentTime = 2.0;
  await new Promise((r) => { if (v.readyState >= 2 && Math.abs(v.currentTime - 2.0) < 0.1) r(); else v.addEventListener('seeked', r, { once: true }); setTimeout(r, 3000); });
  const c = d.compositor, orig = c.setProjection.bind(c);
  c.setProjection = (ch, op, depth, r, t) => orig(ch, 1.0, depth, r, t);
  c.setProjectionShadow = (tex, on) => { c.material.uniforms.tProjDepth.value = tex; c.material.uniforms.uShadowOn.value = 0; };
  d.selectChannel('cam-03', false);
  d.flyToPose(d.viewer, new d.THREE.Vector3(6, 9, 20), new d.THREE.Vector3(-11.5, 1.5, 8), { duration: 0.1 });
  return { shadow: c.material.uniforms.uShadowOn.value };
})()
