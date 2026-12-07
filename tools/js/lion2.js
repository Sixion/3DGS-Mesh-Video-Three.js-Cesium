(() => {
  const d = window.__demo;
  d.selectChannel('cam-03', true);
  d.flyToView('lion');
  const g = d.scene;
  g.traverse(o => { if (o.isSprite) o.visible = false; });
  d.scene.children.forEach(c => { if (c.type === 'Group' && c.children.some(x => x.type === 'LineSegments')) c.visible = false; });
  return 'hidden overlays';
})()
