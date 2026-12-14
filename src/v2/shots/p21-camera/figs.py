# [cam·p21] 拼对比图：python -I src/v2/shots/p21-camera/figs.py   （先跑 layout.mjs --tag=before/after、face.mjs、recv.mjs）
#   产出 docs/第二批/镜头与界面/ 下的 图1_手机布局_改前改后.jpg、图2_凑近_改前改后.jpg、图3_朝向小签_<dev>.jpg、收礼四镜_连续帧_<dev>.jpg
import glob, os, sys
from PIL import Image, ImageDraw, ImageFont
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '..', 'docs', '第二批', '镜头与界面')
D = os.path.normpath(D)
try: FONT = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 22)
except Exception: FONT = None

def sheet(items, out, scale, cols):
    items = [(os.path.join(D, f), t) for f, t in items if os.path.exists(os.path.join(D, f))]
    if not items: print('skip', out); return
    ims = [Image.open(f) for f, _ in items]
    w, h = int(ims[0].width * scale), int(ims[0].height * scale)
    rows = (len(ims) + cols - 1) // cols
    S = Image.new('RGB', (w * cols, (h + 34) * rows), (18, 18, 18))
    d = ImageDraw.Draw(S)
    for i, (im, (_, t)) in enumerate(zip(ims, items)):
        x, y = (i % cols) * w, (i // cols) * (h + 34)
        S.paste(im.resize((w, h)), (x, y + 34)); d.text((x + 8, y + 5), t, fill=(242, 215, 154), font=FONT)
    S.save(os.path.join(D, out), quality=84); print(out, S.size)

sheet([('before_phone_01_手里没东西.jpg', '改前 · 手里没东西'), ('before_phone_03_拿着小灯.jpg', '改前 · 拿着小灯'), ('before_phone_05_放歌.jpg', '改前 · 放歌'),
       ('after_phone_01_手里没东西.jpg', '改后 ① 手里没东西（两条常驻）'), ('after_phone_02_点摆件页签.jpg', '改后 ② 点页签：托盘 + 凑近'),
       ('after_phone_04b_刷了一笔_手持条.jpg', '改后 ③ 碰了岛面：手持条'), ('after_phone_05_放歌.jpg', '改后 ④ 放歌：一条，球居中')], '图1_手机布局_改前改后.jpg', 0.36, 4)
sheet([('before_phone_03_拿着小灯.jpg', '改前：拿着小灯（岛面 246×65）'), ('after_phone_03_拿着小灯.jpg', '改后：拿着小灯，自动凑近（岛面 353×187）')], '图2_凑近_改前改后.jpg', 0.5, 2)
for dev, sc in (('phone', 0.36), ('desk', 0.3)):
    sheet([(f'face_{dev}_01_默认_TA那一面.jpg', '默认：TA 的那一面'), (f'face_{dev}_02_拖过视角_小签.jpg', '拖过视角，停手 1 秒：小签'), (f'face_{dev}_03_设好_花园不动_钥匙回原位.jpg', '点了：花园不动，镜头和钥匙回原位'),
           (f'face_{dev}_04_写信页_换一面.jpg', '写信页：邮票下「换一面」'), (f'face_{dev}_05_换一面_回到布置_提示.jpg', '换一面：回到布置 + 提示'), (f'face_{dev}_07_TA打开.jpg', 'TA 打开：就是这一面')],
          f'图3_朝向小签_{dev}.jpg', sc, 3)
for dev, sc, cols in (('phone', 0.25, 6), ('desk', 0.33, 4)):
    fs = sorted(glob.glob(os.path.join(D, f'recv_{dev}_*.jpg')))
    if len(fs) > 12: fs = [fs[round(i * (len(fs) - 1) / 11)] for i in range(12)]
    sheet([(os.path.basename(f), os.path.basename(f)[len(f'recv_{dev}_'):-4]) for f in fs], f'收礼四镜_连续帧_{dev}.jpg', sc, cols)
