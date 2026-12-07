(() => {
  const d = window.__demo;
  d.selectChannel('cam-03', true);
  d.flyToView('lion');
  return 'lion view + cam-03';
})()
