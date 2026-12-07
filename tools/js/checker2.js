(() => {
  const d = window.__demo;
  const f = d.feeds.get('cam-01');
  f.interval = 1e9;
  const ctx = f.canvas.getContext('2d');
  ctx.fillStyle = '#203040'; ctx.fillRect(0, 0, 640, 360);
  ctx.fillStyle = '#ff9a1f';
  for (let y = 0; y < 360; y += 60) for (let x = 0; x < 640; x += 60) {
    if (((x / 60) + (y / 60)) % 2 === 0) ctx.fillRect(x, y, 60, 60);
  }
  ctx.fillStyle = '#00e0ff'; ctx.fillRect(0, 0, 120, 50);
  f.texture.needsUpdate = true;
  d.flyToView('overview');
  return { opacity: d.compositor.material.uniforms.uOpacity.value, hasVideo: d.compositor.material.uniforms.uHasVideo.value };
})()
