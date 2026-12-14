# 笔触贴图库生成（第三轮·立件笔触）：python gen_brush.py
# 输出（512×512，灰度，可平铺，同一笔触尺度：一张贴图 = 世界里 uBrushTile 个单位，立件默认 1.2）
#   blotch.png  大块水彩斑驳：低频洗色，块内平、块边清楚，边缘略积色（水彩干后的色边）
#   stroke.png  短笔触（方向性）：一层层扁平短笔，长 ≈ 贴图 1/9，宽 ≈ 1/36，主方向沿 u（±18°），每笔一个平值
#   dry.png     干笔擦边：沿 u 拖出的断续刷丝（刷毛条纹 + 笔尾枯断），0 = 没擦到，1 = 擦到
#   brush_pack.png  R=blotch G=stroke B=dry（着色器只采一张）
# 均值都约 0.5（dry 约 0.35），只表示「明度偏移」，不含颜色。
import numpy as np
from PIL import Image
import os

N = 512
OUT = os.path.dirname(os.path.abspath(__file__))
rs = np.random.default_rng(20261127)


def pnoise(cells, rng):
    """周期值噪声：cells×cells 格，平铺无缝"""
    g = rng.random((cells, cells))
    x = np.arange(N) * cells / N
    i0 = np.floor(x).astype(int); f = x - i0; i1 = (i0 + 1) % cells
    u = f * f * (3 - 2 * f)
    a = g[i0][:, i0]; b = g[i0][:, i1]; c = g[i1][:, i0]; d = g[i1][:, i1]
    U = u[None, :]; V = u[:, None]
    return (a * (1 - U) + b * U) * (1 - V) + (c * (1 - U) + d * U) * V


def fbm(base, octs, rng, gain=0.5):
    s, w, tot = 0, 1, 0
    for k in range(octs):
        s = s + pnoise(base * 2 ** k, rng) * w; tot += w; w *= gain
    return s / tot


def warp(img, dx, dy):
    """周期域扭曲（最近邻 + 双线性）"""
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float64)
    x = (xx + dx) % N; y = (yy + dy) % N
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int); fx = x - x0; fy = y - y0
    x1 = (x0 + 1) % N; y1 = (y0 + 1) % N
    return (img[y0, x0] * (1 - fx) + img[y0, x1] * fx) * (1 - fy) + (img[y1, x0] * (1 - fx) + img[y1, x1] * fx) * fy


def norm(a, mean=0.5, spread=0.5):
    a = (a - a.mean()) / (a.std() + 1e-6)
    return np.clip(mean + a * spread * 0.5, 0, 1)


def blur(a, r):
    """周期盒模糊 ×3（近似高斯）"""
    for _ in range(3):
        k = 2 * r + 1
        c = np.cumsum(np.concatenate([a[:, -r - 1:], a, a[:, :r]], axis=1), axis=1)
        a = (c[:, k:] - c[:, :-k]) / k
        c = np.cumsum(np.concatenate([a[-r - 1:, :], a, a[:r, :]], axis=0), axis=0)
        a = (c[k:, :] - c[:-k, :]) / k
    return a


# —— 1 大块水彩斑驳 ——
def make_blotch():
    f = fbm(5, 4, rs, 0.5)
    w1, w2 = fbm(4, 3, rs), fbm(4, 3, rs)
    f = warp(f, (w1 - 0.5) * 70, (w2 - 0.5) * 70)
    f = norm(f, 0.5, 1.0)
    # 三档洗色：块内平、块边清楚（软 0.04）
    def step(x, e, s=0.035): return 1 / (1 + np.exp(-(x - e) / s * 2.2))
    q = 0.18 + 0.32 * step(f, 0.40) + 0.32 * step(f, 0.60) + 0.18 * step(f, 0.78)
    # 第二层错开的淡洗（叠色感）
    g = norm(warp(fbm(5, 3, rs), (w2 - 0.5) * 50, (w1 - 0.5) * 50), 0.5, 1.0)
    q = q + 0.12 * (step(g, 0.62) - 0.5)
    # 色边：洗色边缘略深（水彩干后颜料积在边上）
    gy, gx = np.gradient(blur(q, 2))
    edge = np.clip(np.hypot(gx, gy) * 18, 0, 1)
    q = q - 0.10 * edge
    # 纸纹（极轻）
    q = q + (pnoise(128, rs) - 0.5) * 0.03
    return norm(blur(q, 1), 0.5, 0.55)


def stamp_stroke(canvas, cx, cy, L, W, ang, val, taper, soft=1.4):
    ca, sa = np.cos(ang), np.sin(ang)
    R = int(L / 2 + W) + 3
    xs = np.arange(-R, R + 1)
    X, Y = np.meshgrid(xs, xs)
    u = X * ca + Y * sa; v = -X * sa + Y * ca
    t = np.clip(u / L + 0.5, 0, 1)
    # 笔形：起笔圆、收笔略尖；宽沿长度变化
    hw = W / 2 * (0.75 + 0.35 * np.sin(np.pi * np.clip(t * 0.85 + 0.1, 0, 1))) * (1 - taper * t ** 2)
    du = np.maximum(np.abs(u) - L / 2, 0)
    d = np.sqrt(du ** 2 + np.maximum(np.abs(v) - hw, 0) ** 2)
    a = np.clip(1 - d / soft, 0, 1)
    # 笔里一点纵向深浅（颜料用尽）
    vv = val + (t - 0.5) * 0.06
    for ox in (-N, 0, N):
        for oy in (-N, 0, N):
            x0, y0 = int(cx) - R + ox, int(cy) - R + oy
            xa, ya = max(0, x0), max(0, y0)
            xb, yb = min(N, x0 + 2 * R + 1), min(N, y0 + 2 * R + 1)
            if xa >= xb or ya >= yb:
                continue
            sub = a[ya - y0:yb - y0, xa - x0:xb - x0]
            subv = vv[ya - y0:yb - y0, xa - x0:xb - x0] if np.ndim(vv) else vv
            canvas[ya:yb, xa:xb] = canvas[ya:yb, xa:xb] * (1 - sub) + subv * sub


# —— 2 短笔触（方向性） ——
def make_stroke():
    c = np.full((N, N), 0.5)
    low = norm(fbm(6, 2, rs), 0.5, 1.0)
    for k in range(2600):
        cx, cy = rs.random() * N, rs.random() * N
        L = rs.uniform(38, 74); W = rs.uniform(10, 17)
        ang = np.deg2rad(rs.normal(0, 11))
        # 笔值：跟着低频走（同一片的笔相近），再各自抖一点 → 有组织的笔触而非噪点
        base = low[int(cy) % N, int(cx) % N]
        val = np.clip(0.5 + (base - 0.5) * 0.5 + rs.normal(0, 0.12), 0.08, 0.92)
        stamp_stroke(c, cx, cy, L, W, ang, val, taper=rs.uniform(0.2, 0.5))
    return norm(c, 0.5, 0.55)


# —— 3 干笔擦边 ——
def make_dry():
    c = np.zeros((N, N))
    for k in range(70):
        cx, cy = rs.random() * N, rs.random() * N
        L = rs.uniform(90, 200); W = rs.uniform(14, 30)
        ang = np.deg2rad(rs.normal(0, 5))
        ca, sa = np.cos(ang), np.sin(ang)
        R = int(L / 2 + W) + 2
        xs = np.arange(-R, R + 1); X, Y = np.meshgrid(xs, xs)
        u = X * ca + Y * sa; v = -X * sa + Y * ca
        t = u / L + 0.5
        inb = (t >= 0) & (t <= 1) & (np.abs(v) <= W / 2)
        # 刷毛：横向高频条纹（每根毛一条），沿笔长缓慢变化
        nb = int(W * 0.9)
        bristle = rs.random(nb + 2)
        vi = np.clip(((v / W + 0.5) * nb).astype(int), 0, nb + 1)
        br = bristle[vi]
        # 枯笔：越往笔尾越断，单根毛按自己的「颜料量」决定断在哪
        load = rs.random(nb + 2)[vi] * 0.7 + 0.3
        cov = (br > 0.45) & (t < load + 0.15 * np.sin(u * 0.21 + k)) & inb
        # 毛边：沿笔长的颗粒断点
        grain = rs.random(u.shape) > 0.12
        m = (cov & grain).astype(np.float64) * (0.7 + 0.3 * br)
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                x0, y0 = int(cx) - R + ox, int(cy) - R + oy
                xa, ya = max(0, x0), max(0, y0)
                xb, yb = min(N, x0 + 2 * R + 1), min(N, y0 + 2 * R + 1)
                if xa >= xb or ya >= yb:
                    continue
                sub = m[ya - y0:yb - y0, xa - x0:xb - x0]
                c[ya:yb, xa:xb] = np.maximum(c[ya:yb, xa:xb], sub)
    # 沿笔向轻微拉丝（横向不糊）
    k = 5
    cc = np.cumsum(np.concatenate([c[:, -k - 1:], c, c[:, :k]], axis=1), axis=1)
    c = 0.6 * c + 0.4 * (cc[:, 2 * k + 1:] - cc[:, :-2 * k - 1]) / (2 * k + 1)
    return np.clip(c, 0, 1)


def save(name, a):
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), 'L').save(os.path.join(OUT, name))


if __name__ == '__main__':
    B, S, D = make_blotch(), make_stroke(), make_dry()
    for n, a in (('blotch.png', B), ('stroke.png', S), ('dry.png', D)):
        save(n, a); print(n, 'mean %.3f std %.3f' % (a.mean(), a.std()))
    pack = np.stack([B, S, D], -1)
    Image.fromarray((pack * 255 + 0.5).astype(np.uint8), 'RGB').save(os.path.join(OUT, 'brush_pack.png'))
    Image.fromarray((pack * 255 + 0.5).astype(np.uint8), 'RGB').save(os.path.join(OUT, 'brush_pack.webp'), 'WEBP', lossless=True, quality=100, method=6, exact=True)   # 页面用这张（无损）
    # 平铺检查：2×2 拼
    t = np.concatenate([np.concatenate([pack, pack], 1)] * 2, 0)
    Image.fromarray((t * 255 + 0.5).astype(np.uint8), 'RGB').resize((512, 512)).save(os.path.join(OUT, '_tile_check.jpg'))
