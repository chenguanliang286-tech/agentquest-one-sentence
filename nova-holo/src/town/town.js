// 家园 · 星屑街区：等距 2:1 街区场景（独立模块，不改抽卡 / 卡牌 / 其他页面）
// 地面全部由代码画（沥青、车道线、斑马线、路缘石、人行道方砖、广场人字纹、地块）；
// 建筑和道具是 scripts/build-town.py 去白底、调色后的素材；远景天际线 0.3 倍视差；
// 单指拖动、双指 / 滚轮缩放；点建筑弹信息面板，点空地块弹「抽卡解锁」。

const ASSET = new URL('../../assets/town/cut/', import.meta.url).href;

// ---------- 网格 ----------
const TW = 128, TH = 64, HX = TW / 2, HY = TH / 2;
const N = 18;                       // 18 × 18 格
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
// 2×2 地块。高的放后排（i+j 小），1 层便利店在路口最前；三栋同款 4 层楼分在三个街区，互不相邻
const LOTS = [
  { i: 4, j: 0, b: 'concrete_cafe' }, { i: 0, j: 4, b: 'cake_tower' }, { i: 4, j: 2 }, { i: 2, j: 4 }, { i: 4, j: 4, b: 'dessert' },
  { i: 10, j: 0 }, { i: 10, j: 2, b: 'conbini_tower' }, { i: 10, j: 4, b: 'bookshop' }, { i: 12, j: 4 },
  { i: 2, j: 10 }, { i: 4, j: 10, b: 'whitetile_flower' }, { i: 4, j: 12 }, { i: 4, j: 14, b: 'flower' },
  { i: 10, j: 10, b: 'conbini' },
];
const FOUNTAIN_AT = { i: 14, j: 14 };

// 道具尺寸（世界单位，宽）
const PROP_W = { tree: 104, lamp: 34, vending: 40, bikes: 96, fountain: 210 };

// 行道树和路灯沿人行道靠路缘交替摆
function streetProps() {
  const out = [];
  const lines = [
    { fixed: 'j', v: 6.8, along: [1.5, 3.5, 11.5, 13.5, 15.5], first: 0 },
    { fixed: 'j', v: 9.2, along: [1.5, 3.5, 11.5, 13.5, 15.5], first: 1 },
    { fixed: 'i', v: 6.8, along: [1.5, 3.5, 11.5, 13.5, 15.5], first: 1 },
    { fixed: 'i', v: 9.2, along: [1.5, 3.5, 11.5, 13.5, 15.5], first: 0 },
  ];
  for (const L of lines) L.along.forEach((a, k) => {
    const kind = (k + L.first) % 2 ? 'lamp' : 'tree';
    out.push(L.fixed === 'j' ? { kind, i: a, j: L.v } : { kind, i: L.v, j: a });
  });
  out.push({ kind: 'bikes', i: 12.55, j: 10.6 });             // 便利店旁的自行车架
  out.push({ kind: 'vending', i: 6.22, j: 10.55, flip: true }); // 贴着白瓷砖楼的右墙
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
const GX0 = -N * HX, GW = N * TW, GH = N * TH; // 世界里地面的外接矩形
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
  grid();

  // 1) 街区内部的铺地（大块石板，稍深）
  const block = () => tilePath((i, j) => !isRoad(i, j) && !isWalk(i, j) && !isPlaza(i, j));
  paint(block, stone, 'rgb(150,144,138)');
  lines(block, 1, 'rgba(30,26,24,.22)', 0.016);

  // 2) 人行道：石材调暗、偏暖，方砖缝
  const walk = () => tilePath(isWalk);
  paint(walk, stone, 'rgb(178,163,146)');
  lines(walk, 0.5, 'rgba(36,30,26,.30)', 0.014);
  lines(walk, 0.5, 'rgba(255,240,220,.07)', 0.01, 0.02, 0.02);

  // 3) 小广场：暖米色带淡粉，人字纹
  const plaza = () => tilePath(isPlaza);
  paint(plaza, stone, 'rgb(236,212,198)', 'rgba(255,196,186,.10)');
  herringbone(g, plaza);

  // 4) 车道：沥青
  const road = () => tilePath(isRoad);
  paint(road, asphalt, null);
  // 车轮磨出来的浅色带（很淡）
  g.save(); road(); g.clip();
  g.fillStyle = 'rgba(255,255,255,.025)';
  for (const c of [7.3, 7.7, 8.3, 8.7]) { g.fillRect(0, c - 0.08, N, 0.16); g.fillRect(c - 0.08, 0, 0.16, N); }
  g.restore();

  // 5) 车道线、斑马线
  const paintW = 'rgba(232,236,240,.86)';
  g.fillStyle = paintW;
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
    } else {        // 背向镜头：路面上只留一道很细的阴影
      grid(); g.fillStyle = 'rgba(10,12,20,.28)';
      if (fixed === 'j') g.fillRect(a0, v - 0.11, a1 - a0, 0.035); else g.fillRect(v - 0.11, a0, 0.035, a1 - a0);
    }
  };
  for (const [a0, a1] of [[0, 7], [9, N]]) {
    curb('j', 7, a0, a1, -1); curb('i', 7, a0, a1, -1);
    curb('j', 9, a0, a1, +1); curb('i', 9, a0, a1, +1);
  }
  grid();

  // 7) 地块：已解锁的画地基和接地阴影；未解锁的画成空地 + 淡淡的「可解锁」
  for (const lot of LOTS) {
    if (lot.b) {
      g.save();
      g.shadowColor = 'rgba(8,10,24,.55)'; g.shadowBlur = 22 * R; g.shadowOffsetX = 6 * R; g.shadowOffsetY = 6 * R;
      g.fillStyle = 'rgba(20,22,34,.55)';
      g.fillRect(lot.i + 0.1, lot.j + 0.1, 1.8, 1.8);
      g.restore();
    } else {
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

  // 8) 路灯在地上投的暖光
  world();
  g.save(); g.globalCompositeOperation = 'lighter';
  for (const p of props) if (p.kind === 'lamp') {
    const c = P(p.i, p.j);
    const x = c.x + 18, y = c.y + 4;
    g.save(); g.translate(x, y); g.scale(1, 0.5);
    const rg = g.createRadialGradient(0, 0, 0, 0, 0, 78);
    rg.addColorStop(0, 'rgba(255,196,130,.20)'); rg.addColorStop(0.5, 'rgba(255,180,110,.07)'); rg.addColorStop(1, 'rgba(255,170,100,0)');
    g.fillStyle = rg; g.fillRect(-80, -80, 160, 160);
    g.restore();
  }
  g.restore();

  // 9) 地图边缘渐隐到雾里
  grid();
  const fog = META.skyline.fog;
  const fade = (x0, y0, x1, y1) => {
    const lg = g.createLinearGradient(x0, y0, x1, y1);
    lg.addColorStop(0, `rgba(${fog},1)`); lg.addColorStop(0.45, `rgba(${fog},.55)`); lg.addColorStop(1, `rgba(${fog},0)`);
    g.fillStyle = lg; g.fillRect(0, 0, N, N);
  };
  fade(0, 0, 3.2, 0); fade(0, 0, 0, 3.2); fade(N, 0, N - 3.2, 0); fade(0, N, 0, N - 3.2);

  $world.appendChild(cv);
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
function herringbone(g, pathFn) {
  const w = 0.125;
  g.save(); pathFn(); g.clip();
  g.beginPath();
  for (let k = -60; k <= 60; k++) for (let n = -20; n <= 170; n++) {
    const ox = n * w + 2 * k * w, oy = n * w - 2 * k * w;
    if (ox < 9.5 || oy < 9.5 || ox > N + 0.5 || oy > N + 0.5) continue;
    g.rect(ox, oy, 2 * w, w);           // 横砖
    g.rect(ox, oy + w, w, 2 * w);       // 竖砖
  }
  g.strokeStyle = 'rgba(92,62,58,.30)'; g.lineWidth = 0.011; g.stroke();
  g.restore();
}

// =====================================================================
// 立体物件
// =====================================================================
function makeObj({ src, left, top, w, h, fp, cls = '' }) {
  const el = document.createElement('div');
  el.className = 'tw-obj ' + cls;
  el.style.width = w + 'px'; el.style.height = h + 'px';
  el.style.transform = `translate(${left}px,${top}px)`;
  if (src) { const im = src instanceof HTMLCanvasElement ? src : Object.assign(new Image(), { src: src.src, draggable: false, alt: '' }); el.appendChild(im); }
  const o = { el, left, top, w, h, fp, depth: fp.i0 + fp.i1 + fp.j0 + fp.j1 };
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
    const o = makeObj({ src: base, left, top, w: W, h: H, cls: 'tw-bld', fp: { i0: lot.i, i1: lot.i + 2, j0: lot.j, j1: lot.j + 2 } });
    if (IMG[lot.b + '.lit']) {
      const lit = Object.assign(new Image(), { src: IMG[lot.b + '.lit'].src, alt: '', draggable: false });
      lit.className = 'tw-lit';
      lit.style.setProperty('--dur', rand(7, 11).toFixed(1) + 's');
      lit.style.setProperty('--delay', (-rand(0, 10)).toFixed(1) + 's');
      o.el.appendChild(lit);
    }
    if (base.__sign) o.el.appendChild(base.__sign);   // 招牌在灯光层上面，不跟着呼吸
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
    const ax = p.flip ? 1 - m.ax : m.ax;
    const r = p.kind === 'fountain' ? 0.9 : p.kind === 'bikes' ? 0.42 : p.kind === 'tree' ? 0.22 : 0.12;
    const o = makeObj({
      src: IMG[p.kind], left: c.x - ax * W, top: c.y - m.ay * H, w: W, h: H,
      cls: `tw-prop tw-${p.kind}${p.flip ? ' tw-flip' : ''}${p.kind === 'tree' ? ' tw-sway' : ''}`,
      fp: { i0: p.i - r, i1: p.i + r, j0: p.j - r, j1: p.j + r },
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
    if (p.kind === 'fountain') fountainObj = o;
    if (p.kind === 'bikes') bikesObj = o;
  }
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

// 便利店：招牌位置用代码写店名「ほしマート」（贴在橙色条纹的门头上，跟着墙面的等距斜度）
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
    g.setTransform(1, s.slope, 0, 1, 0, 0);           // 墙面坐标：横向沿墙，竖直不变
    const w = s.u1 - s.u0, h = s.v1 - s.v0, L = s.lit;
    const panel = g.createLinearGradient(0, s.v0, 0, s.v1);
    panel.addColorStop(0, `rgb(${255 * L | 0},${250 * L | 0},${242 * L | 0})`); panel.addColorStop(1, `rgb(${236 * L | 0},${228 * L | 0},${216 * L | 0})`);
    g.fillStyle = panel; g.fillRect(s.u0, s.v0, w, h);
    g.fillStyle = `rgb(${236 * L | 0},${124 * L | 0},${48 * L | 0})`;     // 上下两道橙边
    g.fillRect(s.u0, s.v0, w, h * 0.12); g.fillRect(s.u0, s.v1 - h * 0.12, w, h * 0.12);
    g.font = `800 ${Math.round(h * 0.56)}px "Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans CJK JP","Yu Gothic","PingFang SC",system-ui,sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = `rgb(${226 * L | 0},${106 * L | 0},${34 * L | 0})`;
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
  o.el.appendChild(cv);
  const g = cv.getContext('2d');
  const sx = (262 / 520) * o.w, sy = (25 / 338) * o.h + UP;            // 喷口
  const wx = (260 / 520) * o.w, wy = (138 / 338) * o.h + UP;           // 水面中心
  const rx = (160 / 520) * o.w, ry = (58 / 338) * o.h;
  const parts = [], rings = [];
  const glints = Array.from({ length: 16 }, () => ({ a: rand(0, Math.PI * 2), r: rand(0.45, 0.92), sp: rand(-0.12, 0.12), ph: rand(0, 6.28), f: rand(0.6, 1.4), len: rand(4, 9) }));
  let last = performance.now(), acc = 0, visible = true;
  new IntersectionObserver((es) => { visible = es[0].isIntersecting; }).observe(cv);

  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!visible) return;
    g.setTransform(RES, 0, 0, RES, 0, 0);
    g.clearRect(0, 0, o.w, o.h + UP);
    g.globalCompositeOperation = 'lighter';
    const t = now / 1000;

    // 水面波光
    g.save(); g.beginPath(); g.ellipse(wx, wy, rx, ry, 0, 0, Math.PI * 2); g.clip();
    for (const s of glints) {
      s.a += s.sp * dt;
      const x = wx + Math.cos(s.a) * rx * s.r, y = wy + Math.sin(s.a) * ry * s.r;
      if (Math.abs(x - wx) < rx * 0.26 && y < wy + ry * 0.2) continue; // 中间的喷泉台挡着
      const al = Math.max(0, Math.sin(t * s.f + s.ph)) * 0.28;
      if (al < 0.01) continue;
      g.fillStyle = `rgba(214,230,255,${al})`;
      g.beginPath(); g.ellipse(x, y, s.len, 0.9, 0, 0, Math.PI * 2); g.fill();
    }
    g.restore();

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
      if (p.vy > 0 && p.y >= p.land) { if (Math.random() < 0.18) rings.push({ x: p.x, y: p.land, t: 0 }); parts.splice(k, 1); continue; }
      const a = p.vy < 0 ? 0.5 : 0.36;
      g.fillStyle = `rgba(222,236,255,${a})`;
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill();
    }
    // 水柱芯：一道很淡的竖光
    const cg = g.createLinearGradient(0, sy - 58, 0, sy);
    cg.addColorStop(0, 'rgba(210,228,255,0)'); cg.addColorStop(1, 'rgba(210,228,255,.22)');
    g.fillStyle = cg; g.fillRect(sx - 2.2, sy - 58, 4.4, 58);
    // 落点涟漪
    g.lineWidth = 0.8;
    for (let k = rings.length - 1; k >= 0; k--) {
      const r = rings[k]; r.t += dt;
      if (r.t > 0.8) { rings.splice(k, 1); continue; }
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
const BOUND = { x0: -N * HX * 0.86, x1: N * HX * 0.86, y0: -640, y1: N * TH };
const SKY_K = 0.3, SKY_ANCHOR_Y = 40;
let skyOff = { s: 1 }, rafPending = false, idleTimer = 0;

function measure() {
  V.vw = $town.clientWidth; V.vh = $town.clientHeight;
  V.minS = Math.max(V.vw / (BOUND.x1 - BOUND.x0), V.vh / (BOUND.y1 - BOUND.y0));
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
}
function setupView() {
  measure();
  V.s = clamp(Math.min(V.vw / 1250, V.vh / 820), V.minS, 1.0);
  const cx = 40, cy = 560;                    // 默认看路口和广场
  V.tx = V.vw / 2 - cx * V.s; V.ty = V.vh / 2 - cy * V.s;
  clampView();
  skyOff = { s: V.s };
  apply();
  addEventListener('resize', () => { measure(); clampView(); request(); });
  window.__town = { V, zoomAt, clampView, apply, tap };   // 调试 / 自动测试用
}
function request() { if (!rafPending) { rafPending = true; requestAnimationFrame(() => { rafPending = false; apply(); }); } }
function apply() {
  $world.style.transform = `translate3d(${V.tx}px,${V.ty}px,0) scale(${V.s})`;
  // 天际线：位移只有街区的 0.3 倍；缩放也只跟一部分
  const cx = V.vw / 2, cy = V.vh / 2;
  // 参考位置取「拖到最上面」那一刻：那时天际线底边正好压在地图最远角后面；往下拖时它只跟 0.3 倍
  const tyTop = Math.max(-BOUND.y0 * V.s, V.vh - BOUND.y1 * V.s);
  const kx = cx + (V.tx - cx) * SKY_K;
  const kb = tyTop + SKY_ANCHOR_Y * V.s + (V.ty - tyTop) * SKY_K;
  const zs = Math.pow(V.s / skyOff.s, 0.35);
  const skW = (V.vw + 2 * SKY_K * (BOUND.x1 * V.s + V.vw / 2)) * 1.12 * zs;
  const iw = META.skyline.w, ih = META.skyline.h, k = skW / iw;
  $sky.style.width = iw + 'px'; $sky.style.height = ih + 'px';
  $sky.style.transform = `translate3d(${kx - skW / 2}px,${kb - ih * k}px,0) scale(${k})`;
  // 自行车：缩小时换低清版 + 轻柔化，细辐条不闪
  const far = V.s * (window.devicePixelRatio || 1) * PROP_W.bikes < 150;
  if (far !== apply.far) {
    apply.far = far; $world.classList.toggle('far', far);
    const im = bikesObj?.el.querySelector('img'); if (im) im.src = ASSET + (far ? 'bikes.lo.webp' : 'bikes.webp');
  }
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

// =====================================================================
// 输入
// =====================================================================
function bindInput() {
  const ptrs = new Map();
  let start = null, pinch = null, vel = { x: 0, y: 0 }, lastMove = 0, glide = 0;
  const pt = (e) => { const r = $town.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  $town.addEventListener('pointerdown', (e) => {
    $town.setPointerCapture(e.pointerId);
    cancelAnimationFrame(glide);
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
    zoomAt(p.x, p.y, V.s * Math.exp(-e.deltaY * k));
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
    const u = (wx - o.left) / o.w, v = (wy - o.top) / o.h;
    if (u < 0 || v < 0 || u >= 1 || v >= 1) return false;
    if (!o.mask) return true;
    return o.mask.m[(v * o.mask.mh | 0) * o.mask.mw + (u * o.mask.mw | 0)] > 60;
  });
  if (hit) return showBuilding(hit);
  const { i, j } = toGrid(wx, wy);
  const lot = LOTS.find((l) => !l.b && i >= l.i && i < l.i + 2 && j >= l.j && j < l.j + 2);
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
