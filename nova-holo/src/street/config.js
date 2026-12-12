// 3D 街道 · 配置
// 单位：米。所有素材放在 ASSET_DIR 下；文件不存在时自动用占位（彩色方块 / 程序生成的暖色房间）。

export const ASSET_DIR = './assets/street/';

export const FLOOR_H = 3;            // 每层层高
export const DEPTH_RATIO = 0.6;      // 楼进深 = 楼宽 × 0.6

// 楼：从左到右。
//   facade   立面图文件名；楼高 = floors × 3 米，楼宽 = 楼高 × 图片宽高比（不拉伸）
//   floors   总层数（含一楼店铺）  units  每层户数
//   color    立面图没到时的占位色
//   grid     户网格在立面图上的范围，全部是占立面图宽 / 高的比例（0~1）：
//              left/right 左右边距（占图宽），top/bottom 上下边距（占图高），
//              offsetX/offsetY 整体偏移（占图宽 / 图高，正数 = 向右 / 向上）
//            网格内按 floors 等分楼层、按 units 等分户。
//   window   窗户在单户格子里的位置和大小，比例都是相对单户格子：
//              w 窗宽比例，h 窗高比例，bottom 窗底距格子底边的距离比例；窗户左右居中
//   floorWindows  按楼层单独设窗高和窗底距离（比例同 window），键是楼层号（从 2 开始）；
//            没写的楼层、没写的项用 window 里的默认值。例：floorWindows: { 4: { h: 0.88, bottom: 0.1 } }
//   frame    窗框粗细（米），不设用 INTERIOR.frame
//   awningY  一楼雨棚贴墙处离地高度（米），不设（null）则放在一楼格子顶边往下 0.25 米
//   rooms    指定某户用哪张房间图：键 '楼层-户号'（楼层从 2 开始，户号从左数 1 开始），
//            值 = 房间图序号（1~8），或 { room: 序号, flip: true/false }
//            例：rooms: { '3-2': 5, '2-1': { room: 2, flip: true } }
export const BUILDINGS = [
  { name: '红砖',       facade: 'facade_1.png', floors: 4, units: 4, color: '#9b4b3b',
    grid: { left: 0.0141, right: 0.0136, top: 0.0686, bottom: 0, offsetX: 0, offsetY: 0 },
    window: { w: 0.768, h: 0.7765, bottom: 0.1086 },
    floorWindows: { 4: { h: 0.884, bottom: 0.1086 } },  // 原图四楼窗比下面高：354px / 每层 400.5px
    frame: 0.08,
    awningY: 2.28,   // 招牌下沿（原图店铺玻璃上沿）
    rooms: {} },
  { name: '浅米色瓷砖', facade: 'facade_2.png', floors: 3, units: 2, color: '#d6c6a5',
    grid: { left: 0, right: 0, top: 0, bottom: 0, offsetX: 0, offsetY: 0 },
    window: { w: 0.5, h: 0.6, bottom: 0.12 },
    floorWindows: {},
    frame: 0.05,
    awningY: null,
    rooms: {} },
  { name: '清水混凝土', facade: 'facade_3.png', floors: 5, units: 3, color: '#a4a39f',
    grid: { left: 0, right: 0, top: 0, bottom: 0, offsetX: 0, offsetY: 0 },
    window: { w: 0.5, h: 0.6, bottom: 0.12 },
    floorWindows: {},
    frame: 0.05,
    awningY: null,
    rooms: {} },
  { name: '白色瓷砖',   facade: 'facade_4.png', floors: 4, units: 3, color: '#e6e5df',
    grid: { left: 0, right: 0, top: 0, bottom: 0, offsetX: 0, offsetY: 0 },
    window: { w: 0.5, h: 0.6, bottom: 0.12 },
    floorWindows: {},
    frame: 0.05,
    awningY: null,
    rooms: {} },
  { name: '深色木',     facade: 'facade_5.png', floors: 3, units: 2, color: '#5b4333',
    grid: { left: 0, right: 0, top: 0, bottom: 0, offsetX: 0, offsetY: 0 },
    window: { w: 0.5, h: 0.6, bottom: 0.12 },
    floorWindows: {},
    frame: 0.05,
    awningY: null,
    rooms: {} },
  { name: '暖灰色瓷砖', facade: 'facade_6.png', floors: 4, units: 3, color: '#9b938a',
    grid: { left: 0, right: 0, top: 0, bottom: 0, offsetX: 0, offsetY: 0 },
    window: { w: 0.5, h: 0.6, bottom: 0.12 },
    floorWindows: {},
    frame: 0.05,
    awningY: null,
    rooms: {} },
];

// 立面图没到时，占位楼宽 = 每层户数 × 3.4 + 1.4 米（图到了以后按图片比例重算）
export const PLACEHOLDER_UNIT_W = 3.4;
export const PLACEHOLDER_EXTRA_W = 1.4;

// 室内映射
export const INTERIOR = {
  rooms: ['room_1.png', 'room_2.png', 'room_3.png', 'room_4.png',
          'room_5.png', 'room_6.png', 'room_7.png', 'room_8.png'],
  depth: 3,          // 房间进深（米）
  backWall: 0.52,    // 默认：后墙在房间图里占图宽 / 图高的比例（宽高相同）
  // 按房间图单独设后墙比例（宽、高分开），键是房间图序号（1~8）；没写的用 backWall
  roomBackWall: { 1: { w: 0.53, h: 0.49 } },
  seed: 20261212,    // 随机分配房间图的种子：固定不变 → 刷新后分配不变
  tile: 512,         // 房间图在共用纹理里的边长（像素）
  brightness: 1.12,  // 暖光内透：整体提亮
  reflection: 0.14,  // 玻璃反光强度（上浅下透明）
  frame: 0.05,       // 默认窗框粗细（米），每栋楼可用 frame 单独设
};

// 阳台（二楼及以上每户）
export const BALCONY = {
  widthRatio: 0.8,   // 占单户宽度
  depth: 0.9,        // 外凸
  thick: 0.12,       // 板厚
  railH: 1.0,        // 栏杆高
  barGap: 0.12,      // 竖条间距
  shadowH: 0.6,      // 板下墙面阴影条高度
  shadowAlpha: 0.45,
};

// 一楼雨棚
export const AWNING = { widthRatio: 0.85, depth: 1.2, tilt: 12, color: '#2a2b31' };

// 屋顶
export const ROOF = { color: '#3a3c41', railH: 0.9, postGap: 1.2 };

// 地面：楼前人行道，再往前是马路（z 从楼正面 0 往镜头方向）
export const GROUND = { sidewalk: 4, sidewalkColor: '#b8b8b5', road: 40, roadColor: '#323439', extra: 60 };

// 镜头：透视相机，往下看 pitch 度。
// height 是相机离地高度，distance 是相机到楼正面的水平距离。
// 注意：视野角 35°、下俯 15° 时，画面上沿只比水平线高 2.5°，相机要高过屋顶才能看到屋顶那一窄条，
// 所以默认高度设在最高的楼（15 米）之上；改成 7.5（约三楼）则屋顶和四层以上会出画。
export const CAMERA = { fov: 35, pitch: 15, height: 17, distance: 34 };

// 滑动
export const SWIPE = { friction: 3.5 };

// 远景
export const SKYLINE = { file: 'skyline_tokyo.png', distance: 320 };
export const SKY = { top: '#0d1640', bottom: '#3b4a8c' };
