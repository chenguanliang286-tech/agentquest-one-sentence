/* 卡牌样式规则（展馆和抽卡揭晓共用）
   稀有度 = 特效等级：普通 → 精良 → 镭射 → 2.5D 透视 → 3D 透视，越往上越华丽；
   卡体款式 = 另一条线：纸质薄卡 / 全金属薄卡 / 炫彩薄卡 / 厚框金属卡（高级卡也可以是薄卡）；
   签名卡 = 隐藏款，抽卡时极小概率出现，签名是最上面单独的一层。
   这里只出规则和 DOM；倾斜时各层怎么动由 card-style.css 按 --nx / --ny（-1 ~ 1，卡片朝向）算。 */

// 每级的特效：frame 外框材质、brush 竖拉丝、holo 全息光栅（0 无 / 1 外框 / 2 外框 + 背景暗纹 / 3 满版暗纹）、
// depth 视差层数（0 平面，3 = 背景 / 人物 / 前景，5 = 再加远景光晕和浮出的人物）、foil 烫金细节、glitter 碎钻
export const TIERS = {
  common: { cn: '普通', frame: 'paper', brush: 0, holo: 0, depth: 0, foil: 0, glitter: 0, deco: 0 },
  rare: { cn: '精良', frame: 'silver', brush: 1, holo: 0, depth: 0, foil: 0, glitter: 0, deco: 1 },
  holo: { cn: '镭射', frame: 'silver', brush: 1, holo: 2, depth: 0, foil: 0, glitter: 0, deco: 2 },
  ultra: { cn: '2.5D 透视', frame: 'gold', brush: 1, holo: 3, depth: 3, foil: 1, glitter: 0, deco: 3 },
  secret: { cn: '3D 透视', frame: 'onyx', brush: 1, holo: 3, depth: 5, foil: 2, glitter: 1, deco: 4 },
};

export const BODIES = {
  paper: { cn: '纸质薄卡', T: 0.012, bw: 0.05 },
  metal: { cn: '全金属薄卡', T: 0.014, bw: 0 }, // 无边框，整张竖拉丝金属
  prism: { cn: '炫彩薄卡', T: 0.012, bw: 0.028 }, // 整张彩虹棱镜光，边很窄
  thick: { cn: '厚框金属卡', T: 0.05, bw: 0.065 }, // 有真实厚度，实心金属框带斜面倒角
};
const DEFAULT_BODY = { common: 'paper', rare: 'paper', holo: 'metal', ultra: 'prism', secret: 'thick' };
export const tierOf = (def) => TIERS[def.rarity] || TIERS.common;
export const bodyOf = (def) => (BODIES[def.body] ? def.body : DEFAULT_BODY[def.rarity] || 'paper');

// 签名卡：抽到时的概率（欧皇包翻倍）。普通卡不会出签名
export const SIGN_CHANCE = { common: 0, rare: 0.006, holo: 0.02, ultra: 0.04, secret: 0.08 };
export const rollSigned = (def, godPack = false) => Math.random() < (SIGN_CHANCE[def.rarity] || 0) * (godPack ? 2 : 1);

// 加在卡片根元素上的类：t-稀有度 b-款式 d-视差层数 sg（签名卡）
export function styleClass(def, signed = false) {
  const t = tierOf(def);
  return `cs t-${def.rarity} b-${bodyOf(def)}${t.depth && def.layers ? ` d-${t.depth}` : ''}${signed ? ' sg' : ''}`;
}

// 人脸位置（画窗里的百分比），给镭射和碎钻留出干净的脸
export function faceVars(def) {
  const f = def.faceAt || { x: 0.5, y: 0.22 };
  return `--fcx:${(f.x * 100).toFixed(1)}%;--fcy:${(f.y * 100).toFixed(1)}%`;
}

const url = (s) => `url('${String(s).replace(/['\\]/g, '')}')`;

/* 视差层：背景（去掉人物）、远景光晕（3D）、人物（用插画套人物轮廓）、前景星尘。
   放在画窗里；3D 的人物另有一份放在画窗外（.cs-pop），只允许往上探出画框，看起来像从卡里浮出来 */
export function depthHtml(def) {
  const t = tierOf(def);
  if (!t.depth || !def.layers || !def.cardArt) return '';
  const art = url(def.cardArt);
  const mask = url(def.layers.mask);
  const ch = `style="background-image:${art};-webkit-mask-image:${mask};mask-image:${mask}"`;
  return (
    `<span class="cs-depth" aria-hidden="true">` +
    `<i class="cs-l cs-bg" style="background-image:${url(def.layers.bg)}"></i>` +
    (t.depth >= 5 ? `<i class="cs-l cs-aura"></i>` : '') +
    `<i class="cs-l cs-char" ${ch}></i>` +
    `<i class="cs-l cs-fg"></i>` +
    `</span>`
  );
}
export function popHtml(def) {
  const t = tierOf(def);
  if (t.depth < 5 || !def.layers || !def.cardArt) return '';
  const mask = url(def.layers.mask);
  return `<span class="cs-pop" aria-hidden="true"><i class="cs-l cs-char" style="background-image:${url(def.cardArt)};-webkit-mask-image:${mask};mask-image:${mask}"></i></span>`;
}

// 叠在卡面上的光：竖拉丝、全息光栅、炫彩棱镜、锐利高光、碎钻（轻量版用 CSS 画，完整版由 WebGL 接替）
export function surfaceHtml() {
  return '<i class="cs-brush" aria-hidden="true"></i><i class="cs-holo" aria-hidden="true"></i><i class="cs-prism" aria-hidden="true"></i><i class="cs-glint" aria-hidden="true"></i><i class="cs-dust" aria-hidden="true"></i>';
}

/* 签名：每个字母一段路径，按顺序描边写出来、再填上烫金；倾斜时一道亮光只在签名笔画里扫过。
   签名数据比较大，只在真的出现签名卡时才载入 */
let signsP = null;
let sid = 0;
export function signHtml(def) {
  return `<span class="cs-sign" data-sign="${def.id}" aria-label="签名卡"></span>`;
}
export function fillSigns(root) {
  const slots = [...root.querySelectorAll('.cs-sign[data-sign]:empty')];
  if (!slots.length) return Promise.resolve();
  signsP ||= import('./card-signs.js').then((m) => m.SIGNS);
  return signsP.then((SIGNS) => {
    for (const el of slots) {
      const s = SIGNS[el.dataset.sign];
      if (!s || el.firstChild) continue;
      const id = `sg${++sid}`;
      const paths = s.g.map((d, i) => `<path d="${d}" pathLength="1" style="--i:${i}"/>`).join('');
      const n = s.g.length;
      // 签名后面再拖一笔花体下划线
      const w = s.w;
      const tail = `<path class="sg-tail" d="M${(w * 0.18).toFixed(0)} 22 C ${(w * 0.45).toFixed(0)} 34, ${(w * 0.8).toFixed(0)} 30, ${(w + 6).toFixed(0)} 8" pathLength="1" style="--i:${n}"/>`;
      el.style.setProperty('--n', n + 1);
      el.innerHTML =
        `<svg viewBox="-6 -92 ${(w + 18).toFixed(0)} 136" preserveAspectRatio="xMidYMid meet">` +
        `<defs><linearGradient id="${id}g" x1="0" y1="-80" x2="0" y2="30" gradientUnits="userSpaceOnUse">` +
        `<stop offset="0" stop-color="#fff4c9"/><stop offset=".35" stop-color="#e8c26a"/><stop offset=".62" stop-color="#b17f2c"/><stop offset="1" stop-color="#f3d690"/></linearGradient>` +
        `<clipPath id="${id}c">${s.g.map((d) => `<path d="${d}"/>`).join('')}</clipPath></defs>` +
        `<g class="sg-ink" fill="url(#${id}g)" stroke="url(#${id}g)">${paths}${tail}</g>` +
        `<g class="sg-shine" clip-path="url(#${id}c)"><rect class="sg-glint" x="-60" y="-100" width="60" height="160"/></g>` +
        `</svg>`;
    }
  });
}
// 让签名一笔一笔写出来（加 .go）；已经看过的直接显示（.done）
export function writeSign(root, instant = false) {
  return fillSigns(root).then(() => {
    for (const el of root.querySelectorAll('.cs-sign')) {
      el.classList.remove('go', 'done');
      void el.offsetWidth;
      el.classList.add(instant ? 'done' : 'go');
    }
  });
}
