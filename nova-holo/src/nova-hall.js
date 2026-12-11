// NOVA 展馆：两种看卡方式 + 「换个样子」形变过渡
// 弧形排列与聚光排列的几何参数改编自「夏夏的AI灵感」第 23 期开源组件
// 《弧形焦点画廊》《聚光人像轮播》（MIT License，© 2026 夏夏的AI灵感）。
// 两种排列共用同一组卡片：每帧分别算出两种布局，再按形变进度 morph 逐卡插值。
import { CARD_POOL } from './cards-config.js';
import { FUSE_NEED, RARITY_CN, EGG_PITY, getState, cardStock, canFuse } from './nova-store.js';
import { eggSvg } from './nova-art.js';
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

/* ---------- 厚卡砖外框 ---------- */
const SLAB_BW = 0.05; // 外框宽度 = 卡宽 × 5%（底边再宽一些，印编号）
const SLAB_T = 0.05; // 检视时卡的厚度 = 卡宽 × 5%
const SLAB_N = 12; // 侧边由多少片薄片叠成
// 三种形态：便宜的是单片（薄、无框、满版），一部分是框卡（薄、印一圈框），一部分是卡砖（厚、带壳、卡背光栅）
const CARD_FMT = { mochi: 'single', voxel: 'single', sprout: 'single', cloudy: 'single', blaze: 'single', ripple: 'single', amethyst: 'single', saturn: 'framed', nebula: 'framed', prismix: 'framed', helios: 'slab', astral: 'slab' };
const FMT = { single: { bw: 0, T: 0.011 }, framed: { bw: 0.034, T: 0.02 }, slab: { bw: SLAB_BW, T: SLAB_T } };
const fmtOf = (def) => CARD_FMT[def.id] || (def.rarity === 'common' ? 'single' : def.rarity === 'ultra' || def.rarity === 'secret' ? 'slab' : 'framed');
// 卡画：有整幅插画（cardArt）就用插画，否则用角色立绘
const artOf = (def) => def.cardArt || def.character?.image || 'assets/characters/mascot.png';
const RCODE = { common: 'C', rare: 'R', holo: 'HR', ultra: 'UR', secret: 'SP' };
const CRAFT = { common: 'silk', rare: 'brush', holo: 'laser', ultra: 'glitter', secret: 'glitter' };
function slabParts(def) {
  const n = String(CARD_POOL.indexOf(def) + 1).padStart(2, '0');
  return `<span class="sl-sweep"></span><span class="sl-rim"></span><span class="sl-ticks"></span>
    <span class="sl-cap"><i>◆ ${RCODE[def.rarity]}</i><b>NOVA-${n} // ${esc(def.name.toUpperCase())}</b><i>S01</i></span>`;
}

/* ---------- 真实覆膜（WebGL 逐像素算反光） ----------
   和样图 preview/real-foil.html 同一套：一盏左上主灯 + 右上弱灯，
   覆膜光油（黑框哑光、窗口亮膜）、激光闪膜（反射光栅，对上角度才出彩）、
   碎钻（每粒各自倾角，对上才闪）、拉丝（各向异性竖向光带）、金箔。
   这层画布放在正面最上面，名字、角标、编号都在它下面。 */
const VS = `attribute vec2 a; varying vec2 vUv; void main(){ vUv = vec2(a.x * .5 + .5, .5 - a.y * .5); gl_Position = vec4(a, 0., 1.); }`;
const FS = `precision highp float;
varying vec2 vUv;
uniform sampler2D uMap;
uniform vec2 uSize; uniform vec4 uWin; uniform float uPx;
uniform vec3 uTx, uTy, uN, uEye, uL1, uL2;
uniform int uMode; uniform float uK, uHoloBase, uRainGlit, uMatteBezel, uSilverBezel;
uniform sampler2D uEmb, uBk; uniform vec3 uK1, uK2, uA1, uB1, uA2, uB2; uniform float uRad, uEmbK, uBkOK; uniform int uBack, uLenMode;
float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 h2(vec2 p){ float a = h1(p); return vec2(a, h1(p + a + 17.1)); }
vec3 spectral(float w){ float x = clamp((w - 400.) / 300., 0., 1.);
  vec3 t = vec3(3.54541723, 2.86670055, 2.29421995) * (x - vec3(0.69548916, 0.49416934, 0.28269708));
  return clamp(1. - t * t - vec3(0.02320775, 0.15936245, 0.53520021), 0., 1.); }
// 反射光栅：返回这一点在这盏灯下衍射出来的颜色
vec3 grating(vec3 L, vec3 V, float phi, float d){
  vec3 s = L + V; vec2 st = vec2(dot(s, uTx), dot(s, uTy));
  vec2 g = vec2(cos(phi), sin(phi));
  float along = abs(dot(st, g)), perp = dot(st, vec2(-g.y, g.x));
  float k = exp(-perp * perp / .03);
  vec3 c = vec3(0.);
  for (int m = 1; m <= 2; m++) { float lam = d * along / float(m); c += spectral(lam) * (lam > 380. && lam < 720. ? 1. : 0.) / float(m); }
  return c * k;
}
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h1(i), h1(i + vec2(1., 0.)), f.x), mix(h1(i + vec2(0., 1.)), h1(i + 1.), f.x), f.y); }
// 周围环境：天花板、左上一块大柔光箱、右上一条长灯条——光面反射的就是这些，转动时会有一整片亮面滑过
vec3 env(vec3 r, float bl){
  vec3 c = vec3(.05, .05, .06) + vec3(.2, .2, .22) * (1. - smoothstep(-.95, .15, r.y)) + vec3(.06, .05, .05) * (1. - smoothstep(-.3, .7, r.x));
  for (int i = 0; i < 2; i++) {
    vec3 k = i == 0 ? uK1 : uK2;
    float x = dot(r, i == 0 ? uA1 : uA2), y = dot(r, i == 0 ? uB1 : uB2);
    vec2 sz = i == 0 ? vec2(.34, .26) : vec2(.07, .5);
    float m = (1. - smoothstep(sz.x - bl, sz.x + bl, abs(x))) * (1. - smoothstep(sz.y - bl, sz.y + bl, abs(y))) * step(0., dot(r, k));
    c += m * (i == 0 ? vec3(9., 8.8, 8.4) : vec3(5.5, 5.8, 6.4));
  }
  return c;
}
// 表面：压凸（角色 / 标志鼓起来）的坡度只算一次；膜面橘皮纹 + 卡边倒角加在它上面
// 坡度事先在 CPU 上算好放在 R/G 里（128 = 平），这里只取一次
vec2 reliefT(){ return -(texture2D(uEmb, vUv).rg * 255. - 128.) / 400. * uEmbK; }
vec3 tN(vec2 t){ return normalize(uN + uTx * t.x + uTy * t.y); }
vec2 finishT(vec2 t, vec2 px, float micro){
  // 橘皮纹：三组不同方向的波叠起来（权重按原来七组的起伏量补齐）
  vec2 w = px + 3.5 * vec2(sin(px.y * .083 + sin(px.x * .031) * 1.7), sin(px.x * .071 + sin(px.y * .027) * 1.9)); // 先把坐标扭一扭，波纹就不成排
  t += (vec2(.996, .087) * cos(dot(w, vec2(.996, .087)) * .47)
      + vec2(-.643, .766) * cos(dot(w, vec2(-.643, .766)) * .61 + 1.7)
      + vec2(-.342, -.94) * cos(dot(w, vec2(-.342, -.94)) * .79 + 3.4)) * micro * .55;
  // 倒角：只在离卡边 2.6px 以内算，方向直接取圆角矩形的外法线
  vec2 c = px - uSize * .5, q = abs(c) - (uSize * .5 - uRad);
  float sd = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - uRad;
  if (sd > -2.6) {
    vec2 dir = q.x > 0. && q.y > 0. ? normalize(q) * sign(c) : q.x > q.y ? vec2(sign(c.x), 0.) : vec2(0., sign(c.y));
    t += dir * (1. - smoothstep(0., 2.6, -sd)) * .75;
  }
  return t;
}
float fresnel(vec3 n, vec3 v){ return .04 + .96 * pow(1. - max(dot(n, v), 0.), 5.); }
vec4 reliefShade(vec3 nb, float k){ float d = (dot(nb, uK1) - dot(uN, uK1)) * k;
  return d > 0. ? vec4(vec3(d), d) : vec4(0., 0., 0., -d * 1.2); }
vec4 over(vec4 t, vec4 b){ return t + b * (1. - t.a); }
vec4 lightP(vec3 c){ c = 1. - exp(-c * 1.15); return vec4(c, max(max(c.r, c.g), c.b)); }
// 卡背：单片 = 印刷 + 光油 + 压凸；框卡 = 哑光 + 局部亮油；卡砖 = 光栅
void backSide(vec2 px, vec3 P, vec3 V){
  bool inWin = px.x > uWin.x && px.y > uWin.y && px.x < uWin.z && px.y < uWin.w;
  vec2 t0 = reliefT(); vec3 nb = tN(t0), nf = tN(finishT(t0, px, uBack == 1 ? .013 : .05));
  vec3 r = reflect(-V, nf); float F = fresnel(nf, V);
  vec3 spec = vec3(0.); vec4 o = vec4(0.);
  float Pp = 3.2, li = floor(px.x / Pp), u = fract(px.x / Pp);
  bool lens = uBack == 3 && inWin && uBkOK > .5;
  if (uBack == 1) { o = reliefShade(nb, 1.); spec += env(r, .05) * F * .9; }
  else if (uBack == 2) { float m = texture2D(uBk, vUv).a; o = reliefShade(nb, .8) * m;
    spec += env(r, .4) * F * .3 + env(reflect(-V, nb), .02) * F * m * 1.1; }
  else if (lens) { float ph = (u - .5) * 1.5; vec3 nl = normalize(uTx * sin(ph) + uN * cos(ph));
    spec += env(reflect(-V, nl), .03) * fresnel(nl, V) * .9;
    for (int i = 0; i < 2; i++) { vec3 L = normalize((i == 0 ? uL1 : uL2) - P), Hh = normalize(L + V); float c = max(dot(nl, Hh), 0.);
      spec += vec3(pow(c, 90.) * .22 + pow(c, 700.) * .55) * (i == 0 ? 1. : .55); } }
  else spec += env(r, .4) * F * .35;
  if (lens) {
    vec2 ws = uWin.zw - uWin.xy; vec2 lp = (vec2(mix(px.x, (li + .5) * Pp, .45), px.y) - uWin.xy) / ws;
    float vx = dot(V, uTx); vec3 col;
    if (uLenMode == 0) { // 变画：看的角度决定透镜下面露出哪一幅的那一条
      float qv = clamp(1. + vx * 4.2 + (h1(vec2(li, 3.)) - .5) * .1, 0., 2.); col = vec3(0.); float w2 = 0.;
      for (int k = 0; k < 3; k++) { float w = smoothstep(.62, .3, abs(qv - float(k))); col += w * texture2D(uBk, vec2((float(k) + clamp(lp.x, 0., 1.)) / 3., lp.y)).rgb; w2 += w; }
      col /= max(w2, .001);
    } else { // 立体：三层画面按深度横向错开
      vec4 acc = vec4(0.);
      for (int k = 2; k >= 0; k--) { float dpx = (k == 0 ? -16. : k == 1 ? 2. : 18.) * vx * uSize.x / 300.;
        vec4 t = texture2D(uBk, vec2((float(k) + clamp(lp.x + dpx / ws.x, 0., 1.)) / 3., lp.y)); acc = acc + t * (1. - acc.a); }
      col = acc.rgb;
    }
    col *= .92 + .08 * cos((u - .5) * 3.14);
    col = 1. - (1. - col) * exp(-spec);
    gl_FragColor = vec4(col, 1.); return;
  }
  gl_FragColor = over(lightP(spec), o);
}
void main(){
  vec2 px = vUv * uSize;
  vec3 P = uTx * (px.x - uSize.x * .5) + uTy * (px.y - uSize.y * .5);
  vec3 V = normalize(uEye - P);
  if (dot(uN, V) <= 0.) { gl_FragColor = vec4(0.); return; }
  if (uBack > 0) { backSide(px, P, V); return; }
  vec4 mp = texture2D(uMap, vUv) * uK;
  float foil = mp.r, brush = mp.g, glit = mp.b;
  bool inWin = px.x > uWin.x && px.y > uWin.y && px.x < uWin.z && px.y < uWin.w;
  vec3 col = vec3(0.);
  for (int i = 0; i < 2; i++) {
    vec3 Lp = i == 0 ? uL1 : uL2; float wl = i == 0 ? 1. : .55;
    vec3 L = normalize(Lp - P), Hh = normalize(L + V);
    float nh = max(dot(uN, Hh), 0.), nv = max(dot(uN, V), 0.);
    float fres = 1. + 3. * pow(1. - nv, 5.);
    // 覆膜光油
    float gloss;
    if (inWin) gloss = pow(nh, 900.) * .55 + pow(nh, 90.) * .10 + pow(nh, 12.) * .025;
    else if (uSilverBezel > .5) gloss = pow(nh, 400.) * .25 + pow(nh, 40.) * .05;
    else gloss = uMatteBezel > .5 ? pow(nh, 10.) * .05 + pow(nh, 3.) * .02 : pow(nh, 60.) * .12;
    col += vec3(gloss * fres) * wl;
    // 激光闪膜
    if (foil > .001 && (uMode == 2 || (uMode == 3 && uHoloBase > .5))) {
      float phi, shard = 1.;
      if (uMode == 2) phi = 0.74 + .14 * sin(px.y * .018 + px.x * .006);
      else { // 碎冰纹：一块一块的小晶面，每块光栅方向不同
        vec2 c = px / 7.; vec2 ip = floor(c); float best = 9.; vec2 id = ip;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = ip + vec2(x, y); vec2 q = o + h2(o) - c; float dd = dot(q, q); if (dd < best) { best = dd; id = o; } }
        phi = 0.74 + .14 * sin(px.y * .018 + px.x * .006) + (h1(id + 3.7) - .5) * .9; shard = .45 + .55 * h1(id + 8.1);
      }
      vec3 dif = grating(L, V, phi, 760.) * .75;
      float lines = uMode == 2 ? .82 + .18 * sin((px.x * .7071 - px.y * .7071) * 2.1) : 1.;
      vec3 mirror = vec3(pow(nh, 300.) * .5);
      col += (dif * lines * shard + mirror) * foil * wl;
    }
    // 金箔
    if (foil > .001 && uMode == 3 && uHoloBase < .5) {
      vec3 gold = vec3(1., .78, .42);
      float grain = .85 + .15 * h1(floor(px * 1.5));
      col += gold * (pow(nh, 220.) * .55 + pow(nh, 30.) * .09) * grain * foil * wl;
    }
    // 拉丝金属：横向拉丝 → 竖向长条高光
    if (brush > .001) {
      vec3 hc = vec3(dot(Hh, uTx), dot(Hh, uTy), max(dot(Hh, uN), .05));
      float ax = .045, ay = .32;
      float wd = exp(-((hc.x / hc.z) * (hc.x / hc.z) / (ax * ax) + (hc.y / hc.z) * (hc.y / hc.z) / (ay * ay)));
      float row = h1(vec2(floor(px.y * 1.6), floor(px.x / 60.)));
      col += vec3(.93, .95, 1.) * wd * (.55 + .45 * row) * .65 * brush * wl;
    }
    // 碎钻：每 4px 一粒，各自随机倾角，对上了才亮
    if (glit > .001 && (uMode == 3)) {
      vec2 cell = floor(px / 4.); vec2 fp = cell * 4. + .8 + h2(cell) * 2.4;
      float r = .6 + h1(cell + 9.1) * .8, dd = length(px - fp);
      float disc = smoothstep(r + uPx * .6, r * .3, dd);
      if (disc > 0.) {
        vec2 tl = (h2(cell + 5.3) - .5) * .9;
        vec3 nf = normalize(uTx * tl.x + uTy * tl.y + uN);
        float sp = pow(max(dot(nf, Hh), 0.), 500.);
        vec3 tint = uRainGlit > .5 ? mix(vec3(1.), spectral(410. + 280. * h1(cell + 2.2)), .75) : vec3(1., .93, .78);
        col += tint * sp * disc * 2.6 * glit * wl;
      }
    }
  }
  // 覆膜反射整个环境：窗口是亮膜（清楚的灯影），外框是哑光（灯影糊开）；角色压凸，卡边倒角
  vec2 t0 = reliefT(); vec3 nb = tN(t0), nf = tN(finishT(t0, px, inWin ? .011 : .04));
  vec3 r = reflect(-V, nf); float F = fresnel(nf, V);
  if (inWin) col += env(r, .04) * F;
  else if (uSilverBezel > .5) col += env(r, .12) * F * .8;
  else col += env(r, .35) * F * .45;
  gl_FragColor = over(lightP(col), reliefShade(nb, .9) * uK);
}`;

function makeGL(canvas) {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: false });
  if (!gl) return null;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
  const bf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const U = new Proxy({}, { get: (_, n) => gl.getUniformLocation(pr, n) });
  // 另外三张图：正面压凸高度、卡背压凸高度、卡背图案（局部亮油 / 光栅画面）
  const mk = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return t; };
  const embF = mk(), embB = mk(), bk = mk();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.uniform1i(U.uMap, 0); gl.uniform1i(U.uEmb, 1); gl.uniform1i(U.uBk, 2);
  return { gl, U, tex, embF, embB, bk };
}
// 把画布的透明度当成高度，放进 R 通道（压凸用）
function texUpload(t, src, unit) {
  const { gl } = foil.glx;
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, src.w, src.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src.data);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, foil.glx.tex);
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
// 直接从画布上传（不读回 CPU）
function texCanvas(t, c, unit) {
  const { gl } = foil.glx;
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, foil.glx.tex);
}
const FLAT = { w: 1, h: 1, data: new Uint8Array([128, 128, 0, 255]) };
const EMPTY = { w: 1, h: 1, data: new Uint8Array(4) };
const STAR_PTS = [[50, 6], [61, 39], [94, 50], [61, 61], [50, 94], [39, 61], [6, 50], [39, 39]];
function starPath(g, x, y, r) { g.beginPath(); for (const [a, b] of STAR_PTS) g.lineTo(x + ((a - 50) / 44) * r, y + ((b - 50) / 44) * r); g.closePath(); }

// 闪膜分布图：R=激光/金箔，G=拉丝，B=碎钻。角色本身几乎不上膜（真实卡也是角色印白墨打底，背景才是闪膜）

function mapVals(craft, r) {
  const darkHolo = r === 'holo' || r === 'secret' ? 0.3 : r === 'ultra' ? 0.15 : 0;
  switch (craft) {
    case 'brush': return { bezel: [0, r === 'rare' ? 1 : 0.2, 0], rim: [0, 1, 0], win: [0, 0.45, 0], ch: [0, 0.05, 0] };
    case 'laser': return { bezel: [darkHolo, 0, 0], rim: [1, 0, 0], win: [1, 0, 0], ch: [0.1, 0, 0] };
    case 'glitter': return { bezel: [darkHolo, 0, 0.3], rim: [1, 0, 0.6], win: [0.85, 0, 1], ch: [0.08, 0, 0.06] };
    default: return { bezel: [0, 0, 0], rim: [0, 0, 0], win: [0, 0, 0], ch: [0, 0, 0] };
  }
}

const foil = { canvas: null, glx: null, mapW: 0, mapH: 0, key: '', back: null, bkey: '', bkOK: 0 };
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
function foilClearMap() {
  if (!foil.glx) return;
  const { gl, tex } = foil.glx;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  texUpload(foil.glx.embF, FLAT, 1);
  texUpload(foil.glx.embB, FLAT, 1);
  texUpload(foil.glx.bk, EMPTY, 2);
  if (foil.bTimer) (window.cancelIdleCallback || clearTimeout)(foil.bTimer);
  foil.bTimer = 0;
  foil.key = '';
  foil.bkey = '';
  foil.bkOK = 0;
}
// 闪膜分布图：按此刻正面的真实排版画（外框 / 彩边 / 窗口 / 角色轮廓），角色本身几乎不上膜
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
  const bb = bw * 1.7;
  const rad = parseFloat(card.style.getPropertyValue('--rad')) || 24;
  const rimw = { holo: 0.2, ultra: 0.2, secret: 0.27 }[def.rarity] * bw || 0;
  const S = 2;
  const mc = document.createElement('canvas');
  mc.width = Math.round(W * S);
  mc.height = Math.round(H * S);
  const g = mc.getContext('2d');
  g.setTransform(S, 0, 0, S, 0, 0);
  const v = locked ? mapVals('silk', def.rarity) : mapVals(CRAFT[def.rarity], def.rarity);
  const css = (a) => `rgb(${a.map((x) => Math.round(x * 255)).join(',')})`;
  g.fillStyle = css(v.bezel);
  g.fillRect(0, 0, W, H);
  if (rimw) {
    g.strokeStyle = css(v.rim);
    g.lineWidth = rimw * 2;
    g.beginPath();
    g.roundRect(0, 0, W, H, rad);
    g.stroke();
  }
  // 整幅插画的卡：闪膜铺满整幅画，但淡一些，不把画面洗白（像实体的全图闪卡）
  const full = !!def.cardArt;
  g.fillStyle = css(full ? v.win.map((x) => x * 0.6) : v.win);
  g.beginPath();
  g.roundRect(bw, bw, W - 2 * bw, H - bw - bb, rad * 0.42);
  g.fill();
  const art = front.querySelector('.ins-art');
  const sc = Math.min(img.offsetWidth / img.naturalWidth, img.offsetHeight / img.naturalHeight);
  const iw = img.naturalWidth * sc;
  const ih = img.naturalHeight * sc;
  const ix = art.offsetLeft + img.offsetLeft + (img.offsetWidth - iw) / 2;
  const iy = art.offsetTop + img.offsetTop + (img.offsetHeight - ih) / 2;
  if (!full) {
    const o = document.createElement('canvas');
    o.width = mc.width;
    o.height = mc.height;
    const og = o.getContext('2d');
    og.setTransform(S, 0, 0, S, 0, 0);
    og.drawImage(img, ix, iy, iw, ih);
    og.globalCompositeOperation = 'source-in';
    og.fillStyle = css(v.ch);
    og.fillRect(0, 0, W, H);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(o, 0, 0);
  }
  const { gl, tex } = foil.glx;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mc);
  // 压凸：角色轮廓微微鼓起（窄的模糊给边，宽的模糊给弧度）
  // （一倍分辨率就够：本来就是模糊过的；这样只读回四分之一的像素）
  if (!locked && !full) {
    const ES = 0.5; // 半分辨率：本来就是模糊的
    const ec = document.createElement('canvas');
    ec.width = Math.round(W * ES);
    ec.height = Math.round(H * ES);
    const eg = ec.getContext('2d', { willReadFrequently: true });
    eg.setTransform(ES, 0, 0, ES, 0, 0);
    eg.filter = 'blur(1px)'; eg.globalAlpha = 0.55; eg.drawImage(img, ix, iy, iw, ih);
    eg.filter = 'blur(3.5px)'; eg.globalAlpha = 0.45; eg.drawImage(img, ix, iy, iw, ih);
    texUpload(foil.glx.embF, slopeOf(ec, ES), 1);
  } else texUpload(foil.glx.embF, FLAT, 1);
  foil.key = key;
  foil.t0 = performance.now(); // 闪膜在 0.35 秒里淡入
}
// 灯和眼睛：灯的距离按卡宽等比（与样图 300px 宽卡同比例），眼睛就是 .ins-wrap 的透视距离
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
function drawFoil(card, def, rx, ry) {
  if (!foil.glx) return;
  const { gl, U } = foil.glx;
  const W = card.offsetWidth;
  const H = card.offsetHeight;
  const bw = parseFloat(card.style.getPropertyValue('--bw')) || 0;
  const T = parseFloat(card.style.getPropertyValue('--T')) || 0;
  foilSize(W, H);
  const R = rotOf(rx, ry);
  const off = R([0, 0, T / 2 + 1]);
  const rel = (p) => p.map((x, i) => x - off[i]);
  const [L1, L2] = lights(W);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, foil.glx.embF);
  gl.activeTexture(gl.TEXTURE0);
  gl.uniform1i(U.uBack, 0);
  setLights(U, gl, L1, L2);
  gl.uniform1f(U.uRad, parseFloat(card.style.getPropertyValue('--rad')) || 24);
  gl.uniform1f(U.uEmbK, 2.2);
  gl.uniform2f(U.uSize, W, H);
  gl.uniform4f(U.uWin, bw, bw, W - bw, H - bw * 1.7);
  gl.uniform1f(U.uPx, 1 / foil.dpr);
  gl.uniform3fv(U.uTx, R([1, 0, 0]));
  gl.uniform3fv(U.uTy, R([0, 1, 0]));
  gl.uniform3fv(U.uN, R([0, 0, 1]));
  gl.uniform3fv(U.uEye, rel([0, 0, PERSP]));
  gl.uniform3fv(U.uL1, rel(L1));
  gl.uniform3fv(U.uL2, rel(L2));
  const craft = card.classList.contains('locked') ? 'silk' : CRAFT[def.rarity];
  gl.uniform1f(U.uK, clamp((performance.now() - (foil.t0 || 0)) / 350));
  gl.uniform1i(U.uMode, { silk: 0, brush: 1, laser: 2, glitter: 3 }[craft]);
  gl.uniform1f(U.uHoloBase, def.rarity === 'ultra' ? 0 : 1);
  gl.uniform1f(U.uRainGlit, def.rarity === 'ultra' ? 0 : 1);
  gl.uniform1f(U.uMatteBezel, def.rarity === 'rare' ? 0 : 1);
  gl.uniform1f(U.uSilverBezel, def.rarity === 'rare' ? 1 : 0);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

/* ---------- 卡背 ----------
   单片：印刷 + 光油，星标和 NOVA 压凸；框卡：哑光底 + 局部亮油（对上光才亮）；卡砖：光栅（转动时换画面）。
   信息栏是贴在卡背上的：单片 / 框卡的光油盖在它上面，卡砖的光栅在它下面。 */
function backCanvas(card) {
  if (!foil.back) {
    foil.back = document.createElement('canvas');
    foil.back.className = 'ins-glb';
    foil.back.setAttribute('aria-hidden', 'true');
  }
  const back = card.querySelector('.ins-back');
  const g = foil.back.getContext('2d');
  g.clearRect(0, 0, foil.back.width, foil.back.height);
  if (card.classList.contains('f-slab')) back.querySelector('.ins-back-pattern').after(foil.back);
  else back.append(foil.back);
}
function backBuildMap(card, def, locked) {
  if (!foil.glx) return;
  const back = card.querySelector('.ins-back');
  const W = back.offsetWidth;
  const H = back.offsetHeight;
  const fmt = fmtOf(def);
  const key = `${def.id}|${locked}|${W}x${H}`;
  if (key === foil.bkey) return;
  const bw = parseFloat(card.style.getPropertyValue('--bw')) || 0;
  const mkc = (w = W, h = H, S = 1) => { const c = document.createElement('canvas'); c.width = Math.round(w * S); c.height = Math.round(h * S); const g = c.getContext('2d', { willReadFrequently: S === 1 }); g.setTransform(S, 0, 0, S, 0, 0); return [c, g]; };
  const em = back.querySelector('.ins-emblem');
  const svg = em.querySelector('svg');
  const b = em.querySelector('b');
  const sw = svg.clientWidth || em.offsetWidth * 0.28;
  const star = { x: em.offsetLeft + em.offsetWidth / 2, y: em.offsetTop + sw / 2, r: sw / 2 };
  const word = (g) => {
    const cs = getComputedStyle(b);
    g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    g.letterSpacing = cs.letterSpacing;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('NOVA', em.offsetLeft + b.offsetLeft + b.offsetWidth / 2 + (parseFloat(cs.letterSpacing) || 0) / 2, em.offsetTop + b.offsetTop + b.offsetHeight / 2);
  };
  if (fmt === 'single') {
    const [ec, eg] = mkc();
    eg.fillStyle = '#fff';
    eg.filter = 'blur(1px)'; eg.globalAlpha = 0.5; starPath(eg, star.x, star.y, star.r); eg.fill();
    eg.filter = 'blur(5px)'; starPath(eg, star.x, star.y, star.r); eg.fill();
    eg.filter = 'blur(0.8px)'; eg.globalAlpha = 0.9; word(eg);
    texUpload(foil.glx.embB, slopeOf(ec, 1), 1);
    texUpload(foil.glx.bk, EMPTY, 2);
  } else if (fmt === 'framed') {
    // 局部亮油：星格 + 大星标 + NOVA，信息栏那块不上
    const [mc, mg] = mkc(W, H, 2);
    mg.fillStyle = '#fff';
    const sh = back.querySelector('.ins-sheet');
    const step = W / 11;
    for (let y = step / 2, r = 0; y < H; y += step, r++) for (let x = step / 2 + (r % 2) * (step / 2); x < W; x += step) { starPath(mg, x, y, step * 0.16); mg.fill(); }
    mg.clearRect(star.x - star.r * 1.6, em.offsetTop - 6, star.r * 3.2, em.offsetHeight + 12);
    mg.clearRect(sh.offsetLeft - 6, sh.offsetTop - 6, sh.offsetWidth + 12, sh.offsetHeight + 12);
    starPath(mg, star.x, star.y, star.r); mg.fill();
    word(mg);
    const [ec, eg] = mkc();
    eg.filter = 'blur(0.7px)'; eg.drawImage(mc, 0, 0, W, H);
    texUpload(foil.glx.embB, slopeOf(ec, 1), 1);
    texCanvas(foil.glx.bk, mc, 2);
  } else {
    // 光栅：三幅画横着拼成一张图，着色器按视角取
    const img = card.querySelector('.ins-front .ins-art img');
    if (!img || !img.complete || !img.naturalWidth) return;
    const ww = W - 2 * bw, wh = H - 2 * bw;
    const [at, g] = mkc(ww * 3, wh, 2);
    const cy = wh * 0.34;
    const bgGrad = (x) => { const gr = g.createRadialGradient(x + ww / 2, cy, 0, x + ww / 2, cy, wh * 0.75); gr.addColorStop(0, def.edgeColor); gr.addColorStop(1, '#0e0b22'); g.fillStyle = gr; g.fillRect(x, 0, ww, wh); };
    const logo = (x) => { g.fillStyle = '#ffd27a'; starPath(g, x + ww / 2, cy - ww * 0.06, ww * 0.17); g.fill(); g.fillStyle = '#fff'; g.font = `900 ${ww * 0.12}px Outfit, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('NOVA', x + ww / 2, cy + ww * 0.2); };
    if (def.rarity !== 'secret') { // 变画：卡背标志 → 角色 → 稀有度徽记
      bgGrad(0); logo(0);
      const gr = g.createLinearGradient(ww, 0, ww * 2, wh); gr.addColorStop(0, '#1a1440'); gr.addColorStop(1, '#3a2470'); g.fillStyle = gr; g.fillRect(ww, 0, ww, wh);
      if (!locked && def.cardArt) { // 整幅插画：铺满这一幅（裁掉上下一点）
        const k = Math.max(ww / img.naturalWidth, wh / img.naturalHeight);
        g.save(); g.beginPath(); g.rect(ww, 0, ww, wh); g.clip();
        g.drawImage(img, ww * 1.5 - (img.naturalWidth * k) / 2, (wh - img.naturalHeight * k) * 0.3, img.naturalWidth * k, img.naturalHeight * k);
        g.restore();
      } else if (!locked) { const k = Math.min((ww * 0.8) / img.naturalWidth, (wh * 0.5) / img.naturalHeight); g.drawImage(img, ww * 1.5 - (img.naturalWidth * k) / 2, cy - (img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k); }
      g.fillStyle = '#100c26'; g.fillRect(ww * 2, 0, ww, wh);
      g.strokeStyle = def.edgeColor; g.lineWidth = 6; g.beginPath(); g.arc(ww * 2.5, cy, ww * 0.26, 0, 7); g.stroke();
      g.fillStyle = '#fff'; g.font = `900 ${ww * 0.2}px Outfit, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(RCODE[def.rarity], ww * 2.5, cy);
    } else { // 立体：星空 / 光环 / 星标，三层前后错开
      bgGrad(0);
      let sd = 5;
      const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
      g.fillStyle = '#fff';
      for (let i = 0; i < 160; i++) { g.globalAlpha = 0.3 + rnd() * 0.7; g.beginPath(); g.arc(rnd() * ww, rnd() * wh, 0.5 + rnd() * 1.4, 0, 7); g.fill(); }
      g.globalAlpha = 1;
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2;
      for (const r of [0.28, 0.38]) { g.beginPath(); g.ellipse(ww * 1.5, cy, ww * r, ww * r * 0.36, -0.35, 0, 7); g.stroke(); }
      g.fillStyle = def.edgeColor;
      for (let i = 0; i < 6; i++) { const a = i * 1.05; g.beginPath(); g.arc(ww * 1.5 + Math.cos(a) * ww * 0.38, cy + Math.sin(a) * ww * 0.137, 3, 0, 7); g.fill(); }
      logo(ww * 2);
    }
    texUpload(foil.glx.embB, FLAT, 1);
    texCanvas(foil.glx.bk, at, 2);
    foil.bkOK = 1;
  }
  foil.bkey = key;
}
// 两盏灯的方向和柔光箱的朝向（每帧不变的量在这里算好，不用每个像素算）
function setLights(U, gl, L1, L2) {
  for (const [L, k, a, b] of [[L1, 'uK1', 'uA1', 'uB1'], [L2, 'uK2', 'uA2', 'uB2']]) {
    const K = vnorm(L);
    const A = vnorm([-K[2], 0, K[0]]); // cross(K, up)
    const B = [A[1] * K[2] - A[2] * K[1], A[2] * K[0] - A[0] * K[2], A[0] * K[1] - A[1] * K[0]];
    gl.uniform3fv(U[k], K); gl.uniform3fv(U[a], A); gl.uniform3fv(U[b], B);
  }
}
function drawBack(card, def, rx, ry) {
  if (!foil.glx || !foil.back) return;
  const { gl, U } = foil.glx;
  const W = card.offsetWidth;
  const H = card.offsetHeight;
  const bw = parseFloat(card.style.getPropertyValue('--bw')) || 0;
  const T = parseFloat(card.style.getPropertyValue('--T')) || 0;
  const fmt = fmtOf(def);
  foilSize(W, H);
  const bc = foil.back;
  if (bc.width !== foil.canvas.width || bc.height !== foil.canvas.height) { bc.width = foil.canvas.width; bc.height = foil.canvas.height; }
  const R = rotOf(rx, ry);
  const off = R([0, 0, -(T / 2 + 1)]);
  const rel = (p) => p.map((x, i) => x - off[i]);
  const [L1, L2] = lights(W);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, foil.glx.embB);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, foil.glx.bk);
  gl.activeTexture(gl.TEXTURE0);
  gl.uniform2f(U.uSize, W, H);
  gl.uniform4f(U.uWin, bw, bw, W - bw, H - bw);
  gl.uniform1f(U.uPx, 1 / foil.dpr);
  gl.uniform3fv(U.uTx, R([-1, 0, 0]));
  gl.uniform3fv(U.uTy, R([0, 1, 0]));
  gl.uniform3fv(U.uN, R([0, 0, -1]));
  gl.uniform3fv(U.uEye, rel([0, 0, PERSP]));
  gl.uniform3fv(U.uL1, rel(L1));
  gl.uniform3fv(U.uL2, rel(L2));
  setLights(U, gl, L1, L2);
  gl.uniform1f(U.uRad, parseFloat(card.style.getPropertyValue('--rad')) || 24);
  gl.uniform1f(U.uEmbK, fmt === 'single' ? 2.6 : 1.4);
  gl.uniform1i(U.uBack, { single: 1, framed: 2, slab: 3 }[fmt]);
  gl.uniform1i(U.uLenMode, def.rarity === 'secret' ? 1 : 0);
  gl.uniform1f(U.uBkOK, foil.bkOK);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  const g = bc.getContext('2d');
  g.clearRect(0, 0, bc.width, bc.height);
  g.drawImage(foil.canvas, 0, 0);
}

// 侧边：一圈实心金属。圆角边轮廓（最前/最后的薄片法线前后倾约 57°），沿每条边取 9 个点，
// 每点用真实位置算视线和点光源的镜面反射 → 高光是边上一小段会滑动的亮光，而不是整条边一起亮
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
const EDGE_TINT = { common: [190, 192, 200], rare: [246, 248, 252], ultra: [255, 224, 158], holo: 'film', secret: 'film' };
function lightEdges(card, rx, ry) {
  const rarity = (card.className.match(/r-(\w+)/) || [])[1] || 'common';
  const single = card.classList.contains('f-single');
  const matte = rarity === 'common' || single; // 单片卡的边是纸芯，哑光
  const tint = single ? [255, 252, 244] : EDGE_TINT[rarity];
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
    let s = matte ? 0.03 : 0.08 * Math.max(0, -r[1]);
    Ls.forEach((Lp, i) => {
      const w = i ? 0.55 : 1;
      const l = vnorm([Lp[0] - p[0], Lp[1] - p[1], Lp[2] - p[2]]);
      if (matte) s += w * 0.15 * Math.max(0, vdot(n, l));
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
    w: 252 * s,
    h: 312 * s,
    border: 252 * s * SLAB_BW,
    rot: deg * (1 - 0.86 * f) - vel * 3.6,
    op: (0.86 + 0.14 * f) * (1 - smoothstep(2.9, 3.85, Math.abs(d))),
    radius: 24,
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
    w: lerp(228, 384, f),
    h: lerp(322, 480, f),
    rot: 0,
    op: a > 2.75 ? 0 : 1 - smoothstep(1.9, 2.65, a),
    radius: lerp(24, 32, f),
    border: lerp(228, 384, f) * SLAB_BW,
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
    el.className = `hall-card r-${def.rarity} f-${fmtOf(def)}${def.cardArt ? ' has-art' : ''}`;
    el.dataset.i = i;
    el.innerHTML = `
      <span class="hc-art"><img src="${esc(artOf(def))}" alt="" draggable="false"></span>
      <span class="hc-sheen"></span>${slabParts(def)}
      <span class="hc-rarity">${RARITY_CN[def.rarity]}</span>
      <span class="hc-count"></span>`;
    world.append(el);
    return { el, def, bwk: FMT[fmtOf(def)].bw / SLAB_BW, sheen: el.querySelector('.hc-sheen'), count: el.querySelector('.hc-count'), art: el.querySelector('.hc-art') };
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
const TILT_Y = 26; // 拖动最多左右转 26°，永远翻不到背面
const TILT_X = 20;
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
      <img src="${esc(artOf(def))}" alt="" draggable="false">
    </span>
    <span class="hc-sheen"></span>${slabParts(def)}
    <span class="ins-foil"></span><span class="ins-glare"></span>
    <span class="hc-rarity">${RARITY_CN[def.rarity]}</span>
    ${total ? `<span class="hc-count">×${total}</span>` : ''}
    ${canFuse(def) ? '<span class="ins-pill">可合成</span>' : ''}
    <span class="ins-plate">${plateGlass(def, locked)}
      <strong>${locked ? '？？？' : esc(def.name)}</strong>
      <small>${locked ? '尚未收录' : esc(def.trait)}</small>
    </span>`;
}

function faceBack(def, total) {
  const locked = total === 0;
  const { free } = cardStock(def.id);
  const need = FUSE_NEED[def.rarity];
  return `
    <span class="ins-back-pattern"></span><span class="ins-glare"></span>
    <span class="ins-emblem">
      <svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 6 61 39 94 50 61 61 50 94 39 61 6 50 39 39Z"/></svg>
      <b>NOVA</b><em>COLLECTIBLE · ${esc(def.serial)}</em>
    </span>
    <span class="ins-sheet">
      <span class="is-row"><strong>${locked ? '？？？' : esc(def.name)}</strong><span class="hi-chip r-${def.rarity}">${RARITY_CN[def.rarity]}</span></span>
      <span class="is-trait">${locked ? '抽到这张卡后，这里会显示它的介绍。' : esc(def.trait)}</span>
      <span class="is-grid">
        <span><small>拥有</small><b>${total}</b></span>
        <span><small>合成进度</small><b>${locked ? 0 : free}/${need}</b></span>
        <span><small>编号</small><b>${esc(def.serial)}</b></span>
      </span>
    </span>`;
}

// 拆解用的分层：从后往前。层数跟稀有度走，越稀有越多
const HIGH = { holo: 1, ultra: 2, secret: 3 };
function layersHtml(def, total) {
  const locked = total === 0;
  const lv = locked ? 0 : HIGH[def.rarity] || 0;
  const img = esc(artOf(def));
  const L = [
    ['base', '卡底', `<span class="ly-stock"></span><svg class="ly-star" viewBox="0 0 100 100"><path d="M50 6 61 39 94 50 61 61 50 94 39 61 6 50 39 39Z"/></svg>`],
    ['paint', '卡面', `<span class="ly-art"><span class="ins-art-bg" style="${locked ? '' : `background:${def.windowBg}`}"></span></span>`],
    ['char', '角色', `<span class="ly-figure"><img src="${img}" alt="" draggable="false"></span>`],
  ];
  if (lv >= 1) L.push(['foil', '闪膜', '<span class="ly-foil"></span>']);
  if (lv >= 2) L.push(['dust', '星屑', '<span class="ly-dust"></span>']);
  L.push([
    'seal',
    '卡封',
    `<span class="ly-film"></span><span class="ins-glare"></span><span class="sl-bezel"></span>${slabParts(def)}
     <span class="hc-rarity">${RARITY_CN[def.rarity]}</span>
     ${total ? `<span class="hc-count">×${total}</span>` : ''}
     <span class="ins-plate">${plateGlass(def, locked)}<strong>${locked ? '？？？' : esc(def.name)}</strong><small>${locked ? '尚未收录' : esc(def.trait)}</small></span>`,
  ]);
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
  let w = h * 0.78;
  if (w > vw * 0.82) {
    w = vw * 0.82;
    h = w / 0.78;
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
const OPEN_MS = 560;
const CLOSE_MS = 500;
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
  const h = lerp(ah, R.h, p);
  const cx = lerp(ax, R.cx, p);
  const cy = lerp(ay, R.cy, p);
  wrap.style.width = `${w.toFixed(2)}px`;
  wrap.style.height = `${h.toFixed(2)}px`;
  wrap.style.transform = `translate(${(cx - w / 2).toFixed(2)}px, ${(cy - h / 2).toFixed(2)}px) rotate(${lerp(c.lrot, 0, p).toFixed(3)}deg)`;

  const vmin = Math.min(innerWidth, innerHeight);
  const k1 = clamp(vmin * 0.026, 12, 17) / 22; // 检视时角标的缩放
  const day = document.documentElement.dataset.studioLight === 'day';
  const f = c.lf;
  const sy = lerp((12 + 26 * f) * scale, 40, p);
  const sb = lerp((26 + 44 * f) * scale, 80, p);
  const ss = lerp(-14 * scale, -30, p);
  const sa = day ? lerp(0.16 + 0.22 * f, 0.4, p) : lerp(0.3 + 0.3 * f, 0.75, p);
  const st = card.style;
  st.setProperty('--kc', lerp(scale, k1, p).toFixed(4));
  // 卡面底纹按「世界单位」排版再整体缩放：起飞时与轮盘里的条纹完全对齐，放大后像同一张卡被拿近
  st.setProperty('--bgk', (w / c.lw).toFixed(5));
  const F = FMT[fmtOf(CARD_POOL[insp.i])];
  st.setProperty('--bw', `${lerp(c.lbw * scale, R.w * F.bw, p).toFixed(2)}px`);
  st.setProperty('--T', `${(R.w * F.T * smoothstep(0, 1, p)).toFixed(2)}px`);
  st.setProperty('--rad', `${lerp(c.lrad * scale, clamp(R.w * 0.045, 18, 30), p).toFixed(2)}px`);
  st.setProperty('--shadow', `0 ${sy.toFixed(1)}px ${sb.toFixed(1)}px ${ss.toFixed(1)}px ${day ? `rgba(15,23,42,${sa.toFixed(3)})` : `rgba(8,5,25,${sa.toFixed(3)})`}`);
  st.setProperty('--bright', lerp(c.lbright, 1, p).toFixed(3));
  st.setProperty('--sheen-op', (c.lsheen * (1 - p)).toFixed(3));
  st.setProperty('--sheen-x', `${c.lsheenX.toFixed(1)}%`);
  st.setProperty('--img', `${lerp(82, 84, p).toFixed(2)}%`);
  st.setProperty('--imgup', `${lerp(0, -10, p).toFixed(2)}%`);
  st.setProperty('--pv', p.toFixed(3));
  st.setProperty('--pill-op', clamp(1 - p * 1.6).toFixed(3));
  st.setProperty('--plate-op', smoothstep(0.3, 1, p).toFixed(3));
  st.setProperty('--plate-y', `${((1 - p) * 16).toFixed(1)}px`);
  // 拆解按钮：宽屏放在卡片右下方，窄屏放在卡片正下方
  const xb = layer.querySelector('.ins-explode');
  const side = (innerWidth - R.w) / 2 > 96;
  xb.style.left = `${side ? R.cx + R.w / 2 + 22 : R.cx - 26}px`;
  xb.style.top = `${side ? R.cy + R.h / 2 - 52 : R.cy + R.h / 2 + 18}px`;
  xb.style.opacity = smoothstep(0.55, 1, p).toFixed(3);
  xb.style.pointerEvents = p > 0.9 && !insp.closing ? 'auto' : 'none';
  // 背景和轮盘的明暗也跟着同一个进度走
  layer.style.setProperty('--bd', p.toFixed(3));
  const dim = lerp(1, 0.22, p).toFixed(3);
  const fil = p > 0.001 ? `blur(${(2 * p).toFixed(2)}px) saturate(${lerp(1, 0.7, p).toFixed(3)})` : '';
  for (const el of dimmed()) { el.style.opacity = dim; el.style.filter = fil; }
}

const dimmed = () => [world, info, root.querySelector('.hall-head')];

function openInspect(i) {
  if (insp || !visible) return;
  const def = CARD_POOL[i];
  const { total } = cardStock(def.id);
  const layer = root.querySelector('#hallInspect');
  const card = layer.querySelector('.ins-card');
  card.className = `ins-card r-${def.rarity} c-${CRAFT[def.rarity]} f-${fmtOf(def)}${def.cardArt ? ' has-art' : ''}${total ? '' : ' locked'}`;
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
  if (foil.glx) backCanvas(card); // 卡背的光油 / 光栅画布
  card.querySelector('.ins-layers').innerHTML = layersHtml(def, total);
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
  layer.hidden = false;
  cards[i].el.classList.add('is-lifted');
  root.classList.add('inspecting');
  flyTo(1, OPEN_MS, easeOutCubic);
  layer.querySelector('.ins-hint').classList.remove('gone');
  card.focus({ preventScroll: true });
  wakeInspect();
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
  const s = 0.08;
  const md = s * (n - 1);
  els.forEach((el, i) => {
    const e = Math.max(0, Math.min(ex, ex * (1 + md) - (n - 1 - i) * s));
    // 各层从卡底往上叠：第 i 层高度 = i ×（间距 × 自己的进度 + 2.5px）。
    // 越靠前的层出发越早、进度越大，所以每一帧都严格「上面的层在上面」，不会互相穿过去。
    // （之前以中间层为零点向两边推，靠后的半边会被中间的层超过，卡底一度盖住卡面，看起来就是图闪一下。）
    // 最后整体平移，让这一叠始终以中间为轴，不会忽前忽后。
    const z = i * (gap * e + 2.5) - ((n - 1) / 2) * (gap * Math.max(0, ex) + 2.5);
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
  insp.exploded = false;
  root.querySelector('#hallInspect .ins-explode').classList.remove('on');
  root.querySelector('#hallInspect .ins-hint').classList.add('gone');
  flyTo(0, CLOSE_MS, easeInOutCubic);
  wakeInspect();
}

function finishClose() {
  const layer = root.querySelector('#hallInspect');
  // p 已经是 0：放大层和轮盘里的卡完全一样，直接交还
  cards[insp.i].el.classList.remove('is-lifted');
  layer.hidden = true;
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
    insp.ty = TILT_Y * wide * Math.tanh(dx / (140 * wide));
    insp.tx = -TILT_X * Math.min(wide, 1.6) * Math.tanh(dy / (160 * wide));
    // 拖到接近上限时轻轻「嘀」一下，回来一些后才会再响
    const reach = Math.max(Math.abs(insp.ty) / (TILT_Y * wide), Math.abs(insp.tx) / (TILT_X * Math.min(wide, 1.6)));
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
    // 退场：角度跟着进度转回 0（p 降到 0.12 时已经摆正）
    const a = smoothstep(0.12, Math.max(0.13, insp.close.p0), insp.p);
    const rx = insp.close.rx * a;
    const ry = insp.close.ry * a;
    // 拆开着退出：各层边飞边合拢，落地前已合好
    const ex = insp.close.ex * smoothstep(0.35, Math.max(0.36, insp.close.p0), insp.p);
    if (insp.close.ex) paintLayers(ex);
    card.style.transform = cardTransform(rx, ry, ex, insp.close.spin * a);
    slabLight(card, rx, ry);
    // 高光从点下那一刻的样子，随进度平滑回到静止状态（同时还会随飞行进度整体淡出）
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
  const wantY = insp.ty + idle * Math.sin(t * 0.9) * 4;
  const wantX = insp.tx + idle * Math.sin(t * 0.7 + 1) * 2.5;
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
        const go = () => { foil.bTimer = 0; if (insp && !insp.closing) backBuildMap(card, def, locked); };
        foil.bTimer = window.requestIdleCallback ? requestIdleCallback(go, { timeout: 600 }) : setTimeout(go, 200);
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
}

export function hideHall() {
  if (!root) return;
  if (insp) {
    cards[insp.i].el.classList.remove('is-lifted');
    const layer = root.querySelector('#hallInspect');
    layer.hidden = true;
    for (const el of dimmed()) { el.style.opacity = ''; el.style.filter = ''; }
    root.classList.remove('inspecting');
    insp = null;
  }
  root.hidden = true;
  visible = false;
}
