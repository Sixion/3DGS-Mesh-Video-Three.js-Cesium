/**
 * 场景配置 —— 换模型 / 换视频 / 换场地，只改这一个文件。
 *
 * 坐标一律为 ENU 局部坐标：x = 东、y = 上、z = 南，单位米，
 * 原点由下面的 origin（经纬度）确定，换算见 src/geo.js。
 */

export const SCENE = {
  /* ------------------------------------------------ 地理原点 */
  // 换场地就改这里（平遥古城）
  origin: { lon: 112.17553, lat: 37.20048, height: 0 },

  /* ------------------------------------------------ 影像底图（无高程） */
  // 只铺影像，不引入地形高程：地面仍是 y=0 的平面，三维物体落位不受影响。
  // 天地图影像为 CGCS2000 基准，与本项目的经纬度原点同一基准，
  // 不需要额外做坐标转换（与 WGS84 的差异在厘米级）。
  //
  // 申请 tk：https://console.tianditu.gov.cn （个人开发者即可，免费额度够用）
  // 填法优先级：地址栏 ?tk=xxx  >  localStorage['tdt-tk']  >  这里的 key
  imagery: {
    provider: 'tianditu', // 'tianditu' | 'url' | 'none'
    key: '',              // ← 把天地图 tk 填在这里（或地址栏加 ?tk=xxx 临时试）
    layer: 'img',         // img 卫星影像 / vec 矢量底图 / ter 地形晕渲
    scheme: 'w',          // 'w' = Web 墨卡托瓦片(_w，推荐) / 'c' = 经纬度瓦片(_c)
    annotation: true,     // 叠加中文注记（cia），关掉只剩纯影像
    maximumLevel: 18,
    // 影像调色（只作用于影像层，不影响注记）。
    // 天地图 img 在平遥一带的瓦片本身偏暗（灰蓝色调），不提亮会像阴天。
    tint: { brightness: 1.5, contrast: 1.1, saturation: 1.12, gamma: 1.0 },
    url: '',              // provider: 'url' 时用自定义瓦片模板，含 {z} {x} {y}
  },

  /* ------------------------------------------------ 视频源 */
  video: {
    // 投影默认画面；每一路都可以在界面里单独换成本地文件
    defaultSrc: './assets/video.mp4',
  },

  /* ------------------------------------------------ 3DGS 实景模型 */
  splats: {
    // 'spark' = @sparkjsdev/spark（推荐，质量高）
    // 'native' = 自研点精灵渲染器，只在 Spark 不可用时兜底
    renderer: 'spark',

    url: './assets/model.splat',
    // 落位与姿态（ENU，米）
    position: [-11.5, 0.04, 8],
    rotationY: 0,
    // 在点云自身尺寸之上再乘的缩放；界面「高斯点云尺度」滑杆是在此基础上再乘
    scale: 0.82,

    // Spark 起不来时，自研渲染器读的中间格式（可用 tools/convert_ply.mjs 生成）
    fallbackBin: './assets/gauss.bin',

    /**
     * 深度代理 —— 视频投影能贴在点云表面、而不是穿过去，靠的就是它。
     *   'auto'      从 .splat 抽样自动生成（推荐：与模型永远同源，不用额外配文件）
     *   '*.bin'     显式指定离线生成的深度代理（tools/convert_splat.mjs --depth 的产物）
     *   null        关闭（投影会穿进点云，一般不这么用）
     *
     * 注意 .bin 的布局是「分段」而非「逐点交错」：
     *   前 n×3 个 f32 是位置，紧接着 n 个 f32 是半径（每点 16 B）。
     * 与 SplatDepth.load 的解析口径一致，换生成脚本时别改成交错，否则整份数据错位。
     */
    depth: 'auto',
    // auto 模式的抽样步长：3 ≈ 每 3 个点取 1 个，体积为 .splat 的 1/3
    depthStride: 3,
  },

  /* ------------------------------------------------ 外部 Mesh（可多个） */
  // 每个模型都会自动按 targetHeight 归一化（缩放到该高度、底部落地、水平居中），
  // 所以换模型不用手调 scale / position.y。加模型 = 往数组里再加一项。
  meshes: [
    {
      id: 'screen-wall',
      url: './assets/mesh/demo.glb',
      targetHeight: 3.2,        // 归一化后的高度（米）；<=0 保持原尺寸
      position: [-4.0, 0, 2],   // 落点（ENU：x 东、y 上、z 南）
      rotationY: 0,             // 绕竖直轴转向（弧度）
      enabled: true,            // 默认是否显示（界面「外部模型」开关可整体切换）
    },
    // {
    //   id: 'pavilion',
    //   url: './assets/mesh/pavilion.glb',
    //   targetHeight: 8,
    //   position: [12, 0, -6],
    //   rotationY: 0.4,
    // },
  ],

  /* ------------------------------------------------ 示例古树（程序化点云） */
  tree: {
    count: 26000,
    seed: 9,
    position: [-15.5, 0, -3],
    scale: 1,
  },
};
