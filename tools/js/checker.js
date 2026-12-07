(() => {
  const d = window.__demo;
  const f = d.feeds.get('cam-01');
  f.interval = 1e9;
  const ctx = f.canvas.getContext('2d');
  ctx.fillStyle = '#ffd400'; ctx.fillRect(0, 0, 640, 360);
  ctx.fillStyle = '#00e0ff';
  for (let y = 0; y < 360; y += 60) for (let x = 0; x < 640; x += 60) {
    if (((x / 60) + (y / 60)) % 2 === 0) ctx.fillRect(x, y, 60, 60);
  }
  ctx.fillStyle = '#ff0040'; ctx.fillRect(0, 0, 80, 40);
  f.texture.needsUpdate = true;
  d.selectChannel('cam-01', true);
  d.flyToView('tower');
  return 'checker';
})()
