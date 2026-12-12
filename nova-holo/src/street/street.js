// 3D 街道：横向滑动，室内映射窗户，3D 阳台 / 雨棚
import * as THREE from 'three';
import {
  ASSET_DIR, FLOOR_H, DEPTH_RATIO, BUILDINGS, PLACEHOLDER_UNIT_W, PLACEHOLDER_EXTRA_W,
  INTERIOR, BALCONY, AWNING, ROOF, GROUND, CAMERA, SWIPE, SKYLINE, SKY,
} from './config.js';

const DEG = Math.PI / 180;
const SRGB = THREE.SRGBColorSpace;

// ---------- 渲染器 / 场景 / 相机 ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = SRGB;
renderer.setSize(window.innerWidth, window.innerHeight, false);
document.getElementById('street').appendChild(renderer.domElement);
const canvas = renderer.domElement;
const maxAniso = renderer.capabilities.getMaxAnisotropy();

const scene = new THREE.Scene();
scene.background = skyGradient();

const camera = new THREE.PerspectiveCamera(CAMERA.fov, window.innerWidth / window.innerHeight, 0.5, 3000);
camera.rotation.set(-CAMERA.pitch * DEG, 0, 0);
camera.position.set(0, CAMERA.height, CAMERA.distance);

function skyGradient() {
  const c = document.createElement('canvas');
  c.width = 2; c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, SKY.top);
  grd.addColorStop(1, SKY.bottom);
  g.fillStyle = grd;
  g.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = SRGB;
  return t;
}

// ---------- 工具 ----------
function loadImage(name) {
  return new Promise((resolve) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = ASSET_DIR + name;
  });
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 从立面图左右边缘取墙面颜色（避开屋顶和一楼店铺），返回 sRGB 0~1
function edgeColors(img) {
  const h = 96;
  const w = Math.max(16, Math.round(h * img.naturalWidth / img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const band = (x0, x1) => {
    let r = 0, gg = 0, b = 0, n = 0;
    for (let y = Math.round(h * 0.12); y < Math.round(h * 0.7); y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * 4;
        if (d[i + 3] < 200) continue;
        r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++;
      }
    }
    return n ? [r / n / 255, gg / n / 255, b / n / 255] : null;
  };
  const k0 = Math.max(1, Math.round(w * 0.015)), k1 = Math.max(k0 + 2, Math.round(w * 0.045));
  return { left: band(k0, k1), right: band(w - k1, w - k0) };
}

const srgbColor = (rgb, k = 1) => new THREE.Color().setRGB(rgb[0] * k, rgb[1] * k, rgb[2] * k, SRGB);
function hexToSrgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

// 六个面带明暗系数的单位方块（顶亮、底暗、侧略暗），实例色 × 顶点色
function shadedBox() {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  // 面顺序：+x, -x, +y, -y, +z, -z，每面 4 个顶点
  const k = [0.78, 0.78, 1.0, 0.55, 0.9, 0.5];
  const col = new Float32Array(24 * 3);
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) col.fill(k[f], (f * 4 + v) * 3, (f * 4 + v) * 3 + 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// ---------- 房间图共用纹理（4×2 图集） ----------
const ATLAS_COLS = 4, ATLAS_ROWS = 2;

function paintPlaceholderRoom(g, x0, y0, T, idx) {
  const f = INTERIOR.backWall;
  const a = (1 - f) / 2 * T, b = (1 + f) / 2 * T;
  const pal = [
    ['#f3d3a4', '#e8b97f', '#d79c63', '#b9764a', '#fbe6c4'],
    ['#f0c9a0', '#e2a978', '#c98757', '#9c623f', '#f8dcc0'],
    ['#f5dcb0', '#e9c287', '#d3a062', '#a87a4b', '#fff0d0'],
    ['#efc4a8', '#e0a383', '#c8805f', '#94593f', '#f9d9c6'],
    ['#f2d6b8', '#e3b892', '#c99a70', '#8f6a4d', '#fbe8d4'],
    ['#f6cf9c', '#eab070', '#d18f4f', '#a56635', '#ffe3b8'],
    ['#ecd0b4', '#dcb38f', '#c3936b', '#8a664a', '#f6e2cc'],
    ['#f4d8a8', '#e6bc7a', '#cf9a55', '#9e7240', '#fdebc6'],
  ][idx % 8];
  const [back, side, ceil, floor, light] = pal;
  const P = (x, y) => [x0 + x, y0 + y];
  const poly = (pts, fill) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...P(...p)) : g.moveTo(...P(...p)))); g.closePath(); g.fillStyle = fill; g.fill(); };
  poly([[0, 0], [T, 0], [b, a], [a, a]], ceil);           // 天花板
  poly([[0, T], [T, T], [b, b], [a, b]], floor);          // 地板
  poly([[0, 0], [a, a], [a, b], [0, T]], side);           // 左墙
  poly([[T, 0], [b, a], [b, b], [T, T]], side);           // 右墙
  poly([[a, a], [b, a], [b, b], [a, b]], back);           // 后墙
  // 地板缝（汇聚到灭点），看透视
  g.strokeStyle = 'rgba(60,30,10,0.25)'; g.lineWidth = T / 256;
  for (let i = 1; i < 8; i++) {
    const u = i / 8;
    g.beginPath(); g.moveTo(...P(u * T, T)); g.lineTo(...P(a + u * (b - a), b)); g.stroke();
  }
  // 墙角线
  g.strokeStyle = 'rgba(80,40,15,0.35)';
  [[0, 0, a, a], [T, 0, b, a], [0, T, a, b], [T, T, b, b]].forEach(([p, q, r, s]) => { g.beginPath(); g.moveTo(...P(p, q)); g.lineTo(...P(r, s)); g.stroke(); });
  // 后墙上的画框、灯光
  const bw = b - a;
  g.fillStyle = light;
  g.fillRect(x0 + a + bw * 0.3, y0 + a + bw * 0.18, bw * 0.4, bw * 0.26);
  g.strokeStyle = 'rgba(70,40,20,0.7)'; g.lineWidth = T / 160;
  g.strokeRect(x0 + a + bw * 0.3, y0 + a + bw * 0.18, bw * 0.4, bw * 0.26);
  // 靠后墙的沙发（后墙上一块 + 地板上一块，表现体积）
  const sofaC = ['#7b4a3a', '#5e6b4f', '#7a5a7a', '#4f5f7a'][idx % 4];
  const sx0 = a + bw * 0.15, sx1 = b - bw * 0.15, sy = b - bw * 0.28;
  g.fillStyle = sofaC; g.fillRect(x0 + sx0, y0 + sy, sx1 - sx0, b - sy);
  // 沙发座面：沿透视线往房间前方伸出一点
  const out = (x, y, k) => [T / 2 + (x - T / 2) * k, T / 2 + (y - T / 2) * k];
  poly([[sx0, b], [sx1, b], out(sx1, b, 1.12), out(sx0, b, 1.12)], 'rgba(40,20,10,0.35)');
  // 吊灯光晕
  const rg = g.createRadialGradient(x0 + T / 2, y0 + a * 0.9, 0, x0 + T / 2, y0 + a * 0.9, T * 0.35);
  rg.addColorStop(0, 'rgba(255,230,180,0.55)'); rg.addColorStop(1, 'rgba(255,230,180,0)');
  g.fillStyle = rg; g.fillRect(x0, y0, T, T);
}

function buildAtlas(roomImgs) {
  const T = INTERIOR.tile;
  const c = document.createElement('canvas');
  c.width = T * ATLAS_COLS; c.height = T * ATLAS_ROWS;
  const g = c.getContext('2d');
  roomImgs.forEach((img, i) => {
    const x0 = (i % ATLAS_COLS) * T, y0 = Math.floor(i / ATLAS_COLS) * T;
    if (img) g.drawImage(img, x0, y0, T, T);
    else paintPlaceholderRoom(g, x0, y0, T, i);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = SRGB;
  tex.anisotropy = maxAniso;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  return tex;
}

// ---------- 室内映射材质 ----------
function interiorMaterial(atlas) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: atlas },
      uGrid: { value: new THREE.Vector2(ATLAS_COLS, ATLAS_ROWS) },
      uDepth: { value: INTERIOR.depth },
      uInset: { value: 1.5 / INTERIOR.tile },
      uBright: { value: INTERIOR.brightness },
      uRefl: { value: INTERIOR.reflection },
    },
    vertexShader: /* glsl */`
      attribute vec2 aSize;
      attribute float aTile;
      attribute float aFlip;
      attribute vec2 aBack;
      varying vec3 vPos;
      varying vec3 vDir;
      varying vec2 vUv;
      varying vec2 vSize;
      varying float vTile;
      varying float vFlip;
      varying vec2 vBack;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vPos = vec3(position.xy * aSize, 0.0);   // 窗户中心为原点，单位米
        vDir = wp.xyz - cameraPosition;          // 窗户都朝 +z、不旋转：世界方向即房间方向
        vUv = uv; vSize = aSize; vTile = aTile; vFlip = aFlip; vBack = aBack;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uAtlas;
      uniform vec2 uGrid;
      uniform float uDepth, uInset, uBright, uRefl;
      varying vec3 vPos;
      varying vec3 vDir;
      varying vec2 vUv;
      varying vec2 vSize;
      varying float vTile;
      varying float vFlip;
      varying vec2 vBack;   // 这张房间图的后墙占比（宽、高）
      void main() {
        // 视线与假想房间（宽高 = 窗户，进深 uDepth）的后墙 / 地板 / 天花板 / 左右墙求交
        vec3 d = normalize(vDir);
        if (abs(d.x) < 1e-5) d.x = 1e-5;
        if (abs(d.y) < 1e-5) d.y = 1e-5;
        vec2 hs = vSize * 0.5;
        float tx = (sign(d.x) * hs.x - vPos.x) / d.x;
        float ty = (sign(d.y) * hs.y - vPos.y) / d.y;
        float tz = uDepth / max(-d.z, 1e-4);
        vec3 p = vPos + d * min(tz, min(tx, ty));
        // 交点映射到一点透视房间图：深度 0 时占满整图，深度 uDepth 时缩到后墙比例 vBack（宽、高分开）
        float depth = clamp(-p.z, 0.0, uDepth);
        vec2 z0 = vBack * uDepth / (1.0 - vBack);
        vec2 s = z0 / (z0 + depth);
        vec2 uv = 0.5 + p.xy / vSize * s;
        if (vFlip > 0.5) uv.x = 1.0 - uv.x;
        uv = clamp(uv, uInset, 1.0 - uInset);
        float tile = floor(vTile + 0.5);
        float col = mod(tile, uGrid.x);
        float row = floor(tile / uGrid.x);
        vec2 auv = (vec2(col, uGrid.y - 1.0 - row) + uv) / uGrid;
        vec3 c = texture2D(uAtlas, auv).rgb * uBright;            // 暖光内透：整体提亮
        c = mix(c, vec3(1.0), smoothstep(0.25, 1.0, vUv.y) * uRefl); // 玻璃反光：上浅下透明
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

// ---------- 主流程 ----------
const state = {
  x: 0, xMin: 0, xMax: 0, vel: 0, dragging: false, dirty: true,
  streetX0: 0, streetX1: 0, skyline: null, skyAspect: 1, debug: [],
  roofAngle: 0,
};

async function main() {
  const [facades, rooms, skyImg] = await Promise.all([
    Promise.all(BUILDINGS.map((b) => loadImage(b.facade))),
    Promise.all(INTERIOR.rooms.map(loadImage)),
    loadImage(SKYLINE.file),
  ]);

  // 楼宽、位置
  const specs = BUILDINGS.map((b, i) => {
    const img = facades[i];
    const H = b.floors * FLOOR_H;
    const W = img ? H * img.naturalWidth / img.naturalHeight : b.units * PLACEHOLDER_UNIT_W + PLACEHOLDER_EXTRA_W;
    return { b, img, H, W, D: W * DEPTH_RATIO };
  });
  const total = specs.reduce((s, p) => s + p.W, 0);
  let cursor = -total / 2;
  specs.forEach((p) => { p.cx = cursor + p.W / 2; cursor += p.W; });
  state.streetX0 = -total / 2; state.streetX1 = total / 2;

  const black = [];      // 窗框、阳台栏杆、屋顶栏杆：{ x, y, z, sx, sy, sz }
  const slabs = [];      // 阳台板：{ x, y, z, sx, sy, sz, color }
  const shadows = [];    // 阳台下阴影条
  const windows = [];    // 玻璃平面：{ x, y, w, h, tile, flip }
  const awnings = [];
  const gridLines = [], winLines = [];
  const roofMat = new THREE.MeshBasicMaterial({ color: ROOF.color });
  const rng = mulberry32(INTERIOR.seed);
  const assigned = new Map();
  const nRooms = INTERIOR.rooms.length;

  specs.forEach((p, bi) => {
    const { b, img, H, W, D, cx } = p;
    const base = hexToSrgb(b.color);
    let left = base, right = base, front;
    if (img) {
      const e = edgeColors(img);
      left = e.left || base; right = e.right || base;
      const tex = new THREE.Texture(img);
      tex.colorSpace = SRGB;
      tex.anisotropy = maxAniso;
      tex.needsUpdate = true;
      front = new THREE.MeshBasicMaterial({ map: tex });
    } else {
      front = new THREE.MeshBasicMaterial({ color: srgbColor(base) });
    }
    const wall = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2, (left[2] + right[2]) / 2];
    const sideR = new THREE.MeshBasicMaterial({ color: srgbColor(right, 0.7) });
    const sideL = new THREE.MeshBasicMaterial({ color: srgbColor(left, 0.7) });
    // BoxGeometry 面顺序：+x, -x, +y, -y, +z, -z
    const box = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), [sideR, sideL, roofMat, roofMat, front, sideL]);
    box.position.set(cx, H / 2, -D / 2);
    scene.add(box);

    // 户网格
    const g = b.grid;
    const gx0 = cx - W / 2 + g.left * W + g.offsetX * W;
    const gw = W * (1 - g.left - g.right);
    const gy0 = g.bottom * H + g.offsetY * H;
    const gh = H * (1 - g.top - g.bottom);
    const cw = gw / b.units, rh = gh / b.floors;
    const zg = 0.02;
    for (let r = 0; r <= b.floors; r++) gridLines.push(gx0, gy0 + r * rh, zg, gx0 + gw, gy0 + r * rh, zg);
    for (let c = 0; c <= b.units; c++) gridLines.push(gx0 + c * cw, gy0, zg, gx0 + c * cw, gy0 + gh, zg);

    const win = b.window;
    const F = b.frame ?? INTERIOR.frame, FZ = 0.035, FD = 0.03;
    for (let r = 1; r < b.floors; r++) {
      for (let c = 0; c < b.units; c++) {
        const x = gx0 + (c + 0.5) * cw;
        const fw = (b.floorWindows && b.floorWindows[r + 1]) || {};   // 该楼层单独设的窗高 / 窗底
        const ww = win.w * cw, wh = (fw.h ?? win.h) * rh;
        const wy0 = gy0 + r * rh + (fw.bottom ?? win.bottom) * rh;
        const wcy = wy0 + wh / 2;

        // 房间图：固定种子随机，避开左边和下面的邻居；配置里可指定
        const key = `${r + 1}-${c + 1}`;
        let tile, flip = rng() < 0.5;
        let pick = Math.floor(rng() * nRooms);
        const avoid = [assigned.get(`${bi}:${r}:${c - 1}`), assigned.get(`${bi}:${r - 1}:${c}`),
          c === 0 ? assigned.get(`${bi - 1}:${r}:last`) : undefined];
        for (let k = 0; k < nRooms && avoid.includes(pick); k++) pick = (pick + 1) % nRooms;
        tile = pick;
        const ov = b.rooms && b.rooms[key];
        if (typeof ov === 'number') tile = ov - 1;
        else if (ov && typeof ov === 'object') { tile = (ov.room ?? tile + 1) - 1; flip = !!ov.flip; }
        tile = Math.max(0, Math.min(nRooms - 1, tile));
        assigned.set(`${bi}:${r}:${c}`, tile);
        if (c === b.units - 1) assigned.set(`${bi}:${r}:last`, tile);
        windows.push({ x, y: wcy, w: ww, h: wh, tile, flip });

        // 窗框：四边 + 中间一根竖框
        black.push({ x: x - ww / 2 + F / 2, y: wcy, z: FZ, sx: F, sy: wh, sz: FD });
        black.push({ x: x + ww / 2 - F / 2, y: wcy, z: FZ, sx: F, sy: wh, sz: FD });
        black.push({ x, y: wy0 + wh - F / 2, z: FZ, sx: ww, sy: F, sz: FD });
        black.push({ x, y: wy0 + F / 2, z: FZ, sx: ww, sy: F, sz: FD });
        black.push({ x, y: wcy, z: FZ, sx: F * 0.8, sy: wh, sz: FD });
        winLines.push(
          x - ww / 2, wy0, 0.06, x + ww / 2, wy0, 0.06, x + ww / 2, wy0, 0.06, x + ww / 2, wy0 + wh, 0.06,
          x + ww / 2, wy0 + wh, 0.06, x - ww / 2, wy0 + wh, 0.06, x - ww / 2, wy0 + wh, 0.06, x - ww / 2, wy0, 0.06);

        // 阳台板（板顶 = 窗下沿）
        const bw = cw * BALCONY.widthRatio, bd = BALCONY.depth, t = BALCONY.thick;
        slabs.push({ x, y: wy0 - t / 2, z: bd / 2, sx: bw, sy: t, sz: bd, color: wall });
        shadows.push({ x, y: wy0 - t - BALCONY.shadowH / 2, z: 0.008, sx: bw, sy: BALCONY.shadowH });
        // 栏杆：顶部横杆 + 竖条
        const RT = 0.04, BT = 0.02, rH = BALCONY.railH, yTop = wy0 + rH - RT / 2;
        black.push({ x, y: yTop, z: bd - RT / 2, sx: bw, sy: RT, sz: RT });
        black.push({ x: x - bw / 2 + RT / 2, y: yTop, z: bd / 2, sx: RT, sy: RT, sz: bd });
        black.push({ x: x + bw / 2 - RT / 2, y: yTop, z: bd / 2, sx: RT, sy: RT, sz: bd });
        const nF = Math.max(2, Math.round(bw / BALCONY.barGap));
        for (let k = 0; k <= nF; k++) {
          black.push({ x: x - bw / 2 + RT / 2 + k * (bw - RT) / nF, y: wy0 + rH / 2, z: bd - RT / 2, sx: BT, sy: rH, sz: BT });
        }
        const nS = Math.max(2, Math.round(bd / BALCONY.barGap));
        for (let k = 0; k < nS; k++) {
          const z = 0.03 + k * (bd - RT / 2 - 0.03) / nS;
          black.push({ x: x - bw / 2 + RT / 2, y: wy0 + rH / 2, z, sx: BT, sy: rH, sz: BT });
          black.push({ x: x + bw / 2 - RT / 2, y: wy0 + rH / 2, z, sx: BT, sy: rH, sz: BT });
        }
      }
    }

    // 屋顶一圈细栏杆
    const ins = 0.08, RT = 0.04, yTop = H + ROOF.railH - RT / 2;
    const xl = cx - W / 2 + ins, xr = cx + W / 2 - ins, zf = -ins, zb = -D + ins;
    black.push({ x: cx, y: yTop, z: zf, sx: xr - xl, sy: RT, sz: RT });
    black.push({ x: cx, y: yTop, z: zb, sx: xr - xl, sy: RT, sz: RT });
    black.push({ x: xl, y: yTop, z: (zf + zb) / 2, sx: RT, sy: RT, sz: zf - zb });
    black.push({ x: xr, y: yTop, z: (zf + zb) / 2, sx: RT, sy: RT, sz: zf - zb });
    const post = (x, z) => black.push({ x, y: H + ROOF.railH / 2, z, sx: 0.03, sy: ROOF.railH, sz: 0.03 });
    const nX = Math.max(1, Math.round((xr - xl) / ROOF.postGap));
    for (let k = 0; k <= nX; k++) { post(xl + k * (xr - xl) / nX, zf); post(xl + k * (xr - xl) / nX, zb); }
    const nZ = Math.max(1, Math.round((zf - zb) / ROOF.postGap));
    for (let k = 1; k < nZ; k++) { post(xl, zf - k * (zf - zb) / nZ); post(xr, zf - k * (zf - zb) / nZ); }

    // 一楼雨棚：店铺上方，宽 85%，外凸 1.2 米，向下倾斜
    awnings.push({ x: cx, yTop: b.awningY ?? (gy0 + rh - 0.25), w: W * AWNING.widthRatio });

    // 屋顶视线角（给远景定位：远景底边藏在最低的屋顶后面）
    const ang = Math.atan2(CAMERA.height - H, CAMERA.distance + D);
    state.roofAngle = Math.max(state.roofAngle, ang);
  });

  // --- 实例化：黑色部件（窗框 + 栏杆） ---
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const blackMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0x141416 }), black.length);
  black.forEach((o, i) => blackMesh.setMatrixAt(i, m4.compose(v.set(o.x, o.y, o.z), q.identity(), s.set(o.sx, o.sy, o.sz))));
  scene.add(blackMesh);

  // --- 阳台板 ---
  const slabMesh = new THREE.InstancedMesh(shadedBox(), new THREE.MeshBasicMaterial({ vertexColors: true }), slabs.length);
  slabs.forEach((o, i) => {
    slabMesh.setMatrixAt(i, m4.compose(v.set(o.x, o.y, o.z), q.identity(), s.set(o.sx, o.sy, o.sz)));
    slabMesh.setColorAt(i, srgbColor(o.color));
  });
  scene.add(slabMesh);

  // --- 阳台下阴影条 ---
  const sc = document.createElement('canvas'); sc.width = 2; sc.height = 64;
  const sg = sc.getContext('2d'), sgr = sg.createLinearGradient(0, 0, 0, 64);
  sgr.addColorStop(0, '#fff'); sgr.addColorStop(1, '#000');
  sg.fillStyle = sgr; sg.fillRect(0, 0, 2, 64);
  const shadowMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x0a0a14, transparent: true, opacity: BALCONY.shadowAlpha,
      alphaMap: new THREE.CanvasTexture(sc), depthWrite: false }), shadows.length);
  shadows.forEach((o, i) => shadowMesh.setMatrixAt(i, m4.compose(v.set(o.x, o.y, o.z), q.identity(), s.set(o.sx, o.sy, 1))));
  scene.add(shadowMesh);

  // --- 雨棚 ---
  const awnMesh = new THREE.InstancedMesh(shadedBox(),
    new THREE.MeshBasicMaterial({ vertexColors: true, color: AWNING.color }), awnings.length);
  const tilt = AWNING.tilt * DEG, L = AWNING.depth;
  q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt);
  awnings.forEach((o, i) => awnMesh.setMatrixAt(i,
    m4.compose(v.set(o.x, o.yTop - (L / 2) * Math.sin(tilt), (L / 2) * Math.cos(tilt)), q, s.set(o.w, 0.06, L))));
  q.identity();
  scene.add(awnMesh);

  // --- 窗户玻璃（室内映射） ---
  const atlas = buildAtlas(rooms);
  const wgeo = new THREE.PlaneGeometry(1, 1);
  wgeo.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(windows.flatMap((w) => [w.w, w.h])), 2));
  wgeo.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(windows.map((w) => w.tile)), 1));
  const backOf = (t) => { const o = (INTERIOR.roomBackWall || {})[t + 1]; return [o?.w ?? INTERIOR.backWall, o?.h ?? INTERIOR.backWall]; };
  wgeo.setAttribute('aBack', new THREE.InstancedBufferAttribute(new Float32Array(windows.flatMap((w) => backOf(w.tile))), 2));
  wgeo.setAttribute('aFlip', new THREE.InstancedBufferAttribute(new Float32Array(windows.map((w) => (w.flip ? 1 : 0))), 1));
  const winMesh = new THREE.InstancedMesh(wgeo, interiorMaterial(atlas), windows.length);
  windows.forEach((w, i) => winMesh.setMatrixAt(i, m4.compose(v.set(w.x, w.y, 0.015), q.identity(), s.set(w.w, w.h, 1))));
  winMesh.frustumCulled = false;
  scene.add(winMesh);

  // --- 地面：人行道 + 马路 ---
  const len = total + GROUND.extra * 2;
  const sidewalk = new THREE.Mesh(new THREE.PlaneGeometry(len, GROUND.sidewalk),
    new THREE.MeshBasicMaterial({ color: GROUND.sidewalkColor }));
  sidewalk.rotation.x = -Math.PI / 2;
  sidewalk.position.set(0, 0, GROUND.sidewalk / 2);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(len, GROUND.road),
    new THREE.MeshBasicMaterial({ color: GROUND.roadColor }));
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0, GROUND.sidewalk + GROUND.road / 2);
  scene.add(sidewalk, road);

  // --- 远景天际线 ---
  if (skyImg) {
    const tex = new THREE.Texture(skyImg);
    tex.colorSpace = SRGB; tex.anisotropy = maxAniso; tex.needsUpdate = true;
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    sky.renderOrder = -1;
    state.skyline = sky; state.skyAspect = skyImg.naturalWidth / skyImg.naturalHeight;
    scene.add(sky);
  }

  // --- 调试：每户网格线框 + 玻璃平面边框 ---
  const lineMesh = (arr, color) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }));
    l.renderOrder = 10; l.visible = false;
    scene.add(l);
    return l;
  };
  state.debug = [lineMesh(gridLines, 0x33e6ff), lineMesh(winLines, 0xff3fd2)];

  layout();
  state.x = (state.xMin + state.xMax) / 2;
  state.dirty = true;
  window.__street = { THREE, scene, camera, renderer, state, setX, specs, windows };
}

// ---------- 镜头边界 / 远景尺寸 ----------
function viewHalfWidth(dist) {
  const hv = Math.tan(CAMERA.fov * DEG / 2);
  return hv * camera.aspect * dist;
}

function layout() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  // 楼正面最远处（楼脚 y=0）沿视线方向的深度：这里看到的宽度最大，按它卡住两头，避免露空
  const pr = CAMERA.pitch * DEG;
  const half = viewHalfWidth(CAMERA.height * Math.sin(pr) + CAMERA.distance * Math.cos(pr));
  state.xMin = state.streetX0 + half;
  state.xMax = state.streetX1 - half;
  if (state.xMin > state.xMax) state.xMin = state.xMax = (state.streetX0 + state.streetX1) / 2;
  state.x = Math.min(state.xMax, Math.max(state.xMin, state.x));

  if (state.skyline) {
    const L = SKYLINE.distance, dist = CAMERA.distance + L;
    const width = ((state.xMax - state.xMin) + 2 * viewHalfWidth(dist / Math.cos(CAMERA.pitch * DEG))) * 1.1;
    const height = width / state.skyAspect;
    const bottom = CAMERA.height - dist * Math.tan(state.roofAngle + 1.5 * DEG);
    state.skyline.scale.set(width, height, 1);
    state.skyline.position.set((state.streetX0 + state.streetX1) / 2, bottom + height / 2, -L);
  }
  state.dirty = true;
}

function setX(x) {
  state.x = Math.min(state.xMax, Math.max(state.xMin, x));
  state.dirty = true;
}

// ---------- 滑动：拖动 + 惯性 ----------
let pid = null, lastX = 0, samples = [];
const metersPerPx = () => 2 * Math.tan(CAMERA.fov * DEG / 2) * (CAMERA.distance / Math.cos(CAMERA.pitch * DEG)) / window.innerHeight;

canvas.addEventListener('pointerdown', (e) => {
  if (pid !== null) return;
  pid = e.pointerId; lastX = e.clientX;
  canvas.setPointerCapture(pid);
  state.dragging = true; state.vel = 0;
  samples = [{ t: performance.now(), x: state.x }];
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== pid) return;
  const dx = e.clientX - lastX;
  lastX = e.clientX;
  setX(state.x - dx * metersPerPx());
  const now = performance.now();
  samples.push({ t: now, x: state.x });
  while (samples.length > 2 && now - samples[0].t > 100) samples.shift();
});
const release = (e) => {
  if (e.pointerId !== pid) return;
  pid = null; state.dragging = false;
  const a = samples[0], b = samples[samples.length - 1];
  const dt = (b.t - a.t) / 1000;
  state.vel = dt > 0.008 && performance.now() - b.t < 80 ? (b.x - a.x) / dt : 0;
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

// ---------- 调试开关 ----------
function toggleDebug() {
  state.debug.forEach((l) => { l.visible = !l.visible; });
  document.getElementById('debug-btn').classList.toggle('on', !!state.debug[0]?.visible);
  state.dirty = true;
}
window.addEventListener('keydown', (e) => { if (e.key === 'd' || e.key === 'D') toggleDebug(); });
document.getElementById('debug-btn').addEventListener('click', toggleDebug);

window.addEventListener('resize', layout);
window.addEventListener('orientationchange', () => setTimeout(layout, 120));

// ---------- 渲染循环（只在画面有变化时重画） ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!state.dragging && Math.abs(state.vel) > 0.01) {
    const before = state.vel;
    setX(state.x + state.vel * dt);
    state.vel = before * Math.exp(-SWIPE.friction * dt);
    if (state.x <= state.xMin || state.x >= state.xMax) state.vel = 0;   // 滑到街道两头停住
  }
  if (state.dirty) {
    camera.position.x = state.x;
    renderer.render(scene, camera);
    state.dirty = false;
  }
  requestAnimationFrame(frame);
}

main().then(() => requestAnimationFrame(frame));
