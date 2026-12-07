(() => {
  const d = window.__demo;
  d.selectChannel('cam-02', true);
  d.flyToView('gate');
  return 'cam02';
})()
