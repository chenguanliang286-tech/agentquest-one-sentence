#!/usr/bin/env python3
"""家园街区素材处理：assets/town/*.png（白底原图） → assets/town/cut/*.webp（透明底、调色后）+ town-meta.json

  python3 scripts/build-town.py          （需要 numpy、scipy、Pillow）

每张图做的事：
  1. 去白底：从图边缘向内泛洪找「接近白色且和外框连通」的背景，背景里按离白色的距离给出过渡 alpha，
     再把边缘像素里混进去的白色反解出来（un-premultiply against white），最后 alpha 收 1px、轻微羽化，不留白边灰边。
  2. 调色：楼只做两件事——白瓷砖楼整栋去蓝、右侧暗面提亮（见 3c），其余保持素材原色（便利店绿白条纹、蓝屋顶）；
     道具的深蓝暗部提亮成中性阴影灰。
  3. 拆出「灯光层」：暖色高亮的窗户和店面单独存一张，页面上让它慢慢呼吸。
  3b. 量楼的几何（前墙角位置、两面墙的斜率），只用来找暗面的范围；楼的图片不做任何拉伸、错切、变形。
  3c. 暗面提亮：右侧暗面提到左侧亮面亮度的约 60%（增益 + 偏蓝紫的抬底），亮窗户不动。
  4. 天际线：底部雾里那条硬横线以下做成渐隐透明，顶部记录天空颜色给页面接续渐变。
"""
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'assets', 'town')
OUT = os.path.join(SRC, 'cut')
os.makedirs(OUT, exist_ok=True)

BUILDINGS = ['concrete_cafe', 'bookshop', 'conbini', 'conbini_tower', 'flower', 'dessert', 'cake_tower', 'whitetile_flower']
PROPS = ['tree', 'lamp', 'fountain', 'bikes', 'vending']
# 输出宽度（px）：按页面上最大缩放 × 2 倍屏够用为准，控制显存
OUT_W = {'concrete_cafe': 560, 'bookshop': 600, 'conbini': 620, 'conbini_tower': 600, 'flower': 600, 'dessert': 600,
         'cake_tower': 600, 'whitetile_flower': 600, 'tree': 320, 'lamp': 150, 'fountain': 520, 'bikes': 300, 'vending': 150}


# ---------- 颜色工具 ----------
def rgb2hsv(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx = a.max(-1); mn = a.min(-1); d = mx - mn
    h = np.zeros_like(mx)
    m = d > 1e-6
    rm = m & (mx == r); gm = m & (mx == g) & ~rm; bm = m & ~rm & ~gm
    h[rm] = ((g - b)[rm] / d[rm]) % 6
    h[gm] = (b - r)[gm] / d[gm] + 2
    h[bm] = (r - g)[bm] / d[bm] + 4
    h = h * 60.0
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
    return h, s, mx


def hsv2rgb(h, s, v):
    h = (h % 360) / 60.0
    i = np.floor(h).astype(int) % 6
    f = h - np.floor(h)
    p = v * (1 - s); q = v * (1 - s * f); t = v * (1 - s * (1 - f))
    out = np.zeros(h.shape + (3,))
    for k, (R, G, B) in enumerate([(v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q)]):
        m = i == k
        out[..., 0][m] = R[m]; out[..., 1][m] = G[m]; out[..., 2][m] = B[m]
    return out


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def huedist(h, c):
    return np.abs((h - c + 180) % 360 - 180)


# ---------- 1. 去白底 ----------
def cutout(rgb, holes=False):
    """rgb: float 0..1 (H,W,3) → (rgb_unmixed, alpha)
    holes=True：被栏杆围住、没和图边连通的纯白块（车架、树池里）也当背景挖掉"""
    d = 1.0 - rgb.min(-1)                      # 离白色多远（最暗通道）
    near = d < 0.065                           # 原图背景是纯白 255：只有非常接近纯白的才可能是背景（白墙、白招牌带不会连进来）
    lab, _ = ndimage.label(near)
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    bg = np.isin(lab, border[border > 0])      # 和图边连通的才算背景（楼里的白墙、售货机不会被挖掉）
    if holes:
        pure = d < 0.03
        lab2, n2 = ndimage.label(pure)
        sizes = ndimage.sum(pure, lab2, range(1, n2 + 1))
        big = np.nonzero(sizes > 60)[0] + 1
        hole = np.isin(lab2, big)
        hole = ndimage.binary_dilation(hole, iterations=3) & near
        bg |= hole
    a = np.ones(d.shape)
    a[bg] = smooth(0.038, 0.065, d[bg])        # 背景区：越接近纯白越透明（原图白底有 ≤9/255 的噪点，低于它一律全透明）
    # 收 1px + 轻羽化：去掉抗锯齿带里残留的白
    core = ndimage.minimum_filter(a, size=3)
    a = np.minimum(a, ndimage.gaussian_filter(core, 0.6))
    a = np.where(a < 0.02, 0, a)
    # 去掉和主体不连通的小碎点
    lab3, n3 = ndimage.label(a > 0.15)
    if n3 > 1:
        sizes = ndimage.sum(a > 0.15, lab3, range(1, n3 + 1))
        small = np.isin(lab3, np.nonzero(sizes < 80)[0] + 1)
        a[ndimage.binary_dilation(small, iterations=2) & ~np.isin(lab3, np.nonzero(sizes >= 80)[0] + 1)] = 0
    # 反解白色：c = (c - (1-a)·1) / a
    am = np.maximum(a, 1e-3)[..., None]
    c = np.clip((rgb - (1 - am)) / am, 0, 1)
    c[a == 0] = 0
    return c, a


# ---------- 2. 调色 ----------
def fix_navy(rgb, a, strength=1.0):
    """右侧暗面的深蓝 → 中性阴影灰。按亮度算：暗的提亮一些、去掉蓝色，亮面基本不动，左亮右暗的关系保留"""
    h, s, v = rgb2hsv(rgb)
    blue = np.exp(-(huedist(h, 225) / 34) ** 2) * smooth(0.08, 0.26, s)
    warm = smooth(0.25, 0.5, s) * np.exp(-(huedist(h, 38) / 25) ** 2)   # 灯光不动
    w = blue * (1 - warm) * strength
    # 很暗的地方色相不稳，逐像素判断会一块提亮一块不提，变成花斑：把权重在空间上抹匀
    w = np.maximum(ndimage.gaussian_filter(w, 3.0), ndimage.gaussian_filter(w, 1.0) * 0.6)[..., None]
    L = (rgb @ np.array([0.2126, 0.7152, 0.0722]))[..., None]
    dark = smooth(0.5, 0.12, L)
    L2 = L + w * dark * (0.27 - L) * 0.6 * (L < 0.27)
    base = rgb * (L2 / np.maximum(L, 1e-3))
    gray = L2 * np.array([0.985, 1.0, 1.025])        # 中性灰，只留极淡的冷调（整场景最后再统一加蓝调）
    return np.clip(base + 0.93 * w * (gray - base), 0, 1)


def fix_whitetile(rgb):
    h, s, v = rgb2hsv(rgb)
    warm = smooth(0.25, 0.5, s) * np.exp(-(huedist(h, 38) / 28) ** 2) * smooth(0.45, 0.7, v)
    k = 1 - warm
    s2 = s * (1 - 0.82 * k)
    v2 = v + k * (0.10 + 0.22 * (1 - v)) * smooth(0.12, 0.5, v)
    return hsv2rgb(h, np.clip(s2, 0, 1), np.clip(v2, 0, 1))


def lights(rgb, a, no_orange=False):
    """暖色亮的窗户/店面 → 灯光层（亮一点、偏暖，alpha 是灯光强度）
    no_orange：便利店的橙色条纹不算灯（不跟着呼吸）"""
    h, s, v = rgb2hsv(rgb)
    m = smooth(0.22, 0.42, s) * np.exp(-(huedist(h, 40) / 22) ** 2) * smooth(0.55, 0.85, v) * a
    if no_orange:
        m = m * (1 - smooth(14, 6, huedist(h, 27)) * smooth(0.6, 0.72, s))
    m = ndimage.gaussian_filter(m, 0.8)
    col = np.clip(rgb * np.array([1.12, 1.04, 0.86]) + 0.06, 0, 1)
    return col, np.clip(m * 1.1, 0, 1)


# ---------- 3. 楼的几何（只量，不改图） ----------
def _sharp(weight, coord, nb):
    # 线性分箱（权重按小数部分分给相邻两格）：直接四舍五入在斜率 0.5 这类整比值上会「对齐成格」，假装特别锐，量出来全是 0.5
    c = np.clip(np.asarray(coord, dtype=np.float64), 0, nb - 2)
    i0 = np.floor(c).astype(int); fr = c - i0
    h = np.bincount(i0.ravel(), weights=(weight * (1 - fr)).ravel(), minlength=nb) + np.bincount((i0 + 1).ravel(), weights=(weight * fr).ravel(), minlength=nb)
    return (h ** 2).sum()


def measure_geom(rgb, a):
    """量一栋楼：竖线倾斜 kx、前墙角 xc、左右两面墙的水平线斜率 sL / sR。
    用「投影锐度」：把边缘强度沿候选方向投影，方向对了，窗台、砖缝、屋檐这些平行线会叠成尖峰。"""
    f = 600 / a.shape[1]                                   # 缩到 600 宽来量，斜率与缩放无关
    small = lambda x: ndimage.zoom(x, f, order=1)
    L = small(rgb @ np.array([0.2126, 0.7152, 0.0722])); al = small(a)
    H, W = L.shape
    Ls = ndimage.gaussian_filter(L, 0.8)
    gx, gy = ndimage.sobel(Ls, 1), ndimage.sobel(Ls, 0)
    lab, n = ndimage.label(al > 0.5)                       # 只看楼本身（最大的一块），边上零星的噪点不算
    if n > 1:
        al = al * (lab == 1 + int(np.argmax(ndimage.sum(np.ones_like(al), lab, range(1, n + 1)))))
    inside = ndimage.binary_erosion(al > 0.9, iterations=3)
    yy, xx = np.mgrid[0:H, 0:W]
    wx = np.abs(gx) * inside
    ks = np.linspace(-0.1, 0.1, 201)
    kx = float(ks[int(np.argmax([_sharp(wx, xx - k * (yy - H / 2) + W, 3 * W) for k in ks]))])
    xs = np.round(xx - kx * (yy - H / 2)).astype(int)
    # 前墙角：先由屋顶轮廓估（左右两端 + 最高点 → 菱形的前角），再在附近找「左亮右暗」最强的竖边
    top = np.where((al > 0.5).any(0), np.argmax(al > 0.5, 0), H)
    cols = np.nonzero(al.max(0) > 0.5)[0]
    xb = int(np.argmin(np.where(np.arange(W) >= cols.min(), top, H)))
    xg = cols.min() + cols.max() - xb
    drop = np.clip(-gx, 0, None) * inside
    col = np.bincount(np.clip(xs, 0, W - 1).ravel(), weights=drop.ravel(), minlength=W)
    col = ndimage.uniform_filter1d(col, 3) + ndimage.uniform_filter1d(col, 11)   # 圆角的墙角明暗过渡宽，也要认得出
    col = col * np.exp(-((np.arange(W) - xg) / (0.1 * W)) ** 2)                  # 离轮廓估计越远越不可信
    xc = int(np.argmax(col))
    wy = np.abs(gy) * inside
    out = {}
    # 上、中、下三段分别量，取中位数：某一段里的砖缝、雨棚、玻璃里面的货架不会把整面墙带偏
    ys = np.nonzero(inside.any(1))[0]
    bands = [(yy >= ys.min() + (ys.max() - ys.min()) * b / 3) & (yy < ys.min() + (ys.max() - ys.min()) * (b + 1) / 3) for b in range(3)]
    for side, rng in (('L', np.linspace(0.28, 0.66, 77)), ('R', np.linspace(-0.66, -0.28, 77))):
        m = (xs < xc - 3) if side == 'L' else (xs > xc + 3)
        per = [float(rng[int(np.argmax([_sharp(wy * m * bd, yy - s * (xx - xc) + 2 * H, 5 * H) for s in rng]))]) for bd in bands]
        out[side] = float(np.median(per))
        out[side + 'bands'] = per
    return {'kx': kx, 'xc': xc / f, 'sL': out['L'], 'sR': out['R'], 'bandsL': out['Lbands'], 'bandsR': out['Rbands']}


# ---------- 5. 暗面提亮 ----------
def lift_dark_face(rgb, a, xc, sL, sR, lit_a, ratio=0.6):
    """右侧暗面提到左侧亮面亮度的约 60%，保留偏蓝紫的冷色；亮面、亮着的窗户不动。
    几何：两面墙的斜率 sL / sR 用素材本身量出来的值；屋顶前角 yF 在前墙角那条竖线上，从上往下第一段连续的「左亮右暗」竖边的起点。"""
    H, W = a.shape
    L = rgb @ np.array([0.2126, 0.7152, 0.0722])
    xi = int(round(xc))
    d = ndimage.gaussian_filter1d((L[:, max(xi - 6, 0):xi - 1].mean(1) - L[:, xi + 2:xi + 7].mean(1)) * (a[:, xi] > 0.9), 2)
    lower = d[int(H * 0.4):]
    on = d > 0.35 * np.median(lower[lower > 0]) if (lower > 0).any() else d > 0.05
    run = ndimage.uniform_filter1d(on.astype(float), 25) > 0.8
    yF = int(np.argmax(run)) - 12
    yy, xx = np.mgrid[0:H, 0:W]
    right = (xx > xc + 1) & (yy > yF + sR * (xx - xc) + 3)
    left = (xx < xc - 1) & (yy > yF - sL * (xc - xx) + 3)
    solid = a > 0.9
    keep = np.clip(ndimage.maximum_filter(lit_a, 5) * 1.6, 0, 1)    # 亮窗户和它周围一圈不动
    bright = smooth(0.42, 0.62, L)
    calc = lambda m: m & solid & (keep < 0.1)
    # 比墙面材质本身的亮度：取 80 分位（平均值会被没亮灯的深色窗洞、窗框拉低，和眼睛看到的「墙有多亮」对不上）
    mL, mR = np.percentile(L[calc(left)], 80), np.percentile(L[calc(right) & (bright < 0.1)], 80)
    target = ratio * mL
    info = {'yF': yF, 'p80L': float(mL), 'p80R': float(mR)}
    if mR >= target * 0.97:
        return rgb, {**info, 'gain': 1.0}
    g = float(np.clip(np.sqrt(target / mR), 1.0, 2.2))              # 一半靠增益（砖缝、窗框的明暗对比跟着放大，看得清）
    b = target - g * mR                                             # 一半靠抬底
    cool = np.array([0.94, 0.95, 1.12])                             # 偏蓝紫的冷色
    w = ndimage.gaussian_filter(right.astype(float), 0.8) * (1 - keep) * (1 - bright)
    lifted = np.clip(rgb * g + b * cool, 0, 1)
    out = rgb + w[..., None] * (lifted - rgb)
    L2 = out @ np.array([0.2126, 0.7152, 0.0722])
    if os.environ.get('TOWN_DEBUG'):
        dbg = np.dstack([rgb, np.ones_like(L)]); dbg[..., 0] = np.where(right, 1, dbg[..., 0]); dbg[..., 1] = np.where(left, 1, dbg[..., 1])
        Image.fromarray((np.clip(dbg * 0.5 + np.dstack([rgb, np.ones_like(L)]) * 0.5, 0, 1) * 255).astype(np.uint8)).save(os.environ['TOWN_DEBUG'] + '/mask.png')
    return out, {**info, 'gain': g, 'lift': float(b), 'p80R_after': float(np.percentile(L2[calc(right) & (bright < 0.1)], 80))}


# ---------- 输出 ----------
def save_rgba(name, rgb, a, w_out, bbox):
    y0, y1, x0, x1 = bbox
    arr = np.dstack([rgb[y0:y1, x0:x1], a[y0:y1, x0:x1]])
    im = Image.fromarray((arr * 255 + 0.5).astype(np.uint8), 'RGBA')
    h_out = round(im.height * w_out / im.width)
    im = im.convert('RGBa').resize((w_out, h_out), Image.LANCZOS).convert('RGBA')   # 预乘缩放，边缘不发白不发黑
    im.save(os.path.join(OUT, name + '.webp'), 'WEBP', quality=90, method=6)
    return im


def bbox_of(a, pad=2):
    ys, xs = np.nonzero(a > 0.2)
    return max(ys.min() - pad, 0), min(ys.max() + pad + 1, a.shape[0]), max(xs.min() - pad, 0), min(xs.max() + pad + 1, a.shape[1])


def foot(a, bbox):
    """底部锚点：最低的不透明像素的 x（建筑底角），相对裁切框的比例"""
    y0, y1, x0, x1 = bbox
    sub = a[y0:y1, x0:x1] > 0.5
    rows = np.nonzero(sub.any(1))[0]
    yb = rows.max()
    xs = np.nonzero(sub[yb - 3:yb + 1].any(0))[0]
    # 占地宽度：底部 20% 的行里最左、最右的不透明像素（建筑的左右底角就在这个高度以内）
    low = sub[int(yb - 0.2 * (y1 - y0)):yb + 1].any(0)
    xl = np.nonzero(low)[0]
    return {'ax': float(xs.mean() / (x1 - x0)), 'ay': float((yb + 1) / (y1 - y0)),
            'fx0': float(xl.min() / (x1 - x0)), 'fx1': float((xl.max() + 1) / (x1 - x0))}


# 道具真正落地的点：在图底部一小段里找占地的左、右、前三个角（树池 / 灯座 / 售货机底座 / 车架 / 池沿），
# 左右两角的中点就是占地中心。图片底边是「最前面那个角」，不是落地中心，直接拿它当锚点道具会看起来浮着
GROUND_BAND = {'tree': 0.12, 'lamp': 0.05, 'vending': 0.15, 'bikes': 0.3, 'fountain': 0.5}


def prop_ground(name):
    im = Image.open(os.path.join(OUT, name + '.webp'))
    op = np.asarray(im)[..., 3] > 127
    h, w = op.shape
    yb = np.nonzero(op.any(1))[0].max()
    y0 = int(yb - GROUND_BAND[name] * h)
    sub = op[y0:yb + 1]
    cols = np.nonzero(sub.any(0))[0]
    xl, xr = int(cols.min()), int(cols.max())
    low = lambda x: y0 + np.nonzero(sub[:, x])[0].max()
    yl = float(np.mean([low(x) for x in range(xl, xl + 3)]))
    yr = float(np.mean([low(x) for x in range(xr - 2, xr + 1)]))
    xf = float(np.nonzero(op[yb])[0].mean())
    gx, gy = (xl + xr + 1) / 2, (yl + yr) / 2 + 0.5
    f = lambda x, y: [round(x / w, 5), round(y / h, 5)]
    return {'gx': round(gx / w, 5), 'gy': round(gy / h, 5), 'fp': [f(xl + 0.5, yl + 0.5), f(xf + 0.5, yb + 1), f(xr + 0.5, yr + 0.5)]}


ONLY = set(sys.argv[1:])  # 可只处理指定的几张：python3 scripts/build-town.py conbini tree
mp = os.path.join(OUT, 'town-meta.json')
meta = json.load(open(mp)) if ONLY and os.path.exists(mp) else {}
for name in BUILDINGS + PROPS:
    if ONLY and name not in ONLY:
        continue
    rgb = np.asarray(Image.open(os.path.join(SRC, name + '.png')).convert('RGB'), dtype=np.float64) / 255
    c, a = cutout(rgb, holes=name in ('bikes', 'tree', 'lamp'))
    if name == 'whitetile_flower':
        c = fix_whitetile(c)
    if name in PROPS:
        c = fix_navy(c, a, 0.75 if name in ('tree', 'fountain', 'bikes') else 1.0)
    c[a == 0] = 0
    geom = None
    if name in BUILDINGS:
        bb = bbox_of(a)
        geo = measure_geom(c, a)
        _, la0 = lights(c, a, no_orange=name.startswith('conbini'))
        c, lift = lift_dark_face(c, a, geo['xc'], geo['sL'], geo['sR'], la0)
        geom = {'measured': {k: (round(v, 4) if isinstance(v, float) else [round(x, 3) for x in v]) for k, v in geo.items()},
                'lift': {k: (round(v, 3) if isinstance(v, float) else v) for k, v in lift.items()}}
    else:
        bb = bbox_of(a)
    im = save_rgba(name, c, a, OUT_W[name], bb)
    info = {'w': im.width, 'h': im.height, **foot(a, bb)}
    if geom:
        info['geom'] = geom
    if name in BUILDINGS:
        lc, la = lights(c, a, no_orange=name.startswith('conbini'))
        if la.max() > 0.05:
            save_rgba(name + '.lit', lc, la, OUT_W[name], bb)
            info['lit'] = True
    if name == 'bikes':
        # 缩小时用的低清版：先模糊再缩，细辐条不会闪烁成一片
        lo = Image.open(os.path.join(OUT, 'bikes.webp'))
        from PIL import ImageFilter
        lo = lo.convert('RGBa').filter(ImageFilter.GaussianBlur(1.1)).resize((130, round(lo.height * 130 / lo.width)), Image.LANCZOS).convert('RGBA')
        lo.save(os.path.join(OUT, 'bikes.lo.webp'), 'WEBP', quality=90, method=6)
    if name in PROPS:
        info.update(prop_ground(name))
    meta[name] = info
    print(name, info, file=sys.stderr)

# ---------- 天际线 ----------
TOKYO = os.path.join(SRC, 'skyline_tokyo.png')
if os.path.exists(TOKYO):
    # 东京远景：单张图，底部已经做好透明渐隐。烘一层淡蓝紫薄雾 + 轻微模糊 + 降对比，让它不像照片、和蓝调时刻统一
    src = Image.open(TOKYO).convert('RGBA')
    src = src.convert('RGBa').resize((2400, round(src.height * 2400 / src.width)), Image.LANCZOS).convert('RGBA')
    arr = np.asarray(src, dtype=np.float64) / 255
    c, a = arr[..., :3], arr[..., 3]
    H, W = a.shape
    mist = np.array([118, 122, 178]) / 255                      # 淡蓝紫
    pm = np.dstack([c * a[..., None], a])
    pm = np.stack([ndimage.gaussian_filter(pm[..., k], 1.1) for k in range(4)], -1)   # 轻微模糊（预乘，边缘不发黑）
    a = pm[..., 3]; c = np.where(a[..., None] > 1e-4, pm[..., :3] / np.maximum(a, 1e-4)[..., None], 0)
    L = c @ np.array([0.2126, 0.7152, 0.0722])
    mean = np.average(L, weights=a + 1e-6)
    c = mean + (c - mean) * 0.78                                # 降对比
    ys = np.linspace(0, 1, H)[:, None, None]
    c = c + (mist - c) * (0.22 + 0.28 * ys)                     # 越靠下雾越浓（和下面的雾带接上）
    c = np.clip(c, 0, 1)
    im = Image.fromarray((np.dstack([c, a]) * 255 + 0.5).astype(np.uint8), 'RGBA')
    im.save(os.path.join(OUT, 'skyline.webp'), 'WEBP', quality=88, method=6)
    rows = np.nonzero(a.max(1) > 0.98)[0]
    lo_row = rows.max() if len(rows) else H // 2                # 最后一行完全不透明的地方 ≈ 渐隐开始
    band = slice(max(lo_row - 20, 0), lo_row + 1)
    top = (c[:6].mean((0, 1)) * 255).round().astype(int).tolist()
    fog = (c[band].reshape(-1, 3)[a[band].ravel() > 0.5].mean(0) * 255).round().astype(int).tolist()
    meta['skyline'] = {'w': im.width, 'h': im.height, 'top': top, 'fog': fog, 'below': fog, 'line': 1.0, 'tokyo': True}
    print('tokyo skyline', im.size, 'top', top, 'fog', fog, file=sys.stderr)
else:
    sky = np.asarray(Image.open(os.path.join(SRC, 'skyline.png')).convert('RGB'), dtype=np.float64) / 255
    H, W = sky.shape[:2]
    # 找雾里那条硬横线：行均值的竖向梯度最大的地方（只看下半部分）
    rowm = sky.mean((1, 2))
    g = np.abs(np.diff(ndimage.gaussian_filter1d(rowm, 1)))
    lo = H // 2
    line = lo + int(np.argmax(g[lo:H - 4]))
    fade0 = line - 70  # 从横线上方 70px 开始渐隐，到横线前完全透明
    ys = np.arange(H)[:, None]
    alpha = np.clip((line - 6 - ys) / (line - 6 - fade0), 0, 1)
    alpha = alpha * alpha * (3 - 2 * alpha)
    alpha = np.repeat(alpha, W, 1)
    keep = line + 2
    arr = np.dstack([sky[:keep], alpha[:keep]])
    im = Image.fromarray((arr * 255 + 0.5).astype(np.uint8), 'RGBA')
    im = im.convert('RGBa').resize((1680, round(keep * 1680 / W)), Image.LANCZOS).convert('RGBA')
    im.save(os.path.join(OUT, 'skyline.webp'), 'WEBP', quality=88, method=6)
    top = (sky[:6].mean((0, 1)) * 255).round().astype(int).tolist()
    fog = (sky[fade0 - 10:fade0].mean((0, 1)) * 255).round().astype(int).tolist()
    below = (sky[line + 8:line + 40].mean((0, 1)) * 255).round().astype(int).tolist()
    meta['skyline'] = {'w': im.width, 'h': im.height, 'top': top, 'fog': fog, 'below': below, 'line': line / H}
    print('skyline line at', line, 'top', top, 'fog', fog, file=sys.stderr)

# ---------- 地面石材（缩小，页面上用代码调色、画砖缝） ----------
st = Image.open(os.path.join(SRC, 'stone.png')).convert('RGB').resize((512, 512), Image.LANCZOS)
st.save(os.path.join(OUT, 'stone.jpg'), 'JPEG', quality=86)

with open(os.path.join(OUT, 'town-meta.json'), 'w') as f:
    json.dump(meta, f, indent=1)
