/**
 * 影像底图（不含高程）
 *
 * 只往 viewer.imageryLayers 里加影像，不换 terrainProvider：
 * globe 仍是椭球面，三维物体继续落在 y=0 的平面上，插件的深度/遮挡链路
 * 完全不受影响。缺 key 时返回 ok:false，调用方可以让场景保持纯色地面。
 *
 * 天地图影像为 CGCS2000，与项目经纬度原点同一基准，无需坐标转换
 * （与 WGS84 的椭球差异在厘米级）。
 */
const Cesium = window.Cesium;

export function applyImagery(viewer, cfg = {}) {
  const info = { ok: false, reason: '', layers: [], source: '' };
  const kind = cfg.provider || 'none';
  if (kind === 'none') {
    info.reason = '配置为 none';
    return info;
  }

  const key = kind === 'tianditu' ? readTiandituKey(cfg.key) : '';
  if (kind === 'tianditu' && !key) {
    info.reason = '缺少天地图 tk';
    return info;
  }

  const scheme = cfg.scheme === 'c' ? 'c' : 'w';
  const tilingScheme =
    scheme === 'c' ? new Cesium.GeographicTilingScheme() : new Cesium.WebMercatorTilingScheme();

  /** 天地图 WMTS：同一套参数，换图层名（img 影像 / cia 注记）即可 */
  const tdt = (name) =>
    `https://t{s}.tianditu.gov.cn/${name}_${scheme}/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0` +
    `&LAYER=${name}&STYLE=default&TILEMATRIXSET=${scheme}&FORMAT=tiles` +
    `&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${encodeURIComponent(key)}`;

  const opts = (url) => ({
    url,
    subdomains: ['0', '1', '2', '3', '4', '5', '6', '7'],
    tilingScheme,
    // 天地图瓦片从第 1 级开始，第 0 级请求会 400，直接跳过
    minimumLevel: 1,
    maximumLevel: cfg.maximumLevel || 18,
    credit: new Cesium.Credit('影像 © 天地图', false),
  });

  try {
    if (kind === 'tianditu') {
      const layer = cfg.layer || 'img';
      const img = viewer.imageryLayers.addImageryProvider(new Cesium.UrlTemplateImageryProvider(opts(tdt(layer))));
      // 瓦片本身偏暗时靠图层调色补偿，注记层不参与，免得过曝
      const t = cfg.tint || {};
      if (typeof t.brightness === 'number') img.brightness = t.brightness;
      if (typeof t.contrast === 'number') img.contrast = t.contrast;
      if (typeof t.saturation === 'number') img.saturation = t.saturation;
      if (typeof t.gamma === 'number') img.gamma = t.gamma;
      info.layers.push(img);
      if (cfg.annotation) {
        info.layers.push(viewer.imageryLayers.addImageryProvider(new Cesium.UrlTemplateImageryProvider(opts(tdt('cia')))));
      }
      info.source = `天地图 ${layer}${cfg.annotation ? '+注记' : ''}（CGCS2000）`;
    } else if (kind === 'url' && cfg.url) {
      info.layers.push(viewer.imageryLayers.addImageryProvider(new Cesium.UrlTemplateImageryProvider(opts(cfg.url))));
      info.source = '自定义瓦片';
    } else {
      info.reason = kind === 'url' ? '未配置瓦片地址' : `未知 provider: ${kind}`;
      return info;
    }
  } catch (err) {
    info.reason = err && err.message ? err.message : String(err);
    return info;
  }

  info.ok = info.layers.length > 0;
  return info;
}

/** 天地图 tk：地址栏 ?tk= > localStorage > 配置文件 */
function readTiandituKey(fallback) {
  try {
    const q = new URLSearchParams(window.location.search).get('tk');
    if (q && q.trim()) return q.trim();
    const ls = window.localStorage.getItem('tdt-tk');
    if (ls && ls.trim()) return ls.trim();
  } catch (e) {
    /* 隐私模式下 localStorage 可能不可用，忽略 */
  }
  return (fallback || '').trim();
}
