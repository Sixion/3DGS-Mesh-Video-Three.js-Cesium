/**
 * 监控相机通道配置 —— 相机位姿决定了「视频投到哪一面」。
 *
 * 坐标 ENU（x 东、y 上、z 南，米）。fovH 为水平视场角，
 * far 同时是视锥长度与投影的裁剪距离。
 */
export const CHANNEL_DEFS = [
  {
    id: 'cam-01', name: 'CAM-01 广场全景', short: 'CAM-01',
    sub: '东南立杆 · 8.6m · 全景', color: '#57e3cd',
    pos: [19.5, 8.4, 18], target: [-2, 4.2, -6], fovH: 62, far: 80,
    res: '1920×1080', codec: 'H.265', fps: 25,
  },
  {
    id: 'cam-02', name: 'CAM-02 牌楼正面', short: 'CAM-02',
    sub: '南广场 · 5.2m · 牌楼', color: '#ffb257',
    pos: [0.5, 5.2, 13.5], target: [0, 4.6, 27], fovH: 66, far: 50,
    res: '1920×1080', codec: 'H.265', fps: 25,
  },
  {
    id: 'cam-03', name: 'CAM-03 实景重建特写', short: 'CAM-03',
    sub: '3DGS 展区 · 2.6m · 近景', color: '#ff8aa8',
    pos: [-7.4, 2.1, 13.4], target: [-11.2, 1.5, 8], fovH: 50, far: 40,
    res: '2560×1440', codec: 'H.265', fps: 30,
  },
  {
    id: 'cam-04', name: 'CAM-04 楼阁北望', short: 'CAM-04',
    sub: '北城墙 · 8.8m · 长焦', color: '#7fb6ff',
    pos: [0, 8.8, -38], target: [0, 6.5, -8], fovH: 36, far: 100,
    res: '1920×1080', codec: 'H.264', fps: 25,
  },
];
