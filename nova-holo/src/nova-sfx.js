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
