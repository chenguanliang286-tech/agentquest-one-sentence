// NOVA 页面切换：抽卡（默认）· 展馆 · 家园
import { CARD_POOL } from './cards-config.js';
import { FUSE_NEED, RARITY_CN, canFuse, fuse, grantTrial, onPackOpened, onChange } from './nova-store.js';
import { eggSvg } from './nova-art.js';
import { initHome, showHome, hideHome } from './nova-home.js';
import { initHall, showHall, hideHall, refresh as refreshHall } from './nova-hall.js';
import { unlockSfx } from './nova-sfx.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/* ---------- 导航 ---------- */
const NAV = [
  { key: 'pull', label: '抽卡', icon: '<path d="M10 2 12.2 7.8 18 10 12.2 12.2 10 18 7.8 12.2 2 10 7.8 7.8Z"/>' },
  { key: 'hall', label: '展馆', icon: '<path d="M2.5 7.5 10 3l7.5 4.5Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M4.5 8.5v6M8.2 8.5v6M11.8 8.5v6M15.5 8.5v6M2.5 17h15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' },
  { key: 'home', label: '家园', icon: '<path d="M3 9.2 10 3.5l7 5.7V17H3Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8 17v-4.5h4V17" fill="none" stroke="currentColor" stroke-width="1.7"/>' },
];

const nav = document.createElement('nav');
nav.className = 'nova-nav';
nav.setAttribute('aria-label', '主导航');
nav.innerHTML = NAV.map(
  (n) => `<a href="#${n.key === 'pull' ? 'pull' : n.key}" data-k="${n.key}"><svg viewBox="0 0 20 20" width="15" height="15" fill="currentColor" aria-hidden="true">${n.icon}</svg><span>${n.label}</span>${n.key === 'hall' ? '<i class="nav-dot" hidden></i>' : ''}</a>`,
).join('');
$('.top-bar').prepend(nav);

/* ---------- 进入页 ----------
   浏览器规定：网页在访客第一次点击、轻触或按键之前不能发出任何声音（鼠标划过不算）。
   所以进来先显示一个「轻触进入」，这一下就是开启声音的那次点击，之后划卡、撕包的音效都能立刻响。
   静音状态下没有声音需要开启，直接跳过。 */
(() => {
  let muted = false;
  try {
    muted = localStorage.getItem('smkt-pack-muted') === '1';
  } catch {}
  if (muted) return;
  const gate = document.createElement('div');
  gate.className = 'nova-gate';
  gate.tabIndex = 0;
  gate.setAttribute('role', 'button');
  gate.setAttribute('aria-label', '轻触进入，开启音效');
  gate.innerHTML = `
    <div class="ng-inner">
      <svg class="ng-star" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 4 61.5 38.5 96 50 61.5 61.5 50 96 38.5 61.5 4 50 38.5 38.5Z"/></svg>
      <strong class="ng-title">NOVA</strong>
      <span class="ng-sub">星闪卡坊</span>
      <span class="ng-tap">轻触进入</span>
      <small class="ng-note">开启音效与全息光效</small>
    </div>`;
  document.body.append(gate);
  const onKey = (e) => {
    if (e.key === 'Tab' || e.metaKey || e.ctrlKey || e.altKey) return;
    enter(e);
  };
  const enter = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (gate.classList.contains('out')) return;
    unlockSfx(); // 抽卡页自己的音效引擎也在同一次点击里启动（它在 window 上监听了这次按下）
    gate.classList.add('out');
    removeEventListener('keydown', onKey, true);
    setTimeout(() => gate.remove(), 650);
  };
  gate.addEventListener('pointerup', enter);
  addEventListener('keydown', onKey, true); // 键盘用户按任意键也能进入
})();

/* ---------- 展馆 ---------- */
initHall({
  onFuse: (def) => startFusion(def),
  onTrial: () => {
    grantTrial();
    toast('体验礼包已到账：3 枚孵化蛋 + 一批卡');
  },
});
const updateDot = () => ($('.nav-dot', nav).hidden = !CARD_POOL.some(canFuse));

/* ---------- 合成动画 ---------- */
const fx = document.createElement('div');
fx.className = 'fusion';
fx.hidden = true;
fx.innerHTML = `<div class="fusion-card" role="dialog" aria-modal="true" aria-labelledby="fusionTitle">
  <div class="fusion-stage" id="fusionStage"></div>
  <h3 id="fusionTitle"></h3><p id="fusionText"></p>
  <div class="fusion-actions" id="fusionActions" hidden>
    <button type="button" class="nova-btn" id="fusionGo">去家园看看</button>
    <button type="button" class="nova-btn ghost" id="fusionClose">留在展馆</button>
  </div></div>`;
document.body.append(fx);

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, reduced ? Math.min(ms, 120) : ms));

async function startFusion(def) {
  const need = FUSE_NEED[def.rarity];
  const pet = fuse(def);
  if (!pet) return;
  const stage = $('#fusionStage');
  const img = esc(def.character?.image);
  stage.innerHTML =
    Array.from({ length: need }, (_, i) => {
      const a = (i / need) * 360;
      return `<div class="orb-card" style="--a:${a}deg;background:${def.windowBg}">${def.cardArt ? `<img class="orb-art" src="${esc(def.cardArt)}" alt="">` : `<img src="${img}" alt="">`}</div>`;
    }).join('') +
    `<div class="fusion-egg">${eggSvg(110)}</div><div class="fusion-burst"></div>
     <div class="fusion-pet"><img src="${img}" alt="${esc(def.name)}"></div>`;
  $('#fusionTitle').textContent = `正在合成 ${def.name}`;
  $('#fusionText').textContent = `${need} 张${RARITY_CN[def.rarity]}卡 + 1 枚孵化蛋`;
  $('#fusionActions').hidden = true;
  fx.hidden = false;
  fx.className = 'fusion';
  await wait(60);
  fx.classList.add('s1'); // 卡片环绕
  await wait(1300);
  fx.classList.add('s2'); // 卡片汇入蛋
  await wait(900);
  fx.classList.add('s3'); // 蛋摇晃
  $('.fusion-egg', stage).innerHTML = eggSvg(110, true);
  await wait(1000);
  fx.classList.add('s4'); // 破壳
  $('#fusionTitle').textContent = `${def.name} 诞生啦`;
  $('#fusionText').textContent = pet.scene === 'room' ? '它已经住进你的小屋。' : '小屋住满了，它先去花园玩。';
  $('#fusionActions').hidden = false;
  $('#fusionGo').focus();
  refreshHall();
}
$('#fusionGo').addEventListener('click', () => {
  fx.hidden = true;
  location.hash = 'home';
});
$('#fusionClose').addEventListener('click', () => (fx.hidden = true));

/* ---------- 提示条 ---------- */
const toastEl = document.createElement('div');
toastEl.className = 'nova-toast';
toastEl.setAttribute('role', 'status');
document.body.append(toastEl);
let toastTimer;
export function toast(html) {
  toastEl.innerHTML = html;
  toastEl.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('on'), 3200);
}

window.addEventListener('nova:pack-opened', (e) => {
  if (onPackOpened(e.detail?.maxRank || 0)) {
    setTimeout(() => toast(`${eggSvg(22)}<span>掉落 1 枚孵化蛋，去展馆合成角色吧</span>`), 900);
  }
});

/* ---------- 路由 ---------- */
const home = initHome({ toast });
function route() {
  let k = (location.hash || '#pull').slice(1);
  if (k === 'collection') k = 'hall'; // 旧链接
  const key = ['hall', 'home'].includes(k) ? k : 'pull';
  const html = document.documentElement;
  const prev = html.dataset.novaView;
  html.dataset.novaView = key;
  // 换界面：新界面用 transform + opacity 淡入上浮（0.38 秒），不动布局属性
  if (prev && prev !== key && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    html.classList.remove('nv-enter');
    void html.offsetWidth;
    html.classList.add('nv-enter');
    clearTimeout(route.t);
    route.t = setTimeout(() => html.classList.remove('nv-enter'), 420);
  }
  nav.querySelectorAll('a').forEach((a) =>
    a.dataset.k === key ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'),
  );
  if (key === 'hall') showHall();
  else hideHall();
  if (key === 'home') showHome();
  else hideHome();
}
window.addEventListener('hashchange', route);
onChange(() => {
  refreshHall();
  updateDot();
  home.refresh();
});
route();
updateDot();
