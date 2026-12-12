// NOVA 展馆：两种看卡方式 + 「换个样子」形变过渡
// 弧形排列与聚光排列的几何参数改编自「夏夏的AI灵感」第 23 期开源组件
// 《弧形焦点画廊》《聚光人像轮播》（MIT License，© 2026 夏夏的AI灵感）。
// 两种排列共用同一组卡片：每帧分别算出两种布局，再按形变进度 morph 逐卡插值。
import { CARD_POOL } from './cards-config.js';
import { FUSE_NEED, RARITY_CN, EGG_PITY, getState, cardStock, canFuse } from './nova-store.js';
import { eggSvg } from './nova-art.js';
import { TIERS, BODIES, bodyOf, styleClass, faceVars, depthHtml, depthParts, popHtml, surfaceHtml, signHtml, writeSign } from './card-style.js';
import { wheelTick, wheelSettle, inspectOpen, inspectClose, inspectFlip, inspectEdge, inspectGlint, explodeOut, explodeIn } from './nova-sfx.js';

const N = CARD_POOL.length;
const MODE_KEY = 'nova-hall-mode';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/* ---------- 实体收藏卡 ----------
   所有卡同一种形态：一张很薄的卡，印一圈金属外框（底边稍宽，印编号），竖版 2:3。
   材质按稀有度：普通哑光银、稀有蓝银拉丝、闪卡全息边、超稀有烫金边 + 满版暗纹镭射、秘藏黑金边 + 碎钻。 */
const SLAB_BW = 0.05; // 外框宽度 = 卡宽 × 5%（底边 × 1.7）
// 展馆里上、左、右三边的框只留一半宽，底边（印编号那条）保持原来的高度：--bb = --bw × 1.7 / SIDE_K
const SIDE_K = 0.5;
const CARD_T = 0.012; // 检视时卡的厚度 = 卡宽 × 1.2%：真实但很薄
const CARD_AR = 1.5; // 高 / 宽 = 3 / 2
// 卡的外形以卡背原图最外圈的金线为准：圆角半径约为卡宽的 1.9%（四个角接近直角）。轮盘、大图、拆解叠层、卡厚侧边都用它
const CARD_RK = 11 / 577;
// 卡画：有整幅插画（cardArt）就用插画，否则用角色立绘
const artOf = (def) => def.cardArt || def.character?.image || 'assets/characters/mascot.png';
const BACK_IMG = 'assets/cards/back.webp';
const RCODE = { common: 'C', rare: 'R', holo: 'HR', ultra: 'UR', secret: 'SP' };
const CRAFT = { common: 'matte', rare: 'brush', holo: 'holo', ultra: 'gold', secret: 'onyx' };
function slabParts(def) {
  const n = String(CARD_POOL.indexOf(def) + 1).padStart(2, '0');
  return `<span class="sl-sweep"></span><span class="sl-rim"></span><span class="sl-ticks"></span>
    <span class="sl-cap"><i>◆ ${RCODE[def.rarity]}</i><b class="foil-text">NOVA-${n} // ${esc(def.name.toUpperCase())}</b><i>S01</i></span>`;
}

/* 一张卡面 = 屏幕上的图 + 这层 WebGL：纸纹噪点、外框压凸和内侧倒角、局部镭射（只在外框 / 名字栏 / 背景暗纹，脸上没有）、
   一层很淡的覆膜清漆、跟着角度斜着扫过的一道柔光。正反两面用同一套，换的只是区域图和压凸图。
   光照只为小角度（±5°）设计：环境里有一条斜向的长灯带，卡面倾斜几度，它的倒影就从卡面上扫过去。 */
const VS = `attribute vec2 a; varying vec2 vUv; void main(){ vUv = vec2(a.x * .5 + .5, .5 - a.y * .5); gl_Position = vec4(a, 0., 1.); }`;
const FS = `precision highp float;
varying vec2 vUv;
uniform sampler2D uMap, uEmb;
uniform vec2 uSize; uniform float uPx, uK, uRad, uEmbK, uGloss, uBrush, uHoloK, uBev, uMatte, uPrism, uRest;
uniform vec3 uTx, uTy, uN, uEye, uL1, uK1, uTint;
uniform int uPat;
float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 h2(vec2 p){ float a = h1(p); return vec2(a, h1(p + a + 17.1)); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h1(i), h1(i + vec2(1., 0.)), f.x), mix(h1(i + vec2(0., 1.)), h1(i + 1.), f.x), f.y); }
vec3 spectral(float w){ float x = clamp((w - 400.) / 300., 0., 1.);
  vec3 t = vec3(3.54541723, 2.86670055, 2.29421995) * (x - vec3(0.69548916, 0.49416934, 0.28269708));
  return clamp(1. - t * t - vec3(0.02320775, 0.15936245, 0.53520021), 0., 1.); }
vec4 over(vec4 t, vec4 b){ return t + b * (1. - t.a); }
const vec2 BD = vec2(.62, .78);          // 灯带的法向：倒影是一条从右上到左下的斜带
float bandAt(vec3 r, float c, float w){ float s = dot(r.xy, BD) - c; return exp(-s * s / (w * w)); }
void main(){
  vec2 px = vUv * uSize;
  vec3 P = uTx * (px.x - uSize.x * .5) + uTy * (px.y - uSize.y * .5);
  vec3 V = normalize(uEye - P);
  if (dot(uN, V) <= 0.) { gl_FragColor = vec4(0.); return; }
  vec4 mp = texture2D(uMap, vUv);
  float holoL = mp.r * uK, metal = mp.g, holoS = mp.b * uK;
  // 法线：压凸（外框、名字栏、烫金字，坡度事先算好）+ 卡边一圈圆润倒角 + 极细的纸面起伏
  vec2 t = -(texture2D(uEmb, vUv).rg * 255. - 128.) / 400. * uEmbK * uK;
  vec2 c = px - uSize * .5, q = abs(c) - (uSize * .5 - uRad);
  float sd = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - uRad;
  // 卡边倒角：薄卡 2.4px 一圈圆边，厚框金属卡是一道更宽的斜面
  if (sd > -uBev) { vec2 dir = q.x > 0. && q.y > 0. ? normalize(q) * sign(c) : q.x > q.y ? vec2(sign(c.x), 0.) : vec2(0., sign(c.y));
    t += dir * (1. - smoothstep(0., uBev, -sd)) * mix(.55, .9, step(3., uBev)); }
  float pn = vn(px * .9) * .55 + vn(px * .31 + 3.1) * .45;
  t += (vec2(vn(px * .7 + 11.), vn(px * .7 + 23.)) - .5) * .018;
  vec3 n = normalize(uN + uTx * t.x + uTy * t.y);
  vec3 r = reflect(-V, n);
  // 灯带在卡外两侧（正放时看不到），卡一倾斜，它的倒影就斜着扫过卡面：一道柔和的渐变扫光（没有硬边）
  float sv = dot(r.xy, BD);
  float band = .42 * (exp(-pow((sv - .27) / .075, 2.)) + .8 * exp(-pow((sv + .29) / .075, 2.)));
  float wide = exp(-pow((sv - .27) / .16, 2.)) + .8 * exp(-pow((sv + .29) / .16, 2.));
  float F = .04 + .96 * pow(1. - max(dot(n, V), 0.), 5.);
  // 覆膜清漆：很淡，亮处略微发白；普通卡是哑光纸，几乎不反光
  vec3 spec = vec3(F * (band * 7. + wide * .3 + .06) * (1. - uMatte * .9));
  // 金属：竖拉丝。每一条竖纹朝向略有不同，光带横着扫过时一条条依次亮起；平时只看得出很淡的竖纹
  if (metal > .01) {
    float cj = h1(vec2(floor(px.x * 1.15), 3.7)), ck = h1(vec2(floor(px.x * .35), 9.1));
    float sx = r.x + (cj - .5) * .05 + (ck - .5) * .025;
    float w = mix(.11, .08, uGloss);
    float mb = exp(-pow((sx - .3) / w, 2.)) + .85 * exp(-pow((sx + .3) / w, 2.));
    float mw = exp(-pow((sx - .3) / .2, 2.)) + .85 * exp(-pow((sx + .3) / .2, 2.));
    float streak = .7 + .3 * cj;
    spec += uTint * metal * (mb * mix(.35, .8, uGloss) * streak + mw * .1 + .03 * streak);
  }
  // 倒角上的细亮线：只有斜面（外框内沿、卡边倒角、凸字）才对得上灯，很锐
  vec3 L = normalize(uL1 - P), H = normalize(L + V);
  float bev = max(0., pow(max(dot(n, H), 0.), 160.) - pow(max(dot(uN, H), 0.), 160.));
  spec += mix(vec3(1.), uTint, metal * .6) * bev * (1.1 - uMatte * .8);
  // 局部镭射：外框 / 名字栏是细密的菱形纹，背景是小星纹；颜色跟着倒影方向变
  float rv = dot(r.xy, BD);
  if ((uPat == 1 || uPat == 3) && holoL + holoS > .004) {
    vec2 g = vec2(px.x + px.y, px.x - px.y) * .7071 / 4.2; vec2 fg = abs(fract(g) - .5);
    float lat = .06 + .94 * smoothstep(.34, .49, max(fg.x, fg.y));
    vec2 sc = px / 17.; vec2 ci = floor(sc); vec2 lp = (fract(sc) - .5) * 17. + (h2(ci) - .5) * 7.;
    vec2 d = abs(lp) / (2. + 3.2 * h1(ci + 4.));
    float star = (1. - smoothstep(.75, 1., sqrt(d.x) + sqrt(d.y))) * step(.55, h1(ci + 9.1));
    float patt = holoL * lat + holoS * star;
    float hue = fract(rv * 2.6 + dot(px, vec2(.55, -.35)) / uSize.x * .45 + .15);
    spec += spectral(400. + 300. * hue) * patt * (uRest + band * 2. + wide * .55) * uHoloK;
  }
  // 炫彩薄卡：整张彩虹棱镜光（细斜光栅 + 大片色带），颜色跟着角度流动；脸上的区域图是 0
  if (uPrism > 0. && holoL > .004) {
    float gl = abs(fract((px.x * .5 - px.y * .866) / 3.4) - .5);
    float grate = .55 + .45 * smoothstep(.12, .42, gl);
    float hue = fract(rv * 1.7 + (px.x + px.y * .6) / uSize.x * .55);
    spec += spectral(400. + 300. * hue) * holoL * grate * (.16 + wide * .9 + band * 1.6) * uPrism;
  }
  // 碎钻：一粒粒小晶面，各自朝向不同，转到对上灯带或主灯才闪一下
  if (uPat >= 2 && holoL + holoS > .004) {
    vec2 cell = floor(px / 3.6); vec2 fp = cell * 3.6 + .7 + h2(cell) * 2.2;
    float disc = smoothstep(.95, .35, length(px - fp)), keep = step(h1(cell + 7.7), (holoL + holoS * .6));
    vec2 tl = (h2(cell + 5.3) - .5) * .8; vec3 fn = normalize(n + uTx * tl.x + uTy * tl.y);
    vec3 rf = reflect(-V, fn);
    float sp = bandAt(rf, -.04, .025) * 2.2 + pow(max(dot(fn, H), 0.), 400.) * 2.;
    spec += mix(vec3(1., .95, .85), spectral(410. + 280. * h1(cell + 2.2)), .35) * sp * disc * keep * uHoloK;
  }
  // 纸纹和细噪点（很淡）+ 压凸的明暗
  float pg = (pn - .5) * .05 + (h1(floor(px / uPx) + .37) - .5) * .028;
  vec4 o = pg > 0. ? vec4(vec3(pg), pg) : vec4(0., 0., 0., -pg);
  float sh = (dot(n, uK1) - dot(uN, uK1)) * .7;
  o = over(sh > 0. ? vec4(vec3(sh), sh) : vec4(0., 0., 0., -sh * 1.1), o);
  vec3 col = 1. - exp(-spec);
  gl_FragColor = over(vec4(col, max(max(col.r, col.g), col.b)), o);
}`;

function makeGL(canvas) {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: false });
  if (!gl) return null;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
  const bf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const U = new Proxy({}, { get: (_, n) => gl.getUniformLocation(pr, n) });
  const mk = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255])); return t; };
  // 正面：区域图 + 压凸；卡背：区域图 + 压凸
  const tex = { mapF: mk(), embF: mk(), mapB: mk(), embB: mk() };
  gl.uniform1i(U.uMap, 0); gl.uniform1i(U.uEmb, 1);
  return { gl, U, tex };
}
function texUpload(t, src, unit) {
  const { gl } = foil.glx;
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
  if (src instanceof HTMLCanvasElement) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, src.w, src.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src.data);
  gl.activeTexture(gl.TEXTURE0);
}
// 压凸：画布的透明度当高度，算好每个像素的坡度（每 CSS 像素的高度变化）放进 R/G，128 = 平
function slopeOf(c, S) {
  const w = c.width, h = c.height;
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data, out = new Uint8Array(w * h * 4);
  const k = (400 * S) / (2 * 255);
  for (let y = 0; y < h; y++) {
    const y0 = y > 0 ? y - 1 : y, y1 = y < h - 1 ? y + 1 : y;
    for (let x = 0; x < w; x++) {
      const x0 = x > 0 ? x - 1 : x, x1 = x < w - 1 ? x + 1 : x, i = (y * w + x) * 4;
      out[i] = Math.max(0, Math.min(255, 128 + (d[(y * w + x1) * 4 + 3] - d[(y * w + x0) * 4 + 3]) * k));
      out[i + 1] = Math.max(0, Math.min(255, 128 + (d[(y1 * w + x) * 4 + 3] - d[(y0 * w + x) * 4 + 3]) * k));
      out[i + 3] = 255;
    }
  }
  return { w, h, data: out };
}
const FLAT = { w: 1, h: 1, data: new Uint8Array([128, 128, 0, 255]) };
const NONE = { w: 1, h: 1, data: new Uint8Array([0, 0, 0, 255]) };
function starPath(g, x, y, r) { g.beginPath(); for (const [a, b] of [[50, 6], [61, 39], [94, 50], [61, 61], [50, 94], [39, 61], [6, 50], [39, 39]]) g.lineTo(x + ((a - 50) / 44) * r, y + ((b - 50) / 44) * r); g.closePath(); }
// 元素在卡面里的位置（offsetLeft 链，不受 3D 旋转影响）
function offIn(el, face) {
  let x = 0, y = 0;
  for (let e = el; e && e !== face; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}
// 把一段 DOM 文字按同样的字体画进画布（烫金字的压凸用）
function drawTextEl(g, el, face) {
  if (!el || !el.textContent.trim() || !el.getClientRects().length) return;
  const b = offIn(el, face), cs = getComputedStyle(el);
  g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  g.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  // 角标有内边距：字从内容区开始画
  const pl = parseFloat(cs.paddingLeft) || 0;
  g.fillText(el.textContent.trim(), b.x + pl, b.y + b.h / 2);
}

// 每级特效不在这里另写：直接读 card-style.js 的 TIERS（和轮盘、抽卡用的是同一份）。
// pat 是镭射样式的位标记：1 = 全息光栅（TIERS.holo > 0），2 = 碎钻（TIERS.glitter）
const LOOK = Object.fromEntries(Object.entries(TIERS).map(([k, t]) => [k, {
  ...t.gl, brush: t.brush, pat: (t.holo ? 1 : 0) | (t.glitter ? 2 : 0),
}]));
const lookOf = (def) => LOOK[def.rarity] || LOOK.common;
const bodyDims = (def) => BODIES[bodyOf(def)];

const foil = { canvas: null, glx: null, key: '', back: null, bkey: '', bTimer: 0, fTimer: 0, t0: 0, dpr: 1, backCache: null };
function foilCanvas() {
  if (foil.canvas) return foil.canvas;
  const c = document.createElement('canvas');
  c.className = 'ins-gl';
  c.setAttribute('aria-hidden', 'true');
  foil.canvas = c;
  try {
    foil.glx = makeGL(c);
    // 先画一次 1×1，让浏览器把着色器真正编译好（不然第一次点开卡时才编译，会顿一下）
    if (foil.glx) { foil.glx.gl.viewport(0, 0, 1, 1); foil.glx.gl.drawArrays(foil.glx.gl.TRIANGLE_STRIP, 0, 4); }
  } catch (e) {
    foil.glx = null;
  }
  return c;
}
function foilSize(w, h) {
  const c = foil.canvas;
  const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(520000 / Math.max(1, w * h)));
  const cw = Math.round(w * dpr);
  const ch = Math.round(h * dpr);
  if (c.width !== cw || c.height !== ch) {
    c.width = cw;
    c.height = ch;
  }
  foil.glx?.gl.viewport(0, 0, cw, ch);
  foil.dpr = dpr;
}
const idle = (f, t = 500) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: t }) : setTimeout(f, 120));
const unidle = (id) => id && (window.cancelIdleCallback || clearTimeout)(id);
function foilClearMap() {
  if (!foil.glx) return;
  const T = foil.glx.tex;
  texUpload(T.mapF, NONE, 0);
  texUpload(T.embF, FLAT, 1);
  foil.key = '';
  foil.bkey = '';
  unidle(foil.fTimer);
  unidle(foil.bTimer);
  foil.fTimer = foil.bTimer = 0;
}
// 正面区域图（不透明画布，各通道相加）：R = 菱形纹镭射（外框 / 名字栏），G = 外框金属，B = 背景星纹镭射；人物 / 脸上全部清掉
function foilBuildMap(card, def, locked) {
  if (!foil.glx) return;
  const front = card.querySelector('.ins-front');
  const W = front.offsetWidth;
  const H = front.offsetHeight;
  const key = `${def.id}|${locked}|${W}x${H}`;
  if (key === foil.key) return;
  const img = front.querySelector('.ins-art img');
  if (!img || !img.complete || !img.naturalWidth) return; // 图还没解码，下一帧再试
  const bw = parseFloat(card.style.getPropertyValue('--bw')) || 0;
  const bb = bw * 1.7 / SIDE_K;
  const rad = parseFloat(card.style.getPropertyValue('--rad')) || 24;
  const rin = rad * 0.42;
  const lk = lookOf(def);
  const body = bodyOf(def);
  const mc = document.createElement('canvas');
  mc.width = Math.round(W);
  mc.height = Math.round(H);
  const g = mc.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  const ch = (r, gg, b) => `rgb(${Math.round(r * 255)},${Math.round(gg * 255)},${Math.round(b * 255)})`;
  const win = (fill) => { g.fillStyle = fill; g.beginPath(); g.roundRect(bw, bw, W - 2 * bw, H - bw - bb, rin); g.fill(); };
  // 外框（整张减去画窗）
  g.fillStyle = ch(locked ? 0 : body === 'prism' ? 0.9 : lk.frame, lk.rimOnly || !lk.metal ? 0 : 1, 0);
  g.beginPath(); g.roundRect(0, 0, W, H, rad); g.roundRect(bw, bw, W - 2 * bw, H - bw - bb, rin); g.fill('evenodd');
  if (lk.rimOnly) { // 黑金边：只有那一圈金边是金属
    const rw = bw * 0.4;
    g.strokeStyle = ch(0, 1, 0); g.lineWidth = rw * 2; g.beginPath(); g.roundRect(0, 0, W, H, rad); g.stroke();
  }
  if (!locked) {
    if (lk.bg) win(ch(0, 0, lk.bg));
    if (body === 'prism') win(ch(0.85, 0, 0)); // 炫彩：整张都是棱镜光
    if (body === 'metal' && lk.metal) win(ch(0, 0.28, 0)); // 全金属：画印在拉丝金属上
    // 人物：立绘按轮廓整只清掉；整幅插画只清脸附近一圈
    const art = front.querySelector('.ins-art');
    const A = offIn(art, front);
    g.globalCompositeOperation = 'darken';
    if (def.cardArt) {
      const k = Math.max(A.w / img.naturalWidth, A.h / img.naturalHeight);
      const dx = (A.w - img.naturalWidth * k) * 0.5, dy = (A.h - img.naturalHeight * k) * 0.28;
      const f = def.faceAt || { x: 0.5, y: 0.2 };
      const fx = A.x + dx + f.x * img.naturalWidth * k, fy = A.y + dy + f.y * img.naturalHeight * k, fr = A.w * 0.24;
      const gr = g.createRadialGradient(fx, fy, fr * 0.45, fx, fy, fr);
      gr.addColorStop(0, 'rgba(0,255,0,1)'); gr.addColorStop(1, 'rgba(0,255,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    } else {
      const sc = Math.min(img.offsetWidth / img.naturalWidth, img.offsetHeight / img.naturalHeight);
      const iw = img.naturalWidth * sc, ih = img.naturalHeight * sc;
      const o = document.createElement('canvas'); o.width = mc.width; o.height = mc.height;
      const og = o.getContext('2d');
      og.filter = 'blur(1.5px)';
      og.drawImage(img, A.x + img.offsetLeft + (img.offsetWidth - iw) / 2, A.y + img.offsetTop + (img.offsetHeight - ih) / 2, iw, ih);
      og.globalCompositeOperation = 'source-in'; og.fillStyle = 'rgb(0,255,0)'; og.fillRect(0, 0, W, H);
      g.drawImage(o, 0, 0);
    }
    g.globalCompositeOperation = 'source-over';
    // 名字栏：底色清掉再上菱形纹
    // 烫金角标：字形按金属算（和金属拉丝同一套反光），转到对光时字面闪一下
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = ch(0, 1, 0);
    for (const el of front.querySelectorAll('.hc-rarity, .hc-count')) drawTextEl(g, el, front);
    const pl = front.querySelector('.ins-plate');
    if (pl && pl.getClientRects().length && lk.plate) { const b = offIn(pl, front); g.globalCompositeOperation = 'lighter'; g.fillStyle = ch(lk.plate, 0, 0); g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 10); g.fill(); }
  }
  texUpload(foil.glx.tex.mapF, mc, 0);
  // 压凸：外框比画窗高一点（内沿是一道倒角），名字栏略高，烫金字凸起
  const ec = document.createElement('canvas');
  ec.width = Math.round(W);
  ec.height = Math.round(H);
  const eg = ec.getContext('2d', { willReadFrequently: true });
  eg.fillStyle = '#fff';
  eg.filter = 'blur(1.4px)';
  eg.beginPath(); eg.rect(-4, -4, W + 8, H + 8); eg.roundRect(bw, bw, W - 2 * bw, H - bw - bb, rin); eg.fill('evenodd');
  const pl = front.querySelector('.ins-plate');
  if (pl && pl.getClientRects().length) { const b = offIn(pl, front); eg.globalAlpha = 0.45; eg.filter = 'blur(1px)'; eg.beginPath(); eg.roundRect(b.x, b.y, b.w, b.h, 10); eg.fill(); }
  eg.globalAlpha = 1; eg.filter = 'blur(0.5px)';
  for (const el of front.querySelectorAll('.ins-plate strong, .sl-cap b, .hc-rarity, .hc-count')) drawTextEl(eg, el, front);
  texUpload(foil.glx.tex.embF, slopeOf(ec, 1), 1);
  foil.key = key;
  foil.t0 = performance.now(); // 镭射和压凸在 0.35 秒里淡入
}
// 灯和眼睛：灯的距离按卡宽等比，眼睛就是 .ins-wrap 的透视距离
const PERSP = 1400;
const rotOf = (rx, ry) => {
  const a = (rx * Math.PI) / 180;
  const b = (ry * Math.PI) / 180;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  return ([x, y, z]) => {
    const x1 = x * cb + z * sb;
    const z1 = -x * sb + z * cb;
    return [x1, y * ca - z1 * sa, y * sa + z1 * ca];
  };
};
const lights = (w) => {
  const k = w / 300;
  return [[-0.55 * 1300 * k, -0.5 * 1300 * k, 0.67 * 1300 * k], [0.6 * 1500 * k, -0.45 * 1500 * k, 0.66 * 1500 * k]];
};
// 画一面：side = 1 正面、-1 卡背
function drawSide(card, def, rx, ry, side) {
  const { gl, U, tex } = foil.glx;
  const W = card.offsetWidth;
  const H = card.offsetHeight;
  const T = parseFloat(card.style.getPropertyValue('--T')) || 0;
  foilSize(W, H);
  const R = rotOf(rx, ry);
  const off = R([0, 0, side * (T / 2 + 1)]);
  const rel = (p) => p.map((x, i) => x - off[i]);
  const [L1] = lights(W);
  const lk = side > 0 ? lookOf(def) : LOOK_BACK;
  const body = bodyOf(def);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, side > 0 ? tex.embF : tex.embB);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, side > 0 ? tex.mapF : tex.mapB);
  gl.uniform2f(U.uSize, W, H);
  gl.uniform1f(U.uPx, 1 / foil.dpr);
  gl.uniform3fv(U.uTx, R([side, 0, 0]));
  gl.uniform3fv(U.uTy, R([0, 1, 0]));
  gl.uniform3fv(U.uN, R([0, 0, side]));
  gl.uniform3fv(U.uEye, rel([0, 0, PERSP]));
  gl.uniform3fv(U.uL1, rel(L1));
  gl.uniform3fv(U.uK1, vnorm(L1));
  gl.uniform1f(U.uRad, parseFloat(card.style.getPropertyValue('--rad')) || 24);
  gl.uniform1f(U.uK, side > 0 ? clamp((performance.now() - foil.t0) / 350) : 1);
  gl.uniform1f(U.uEmbK, side > 0 ? 1.6 : 1.3);
  gl.uniform3fv(U.uTint, lk.tint);
  gl.uniform1f(U.uGloss, lk.gloss);
  gl.uniform1f(U.uBrush, lk.brush);
  gl.uniform1f(U.uHoloK, card.classList.contains('locked') && side > 0 ? 0 : lk.holoK);
  gl.uniform1i(U.uPat, lk.pat);
  gl.uniform1f(U.uRest, lk.rest ?? 0.1);
  gl.uniform1f(U.uBev, body === 'thick' ? Math.max(4, W * 0.016) : 2.4);
  gl.uniform1f(U.uMatte, lk.matte || 0);
  gl.uniform1f(U.uPrism, side > 0 && body === 'prism' && !card.classList.contains('locked') ? 0.9 : 0);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
function drawFoil(card, def, rx, ry) {
  if (foil.glx) drawSide(card, def, rx, ry, 1);
}

/* ---------- 卡背：所有卡同一张印好的卡背图，金线是烫金（压凸 + 金属反光 + 一点镭射），和正面同一层纸纹和覆膜 ---------- */
const LOOK_BACK = { tint: [1.0, 0.8, 0.45], gloss: 0.8, brush: 0, pat: 1, holoK: 0.45, rest: 0.1, matte: 0, metal: 1 };
function backCanvas(card) {
  if (!foil.back) {
    foil.back = document.createElement('canvas');
    foil.back.className = 'ins-glb';
    foil.back.setAttribute('aria-hidden', 'true');
  }
  foil.back.getContext('2d').clearRect(0, 0, foil.back.width, foil.back.height);
  card.querySelector('.ins-back').append(foil.back);
}
// 金线从卡背图里自动找出来（偏黄、够亮的像素），同一尺寸只算一次
// 卡背图的可见范围（按原图比例）：从最外圈金线的外沿裁起，金线外面的深色边距不要
const BACK_CROP = { x: 12 / 600, y: 10 / 900, w: 577 / 600, h: 872 / 900 };
function backBuildMap(card) {
  if (!foil.glx) return;
  const back = card.querySelector('.ins-back');
  const W = back.offsetWidth;
  const H = back.offsetHeight;
  const key = `${W}x${H}`;
  if (key === foil.bkey) return;
  const img = back.querySelector('.ins-back-img');
  if (!img || !img.complete || !img.naturalWidth) return;
  let cache = foil.backCache;
  if (!cache || cache.key !== key) {
    const w = Math.round(W), h = Math.round(H);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    // 和 CSS 里卡背图的裁切一致（最外圈金线正好落在卡边上），光泽才对得上
    const C = BACK_CROP;
    g.drawImage(img, C.x * img.naturalWidth, C.y * img.naturalHeight, C.w * img.naturalWidth, C.h * img.naturalHeight, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    const map = new Uint8Array(w * h * 4);
    const mask = g.createImageData(w, h);
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], gg = d[i + 1], b = d[i + 2];
      const gold = Math.max(0, Math.min(1, ((r - b) - 40) / 60)) * Math.max(0, Math.min(1, (r - 110) / 60));
      map[i] = gold * 160; map[i + 1] = gold * 255; map[i + 3] = 255;
      mask.data[i + 3] = gold * 255;
    }
    g.clearRect(0, 0, w, h); g.putImageData(mask, 0, 0);
    const ec = document.createElement('canvas'); ec.width = w; ec.height = h;
    const eg = ec.getContext('2d', { willReadFrequently: true });
    eg.filter = 'blur(0.6px)'; eg.drawImage(c, 0, 0);
    cache = foil.backCache = { key, map: { w, h, data: map }, emb: slopeOf(ec, 1) };
  }
  texUpload(foil.glx.tex.mapB, cache.map, 0);
  texUpload(foil.glx.tex.embB, cache.emb, 1);
  foil.bkey = key;
}
function drawBack(card, def, rx, ry) {
  if (!foil.glx || !foil.back) return;
  drawSide(card, def, rx, ry, -1);
  const bc = foil.back;
  if (bc.width !== foil.canvas.width || bc.height !== foil.canvas.height) { bc.width = foil.canvas.width; bc.height = foil.canvas.height; }
  const g = bc.getContext('2d');
  g.clearRect(0, 0, bc.width, bc.height);
  g.drawImage(foil.canvas, 0, 0);
}

const vnorm = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const hslRgb = (h, s, l) => {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map((x) => Math.round(x * 255));
};
function lightEdges(card, rx, ry) {
  const rarity = (card.className.match(/r-(\w+)/) || [])[1] || 'common';
  // 纸卡 / 炫彩卡的侧边是哑光纸芯；全金属和厚框金属卡的侧边是金属，会反光
  const metalSide = card.classList.contains('b-metal') || card.classList.contains('b-thick');
  const matte = !metalSide || rarity === 'common';
  const tint = metalSide
    ? { rare: [225, 230, 240], holo: [230, 234, 242], ultra: [255, 214, 140], secret: [255, 210, 130] }[rarity] || [210, 210, 210]
    : rarity === 'secret' ? [70, 64, 60] : [250, 247, 240];
  const W = card.offsetWidth;
  const H = card.offsetHeight;
  const T = parseFloat(card.style.getPropertyValue('--T')) || 0;
  const rot = rotOf(rx, ry);
  const eye = [0, 0, PERSP];
  const Ls = lights(W);
  const env = (p, n) => {
    const v = vnorm([eye[0] - p[0], eye[1] - p[1], eye[2] - p[2]]);
    const nv = vdot(n, v);
    if (nv <= 0) return 0;
    const r = [2 * nv * n[0] - v[0], 2 * nv * n[1] - v[1], 2 * nv * n[2] - v[2]];
    let s = matte ? 0.05 : 0.08 * Math.max(0, -r[1]);
    Ls.forEach((Lp, i) => {
      const w = i ? 0.55 : 1;
      const l = vnorm([Lp[0] - p[0], Lp[1] - p[1], Lp[2] - p[2]]);
      if (matte) s += w * 0.35 * Math.max(0, vdot(n, l));
      else {
        const c = Math.max(0, vdot(r, l));
        s += w * (c ** 260 * 1.2 + c ** 30 * 0.22);
      }
    });
    return Math.min(1, s);
  };
  const K = 9;
  const sides = [['gl', -1, 0, 180], ['gr', 1, 0, 180], ['gt', 0, -1, 90], ['gb', 0, 1, 90]];
  for (const el of card.querySelectorAll('.ins-edge > i')) {
    const d = +el.dataset.d;
    const z = (d * T) / 2;
    for (const [k, sx, sy, ang] of sides) {
      const n = rot([sx * Math.cos(d), sy * Math.cos(d), Math.sin(d)]);
      let stops = '';
      for (let i = 0; i < K; i++) {
        const t = i / (K - 1);
        const along = sx ? (t - 0.5) * H : (t - 0.5) * W;
        const p = rot([sx ? (sx * W) / 2 : along, sy ? (sy * H) / 2 : along, z]);
        const b = env(p, n);
        const c = tint === 'film' ? hslRgb(200 + 110 * d + 70 * t, 0.55, 0.78) : tint;
        stops += `${i ? ',' : ''}rgba(${c[0]},${c[1]},${c[2]},${b.toFixed(3)}) ${(t * 100).toFixed(1)}%`;
      }
      el.style.setProperty('--' + k, `linear-gradient(${ang}deg,${stops})`);
    }
  }
}

/* ---------- 两种布局（舞台坐标 1600 × 1200） ---------- */
// 弧形：卡片沿半径 658 的圆弧排开，弧顶放大回正，滑动时随速度轻倾
function arcLayout(d, vel) {
  const deg = d * 20.4;
  const th = (deg * Math.PI) / 180;
  const f = Math.exp(-d * d * 2.55);
  const s = 0.72 + 0.36 * f;
  return {
    x: 800 + Math.sin(th) * 658,
    y: 500 + 626 - Math.cos(th) * 658 - f * 38,
    w: 216 * s,
    h: 216 * CARD_AR * s,
    border: 216 * s * SLAB_BW,
    rot: deg * (1 - 0.86 * f) - vel * 3.6,
    op: (0.86 + 0.14 * f) * (1 - smoothstep(2.9, 3.85, Math.abs(d))),
    radius: 216 * s * CARD_RK,
    bright: lerp(0.86, 1, f),
    f,
  };
}

// 聚光：一条水平线，中间一张放大提亮并套白色画框，两侧压暗
function spotLayout(d) {
  const a = Math.abs(d);
  const f = Math.exp(-d * d * 4.2);
  const dist = a <= 1 ? a * 316 : 316 + (a - 1) * 246;
  return {
    x: 800 + Math.sign(d) * dist,
    y: 556 - f * 16,
    w: lerp(204, 320, f),
    h: lerp(204, 320, f) * CARD_AR,
    rot: 0,
    op: a > 2.75 ? 0 : 1 - smoothstep(1.9, 2.65, a),
    radius: lerp(204, 320, f) * CARD_RK,
    border: lerp(204, 320, f) * SLAB_BW,
    bright: lerp(0.52, 1.02, f),
    f,
  };
}

/* ---------- 状态 ---------- */
let root;
let world;
let info;
let cards = [];
let dots = [];
let visible = false;
let raf = 0;
let pos = 0;
let target = 0;
let vel = 0; // 给弧形倾斜用的归一化速度
let speed = 0; // 卡片/秒
let dragging = false;
let gliding = false;
const glide = { x0: 0, v0: 0, to: 0, w: 7, t0: 0 };
let samples = [];
let insp = null; // 检视中的卡片状态
let dragMoved = false;
let morph = 0; // 0 = 弧形，1 = 聚光
let morphTarget = 0;
let morphFrom = 0;
let morphT0 = 0;
let scale = 1;
let offX = 0;
let offY = 0;
let onFuse = () => {};
let onTrial = () => {};
let lastNearest = -1;
let tickSlot = 0; // 上一次响「嗒」时停在哪一格

try {
  morphTarget = morph = localStorage.getItem(MODE_KEY) === 'spot' ? 1 : 0;
} catch {}

const nearestIdx = () => ((Math.round(pos) % N) + N) % N;

/* ---------- 构建 ---------- */
function build() {
  root = document.createElement('section');
  root.className = 'nova-view hall-view';
  root.id = 'hallView';
  root.hidden = true;
  root.setAttribute('aria-label', '展馆');
  root.innerHTML = `
    <header class="hall-head">
      <div class="hall-title">
        <h2>展馆</h2>
        <div class="hall-stats" id="hallStats"></div>
      </div>
      <div class="hall-tools">
        <button type="button" class="nova-btn ghost hall-trial" id="hallTrial" title="预览用：送 3 枚孵化蛋和一批卡，不影响抽卡记录">体验礼包</button>
        <button type="button" class="nova-btn hall-morph" id="hallMorph">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path class="mi-arc" d="M3 16c3-7 15-7 18 0"/><path class="mi-line" d="M3 12h18"/><circle cx="12" cy="9" r="2.2"/></svg>
          <span>换个样子</span>
        </button>
      </div>
    </header>
    <div class="hall-stage" id="hallStage" tabindex="0" aria-label="卡片展示，左右拖动或用方向键切换">
      <div class="hall-world" id="hallWorld"></div>
      <div class="hall-info" id="hallInfo" aria-live="polite"></div>
    </div>
    <div class="hall-inspect" id="hallInspect" hidden>
      <div class="ins-wrap">
        <div class="ins-card" tabindex="0" role="button">
          <div class="ins-edge"><i data-d="-1.000" style="transform: translateZ(calc(var(--T, 0px) * -0.5000))"></i><i data-d="-0.833" style="transform: translateZ(calc(var(--T, 0px) * -0.4167))"></i><i data-d="-0.667" style="transform: translateZ(calc(var(--T, 0px) * -0.3333))"></i><i data-d="-0.500" style="transform: translateZ(calc(var(--T, 0px) * -0.2500))"></i><i data-d="-0.333" style="transform: translateZ(calc(var(--T, 0px) * -0.1667))"></i><i data-d="-0.167" style="transform: translateZ(calc(var(--T, 0px) * -0.0833))"></i><i data-d="0.000" style="transform: translateZ(calc(var(--T, 0px) * 0.0000))"></i><i data-d="0.167" style="transform: translateZ(calc(var(--T, 0px) * 0.0833))"></i><i data-d="0.333" style="transform: translateZ(calc(var(--T, 0px) * 0.1667))"></i><i data-d="0.500" style="transform: translateZ(calc(var(--T, 0px) * 0.2500))"></i><i data-d="0.667" style="transform: translateZ(calc(var(--T, 0px) * 0.3333))"></i><i data-d="0.833" style="transform: translateZ(calc(var(--T, 0px) * 0.4167))"></i><i data-d="1.000" style="transform: translateZ(calc(var(--T, 0px) * 0.5000))"></i></div>
          <div class="ins-face ins-front"></div>
          <div class="ins-face ins-back"></div>
          <div class="ins-layers"></div>
        </div>
      </div>
      <button type="button" class="ins-explode" aria-pressed="false" aria-label="拆解卡片" title="拆解卡片">
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <rect class="ix-a" x="4" y="9" width="14" height="18" rx="2.6"/>
          <rect class="ix-b" x="9" y="7" width="14" height="18" rx="2.6"/>
          <rect class="ix-c" x="14" y="5" width="14" height="18" rx="2.6"/>
        </svg>
      </button>
      <p class="ins-hint">点卡片翻面 · 在卡上拖动看光泽 · 点空白处返回</p>
    </div>`;
  document.body.append(root);
  world = root.querySelector('#hallWorld');
  info = root.querySelector('#hallInfo');

  cards = CARD_POOL.map((def, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `hall-card r-${def.rarity} f-card${def.cardArt ? ' has-art' : ''} ${styleClass(def)}`;
    el.style.cssText = faceVars(def);
    el.dataset.i = i;
    el.innerHTML = `
      <span class="hc-art"><img src="${esc(artOf(def))}" alt="" draggable="false"></span>
      <span class="hc-sheen"></span>${slabParts(def)}${surfaceHtml(def)}${def.rarity === 'common' ? '' : signHtml(def)}
      <span class="hc-rarity" title="${RARITY_CN[def.rarity]}">${RCODE[def.rarity]}</span>
      <span class="hc-count"></span>`;
    world.append(el);
    return { el, def, bwk: bodyDims(def).bw * SIDE_K / SLAB_BW, sheen: el.querySelector('.hc-sheen'), count: el.querySelector('.hc-count'), art: el.querySelector('.hc-art') };
  });

  info.innerHTML = `
    <div class="hi-row">
      <button type="button" class="hi-nav" data-step="-1" aria-label="上一张">‹</button>
      <div class="hi-body" id="hiBody"></div>
      <button type="button" class="hi-nav" data-step="1" aria-label="下一张">›</button>
    </div>
    <div class="hi-dots" id="hiDots">${CARD_POOL.map((d, i) => `<button type="button" data-dot="${i}" aria-label="第 ${i + 1} 张"></button>`).join('')}</div>`;
  dots = [...info.querySelectorAll('[data-dot]')];

  bind();
  refresh();
}

/* ---------- 轮盘运动 ----------
   松手后按临界阻尼弹簧的解析解滑行：x(t) = to + (A + B·t)·e^(−ωt)。
   甩得越快，预测落点越远（落点 ≈ 当前位置 + 速度 / ω），再取整到最近的卡片，
   于是卡片会像轮盘一样一路减速、最后稳稳停在某张卡上。 */
const GLIDE_W = 2.4; // 惯性滑行：越小滑得越远、停得越慢
const SNAP_W = 7; // 点按 / 方向键：干脆一点

function glideTo(to, v0, w) {
  glide.x0 = pos;
  glide.v0 = v0;
  glide.to = to;
  glide.w = w;
  glide.t0 = performance.now();
  target = to;
  gliding = true;
  wake();
}

function glideSample(now) {
  const t = (now - glide.t0) / 1000;
  const { x0, v0, to, w } = glide;
  const A = x0 - to;
  const B = v0 + w * A;
  const e = Math.exp(-w * t);
  return { x: to + (A + B * t) * e, v: (B - w * (A + B * t)) * e };
}

function step(delta) {
  const base = gliding ? glide.to : Math.round(pos);
  glideTo(base + delta, speed, SNAP_W);
}
function select(i) {
  const base = gliding ? glide.to : Math.round(pos);
  const cur = ((base % N) + N) % N;
  let diff = (((i - cur) % N) + N) % N;
  if (diff > N / 2) diff -= N;
  glideTo(base + diff, speed, SNAP_W);
}

function release() {
  // 用最近 100ms 的位移估算甩出去的速度
  const now = performance.now();
  samples = samples.filter((p) => now - p.t < 100);
  let v = 0;
  if (samples.length > 1) {
    const f = samples[0];
    const l = samples[samples.length - 1];
    if (l.t - f.t > 8) v = ((l.x - f.x) / (l.t - f.t)) * 1000;
  }
  v = clamp(v, -40, 40);
  samples = [];
  if (Math.abs(v) < 0.4) glideTo(Math.round(pos), v, SNAP_W);
  else glideTo(Math.round(pos + v / GLIDE_W), v, GLIDE_W);
}

function toggleMorph() {
  morphFrom = morph;
  morphTarget = morphTarget > 0.5 ? 0 : 1;
  morphT0 = performance.now();
  try {
    localStorage.setItem(MODE_KEY, morphTarget ? 'spot' : 'arc');
  } catch {}
  root.querySelector('#hallMorph').classList.toggle('to-arc', morphTarget === 1);
  root.dataset.mode = morphTarget ? 'spot' : 'arc';
  wake();
}

function bind() {
  const stage = root.querySelector('#hallStage');
  let startX = 0;
  let base = 0;
  const pxPerCard = () => scale * lerp(230, 270, morph);
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.hall-info button')) return;
    dragging = true;
    dragMoved = false;
    gliding = false; // 手按住：轮盘立刻停住
    startX = e.clientX;
    base = pos;
    samples = [{ t: performance.now(), x: pos }];
    stage._pid = e.pointerId;
  });
  stage.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    if (!dragMoved && Math.abs(dx) > 6) {
      dragMoved = true;
      try {
        stage.setPointerCapture(stage._pid);
      } catch {}
    }
    if (!dragMoved) return;
    pos = base - dx / pxPerCard();
    samples.push({ t: performance.now(), x: pos });
    if (samples.length > 12) samples.shift();
    wake();
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    if (dragMoved) release();
    else if (!gliding) glideTo(Math.round(pos), 0, SNAP_W);
    setTimeout(() => (dragMoved = false), 40);
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('click', (e) => {
    if (dragMoved) return;
    const c = e.target.closest('.hall-card');
    if (!c) return;
    const i = Number(c.dataset.i);
    select(i);
    openInspect(i);
  });
  stage.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'Enter') openInspect(nearestIdx());
    else return;
    e.preventDefault();
  });
  // 触控板横向滑动：当作一次拖拽，停手 90ms 后按速度惯性滑行
  stage.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaX) < Math.abs(e.deltaY) || Math.abs(e.deltaX) < 2) return;
      e.preventDefault();
      if (!stage._wheeling) {
        stage._wheeling = true;
        gliding = false;
        samples = [];
      }
      pos += e.deltaX / pxPerCard();
      samples.push({ t: performance.now(), x: pos });
      if (samples.length > 12) samples.shift();
      clearTimeout(stage._wt);
      stage._wt = setTimeout(() => {
        stage._wheeling = false;
        release();
      }, 90);
      wake();
    },
    { passive: false },
  );

  info.addEventListener('click', (e) => {
    const s = e.target.closest('[data-step]');
    if (s) return step(Number(s.dataset.step));
    const d = e.target.closest('[data-dot]');
    if (d) return select(Number(d.dataset.dot));
    const f = e.target.closest('[data-fuse]');
    if (f) return onFuse(CARD_POOL[Number(f.dataset.fuse)]);
  });
  root.querySelector('#hallMorph').addEventListener('click', toggleMorph);
  root.querySelector('#hallTrial').addEventListener('click', () => onTrial());
  addEventListener('resize', () => visible && (measure(), wake()));
  bindInspect();
}

/* ---------- 检视：放大、翻面、拖动倾斜 ---------- */
const TILT_Y = 14; // 拖动 / 手机倾斜最多转 14° 左右，高光和镭射颜色跟着走
const TILT_X = 13;
const EX_TY = 26; // 拆开后可以转得多一些，看清各层
const EX_TX = 20;
const EX_RX = 50; // 拆开后向后躺下的角度
const EX_RZ = -26; // 拆开后在平面内转的角度
const EX_TILT = 2.2; // 拆开后可以转得更多

// 信息牌的毛玻璃：牌子底下放一份模糊过的卡面（与卡面逐像素对齐），代替 backdrop-filter，翻转倾斜时不会闪
function plateGlass(def, locked) {
  return `<span class="plate-glass" aria-hidden="true"><span class="pg-art"><span class="ins-art-bg" style="${locked ? '' : `background:${def.windowBg}`}"></span><img src="${esc(artOf(def))}" alt="" draggable="false"></span></span>`;
}

function faceFront(def, total) {
  const locked = total === 0;
  return `
    <span class="ins-art">
      <span class="ins-art-bg" style="${locked ? '' : `background:${def.windowBg}`}"></span>
      <img src="${esc(artOf(def))}" alt="" draggable="false">${locked ? '' : depthHtml(def)}
    </span>${locked ? '' : popHtml(def)}${surfaceHtml(def)}${locked ? '' : signHtml(def)}
    <span class="hc-sheen"></span>${slabParts(def)}
    <span class="ins-foil"></span><span class="ins-glare"></span>
    <span class="hc-rarity" title="${RARITY_CN[def.rarity]}">${RCODE[def.rarity]}</span>
    ${total ? `<span class="hc-count">×${total}</span>` : ''}
    <span class="ins-plate">${plateGlass(def, locked)}
      <strong class="foil-text">${locked ? '？？？' : esc(def.name)}</strong>
      <small>${locked ? '尚未收录' : esc(def.trait)}</small>
    </span>`;
}

function faceBack(def, total) {
  const locked = total === 0;
  const { free } = cardStock(def.id);
  const need = FUSE_NEED[def.rarity];
  return `
    <img class="ins-back-img" src="${BACK_IMG}" alt="" draggable="false">
    <span class="ins-glare"></span>
    <span class="ins-sheet">
      <strong class="foil-text">${locked ? '？？？' : esc(def.name)}</strong>
      <span class="is-sub">${RARITY_CN[def.rarity]} · ${esc(def.serial)}</span>
      <span class="is-trait">${locked ? '抽到这张卡后，这里会显示它的介绍。' : esc(def.trait)}</span>
      <span class="is-grid">
        <span><small>拥有</small><b>${total}</b></span>
        <span><small>合成进度</small><b>${locked ? 0 : free}/${need}</b></span>
      </span>
    </span>`;
}

// 拆解用的分层：从后往前。层数跟稀有度走，越稀有越多
const HIGH = { holo: 1, ultra: 2, secret: 3 };
// 拆解分层：只在打开大图时生成一次，拆开 / 合起只改各层的 transform，不销毁、不重建、不重新加载图片。
// 透视分层的卡（2.5D / 3D）直接用卡面上同一套视差层（背景 / 人物 / 前景 / 签名），合起时和卡面完全重合
function layersHtml(def, total, signed = false) {
  const locked = total === 0;
  const lv = locked ? 0 : HIGH[def.rarity] || 0;
  const img = esc(artOf(def));
  const D = locked ? null : depthParts(def);
  const bgFill = `<span class="ins-art-bg" style="${locked ? '' : `background:${def.windowBg}`}"></span>`;
  const L = [
    ['base', '卡底', `<span class="ly-stock"></span><svg class="ly-star" viewBox="0 0 100 100"><path d="M50 6 61 39 94 50 61 61 50 94 39 61 6 50 39 39Z"/></svg>`],
    ['paint', D ? '背景' : '卡面', `<span class="ly-art">${bgFill}${D ? D.bg : ''}</span>`],
    ['char', '角色', D ? `<span class="ly-figure">${D.char}</span>` : `<span class="ly-figure"><img src="${img}" alt="" draggable="false"></span>`],
  ];
  if (D) L.push(['fg', '前景', `<span class="ly-figure">${D.fg}</span>`]);
  if (lv >= 1) L.push(['foil', '闪膜', '<span class="ly-foil"></span>']);
  if (lv >= 2) L.push(['dust', '星屑', '<span class="ly-dust"></span>']);
  L.push([
    'seal',
    '卡封',
    `<span class="ly-film"></span><span class="ins-glare"></span><span class="sl-bezel"></span><span class="ly-bevel"></span>${slabParts(def)}
     <span class="hc-rarity" title="${RARITY_CN[def.rarity]}">${RCODE[def.rarity]}</span>
     ${total ? `<span class="hc-count">×${total}</span>` : ''}
     <span class="ins-plate">${plateGlass(def, locked)}<strong class="foil-text">${locked ? '？？？' : esc(def.name)}</strong><small>${locked ? '尚未收录' : esc(def.trait)}</small></span>`,
  ]);
  if (signed && !locked) L.push(['sign', '签名', signHtml(def)]);
  const n = L.length;
  return L.map(
    ([k, label, body], i) =>
      `<div class="ins-layer ly-${k}" data-label="${label}"><div class="ly-body">${body}</div></div>`,
  ).join('');
}

function inspectRect() {
  const vw = innerWidth;
  const vh = innerHeight;
  let h = Math.min(vh * 0.64, 600);
  let w = h / CARD_AR;
  if (w > vw * 0.82) {
    w = vw * 0.82;
    h = w * CARD_AR;
  }
  return { cx: vw / 2, cy: vh / 2 + Math.min(30, vh * 0.03), w, h };
}

// 屏幕上的卡片位置（未旋转的中心与尺寸）
function cardScreenRect(i) {
  const c = cards[i];
  const r = c.el.getBoundingClientRect();
  return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: (c.lw || 300) * scale, h: (c.lh || 380) * scale, rot: c.lrot || 0 };
}

/* 飞行：一个进度 p 同时决定位置、大小、外观和背景明暗。
   p = 0 时这张卡和轮盘里那张逐像素一致，p = 1 时是检视的样子；
   所以起飞与落地都不需要交叉淡化，外观随位移一路连续变化。 */
const OPEN_MS = 420;
const CLOSE_MS = 350;
const easeOutCubic = (k) => 1 - (1 - k) ** 3;

function flyTo(to, dur, ease) {
  insp.fly = { from: insp.p, to, t0: performance.now(), dur: reduced ? 1 : dur, ease };
}

function applyLook() {
  const p = insp.p;
  const c = cards[insp.i];
  const layer = root.querySelector('#hallInspect');
  const wrap = layer.querySelector('.ins-wrap');
  const card = layer.querySelector('.ins-card');
  const R = inspectRect();
  // 轮盘里那张卡此刻在屏幕上的样子（它可能还在转动中，所以每帧重新取）
  const r = c.el.getBoundingClientRect();
  const ax = r.left + r.width / 2;
  const ay = r.top + r.height / 2;
  const aw = c.lw * scale;
  const ah = c.lh * scale;
  const w = lerp(aw, R.w, p);
  const cx = lerp(ax, R.cx, p);
  const cy = lerp(ay, R.cy, p);
  // 共享元素飞行：放大层始终是检视时的尺寸，大小只用 scale 变（不逐帧改 width / height，不触发重排）；
  // 下面所有以像素计的量都除以 k，这样屏幕上看到的尺寸和以前逐像素一样，p = 0 时与轮盘里那张完全重合
  const k = w / R.w;
  const wk = `${R.w.toFixed(2)}px`, hk = `${R.h.toFixed(2)}px`;
  if (wrap.style.width !== wk) wrap.style.width = wk;
  if (wrap.style.height !== hk) wrap.style.height = hk;
  wrap.style.transform = `translate(${(cx - R.w / 2).toFixed(2)}px, ${(cy - R.h / 2).toFixed(2)}px) rotate(${lerp(c.lrot, 0, p).toFixed(3)}deg) scale(${k.toFixed(5)})`;
  // 飞行中才提升成独立图层；停稳后撤掉，让浏览器按最终大小重新栅格化（文字不发虚）
  // 清晰度：卡片带 3D 透视时，浏览器按大图尺寸画好再整体缩小，缩小时边框细线会发虚，落回轮盘那一帧「由虚变实」像边框跳了一下。
  // 所以飞行中只要卡片是正对着的（没有 3D 旋转、没拆开）就不加透视，也不提升成固定分辨率的图层，每帧按当前大小清晰地画；
  // 透视只在真的有 3D 角度时才用（停在大图里倾斜 / 翻面 / 拆解，或退出时还没摆正的那一段，那时卡片还很大）
  const tf = card.style.transform || '';
  const flat = p < 0.999 && !tf.includes('scale(') && [...tf.matchAll(/rotate[XYZ]\((-?[\d.]+)deg\)/g)].every((m) => Math.abs(+m[1]) < 0.02);
  const pv3 = flat ? 'none' : '';
  if (wrap.style.perspective !== pv3) wrap.style.perspective = pv3;
  if (wrap.style.willChange) wrap.style.willChange = '';

  // 大图 = 轮盘里那张卡整体等比放大：版面里所有尺寸都是「轮盘里的值 × g」（g = 大图盒子宽 / 轮盘卡宽），
  // 飞行全程不变，只有外层的 scale(k) 在变，所以边框粗细、圆角、角标字号、签名位置和轮盘里一模一样，只是大小不同
  const g = R.w / c.lw;
  const day = document.documentElement.dataset.studioLight === 'day';
  const f = c.lf;
  // 投影：像放在桌上的实物，柔和、贴近
  const sy = lerp((10 + 16 * f) * scale, 22, p);
  const sb = lerp((26 + 34 * f) * scale, 56, p);
  const ss = lerp(-12 * scale, -14, p);
  const sa = day ? lerp(0.16 + 0.2 * f, 0.3, p) : lerp(0.3 + 0.26 * f, 0.55, p);
  const st = card.style;
  st.setProperty('--kc', g.toFixed(4));
  // 卡面底纹按「世界单位」排版再整体缩放：起飞时与轮盘里的条纹完全对齐，放大后像同一张卡被拿近
  st.setProperty('--bgk', (R.w / c.lw).toFixed(5));
  const B = bodyDims(CARD_POOL[insp.i]);
  st.setProperty('--bw', `${(c.lbw * g).toFixed(2)}px`);
  st.setProperty('--T', `${((R.w * B.T * smoothstep(0, 1, p)) / k).toFixed(2)}px`);
  st.setProperty('--rad', `${(c.lrad * g).toFixed(2)}px`);
  st.setProperty('--shadow', `0 ${(sy / k).toFixed(1)}px ${(sb / k).toFixed(1)}px ${(ss / k).toFixed(1)}px ${day ? `rgba(15,23,42,${sa.toFixed(3)})` : `rgba(8,5,25,${sa.toFixed(3)})`}`);
  st.setProperty('--bright', lerp(c.lbright, 1, p).toFixed(3));
  st.setProperty('--sheen-op', (c.lsheen * (1 - p)).toFixed(3));
  st.setProperty('--sheen-x', `${c.lsheenX.toFixed(1)}%`);
  st.setProperty('--img', '82%');
  st.setProperty('--imgup', '0%');
  st.setProperty('--pv', p.toFixed(3));
  st.setProperty('--pill-op', clamp(1 - p * 1.6).toFixed(3));
  st.setProperty('--plate-op', smoothstep(0.3, 1, p).toFixed(3));
  st.setProperty('--plate-y', `${(((1 - p) * 16) / k).toFixed(1)}px`);
  // 拆解按钮：宽屏放在卡片右下方，窄屏放在卡片正下方
  const xb = layer.querySelector('.ins-explode');
  const side = (innerWidth - R.w) / 2 > 96;
  xb.style.left = `${side ? R.cx + R.w / 2 + 22 : R.cx - 26}px`;
  xb.style.top = `${side ? R.cy + R.h / 2 - 52 : R.cy + R.h / 2 + 18}px`;
  xb.style.opacity = smoothstep(0.55, 1, p).toFixed(3);
  xb.style.pointerEvents = p > 0.9 && !insp.closing ? 'auto' : 'none';
  // 背景和轮盘的明暗也跟着同一个进度走
  layer.style.setProperty('--bd', p.toFixed(3));
  // 轮盘和背景只淡出（opacity），不再逐帧改模糊滤镜（很贵，手机上会掉帧）
  const dim = lerp(1, 0.18, p).toFixed(3);
  for (const el of dimmed()) el.style.opacity = dim;
  // 交接：离轮盘只剩最后约 1% 的路程（2–3 像素）时，轮盘里那张卡先在下面显出来，飞着的这张在这几帧里淡出（打开时反过来淡入）。
  // 两张几乎完全重合，交接那一帧不会因为两种绘制方式的亚像素差别（边框细线、抗锯齿）跳一下
  const HAND = 0.012;
  const wo = p < HAND ? (p / HAND).toFixed(3) : '';
  if (wrap.style.opacity !== wo) wrap.style.opacity = wo;
  c.el.classList.toggle('is-lifted', p >= HAND);
}

const dimmed = () => [world, info, root.querySelector('.hall-head')];

function openInspect(i) {
  if (insp || !visible) return;
  const def = CARD_POOL[i];
  const { total } = cardStock(def.id);
  const layer = root.querySelector('#hallInspect');
  const card = layer.querySelector('.ins-card');
  const signed = total > 0 && cardStock(def.id).signed > 0;
  card.className = `ins-card r-${def.rarity} c-${CRAFT[def.rarity]} f-card${def.cardArt ? ' has-art' : ''}${total ? '' : ' locked'} ${styleClass(def, signed)}`;
  card.style.cssText = faceVars(def);
  phoneTilt();
  card.querySelector('.ins-front').innerHTML = faceFront(def, total);
  // 覆膜画布：放在正面最上面，盖住卡画、名字、角标和编号
  const gl = foilCanvas();
  card.classList.toggle('gl-on', !!foil.glx);
  if (foil.glx) {
    card.querySelector('.ins-front').append(gl);
    const R0 = inspectRect();
    foilSize(R0.w, R0.h);
    foilClearMap();
  }
  card.querySelector('.ins-back').innerHTML = faceBack(def, total);
  if (signed) writeSign(card.querySelector('.ins-front'), true); // 签名直接是写好的样子：和轮盘里那张一模一样，起飞时不会先消失再重写
  if (foil.glx) backCanvas(card); // 卡背的光油 / 光栅画布
  card.querySelector('.ins-layers').innerHTML = layersHtml(def, total, signed);
  if (signed) writeSign(card.querySelector('.ins-layers'), true); // 分层里的签名直接是写好的样子
  card.classList.remove('exploding');
  const xb = layer.querySelector('.ins-explode');
  xb.classList.remove('on');
  xb.setAttribute('aria-pressed', 'false');
  xb.setAttribute('aria-label', '拆解卡片');
  card.setAttribute('aria-label', `${total ? def.name : '未收录的卡'}，点一下翻面`);
  card.style.transform = 'none';
  insp = { i, p: 0, fly: null, flipped: false, base: 0, baseV: 0, tx: 0, ty: 0, tvx: 0, tvy: 0, gx: 0, gy: 0, drag: null, closing: false, edge: false, rarity: def.rarity, ex: 0, exV: 0, exploded: false, exWait: false, fin: 1, finT: 1, t0: performance.now() };
  inspectOpen(def.rarity);
  // 同一帧里：先把放大层摆成和原卡一模一样，再藏起原卡，所以起飞瞬间看不出替换
  applyLook();
  layer.hidden = false; // 原卡什么时候藏起来由 applyLook 按进度决定（起飞头几帧两张交叉淡入淡出）
  root.classList.add('inspecting');
  flyTo(1, OPEN_MS, easeOutCubic);
  layer.querySelector('.ins-hint').classList.remove('gone');
  card.focus({ preventScroll: true });
  wakeInspect();
}

/* 手机倾斜：以点开那一刻的姿势为零点，手机转 20° 左右，卡片跟着转十几度；零点会慢慢跟上，拿久了自动回正。
   只在触屏设备上开；iOS 要先问一次权限（点开卡片本身就是一次点按，可以直接问） */
const phone = { x: 0, y: 0, b0: null, g0: null, on: false };
function onOrient(e) {
  if (e.beta == null || e.gamma == null) return;
  if (phone.b0 == null) { phone.b0 = e.beta; phone.g0 = e.gamma; }
  phone.b0 += (e.beta - phone.b0) * 0.004;
  phone.g0 += (e.gamma - phone.g0) * 0.004;
  phone.y = TILT_Y * Math.tanh((e.gamma - phone.g0) / 22);
  phone.x = -TILT_X * Math.tanh((e.beta - phone.b0) / 22);
}
function phoneTilt() {
  phone.b0 = phone.g0 = null;
  phone.x = phone.y = 0;
  if (phone.on || !matchMedia('(pointer: coarse)').matches || !window.DeviceOrientationEvent) return;
  const go = () => { phone.on = true; addEventListener('deviceorientation', onOrient); };
  if (typeof DeviceOrientationEvent.requestPermission === 'function') {
    DeviceOrientationEvent.requestPermission().then((r) => r === 'granted' && go()).catch(() => {});
  } else go();
}

/* ---------- 拆解 ---------- */
function setExplode(on) {
  if (!insp || insp.closing || (insp.exploded || insp.exWait) === on) return;
  const layer = root.querySelector('#hallInspect');
  const card = layer.querySelector('.ins-card');
  const xb = layer.querySelector('.ins-explode');
  const hint = layer.querySelector('.ins-hint');
  insp.exploded = on;
  xb.classList.toggle('on', on);
  xb.setAttribute('aria-pressed', String(on));
  xb.setAttribute('aria-label', on ? '合起卡片' : '拆解卡片');
  xb.title = on ? '合起卡片' : '拆解卡片';
  if (on) {
    insp.flipped = false; // 拆的是正面这一叠
    explodeOut(insp.rarity, card.querySelectorAll('.ins-layer').length);
    // 有闪膜的卡：先把卡面上的闪光收掉（约 0.12 秒），再换成分层开始拆，避免一帧之间光泽突变
    insp.finT = 0;
    if (card.matches('.r-rare, .r-holo, .r-ultra, .r-secret') && !card.matches('.locked') && insp.fin > 0.01) {
      insp.exploded = false;
      insp.exWait = true;
    } else {
      insp.fin = 0;
      card.classList.add('exploding');
    }
    hint.textContent = '拖动转着看每一层 · 点卡片或按钮合起';
    hint.classList.remove('gone');
  } else {
    insp.exWait = false;
    if (!card.classList.contains('exploding')) insp.finT = 1; // 还没真正拆开就取消：闪光直接回来
    explodeIn();
    hint.classList.add('gone');
  }
  wakeInspect();
}

// ex：0 = 合在一起，1 = 完全拆开。前面的层先动，后面的层稍晚一点跟上
function paintLayers(ex) {
  const card = root.querySelector('#hallInspect .ins-card');
  const els = card.querySelectorAll('.ins-layer');
  const n = els.length;
  const gap = card.offsetHeight * 0.19;
  // 卡封的亮膜和描边只在分开时才显出来：合在一起时它们和普通卡面一致，交接时不会亮度跳一下
  card.style.setProperty('--exf', smoothstep(0.02, 0.4, ex).toFixed(3));
  // 星屑和分离出来的闪膜：合起时先淡掉，再合拢；拆开时先分开，再浮现
  card.style.setProperty('--exs', smoothstep(0.35, 0.8, ex).toFixed(3));
  // 所有层共用同一个进度（同一条弹簧曲线、同一个时长）：拆开 / 合起时背景、人物、前景、签名同时动，
  // 来回快速切换也是从当前位置接着走。第 i 层高度 = i ×（间距 × 进度 + 0.4px，合好时几乎共面，和卡面重合），层序始终不变，不会互相穿过去；
  // 最后整体平移，让这一叠始终以中间为轴
  const e = Math.max(0, ex);
  // 合好时整叠落在卡面所在的深度（厚卡的正面比中线高出半个卡厚），和卡面逐像素重合
  const fz = (parseFloat(card.style.getPropertyValue('--T')) || 0) / 2 + 1;
  els.forEach((el, i) => {
    const z = fz + (i - (n - 1) / 2) * (gap * e + 0.4);
    el.style.transform = `translateZ(${z.toFixed(2)}px)`;
  });
  if (ex < 0.002 && !insp?.exploded && card.classList.contains('exploding')) {
    card.classList.remove('exploding');
    if (insp) insp.finT = 1; // 合好了，卡面闪光慢慢回来
  }
}

// 拆开时：卡片向后躺成斜俯视（rotateX），再在自身平面里转一个角（rotateZ），各层沿法线向上飘起。
// 拆开后左右拖动像转盘一样转这一叠，上下拖动改变俯视角度。
const cardTransform = (rx, ry, ex, spin = 0) =>
  ex > 0.0005
    ? `scale(${(1 - 0.26 * ex).toFixed(4)}) rotateX(${rx.toFixed(2)}deg) rotateY(${(ry * (1 - Math.min(ex, 1))).toFixed(2)}deg) rotateZ(${(ex * EX_RZ + spin).toFixed(2)}deg)`
    : `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;

function closeInspect() {
  if (!insp || insp.closing) return;
  const layer = root.querySelector('#hallInspect');
  const card = layer.querySelector('.ins-card');
  // 还在「先收闪光」的等待里、没真正拆开：直接取消，按普通方式退出
  if (insp.exWait && !card.classList.contains('exploding')) {
    insp.exWait = false;
    insp.finT = 1;
  }
  if (insp.exploded || card.classList.contains('exploding')) {
    // 拆开状态下退出：分两步，像现实里收卡——先在原地转正、合起（星屑和闪膜先淡掉，「咔嗒」合上），
    // 快合好时再接上飞回轮盘的动画。四件事同时发生会显得乱，所以按先后来。
    insp.closing = true;
    insp.pendingClose = true;
    insp.drag = null;
    insp.tx = 0;
    insp.ty = 0;
    insp.exploded = false;
    insp.exWait = false;
    const xb = layer.querySelector('.ins-explode');
    xb.classList.remove('on');
    xb.style.pointerEvents = 'none';
    layer.querySelector('.ins-hint').classList.add('gone');
    explodeIn();
    wakeInspect();
    return;
  }
  insp.closing = true;
  startCloseFlight();
}

function startCloseFlight() {
  insp.drag = null;
  inspectClose();
  // 当前角度（翻到背面、倾斜都算）随进度一起转回 0°，在落地前一点点摆正
  let ry = insp.base + insp.gy;
  ry = ((ry % 360) + 360) % 360;
  if (ry > 180) ry -= 360;
  // 记下此刻的高光（位置、亮度、彩虹箔偏移），退场时从这里平滑过渡，而不是第一帧就重算成别的值
  const cs = root.querySelector('#hallInspect .ins-card').style;
  const num = (k, d) => {
    const v = parseFloat(cs.getPropertyValue(k));
    return Number.isFinite(v) ? v : d;
  };
  const glare = { fa: num('--fa', 0.2), fx: num('--fx', 50), gy: num('--gy', 50), foil: num('--foil', 50), ba: num('--ba', 0.2), bx: num('--bx', 50) };
  insp.close = { rx: clamp(insp.gx + insp.ex * EX_RX, -60, 72), ry, p0: insp.p, ex: insp.ex, spin: insp.gy * Math.min(insp.ex, 1) * 1.5, glare };
  // 光层用的朝向（--nx / --ny）：关闭这一刻起不再跟随鼠标 / 陀螺仪，从当前值随缩小进度平滑回到轮盘里那张卡的值
  const carNx = parseFloat(cards[insp.i].el.style.getPropertyValue('--nx'));
  insp.close.nx0 = num('--nx', 0);
  insp.close.ny0 = num('--ny', 0);
  insp.close.nx1 = Number.isFinite(carNx) ? carNx : 0;
  insp.exploded = false;
  root.querySelector('#hallInspect .ins-explode').classList.remove('on');
  root.querySelector('#hallInspect .ins-hint').classList.add('gone');
  flyTo(0, CLOSE_MS, easeOutCubic); // 缩回原位：先快后慢，轻轻落回轮盘
  wakeInspect();
}

function finishClose() {
  const layer = root.querySelector('#hallInspect');
  // p 已经是 0：放大层和轮盘里的卡完全一样，直接交还
  cards[insp.i].el.classList.remove('is-lifted');
  layer.hidden = true;
  layer.querySelector('.ins-wrap').style.opacity = '';
  root.classList.remove('inspecting');
  for (const el of dimmed()) { el.style.opacity = ''; el.style.filter = ''; }
  insp = null;
  root.querySelector('#hallStage').focus({ preventScroll: true });
}

function bindInspect() {
  const layer = root.querySelector('#hallInspect');
  const card = layer.querySelector('.ins-card');
  card.addEventListener('pointerdown', (e) => {
    if (!insp || insp.closing) return;
    e.stopPropagation();
    insp.drag = { x: e.clientX, y: e.clientY, moved: 0 };
    try {
      card.setPointerCapture(e.pointerId);
    } catch {}
  });
  card.addEventListener('pointermove', (e) => {
    if (!insp?.drag) return;
    const dx = e.clientX - insp.drag.x;
    const dy = e.clientY - insp.drag.y;
    insp.drag.moved = Math.max(insp.drag.moved, Math.hypot(dx, dy));
    // 柔性上限：拖得越远越难再转，最多 ±26° / ±20°
    const wide = insp.exploded ? EX_TILT : 1;
    const my = insp.exploded ? EX_TY * wide : TILT_Y;
    const mx = insp.exploded ? EX_TX * Math.min(wide, 1.6) : TILT_X;
    insp.ty = my * Math.tanh(dx / (140 * wide));
    insp.tx = -mx * Math.tanh(dy / (160 * wide));
    // 拖到接近上限时轻轻「嘀」一下，回来一些后才会再响
    const reach = Math.max(Math.abs(insp.ty) / my, Math.abs(insp.tx) / mx);
    if (!insp.edge && reach > 0.93) {
      insp.edge = true;
      inspectEdge();
    } else if (insp.edge && reach < 0.8) insp.edge = false;
    layer.querySelector('.ins-hint').classList.add('gone');
  });
  const up = () => {
    if (!insp?.drag) return;
    const tap = insp.drag.moved < 7;
    insp.drag = null;
    insp.tx = 0;
    insp.ty = 0;
    if (tap && (insp.exploded || insp.exWait)) setExplode(false);
    else if (tap) {
      insp.flipped = !insp.flipped; // 只有点击才能翻面
      inspectFlip(insp.rarity);
      layer.querySelector('.ins-hint').classList.add('gone');
    }
  };
  card.addEventListener('pointerup', up);
  card.addEventListener('pointercancel', up);
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (insp?.exploded || insp?.exWait) setExplode(false);
      else if (insp) {
        insp.flipped = !insp.flipped;
        inspectFlip(insp.rarity);
      }
    }
  });
  layer.querySelector('.ins-explode').addEventListener('click', (e) => {
    e.stopPropagation();
    if (insp) setExplode(!(insp.exploded || insp.exWait));
  });
  // 点卡片和按钮以外的地方：退出检视
  layer.addEventListener('click', (e) => {
    if (!e.target.closest('.ins-card, .ins-explode')) closeInspect();
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && insp) closeInspect();
  });
}

let inspRaf = 0;
let inspLast = 0;
function wakeInspect() {
  if (!inspRaf) {
    inspLast = performance.now();
    inspRaf = requestAnimationFrame(inspectFrame);
  }
}

function inspectFrame(now) {
  inspRaf = 0;
  if (!insp) return;
  const dt = Math.min(0.033, (now - inspLast) / 1000);
  inspLast = now;
  const card = root.querySelector('#hallInspect .ins-card');
  const flying = !!insp.fly;
  if (insp.fly) {
    const F = insp.fly;
    const k = clamp((now - F.t0) / F.dur);
    insp.p = lerp(F.from, F.to, F.ease(k));
    if (k >= 1) {
      insp.p = F.to;
      insp.fly = null;
    }
  }
  if (insp.close) {
    // 退场：角度跟着进度转回 0（p 降到 0.4 时已经摆正，之后正对着缩回轮盘，画面一直清晰）
    const a = smoothstep(0.4, Math.max(0.41, insp.close.p0), insp.p);
    const rx = insp.close.rx * a;
    const ry = insp.close.ry * a;
    // 拆开着退出：各层边飞边合拢，落地前已合好
    const ex = insp.close.ex * smoothstep(0.35, Math.max(0.36, insp.close.p0), insp.p);
    if (insp.close.ex) paintLayers(ex);
    card.style.transform = cardTransform(rx, ry, ex, insp.close.spin * a);
    slabLight(card, rx, ry);
    // 高光从点下那一刻的样子，随进度平滑回到静止状态（同时还会随飞行进度整体淡出）
    // 和卡片缩小同一个进度、同一条缓动曲线
    card.style.setProperty('--nx', lerp(insp.close.nx1, insp.close.nx0, insp.p).toFixed(3));
    card.style.setProperty('--ny', lerp(0, insp.close.ny0, insp.p).toFixed(3));
    const g = insp.close.glare;
    card.style.setProperty('--fa', lerp(0.18, g.fa, a).toFixed(3));
    card.style.setProperty('--ba', lerp(0.18, g.ba, a).toFixed(3));
    card.style.setProperty('--fx', `${lerp(50, g.fx, a).toFixed(1)}%`);
    card.style.setProperty('--bx', `${lerp(50, g.bx, a).toFixed(1)}%`);
    card.style.setProperty('--gy', `${lerp(50, g.gy, a).toFixed(1)}%`);
    card.style.setProperty('--foil', `${lerp(50, g.foil, a).toFixed(1)}%`);
    applyLook();
    if (!insp.fly) return finishClose();
    inspRaf = requestAnimationFrame(inspectFrame);
    return;
  }
  if (flying || insp.p < 1) applyLook();
  // 卡面闪光的淡入淡出（拆开前收、合好后放）
  insp.fin += clamp(insp.finT - insp.fin, -dt / 0.12, dt / 0.3);
  card.style.setProperty('--fin', insp.fin.toFixed(3));
  if (insp.exWait && insp.fin <= 0.001) {
    insp.exWait = false;
    insp.exploded = true;
    card.classList.add('exploding');
  }
  // 拆解弹簧：带一点点回弹
  const exGoal = insp.exploded ? 1 : 0;
  insp.exV += (90 * (exGoal - insp.ex) - 15 * insp.exV) * dt;
  insp.ex += insp.exV * dt;
  if (!insp.exploded && insp.ex < 0.001 && Math.abs(insp.exV) < 0.01) {
    insp.ex = 0;
    insp.exV = 0;
  }
  if (insp.ex || insp.exploded) paintLayers(insp.ex);
  // 拆开状态下退出的第二步：等各层完全合好、卡片也转正停稳，再从静止开始飞回轮盘。
  // （如果还在转就起飞，旋转会被「接管」成从零开始，看起来顿一下）
  if (
    insp.pendingClose &&
    insp.ex < 0.01 &&
    Math.abs(insp.exV) < 0.15 &&
    Math.abs(insp.gx) < 0.6 &&
    Math.abs(insp.gy) < 0.6 &&
    Math.hypot(insp.tvx, insp.tvy) < 6
  ) {
    insp.pendingClose = false;
    startCloseFlight();
  }
  const exC = clamp(insp.ex, 0, 1.2);
  // 翻面：略带回弹的弹簧
  const goal = insp.flipped ? 180 : 0;
  const acc = 130 * (goal - insp.base) - 15 * insp.baseV;
  insp.baseV += acc * dt;
  insp.base += insp.baseV * dt;
  // 倾斜：没拖动时轻轻呼吸般摆动
  const idle = insp.drag || reduced || insp.pendingClose ? 0 : insp.p;
  const t = (now - insp.t0) / 1000;
  // 手机倾斜：没拖动、没拆开时，卡跟着手机转（同样最多 5° 左右）
  const ph = insp.drag || insp.exploded ? 0 : insp.p;
  const wantY = insp.ty + idle * Math.sin(t * 0.9) * 1.3 + ph * phone.y;
  const wantX = insp.tx + idle * Math.sin(t * 0.7 + 1) * 0.8 + ph * phone.x;
  const ay = 170 * (wantY - insp.gy) - 22 * insp.tvy;
  const ax = 170 * (wantX - insp.gx) - 22 * insp.tvx;
  insp.tvy += ay * dt;
  insp.tvx += ax * dt;
  insp.gy += insp.tvy * dt;
  insp.gx += insp.tvx * dt;
  // 高级卡：手一晃得快，高光扫过时会「叮」一下（翻面时不重复）
  if (insp.drag && Math.abs(insp.baseV) < 60 && Math.hypot(insp.tvx, insp.tvy) > 150) inspectGlint(insp.rarity);
  const ry = insp.base + insp.gy;
  const rx = clamp(insp.gx + exC * EX_RX, -60, 72);
  card.style.transform = cardTransform(rx, ry, exC, insp.gy * Math.min(exC, 1) * 1.5);
  card.style.setProperty('--nx', clamp(insp.gy / TILT_Y, -1.2, 1.2).toFixed(3));
  card.style.setProperty('--ny', clamp(-insp.gx / TILT_X, -1.2, 1.2).toFixed(3));
  slabLight(card, rx, ry);
  // 高光：随角度扫过卡面，翻转越快越亮
  const spin = Math.min(1, Math.abs(insp.baseV) / 500);
  const front = ry; // 正面可见约 −90° ~ 90°
  const back = ry - 180;
  const light = (a) => clamp(0.18 + Math.abs(a) / 45 + Math.abs(rx) / 40 + spin * 0.9, 0, 1);
  card.style.setProperty('--fx', `${(50 - front * 2.2).toFixed(1)}%`);
  card.style.setProperty('--bx', `${(50 - back * 2.2).toFixed(1)}%`);
  card.style.setProperty('--gy', `${(50 + rx * 2.5).toFixed(1)}%`);
  card.style.setProperty('--fa', light(front).toFixed(3));
  card.style.setProperty('--ba', light(back).toFixed(3));
  card.style.setProperty('--foil', `${(50 + front * 3 + rx * 2).toFixed(1)}%`);
  inspRaf = requestAnimationFrame(inspectFrame);
}

function slabLight(card, rx, ry) {
  card.style.setProperty('--ry', ry.toFixed(2));
  card.style.setProperty('--rx', rx.toFixed(2));
  if (card.classList.contains('exploding')) return;
  lightEdges(card, rx, ry);
  if (foil.glx && insp) {
    const def = CARD_POOL[insp.i];
    // 排版定型（飞到位）后才按真实排版生成闪膜分布图；之前只有覆膜光油
    const locked = card.classList.contains('locked');
    if (insp.p >= 1 && !insp.fly) {
      foilBuildMap(card, def, locked);
      // 卡背的图晚一点、空闲时再做，不和正面挤在同一帧
      if (!foil.bTimer && foil.key && foil.bkey === '') {
        const go = () => { foil.bTimer = 0; if (insp && !insp.closing) backBuildMap(card); };
        foil.bTimer = idle(go, 600);
      }
    }
    const cy = Math.cos((ry * Math.PI) / 180) * Math.cos((rx * Math.PI) / 180);
    if (cy < 0.05) drawBack(card, def, rx, ry); // 先画卡背、拷走，再画正面（画布里留下的是正面）
    if (cy > -0.05) drawFoil(card, def, rx, ry);
  }
}

/* ---------- 布局与绘制 ---------- */
function measure() {
  const st = root.querySelector('#hallStage').getBoundingClientRect();
  const narrow = st.width < 700;
  // 舞台关心的竖直范围约为 y 230 – 850，下方再留出信息区
  scale = clamp(Math.min(st.width / (narrow ? 880 : 1560), (st.height - (narrow ? 230 : 210)) / 600), 0.28, 1);
  offX = st.width / 2 - 800 * scale;
  offY = Math.max(0, (st.height - (narrow ? 230 : 210) - 600 * scale) / 2) - 230 * scale;
  world.style.transform = `translate(${offX.toFixed(1)}px, ${offY.toFixed(1)}px) scale(${scale.toFixed(4)})`;
}

function paint() {
  const norm = ((pos % N) + N) % N;
  // 滑动中：中间那张的动态光层先收起（每帧都在改尺寸，重画很贵），停稳后淡入
  const moving = dragging || gliding || Math.abs(vel) > 0.02 || morph !== morphTarget;
  if (moving !== paint.moving) { paint.moving = moving; root.classList.toggle('hall-moving', moving); }
  for (let i = 0; i < N; i++) {
    let d = (((i - norm) % N) + N) % N;
    if (d > N / 2) d -= N;
    const a = arcLayout(d, vel);
    const s = spotLayout(d);
    // 从中间向两边依次形变：越远的卡片晚一点出发
    const t = easeInOutCubic(clamp(morph * 1.3 - Math.min(Math.abs(d), 3) * 0.1, 0, 1));
    const lift = Math.sin(Math.PI * t) * (14 + Math.abs(d) * 10);
    const x = lerp(a.x, s.x, t);
    const y = lerp(a.y, s.y, t) - lift;
    const w = lerp(a.w, s.w, t);
    const h = lerp(a.h, s.h, t);
    const f = lerp(a.f, s.f, t);
    const c = cards[i];
    c.lw = w;
    c.lh = h;
    c.lrot = lerp(a.rot, s.rot, t);
    c.lf = f;
    c.lbw = lerp(a.border, s.border, t) * c.bwk;
    c.lrad = lerp(a.radius, s.radius, t);
    c.lbright = lerp(a.bright, s.bright, t);
    const st = c.el.style;
    st.width = `${w.toFixed(1)}px`;
    st.height = `${h.toFixed(1)}px`;
    st.transform = `translate3d(${(x - w / 2).toFixed(1)}px,${(y - h / 2).toFixed(1)}px,0) rotate(${lerp(a.rot, s.rot, t).toFixed(2)}deg)`;
    const op = lerp(a.op, s.op, t);
    st.opacity = op.toFixed(3);
    st.visibility = op < 0.01 ? 'hidden' : '';
    st.zIndex = String(Math.round(500 - Math.abs(d) * 60));
    st.borderRadius = `${lerp(a.radius, s.radius, t).toFixed(1)}px`;
    st.setProperty('--rad', st.borderRadius);
    st.setProperty('--bw', `${c.lbw.toFixed(2)}px`);
    st.setProperty('--f', f.toFixed(3));
    // 列表里是轻量版：只有中间那张的光会跟着动（取整到 0.05，没变就不重画），两边的卡光层静止
    const near = Math.abs(d) < 0.75;
    if (near !== c.near) { c.near = near; c.el.classList.toggle('near', near); }
    if (near) {
      const nx = (Math.round(clamp(d * 0.55 + vel * 0.4, -1, 1) * 20) / 20).toFixed(2);
      if (nx !== c.nx) { c.nx = nx; st.setProperty('--nx', nx); }
    }
    c.art.style.filter = `brightness(${lerp(a.bright, s.bright, t).toFixed(3)})`;
    const sheenShift = lerp(-140, 140, clamp(0.5 - d * 1.35 - vel * 0.25));
    c.lsheen = f * 0.8;
    c.lsheenX = (sheenShift / w) * 100;
    c.sheen.style.opacity = (f * 0.8).toFixed(3);
    c.sheen.style.transform = `translateX(${sheenShift.toFixed(1)}px)`;
  }

  // 信息区跟着两种布局上下移动
  const ti = easeInOutCubic(morph);
  info.style.top = `${(offY + lerp(790, 836, ti) * scale).toFixed(1)}px`;
  const nearest = nearestIdx();
  let frac = norm - nearest;
  if (frac > N / 2) frac -= N;
  if (frac < -N / 2) frac += N;
  const body = info.querySelector('#hiBody');
  body.style.opacity = (1 - smoothstep(0.16, 0.42, Math.abs(frac))).toFixed(3);
  body.style.transform = `translateY(${(frac * 18).toFixed(1)}px)`;
  if (nearest !== lastNearest) renderInfo();
  dots.forEach((dot, i) => {
    let dd = Math.abs(i - norm);
    if (dd > N / 2) dd = N - dd;
    const prox = clamp(1 - dd);
    dot.style.width = `${lerp(8, 26, prox).toFixed(1)}px`;
    dot.style.opacity = (0.28 + 0.72 * prox).toFixed(3);
  });
}

function renderInfo() {
  lastNearest = nearestIdx();
  const def = CARD_POOL[lastNearest];
  const { total, free } = cardStock(def.id);
  const need = FUSE_NEED[def.rarity];
  const locked = total === 0;
  let action;
  if (locked) action = '<span class="hi-note">还没抽到</span>';
  else if (canFuse(def)) action = `<button type="button" class="nova-btn fuse-btn" data-fuse="${lastNearest}">合成 Q 版</button>`;
  else if (free >= need) action = '<span class="hi-note">卡够了，缺孵化蛋</span>';
  else action = `<span class="hi-note">还差 ${need - free} 张</span>`;
  info.querySelector('#hiBody').innerHTML = `
    <div class="hi-name"><strong>${locked ? '？？？' : esc(def.name)}</strong><span class="hi-chip r-${def.rarity}">${RARITY_CN[def.rarity]}</span></div>
    <p class="hi-trait">${locked ? `编号 ${esc(def.serial)} · 抽到后解锁` : esc(def.trait)}</p>
    <div class="hi-fuse">
      <span class="hi-need">${locked ? 0 : free}/${need}</span>
      <span class="hi-meter"><i style="width:${locked ? 0 : Math.min(100, (free / need) * 100)}%"></i></span>
      ${action}
    </div>`;
}

export function refresh() {
  if (!root) return;
  const st = getState();
  const owned = CARD_POOL.filter((d) => cardStock(d.id).total > 0).length;
  root.querySelector('#hallStats').innerHTML = `
    <span><b>${owned}</b>/${N} 已收录</span>
    <span class="hs-egg">${eggSvg(16)}<b>${st.eggs}</b> 孵化蛋</span>
    <span><b>${st.pets.length}</b> 位家园居民</span>
    <span class="hs-note">每开 1 包可能掉蛋，${EGG_PITY} 包必掉</span>`;
  cards.forEach((c) => {
    const { total } = cardStock(c.def.id);
    c.el.classList.toggle('locked', total === 0);
    c.el.classList.toggle('ready', canFuse(c.def));
    const signed = total > 0 && cardStock(c.def.id).signed > 0;
    if (signed !== c.el.classList.contains('sg')) {
      c.el.classList.toggle('sg', signed);
      if (signed) writeSign(c.el, true);
    }
    c.art.style.background = total ? c.def.windowBg : '';
    c.count.textContent = total ? `×${total}` : '';
    c.el.setAttribute('aria-label', total ? `${c.def.name}，${RARITY_CN[c.def.rarity]}，拥有 ${total} 张` : `未收录的${RARITY_CN[c.def.rarity]}卡`);
  });
  lastNearest = -1;
  if (visible) wake();
}

function frame(now) {
  raf = 0;
  if (!visible) return;
  if (gliding) {
    if (reduced) glide.t0 = -1e9;
    const g = glideSample(now);
    pos = g.x;
    speed = g.v;
    if (Math.abs(g.x - glide.to) < 0.0004 && Math.abs(g.v) < 0.01) {
      pos = glide.to;
      speed = 0;
      gliding = false;
      if (glide.w === GLIDE_W) wheelSettle();
    }
  } else if (!dragging) speed = 0;
  if (dragging && samples.length > 1) {
    const a = samples[samples.length - 2];
    const b = samples[samples.length - 1];
    speed = b.t > a.t ? ((b.x - a.x) / (b.t - a.t)) * 1000 : speed;
  }
  vel = clamp(speed * 0.09, -1, 1);
  // 每有一张卡转过中线，就响一声轮盘的「嗒」
  const slot = Math.round(pos);
  if (slot !== tickSlot) {
    tickSlot = slot;
    wheelTick(speed);
  }
  if (morph !== morphTarget) {
    const k = reduced ? 1 : clamp((now - morphT0) / 1100);
    morph = lerp(morphFrom, morphTarget, k);
    if (k >= 1) morph = morphTarget;
  }
  paint();
  const moving = dragging || gliding || morph !== morphTarget || Math.abs(vel) > 0.001;
  if (moving) raf = requestAnimationFrame(frame);
}

function wake() {
  if (!raf && visible) raf = requestAnimationFrame(frame);
}

/* ---------- 对外接口 ---------- */
export function initHall(opts) {
  onFuse = opts.onFuse || onFuse;
  onTrial = opts.onTrial || onTrial;
  build();
  root.dataset.mode = morphTarget ? 'spot' : 'arc';
  root.querySelector('#hallMorph').classList.toggle('to-arc', morphTarget === 1);
  // 默认停在第一张已收录的卡上
  const first = CARD_POOL.findIndex((d) => cardStock(d.id).total > 0);
  pos = target = glide.to = first > 0 ? first : 0;
  tickSlot = Math.round(pos);
}

export function showHall() {
  root.hidden = false;
  visible = true;
  measure();
  refresh();
  paint();
  wake();
  // 空闲时先把覆膜着色器准备好
  if (!foil.canvas) (window.requestIdleCallback || ((f) => setTimeout(f, 300)))(() => foilCanvas(), { timeout: 1500 });
  if (!foil.backImg) idle(() => { foil.backImg = new Image(); foil.backImg.src = BACK_IMG; }, 2000); // 卡背图先在空闲时载好，第一次翻面不会空一下
}

export function hideHall() {
  if (!root) return;
  if (insp) {
    cards[insp.i].el.classList.remove('is-lifted');
    const layer = root.querySelector('#hallInspect');
    layer.hidden = true;
    layer.querySelector('.ins-wrap').style.opacity = '';
    for (const el of dimmed()) { el.style.opacity = ''; el.style.filter = ''; }
    root.classList.remove('inspecting');
    insp = null;
  }
  root.hidden = true;
  visible = false;
}
