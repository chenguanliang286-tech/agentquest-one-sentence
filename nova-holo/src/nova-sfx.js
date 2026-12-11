// NOVA 小音效：全部用 Web Audio 现场合成，不需要音频文件。
// 跟随右上角的静音按钮。
let ctx;
let noise;
let lastTick = 0;

const muted = () => document.getElementById('muteBtn')?.getAttribute('aria-pressed') === 'true';

function audio() {
  if (muted()) return null;
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    if (!noise) {
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.06), ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
    }
    return ctx;
  } catch {
    return null;
  }
}

// 一声「嗒」：带通噪声是棘爪碰到齿的脆响，短正弦是转盘木头的闷声
function click(a, t, freq, vol, body = 1) {
  const src = a.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.9 + Math.random() * 0.2;
  const bp = a.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = 2.6;
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
  src.connect(bp).connect(g).connect(a.destination);
  src.start(t);
  src.stop(t + 0.06);

  const o = a.createOscillator();
  const og = a.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(freq * 0.34, t);
  o.frequency.exponentialRampToValueAtTime(freq * 0.22, t + 0.04);
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(vol * 0.5 * body, t + 0.002);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(og).connect(a.destination);
  o.start(t);
  o.stop(t + 0.06);
}

// 轮盘每转过一张卡响一下；转得越快越脆越响
export function wheelTick(speed = 0) {
  const now = performance.now();
  if (now - lastTick < 24) return; // 太快时合并，避免糊成一片
  lastTick = now;
  const a = audio();
  if (!a) return;
  const s = Math.min(1, Math.abs(speed) / 14);
  const f = (2300 + s * 1500) * (0.96 + Math.random() * 0.08);
  click(a, a.currentTime, f, 0.09 + s * 0.1);
}

// 轮盘停稳：最后两下轻轻的「嗒…嗒」，像珠子落进格子
export function wheelSettle() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  click(a, t, 1900, 0.08, 1.4);
  click(a, t + 0.07, 1700, 0.035, 1.4);
}

/* ---------- 检视音效 ----------
   低级档（普通、稀有）统一一套；高级档（闪耀、传说、秘藏）在同一底子上逐级叠加：
   闪耀 +「叮」，传说 + 双音和弦，秘藏 + 三音和弦与上飘的星屑。 */
const LEVEL = { common: 0, rare: 0, holo: 1, ultra: 2, secret: 3 };
const CHORD = { 1: [1568], 2: [1318.5, 1975.5], 3: [1318.5, 1568, 1975.5] };
let wnoise;
let lastGlint = 0;

function white(a) {
  if (!wnoise) {
    wnoise = a.createBuffer(1, Math.floor(a.sampleRate * 0.5), a.sampleRate);
    const d = wnoise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return wnoise;
}

function env(a, t, peak, attack, dur) {
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(a.destination);
  return g;
}

// 「唰」/「嗖」：一段带通噪声，中心频率从 f0 滑到 f1
function swish(a, t, dur, f0, f1, vol) {
  const src = a.createBufferSource();
  src.buffer = white(a);
  const bp = a.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.4;
  bp.frequency.setValueAtTime(f0, t);
  bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
  src.connect(bp).connect(env(a, t, vol, dur * 0.45, dur));
  src.start(t);
  src.stop(t + dur + 0.02);
}

// 「叮～」：几个正弦泛音，各自慢慢衰减
function chime(a, t, freqs, vol, dur) {
  freqs.forEach((f, i) => {
    const tt = t + i * 0.035;
    for (const [mul, v] of [[1, 1], [2.01, 0.22]]) {
      const o = a.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * mul;
      o.connect(env(a, tt, (vol * v) / Math.sqrt(freqs.length), 0.006, dur));
      o.start(tt);
      o.stop(tt + dur + 0.02);
    }
  });
}

// 秘藏专属：往上飘的星屑
function stardust(a, t, vol) {
  for (let i = 0; i < 9; i++) {
    const tt = t + 0.05 + i * 0.045 + Math.random() * 0.02;
    const o = a.createOscillator();
    o.type = 'sine';
    o.frequency.value = 2600 + i * 260 + Math.random() * 200;
    o.connect(env(a, tt, vol * (1 - i / 12), 0.004, 0.12));
    o.start(tt);
    o.stop(tt + 0.14);
  }
  swish(a, t + 0.05, 0.5, 5000, 9000, vol * 0.5);
}

// 展柜灯亮起的低「嗡」
function hum(a, t, vol, dur) {
  for (const f of [110, 165]) {
    const o = a.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    o.connect(env(a, t, vol * (f === 110 ? 1 : 0.5), 0.09, dur));
    o.start(t);
    o.stop(t + dur + 0.02);
  }
}

function sparkle(a, t, lv, vol = 1) {
  if (!lv) return;
  chime(a, t, CHORD[lv], (0.05 + lv * 0.012) * vol, 0.45 + lv * 0.25);
  if (lv === 3) stardust(a, t, 0.03 * vol);
}

// 点卡放大
export function inspectOpen(rarity) {
  const a = audio();
  if (!a) return;
  const lv = LEVEL[rarity] || 0;
  const t = a.currentTime;
  swish(a, t, 0.28, 700, 3200, 0.12);
  chime(a, t + 0.05, [1760], 0.025, 0.25); // 上扬的一点亮音
  click(a, t + 0.5, 900, 0.05, 2); // 落定的「噗」
  if (lv) hum(a, t + 0.18, 0.05 + lv * 0.02, 0.7 + lv * 0.2);
  if (lv) sparkle(a, t + 0.5, lv, 0.6);
}

// 点空白处退出
export function inspectClose() {
  const a = audio();
  if (!a) return;
  swish(a, a.currentTime, 0.26, 2600, 600, 0.1);
}

// 点击翻面：「唰—啪」，高级卡尾巴上加「叮」
export function inspectFlip(rarity) {
  const a = audio();
  if (!a) return;
  const lv = LEVEL[rarity] || 0;
  const t = a.currentTime;
  swish(a, t, 0.2, 1200, 3800, 0.16);
  click(a, t + 0.11, 2200, 0.13, 1.2); // 翻到侧面那一下「啪」
  sparkle(a, t + 0.2, lv);
}

// 倾斜到上限：极轻的「嘀」
export function inspectEdge() {
  const a = audio();
  if (!a) return;
  chime(a, a.currentTime, [2637], 0.018, 0.12);
}

// 高光快速扫过（只有高级卡）
export function inspectGlint(rarity) {
  const lv = LEVEL[rarity] || 0;
  const now = performance.now();
  if (!lv || now - lastGlint < 420) return;
  lastGlint = now;
  const a = audio();
  if (!a) return;
  chime(a, a.currentTime, CHORD[lv].map((f) => f * 1.5), 0.016 + lv * 0.006, 0.35 + lv * 0.1);
}

/* ---------- 拆解音效 ---------- */
// 拆开：每层飘出时一声轻「嗖」，越往前的层音调越高；高级卡最后带本档的「叮」
export function explodeOut(rarity, layers) {
  const a = audio();
  if (!a) return;
  const lv = LEVEL[rarity] || 0;
  const t = a.currentTime;
  click(a, t, 2400, 0.05, 0.6); // 按钮那一下
  for (let i = 0; i < layers; i++) {
    const tt = t + 0.05 + i * 0.065;
    swish(a, tt, 0.18, 800 + i * 260, 2400 + i * 380, 0.075);
    chime(a, tt + 0.06, [880 * 2 ** (i / 6)], 0.012, 0.16);
  }
  if (lv) sparkle(a, t + 0.08 + layers * 0.065, lv, 0.75);
}

// 合起：收拢的「嗖」，最后干脆的「咔嗒」
export function explodeIn() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  click(a, t, 2400, 0.05, 0.6);
  swish(a, t + 0.02, 0.2, 2800, 900, 0.08);
  click(a, t + 0.27, 1900, 0.13, 1.5);
  click(a, t + 0.31, 1500, 0.05, 1.5);
}

// 进入页面的那一下：在用户的第一次点击里启动音频（浏览器规定声音必须由一次点击/轻触/按键开启）
export function unlockSfx() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  chime(a, t + 0.02, [1046.5, 1568], 0.03, 0.7);
  swish(a, t, 0.4, 900, 4200, 0.04);
}
