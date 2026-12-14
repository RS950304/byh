# 第三轮立件验收拼图：python lab/props/compose_cmp.py <轮次目录>
# 每行：参考 4K 裁片 | 上一轮（round2-二/r7）| 本轮，同一机位、同一裁切；输出 cmp_ref_r7_now.jpg、close_cmp.jpg
import sys, os
from PIL import Image, ImageDraw, ImageFont

D = sys.argv[1]
LAB = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
R7 = os.path.join(LAB, 'review', 'round2-二', 'r7')
REF = os.path.join(LAB, 'review', 'fable', 'ref4k')
H = 560
try:
    FONT = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 26)
except Exception:
    FONT = ImageFont.load_default()

# 场景里与参考同尺度的裁切框（立件约 500–700 像素高）
BOX = {'snowman': (560, 90, 1460, 720), 'lamp': (640, 170, 1300, 830)}


def fit(im, h=H):
    return im.resize((round(im.width * h / im.height), h), Image.LANCZOS)


def label(im, t):
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, d.textlength(t, font=FONT) + 16, 38), fill=(16, 18, 34))
    d.text((8, 4), t, fill=(235, 235, 245), font=FONT)
    return im


def row(items):
    ims = [label(fit(im), t) for im, t in items]
    W = sum(i.width for i in ims) + 8 * (len(ims) - 1)
    out = Image.new('RGB', (W, H), (16, 18, 34))
    x = 0
    for i in ims:
        out.paste(i, (x, 0)); x += i.width + 8
    return out


def stack(rows):
    W = max(r.width for r in rows)
    out = Image.new('RGB', (W, sum(r.height for r in rows) + 8 * (len(rows) - 1)), (16, 18, 34))
    y = 0
    for r in rows:
        out.paste(r, (0, y)); y += r.height + 8
    return out


rows = []
for k, ref in (('snowman', 'k45_stones_close.jpg'), ('lamp', 'k69_lightpool.jpg')):
    shot = f'scene_prop_{k}_ref.jpg'
    a = Image.open(os.path.join(REF, ref)).convert('RGB')
    if k == 'snowman':
        a = a.crop((400, 380, 1000, 740))   # 参考：圆枕石（同尺度的「软材质大团」）
    b = Image.open(os.path.join(R7, shot)).convert('RGB').crop(BOX[k])
    c = Image.open(os.path.join(D, shot)).convert('RGB').crop(BOX[k])
    rows.append(row([(a, '参考'), (b, '上一轮 r7'), (c, '本轮')]))
stack(rows).save(os.path.join(D, 'cmp_ref_r7_now.jpg'), quality=92)

# 特写页：上一轮 vs 本轮（雪人、路灯各自取中间一块放大）
cr = []
for k, box in (('snowman', (700, 60, 1260, 1000)), ('lamp', (760, 60, 1160, 1000))):
    b = Image.open(os.path.join(R7, f'close_{k}.jpg')).convert('RGB').crop(box)
    c = Image.open(os.path.join(D, f'close_{k}.jpg')).convert('RGB').crop(box)
    cr += [(b, f'{k} r7'), (c, f'{k} 本轮')]
stack([row(cr[:2] + cr[2:])]).save(os.path.join(D, 'close_cmp.jpg'), quality=92)
print('ok', D)
