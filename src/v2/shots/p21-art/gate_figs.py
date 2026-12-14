# 闸门对比拼图：docs/背景与材质方向/正式/gate/*.jpg → docs/背景与材质方向/正式/闸门_*.jpg
#   python -I src/v2/shots/p21-art/gate_figs.py
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
ROOT = Path(__file__).resolve().parents[4]
G = ROOT / 'docs/背景与材质方向/正式/gate'; OUT = G.parent
F = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 20)
NAME = {'T_hearth': '炉边小夜', 'T_pine': '节日大松', 'T_snowmen': '雪原', 'T_garden': '糖梅花园', 'T_lake': '冰湖', 'G2_守盒人来串门': '做礼物 · 守盒人来串门', 'R1_收礼首屏': '收礼首屏', 'R3_守盒人出来': '收礼 · 守盒人出来'}
def lab(im, t):
    d = ImageDraw.Draw(im); d.rectangle((0, 0, d.textlength(t, font=F) + 14, 30), fill=(20, 44, 42)); d.text((7, 3), t, font=F, fill=(242, 232, 210)); return im
def desk(keys, name):
    w, h = 720, 450; c = Image.new('RGB', (2 * w + 10, len(keys) * (h + 10)), (250, 246, 238))
    for i, k in enumerate(keys):
        for j, t in enumerate(['old', 'new']):
            c.paste(lab(Image.open(G / f'desk_{t}_{k}.jpg').resize((w, h)), f"{NAME[k]} · {'现在' if t == 'old' else '书桌'}"), (j * (w + 10), i * (h + 10)))
    c.save(OUT / name, quality=84)
desk(['T_hearth', 'T_pine', 'T_snowmen', 'T_garden', 'T_lake'], '闸门_电脑_五个主题.jpg')
desk(['G2_守盒人来串门', 'R1_收礼首屏', 'R3_守盒人出来'], '闸门_电脑_做礼物与收礼.jpg')
keys = ['T_hearth', 'T_pine', 'T_snowmen', 'T_garden', 'T_lake', 'G2_守盒人来串门', 'R1_收礼首屏', 'R3_守盒人出来']
w, h = 234, 507; c = Image.new('RGB', (len(keys) * (w + 6), 2 * (h + 6)), (250, 246, 238))
for i, k in enumerate(keys):
    for j, t in enumerate(['old', 'new']):
        c.paste(lab(Image.open(G / f'phone_{t}_{k}.jpg').resize((w, h)), ('现在 · ' if t == 'old' else '书桌 · ') + NAME[k].split(' · ')[-1]), (i * (w + 6), j * (h + 6)))
c.save(OUT / '闸门_手机.jpg', quality=84)
print('ok')
