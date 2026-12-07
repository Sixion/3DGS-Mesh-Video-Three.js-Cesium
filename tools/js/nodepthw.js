(() => {
  const d = window.__demo;
  d.lion.material.depthWrite = false;
  d.lion.material.needsUpdate = true;
  d.selectChannel('cam-03', true);
  d.flyToView('lion');
  return 'depthWrite off';
})()
