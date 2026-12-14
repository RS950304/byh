# [bg2·12-09] 背景卡新缩略图（示意）：整张背景缩小（取中间约 87% 宽、全高），中间放一个小八音盒剪影。
#   python -I src/v2/shots/p25-bg2/thumbs.py warm=warm_b town=town_a ...   （槽=候选名；不给就用 12-09 选定的六张）
#   读 assets-src/bg2/cand/<候选>.png → 写 assets-src/bg2/thumb/bg_<槽>.webp（160×192，和 public/ui/postcard/bg_*.webp 同尺寸）
#   名字条盖住卡片下面约 74 px：图放在上面 118 px，下面 74 px 用台面往下延伸（被名字条盖着，只是别露底色）。
#   剪影：胡桃木底座 + 一道金线 + 透明玻璃罩（亮边 + 很淡的填充）+ 罩里一点暖光，在 4 倍画布上画再缩小（边缘干净）。
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
ROOT = Path(__file__).resolve().parents[4]
SRC = ROOT / 'assets-src/bg2/cand'; OUT = ROOT / 'assets-src/bg2/thumb'; OUT.mkdir(parents=True, exist_ok=True)
PICK = dict(a.split('=') for a in sys.argv[1:]) or {'warm': 'warm_b', 'town': 'town_a', 'table': 'table_a', 'window': 'window_a', 'snowfield': 'snowfield_b', 'studio': 'studio_a'}
TW, TH, IH = 160, 192, 118   # 名字条（带雪边）盖住卡片下面约 38%：图只放上面 118 px
S = 4

def box_layer(w, h, cx, base_y, r):
    """八音盒剪影（RGBA，w×h 是放大 S 倍的画布）。cx = 中心 x，base_y = 底座底边 y，r = 罩半径"""
    L = Image.new('RGBA', (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(L)
    bh = r * 0.42; bw = r * 1.18; by0 = base_y - bh
    sh = Image.new('RGBA', (w, h), (0, 0, 0, 0)); ImageDraw.Draw(sh).ellipse((cx - bw * 1.05, base_y - bh * 0.22, cx + bw * 1.05, base_y + bh * 0.28), fill=(0, 0, 0, 120))
    L = Image.alpha_composite(L, sh.filter(ImageFilter.GaussianBlur(S * 2))); d = ImageDraw.Draw(L)
    # 罩（在底座之前画，底座盖住下沿）
    gcy = by0 - r * 0.78
    glow = Image.new('RGBA', (w, h), (0, 0, 0, 0)); gd = ImageDraw.Draw(glow)
    gd.ellipse((cx - r * 0.55, by0 - r * 0.55, cx + r * 0.55, by0 + r * 0.05), fill=(255, 196, 120, 120))
    L = Image.alpha_composite(L, glow.filter(ImageFilter.GaussianBlur(S * 3))); d = ImageDraw.Draw(L)
    d.ellipse((cx - r, gcy - r, cx + r, gcy + r), fill=(220, 232, 255, 34), outline=(250, 246, 236, 200), width=max(2, int(S * 1.1)))
    d.arc((cx - r * 0.82, gcy - r * 0.82, cx + r * 0.82, gcy + r * 0.82), 200, 255, fill=(255, 255, 255, 190), width=int(S * 1.4))   # 左上高光
    # 罩里的小岛：一抹暗绿 + 两颗暖灯点
    d.ellipse((cx - r * 0.78, by0 - r * 0.22, cx + r * 0.78, by0 + r * 0.12), fill=(46, 70, 52, 230))
    d.polygon([(cx - r * 0.12, by0 - r * 0.62), (cx - r * 0.34, by0 - r * 0.05), (cx + r * 0.1, by0 - r * 0.05)], fill=(40, 66, 52, 235))
    for px, py in ((cx + r * 0.22, by0 - r * 0.2), (cx - r * 0.42, by0 - r * 0.12)):
        d.ellipse((px - S * 1.6, py - S * 1.6, px + S * 1.6, py + S * 1.6), fill=(255, 214, 150, 255))
    # 底座：深胡桃木圆柱（侧面按左亮右暗画竖条渐变），上沿金线、腰上一道金带、两只小金脚、右边一把小钥匙
    ey = bh * 0.26
    for fx in (-0.62, 0.62):
        d.ellipse((cx + bw * fx - S * 3, base_y - S * 1.5, cx + bw * fx + S * 3, base_y + S * 2.5), fill=(200, 158, 84, 255))
    side = Image.new('RGBA', (w, h), (0, 0, 0, 0)); sd = ImageDraw.Draw(side)
    sd.ellipse((cx - bw, base_y - bh * 0.02 - ey, cx + bw, base_y - bh * 0.02 + ey), fill=(255, 255, 255, 255))
    sd.rectangle((cx - bw, by0, cx + bw, base_y - bh * 0.02), fill=(255, 255, 255, 255))
    xs = np.clip((np.arange(w) - (cx - bw)) / (2 * bw), 0, 1)
    col = np.stack([108 - 62 * xs, 60 - 36 * xs, 40 - 26 * xs], -1)[None].repeat(h, 0)
    side_rgb = Image.fromarray(col.astype(np.uint8)).convert('RGBA'); side_rgb.putalpha(side.getchannel('A'))
    L = Image.alpha_composite(L, side_rgb); d = ImageDraw.Draw(L)
    d.arc((cx - bw, by0 + bh * 0.5 - ey, cx + bw, by0 + bh * 0.5 + ey), 0, 180, fill=(214, 172, 96, 255), width=int(S * 1.1))
    d.ellipse((cx - bw, by0 - ey, cx + bw, by0 + ey), fill=(120, 70, 46, 255), outline=(214, 172, 96, 255), width=int(S * 0.9))
    d.ellipse((cx - bw * 0.86, by0 - ey * 0.8, cx + bw * 0.86, by0 + ey * 0.8), fill=(52, 76, 56, 255))
    kx, ky = cx + bw + S * 1, by0 + bh * 0.45
    d.line((kx - S * 2, ky, kx + S * 4, ky), fill=(214, 172, 96, 255), width=int(S * 1.2))
    d.ellipse((kx + S * 3, ky - S * 4.5, kx + S * 7, ky - S * 0.5), outline=(214, 172, 96, 255), width=int(S * 1.0))
    d.ellipse((kx + S * 3, ky + S * 0.5, kx + S * 7, ky + S * 4.5), outline=(214, 172, 96, 255), width=int(S * 1.0))
    return L

for slot, name in PICK.items():
    im = Image.open(SRC / f'{name}.png').convert('RGB'); W, H = im.size
    cw = int(H * TW / IH); x0 = int(W * 0.49 - cw / 2); x0 = max(0, min(W - cw, x0))
    top = im.crop((x0, 0, x0 + cw, H)).resize((TW * S, IH * S), Image.LANCZOS)
    a = np.asarray(top)
    n = (TH - IH) * S                                         # 名字条下面：台面最下面一小截拉长、模糊、压暗接上（不翻转，免得把道具倒影露在名字条的雪边缝里）
    ext = np.asarray(Image.fromarray(a[-6 * S:]).resize((TW * S, n), Image.BILINEAR).filter(ImageFilter.GaussianBlur(S * 3))).astype(np.float32)
    ext = (ext * np.linspace(1, 0.7, n)[:, None, None]).astype(np.uint8)
    big = Image.fromarray(np.concatenate([a, ext], 0)).convert('RGBA')
    # 盒子：底座底边落在原图 y≈0.72（和真实画面里盒子落的位置一致），罩半径 ≈ 原图高 0.25
    k = IH * S / H
    big = Image.alpha_composite(big, box_layer(big.width, big.height, TW * S * 0.5, 0.75 * H * k, 0.215 * H * k))
    out = big.convert('RGB').resize((TW, TH), Image.LANCZOS)
    p = OUT / f'bg_{slot}.webp'; out.save(p, 'WEBP', quality=84, method=6)
    print(p.name, name, out.size, p.stat().st_size // 1024, 'KB')
