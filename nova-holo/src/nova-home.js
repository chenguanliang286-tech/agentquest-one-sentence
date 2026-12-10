// NOVA 家园：2.5D 分层场景 + 透视相机
// 每一层有自己的深度 d，相机前进 z 时该层放大 d / (d - z)：越近的层放大越快，形成纵深。
// 点窗户 = 相机一路推到窗玻璃上，再淡入从远处推近的花园。
import { RARITY_META } from './cards-config.js';
import { getState, updatePet, defById, SCENE_CAP, sceneCount } from './nova-store.js';
import {
  roomWall, roomFloorProps, roomFront, gardenSky, gardenMountains, gardenHills, gardenMeadow, gardenFront, eggSvg,
} from './nova-art.js';
import { createGlow } from './nova-gl.js';

const W = 1600;
const H = 1000;
const Z_MAX = 3.2;
const WINDOW_Z = 9.55;
const GARDEN_FAR = -7;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const GL_KEY = 'nova-gl-on';
let glow = null;
let glOn = true;
try {
  glOn = localStorage.getItem(GL_KEY) !== '0';
} catch {}

const SCENES = {
  room: {
    title: '我的小屋',
    hint: '点窗户，去花园看看 · 拖动、滚轮或双指缩放',
    short: '点窗户去花园 · 双指缩放',
    layers: [
      { d: 10, art: roomWall },
      { d: 8, art: roomFloorProps, fade: true },
      { d: 7, pets: true, fade: true },
      { d: 4, art: roomFront, fade: true },
    ],
    // 每个居民的落脚点 [x 比例, 脚底 y]
    slots: [[0.42, 840], [0.62, 885], [0.53, 800], [0.3, 905]],
  },
  garden: {
    title: '星光花园',
    hint: '点角色和它互动 · 拖动、滚轮或双指缩放',
    short: '点角色互动 · 左右拖动看看',
    layers: [
      { d: 40, art: gardenSky },
      { d: 22, art: gardenMountains },
      { d: 14, art: gardenHills },
      { d: 7, art: gardenMeadow },
      { d: 7, pets: true },
      { d: 4, art: gardenFront, fade: true, far: true },
    ],
    slots: [[0.5, 850], [0.34, 905], [0.66, 820], [0.58, 945], [0.8, 880], [0.2, 830]],
  },
};

const TALK = [
  '今天也想和你待在一起～', '窗外的星星好亮！', '摸摸头会长高吗？', '嘿嘿，被你发现了',
  '我刚刚在数地板上的木纹', '晚上可以一起看月亮吗', '我梦到自己变成了一张闪卡',
];
const FEED = ['星糖！最喜欢了', '嚼嚼……还想要一颗', '甜甜的，有星星的味道'];

let root;
let hud;
let menu;
let toast = () => {};
let active = 'room';
let visible = false;
let busy = false;
let raf = 0;
let fit = 1;
const cams = { room: { cx: W / 2, cy: H / 2, z: 0 }, garden: { cx: W / 2, cy: H / 2, z: 0 } };
const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
const sceneEls = {};
const petEls = new Map();
let petSig = '';

/* ---------- 声音：轻轻一声「啵」 ---------- */
let actx;
function boop(up = 1) {
  if (document.getElementById('muteBtn')?.getAttribute('aria-pressed') === 'true') return;
  try {
    actx ||= new AudioContext();
    const o = actx.createOscillator();
    const g = actx.createGain();
    const t = actx.currentTime;
    o.type = 'sine';
    o.frequency.setValueAtTime(420 * up, t);
    o.frequency.exponentialRampToValueAtTime(880 * up, t + 0.12);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(actx.destination);
    o.start(t);
    o.stop(t + 0.3);
  } catch {}
}

/* ---------- 构建 ---------- */
function build() {
  root = document.createElement('section');
  root.className = 'nova-view home-view';
  root.id = 'homeView';
  root.hidden = true;
  root.setAttribute('aria-label', '家园');

  for (const [key, sc] of Object.entries(SCENES)) {
    const el = document.createElement('div');
    el.className = `home-scene scene-${key}`;
    el.dataset.scene = key;
    el.innerHTML = sc.layers
      .map((l) => `<div class="h-layer${l.pets ? ' h-pets' : ''}" data-d="${l.d}">${l.art ? l.art() : ''}</div>`)
      .join('') + (key === 'room' ? '<div class="room-light"></div><div class="motes"></div>' : '<div class="fireflies"></div>');
    root.append(el);
    sceneEls[key] = { el, layers: [...el.querySelectorAll('.h-layer')].map((n, i) => ({ n, ...sc.layers[i] })) };
  }
  sceneEls.garden.el.style.opacity = '0';
  sceneEls.garden.el.style.visibility = 'hidden';

  const dots = (cls, n) => Array.from({ length: n }, (_, i) => `<i style="--i:${i};--x:${(i * 37) % 100}%;--y:${(i * 53) % 70 + 15}%"></i>`).join('');
  root.querySelector('.motes').innerHTML = dots('m', 14);
  root.querySelector('.fireflies').innerHTML = dots('f', 18);

  hud = document.createElement('div');
  hud.className = 'home-hud';
  hud.innerHTML = `
    <div class="hud-place">
      <button type="button" class="hud-back" id="backRoom" hidden aria-label="回到小屋">
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M12.5 4 6.5 10l6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>回小屋
      </button>
      <div><strong id="hudTitle"></strong><span id="hudCount"></span></div>
    </div>
    <p class="hud-hint" id="hudHint"></p>
    <button type="button" class="hud-gl" id="glToggle" aria-pressed="true" hidden>
      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M10 2 11.8 8.2 18 10 11.8 11.8 10 18 8.2 11.8 2 10 8.2 8.2Z" fill="currentColor"/></svg><span>光效</span>
    </button>
    <div class="hud-zoom">
      <button type="button" data-zoom="-1" aria-label="缩小">−</button>
      <button type="button" data-zoom="1" aria-label="放大">+</button>
    </div>
    <div class="hud-empty" id="hudEmpty" hidden>
      ${eggSvg(54)}
      <div><strong>这里还空着</strong><span>去收藏夹，用同名卡和孵化蛋合成第一只 Q 版角色。</span></div>
      <a class="nova-btn" href="#collection">去收藏夹</a>
    </div>`;
  const canvas = document.createElement('canvas');
  canvas.className = 'home-gl';
  canvas.setAttribute('aria-hidden', 'true');
  root.append(canvas);
  glow = createGlow(canvas);
  if (glow) {
    const btn = hud.querySelector('#glToggle');
    btn.hidden = false;
    const apply = () => {
      btn.setAttribute('aria-pressed', String(glOn));
      root.classList.toggle('gl-on', glOn);
      canvas.style.display = glOn ? '' : 'none';
    };
    btn.addEventListener('click', () => {
      glOn = !glOn;
      try {
        localStorage.setItem(GL_KEY, glOn ? '1' : '0');
      } catch {}
      apply();
    });
    apply();
  } else {
    canvas.remove();
  }
  root.append(hud);

  menu = document.createElement('div');
  menu.className = 'pet-menu';
  menu.hidden = true;
  root.append(menu);

  document.body.append(root);
  bindInput();
}

/* ---------- 相机 ---------- */
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeIn = (t) => t * t * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function measure() {
  fit = Math.max(innerWidth / W, innerHeight / H);
}

function clampCam(c) {
  const s = 10 / (10 - c.z);
  const hw = innerWidth / (2 * fit * s);
  const hh = innerHeight / (2 * fit * s);
  c.cx = clamp(c.cx, hw, W - hw);
  c.cy = clamp(c.cy, hh, H - hh);
}

function render() {
  mouse.x += (mouse.tx - mouse.x) * 0.06;
  mouse.y += (mouse.ty - mouse.y) * 0.06;
  for (const key of ['room', 'garden']) {
    const s = sceneEls[key];
    if (s.el.style.visibility === 'hidden') continue;
    const c = cams[key];
    for (const l of s.layers) {
      const S = l.d / Math.max(0.05, l.d - c.z);
      const F = fit * S;
      const par = reduced ? 0 : 26 * (10 / l.d - 0.6);
      const tx = innerWidth / 2 - c.cx * F - mouse.x * par;
      const ty = innerHeight / 2 - c.cy * F - mouse.y * par * 0.5;
      l.n.style.transform = `translate3d(${tx.toFixed(1)}px,${ty.toFixed(1)}px,0) scale(${F.toFixed(4)})`;
      let op = 1;
      if (l.fade) op = clamp((l.d - c.z - 0.6) / 1.4, 0, 1);
      if (l.far) op *= clamp((c.z + 5) / 3, 0, 1);
      l.n.style.opacity = op.toFixed(3);
      l.n.style.visibility = op < 0.01 ? 'hidden' : '';
    }
  }
  if (!menu.hidden && menu._pet) placeMenu(menu._pet);
  if (glow && glOn) drawGlow();
}

// 世界坐标 → 屏幕坐标（与 render 中该深度图层的变换一致），第三项是该层缩放
function proj(key, d, x, y) {
  const c = cams[key];
  const F = fit * (d / Math.max(0.05, d - c.z));
  const par = reduced ? 0 : 26 * (10 / d - 0.6);
  return [innerWidth / 2 + (x - c.cx) * F - mouse.x * par, innerHeight / 2 + (y - c.cy) * F - mouse.y * par * 0.5, F];
}

function drawGlow() {
  const roomVis = sceneEls.room.el.style.visibility !== 'hidden';
  const gEl = sceneEls.garden.el;
  const gardenW = gEl.style.visibility === 'hidden' ? 0 : Number(gEl.style.opacity || 1);
  const [wx, wy, wF] = proj('room', 10, 800, 356);
  const [px, py, pF] = proj('room', 8, 800, 835);
  const [lx, ly, lF] = proj('room', 8, 1475, 325);
  const [qx, qy] = proj('room', 8, 1475, 772);
  const [mx, my, mF] = proj('garden', 40, 1210, 170);
  const [sx, sy, sF] = proj('garden', 40, 560, 650);
  const [, hy] = proj('garden', 22, 0, 740);
  const [ox, oy, oF] = proj('garden', 7, 1240, 880);
  const lan = [[290, 538], [360, 532], [400, 520]].map(([x, y]) => {
    const [a, b, F] = proj('garden', 7, x, y);
    return [a, b, 40 * F];
  });
  const zr = cams.room.z;
  glow.draw({
    frozen: reduced,
    roomW: roomVis ? 1 : 0,
    gardenW,
    flash: clamp((zr - 7) / 2.5, 0, 1) ** 2 * (1 - gardenW * 0.6),
    win: [wx, wy, 178 * wF],
    patch: [px, py, 250 * pF, 58 * pF],
    lamp: [lx, ly, 95 * lF],
    lampPool: [qx, qy, 150 * lF, 30 * lF],
    dust: 52 * pF,
    moon: [mx, my, 46 * mF],
    sun: [sx, sy, 380 * sF],
    horizon: hy,
    pond: [ox, oy, 205 * oF, 44 * oF],
    lan,
    fly: 110 * oF,
  });
}

function loop() {
  render();
  raf = visible ? requestAnimationFrame(loop) : 0;
}

function tween(ms, fn) {
  return new Promise((res) => {
    const t0 = performance.now();
    const dur = reduced ? 1 : ms;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / dur);
      fn(t);
      if (t < 1) requestAnimationFrame(step);
      else res();
    };
    requestAnimationFrame(step);
  });
}

function zoomBy(dz, ax = innerWidth / 2, ay = innerHeight / 2) {
  if (busy) return;
  const c = cams[active];
  const nz = clamp(c.z + dz, 0, Z_MAX);
  if (nz === c.z) return;
  // 以指针为锚点：先求指针下的世界坐标，缩放后让它留在原处
  const s0 = 10 / (10 - c.z);
  const s1 = 10 / (10 - nz);
  const wx = c.cx + (ax - innerWidth / 2) / (fit * s0);
  const wy = c.cy + (ay - innerHeight / 2) / (fit * s0);
  c.z = nz;
  c.cx = wx - (ax - innerWidth / 2) / (fit * s1);
  c.cy = wy - (ay - innerHeight / 2) / (fit * s1);
  clampCam(c);
}

/* ---------- 场景切换：穿过窗户 ---------- */
async function goGarden() {
  if (busy || active !== 'room') return;
  busy = true;
  closeMenu();
  root.classList.add('travelling');
  boop(0.8);
  const r = cams.room;
  const from = { ...r };
  const g = cams.garden;
  g.cx = W / 2;
  g.cy = H / 2;
  g.z = GARDEN_FAR;
  const gs = sceneEls.garden.el;
  const roomMove = tween(1600, (t) => {
    const e = easeInOut(t);
    r.cx = from.cx + (800 - from.cx) * e;
    r.cy = from.cy + (362 - from.cy) * e;
    r.z = from.z + (WINDOW_Z - from.z) * e;
  });
  await new Promise((res) => setTimeout(res, reduced ? 0 : 1050));
  gs.style.visibility = '';
  await tween(1800, (t) => {
    gs.style.opacity = String(clamp(t * 3, 0, 1));
    g.z = GARDEN_FAR * (1 - easeOut(t));
  });
  await roomMove;
  sceneEls.room.el.style.visibility = 'hidden';
  active = 'garden';
  root.classList.remove('travelling');
  busy = false;
  refreshHud();
  syncPets(true);
}

async function goRoom() {
  if (busy || active !== 'garden') return;
  busy = true;
  closeMenu();
  root.classList.add('travelling');
  boop(0.7);
  const g = cams.garden;
  const gz = g.z;
  const r = cams.room;
  r.cx = 800;
  r.cy = 362;
  r.z = WINDOW_Z;
  sceneEls.room.el.style.visibility = '';
  const gs = sceneEls.garden.el;
  const out = tween(1300, (t) => {
    g.z = gz + (GARDEN_FAR - gz) * easeIn(t);
    gs.style.opacity = String(clamp(1 - (t - 0.45) / 0.45, 0, 1));
  });
  await new Promise((res) => setTimeout(res, reduced ? 0 : 650));
  await tween(1700, (t) => {
    const e = easeOut(t);
    r.cx = 800;
    r.cy = 362 + (H / 2 - 362) * e;
    r.z = WINDOW_Z * (1 - e);
  });
  await out;
  gs.style.visibility = 'hidden';
  clampCam(r);
  active = 'room';
  root.classList.remove('travelling');
  busy = false;
  refreshHud();
  syncPets(true);
}

/* ---------- 居民 ---------- */
function petLayout(scene) {
  const sc = SCENES[scene];
  const list = getState().pets.filter((p) => p.scene === scene);
  return list.map((p, i) => {
    const [sx, y] = sc.slots[i % sc.slots.length];
    const depth = (y - 780) / 170; // 0 远 → 1 近
    const size = 150 + depth * 70;
    const x = sx + (clamp(p.x, 0, 1) - 0.5) * 0.06;
    return { p, y, size, x, range: [sx - 0.08, sx + 0.08] };
  });
}

function syncPets(force = false) {
  const sig = getState().pets.map((p) => p.uid + p.scene).join('|');
  if (!force && sig === petSig) {
    for (const p of getState().pets) {
      const el = petEls.get(p.uid);
      if (el) el.querySelector('.pet-love').textContent = '♥'.repeat(Math.min(5, 1 + Math.floor(p.love / 3)));
    }
    return;
  }
  petSig = sig;
  petEls.forEach((el) => el.remove());
  petEls.clear();
  for (const scene of ['room', 'garden']) {
    const layer = sceneEls[scene].layers.find((l) => l.pets).n;
    for (const { p, y, size, x, range } of petLayout(scene)) {
      const def = defById(p.id);
      if (!def) continue;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `pet r-${def.rarity}`;
      el.dataset.uid = p.uid;
      el.setAttribute('aria-label', `${def.name}，点一下互动`);
      el.style.cssText = `left:${(x * 100).toFixed(2)}%;top:${(y / H) * 100}%;--h:${(size / H) * 100}%;--aura:${RARITY_META[def.rarity].aura};z-index:${y};--delay:${(-Math.random() * 3).toFixed(2)}s`;
      el.innerHTML = `<i class="pet-shadow"></i><span class="pet-flip"><span class="pet-body"><img src="${def.character.image}" alt="" draggable="false"></span></span><span class="pet-love">${'♥'.repeat(Math.min(5, 1 + Math.floor(p.love / 3)))}</span>`;
      el._x = x;
      el._range = range;
      layer.append(el);
      petEls.set(p.uid, el);
    }
  }
}

// 闲逛：每只角色隔几秒在地板上走几步
setInterval(() => {
  if (!visible || busy || reduced) return;
  for (const el of petEls.values()) {
    if (el.classList.contains('busy') || Math.random() > 0.35) continue;
    const [a, b] = el._range;
    const nx = clamp(el._x + (Math.random() - 0.5) * 0.12, a, b);
    el.classList.toggle('face-left', nx < el._x);
    el.classList.add('walking');
    el._x = nx;
    el.style.left = `${(nx * 100).toFixed(2)}%`;
    clearTimeout(el._walkT);
    el._walkT = setTimeout(() => el.classList.remove('walking'), 2400);
  }
}, 2600);

function say(el, text) {
  el.querySelector('.pet-say')?.remove();
  const b = document.createElement('span');
  b.className = 'pet-say';
  b.textContent = text;
  el.append(b);
  setTimeout(() => b.remove(), 2600);
}

function hearts(el, n = 5, glyph = '♥') {
  for (let i = 0; i < n; i++) {
    const h = document.createElement('i');
    h.className = 'pet-heart';
    h.textContent = glyph;
    h.style.setProperty('--dx', `${(Math.random() - 0.5) * 90}%`);
    h.style.setProperty('--dl', `${i * 0.08}s`);
    el.append(h);
    setTimeout(() => h.remove(), 1500);
  }
}

function react(el, cls) {
  el.classList.remove('hop', 'munch');
  void el.offsetWidth;
  el.classList.add(cls, 'busy');
  clearTimeout(el._busyT);
  el._busyT = setTimeout(() => el.classList.remove(cls, 'busy'), 900);
}

function placeMenu(el) {
  const r = el.getBoundingClientRect();
  const mw = menu.offsetWidth || 240;
  menu.style.left = `${clamp(r.left + r.width / 2 - mw / 2, 10, innerWidth - mw - 10)}px`;
  menu.style.top = `${clamp(r.bottom + 10, 70, innerHeight - menu.offsetHeight - 90)}px`;
}

function openMenu(el) {
  const pet = getState().pets.find((p) => p.uid === el.dataset.uid);
  const def = defById(pet.id);
  const other = pet.scene === 'room' ? 'garden' : 'room';
  const full = sceneCount(other) >= SCENE_CAP[other];
  menu.innerHTML = `
    <div class="pm-head"><strong>${def.name}</strong><span>好感 ${pet.love}</span></div>
    <div class="pm-actions">
      <button type="button" data-act="pat">摸摸</button>
      <button type="button" data-act="feed">喂星糖</button>
      <button type="button" data-act="move" ${full ? 'disabled' : ''}>${other === 'garden' ? '去花园' : '回小屋'}${full ? '（满）' : ''}</button>
    </div>`;
  menu._pet = el;
  menu.hidden = false;
  placeMenu(el);
}
function closeMenu() {
  menu.hidden = true;
  menu._pet = null;
}

function petAction(act) {
  const el = menu._pet;
  if (!el) return;
  const pet = getState().pets.find((p) => p.uid === el.dataset.uid);
  if (act === 'pat') {
    react(el, 'hop');
    hearts(el);
    say(el, TALK[Math.floor(Math.random() * TALK.length)]);
    boop(1.2);
    updatePet(pet.uid, { love: pet.love + 1 });
  } else if (act === 'feed') {
    react(el, 'munch');
    hearts(el, 4, '✦');
    say(el, FEED[Math.floor(Math.random() * FEED.length)]);
    boop(1.5);
    updatePet(pet.uid, { love: pet.love + 2 });
  } else if (act === 'move') {
    const to = pet.scene === 'room' ? 'garden' : 'room';
    closeMenu();
    updatePet(pet.uid, { scene: to, x: Math.random() });
    toast(`${defById(pet.id).name} 搬去了${SCENES[to].title}`);
    return;
  }
  openMenu(el);
}

/* ---------- 输入 ---------- */
function bindInput() {
  const pts = new Map();
  let drag = null;
  let pinch = 0;

  root.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.home-hud, .pet-menu')) {
      drag = null;
      return;
    }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag = { x: e.clientX, y: e.clientY, moved: 0 };
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  root.addEventListener('pointermove', (e) => {
    mouse.tx = (e.clientX / innerWidth - 0.5) * 2;
    mouse.ty = (e.clientY / innerHeight - 0.5) * 2;
    if (!pts.has(e.pointerId) || busy) return;
    const prev = pts.get(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomBy((d - pinch) * 0.012, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch = d;
      drag.moved = 99;
      return;
    }
    const c = cams[active];
    const s = 10 / (10 - c.z);
    c.cx -= (e.clientX - prev.x) / (fit * s);
    c.cy -= (e.clientY - prev.y) / (fit * s);
    clampCam(c);
    drag.moved += Math.abs(e.clientX - prev.x) + Math.abs(e.clientY - prev.y);
    if (drag.moved > 8) root.classList.add('dragging');
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    root.classList.remove('dragging');
  };
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', up);

  root.addEventListener('click', (e) => {
    if (drag && drag.moved > 8) return;
    if (busy) return;
    const actBtn = e.target.closest('[data-act]');
    if (actBtn) return petAction(actBtn.dataset.act);
    const z = e.target.closest('[data-zoom]');
    if (z) return zoomBy(Number(z.dataset.zoom) * 0.9);
    if (e.target.closest('#backRoom')) return goRoom();
    const pet = e.target.closest('.pet');
    if (pet) {
      react(pet, 'hop');
      boop(1);
      return menu._pet === pet && !menu.hidden ? closeMenu() : openMenu(pet);
    }
    if (e.target.closest('.window-hot') && active === 'room') return goGarden();
    if (!e.target.closest('.pet-menu')) closeMenu();
  });

  root.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoomBy(-e.deltaY * 0.0035, e.clientX, e.clientY);
    },
    { passive: false },
  );
  root.addEventListener('keydown', (e) => {
    if (e.key === '+' || e.key === '=') zoomBy(0.6);
    if (e.key === '-') zoomBy(-0.6);
    if (e.key === 'Escape') closeMenu();
  });
  addEventListener('resize', () => {
    measure();
    clampCam(cams[active]);
  });
}

function refreshHud() {
  const sc = SCENES[active];
  hud.querySelector('#hudTitle').textContent = sc.title;
  hud.querySelector('#hudCount').textContent = `居民 ${sceneCount(active)} / ${SCENE_CAP[active]}`;
  hud.querySelector('#hudHint').textContent = innerWidth < 600 ? sc.short : sc.hint;
  hud.querySelector('#backRoom').hidden = active !== 'garden';
  hud.querySelector('#hudEmpty').hidden = getState().pets.length > 0;
  root.dataset.active = active;
}

/* ---------- 对外接口 ---------- */
export function initHome(opts) {
  toast = opts.toast || toast;
  build();
  measure();
  // 让窗户可以用键盘打开
  const win = root.querySelector('#roomWindow');
  win.setAttribute('tabindex', '0');
  win.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      goGarden();
    }
  });
  return {
    refresh() {
      if (!root) return;
      syncPets();
      refreshHud();
    },
  };
}

export function showHome() {
  root.hidden = false;
  visible = true;
  measure();
  clampCam(cams[active]);
  syncPets(true);
  refreshHud();
  if (!raf) raf = requestAnimationFrame(loop);
}

export function hideHome() {
  if (!root) return;
  root.hidden = true;
  visible = false;
  closeMenu();
}

