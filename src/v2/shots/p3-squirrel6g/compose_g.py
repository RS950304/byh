# [sq4·2g] 2g 拼图：第三版 | 2f | 2g | 目标图（电脑默认机位 ×3、420 像素、3/4 特写）；小跳 + 放歌踩拍两行 + 颜色统计
import json, os, glob
from PIL import Image, ImageDraw, ImageFont
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '../../../..'))
F = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 22)
G = json.load(open(os.path.join(HERE, 'gate.json'), encoding='utf-8'))
TGT = Image.open(os.path.join(ROOT, 'lab/review/round11-松鼠/phase0/target_close.png')).convert('RGB')
a = np.asarray(TGT).astype(int); bg = np.median(np.concatenate([a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3)]), 0)
m = np.abs(a - bg).sum(2) > 60; ys, xs = np.where(m); TB = (xs.min(), ys.min(), xs.max(), ys.max())


def target_at(h, pad):
    x0, y0, x1, y1 = TB; w, hh = x1 - x0, y1 - y0; mm = max(w, hh) * pad
    c = TGT.crop((int(x0 - mm), int(y0 - mm), int(x1 + mm), int(y1 + mm))); k = h / hh
    return c.resize((round(c.width * k), round(c.height * k)), Image.LANCZOS)


def o(d, n): return Image.open(os.path.join(HERE, d, n)).convert('RGB')
def up(im, k): return im.resize((im.width * k, im.height * k), Image.LANCZOS)


def row(ims, labels, name):
    H = max(i.height for i in ims); ims = [i if i.height == H else i.resize((round(i.width * H / i.height), H), Image.LANCZOS) for i in ims]
    out = Image.new('RGB', (sum(i.width for i in ims) + 20 * (len(ims) + 1), H + 56), (24, 22, 28)); d = ImageDraw.Draw(out); x = 20
    for im, lb in zip(ims, labels): out.paste(im, (x, 46)); d.text((x, 10), lb, fill=(235, 225, 215), font=F); x += im.width + 20
    out.save(os.path.join(HERE, name), quality=92); print(name, out.size)


row([up(o('../p3-squirrel4', 'v3_A_default.png'), 3), up(o('../p3-squirrel6e', 'v7f_A_default.png'), 3), up(o('.', 'v8_A_default.png'), 3), up(target_at(G['v8']['A']['h'], 0.18), 3)],
    ['第三版（电脑默认机位 ×3）', '2f', '2g', '目标图'], 'gate_A_desk_x3.jpg')
row([o('../p3-squirrel4', 'v3_B_420.png'), o('../p3-squirrel6e', 'v7f_B_420.png'), o('.', 'v8_B_420.png'), target_at(420, 0.08)],
    ['第三版 420px', '2f', '2g', '目标图'], 'gate_B_420.jpg')
REF = Image.open(os.path.join(ROOT, 'lab/review/round11-松鼠/refs/松鼠_近景.png')).convert('RGB')
D = [o('../p3-squirrel4', 'v3_D_face.jpg'), o('../p3-squirrel6e', 'v7f_D_face.jpg'), o('.', 'v8_D_face.jpg'), TGT.crop((520, 200, 880, 440)), REF.crop((520, 200, 880, 440))]
D = [i.resize((round(i.width * 420 / i.height), 420), Image.LANCZOS) for i in D]
row(D, ['第三版 3/4 特写', '2f', '2g', '目标图', '原参考'], 'gate_D_face.jpg')
rows = [('hop', '平时小跳（2g）'), ('beat', '放歌踩拍（2g，真实时间）')]; CW, CH = 300, 330
ims = {k: sorted(glob.glob(os.path.join(HERE, f'act_g_{k}_*.jpg'))) for k, _ in rows}
out = Image.new('RGB', (max(len(v) for v in ims.values()) * CW, len(rows) * (CH + 36)), (24, 22, 28)); d = ImageDraw.Draw(out)
for r, (k, lb) in enumerate(rows):
    y = r * (CH + 36); d.text((8, y + 4), lb, fill=(235, 225, 215), font=F)
    for i, f in enumerate(ims[k]):
        im = Image.open(f); w, h = im.size
        out.paste(im.crop((w // 2 - 330, h // 2 - 400, w // 2 + 330, h // 2 + 330)).resize((CW, CH), Image.LANCZOS), (i * CW, y + 36))
out.save(os.path.join(HERE, 'action_strip.jpg'), quality=88); print('action_strip.jpg', out.size)

# 颜色统计（同 p3-squirrel4/compose.py 的量法）
def stats(px):
    px = px.astype(float) / 255
    L = px @ [0.2126, 0.7152, 0.0722]; mx, mn = px.max(1), px.min(1); S = np.where(mx > 1e-3, (mx - mn) / np.maximum(mx, 1e-3), 0); rb = px[:, 0] - px[:, 2]
    return {'暗5%': round(float(np.percentile(L, 5)), 3), '中位': round(float(np.median(L)), 3), '亮95%': round(float(np.percentile(L, 95)), 3), '饱和中位': round(float(np.median(S)), 3), 'R-B': [round(float(np.percentile(rb, 5)), 3), round(float(np.percentile(rb, 95)), 3)], 'n': int(len(L))}
def game_px(d, a, b):
    A = np.asarray(o(d, a)).astype(int); B = np.asarray(o(d, b)).astype(int); return A[np.abs(A - B).sum(2) > 24]
ST = {'目标图': stats(np.asarray(TGT).astype(int)[m]),
      '2f A': stats(game_px('../p3-squirrel6e', 'v7f_A_default.png', 'v7f_A_bg.png')), '2g A': stats(game_px('.', 'v8_A_default.png', 'v8_A_bg.png')),
      '2f B420': stats(game_px('../p3-squirrel6e', 'v7f_B_420.png', 'v7f_B_bg.png')), '2g B420': stats(game_px('.', 'v8_B_420.png', 'v8_B_bg.png'))}
json.dump(ST, open(os.path.join(HERE, 'color_stats.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
for k, v in ST.items(): print(k, v)
