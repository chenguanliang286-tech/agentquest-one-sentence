// 家园 · 星屑街区：等距 2:1 街区场景（独立模块，不改抽卡 / 卡牌 / 其他页面）
// 地面全部由代码画（沥青、车道线、斑马线、路缘石、人行道方砖、广场人字纹、地块）；
// 建筑和道具是 scripts/build-town.py 去白底、调色后的素材；远景天际线 0.3 倍视差；
// 单指拖动、双指 / 滚轮缩放；点建筑弹信息面板，点空地块弹「抽卡解锁」。

const ASSET = new URL('../../assets/town/cut/', import.meta.url).href;

// ---------- 网格 ----------
const TW = 128, TH = 64, HX = TW / 2, HY = TH / 2;
const NB = 18;                      // 街区本身 18 × 18 格（地块、道路、广场都在这里面；镜头边界按它算）
const N = 24;                       // 地面往镜头这一侧（i、j 大的两条边）多铺 6 格，再渐隐进雾里：拖到最下面也不露空
const P = (i, j) => ({ x: (i - j) * HX, y: (i + j) * HY });
const toGrid = (x, y) => ({ i: (x / HX + y / HY) / 2, j: (y / HY - x / HX) / 2 });
const isRoad = (i, j) => i === 7 || i === 8 || j === 7 || j === 8;
const isWalk = (i, j) => !isRoad(i, j) && (i === 6 || i === 9 || j === 6 || j === 9);
const isPlaza = (i, j) => !isRoad(i, j) && !isWalk(i, j) && i >= 10 && j >= 10;

// ---------- 店铺与地块 ----------
const SHOPS = {
  concrete_cafe: { name: '灰泥咖啡', kind: '咖啡店', floors: 6, res: ['Mochi', 'Nebula'] },
  cake_tower: { name: '星屑蛋糕', kind: '蛋糕店', floors: 5, res: ['Helios'] },
  dessert: { name: '云朵甜品', kind: '甜品店', floors: 4, res: ['Cloudy', 'Sprout'] },
  conbini_tower: { name: 'ほしマート 站前店', kind: '便利店', floors: 4, res: ['Voxel'] },
  bookshop: { name: '砖巷书房', kind: '书店', floors: 4, res: ['Amethyst', 'Saturn'] },
  whitetile_flower: { name: '白瓷花房', kind: '花店', floors: 4, res: ['Ripple'] },
  flower: { name: '小满花坊', kind: '花店', floors: 4, res: ['Prismix'] },
  conbini: { name: 'ほしマート', kind: '便利店', floors: 1, res: ['Blaze'] },
};
// 2×2 地块。hidden = 被前排的楼挡住大半（白瓷砖楼、花店后面），不画也不能点，只当普通街区地面
// 2×2 地块。高的放后排（i+j 小），1 层便利店在路口最前；三栋同款 4 层楼分在三个街区，互不相邻
// 地图最后两条边会渐隐进雾里，所以地块离开那两条边至少两格
const LOTS = [
  { i: 4, j: 2, b: 'concrete_cafe' }, { i: 2, j: 4, b: 'cake_tower' }, { i: 4, j: 4, b: 'dessert' },
  { i: 10, j: 2, b: 'conbini_tower' }, { i: 10, j: 4, b: 'bookshop' }, { i: 12, j: 2 }, { i: 12, j: 4 },
  { i: 2, j: 10, hidden: true }, { i: 4, j: 10, b: 'whitetile_flower' }, { i: 4, j: 12, hidden: true }, { i: 2, j: 12, hidden: true },
  { i: 4, j: 14, b: 'flower' },
  { i: 10, j: 10, b: 'conbini' },
];
const FOUNTAIN_AT = { i: 13.3, j: 13.3 };   // 喷泉池的圆心（落地中心）

// 道具尺寸（世界单位，宽）
const PROP_W = { tree: 104, lamp: 34, vending: 40, bikes: 96, fountain: 210 };

// ---------- 2.5D 纵深参数 ----------
// 每层的视差倍数（拖动时相对地面的速度）和缩放跟随度（1 = 和地面一样缩放）
const LAYERS = {
  sky: { k: 0.3, z: 0.35 },
  fog: { k: 0.45, z: 0.5 },
  bg: { k: 0.6, z: 0.65 },
};
const LEAN_PER_FLOOR = 0.0075;  // 道具顶比底多偏移：每「层」0.75%（只用于道具；楼的图片不做任何倾斜变形）
const PROP_FLOORS = { tree: 1.4, lamp: 1.4, vending: 0.6, bikes: 0.3, fountain: 0.4 }; // 道具按「相当于几层楼高」算
const POP_ZOOM = 0.035;         // 楼和道具比地面多放大的指数：放大一倍约多 2.5%

// 行道树和路灯沿人行道靠路缘交替摆
function streetProps() {
  const out = [];
  const lines = [
    // i = 10.6 / 11.8 / 16.3：这几棵树和灯挪开，让出 (12,4) 地块正前方，不压在地块上
    { fixed: 'j', side: -1, along: [1.5, 3.5, 10.6, 11.8, 16.3], first: 0 },
    // 楼后面的人行道：底座被前面的楼挡住、上半截又从楼顶冒出来的道具（看起来像立在楼顶上），挪到底座看得见的位置
    //   白瓷砖楼后的路灯 i 1.5 → 5.3（路口那头）；书店后的路灯 j 1.5 → 5.0；便利店后的树 j 11.5 → 12.4
    { fixed: 'j', side: +1, along: [5.3, 3.5, 11.5, 13.5, 15.5], first: 1 },
    { fixed: 'i', side: -1, along: [5.0, 3.5, 11.5, 13.5, 15.5], first: 1 },
    { fixed: 'i', side: +1, along: [1.5, 3.5, 12.4, 13.5, 15.5], first: 0 },
  ];
  // 坐标是道具的落地中心：树池（半边约 0.2 格）整个落在人行道上、离路缘石留一点缝；灯杆贴着路缘
  const V = { tree: { '-1': 6.72, '1': 9.28 }, lamp: { '-1': 6.82, '1': 9.18 } };
  for (const L of lines) L.along.forEach((a, k) => {
    const kind = (k + L.first) % 2 ? 'lamp' : 'tree', v = V[kind][L.side];
    out.push(L.fixed === 'j' ? { kind, i: a, j: v } : { kind, i: v, j: a });
  });
  out.push({ kind: 'bikes', i: 12.4, j: 10.45 });              // 便利店右墙外的自行车架
  out.push({ kind: 'vending', i: 6.05, j: 10.3, flip: true });  // 背面贴着白瓷砖楼的右墙（墙在 i = 5.92）
  return out;
}

// ---------- 小工具 ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const loadImg = (src) => new Promise((res, rej) => { const im = new Image(); im.decoding = 'async'; im.onload = () => res(im); im.onerror = () => rej(new Error('load ' + src)); im.src = src; });

// ---------- 主流程 ----------
const $town = document.getElementById('town');
const $world = $town.querySelector('.tw-world');
const $sky = $town.querySelector('.tw-sky');
const $skyImg = $town.querySelector('.tw-skyline');
// 远景层（天际线 → 雾带 → 背景楼 → 地面），插在街区前面的 DOM 顺序里
const $fog = Object.assign(document.createElement('div'), { className: 'tw-fogband' });
const $bg = Object.assign(document.createElement('div'), { className: 'tw-bgcity' });
$town.insertBefore($fog, $world); $town.insertBefore($bg, $world);
const $panel = document.querySelector('.tw-panel');
const $loading = document.querySelector('.tw-loading');

let META, IMG = {};
const objs = [];          // 所有立体物件（建筑 + 道具），排好前后
const blds = [];          // 可点的建筑

async function boot() {
  META = await (await fetch(ASSET + 'town-meta.json')).json();
  const names = ['stone', ...Object.keys(SHOPS), 'tree', 'lamp', 'fountain', 'bikes', 'vending', 'skyline'];
  const jobs = names.map((n) => loadImg(ASSET + n + (n === 'stone' ? '.jpg' : '.webp')).then((im) => (IMG[n] = im)));
  for (const n of Object.keys(SHOPS)) if (META[n]?.lit) jobs.push(loadImg(ASSET + n + '.lit.webp').then((im) => (IMG[n + '.lit'] = im)));
  await Promise.all(jobs);

  const sk = META.skyline;
  document.documentElement.style.setProperty('--fog', `rgb(${sk.fog.join(',')})`);
  document.documentElement.style.setProperty('--sky-top', `rgb(${sk.top.join(',')})`);
  $skyImg.src = IMG.skyline.src;

  const props = streetProps();
  drawBackCity();
  drawGround(props);
  placeBuildings();
  placeProps(props);
  sortAndMount();
  startFountain();
  setupView();
  bindInput();
  $loading.classList.add('done');
}

// =====================================================================
// 地面（一张预渲染的画布，坐标系 = 世界单位 × R）
// =====================================================================
// 地面画布：只覆盖镜头可能看到的范围（菱形往前延伸的部分在左右两侧会超出镜头边界，裁掉，画布不比原来大）
const GX0 = -1104, GW = 2208, GH = 1264;        // 世界里地面画布的矩形（x: GX0..GX0+GW，y: 0..GH）
const FOG_SKIRT = [40, 290];                     // 雾裙从这个世界 y 开始变浓，到这里完全是雾
function drawGround(props) {
  const dpr = window.devicePixelRatio || 1;
  const R = dpr >= 2 ? 1.5 : 1.2;
  const cv = document.createElement('canvas');
  cv.className = 'tw-ground';
  cv.width = Math.round(GW * R); cv.height = Math.round(GH * R);
  cv.style.cssText = `left:${GX0}px;top:0;width:${GW}px;height:${GH}px`;
  const g = cv.getContext('2d');
  const grid = () => g.setTransform(HX * R, HY * R, -HX * R, HY * R, -GX0 * R, 0); // (i,j) → 画布
  const world = () => g.setTransform(R, 0, 0, R, -GX0 * R, 0);                    // 世界 → 画布

  // 石材贴图（stone.png 缩小版），按网格铺在地面平面上
  const stone = g.createPattern(IMG.stone, 'repeat');
  stone.setTransform(new DOMMatrix().scale(1 / 256));
  // 沥青：深灰蓝 + 颗粒噪点
  const asphalt = g.createPattern(noiseTile(), 'repeat');
  asphalt.setTransform(new DOMMatrix().scale(1 / 110));

  const tilePath = (pred) => { g.beginPath(); for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (pred(i, j)) g.rect(i, j, 1, 1); };
  const paint = (pathFn, fill, mult, over) => {
    g.save(); pathFn(); g.clip();
    g.fillStyle = fill; g.fillRect(0, 0, N, N);
    if (mult) { g.globalCompositeOperation = 'multiply'; g.fillStyle = mult; g.fillRect(0, 0, N, N); }
    if (over) { g.globalCompositeOperation = 'source-over'; g.fillStyle = over; g.fillRect(0, 0, N, N); }
    g.restore();
  };
  const lines = (pathFn, step, color, w, x0 = 0, y0 = 0) => {
    g.save(); pathFn(); g.clip();
    g.beginPath();
    for (let k = x0; k <= N; k += step) { g.moveTo(k, 0); g.lineTo(k, N); }
    for (let k = y0; k <= N; k += step) { g.moveTo(0, k); g.lineTo(N, k); }
    g.strokeStyle = color; g.lineWidth = w; g.stroke();
    g.restore();
  };
  let seed = 20241;
  const sr = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // 每块砖亮度略有差异：给每个小格子叠一层很淡的亮 / 暗
  const cellVary = (pathFn, step, amt) => {
    g.save(); pathFn(); g.clip();
    for (let a = 0; a < N; a += step) for (let b = 0; b < N; b += step) {
      const v = sr() - 0.5;
      g.fillStyle = v > 0 ? `rgba(255,244,228,${(v * amt).toFixed(3)})` : `rgba(26,20,30,${(-v * amt * 1.3).toFixed(3)})`;
      g.fillRect(a, b, step, step);
    }
    g.restore();
  };
  grid();

  // 1) 街区内部的铺地（大块石板，稍深）
  const block = () => tilePath((i, j) => !isRoad(i, j) && !isWalk(i, j) && !isPlaza(i, j));
  paint(block, stone, 'rgb(150,144,138)');
  cellVary(block, 1, 0.12);
  lines(block, 1, 'rgba(30,26,24,.26)', 0.016);

  // 2) 人行道：石材调暗、偏暖，方砖缝
  const walk = () => tilePath(isWalk);
  paint(walk, stone, 'rgb(178,163,146)');
  cellVary(walk, 0.5, 0.16);
  lines(walk, 0.5, 'rgba(22,17,16,.40)', 0.016);            // 砖缝里的深色（积了点灰）
  lines(walk, 0.5, 'rgba(255,240,220,.07)', 0.01, 0.02, 0.02);

  // 3) 小广场：暖米色带淡粉，人字纹
  const plaza = () => tilePath(isPlaza);
  paint(plaza, stone, 'rgb(236,212,198)', 'rgba(255,196,186,.10)');
  herringbone(g, plaza, sr);

  // 4) 车道：沥青
  const road = () => tilePath(isRoad);
  paint(road, asphalt, null);
  // 车轮磨出来的浅色带（很淡）
  g.save(); road(); g.clip();
  g.fillStyle = 'rgba(255,255,255,.025)';
  for (const c of [7.3, 7.7, 8.3, 8.7]) { g.fillRect(0, c - 0.08, N, 0.16); g.fillRect(c - 0.08, 0, 0.16, N); }
  // 修补痕迹：深浅不一的补丁块，边缘略不规则，外面一圈细的接缝
  for (let k = 0; k < 35; k++) {
    const along = sr() * N, lane = 7 + 0.15 + sr() * 1.5, horiz = sr() < 0.5;
    const L = 0.25 + sr() * 0.9, Wd = 0.18 + sr() * 0.45;
    const q = [[0, 0], [L, 0], [L, Wd], [0, Wd]].map(([u, v]) => [u + (sr() - 0.5) * 0.06, v + (sr() - 0.5) * 0.06]);
    const pts = q.map(([u, v]) => horiz ? [along + u, lane + v - Wd / 2] : [lane + v - Wd / 2, along + u]);
    g.beginPath(); pts.forEach(([x, y], n) => n ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath();
    const dark = sr() < 0.65;
    g.fillStyle = dark ? `rgba(14,16,26,${0.18 + sr() * 0.16})` : `rgba(150,158,176,${0.05 + sr() * 0.06})`;
    g.fill();
    g.strokeStyle = 'rgba(10,12,18,.35)'; g.lineWidth = 0.012; g.stroke();
  }
  // 湿润感：大片很淡的冷色反光斑
  for (let k = 0; k < 53; k++) {
    const horiz = sr() < 0.5, along = sr() * N, lane = 7.1 + sr() * 1.8;
    const [ci, cj] = horiz ? [along, lane] : [lane, along];
    const rg = g.createRadialGradient(ci, cj, 0, ci, cj, 0.3 + sr() * 0.5);
    rg.addColorStop(0, `rgba(150,170,214,${(0.04 + sr() * 0.05).toFixed(3)})`); rg.addColorStop(1, 'rgba(150,170,214,0)');
    g.fillStyle = rg; g.fillRect(ci - 1, cj - 1, 2, 2);
  }
  g.restore();

  // 5) 车道线、斑马线
  const paintW = 'rgba(232,236,240,.86)';
  g.fillStyle = paintW;
  const marks = [];
  { const fr = g.fillRect.bind(g); g.fillRect = (x, y, w, h) => { marks.push([x, y, w, h]); fr(x, y, w, h); }; }
  const outside = (a) => a < 5.95 || a > 10.05;
  for (let a = 0; a < N; a += 0.62) {           // 中间虚线
    if (outside(a) && outside(a + 0.34)) { g.fillRect(a, 7.975, 0.34, 0.05); g.fillRect(7.975, a, 0.05, 0.34); }
  }
  for (const [a0, a1] of [[0, 5.95], [10.05, N]]) { // 两侧边线
    g.fillRect(a0, 7.1, a1 - a0, 0.035); g.fillRect(a0, 8.865, a1 - a0, 0.035);
    g.fillRect(7.1, a0, 0.035, a1 - a0); g.fillRect(8.865, a0, 0.035, a1 - a0);
  }
  for (const a of [6.12, 9.12]) {               // 四个路口的斑马线
    for (let k = 7.12; k < 8.86; k += 0.2) { g.fillRect(a, k, 0.76, 0.1); g.fillRect(k, a, 0.1, 0.76); }
  }
  for (const [a, w] of [[5.9, 0.05], [10.05, 0.05]]) { // 停止线（只画进入路口的那半边）
    g.fillRect(a, 7.12, w, 0.86); g.fillRect(8.02, a, 0.86, w);
  }
  delete g.fillRect;
  // 车道线磨损：只在线上撒沥青色的细点和细长的擦痕，线不再是完美的纯色
  g.save(); g.beginPath(); for (const [x, y, w, h] of marks) g.rect(x, y, w, h); g.clip();
  for (const [x, y, w, h] of marks) {
    const n = Math.ceil(w * h * 300);
    for (let k = 0; k < n; k++) {
      const a = 0.3 + sr() * 0.45, sz = 0.005 + sr() * 0.014;
      g.fillStyle = `rgba(52,58,74,${a.toFixed(2)})`;
      g.fillRect(x + sr() * w, y + sr() * h, sz * (w > h ? 2.2 : 1), sz * (h > w ? 2.2 : 1));
    }
    if (sr() < 0.4) { g.fillStyle = 'rgba(52,58,74,.16)'; g.fillRect(x + sr() * w * 0.6, y, w * (0.15 + sr() * 0.25), h); }   // 车轮压过的一段颜色发灰
  }
  g.restore();

  // 6) 路缘石：顶面一条浅色石条；朝向镜头的那一侧画出立面
  const curb = (fixed, v, a0, a1, side) => {
    grid();
    g.fillStyle = 'rgb(196,190,182)';
    const t = 0.075;
    if (fixed === 'j') g.fillRect(a0, side < 0 ? v - t : v, a1 - a0, t); else g.fillRect(side < 0 ? v - t : v, a0, t, a1 - a0);
    if (side < 0) { // 人行道在小坐标一侧 → 立面朝 +i / +j，看得见
      const A = fixed === 'j' ? P(a0, v) : P(v, a0), B = fixed === 'j' ? P(a1, v) : P(v, a1);
      world(); g.beginPath(); g.moveTo(A.x, A.y); g.lineTo(B.x, B.y); g.lineTo(B.x, B.y + 4); g.lineTo(A.x, A.y + 4); g.closePath();
      g.fillStyle = 'rgb(112,112,118)'; g.fill();
      g.beginPath(); g.moveTo(A.x, A.y + 4); g.lineTo(B.x, B.y + 4); g.strokeStyle = 'rgba(10,12,20,.35)'; g.lineWidth = 2; g.stroke();
      g.beginPath(); g.moveTo(A.x, A.y + 0.4); g.lineTo(B.x, B.y + 0.4); g.strokeStyle = 'rgba(255,250,240,.62)'; g.lineWidth = 0.8; g.stroke();   // 棱上的细高光
    } else {        // 背向镜头：路面上只留一道很细的阴影
      grid(); g.fillStyle = 'rgba(10,12,20,.28)';
      if (fixed === 'j') g.fillRect(a0, v - 0.11, a1 - a0, 0.035); else g.fillRect(v - 0.11, a0, 0.035, a1 - a0);
      g.fillStyle = 'rgba(255,250,240,.5)';                                                                 // 路缘石外棱的细高光
      if (fixed === 'j') g.fillRect(a0, v, a1 - a0, 0.009); else g.fillRect(v, a0, 0.009, a1 - a0);
    }
  };
  for (const [a0, a1] of [[0, 7], [9, N]]) {
    curb('j', 7, a0, a1, -1); curb('i', 7, a0, a1, -1);
    curb('j', 9, a0, a1, +1); curb('i', 9, a0, a1, +1);
  }
  grid();

  // 7) 地块：已解锁的画地基和接地阴影；未解锁的画成空地 + 淡淡的「可解锁」
  for (const lot of LOTS) {
    if (!lot.b && !lot.hidden) {
      const path = () => { g.beginPath(); g.rect(lot.i + 0.08, lot.j + 0.08, 1.84, 1.84); };
      paint(path, asphalt, 'rgb(190,176,160)', 'rgba(70,60,52,.25)');
      g.save();
      g.setLineDash([0.12, 0.09]); g.lineWidth = 0.035; g.strokeStyle = 'rgba(255,238,214,.42)';
      g.strokeRect(lot.i + 0.18, lot.j + 0.18, 1.64, 1.64);
      g.restore();
      // 地上的字：跟着地面一起等距投影
      g.save();
      g.translate(lot.i + 1, lot.j + 1); g.scale(0.01, 0.01);
      g.fillStyle = 'rgba(255,240,222,.42)'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '300 64px system-ui, sans-serif'; g.fillText('+', 0, -26);
      g.font = '600 26px "PingFang SC","Noto Sans CJK SC",system-ui,sans-serif'; g.fillText('可解锁', 0, 30);
      g.restore();
    }
  }

  // 8) 楼和道具的投影 + 接触阴影；9) 地面灯光（路灯、橱窗、售货机）——都预先画进这张地面画布，运行时零开销
  // 蓝调时刻：整张地面先压一层蓝紫（暗部偏冷），之后的灯光是暖的，冷暖对比拉开
  grid(); g.save(); g.globalCompositeOperation = 'multiply'; g.fillStyle = 'rgb(216,212,240)'; g.fillRect(0, 0, N, N); g.restore();
  world();
  drawShadows(g, R, props);
  drawGroundLights(g, R, props);

  // 10) 地图边缘渐隐成透明：后面是雾带和背景楼（远处两条边），前面是雾色底。
  //    不再用雾色盖边——那样菱形最上面的角会以「一块颜色」凸出来
  grid();
  g.save(); g.globalCompositeOperation = 'destination-out';
  const fade = (x0, y0, x1, y1) => {
    const lg = g.createLinearGradient(x0, y0, x1, y1);
    lg.addColorStop(0, 'rgba(0,0,0,1)'); lg.addColorStop(0.5, 'rgba(0,0,0,.6)'); lg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = lg; g.fillRect(-1, -1, N + 2, N + 2);   // 比菱形大一圈：菱形边上抗锯齿的半透明像素也要擦掉，否则会留一道细亮线
  };
  fade(0, 0, 1.2, 0); fade(0, 0, 0, 1.2); fade(N, 0, N - 2.4, 0); fade(0, N, 0, N - 2.4);
  g.restore();
  // 11) 雾裙：地面画布里所有透明的地方（地图外、渐隐的边）从世界 y=FOG_SKIRT[0] 往下渐渐填满雾色。
  //     拖到左右两边时，0.3 / 0.6 倍速的远景会滑到地图后面更低的位置，没有这层就会从地图边外「漏」出来，楼像浮在天上
  world();
  g.save(); g.globalCompositeOperation = 'destination-over';
  const sk = g.createLinearGradient(0, FOG_SKIRT[0], 0, FOG_SKIRT[1]);
  sk.addColorStop(0, `rgba(${META.skyline.fog},0)`); sk.addColorStop(0.55, `rgba(${META.skyline.fog},.7)`); sk.addColorStop(1, `rgb(${META.skyline.fog})`);
  g.fillStyle = sk; g.fillRect(GX0, 0, GW, GH);
  g.restore();

  $world.appendChild(cv);
}

// 背景楼：用现有的楼素材，缩小、蒙上雾，画成一整张画布（一层，只做一次）
function drawBackCity() {
  const names = ['concrete_cafe', 'cake_tower', 'bookshop', 'dessert', 'flower', 'whitetile_flower', 'conbini_tower'];
  const X0 = -1500, X1 = 1500, Y0 = -190, Y1 = 60, R = 0.7;   // 远景本来就是雾里的虚影：只画看得到的宽度，0.7 倍分辨率
  const cv = document.createElement('canvas');
  cv.width = (X1 - X0) * R; cv.height = (Y1 - Y0) * R;
  const g = cv.getContext('2d');
  g.setTransform(R, 0, 0, R, -X0 * R, -Y0 * R);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const row = (scale, base, gap, alpha, haze) => {
    g.save(); g.globalAlpha = alpha;
    for (let x = X0 + rnd() * gap; x < X1; x += gap * (0.75 + rnd() * 0.5)) {
      const n = names[Math.floor(rnd() * names.length)], im = IMG[n];
      const w = im.width * scale * (0.85 + rnd() * 0.3), h = w * im.height / im.width;
      if (Math.abs(x) < 210 && base > 0) continue;   // 地图最远角正后方留给天际线
      g.drawImage(im, x - w / 2, base + rnd() * 18 - h, w, h);
    }
    g.restore();
    // 罩一层雾（只罩在楼上）
    g.save(); g.globalCompositeOperation = 'source-atop';
    g.fillStyle = `rgba(${META.skyline.fog},${haze})`; g.fillRect(X0, Y0, X1 - X0, Y1 - Y0); g.restore();
  };
  row(0.11, -40, 80, 0.85, 0.74);   // 远排：小、雾重
  row(0.15, 0, 104, 0.95, 0.6);     // 近排
  // 越往下雾越浓，底部完全化进雾带
  g.save(); g.globalCompositeOperation = 'source-atop';
  const hz = g.createLinearGradient(0, Y0, 0, Y1);
  hz.addColorStop(0, `rgba(${META.skyline.fog},.15)`); hz.addColorStop(0.6, `rgba(${META.skyline.fog},.55)`); hz.addColorStop(1, `rgba(${META.skyline.fog},.9)`);
  g.fillStyle = hz; g.fillRect(X0, Y0, X1 - X0, Y1 - Y0); g.restore();
  g.save(); g.globalCompositeOperation = 'destination-out';
  const fo = g.createLinearGradient(0, -20, 0, Y1);
  fo.addColorStop(0, 'rgba(0,0,0,0)'); fo.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = fo; g.fillRect(X0, -20, X1 - X0, Y1 + 20); g.restore();
  cv.style.cssText = `display:block;width:${X1 - X0}px;height:${Y1 - Y0}px`;
  $bg.appendChild(cv);
  BG.cv = cv; BG.x0 = X0; BG.y0 = Y0; BG.y1 = Y1;
}

// =====================================================================
// 投影和接触阴影（光从左边来，影子落向右后方）。全部画进地面画布，只画一次
// =====================================================================
const SHADOW_DIR = [0.3, -1];        // 网格里的方向：-j 是屏幕右上（后方），再带一点 +i（往右）
const SHADOW_K = 0.45 / 64;          // 每 1 世界像素的高度，影子在网格里伸出多长
const SHADOW_COL = '34,26,78';       // 深蓝紫，不是纯黑
// 用 shadowBlur 画柔边：图形本身画到画布外，只让它的模糊影子落回来
function soft(g, R, path, rgba, blur, op = 'multiply') {
  const OFF = 5000;
  g.save();
  g.globalCompositeOperation = op;
  g.shadowColor = rgba; g.shadowBlur = blur * R; g.shadowOffsetX = OFF * R; g.shadowOffsetY = 0;
  g.translate(-OFF, 0);
  path(); g.fillStyle = '#000'; g.fill();
  g.restore();
}
function hull(pts) {   // 单调链凸包
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let k = pts.length - 1; k >= 0; k--) { const p = pts[k]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const gridPath = (g, pts) => () => { g.beginPath(); pts.forEach(([i, j], k) => { const q = P(i, j); k ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); }); g.closePath(); };
const gridEllipse = (g, ci, cj, ri, rj, n = 28) => {
  const pts = []; for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; pts.push([ci + Math.cos(a) * ri, cj + Math.sin(a) * rj]); }
  return pts;
};
// 一个竖直的柱体（底面 base，高 h 世界像素）的投影：底面和「底面沿光线方向平移」的凸包
function prismShadow(g, R, base, h, { a1 = 0.42, a2 = 0.26, b1 = 16, b2 = 6 } = {}) {
  const L = h * SHADOW_K, d = [SHADOW_DIR[0] * L, SHADOW_DIR[1] * L], dh = [d[0] * 0.45, d[1] * 0.45];
  const far = hull(base.concat(base.map(([i, j]) => [i + d[0], j + d[1]])));
  const near = hull(base.concat(base.map(([i, j]) => [i + dh[0], j + dh[1]])));
  soft(g, R, gridPath(g, far), `rgba(${SHADOW_COL},${a1})`, b1);     // 远处更淡、更虚（半影）
  soft(g, R, gridPath(g, near), `rgba(${SHADOW_COL},${a2})`, b2);    // 靠近底部更实
}
function contact(g, R, base, a = 0.72, blur = 3) {   // 接触阴影：贴着底边很窄的一圈深色
  soft(g, R, gridPath(g, base), `rgba(14,10,36,${a})`, blur);
}
const rect = (i0, j0, i1, j1) => [[i0, j0], [i1, j0], [i1, j1], [i0, j1]];

function bldGeom(lot) {
  const m = META[lot.b], K = 0.92;
  const W = (2 * TW * K) / (m.fx1 - m.fx0), H = W * m.h / m.w;
  const c = P(lot.i + 1, lot.j + 1), bx = c.x, by = c.y + TH * K;
  return { m, K, W, H, bx, by, left: bx - m.ax * W, top: by - m.ay * H, wallH: H - 2 * TH * K,
    i0: lot.i + 1 - K, i1: lot.i + 1 + K, j0: lot.j + 1 - K, j1: lot.j + 1 + K };
}
const propH = (kind) => PROP_W[kind] * META[kind].h / META[kind].w;
// 道具的占地四角（网格坐标）：素材里量出来的左、前、右三个落地角 + 推出来的后角，围绕落地中心 (p.i, p.j)
function propFoot(p) {
  const m = META[p.kind], W = PROP_W[p.kind], H = W * m.h / m.w, sx = p.flip ? -1 : 1;
  const [Lc, Fc, Rc] = m.fp, Bc = [Lc[0] + Rc[0] - Fc[0], Lc[1] + Rc[1] - Fc[1]];
  return [Lc, Fc, Rc, Bc].map(([fx, fy]) => {
    const dx = (fx - m.gx) * W * sx, dy = (fy - m.gy) * H;
    return [p.i + (dx / HX + dy / HY) / 2, p.j + (dy / HY - dx / HX) / 2];
  });
}
const scaleFoot = (pts, k, ci, cj) => pts.map(([i, j]) => [ci + (i - ci) * k, cj + (j - cj) * k]);
const FOUNTAIN_R = 1.08;  // 喷泉池在网格里的半径（按素材池沿量的）

function drawShadows(g, R, props) {
  // 先画所有投影（同一张图上叠，互相重叠的地方不会黑成一块：用两遍、每遍都不太深）
  for (const lot of LOTS) if (lot.b) {
    const q = bldGeom(lot);
    prismShadow(g, R, rect(q.i0, q.j0, q.i1, q.j1), q.wallH, { a1: 0.46, a2: 0.28, b1: 22, b2: 9 });
  }
  const fi = FOUNTAIN_AT.i, fj = FOUNTAIN_AT.j;
  for (const p of [...props, { kind: 'fountain', i: fi, j: fj }]) {
    const H = propH(p.kind), foot = propFoot(p);
    if (p.kind === 'tree') {
      const L = H * 0.6 * SHADOW_K, ci = p.i + SHADOW_DIR[0] * L, cj = p.j + SHADOW_DIR[1] * L;
      soft(g, R, gridPath(g, gridEllipse(g, ci, cj, 0.36, 0.36)), `rgba(${SHADOW_COL},.40)`, 10);       // 树冠
      soft(g, R, gridPath(g, hull([[p.i - 0.03, p.j], [p.i + 0.03, p.j], [ci - 0.03, cj + 0.2], [ci + 0.03, cj + 0.2]])), `rgba(${SHADOW_COL},.30)`, 3); // 树干
      prismShadow(g, R, foot, 22, { a1: 0.34, a2: 0.24, b1: 5, b2: 2 });                                  // 树池护栏
    } else if (p.kind === 'lamp') {
      const L = H * 0.74 * SHADOW_K, ei = p.i + SHADOW_DIR[0] * L, ej = p.j + SHADOW_DIR[1] * L;
      soft(g, R, gridPath(g, hull([[p.i - 0.025, p.j - 0.025], [p.i + 0.025, p.j + 0.025], [ei - 0.025, ej - 0.025], [ei + 0.025, ej + 0.025]])), `rgba(${SHADOW_COL},.40)`, 3);
      soft(g, R, gridPath(g, gridEllipse(g, ei + 0.08, ej, 0.1, 0.07)), `rgba(${SHADOW_COL},.32)`, 4);  // 灯头
    } else if (p.kind === 'vending') {
      prismShadow(g, R, foot, H - 18, { a1: 0.46, a2: 0.3, b1: 10, b2: 4 });
    } else if (p.kind === 'bikes') {
      prismShadow(g, R, scaleFoot(foot, 0.85, p.i, p.j), 46, { a1: 0.32, a2: 0.22, b1: 9, b2: 4 });
    } else if (p.kind === 'fountain') {
      prismShadow(g, R, gridEllipse(g, fi, fj, FOUNTAIN_R * 0.96, FOUNTAIN_R * 0.96), 46, { a1: 0.42, a2: 0.28, b1: 14, b2: 6 });
      soft(g, R, gridPath(g, gridEllipse(g, fi + SHADOW_DIR[0] * 0.75, fj + SHADOW_DIR[1] * 0.75, 0.16, 0.16)), `rgba(${SHADOW_COL},.3)`, 8); // 中间的喷泉柱
    }
  }
  // 再画接触阴影（更深、很窄）
  for (const lot of LOTS) if (lot.b) {
    const q = bldGeom(lot), e = 0.05;
    contact(g, R, rect(q.i0 - e, q.j0 - e, q.i1 + e, q.j1 + e), 0.8, 4);
  }
  // 道具：贴着占地轮廓一圈很深、很窄的接触阴影（先一层略宽的柔边，再一层很窄的深色）
  for (const p of props) {
    const foot = propFoot(p);
    if (p.kind === 'lamp') {
      contact(g, R, gridEllipse(g, p.i, p.j, 0.08, 0.08), 0.55, 4); contact(g, R, gridEllipse(g, p.i, p.j, 0.045, 0.045), 0.9, 1.5);
    } else if (p.kind === 'bikes') {   // 车架：轮子着地的两条线 + 整体淡淡一层
      contact(g, R, scaleFoot(foot, 0.95, p.i, p.j), 0.38, 5);
      contact(g, R, scaleFoot(foot, 0.9, p.i, p.j), 0.55, 1.6);
    } else {
      contact(g, R, scaleFoot(foot, 1.12, p.i, p.j), 0.55, 4);
      contact(g, R, scaleFoot(foot, 1.03, p.i, p.j), 0.92, 1.5);
    }
  }
  contact(g, R, gridEllipse(g, fi, fj, FOUNTAIN_R * 1.08, FOUNTAIN_R * 1.08, 48), 0.55, 5);
  contact(g, R, gridEllipse(g, fi, fj, FOUNTAIN_R * 1.0, FOUNTAIN_R * 1.0, 48), 0.9, 1.6);
}

// =====================================================================
// 地面灯光：路灯光圈、橱窗投到门前的光、售货机前的冷光。用 lighter 叠在地面和阴影上，不盖住纹理
// =====================================================================
function litPixels(name, key = name + '.lit') {
  const im = IMG[key]; if (!im) return null;
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
  try { return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data }; } catch { return null; }
}
function drawGroundLights(g, R, props) {
  g.save(); g.globalCompositeOperation = 'lighter';
  // 路灯：灯头正下方一圈暖黄，中间亮、边缘渐隐；湿地面上再拖一道竖向的倒影
  for (const p of props) if (p.kind === 'lamp') {
    const c = P(p.i, p.j), x = c.x + 16, y = c.y + 6;
    g.save(); g.translate(x, y); g.scale(1, 0.5);
    let rg = g.createRadialGradient(0, 0, 0, 0, 0, 104);
    rg.addColorStop(0, 'rgba(255,206,140,.42)'); rg.addColorStop(0.3, 'rgba(255,188,112,.22)'); rg.addColorStop(0.65, 'rgba(255,170,96,.06)'); rg.addColorStop(1, 'rgba(255,160,90,0)');
    g.fillStyle = rg; g.fillRect(-106, -106, 212, 212);
    g.restore();
    g.save(); g.translate(x, y + 24); g.scale(0.16, 1);
    rg = g.createRadialGradient(0, 0, 0, 0, 0, 40);
    rg.addColorStop(0, 'rgba(255,214,160,.22)'); rg.addColorStop(1, 'rgba(255,200,140,0)');
    g.fillStyle = rg; g.fillRect(-42, -42, 84, 84);
    g.restore();
  }
  // 橱窗：沿楼底两条朝向镜头的墙，取灯光层一楼那一条的亮度和颜色，在门前地面上铺对应形状的暖光
  for (const lot of LOTS) if (lot.b) {
    const q = bldGeom(lot), px = litPixels(lot.b), bp = litPixels(lot.b, lot.b); if (!px || !bp) continue;
    const faces = [
      { a: [q.i0, q.j1], b: [q.i1, q.j1], out: [0, 1] },    // 左前墙（朝 +j）
      { a: [q.i1, q.j1], b: [q.i1, q.j0], out: [1, 0] },    // 右前墙（朝 +i）
    ];
    const n = 46;
    for (const f of faces) for (let k = 0; k <= n; k++) {
      const t = k / n, gi = f.a[0] + (f.b[0] - f.a[0]) * t, gj = f.a[1] + (f.b[1] - f.a[1]) * t;
      const w = P(gi, gj);
      let sr = 0, sg = 0, sb = 0, sa = 0, cnt = 0;
      for (let hh = 6; hh <= 44; hh += 2) for (const dx of [-2, 0, 2]) {
        const u = ((w.x + dx - q.left) / q.W * px.w) | 0, v = ((w.y - hh - q.top) / q.H * px.h) | 0;
        cnt++;
        if (u < 0 || v < 0 || u >= px.w || v >= px.h) continue;
        const o = (v * px.w + u) * 4, al = px.d[o + 3] / 255;
        // 底图里本来就很亮的玻璃（便利店的店内灯光直接画在底图上）也算光源
        const L = (0.3 * bp.d[o] + 0.59 * bp.d[o + 1] + 0.11 * bp.d[o + 2]) / 255, bl = Math.max(0, (L - 0.62) / 0.38) * (bp.d[o + 3] / 255);
        sr += px.d[o] * al + bp.d[o] * bl; sg += px.d[o + 1] * al + bp.d[o + 1] * bl; sb += px.d[o + 2] * al + bp.d[o + 2] * bl; sa += al + bl;
      }
      const I = Math.min(1, (sa / cnt) / 0.45);
      if (I < 0.04) continue;
      const r = sr / sa | 0, gg = sg / sa | 0, b = sb / sa | 0;
      // 灯光层颜色偏亮白时往暖里拉一点（暖黄的店面光）
      const cr = Math.min(255, r * 0.6 + 255 * 0.4) | 0, cg = Math.min(255, gg * 0.6 + 196 * 0.4) | 0, cb = Math.min(255, b * 0.55 + 128 * 0.45) | 0;
      const ci = gi + f.out[0] * 0.3, cj = gj + f.out[1] * 0.3;
      g.save(); g.setTransform(HX * R, HY * R, -HX * R, HY * R, -GX0 * R, 0);
      const rg = g.createRadialGradient(ci, cj, 0, ci, cj, 0.46);
      rg.addColorStop(0, `rgba(${cr},${cg},${cb},${(0.042 * I).toFixed(3)})`); rg.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      g.fillStyle = rg; g.fillRect(ci - 0.5, cj - 0.5, 1, 1);
      g.restore();
    }
  }
  // 自动售货机：正面（有饮料的那面）朝 +i，面前一小块冷白光
  for (const p of props) if (p.kind === 'vending') {
    const ci = p.i + 0.36, cj = p.j;
    g.save(); g.setTransform(HX * R, HY * R, -HX * R, HY * R, -GX0 * R, 0);
    const rg = g.createRadialGradient(ci, cj, 0, ci, cj, 0.42);
    rg.addColorStop(0, 'rgba(206,230,255,.30)'); rg.addColorStop(0.5, 'rgba(190,220,255,.12)'); rg.addColorStop(1, 'rgba(180,214,255,0)');
    g.fillStyle = rg; g.fillRect(ci - 0.45, cj - 0.45, 0.9, 0.9);
    g.restore();
  }
  g.restore();
}

function noiseTile() {
  const s = 256, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d'), d = x.createImageData(s, s), p = d.data;
  for (let k = 0; k < s * s; k++) {
    let v = (Math.random() - 0.5) * 20 + (Math.random() - 0.5) * 8;
    if (Math.random() < 0.012) v += 34;           // 零星的浅色石子
    if (Math.random() < 0.01) v -= 18;
    p[k * 4] = 54 + v; p[k * 4 + 1] = 61 + v; p[k * 4 + 2] = 76 + v * 1.05; p[k * 4 + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  // 再叠一层大尺度的斑驳，避免像纯色平涂
  x.globalCompositeOperation = 'overlay';
  for (let k = 0; k < 40; k++) {
    const r = rand(20, 70), cx = rand(0, s), cy = rand(0, s);
    const rg = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    const a = rand(0.04, 0.1), col = Math.random() < 0.5 ? '255,255,255' : '0,0,0';
    rg.addColorStop(0, `rgba(${col},${a})`); rg.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = rg;
    for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) { x.save(); x.translate(ox, oy); x.fillRect(cx - r, cy - r, 2 * r, 2 * r); x.restore(); }
  }
  return c;
}

// 人字纹：砖 2w × w，阶梯排列，每条阶梯平移 (2w, -2w) 铺满
function herringbone(g, pathFn, sr = Math.random) {
  const w = 0.125;
  g.save(); pathFn(); g.clip();
  const shade = (x, y, ww, hh) => {   // 每块砖轻微的明暗差
    const v = sr() - 0.5;
    g.fillStyle = v > 0 ? `rgba(255,240,232,${(v * 0.2).toFixed(3)})` : `rgba(60,34,44,${(-v * 0.2).toFixed(3)})`;
    g.fillRect(x, y, ww, hh);
  };
  g.beginPath();
  for (let k = -60; k <= 60; k++) for (let n = -20; n <= 170; n++) {
    const ox = n * w + 2 * k * w, oy = n * w - 2 * k * w;
    if (ox < 9.5 || oy < 9.5 || ox > N + 0.5 || oy > N + 0.5) continue;
    shade(ox, oy, 2 * w, w); shade(ox, oy + w, w, 2 * w);
    g.rect(ox, oy, 2 * w, w);           // 横砖
    g.rect(ox, oy + w, w, 2 * w);       // 竖砖
  }
  g.strokeStyle = 'rgba(70,44,46,.40)'; g.lineWidth = 0.012; g.stroke();
  g.restore();
}

// =====================================================================
// 立体物件
// =====================================================================
// bx, by：物件底部钉在地面上的那个点（世界坐标）；lean：楼顶比楼底多偏移的比例（高楼大、矮楼小）
function makeObj({ src, left, top, w, h, fp, cls = '', bx, by, lean = 0 }) {
  const el = document.createElement('div');
  el.className = 'tw-obj ' + cls;
  el.style.width = w + 'px'; el.style.height = h + 'px';
  el.style.transformOrigin = `${bx - left}px ${by - top}px`;   // 所有纵深变形都以楼底为锚点
  el.style.transform = `translate(${left}px,${top}px)`;
  if (src) { const im = src instanceof HTMLCanvasElement ? asImg(src) : Object.assign(new Image(), { src: src.src, draggable: false, alt: "" }); el.appendChild(im); }
  const o = { el, left, top, w, h, fp, bx, by, lean, hb: by - top, zo: 1, c: 0, d: 1, depth: fp.i0 + fp.i1 + fp.j0 + fp.j1 };
  objs.push(o);
  return o;
}

function placeBuildings() {
  const K = 0.92; // 占地比地块小一圈，四周露出一点地基
  for (const lot of LOTS) {
    if (!lot.b) continue;
    const m = META[lot.b];
    const W = (2 * TW * K) / (m.fx1 - m.fx0), H = W * m.h / m.w;
    const c = P(lot.i + 1, lot.j + 1);
    const bx = c.x, by = c.y + TH * K;              // 地块缩小后的底角
    const left = bx - m.ax * W, top = by - m.ay * H;
    const base = lot.b.startsWith('conbini') ? signedConbini(lot.b) : IMG[lot.b];
    const o = makeObj({ src: base, left, top, w: W, h: H, cls: 'tw-bld', fp: { i0: lot.i, i1: lot.i + 2, j0: lot.j, j1: lot.j + 2 },
      bx, by });                                     // 楼：只平移 + 等比缩放，不倾斜
    if (IMG[lot.b + '.lit']) {
      const lit = asImg(bloomed(IMG[lot.b + '.lit'], { near: 0.9, wide: 0.6 }), IMG[lot.b + '.lit'].src);   // 灯光层 + 预先模糊好的辉光（垫在窗户下面，窗形不糊）
      lit.className = 'tw-lit';
      lit.style.setProperty('--dur', rand(7, 11).toFixed(1) + 's');
      lit.style.setProperty('--delay', (-rand(0, 10)).toFixed(1) + 's');
      o.el.appendChild(lit);
    }
    if (base.__sign) {                                // 招牌在灯光层上面，自己有一点辉光和很慢的明暗
      const sg = asImg(bloomed(base.__sign, { near: 0.8, wide: 0.5 }));
      sg.className = 'tw-sign';
      sg.style.setProperty('--dur', rand(9, 13).toFixed(1) + 's');
      sg.style.setProperty('--delay', (-rand(0, 10)).toFixed(1) + 's');
      o.el.appendChild(sg);
    }
    o.shop = lot.b; o.lot = lot; o.mask = alphaMask(base);
    o.el.dataset.shop = lot.b;
    blds.push(o);
  }
}

function placeProps(props) {
  const f = FOUNTAIN_AT;
  props.push({ kind: 'fountain', i: f.i, j: f.j });
  for (const p of props) {
    const m = META[p.kind], W = PROP_W[p.kind], H = W * m.h / m.w;
    const c = P(p.i, p.j);
    const gx = p.flip ? 1 - m.gx : m.gx;               // 落地中心对准 (p.i, p.j)，不是图片底边
    const foot = propFoot(p), is = foot.map((q) => q[0]), js = foot.map((q) => q[1]);
    const o = makeObj({
      src: IMG[p.kind], left: c.x - gx * W, top: c.y - m.gy * H, w: W, h: H,
      cls: `tw-prop tw-${p.kind}${p.flip ? ' tw-flip' : ''}${p.kind === 'tree' ? ' tw-sway' : ''}`,
      fp: { i0: Math.min(...is), i1: Math.max(...is), j0: Math.min(...js), j1: Math.max(...js) },
      bx: c.x, by: c.y, lean: LEAN_PER_FLOOR * PROP_FLOORS[p.kind],
    });
    o.kind = p.kind;
    if (p.kind === 'tree') {
      o.el.style.setProperty('--dur', rand(4.8, 7.2).toFixed(1) + 's');
      o.el.style.setProperty('--delay', (-rand(0, 6)).toFixed(1) + 's');
    }
    if (p.kind === 'lamp') {
      const gl = document.createElement('div'); gl.className = 'tw-glow';
      const D = 92;
      gl.style.cssText = `left:${0.70 * W - D / 2}px;top:${0.262 * H - D / 2}px;width:${D}px;height:${D}px;--dur:${rand(4, 6.5).toFixed(1)}s;--delay:${(-rand(0, 5)).toFixed(1)}s`;
      o.el.appendChild(gl);
    }
    if (p.kind === 'vending') {                       // 售货机正面的冷白辉光
      const gl = document.createElement('div'); gl.className = 'tw-glow tw-cold';
      const D = 64;
      gl.style.cssText = `left:${0.5 * W - D / 2}px;top:${0.42 * H - D / 2}px;width:${D}px;height:${D}px;--dur:${rand(6, 9).toFixed(1)}s;--delay:${(-rand(0, 6)).toFixed(1)}s`;
      o.el.appendChild(gl);
    }
    if (p.kind === 'fountain') fountainObj = o;
    if (p.kind === 'bikes') bikesObj = o;
  }
}

// 辉光：把发光层缩小模糊（缩小再放大 = 便宜的模糊），垫在原图下面。只在加载时做一次
function bloomed(src, { near = 0.5, wide = 0.3 } = {}) {
  const w = src.width, h = src.height;
  const down = (from, f) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * f)); c.height = Math.max(1, Math.round(h * f));
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(from, 0, 0, c.width, c.height); return c; };
  const b4 = down(src, 1 / 4), b8 = down(b4, 1 / 8), b16 = down(b8, 1 / 16);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.globalAlpha = wide; x.drawImage(b16, 0, 0, w, h);   // 大范围、很淡
  x.globalAlpha = near; x.drawImage(b8, 0, 0, w, h);    // 贴着窗户的一圈
  x.globalAlpha = 1; x.drawImage(src, 0, 0, w, h);      // 原图在最上面，窗形清楚
  return c;
}
// 画好的画布转成 <img>：画布元素在浏览器里常常单独占一个合成层，图片不会，拖动时便宜得多
function asImg(cv, fallback) {
  const im = new Image(); im.alt = ''; im.draggable = false; im.decoding = 'async';
  if (fallback) im.src = fallback;             // 转好之前先用原图顶着
  cv.toBlob((b) => { if (b) im.src = URL.createObjectURL(b); });
  return im;
}

// 前后排序：两个物件在网格里若 A 的 i 或 j 整个在 B 之前，A 先画（被 B 挡住）
function sortAndMount() {
  const n = objs.length, before = Array.from({ length: n }, () => []), indeg = new Array(n).fill(0);
  const behind = (a, b) => a.fp.i1 <= b.fp.i0 + 1e-6 || a.fp.j1 <= b.fp.j0 + 1e-6;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    const A = objs[a], B = objs[b];
    if (A.left + A.w <= B.left || B.left + B.w <= A.left) continue; // 屏幕上不重叠就不用管
    const ab = behind(A, B), ba = behind(B, A);
    let first = null;
    if (ab && !ba) first = a; else if (ba && !ab) first = b; else first = A.depth <= B.depth ? a : b;
    const second = first === a ? b : a;
    before[first].push(second); indeg[second]++;
  }
  const order = [], ready = [];
  const done = new Array(n).fill(false);
  for (let k = 0; k < n; k++) if (!indeg[k]) ready.push(k);
  while (order.length < n) {
    if (!ready.length) { // 万一有环：取剩下里最靠后的
      let best = -1; for (let k = 0; k < n; k++) if (!done[k] && (best < 0 || objs[k].depth < objs[best].depth)) best = k;
      ready.push(best); indeg[best] = 0;
    }
    ready.sort((x, y) => objs[y].depth - objs[x].depth);
    const k = ready.pop(); if (done[k]) continue;
    done[k] = true; order.push(k);
    for (const t of before[k]) if (--indeg[t] === 0 && !done[t]) ready.push(t);
  }
  order.forEach((k, z) => { objs[k].z = z + 1; objs[k].el.style.zIndex = z + 1; $world.appendChild(objs[k].el); });
}

// 点击检测用的透明度蒙版（缩小版）
function alphaMask(src) {
  const mw = 140, mh = Math.round(mw * src.height / src.width);
  const c = document.createElement('canvas'); c.width = mw; c.height = mh;
  const x = c.getContext('2d'); x.drawImage(src, 0, 0, mw, mh);
  try { const d = x.getImageData(0, 0, mw, mh).data; const m = new Uint8Array(mw * mh); for (let k = 0; k < m.length; k++) m[k] = d[k * 4 + 3]; return { mw, mh, m }; } catch { return null; }
}

// 便利店：招牌位置用代码写店名「ほしマート」（贴在绿白条纹的门头上，跟着墙面本来的斜度；配色取素材条纹的青绿）
const SIGNS = {
  conbini: [
    { u0: 96, u1: 268, v0: 133, v1: 170, slope: 0.4407, lit: 1 },
    { u0: 384, u1: 590, v0: 416, v1: 454, slope: -0.4333, lit: 0.78 },
  ],
  conbini_tower: [
    { u0: 64, u1: 236, v0: 524, v1: 552, slope: 0.4111, lit: 1 },
  ],
};
function signedConbini(name) {
  const src = IMG[name];
  const base = document.createElement('canvas'); base.width = src.width; base.height = src.height;
  base.getContext('2d').drawImage(src, 0, 0);
  const sign = document.createElement('canvas'); sign.width = src.width; sign.height = src.height;
  const g = sign.getContext('2d');
  for (const s of SIGNS[name]) {
    g.save();
    g.setTransform(1, s.slope, 0, 1, 0, 0);   // 字和牌子画在墙面坐标里：横向沿墙，竖直不变（招牌是新画的，楼的图片本身不变形）
    const w = s.u1 - s.u0, h = s.v1 - s.v0, L = s.lit;
    const panel = g.createLinearGradient(0, s.v0, 0, s.v1);
    panel.addColorStop(0, `rgb(${255 * L | 0},${250 * L | 0},${242 * L | 0})`); panel.addColorStop(1, `rgb(${236 * L | 0},${228 * L | 0},${216 * L | 0})`);
    g.fillStyle = panel; g.fillRect(s.u0, s.v0, w, h);
    g.fillStyle = `rgb(${70 * L | 0},${176 * L | 0},${162 * L | 0})`;     // 上下两道青绿边（和素材条纹同色）
    g.fillRect(s.u0, s.v0, w, h * 0.12); g.fillRect(s.u0, s.v1 - h * 0.12, w, h * 0.12);
    g.font = `800 ${Math.round(h * 0.56)}px "Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans CJK JP","Yu Gothic","PingFang SC",system-ui,sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = `rgb(${24 * L | 0},${128 * L | 0},${116 * L | 0})`;
    const tx = s.u0 + w / 2, ty = s.v0 + h / 2 + 1;
    g.fillText('★ ほしマート', tx, ty, w * 0.9);
    g.restore();
  }
  sign.className = 'tw-sign';
  base.getContext('2d').drawImage(sign, 0, 0); // 点击蒙版也带上招牌
  base.__sign = sign;
  return base;
}

// =====================================================================
// 喷泉：粒子水柱 + 水面波光（一块小画布，只在看得见时画）
// =====================================================================
let fountainObj = null, bikesObj = null;
function startFountain() {
  const o = fountainObj; if (!o) return;
  const UP = 92;                                 // 画布比喷泉图高出一截，给水柱留空间
  const RES = 2;
  const cv = document.createElement('canvas');
  cv.width = Math.round(o.w * RES); cv.height = Math.round((o.h + UP) * RES);
  cv.style.cssText = `position:absolute;left:0;top:${-UP}px;width:${o.w}px;height:${o.h + UP}px;pointer-events:none`;
  cv.className = 'tw-fx';
  o.el.appendChild(cv);
  const g = cv.getContext('2d');
  const sx = (262 / 520) * o.w, sy = (25 / 338) * o.h + UP;            // 喷口
  const k = o.w / 520, kh = o.h / 338;                                  // 素材坐标（520 宽）→ 画布
  const wx = 260 * k, wy = 140 * kh + UP;                               // 水面中心
  const rx = 190 * k, ry = 68 * kh;                                     // 水面（池沿里面）
  const px0 = 206 * k, px1 = 314 * k, pyb = 160 * kh + UP, prx = 56 * k, pry = 19 * kh;   // 中间的喷泉台（水纹不画在它上面）
  const parts = [], rings = [], splash = [];
  const glints = Array.from({ length: 18 }, () => ({ a: rand(0, Math.PI * 2), r: rand(0.4, 0.95), sp: rand(-0.1, 0.1), ph: rand(0, 6.28), f: rand(0.5, 1.2), len: rand(4, 10) }));
  // 暖色倒影：周围路灯、便利店的光在水面上的几块暖斑，慢慢漂、慢慢闪
  const warm = Array.from({ length: 7 }, (_, n) => ({ a: (n / 7) * Math.PI * 2 + rand(-0.3, 0.3), r: rand(0.55, 0.9), sp: rand(-0.05, 0.05), ph: rand(0, 6.28), f: rand(0.3, 0.7), len: rand(7, 14) }));
  let last = performance.now(), acc = 0, dropAcc = 0, visible = true;
  new IntersectionObserver((es) => { visible = es[0].isIntersecting; }).observe(cv);
  const waterClip = () => {
    g.beginPath(); g.ellipse(wx, wy, rx, ry, 0, 0, Math.PI * 2);
    // 喷泉台挖掉（反向画一圈，nonzero 规则下就是洞）
    g.moveTo(px0, 0); g.lineTo(px0, pyb); g.ellipse(wx, pyb, prx, pry, 0, Math.PI, 0, true); g.lineTo(px1, 0); g.closePath();
    g.clip();
  };

  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!visible) return;
    g.setTransform(RES, 0, 0, RES, 0, 0);
    g.clearRect(0, 0, o.w, o.h + UP);
    const t = now / 1000;

    g.save(); waterClip();
    // 1) 从喷泉台往外慢慢推开的同心波纹：亮的波峰 + 后面一道暗的波谷
    for (let n = 0; n < 4; n++) {
      const ph = ((t / 6 + n / 4) % 1), r = 0.3 + ph * 0.75, fade = Math.sin(ph * Math.PI);
      g.globalCompositeOperation = 'source-over';
      g.strokeStyle = `rgba(14,22,44,${(0.16 * fade).toFixed(3)})`; g.lineWidth = 2.2;
      g.beginPath(); g.ellipse(wx, wy + 6 * kh, rx * r - 2.5, ry * r - 1, 0, 0, Math.PI * 2); g.stroke();
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = `rgba(200,222,255,${(0.2 * fade).toFixed(3)})`; g.lineWidth = 1;
      g.beginPath(); g.ellipse(wx, wy + 6 * kh, rx * r, ry * r, 0, 0, Math.PI * 2); g.stroke();
    }
    // 2) 水面上缓缓流动的波光带（细的波浪线，往镜头方向漂）
    g.globalCompositeOperation = 'lighter';
    for (let n = 0; n < 7; n++) {
      const v = ((n / 7 + t * 0.025) % 1), y = wy - ry + v * ry * 2, half = rx * Math.sqrt(Math.max(0, 1 - ((y - wy) / ry) ** 2));
      if (half < 8) continue;
      g.strokeStyle = `rgba(190,214,255,${(0.11 * Math.sin(v * Math.PI)).toFixed(3)})`; g.lineWidth = 0.9;
      g.beginPath();
      for (let x = -half; x <= half; x += 4) {
        const yy = y + Math.sin(x * 0.09 + t * 1.3 + n * 1.7) * 1.4 + Math.sin(x * 0.033 - t * 0.7) * 1.1;
        x === -half ? g.moveTo(wx + x, yy) : g.lineTo(wx + x, yy);
      }
      g.stroke();
    }
    // 3) 冷白波光点
    for (const s of glints) {
      s.a += s.sp * dt;
      const x = wx + Math.cos(s.a) * rx * s.r, y = wy + Math.sin(s.a) * ry * s.r;
      const al = Math.max(0, Math.sin(t * s.f + s.ph)) * 0.3;
      if (al < 0.01) continue;
      g.fillStyle = `rgba(214,230,255,${al.toFixed(3)})`;
      g.beginPath(); g.ellipse(x, y, s.len, 0.9, 0, 0, Math.PI * 2); g.fill();
    }
    // 4) 暖色倒影：一块很淡的暖光 + 几道拉长的暖色闪斑
    {
      const ax = wx - rx * 0.45 + Math.sin(t * 0.21) * rx * 0.08, ay = wy + ry * 0.35;
      const rg = g.createRadialGradient(ax, ay, 0, ax, ay, rx * 0.55);
      rg.addColorStop(0, `rgba(255,178,104,${(0.1 + 0.03 * Math.sin(t * 0.6)).toFixed(3)})`); rg.addColorStop(1, 'rgba(255,170,100,0)');
      g.fillStyle = rg; g.fillRect(ax - rx, ay - ry, rx * 2, ry * 2);
    }
    for (const s of warm) {
      s.a += s.sp * dt;
      const x = wx + Math.cos(s.a) * rx * s.r, y = wy + Math.sin(s.a) * ry * s.r;
      const al = (0.5 + 0.5 * Math.sin(t * s.f + s.ph)) * 0.32;
      g.fillStyle = `rgba(255,196,128,${al.toFixed(3)})`;
      g.beginPath(); g.ellipse(x, y, s.len * (0.7 + 0.3 * Math.sin(t * 1.7 + s.ph)), 1.1, 0, 0, Math.PI * 2); g.fill();
    }
    // 5) 喷泉台流下来的水落到池里：一圈圈扩散的涟漪
    dropAcc += dt * 7;
    while (dropAcc > 1) {
      dropAcc--;
      const a = rand(0.05, Math.PI - 0.05);                         // 喷泉台正面那半圈（背面被台子挡住）
      rings.push({ x: wx + Math.cos(a) * prx * rand(1.0, 1.15), y: pyb + Math.sin(a) * pry * rand(1.0, 1.2), t: 0, life: rand(1.2, 1.8), R: rand(18, 30) * k });
    }
    for (let n = rings.length - 1; n >= 0; n--) {
      const r = rings[n]; r.t += dt;
      if (r.t > r.life) { rings.splice(n, 1); continue; }
      const q = r.t / r.life, rr = 2 + q * r.R, a = (1 - q) * (1 - q);
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = `rgba(220,234,255,${(0.42 * a).toFixed(3)})`; g.lineWidth = 0.9;
      g.beginPath(); g.ellipse(r.x, r.y, rr, rr * 0.38, 0, 0, Math.PI * 2); g.stroke();
      if (q > 0.15) { g.strokeStyle = `rgba(220,234,255,${(0.22 * a).toFixed(3)})`; g.beginPath(); g.ellipse(r.x, r.y, rr * 0.6, rr * 0.6 * 0.38, 0, 0, Math.PI * 2); g.stroke(); }
    }
    g.restore();
    g.globalCompositeOperation = 'lighter';

    // 水柱：往上喷再落下
    acc += dt * 190;
    while (acc > 1) {
      acc--;
      parts.push({ x: sx + rand(-0.8, 0.8), y: sy, vx: rand(-4, 4), sp: rand(8, 19) * (Math.random() < 0.5 ? -1 : 1), vy: -rand(104, 122), land: sy + rand(8, 22), r: rand(0.45, 1.05) });
    }
    const G = 150;
    for (let k = parts.length - 1; k >= 0; k--) {
      const p = parts[k];
      p.vy += G * dt; p.y += p.vy * dt;
      if (p.vy > -30) p.vx += (p.sp - p.vx) * Math.min(1, dt * 6);   // 过了最高点向四周散开，像伞状落下
      p.x += p.vx * dt;
      if (p.vy > 0 && p.y >= p.land) { if (Math.random() < 0.18) splash.push({ x: p.x, y: p.land, t: 0 }); parts.splice(k, 1); continue; }
      const a = p.vy < 0 ? 0.5 : 0.36;
      g.fillStyle = `rgba(222,236,255,${a})`;
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill();
    }
    // 水柱芯：一道很淡的竖光
    const cg = g.createLinearGradient(0, sy - 58, 0, sy);
    cg.addColorStop(0, 'rgba(210,228,255,0)'); cg.addColorStop(1, 'rgba(210,228,255,.22)');
    g.fillStyle = cg; g.fillRect(sx - 2.2, sy - 58, 4.4, 58);
    // 水柱落进上层小水盆的水花
    g.lineWidth = 0.8;
    for (let k = splash.length - 1; k >= 0; k--) {
      const r = splash[k]; r.t += dt;
      if (r.t > 0.8) { splash.splice(k, 1); continue; }
      g.strokeStyle = `rgba(220,234,255,${0.35 * (1 - r.t / 0.8)})`;
      g.beginPath(); g.ellipse(r.x, r.y, 2 + r.t * 9, (2 + r.t * 9) * 0.45, 0, 0, Math.PI * 2); g.stroke();
    }
  };
  requestAnimationFrame(frame);
}

// =====================================================================
// 视图：平移 / 缩放 / 边界 / 天际线视差
// =====================================================================
const V = { s: 0.5, tx: 0, ty: 0, vw: 0, vh: 0, minS: 0.3, maxS: 1.7 };
const BOUND = { x0: -NB * HX * 0.86, x1: NB * HX * 0.86, y0: -640, y1: NB * TH };
// 屏幕左下、右下角不能越过地面前方两条边（i 或 j 到 FRONT_J 就开始进入渐隐）：左右拖、缩小时自动把画面往上收
const FRONT_J = N - 2.4;          // = 前沿渐隐开始的地方（再往外地面开始变透明）
const SKY_ANCHOR_Y = 40;
const FOG_ANCHOR_Y = 30, FOG_H = 240;   // 只留渐变那一段：下面实心的雾和页面底色一样，不用另占一层
const BG_ANCHOR_Y = 40;
const BG = { cv: null, x0: 0, y0: 0, y1: 0 };
let skyOff = { s: 1 }, rafPending = false, idleTimer = 0;

function measure() {
  V.vw = $town.clientWidth; V.vh = $town.clientHeight;
  // 最小缩放：宽度不超出边界；而且画面居中时下面两个角还落在地面上（底边 ≤ 前沿 − 宽/4，顶边 ≥ BOUND.y0）
  V.minS = Math.max(V.vw / (BOUND.x1 - BOUND.x0), V.vh / (BOUND.y1 - BOUND.y0), (V.vw / 4 + V.vh) / (FRONT_J * TH - BOUND.y0));
  V.maxS = Math.max(1.7, V.minS * 1.2);
}
function clampView() {
  V.s = clamp(V.s, V.minS, V.maxS);
  const fit = (t, size, a, b) => {           // 可见范围 [(-t)/s, (size-t)/s] 必须在 [a,b] 里
    const lo = size - b * V.s, hi = -a * V.s;
    return lo > hi ? (lo + hi) / 2 : clamp(t, lo, hi);
  };
  V.tx = fit(V.tx, V.vw, BOUND.x0, BOUND.x1);
  V.ty = fit(V.ty, V.vh, BOUND.y0, BOUND.y1);
  // 前方两条边是斜的：屏幕左下角 (xl, yb) 要满足 j ≤ FRONT_J，右下角 (xr, yb) 要满足 i ≤ FRONT_J
  //   j = (y/HY − x/HX)/2 ≤ J  ⇔  y ≤ 2J·HY + x·HY/HX
  const xl = -V.tx / V.s, xr = (V.vw - V.tx) / V.s;
  const yMax = Math.min(2 * FRONT_J * HY + xl * HY / HX, 2 * FRONT_J * HY - xr * HY / HX);
  const yb = (V.vh - V.ty) / V.s;
  if (yb > yMax) V.ty = Math.min(V.vh - yMax * V.s, -BOUND.y0 * V.s);
}
function setupView() {
  measure();
  // 默认镜头：整片街区（所有楼和道具的外框）放在画面正中，四周留一点边
  const r = objs.reduce((b, o) => ({ x0: Math.min(b.x0, o.left), x1: Math.max(b.x1, o.left + o.w), y0: Math.min(b.y0, o.top), y1: Math.max(b.y1, o.top + o.h) }),
    { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 });
  V.s = clamp(Math.min(V.vw / ((r.x1 - r.x0) * 1.06), V.vh / ((r.y1 - r.y0) * 1.1)), V.minS, 1.0);
  const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
  V.tx = V.vw / 2 - cx * V.s; V.ty = V.vh / 2 - cy * V.s;
  clampView();
  skyOff = { s: V.s };
  apply();
  addEventListener('resize', () => { measure(); clampView(); request(); });
  window.__town = { V, zoomAt, clampView, apply, tap, objs };   // 调试 / 自动测试用
}
function request() { if (!rafPending) { rafPending = true; requestAnimationFrame(() => { rafPending = false; apply(); }); } }
function apply() {
  const s = V.s, cx = V.vw / 2, cy = V.vh / 2;
  $world.style.transform = `translate3d(${V.tx}px,${V.ty}px,0) scale(${s})`;
  // 远景各层：参考位置取「拖到最上面」那一刻（那时各层底边正好藏在地图最远的角后面），
  // 之后拖动只跟 k 倍；缩放只跟一部分（越远越少）
  const tyTop = Math.max(-BOUND.y0 * s, V.vh - BOUND.y1 * s);
  const layer = (L, anchorY) => {
    const sl = skyOff.s * Math.pow(s / skyOff.s, L.z);
    return { sl, x: cx + (V.tx - cx) * L.k, y: tyTop + anchorY * s + (V.ty - tyTop) * L.k };
  };
  // 天际线（连同上方的天空渐变）
  {
    const A = layer(LAYERS.sky, SKY_ANCHOR_Y);
    const skW = (V.vw + 2 * LAYERS.sky.k * (BOUND.x1 * s + V.vw / 2)) * 1.12 * (A.sl / skyOff.s);
    const iw = META.skyline.w, ih = META.skyline.h, k = skW / iw;
    $sky.style.width = iw + 'px'; $sky.style.height = ih + 'px';
    $sky.style.transform = `translate3d(${A.x - skW / 2}px,${A.y - ih * k}px,0) scale(${k})`;
    cull($sky, -1e9, A.y);
  }
  // 雾带
  {
    // 雾带是横向均匀的渐变：只按 0.45 倍上下移动、竖向缩放；宽度就是屏幕宽，图层小
    const A = layer(LAYERS.fog, FOG_ANCHOR_Y), h = FOG_H, top = A.y - h * 0.8 * A.sl;
    $fog.style.transform = `translate3d(0,${top}px,0) scale(1,${A.sl})`;
    cull($fog, top, top + h * A.sl);
  }
  // 背景楼
  if (BG.cv) {
    const A = layer(LAYERS.bg, BG_ANCHOR_Y);
    $bg.style.transform = `translate3d(${A.x + BG.x0 * A.sl}px,${A.y + BG.y0 * A.sl}px,0) scale(${A.sl})`;
    cull($bg, A.y + BG.y0 * A.sl, A.y + BG.y1 * A.sl);
  }
  // 楼和道具：底部和地面一起动（钉在地块上）；越往上偏移越多 —— 楼顶的额外位移 =（楼底到屏幕中心的距离）× lean，
  // 拖动 Δ 时楼顶就比楼底多走 Δ × lean。放大时再以楼底为锚点比地面多放大一点点，像镜头往前推
  const zo = Math.pow(s / skyOff.s, POP_ZOOM);
  for (const o of objs) {
    const sx = V.tx + o.bx * s - cx, sy = V.ty + o.by * s - cy;   // 楼底相对屏幕中心（屏幕像素）
    const ox = (sx / s) * o.lean, oy = (sy / s) * o.lean * 0.45;  // 楼顶的额外偏移（世界单位）
    const H = o.hb;
    o.zo = zo; o.c = -ox / H; o.d = 1 - oy / H;
    o.el.style.transform = `translate(${o.left}px,${o.top}px) matrix(${zo},0,${(zo * o.c).toFixed(5)},${(zo * o.d).toFixed(5)},0,0)`;
  }
  // 自行车：缩小时换低清版 + 轻柔化，细辐条不闪
  const far = s * (window.devicePixelRatio || 1) * PROP_W.bikes < 150;
  if (far !== apply.far) {
    apply.far = far; $world.classList.toggle('far', far);
    const im = bikesObj?.el.querySelector('img'); if (im) im.src = ASSET + (far ? 'bikes.lo.webp' : 'bikes.webp');
  }
}
// 远景层滑到地面后面、看得见的部分全被不透明的地面挡住时，直接不显示（省掉整层合成；画面上本来就看不到）
function inOpaqueGround(sx, sy) {
  const wx = (sx - V.tx) / V.s, wy = (sy - V.ty) / V.s;
  return wy > FOG_SKIRT[1] && wy < GH && wx > GX0 && wx < GX0 + GW;   // 地面 + 雾裙在这里不透明
}
function cull(el, y0, y1) {
  const a = Math.max(0, y0), b = Math.min(V.vh, y1);
  const hidden = b <= a || (inOpaqueGround(0, a) && inOpaqueGround(V.vw, a) && inOpaqueGround(0, b) && inOpaqueGround(V.vw, b));
  if (el.__hidden !== hidden) { el.__hidden = hidden; el.style.visibility = hidden ? 'hidden' : ''; }
}
function moving() {
  $world.classList.add('moving');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => $world.classList.remove('moving'), 220); // 停下后去掉 will-change，让浏览器按新倍率重新栅格化，缩放后不糊
}
function zoomAt(px, py, ns) {
  ns = clamp(ns, V.minS, V.maxS);
  const wx = (px - V.tx) / V.s, wy = (py - V.ty) / V.s;
  V.s = ns; V.tx = px - wx * ns; V.ty = py - wy * ns;
  clampView(); moving(); request();
}
// 滚轮缩放不一下跳过去：先记目标倍率，每帧往目标靠一点（指数缓动）
const ZA = { target: 0, px: 0, py: 0, raf: 0, last: 0 };
function zoomTo(px, py, target) {
  ZA.target = clamp(target, V.minS, V.maxS); ZA.px = px; ZA.py = py;
  if (ZA.raf) return;
  ZA.last = 0;
  const step = (now) => {
    const dt = ZA.last ? clamp((now - ZA.last) / 1000, 0, 0.05) : 1 / 60; ZA.last = now;   // 第一帧的时间戳可能早于滚轮事件，不能算出负的步长
    const k = 1 - Math.exp(-dt * 13);
    const ns = V.s + (ZA.target - V.s) * k;
    if (Math.abs(ZA.target - V.s) / V.s < 0.002) { zoomAt(ZA.px, ZA.py, ZA.target); ZA.raf = 0; return; }
    zoomAt(ZA.px, ZA.py, ns);
    ZA.raf = requestAnimationFrame(step);
  };
  ZA.raf = requestAnimationFrame(step);
}
function stopZoomAnim() { cancelAnimationFrame(ZA.raf); ZA.raf = 0; }

// =====================================================================
// 输入
// =====================================================================
function bindInput() {
  const ptrs = new Map();
  let start = null, pinch = null, vel = { x: 0, y: 0 }, lastMove = 0, glide = 0;
  const pt = (e) => { const r = $town.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  $town.addEventListener('pointerdown', (e) => {
    $town.setPointerCapture(e.pointerId);
    cancelAnimationFrame(glide); stopZoomAnim();
    ptrs.set(e.pointerId, pt(e));
    if (ptrs.size === 1) { const p = pt(e); start = { ...p, t: performance.now(), moved: false, lx: p.x, ly: p.y }; vel = { x: 0, y: 0 }; }
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: V.s, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; if (start) start.moved = true; }
  });
  $town.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const p = pt(e); ptrs.set(e.pointerId, p);
    if (ptrs.size >= 2 && pinch) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      V.tx += mx - pinch.mx; V.ty += my - pinch.my; pinch.mx = mx; pinch.my = my;
      zoomAt(mx, my, pinch.s * d / pinch.d);
      return;
    }
    if (!start) return;
    const dx = p.x - start.lx, dy = p.y - start.ly;
    start.lx = p.x; start.ly = p.y;
    if (!start.moved && Math.hypot(p.x - start.x, p.y - start.y) > 7) { start.moved = true; $town.classList.add('dragging'); }
    if (start.moved) {
      const now = performance.now(), dtm = Math.max(1, now - lastMove); lastMove = now;
      vel = { x: dx / dtm * 16.7, y: dy / dtm * 16.7 };
      V.tx += dx; V.ty += dy; clampView(); moving(); request();
    }
  });
  const end = (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    $town.classList.remove('dragging');
    if (ptrs.size === 1) { // 双指松开一指：接着单指拖
      const p = [...ptrs.values()][0]; start = { ...p, t: performance.now(), moved: true, lx: p.x, ly: p.y }; pinch = null; return;
    }
    if (ptrs.size) return;
    pinch = null;
    if (start && !start.moved && e.type === 'pointerup' && performance.now() - start.t < 500) tap(start.x, start.y);
    else if (start && performance.now() - lastMove < 60 && Math.hypot(vel.x, vel.y) > 1) { // 轻微惯性
      const step = () => {
        vel.x *= 0.9; vel.y *= 0.9;
        V.tx += vel.x; V.ty += vel.y; clampView(); moving(); apply();
        if (Math.hypot(vel.x, vel.y) > 0.3) glide = requestAnimationFrame(step);
      };
      glide = requestAnimationFrame(step);
    }
    start = null;
  };
  $town.addEventListener('pointerup', end);
  $town.addEventListener('pointercancel', end);
  $town.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = pt(e);
    const k = e.ctrlKey ? 0.012 : 0.0018;      // 触控板双指捏合会带 ctrlKey
    const from = ZA.raf ? ZA.target : V.s;      // 连续滚动时在目标上累加
    zoomTo(p.x, p.y, from * Math.exp(-e.deltaY * k));
  }, { passive: false });
  // Safari 的手势事件：阻止整页缩放
  for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault());

  $panel.querySelector('.tw-close').addEventListener('click', hidePanel);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') hidePanel(); });
}

// =====================================================================
// 点击：建筑 → 信息面板；空地块 → 抽卡解锁
// =====================================================================
let selected = null;
function tap(x, y) {
  const wx = (x - V.tx) / V.s, wy = (y - V.ty) / V.s;
  const hit = [...blds].sort((a, b) => b.z - a.z).find((o) => {
    // 世界点相对楼底 → 反算 matrix(zo,0,zo·c,zo·d)
    const ry = (wy - o.by) / (o.zo * o.d), rx = (wx - o.bx) / o.zo - o.c * ry;
    const u = (o.bx + rx - o.left) / o.w, v = (o.by + ry - o.top) / o.h;
    if (u < 0 || v < 0 || u >= 1 || v >= 1) return false;
    if (!o.mask) return true;
    return o.mask.m[(v * o.mask.mh | 0) * o.mask.mw + (u * o.mask.mw | 0)] > 60;
  });
  if (hit) return showBuilding(hit);
  const { i, j } = toGrid(wx, wy);
  const lot = LOTS.find((l) => !l.b && !l.hidden && i >= l.i && i < l.i + 2 && j >= l.j && j < l.j + 2);
  if (lot) return showLot(lot);
  hidePanel();
}
function select(o) {
  if (selected) selected.el.classList.remove('sel');
  selected = o; if (o) o.el.classList.add('sel');
}
function showBuilding(o) {
  const s = SHOPS[o.shop];
  select(o);
  fillPanel({
    kicker: `${s.floors} 层 · ${s.kind}`,
    name: s.name,
    sub: '已解锁 · 一楼店面营业中（占位内容）',
    residents: [...s.res.map((n) => ({ n, note: '入住角色（占位）' })), { n: null, note: '空房间' }],
    actions: [{ t: '拜访（占位）' }],
  });
}
function showLot(lot) {
  select(null);
  fillPanel({
    kicker: '空地块',
    name: '可解锁的地块',
    sub: '抽到新角色后，可以在这里盖一栋楼（占位提示）',
    residents: [],
    actions: [{ t: '抽卡解锁', primary: true, go: './index.html#pull' }, { t: '稍后' }],
  });
}
function fillPanel({ kicker, name, sub, residents, actions }) {
  $panel.querySelector('.tw-kicker').textContent = kicker;
  $panel.querySelector('h2').textContent = name;
  $panel.querySelector('.tw-sub').textContent = sub;
  const R = $panel.querySelector('.tw-residents'); R.replaceChildren();
  for (const r of residents) {
    const d = document.createElement('div'); d.className = 'tw-res' + (r.n ? '' : ' empty');
    const i = document.createElement('i'); i.textContent = r.n ? r.n[0] : '+';
    const t = document.createElement('div'); t.textContent = r.n || '待入住';
    const sm = document.createElement('small'); sm.textContent = r.note; t.appendChild(sm);
    d.append(i, t); R.appendChild(d);
  }
  const A = $panel.querySelector('.tw-actions'); A.replaceChildren();
  for (const a of actions) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = a.t; if (a.primary) b.className = 'primary';
    b.addEventListener('click', () => { if (a.go) location.href = a.go; else hidePanel(); });
    A.appendChild(b);
  }
  $panel.hidden = false;
  // 重新播放进场动画
  $panel.style.animation = 'none'; void $panel.offsetWidth; $panel.style.animation = '';
}
function hidePanel() { $panel.hidden = true; select(null); }

boot().catch((err) => { console.error(err); $loading.textContent = '街区加载失败，请刷新重试'; });
