(() => {
  const d = window.__demo;
  d.flyToView('tower');
  return { fps: document.getElementById('fpsStat').textContent, proj: d.compositor.material.uniforms.uHasVideo.value };
})()
