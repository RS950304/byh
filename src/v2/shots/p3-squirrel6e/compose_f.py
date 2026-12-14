# [sq4·2f] 2f 补拍的拼图：第三版 | 2d | 2e | 2f | 目标图（电脑默认机位 ×3、420 像素）；小跳 + 放歌踩拍两行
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


row([up(o('../p3-squirrel4', 'v3_A_default.png'), 3), up(o('../p3-squirrel6', 'v6_A_default.png'), 3), up(o('.', 'v7_A_default.png'), 3), up(o('.', 'v7f_A_default.png'), 3), up(target_at(G['v7f']['A']['h'], 0.18), 3)],
    ['第三版（电脑默认机位 ×3）', '2d', '2e', '2f', '目标图'], 'gate_A_desk_x3_f.jpg')
row([o('../p3-squirrel4', 'v3_B_420.png'), o('../p3-squirrel6', 'v6_B_420.png'), o('.', 'v7_B_420.png'), o('.', 'v7f_B_420.png'), target_at(420, 0.08)],
    ['第三版 420px', '2d', '2e', '2f', '目标图'], 'gate_B_420_f.jpg')
rows = [('hop', '平时小跳（2f）'), ('beat', '放歌踩拍（2f，真实时间）')]; CW, CH = 300, 330
ims = {k: sorted(glob.glob(os.path.join(HERE, f'act_f_{k}_*.jpg'))) for k, _ in rows}
out = Image.new('RGB', (max(len(v) for v in ims.values()) * CW, len(rows) * (CH + 36)), (24, 22, 28)); d = ImageDraw.Draw(out)
for r, (k, lb) in enumerate(rows):
    y = r * (CH + 36); d.text((8, y + 4), lb, fill=(235, 225, 215), font=F)
    for i, f in enumerate(ims[k]):
        im = Image.open(f); w, h = im.size
        out.paste(im.crop((w // 2 - 330, h // 2 - 400, w // 2 + 330, h // 2 + 330)).resize((CW, CH), Image.LANCZOS), (i * CW, y + 36))
out.save(os.path.join(HERE, 'action_strip_f.jpg'), quality=88); print('action_strip_f.jpg', out.size)
