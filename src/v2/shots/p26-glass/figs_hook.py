# [glass·p26] 接入后对比图：docs/玻璃罩质感/接入/raw → docs/玻璃罩质感/接入/
#   <dev>_全景.jpg：六张背景 × 接入前 / 接入后（全景，罩子一带）
#   desk_细节_<槽>.jpg：炉边、窗台的全景 1:1 局部（左缘 / 右缘）+ 经线近景，接入前 / 接入后
#   python -I src/v2/shots/p26-glass/figs_hook.py [--state=after|live]
import os, sys
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../../..'))
RAW = os.path.join(ROOT, 'docs/玻璃罩质感/接入/raw')
OUT = os.path.join(ROOT, 'docs/玻璃罩质感/接入')
F = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 22)
FS = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 18)
AFTER = next((a.split('=')[1] for a in sys.argv if a.startswith('--state=')), 'after')
SLOTS = [('warm', '炉边'), ('snowfield', '雪原'), ('town', '小镇'), ('table', '工坊'), ('window', '窗台'), ('studio', '素净')]
CROP = {'desk': (300, 0, 1140, 780), 'phone': (0, 150, 780, 1250)}
TW = {'desk': 420, 'phone': 300}
BG, INK, HI = (24, 22, 20), (230, 226, 220), (240, 220, 170)


def load(dev, slot, view, state, crop=True):
    f = os.path.join(RAW, f'{dev}_{slot}_{view}_{state}.jpg')
    if not os.path.exists(f):
        return None
    im = Image.open(f).convert('RGB')
    return im.crop(CROP[dev]) if crop else im


def overview(dev):
    w = TW[dev]
    tiles = []
    for slot, name in SLOTS:
        a, b = load(dev, slot, 'wide', 'before'), load(dev, slot, 'wide', AFTER)
        if a is None or b is None:
            continue
        h = round(a.height * w / a.width)
        tiles.append((name, a.resize((w, h), Image.LANCZOS), b.resize((w, h), Image.LANCZOS)))
    if not tiles:
        return
    cols = 3
    h = tiles[0][1].height
    cw = 2 * w + 6
    S = Image.new('RGB', (cols * (cw + 16) + 8, ((len(tiles) + cols - 1) // cols) * (h + 40) + 8), BG)
    d = ImageDraw.Draw(S)
    for i, (name, a, b) in enumerate(tiles):
        x, y = 8 + (i % cols) * (cw + 16), 8 + (i // cols) * (h + 40)
        d.text((x, y), f'{name}　接入前', font=FS, fill=INK); d.text((x + w + 6, y), '接入后', font=FS, fill=HI)
        S.paste(a, (x, y + 30)); S.paste(b, (x + w + 6, y + 30))
    S.save(os.path.join(OUT, f'{dev}_全景.jpg'), quality=87)
    print('overview', dev, S.size)


def detail(slot, name):
    boxes = [(370, 40, 650, 420), (800, 160, 1100, 600)]
    rows = []
    for st, lab in (('before', '接入前'), (AFTER, '接入后')):
        im = load('desk', slot, 'wide', st, crop=False)
        nr = load('desk', slot, 'near', st, crop=False)
        if im is None:
            return
        parts = [im.crop(b) for b in boxes]
        if nr is not None:
            parts.append(nr.resize((608, 380), Image.LANCZOS))
        rows.append((lab, parts))
    H = max(p.height for p in rows[0][1])
    Wd = 90 + sum(p.width + 8 for p in rows[0][1])
    S = Image.new('RGB', (Wd, 40 + len(rows) * (H + 10)), BG)
    d = ImageDraw.Draw(S)
    d.text((8, 6), f'{name}·电脑：全景 1:1（左缘 / 右缘与罩脚）+ 经线近景', font=F, fill=INK)
    for r, (lab, parts) in enumerate(rows):
        y = 40 + r * (H + 10)
        d.text((8, y + 6), lab, font=FS, fill=HI if r else INK)
        x = 90
        for p in parts:
            S.paste(p, (x, y)); x += p.width + 8
    S.save(os.path.join(OUT, f'desk_细节_{name}.jpg'), quality=88)
    print('detail', slot, S.size)


for dev in ('desk', 'phone'):
    overview(dev)
detail('warm', '炉边')
detail('window', '窗台')
