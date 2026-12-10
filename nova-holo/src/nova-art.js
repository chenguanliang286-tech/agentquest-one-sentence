// NOVA 家园场景美术：全部为 SVG 字符串，世界坐标 1600 × 1000
// 小屋 = 黄昏卧室；花园 = 窗外的暮色星空草地。窗户里画的就是花园的远景，镜头推进时无缝衔接。

const W = 1600;
const H = 1000;

// 稳定伪随机：同一场景每次刷新星星位置都一样
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const svg = (inner, extra = '') =>
  `<svg viewBox="0 0 ${W} ${H}" overflow="visible" xmlns="http://www.w3.org/2000/svg" ${extra}>${inner}</svg>`;

/* ---------------- 花园远景（窗内与室外共用） ---------------- */
function skyArt(id) {
  const r = rng(7);
  let stars = '';
  for (let i = 0; i < 90; i++) {
    const x = -600 + r() * 2800;
    const y = -500 + r() * 980;
    const s = 0.8 + r() * 2.2;
    stars += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${s.toFixed(1)}" fill="#fff" opacity="${(0.35 + r() * 0.6).toFixed(2)}"${i % 6 === 0 ? ' class="twinkle"' : ''}/>`;
  }
  return `
  <defs>
    <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1d1f4f"/>
      <stop offset=".38" stop-color="#46408a"/>
      <stop offset=".62" stop-color="#9a6aa6"/>
      <stop offset=".78" stop-color="#f19a8f"/>
      <stop offset=".9" stop-color="#ffc79a"/>
    </linearGradient>
    <radialGradient id="${id}-moon" cx=".5" cy=".5" r=".5">
      <stop offset=".35" stop-color="#fff4dc" stop-opacity=".22"/><stop offset="1" stop-color="#fff4dc" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${id}-sun" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="#fff1c9" stop-opacity=".95"/>
      <stop offset=".35" stop-color="#ffc58f" stop-opacity=".55"/>
      <stop offset="1" stop-color="#ff9f8a" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="-1200" y="-900" width="4000" height="1650" fill="url(#${id}-sky)"/>
  <rect x="-1200" y="740" width="4000" height="1200" fill="#ffc79a"/>
  <ellipse cx="560" cy="650" rx="520" ry="240" fill="url(#${id}-sun)"/>
  ${stars}
  <g transform="translate(1210 170)">
    <circle r="46" fill="#fff4dc"/>
    <circle cx="20" cy="-12" r="42" fill="#3a3676"/>
    <circle r="110" fill="url(#${id}-moon)"/>
  </g>
  <g fill="#ffd9c4" opacity=".35">
    <ellipse cx="300" cy="520" rx="180" ry="16"/>
    <ellipse cx="420" cy="540" rx="120" ry="10"/>
    <ellipse cx="1150" cy="480" rx="200" ry="14"/>
  </g>`;
}

function mountainsArt() {
  return `
  <path d="M-900 760 L-500 560 L-260 650 L60 470 L330 620 L560 540 L820 650 L1050 500 L1320 630 L1560 520 L1900 660 L2500 560 L2500 900 L-900 900Z" fill="#6f5a9e" opacity=".85"/>
  <path d="M-900 790 L-420 640 L-120 720 L240 600 L520 700 L840 610 L1120 710 L1420 620 L1760 720 L2500 650 L2500 900 L-900 900Z" fill="#5a4a8c"/>`;
}

function hillsArt() {
  // 远处小山丘与几棵圆树
  const tree = (x, y, s, c) =>
    `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-4" y="-6" width="8" height="34" fill="#2c3550"/><circle cy="-30" r="30" fill="${c}"/><circle cx="-14" cy="-18" r="20" fill="${c}"/><circle cx="15" cy="-16" r="21" fill="${c}"/></g>`;
  return `
  <path d="M-900 820 Q-500 700 -100 760 T700 740 T1500 750 T2500 730 L2500 1100 L-900 1100Z" fill="#45607a"/>
  <path d="M-900 860 Q-300 780 300 820 T1300 800 T2500 820 L2500 1100 L-900 1100Z" fill="#3c5a6c"/>
  ${tree(180, 790, 1, '#3b6b6a')}${tree(240, 800, 0.8, '#447873')}
  ${tree(1080, 772, 1.1, '#3b6b6a')}${tree(1150, 782, 0.75, '#447873')}${tree(1420, 790, 0.9, '#3b6b6a')}
  <g transform="translate(860 742)">
    <rect x="-34" y="-30" width="68" height="40" fill="#2f3f5c"/>
    <path d="M-44 -28 L0 -62 L44 -28Z" fill="#283553"/>
    <rect x="-10" y="-20" width="14" height="14" fill="#ffd38a" class="glow-win"/>
  </g>`;
}

/* ---------------- 小屋 ---------------- */
export function roomWall() {
  const r = rng(21);
  let dots = '';
  for (let i = 0; i < 70; i++) {
    const x = r() * W;
    const y = r() * 690;
    dots += `<path transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${(0.5 + r() * 0.6).toFixed(2)})" d="M0 -6 1.6 -1.6 6 0 1.6 1.6 0 6 -1.6 1.6 -6 0 -1.6 -1.6Z" fill="#c7b8ff" opacity=".13"/>`;
  }
  // 地板透视木纹，消失点 (800, 430)
  let planks = '';
  for (let i = -10; i <= 10; i++) {
    const xb = 800 + i * 150;
    planks += `<line x1="${800 + i * 46}" y1="712" x2="${xb}" y2="1000" stroke="#3b2428" stroke-opacity=".35" stroke-width="2"/>`;
  }
  return svg(`
  <defs>
    <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2f2a55"/><stop offset="1" stop-color="#57477c"/>
    </linearGradient>
    <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7a4f45"/><stop offset="1" stop-color="#4a2c2c"/>
    </linearGradient>
    <radialGradient id="lampglow" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="#ffcf8a" stop-opacity=".55"/><stop offset="1" stop-color="#ffcf8a" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="winglow" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="#ffb59a" stop-opacity=".45"/><stop offset="1" stop-color="#ffb59a" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="winclip"><path d="M622 560 V330 A178 178 0 0 1 978 330 V560Z"/></clipPath>
    <linearGradient id="curtain" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#b8607a"/><stop offset=".5" stop-color="#e59aa6"/><stop offset="1" stop-color="#b8607a"/>
    </linearGradient>
  </defs>
  <rect x="-200" y="-200" width="2000" height="920" fill="url(#wall)"/>
  ${dots}
  <rect x="-200" y="712" width="2000" height="400" fill="url(#floor)"/>
  ${planks}
  <rect x="-200" y="700" width="2000" height="18" fill="#2a2246"/>
  <rect x="-200" y="696" width="2000" height="5" fill="#6d5b98"/>

  <ellipse cx="800" cy="420" rx="460" ry="380" fill="url(#winglow)"/>

  <!-- 窗户：里面就是花园远景 -->
  <g class="hot window-hot" id="roomWindow" role="button" aria-label="推开窗户，去花园">
    <g clip-path="url(#winclip)">
      <svg x="560" y="150" width="480" height="410" viewBox="0 120 1600 900" preserveAspectRatio="xMidYMid slice" overflow="hidden">
        ${skyArt('mini')}${mountainsArt()}${hillsArt()}
      </svg>
      <rect x="600" y="140" width="400" height="430" fill="#fff" opacity=".06"/>
      <path d="M660 200 L720 170 L700 520 L650 540Z" fill="#fff" opacity=".07"/>
    </g>
    <path d="M622 560 V330 A178 178 0 0 1 978 330 V560Z" fill="none" stroke="#f3e3cc" stroke-width="22"/>
    <path d="M800 152 V560 M622 380 H978" stroke="#f3e3cc" stroke-width="11"/>
    <rect x="596" y="556" width="408" height="26" rx="6" fill="#f3e3cc"/>
    <rect x="606" y="580" width="388" height="10" rx="4" fill="#c8b39a"/>
    <path class="window-ring" d="M622 560 V330 A178 178 0 0 1 978 330 V560Z" fill="none" stroke="#ffe7b8" stroke-width="4"/>
  </g>

  <!-- 窗帘 -->
  <path d="M520 110 C540 300 520 470 590 640 L640 640 C610 470 640 300 620 110Z" fill="url(#curtain)"/>
  <path d="M1080 110 C1060 300 1080 470 1010 640 L960 640 C990 470 960 300 980 110Z" fill="url(#curtain)"/>
  <rect x="490" y="96" width="620" height="16" rx="8" fill="#e9d2b0"/>
  <circle cx="490" cy="104" r="14" fill="#e9d2b0"/><circle cx="1110" cy="104" r="14" fill="#e9d2b0"/>
  <path d="M540 450 q30 14 64 0" stroke="#f6d38a" stroke-width="7" fill="none"/>
  <path d="M996 450 q30 14 64 0" stroke="#f6d38a" stroke-width="7" fill="none"/>

  <!-- 左墙搁板 -->
  <g transform="translate(140 300)">
    <rect x="0" y="80" width="280" height="14" rx="4" fill="#b88a6a"/>
    <rect x="18" y="14" width="26" height="66" rx="3" fill="#e58c7a"/>
    <rect x="46" y="24" width="22" height="56" rx="3" fill="#7fc3c7"/>
    <rect x="70" y="8" width="28" height="72" rx="3" fill="#f2c46b"/>
    <rect x="102" y="30" width="18" height="50" rx="3" transform="rotate(14 111 80)" fill="#a98bff"/>
    <g transform="translate(200 80)">
      <path d="M-26 0 L-20 -40 H20 L26 0Z" fill="#d9775f"/>
      <path d="M0 -40 C-6 -70 -30 -80 -36 -96 C-12 -92 -4 -76 0 -60 C6 -80 22 -98 40 -96 C30 -78 8 -70 0 -40" fill="#6fbf8c"/>
    </g>
    <g transform="translate(150 80)" class="star-jar">
      <rect x="-20" y="-50" width="40" height="50" rx="10" fill="#cfe9ff" opacity=".35"/>
      <circle cx="-6" cy="-18" r="5" fill="#ffe28a"/><circle cx="7" cy="-30" r="4" fill="#ffe28a"/><circle cx="4" cy="-10" r="3" fill="#ffe28a"/>
      <circle cy="-25" r="34" fill="#ffe28a" opacity=".16"/>
      <rect x="-14" y="-58" width="28" height="9" rx="3" fill="#b88a6a"/>
    </g>
  </g>

  <!-- 右墙画框：星座 -->
  <g transform="translate(1130 230)">
    <rect width="200" height="160" rx="8" fill="#e9d2b0"/>
    <rect x="14" y="14" width="172" height="132" rx="4" fill="#25234a"/>
    <polyline points="40,110 76,70 112,88 150,44 168,100" fill="none" stroke="#c7b8ff" stroke-width="2.5" stroke-opacity=".8"/>
    <g fill="#fff3c4"><circle cx="40" cy="110" r="4"/><circle cx="76" cy="70" r="5"/><circle cx="112" cy="88" r="4"/><circle cx="150" cy="44" r="6"/><circle cx="168" cy="100" r="3.5"/></g>
  </g>
  <g transform="translate(1175 430)">
    <rect width="110" height="84" rx="6" fill="#e9d2b0"/>
    <rect x="10" y="10" width="90" height="64" rx="3" fill="#f6b5a6"/>
    <circle cx="55" cy="44" r="18" fill="#fff1d8"/>
  </g>

  <ellipse cx="1475" cy="330" rx="330" ry="360" fill="url(#lampglow)"/>`);
}

export function roomFloorProps() {
  return svg(`
  <defs>
    <radialGradient id="rug" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="#e7a48f"/><stop offset=".7" stop-color="#c97b6b"/><stop offset="1" stop-color="#a95f5a"/>
    </radialGradient>
  </defs>
  <ellipse cx="800" cy="860" rx="470" ry="98" fill="url(#rug)"/>
  <ellipse cx="800" cy="860" rx="410" ry="78" fill="none" stroke="#f6d3ad" stroke-width="5" stroke-dasharray="2 16" stroke-linecap="round"/>
  <ellipse cx="800" cy="860" rx="300" ry="54" fill="none" stroke="#f6d3ad" stroke-opacity=".5" stroke-width="3"/>

  <!-- 落地灯 -->
  <g transform="translate(1475 760)">
    <ellipse cy="6" rx="60" ry="12" fill="#1b1330" opacity=".45"/>
    <ellipse rx="44" ry="10" fill="#3a2c4f"/>
    <rect x="-5" y="-400" width="10" height="400" fill="#3a2c4f"/>
    <path d="M-80 -390 L-48 -480 H48 L80 -390Z" fill="#ffd9a0"/>
    <path d="M-80 -390 L-48 -480 H48 L80 -390Z" fill="#fff" opacity=".18"/>
    <ellipse cy="-390" rx="80" ry="12" fill="#ffecc4"/>
  </g>

  <!-- 小边桌与茶杯 -->
  <g transform="translate(300 770)">
    <ellipse cy="8" rx="80" ry="13" fill="#1b1330" opacity=".4"/>
    <rect x="-8" y="-110" width="16" height="112" fill="#8a5a46"/>
    <ellipse cy="-112" rx="84" ry="18" fill="#c98f68"/>
    <ellipse cy="-118" rx="84" ry="18" fill="#e0a57b"/>
    <rect x="-24" y="-158" width="34" height="36" rx="8" fill="#f4efe6"/>
    <path d="M10 -150 q18 2 0 18" stroke="#f4efe6" stroke-width="6" fill="none"/>
    <path class="steam" d="M-12 -170 q-10 -16 0 -30 q10 -14 0 -30" stroke="#fff" stroke-opacity=".5" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M30 -126 l10 -26 l10 26Z" fill="#a98bff"/>
  </g>`);
}

export function roomFront() {
  return svg(`
  <!-- 前景：左下大盆栽、右下沙发扶手，镜头推进时最先划过 -->
  <g transform="translate(70 1010)">
    <path d="M-80 0 L-60 -150 H120 L140 0Z" fill="#c96f55"/>
    <rect x="-70" y="-168" width="200" height="30" rx="10" fill="#de8a6c"/>
    <path d="M30 -160 C-60 -250 -140 -300 -160 -420 C-80 -360 -10 -300 30 -200" fill="#4f9a73"/>
    <path d="M40 -160 C30 -300 60 -420 150 -500 C130 -400 90 -300 60 -170" fill="#5fae83"/>
    <path d="M50 -160 C120 -230 220 -250 300 -330 C270 -230 180 -190 70 -150" fill="#478d69"/>
    <path d="M20 -160 C-10 -260 -40 -340 0 -470 C30 -360 40 -260 40 -170" fill="#6dbf92"/>
  </g>
  <g transform="translate(1600 1010)">
    <path d="M-330 0 C-340 -120 -300 -220 -200 -240 H60 V0Z" fill="#7b6fd0"/>
    <path d="M-330 0 C-340 -120 -300 -220 -200 -240 H60 V-200 H-190 C-260 -190 -290 -110 -286 0Z" fill="#9a8fe6"/>
    <circle cx="-210" cy="-150" r="5" fill="#5a4fb0"/><circle cx="-160" cy="-120" r="5" fill="#5a4fb0"/>
  </g>`);
}

/* ---------------- 花园 ---------------- */
export function gardenSky() {
  return svg(skyArt('g'));
}
export function gardenMountains() {
  return svg(mountainsArt());
}
export function gardenHills() {
  return svg(hillsArt());
}

export function gardenMeadow() {
  const r = rng(99);
  let tufts = '';
  for (let i = 0; i < 46; i++) {
    const x = -300 + r() * 2200;
    const y = 900 + r() * 260;
    tufts += `<path transform="translate(${x.toFixed(0)} ${y.toFixed(0)})" d="M-10 0 Q-8 -22 -14 -34 Q-2 -18 0 0 Q2 -26 8 -38 Q8 -16 10 0Z" fill="#2f5a4a" opacity=".7"/>`;
  }
  const lantern = (x, y) =>
    `<g transform="translate(${x} ${y})" class="lantern"><circle r="40" fill="url(#lanternGlow)"/><rect x="-11" y="-14" width="22" height="28" rx="8" fill="#ffd38a"/><rect x="-7" y="-20" width="14" height="6" rx="2" fill="#5b3b46"/></g>`;
  return svg(`
  <defs>
    <linearGradient id="meadow" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#5f8f76"/><stop offset=".5" stop-color="#477564"/><stop offset="1" stop-color="#2e5049"/>
    </linearGradient>
    <radialGradient id="lanternGlow" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="#ffd38a" stop-opacity=".55"/><stop offset="1" stop-color="#ffd38a" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="pond" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f3a597"/><stop offset=".5" stop-color="#8a6db0"/><stop offset="1" stop-color="#3f3c7a"/>
    </linearGradient>
  </defs>
  <path d="M-1200 780 Q-300 720 500 760 T1700 750 T2800 770 L2800 1800 L-1200 1800Z" fill="url(#meadow)"/>
  <path d="M-1200 760 Q-300 700 500 740 T1700 732 T2800 750" fill="none" stroke="#8fc0a0" stroke-width="5" opacity=".5"/>
  <path d="M640 1800 C700 1100 760 900 820 770 C840 900 980 1100 1180 1800Z" fill="#c9a98a" opacity=".55"/>
  <ellipse cx="1240" cy="880" rx="210" ry="48" fill="url(#pond)"/>
  <ellipse cx="1240" cy="880" rx="210" ry="48" fill="none" stroke="#c9e6d4" stroke-opacity=".35" stroke-width="4"/>
  <ellipse cx="1180" cy="872" rx="60" ry="6" fill="#fff" opacity=".25"/>
  ${tufts}

  <!-- 大树 -->
  <g transform="translate(250 800)">
    <ellipse cy="10" rx="170" ry="26" fill="#1e3a35" opacity=".45"/>
    <path d="M-26 0 C-20 -120 -40 -200 -10 -300 H24 C30 -200 30 -110 34 0Z" fill="#5b4057"/>
    <circle cx="0" cy="-380" r="150" fill="#3f7f6d"/>
    <circle cx="-120" cy="-310" r="100" fill="#46897a"/>
    <circle cx="120" cy="-320" r="110" fill="#3a7366"/>
    <circle cx="40" cy="-470" r="100" fill="#529a86"/>
    <circle cx="-60" cy="-440" r="80" fill="#5aa38e"/>
    <path d="M10 -280 C60 -240 120 -250 160 -280" stroke="#ffd38a" stroke-width="2" fill="none" opacity=".7"/>
    ${lantern(40, -262)}${lantern(110, -268)}${lantern(150, -280)}
  </g>

  <!-- 星光邮筒 -->
  <g transform="translate(1480 800)">
    <ellipse cy="6" rx="40" ry="10" fill="#1e3a35" opacity=".45"/>
    <rect x="-5" y="-110" width="10" height="112" fill="#5b4057"/>
    <rect x="-34" y="-160" width="68" height="54" rx="20" fill="#a98bff"/>
    <path d="M0 -146 3 -137 12 -134 3 -131 0 -122 -3 -131 -12 -134 -3 -137Z" fill="#fff3c4"/>
  </g>`);
}

export function gardenFront() {
  const flower = (x, y, c, s = 1) =>
    `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 0 C-4 -50 4 -80 0 -120" stroke="#3d6b55" stroke-width="6" fill="none"/><g transform="translate(0 -124)">${[0, 72, 144, 216, 288]
      .map((a) => `<ellipse rx="12" ry="20" transform="rotate(${a}) translate(0 -16)" fill="${c}"/>`)
      .join('')}<circle r="10" fill="#ffe28a"/></g></g>`;
  return svg(`
  <path d="M-600 1000 Q-200 900 200 960 L200 1400 L-600 1400Z" fill="#284840"/>
  <path d="M1300 980 Q1600 900 2200 940 L2200 1400 L1300 1400Z" fill="#284840"/>
  ${flower(60, 990, '#f6a6b8', 1.2)}${flower(150, 1000, '#fff1d8', 0.9)}${flower(1490, 990, '#c7b8ff', 1.1)}${flower(1570, 1000, '#f6a6b8', 0.85)}
  <g fill="#3a6a55">
    <path d="M-40 1000 Q-10 880 20 800 Q10 900 30 1000Z"/><path d="M230 1000 Q250 900 300 840 Q270 920 270 1000Z"/>
    <path d="M1380 1000 Q1360 900 1320 840 Q1370 900 1410 1000Z"/><path d="M1650 1000 Q1680 880 1720 830 Q1700 920 1690 1000Z"/>
  </g>`);
}

/* ---------------- 孵化蛋 ---------------- */
let eggSeq = 0;
export function eggSvg(size = 64, cracked = false) {
  const gid = `egg${++eggSeq}`;
  return `<svg width="${size}" height="${size * 1.2}" viewBox="0 0 100 120" aria-hidden="true">
    <defs>
      <radialGradient id="${gid}" cx=".38" cy=".3" r=".8">
        <stop offset="0" stop-color="#fffaf0"/><stop offset=".55" stop-color="#f1e2ff"/><stop offset="1" stop-color="#b9a2ff"/>
      </radialGradient>
    </defs>
    <ellipse cx="50" cy="114" rx="30" ry="5" fill="#000" opacity=".2"/>
    <path d="M50 6 C78 6 94 52 94 76 C94 100 74 112 50 112 C26 112 6 100 6 76 C6 52 22 6 50 6Z" fill="url(#${gid})"/>
    <circle cx="32" cy="58" r="6" fill="#ffb5c9" opacity=".8"/><circle cx="66" cy="44" r="4.5" fill="#8fd6e8" opacity=".8"/>
    <circle cx="62" cy="84" r="7" fill="#ffd98a" opacity=".8"/><circle cx="30" cy="90" r="4" fill="#8fd6e8" opacity=".7"/>
    <path d="M50 30 53 39 62 42 53 45 50 54 47 45 38 42 47 39Z" fill="#a98bff"/>
    <ellipse cx="34" cy="32" rx="9" ry="14" fill="#fff" opacity=".7" transform="rotate(-24 34 32)"/>
    ${cracked ? '<path d="M8 70 L24 62 L32 74 L46 60 L56 74 L68 62 L80 72 L92 66" fill="none" stroke="#6b4fd8" stroke-width="3.5" stroke-linejoin="round"/>' : ''}
  </svg>`;
}
