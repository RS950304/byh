# P1 草线：把 shoot.mjs / aa.mjs 的单张拼成并排图（原样 | A 档 | B 档），叶缘图 2× 最近邻放大
#   cd /d/moyu/musicbox/src/v2/shots/p1-grass && python sheet.py
from PIL import Image, ImageDraw, ImageFont
import os

FONT = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 26)
TIERS = [('old', '原样（第八轮前）'), ('A', 'A 档：细草×0.6 剑叶×0.5 加密1.4倍'), ('B', 'B 档：细草×0.5 剑叶×0.42 加密2倍')]


def label(im, text):
    d = ImageDraw.Draw(im)
    w = d.textlength(text, font=FONT)
    d.rectangle((0, 0, w + 24, 42), fill=(20, 20, 24))
    d.text((12, 5), text, font=FONT, fill=(240, 236, 228))
    return im


def row(ims, gap=12, bg=(255, 255, 255)):
    W = sum(i.width for i in ims) + gap * (len(ims) - 1)
    H = max(i.height for i in ims)
    out = Image.new('RGB', (W, H), bg)
    x = 0
    for i in ims:
        out.paste(i, (x, 0)); x += i.width + gap
    return out


def col(ims, gap=12, bg=(255, 255, 255)):
    W = max(i.width for i in ims)
    H = sum(i.height for i in ims) + gap * (len(ims) - 1)
    out = Image.new('RGB', (W, H), bg)
    y = 0
    for i in ims:
        out.paste(i, (0, y)); y += i.height + gap
    return out


def tri(name, box=None, scale=1.0, nearest=False, vertical=False, out=None):
    ims = []
    for t, txt in TIERS:
        f = f'{t}_{name}.png'
        if not os.path.exists(f):
            return
        im = Image.open(f).convert('RGB')
        if box:
            im = im.crop(box)
        if scale != 1.0:
            im = im.resize((int(im.width * scale), int(im.height * scale)), Image.NEAREST if nearest else Image.LANCZOS)
        ims.append(label(im, txt))
    sheet = col(ims) if vertical else row(ims)
    sheet.save(out or f'sheet_{name}.jpg', quality=90)


tri('1_default', box=(480, 300, 1440, 760), vertical=True, out='sheet_1_default.jpg')
tri('2_snowman', scale=0.5, vertical=True, out='sheet_2_snowman.jpg')
tri('3_lamp', scale=0.5, vertical=True, out='sheet_3_lamp.jpg')
tri('4_fox', scale=0.5, vertical=True, out='sheet_4_fox.jpg')
# 叶缘：近景同一块 300×200，2× 最近邻（看像素）
tri('5_edge', box=(1380, 420, 1680, 620), scale=2.0, nearest=True, out='sheet_5_edge_2x.jpg')
tri('2_snowman', box=(700, 560, 1000, 760), scale=2.0, nearest=True, out='sheet_5b_edge_snowman_2x.jpg')

# 抗锯齿单项对照（同一档、同一帧，只切细线抗锯齿），去掉罩子折射看的是草本身
pairs = []
for tag, txt in [('A_noglass', 'A·无折射'), ('A', 'A·隔着罩子')]:
    for name, box in [('near', (1300, 380, 1600, 560))]:
        a, b = f'aa_{tag}_px0_{name}.png', f'aa_{tag}_px1_{name}.png'
        if os.path.exists(a) and os.path.exists(b):
            ims = [label(Image.open(p).convert('RGB').crop(box).resize((600, 360), Image.NEAREST), f'{txt}：{k}') for p, k in [(a, '修前'), (b, '修后')]]
            pairs.append(row(ims))
if pairs:
    col(pairs).save('sheet_6_aa_2x.jpg', quality=92)
print('ok')
