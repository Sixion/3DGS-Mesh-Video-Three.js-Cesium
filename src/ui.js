/**
 * 界面交互层
 */
export function createUI(handlers) {
  const $ = (id) => document.getElementById(id);
  const chanList = $('chanList');
  const items = new Map();

  /* ---------------- 通道列表 ---------------- */
  for (const ch of handlers.channels) {
    const btn = document.createElement('button');
    btn.className = 'chan';
    btn.dataset.id = ch.id;
    btn.innerHTML = `
      <canvas width="160" height="90"></canvas>
      <div class="chan-meta">
        <div class="chan-name">${ch.name}</div>
        <div class="chan-sub">${ch.sub}</div>
      </div>
      <span class="chan-proj" role="switch" title="加入多路同时投影（可多选）"></span>
      <span class="chan-dot"></span>`;
    btn.addEventListener('click', () => handlers.onChannel(ch.id, false));
    // 勾选是否参与「多路同时投影」，不打断点选/飞行
    const proj = btn.querySelector('.chan-proj');
    proj.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onChannelProj(ch.id, !proj.classList.contains('on'));
    });
    chanList.appendChild(btn);
    items.set(ch.id, { btn, thumb: btn.querySelector('canvas'), proj });
  }

  /* ---------------- 图层开关 ---------------- */
  const toggles = {
    'tg-mesh': (v) => handlers.onLayer('mesh', v),
    'tg-splats': (v) => handlers.onLayer('splats', v),
    'tg-video': (v) => handlers.onLayer('video', v),
    'tg-frustum': (v) => handlers.onLayer('frustum', v),
    'tg-icon': (v) => handlers.onLayer('icon', v),
    'tg-people': (v) => handlers.onLayer('people', v),
    'tg-tree': (v) => handlers.onLayer('tree', v),
    'tg-extmesh': (v) => handlers.onLayer('extmesh', v),
    'tg-drag': (v) => handlers.onDragMode(v),
    'tg-depth': (v) => handlers.onDepth(v),
  };
  for (const [id, fn] of Object.entries(toggles)) {
    const el = $(id);
    el.addEventListener('change', () => fn(el.checked));
  }

  /* ---------------- 视角 ---------------- */
  const viewGrid = $('viewGrid');
  viewGrid.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-view]');
    if (!b) return;
    viewGrid.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    handlers.onView(b.dataset.view);
  });

  /* ---------------- 滑块 ---------------- */
  const rngOp = $('rng-opacity');
  const valOp = $('valOpacity');
  rngOp.addEventListener('input', () => {
    const v = +rngOp.value;
    valOp.textContent = v + '%';
    handlers.onOpacity(v / 100);
  });
  const rngSc = $('rng-scale');
  const valSc = $('valScale');
  rngSc.addEventListener('input', () => {
    const v = +rngSc.value;
    valSc.textContent = (v / 100).toFixed(1) + '×';
    handlers.onScale(v / 100);
  });

  /* ---------------- 动作按钮 ---------------- */
  $('btnFly').addEventListener('click', () => handlers.onFly());
  const btnProj = $('btnProj');
  btnProj.addEventListener('click', () => {
    const on = btnProj.classList.contains('off');
    setProjectionState(on);
    handlers.onProjection(on);
  });

  /* ---------------- 本地视频源 ---------------- */
  const btnLocalVideo = $('btnLocalVideo');
  const btnResetVideo = $('btnResetVideo');
  const fileVideo = $('fileVideo');
  btnLocalVideo.addEventListener('click', () => fileVideo.click());
  btnResetVideo.addEventListener('click', () => handlers.onResetVideo());
  fileVideo.addEventListener('change', () => {
    const file = fileVideo.files && fileVideo.files[0];
    if (file) handlers.onLocalVideo(file);
    fileVideo.value = ''; // 允许再次选择同一个文件
  });

  /* ---------------- 视频面板 ---------------- */
  const feedCanvas = $('feedCanvas');
  const fctx = feedCanvas.getContext('2d');
  const reticle = $('reticle');
  const feedWrap = feedCanvas.parentElement;

  feedCanvas.addEventListener('click', (e) => {
    const r = feedCanvas.getBoundingClientRect();
    const nx = (e.clientX - r.left) / r.width;
    const ny = (e.clientY - r.top) / r.height;
    setReticle(nx, ny);
    handlers.onFeedClick(nx, ny);
  });

  function setReticle(nx, ny) {
    if (nx == null) {
      reticle.classList.remove('on');
      return;
    }
    reticle.style.left = nx * 100 + '%';
    reticle.style.top = ny * 100 + '%';
    reticle.classList.add('on');
  }

  function drawFeed(source) {
    if (!source) return;
    fctx.drawImage(source.canvas, 0, 0, feedCanvas.width, feedCanvas.height);
  }

  function drawThumb(id, source) {
    const it = items.get(id);
    if (!it || !source) return;
    const t = it.thumb.getContext('2d');
    t.drawImage(source.canvas, 0, 0, it.thumb.width, it.thumb.height);
  }

  /* ---------------- 状态 ---------------- */
  /* ---------------- 多路投影 ---------------- */
  $('btnProjAll').addEventListener('click', () => handlers.onProjAll());
  $('btnProjOne').addEventListener('click', () => handlers.onProjOne());

  function setChannelProj(id, on) {
    const it = items.get(id);
    if (!it) return;
    it.proj.classList.toggle('on', !!on);
  }

  function refreshProjState(set) {
    for (const [id, it] of items) it.proj.classList.toggle('on', set.has(id));
  }

  /** 底部状态栏：同时投影多路时显示总路数 */
  function setProjCount(n, short) {
    const el = $('statLink');
    if (!el) return;
    el.textContent = n > 1 ? `${short} + 另 ${n - 1} 路` : `融合通道 ${short}`;
  }

  function setActiveChannel(ch) {
    for (const [id, it] of items) it.btn.classList.toggle('on', id === ch.id);
    $('feedName').textContent = ch.name;
    $('feedMeta').textContent = `${ch.res} · ${ch.codec} · ${ch.fps}fps`;
    $('statLink').textContent = `融合通道 ${ch.short}`;
    setReticle(null);
  }

  function setProjectionState(on) {
    btnProj.textContent = on ? '投影中' : '已关闭';
    btnProj.classList.toggle('off', !on);
  }

  /** 显示当前视频源：默认视频 / 自定义本地文件 */
  function setVideoSource(name, meta) {
    const isCustom = !!name;
    btnLocalVideo.textContent = isCustom ? `视频：${name}` : '切换本地视频…';
    btnLocalVideo.title = isCustom ? `当前视频：${name} · 点击更换` : '选择一个本地视频文件作为投影画面源';
    btnLocalVideo.classList.toggle('primary', isCustom);
    btnResetVideo.hidden = !isCustom;
    if (meta) $('feedMeta').textContent = meta;
  }

  let toastTimer = 0;
  function toast(msg, ms = 2200) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), ms);
  }

  /* ---------------- 时钟 ---------------- */
  const clockEl = $('clock');
  function tickClock() {
    const d = new Date();
    clockEl.textContent = [d.getHours(), d.getMinutes(), d.getSeconds()]
      .map((n) => String(n).padStart(2, '0')).join(':');
  }
  tickClock();
  setInterval(tickClock, 1000);

  function setStats({ fps, gauss, view }) {
    $('fpsStat').textContent = `${fps} FPS`;
    if (gauss != null) $('statGauss').textContent = `3DGS ${(gauss / 1000).toFixed(1)}k 点`;
    if (view != null) $('statView').textContent = view;
  }

  function setLoader(progress, step) {
    const bar = document.getElementById('loadBar');
    if (bar) bar.style.width = Math.round(progress * 100) + '%';
    if (step) document.getElementById('loadStep').textContent = step;
  }

  function finishLoading() {
    const el = document.getElementById('loader');
    el.classList.add('done');
    setTimeout(() => { el.style.display = 'none'; }, 900);
  }

  return {
    setActiveChannel, setProjectionState, setVideoSource, drawFeed, drawThumb, toast,
    setChannelProj, refreshProjState, setProjCount,
    setStats, setLoader, finishLoading, setReticle, feedWrap,
  };
}
