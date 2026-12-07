(() => {
  const d = window.__demo;
  d.selectChannel('cam-03', true);
  d.flyToView('lion');
  d.layer.frustumGroup.visible = false;
  return 'lion';
})()
