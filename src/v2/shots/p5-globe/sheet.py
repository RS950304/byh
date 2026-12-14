# [globe·r12] 拼对比图：python sheet.py matrix | ref <标签> | phone <标签>
import json, sys, os
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
def font(sz):
    for f in ['C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/simhei.ttf']:
        if os.path.exists(f): return ImageFont.truetype(f, sz)
    return ImageFont.load_default()
def crop_case(tag, dev='desk', aspect=4/3, pad=0.06):
    j = json.load(open(os.path.join(HERE, f'measure_{tag}.json'), encoding='utf-8'))[dev]
    b = j['caseBox']; k = j['key']
    x0, x1 = min(b['x0'], k['x0']), max(b['x1'], k['x1']); y0, y1 = b['y0'], max(b['y1'], k['y1'])
    w, h = x1 - x0, y1 - y0
    h2 = h * (1 + 2 * pad); w2 = max(w * (1 + 2 * pad), h2 * aspect); h2 = w2 / aspect
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    im = Image.open(os.path.join(HERE, f'm_{tag}_{dev}.png')).convert('RGB')
    return im.crop((int(cx - w2 / 2), int(cy - h2 / 2), int(cx + w2 / 2), int(cy + h2 / 2))), j
def label(im, lines, sz=26):
    d = ImageDraw.Draw(im); f = font(sz); y = 10
    for t in lines:
        d.rectangle((8, y - 2, 16 + d.textlength(t, font=f), y + sz + 6), fill=(0, 0, 0))
        d.text((12, y), t, fill=(255, 236, 200), font=f); y += sz + 10
    return im
mode = sys.argv[1]
if mode == 'matrix':
    base = json.load(open(os.path.join(HERE, 'measure_before.json'), encoding='utf-8'))['desk']
    tiles = []
    for e in (14, 11):
        row = []
        for k in (45, 55, 70):
            tag = f'g{k}_e{e}'
            im, j = crop_case(tag, aspect=1.0, pad=0.03)
            im = im.resize((560, 560), Image.LANCZOS)
            isl = j['island']['w']
            label(im, [f'c/Rs 0.{k}  仰角 {e}°', f'岛宽 {isl}px（原 {base["island"]["w"]}，{(isl / base["island"]["w"] - 1) * 100:+.0f}%）', f'岛深 {j["island"]["h"]}px（原 {base["island"]["h"]}）  松鼠 {j["squirrel"]["w"]}×{j["squirrel"]["h"]}'], 22)
            row.append(im)
        tiles.append(row)
    W = 560 * 3 + 8 * 4; H = 560 * 2 + 8 * 3
    out = Image.new('RGB', (W, H), (20, 18, 24))
    for r, row in enumerate(tiles):
        for c, im in enumerate(row): out.paste(im, (8 + c * 568, 8 + r * 568))
    out.save(os.path.join(HERE, 'matrix_cRs_x_elev.jpg'), quality=90)
elif mode == 'ref':
    tag = sys.argv[2]
    ref = Image.open(os.path.join(HERE, '../../../../lab/review/round12-界面/ref/user_globe_ref.png')).convert('RGB')
    ref = ref.resize((int(ref.width * 900 / ref.height), 900), Image.LANCZOS)
    im, j = crop_case(tag, aspect=ref.width / ref.height, pad=0.05)
    im = im.resize(ref.size, Image.LANCZOS)
    before, _ = crop_case('before', aspect=ref.width / ref.height, pad=0.05)
    before = before.resize(ref.size, Image.LANCZOS)
    label(ref, ['参考图（用户）']); label(before, ['改前（半球加高 hemi12，仰角 21°）']); label(im, [f'改后（{j["dome"]["name"]}，仰角 {j["cam"]["elev"]}°）'])
    out = Image.new('RGB', (ref.width * 3 + 16, 900), (20, 18, 24))
    out.paste(before, (0, 0)); out.paste(ref, (ref.width + 8, 0)); out.paste(im, (2 * ref.width + 16, 0))
    out.save(os.path.join(HERE, f'ref_compare_{tag}.jpg'), quality=90)
elif mode == 'phone':
    tag = sys.argv[2]
    a = Image.open(os.path.join(HERE, 'm_before_phone.png')).convert('RGB'); b = Image.open(os.path.join(HERE, f'm_{tag}_phone.png')).convert('RGB')
    a = a.resize((390, 844)); b = b.resize((390, 844))
    label(a, ['改前'], 20); label(b, ['改后'], 20)
    out = Image.new('RGB', (390 * 2 + 8, 844), (20, 18, 24)); out.paste(a, (0, 0)); out.paste(b, (398, 0))
    out.save(os.path.join(HERE, f'phone_compare_{tag}.jpg'), quality=90)
