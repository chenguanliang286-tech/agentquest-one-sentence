// NOVA 页面切换：抽卡（默认）· 收藏夹 · 家园
import { CARD_POOL } from './cards-config.js';
import {
  FUSE_NEED, RARITY_CN, EGG_PITY, getState, cardStock, canFuse, fuse, grantTrial, onPackOpened, onChange, defById,
} from './nova-store.js';
import { eggSvg } from './nova-art.js';
import { initHome, showHome, hideHome } from './nova-home.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/* ---------- 导航 ---------- */
const NAV = [
  { key: 'pull', label: '抽卡', icon: '<path d="M10 2 12.2 7.8 18 10 12.2 12.2 10 18 7.8 12.2 2 10 7.8 7.8Z"/>' },
  { key: 'collection', label: '收藏夹', icon: '<path d="M4 3.5h9.5a2 2 0 0 1 2 2V17H6a2 2 0 0 1-2-2Z" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M4 14.5a2 2 0 0 1 2-2h9.5" fill="none" stroke="currentColor" stroke-width="1.7"/>' },
  { key: 'home', label: '家园', icon: '<path d="M3 9.2 10 3.5l7 5.7V17H3Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8 17v-4.5h4V17" fill="none" stroke="currentColor" stroke-width="1.7"/>' },
];

const nav = document.createElement('nav');
nav.className = 'nova-nav';
nav.setAttribute('aria-label', '主导航');
nav.innerHTML = NAV.map(
  (n) => `<a href="#${n.key === 'pull' ? 'pull' : n.key}" data-k="${n.key}"><svg viewBox="0 0 20 20" width="15" height="15" fill="currentColor" aria-hidden="true">${n.icon}</svg><span>${n.label}</span>${n.key === 'collection' ? '<i class="nav-dot" hidden></i>' : ''}</a>`,
).join('');
$('.top-bar').prepend(nav);

/* ---------- 收藏夹 ---------- */
const col = document.createElement('section');
col.className = 'nova-view collection-view';
col.id = 'collectionView';
col.hidden = true;
col.setAttribute('aria-label', '收藏夹');
col.innerHTML = `
  <div class="col-inner">
    <header class="col-head">
      <div>
        <h2>收藏夹</h2>
        <p class="col-sub">同名卡攒够数量，再加 1 枚孵化蛋，就能合成一只住进家园的 Q 版角色。</p>
      </div>
      <div class="col-stats" id="colStats"></div>
    </header>
    <div class="col-grid" id="colGrid"></div>
    <aside class="col-trial">
      <div>
        <strong>体验礼包</strong>
        <span>预览用：送 3 枚孵化蛋和够合成普通、稀有、闪耀角色的卡。只记在养成存档里，不影响抽卡记录。</span>
      </div>
      <button type="button" class="nova-btn ghost" id="trialBtn">领取体验礼包</button>
    </aside>
  </div>`;
document.body.append(col);

function renderCollection() {
  const st = getState();
  const owned = CARD_POOL.filter((d) => cardStock(d.id).total > 0).length;
  $('#colStats').innerHTML = `
    <div><b>${owned}<small> / ${CARD_POOL.length}</small></b><span>已收录</span></div>
    <div class="stat-egg">${eggSvg(26)}<b>${st.eggs}</b><span>孵化蛋</span></div>
    <div><b>${st.pets.length}</b><span>家园居民</span></div>
    <p class="egg-note">每开 1 包有机会掉蛋，${EGG_PITY} 包必掉</p>`;

  $('#colGrid').innerHTML = CARD_POOL.map((d) => {
    const { total, free } = cardStock(d.id);
    const need = FUSE_NEED[d.rarity];
    const locked = total === 0;
    const ready = canFuse(d);
    const pct = Math.min(100, Math.round((free / need) * 100));
    let action;
    if (locked) action = '<span class="tile-note">还没抽到</span>';
    else if (ready) action = `<button type="button" class="nova-btn fuse-btn" data-fuse="${esc(d.id)}">合成</button>`;
    else if (free >= need) action = '<span class="tile-note">卡够了，缺孵化蛋</span>';
    else action = `<span class="tile-note">还差 ${need - free} 张</span>`;
    return `
    <article class="tile r-${d.rarity}${locked ? ' locked' : ''}${ready ? ' ready' : ''}">
      <div class="tile-art" style="background:${locked ? '' : d.windowBg}">
        <img src="${esc(d.character?.image || 'assets/characters/mascot.png')}" alt="" loading="lazy">
        <span class="tile-rarity">${RARITY_CN[d.rarity]}</span>
        ${total > 0 ? `<span class="tile-count">×${total}</span>` : ''}
      </div>
      <div class="tile-body">
        <h3>${locked ? '？？？' : esc(d.name)}</h3>
        <p>${locked ? d.serial : esc(d.trait)}</p>
        <div class="tile-meter" aria-label="合成进度 ${free}/${need}"><i style="width:${locked ? 0 : pct}%"></i></div>
        <div class="tile-foot"><span class="tile-need">${locked ? 0 : free}/${need}</span>${action}</div>
      </div>
    </article>`;
  }).join('');

  const anyReady = CARD_POOL.some(canFuse);
  $('.nav-dot', nav).hidden = !anyReady;
}

col.addEventListener('click', (e) => {
  const b = e.target.closest('[data-fuse]');
  if (b) startFusion(defById(b.dataset.fuse));
});
$('#trialBtn').addEventListener('click', () => {
  grantTrial();
  toast('体验礼包已到账：3 枚孵化蛋 + 一批卡');
});

/* ---------- 合成动画 ---------- */
const fx = document.createElement('div');
fx.className = 'fusion';
fx.hidden = true;
fx.innerHTML = `<div class="fusion-card" role="dialog" aria-modal="true" aria-labelledby="fusionTitle">
  <div class="fusion-stage" id="fusionStage"></div>
  <h3 id="fusionTitle"></h3><p id="fusionText"></p>
  <div class="fusion-actions" id="fusionActions" hidden>
    <button type="button" class="nova-btn" id="fusionGo">去家园看看</button>
    <button type="button" class="nova-btn ghost" id="fusionClose">留在收藏夹</button>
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
  renderCollection();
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
    setTimeout(() => toast(`${eggSvg(22)}<span>掉落 1 枚孵化蛋，去收藏夹合成角色吧</span>`), 900);
  }
});

/* ---------- 路由 ---------- */
const home = initHome({ toast });
function route() {
  const k = (location.hash || '#pull').slice(1);
  const key = ['collection', 'home'].includes(k) ? k : 'pull';
  document.documentElement.dataset.novaView = key;
  nav.querySelectorAll('a').forEach((a) =>
    a.dataset.k === key ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'),
  );
  col.hidden = key !== 'collection';
  if (key === 'collection') renderCollection();
  if (key === 'home') showHome();
  else hideHome();
}
window.addEventListener('hashchange', route);
onChange(() => {
  if (!col.hidden) renderCollection();
  else $('.nav-dot', nav).hidden = !CARD_POOL.some(canFuse);
  home.refresh();
});
route();
renderCollection();
