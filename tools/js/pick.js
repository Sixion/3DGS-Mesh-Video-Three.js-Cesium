(() => {
  const d = window.__demo;
  d.flyToView('street');
  const before = document.getElementById('toast').textContent;
  return { before };
})()
