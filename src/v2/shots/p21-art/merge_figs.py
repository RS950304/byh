# 合入前后对照拼图：docs/背景与材质方向/合入/{before,after}/ → docs/背景与材质方向/合入/*.jpg
#   python -I src/v2/shots/p21-art/merge_figs.py
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
ROOT = Path(__file__).resolve().parents[4]
M = ROOT / 'docs/背景与材质方向/合入'
F = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 20)
def lab(im, t):
    d = ImageDraw.Draw(im); d.rectangle((0, 0, d.textlength(t, font=F) + 14, 30), fill=(20, 44, 42)); d.text((7, 3), t, font=F, fill=(242, 232, 210)); return im
def get(tag, dev, k, crop=None, size=None):
    p = M / tag / f'{dev}_{k}.jpg'
    if not p.exists(): return None
    im = Image.open(p).convert('RGB')
    if crop: W, H = im.size; im = im.crop((int(crop[0] * W), int(crop[1] * H), int(crop[2] * W), int(crop[3] * H)))
    if size: im = im.resize(size)
    return im
def pairs(rows, dev, name, size):
    w, h = size; c = Image.new('RGB', (2 * w + 10, len(rows) * (h + 10)), (250, 246, 238))
    for i, (k, t, crop) in enumerate(rows):
        for j, tag in enumerate(['before', 'after']):
            im = get(tag, dev, k, crop, size)
            if im: c.paste(lab(im, f"{t} · {'改前' if tag == 'before' else '改后'}"), (j * (w + 10), i * (h + 10)))
    c.save(M / name, quality=84)
def strip(keys, dev, name, size):
    w, h = size; c = Image.new('RGB', (len(keys) * (w + 6), 2 * (h + 6)), (250, 246, 238))
    for i, (k, t) in enumerate(keys):
        for j, tag in enumerate(['before', 'after']):
            im = get(tag, dev, k, None, size)
            if im: c.paste(lab(im, f"{'改前' if tag == 'before' else '改后'} {t}"), (i * (w + 6), j * (h + 6)))
    c.save(M / name, quality=84)
T = [('T_hearth', '炉边小夜'), ('T_pine', '节日大松'), ('T_snowmen', '雪原'), ('T_garden', '糖梅花园'), ('T_lake', '冰湖')]
pairs([(k, t, None) for k, t in T], 'desk', '01_五主题_电脑.jpg', (720, 450))
strip(T, 'phone', '02_五主题_手机.jpg', (260, 563))
pairs([('R4_守盒人卡正面', '守盒人卡正面', (0.28, 0, 0.72, 1)), ('R5_守盒人卡背面', '守盒人卡背面', (0.28, 0, 0.72, 1))], 'desk', '03_守盒人卡_电脑.jpg', (634, 900))
strip([('R4_守盒人卡正面', '卡正面'), ('R5_守盒人卡背面', '卡背面'), ('R3_守盒人出来_信笺', '守盒人+信笺'), ('G1_守盒人来串门', '来串门')], 'phone', '04_守盒人与卡_手机.jpg', (300, 649))
pairs([('G3_封存_信进信封', '封存：信进信封', (0.25, 0.05, 0.75, 0.85)), ('G3_封存_封口', '封存：封口', (0.25, 0.05, 0.75, 0.85)),
       ('R1_收礼首屏_火漆', '收礼首屏：信封 + 火漆', (0, 0.3, 0.45, 1)), ('R2_读信', '读信', (0.2, 0, 0.8, 1)),
       ('R3_守盒人出来_信笺', '听完：守盒人 + 信笺', (0, 0.4, 0.5, 1))], 'desk', '05_信封信笺火漆_电脑.jpg', (720, 540))
pairs([('G4_送礼成功_底座蜡封', '底座蜡封（3D）', (0.25, 0.66, 0.42, 0.83))], 'desk', '05b_底座蜡封.jpg', (540, 340))
pairs([('G5_明信片原图', '明信片', None)], 'desk', '06_明信片.jpg', (540, 720))
strip([('N_第3圈_夜最深', '第 3 圈（夜最深）')], 'desk', '07_夜最深_电脑.jpg', (960, 600))
strip([('N_第3圈_夜最深', '第 3 圈')], 'phone', '08_夜最深_手机.jpg', (300, 649))
print('ok')
