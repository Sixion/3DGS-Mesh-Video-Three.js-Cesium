/**
 * 影像底图回归探针（无高程底图）。
 *
 * 两个场景各跑一次：
 *   1) 不带 tk  —— 应优雅降级：不加图层、开关置灰、页面无 JS 报错
 *   2) 带 ?tk=  —— 应真的发出天地图 WMTS 请求（key 是假的，瓦片会 418，
 *                  但要验的是 URL 拼装：subdomain / img_w / LAYER / TILEMATRIX...）
 *
 * 用法：node tools/imageryprobe.mjs [baseUrl]
 */
import puppeteer from 'puppeteer-core';

const base = process.argv[2] || 'http://127.0.0.1:8899/index.html';
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

async function run(query, label, expectTiles) {
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--enable-webgl', '--ignore-gpu-blocklist', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required'],
    defaultViewport: { width: 1600, height: 900, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  const tdt = [];
  const errs = [];
  page.on('request', (r) => {
    if (r.url().includes('tianditu.gov.cn')) tdt.push(r.url());
  });
  page.on('pageerror', (e) => errs.push(e.message));

  await page.goto(base + query, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__demo !== undefined', { timeout: 120000 });
  // 瓦片是逐级祖先请求的：假 key 下每级都 418，会拖慢后续层级，
  // 所以这里轮询等首个请求出现，而不是固定 sleep。
  const t0 = Date.now();
  while (expectTiles && tdt.length === 0 && Date.now() - t0 < 12000) {
    await new Promise((r) => setTimeout(r, 300));
  }
  await new Promise((r) => setTimeout(r, 800));

  const state = await page.evaluate(() => {
    const el = document.getElementById('tg-basemap');
    return {
      ok: __demo.imagery.ok,
      reason: __demo.imagery.reason,
      source: __demo.imagery.source,
      layers: __demo.imagery.layers.length,
      globeLayers: __demo.viewer.imageryLayers.length,
      checkboxChecked: el.checked,
      checkboxDisabled: el.disabled,
      creditShown: !document.getElementById('basemapCredit').hidden,
    };
  });

  console.log(`\n=== ${label} ===`);
  console.log(JSON.stringify(state, null, 2));
  console.log('天地图请求数:', tdt.length);
  if (tdt[0]) console.log('首个请求:', decodeURIComponent(tdt[0]).slice(0, 200));
  console.log('JS 报错:', errs.length ? errs : '无');

  return { state, tdt, errs, page, browser };
}

const a = await run('', '1) 无 tk（应降级）', false);
const b = await run('?tk=FAKE-TK-FOR-URL-CHECK', '2) 假 tk（验 URL 拼装）', true);

// 无 tk 时不应该有任何天地图请求；有 tk 时应该出现 img 与 cia 两种图层
console.log('\n=== 判定 ===');
console.log('无 tk 不发请求:', a.tdt.length === 0 ? '通过' : `失败(${a.tdt.length})`);
console.log('无 tk 不加图层:', a.state.layers === 0 ? '通过' : `失败(${a.state.layers})`);
console.log('无 tk 无 JS 报错:', a.errs.length === 0 ? '通过' : '失败');
console.log('有 tk 加 2 层:', b.state.layers === 2 ? '通过' : `失败(${b.state.layers})`);
const first = b.tdt[0] || '';
console.log('有 tk 真发瓦片请求:', b.tdt.length > 0 ? `通过(${b.tdt.length} 个)` : '失败');
console.log('WMTS 参数齐备:',
  /\/img_w\/wmts/.test(first) && /LAYER=img/.test(first) && /TILEMATRIX=\d+/.test(first) &&
  /TILEROW=\d+/.test(first) && /TILECOL=\d+/.test(first) && /tk=FAKE/.test(first) ? '通过' : '待查');

await a.browser.close();
await b.browser.close();
