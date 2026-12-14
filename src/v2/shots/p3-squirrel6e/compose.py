# [sq4·2e] 阶段 2e 闸门拼图：第三版 | 2d（p3-squirrel6 的 v6_*，Blender 尾巴）| 2e（本目录 v7_*）| 目标图：同一行 = 第三版 | 第四版阶段 1（p3-squirrel4 的图）| 第四版阶段 2（本目录）| 目标图（引擎版目标图 target_close.png，缩到和第四版同样的像素高）
#   python src/v2/shots/p3-squirrel4/compose.py   （先跑 gate.mjs）
import json, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../../..'))
G = json.load(open(os.path.join(HERE, '../p3-squirrel4/gate.json'), encoding='utf-8')); G.update(json.load(open(os.path.join(HERE, '../p3-squirrel6/gate.json'), encoding='utf-8'))); G.update(json.load(open(os.path.join(HERE, 'gate.json'), encoding='utf-8')))
P4 = os.path.join(HERE, '../p3-squirrel4'); P6 = os.path.join(HERE, '../p3-squirrel6')
TGT = Image.open(os.path.join(ROOT, 'lab/review/round11-松鼠/phase0/target_close.png')).convert('RGB')
REF = Image.open(os.path.join(ROOT, 'lab/review/round11-松鼠/refs/松鼠_近景.png')).convert('RGB')
try: FONT = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 22)
except Exception: FONT = ImageFont.load_default()

def subject_box(im, thr=60):
    a = np.asarray(im).astype(int); bg = np.median(np.concatenate([a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3)]), 0)
    m = np.abs(a - bg).sum(2) > thr
    ys, xs = np.where(m); return xs.min(), ys.min(), xs.max(), ys.max()
TB = subject_box(TGT)
def target_at(h, pad=0.18):
    x0, y0, x1, y1 = TB; w, hh = x1 - x0, y1 - y0; m = max(w, hh) * pad
    c = TGT.crop((int(x0 - m), int(y0 - m), int(x1 + m), int(y1 + m)))
    k = h / hh
    return c.resize((max(1, round(c.width * k)), max(1, round(c.height * k))), Image.LANCZOS)
def up(im, k):
    return im.resize((im.width * k, im.height * k), Image.LANCZOS) if k != 1 else im
def row(ims, labels, name, H=None):
    H = H or max(i.height for i in ims)
    ims = [i if i.height == H else i.resize((round(i.width * H / i.height), H), Image.LANCZOS) for i in ims]
    W = sum(i.width for i in ims) + 20 * (len(ims) + 1)
    out = Image.new('RGB', (W, H + 56), (24, 22, 28)); d = ImageDraw.Draw(out); x = 20
    for im, lb in zip(ims, labels):
        out.paste(im, (x, 46)); d.text((x, 10), lb, fill=(235, 225, 215), font=FONT); x += im.width + 20
    out.save(os.path.join(HERE, name), quality=92)
    print(name, out.size)

v3, v6, v7 = G['v3'], G['v6'], G['v7']
o = lambda n: Image.open(os.path.join(HERE if n.startswith('v7') else P6 if n.startswith('v6') else P4, n)).convert('RGB')
# A 电脑默认机位
A3, A6, A7 = o('v3_A_default.png'), o('v6_A_default.png'), o('v7_A_default.png')
TA = target_at(v7['A']['h'])
row([A3, A6, A7, TA], [f'第三版 {v3["A"]["h"]:.0f}px', f'2d {v6["A"]["h"]:.0f}px', f'2e {v7["A"]["h"]:.0f}px', '目标 同高'], 'gate_A_desk_1x.jpg')
row([up(A3, 3), up(A6, 3), up(A7, 3), up(TA, 3)], ['第三版（电脑默认机位 ×3）', '2d', '2e', '目标图（同高 ×3）'], 'gate_A_desk_x3.jpg')
B3, B6, B7 = o('v3_B_420.png'), o('v6_B_420.png'), o('v7_B_420.png')
row([B3, B6, B7, target_at(420, 0.08)], ['第三版 420px', '2d 420px', '2e 420px', '目标图 420px'], 'gate_B_420.jpg')
C3, C6, C7 = o('v3_C_phone.png'), o('v6_C_phone.png'), o('v7_C_phone.png')
TC = target_at(v7['C']['hDevice'], 0.25)
row([up(C3, 3), up(C6, 3), up(C7, 3), up(TC, 3)], ['第三版（手机默认机位 @2x ×3）', '2d', '2e', '目标图 同高'], 'gate_C_phone_x3.jpg')
D3, D6, D7 = o('v3_D_face.jpg'), o('v6_D_face.jpg'), o('v7_D_face.jpg')
tf = TGT.crop((520, 200, 880, 440)); rf = REF.crop((520, 200, 880, 440))
row([D3, D6, D7, tf, rf], ['第三版 3/4 特写', '2d', '2e', '目标图', '原参考'], 'gate_D_face.jpg', H=420)

# —— 颜色统计（方案 §2「量出来的数」同一套：最暗 5% / 中位 / 最亮 5% 的亮度、饱和度中位、冷暖跨度 R−B 的 5%…95%）——
#    游戏里的松鼠 = 有松鼠的图 − 藏起松鼠的图（差 > 阈值的像素）；目标图 / 原参考 = 和背景色差 > 阈值
def stats(px):
    px = px.astype(float) / 255
    L = px @ [0.2126, 0.7152, 0.0722]; mx, mn = px.max(1), px.min(1); S = np.where(mx > 1e-3, (mx - mn) / np.maximum(mx, 1e-3), 0)
    rb = px[:, 0] - px[:, 2]
    return {'暗5%': round(float(np.percentile(L, 5)), 3), '中位': round(float(np.median(L)), 3), '亮95%': round(float(np.percentile(L, 95)), 3),
            '饱和中位': round(float(np.median(S)), 3), 'R-B': [round(float(np.percentile(rb, 5)), 3), round(float(np.percentile(rb, 95)), 3)], 'n': int(len(L))}
def game_px(a, b):
    A = np.asarray(o(a)).astype(int); B = np.asarray(o(b)).astype(int); m = np.abs(A - B).sum(2) > 24
    return A[m]
def img_px(im, box=None):
    a = np.asarray(im if box is None else im.crop(box)).astype(int)
    bg = np.median(np.concatenate([a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3)]), 0); return a[np.abs(a - bg).sum(2) > 60]
ST = {
  '目标图': stats(img_px(TGT)), '原参考(松鼠一带)': stats(img_px(REF, (520, 30, 1300, 1000))),
  '第三版 A': stats(game_px('v3_A_default.png', 'v3_A_bg.png')), '2d A': stats(game_px('v6_A_default.png', 'v6_A_bg.png')), '2e A': stats(game_px('v7_A_default.png', 'v7_A_bg.png')),
  '第三版 B420': stats(game_px('v3_B_420.png', 'v3_B_bg.png')), '2d B420': stats(game_px('v6_B_420.png', 'v6_B_bg.png')), '2e B420': stats(game_px('v7_B_420.png', 'v7_B_bg.png')),
}
json.dump(ST, open(os.path.join(HERE, 'color_stats.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
for k, v in ST.items(): print(k, v)
