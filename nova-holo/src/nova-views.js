// NOVA 页面切换：抽卡（默认）· 展馆 · 家园
import { CARD_POOL } from './cards-config.js';
import { FUSE_NEED, RARITY_CN, canFuse, fuse, grantTrial, onPackOpened, onChange } from './nova-store.js';
import { eggSvg } from './nova-art.js';
import { initHome, showHome, hideHome } from './nova-home.js';
import { initHall, showHall, hideHall, refresh as refreshHall } from './nova-hall.js';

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
      return `<div class="orb-card" style="--a:${a}deg;background:${def.windowBg}"><img src="${img}" alt=""></div>`;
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
  document.documentElement.dataset.novaView = key;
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
