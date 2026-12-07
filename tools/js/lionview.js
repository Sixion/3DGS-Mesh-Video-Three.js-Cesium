(() => {
  const d = window.__demo;
  d.flyToView('lion');
  return { pos: d.camera.position.toArray().map((v) => +v.toFixed(1)) };
})()
