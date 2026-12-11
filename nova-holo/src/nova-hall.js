// NOVA 展馆：两种看卡方式 + 「换个样子」形变过渡
// 弧形排列与聚光排列的几何参数改编自「夏夏的AI灵感」第 23 期开源组件
// 《弧形焦点画廊》《聚光人像轮播》（MIT License，© 2026 夏夏的AI灵感）。
// 两种排列共用同一组卡片：每帧分别算出两种布局，再按形变进度 morph 逐卡插值。
import { CARD_POOL } from './cards-config.js';
import { FUSE_NEED, RARITY_CN, EGG_PITY, getState, cardStock, canFuse } from './nova-store.js';
import { eggSvg } from './nova-art.js';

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
    rot: deg * (1 - 0.86 * f) - vel * 3.6,
    op: (0.86 + 0.14 * f) * (1 - smoothstep(2.9, 3.85, Math.abs(d))),
    radius: 24,
    border: 0,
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
    border: lerp(0, 7.5, f),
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
let vel = 0;
let dragging = false;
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
    </div>`;
  document.body.append(root);
  world = root.querySelector('#hallWorld');
  info = root.querySelector('#hallInfo');

  cards = CARD_POOL.map((def, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `hall-card r-${def.rarity}`;
    el.dataset.i = i;
    el.innerHTML = `
      <span class="hc-art"><img src="${esc(def.character?.image || 'assets/characters/mascot.png')}" alt="" draggable="false"></span>
      <span class="hc-sheen"></span>
      <span class="hc-rarity">${RARITY_CN[def.rarity]}</span>
      <span class="hc-count"></span>`;
    world.append(el);
    return { el, def, sheen: el.querySelector('.hc-sheen'), count: el.querySelector('.hc-count'), art: el.querySelector('.hc-art') };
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

/* ---------- 交互 ---------- */
function step(delta) {
  target = Math.round(target) + delta;
  wake();
}
function select(i) {
  const cur = ((pos % N) + N) % N;
  let diff = (((i - cur) % N) + N) % N;
  if (diff > N / 2) diff -= N;
  target = pos + diff;
  wake();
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
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.hall-info button')) return;
    dragging = true;
    dragMoved = false;
    startX = e.clientX;
    base = pos;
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
    const next = base - dx / (scale * lerp(230, 270, morph));
    vel = clamp((next - pos) * 10, -1, 1);
    pos = target = next;
    wake();
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    target = Math.round(pos);
    setTimeout(() => (dragMoved = false), 40);
    wake();
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('click', (e) => {
    if (dragMoved) return;
    const c = e.target.closest('.hall-card');
    if (c) select(Number(c.dataset.i));
  });
  stage.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
    else return;
    e.preventDefault();
  });
  stage.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaX) < Math.abs(e.deltaY) || Math.abs(e.deltaX) < 4) return;
      e.preventDefault();
      target += e.deltaX / 400;
      clearTimeout(stage._wt);
      stage._wt = setTimeout(() => {
        target = Math.round(target);
        wake();
      }, 120);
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
    const st = c.el.style;
    st.width = `${w.toFixed(1)}px`;
    st.height = `${h.toFixed(1)}px`;
    st.transform = `translate3d(${(x - w / 2).toFixed(1)}px,${(y - h / 2).toFixed(1)}px,0) rotate(${lerp(a.rot, s.rot, t).toFixed(2)}deg)`;
    const op = lerp(a.op, s.op, t);
    st.opacity = op.toFixed(3);
    st.visibility = op < 0.01 ? 'hidden' : '';
    st.zIndex = String(Math.round(500 - Math.abs(d) * 60));
    st.borderRadius = `${lerp(a.radius, s.radius, t).toFixed(1)}px`;
    st.setProperty('--bw', `${lerp(a.border, s.border, t).toFixed(2)}px`);
    st.setProperty('--f', f.toFixed(3));
    c.art.style.filter = `brightness(${lerp(a.bright, s.bright, t).toFixed(3)})`;
    const sheenShift = lerp(-140, 140, clamp(0.5 - d * 1.35 - vel * 0.25));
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
  if (!dragging) {
    const prev = pos;
    pos += (target - pos) * (reduced ? 1 : 0.14);
    if (Math.abs(target - pos) < 0.0005) pos = target;
    vel = clamp((pos - prev) * 14, -1, 1);
  }
  if (morph !== morphTarget) {
    const k = reduced ? 1 : clamp((now - morphT0) / 1100);
    morph = lerp(morphFrom, morphTarget, k);
    if (k >= 1) morph = morphTarget;
  }
  paint();
  const moving = dragging || pos !== target || morph !== morphTarget || Math.abs(vel) > 0.001;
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
  pos = target = first > 0 ? first : 0;
}

export function showHall() {
  root.hidden = false;
  visible = true;
  measure();
  refresh();
  paint();
  wake();
}

export function hideHall() {
  if (!root) return;
  root.hidden = true;
  visible = false;
}
