# [glass·p26] 拼对比图：docs/玻璃罩质感/raw/*.jpg → docs/玻璃罩质感/<dev>_<bg>.jpg（行 = 全景 / 经线近景 / 俯瞰，列 = 现状 / A / B / C）
#   + desk_<bg>_细节.jpg（全景 1:1 局部：左上罩边、右侧罩脚）
#   python -I src/v2/shots/p26-glass/figs.py
import os
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../../..'))
RAW = os.path.join(ROOT, 'docs/玻璃罩质感/raw')
OUT = os.path.join(ROOT, 'docs/玻璃罩质感')
FONT = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 22)
FONT_S = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 18)
VARS = [('cur', '现状'), ('A', 'A 物理边缘'), ('B', 'B 背景即房间'), ('C', 'C 房间 + 光源 + 厚度（推荐）')]
VIEWS = [('wide', '全景'), ('near', '经线近景'), ('top', '俯瞰')]
BGS = [('warm_b', '炉边'), ('window_a', '窗台'), ('studio_a', '素净')]
CROP = {
    'desk': {'wide': (300, 0, 1140, 760), 'near': None, 'top': None},
    'phone': {'wide': (0, 230, 780, 1170), 'near': (0, 0, 780, 1240), 'top': (0, 0, 780, 1240)},
}
COLW = {'desk': 520, 'phone': 330}
GAP, HEAD, SIDE = 8, 40, 70


def tile(dev, bg, view, v):
    f = os.path.join(RAW, f'{dev}_{bg}_{view}_{v}.jpg')
    if not os.path.exists(f):
        return None
    im = Image.open(f).convert('RGB')
    c = CROP[dev][view]
    if c:
        im = im.crop(c)
    w = COLW[dev]
    return im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)


def sheet(dev, bg, name):
    rows = []
    for view, vlabel in VIEWS:
        ts = [tile(dev, bg, view, v) for v, _ in VARS]
        if all(t is None for t in ts):
            continue
        rows.append((vlabel, ts))
    if not rows:
        return
    w = COLW[dev]
    H = HEAD + sum(max(t.height for t in ts if t) + GAP for _, ts in rows)
    W = SIDE + len(VARS) * (w + GAP)
    S = Image.new('RGB', (W, H), (24, 22, 20))
    d = ImageDraw.Draw(S)
    for i, (_, lab) in enumerate(VARS):
        d.text((SIDE + i * (w + GAP) + 6, 8), lab, font=FONT_S if dev == 'phone' else FONT, fill=(240, 220, 170) if i == 3 else (230, 226, 220))
    y = HEAD
    for vlabel, ts in rows:
        h = max(t.height for t in ts if t)
        d.text((8, y + 8), vlabel, font=FONT_S, fill=(230, 226, 220))
        for i, t in enumerate(ts):
            if t:
                S.paste(t, (SIDE + i * (w + GAP), y))
        y += h + GAP
    d.text((8, H - 30), f'{name}', font=FONT_S, fill=(150, 140, 130))
    S.save(os.path.join(OUT, f'{dev}_{bg}.jpg'), quality=86)
    print('sheet', dev, bg, S.size)


def detail(bg, name):
    # 全景 1:1：左上罩边（窗 / 烛反射、手画弧光）、右下罩脚（厚玻璃、炉火）
    boxes = [(370, 40, 650, 400), (840, 300, 1120, 600)]
    tiles = []
    for v, _ in VARS:
        f = os.path.join(RAW, f'desk_{bg}_wide_{v}.jpg')
        im = Image.open(f).convert('RGB')
        tiles.append([im.crop(b) for b in boxes])
    tw = sum(b[2] - b[0] for b in boxes) + GAP
    th = max(b[3] - b[1] for b in boxes)
    S = Image.new('RGB', (SIDE + len(VARS) * (tw + GAP), HEAD + th), (24, 22, 20))
    d = ImageDraw.Draw(S)
    for i, (_, lab) in enumerate(VARS):
        x = SIDE + i * (tw + GAP)
        d.text((x + 6, 8), lab, font=FONT, fill=(240, 220, 170) if i == 3 else (230, 226, 220))
        S.paste(tiles[i][0], (x, HEAD)); S.paste(tiles[i][1], (x + boxes[0][2] - boxes[0][0] + GAP, HEAD))
    d.text((8, HEAD + 8), name, font=FONT_S, fill=(230, 226, 220))
    S.save(os.path.join(OUT, f'desk_{bg}_细节.jpg'), quality=88)
    print('detail', bg, S.size)


for bg, name in BGS:
    for dev in ('desk', 'phone'):
        sheet(dev, bg, name)
    detail(bg, name)
