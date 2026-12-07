(() => {
  const d = window.__demo;
  d.lion.points.visible = false;
  d.tree.points.visible = false;
  d.flyToView('lion');
  return 'splats hidden';
})()
