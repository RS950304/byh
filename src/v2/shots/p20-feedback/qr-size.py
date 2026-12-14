# [fb·12-08 五条] 小二维码能不能扫：把 qr-mats.json 的矩阵按不同边长画进 1080x1440 的卡（底图 = 现版明信片），
#   模拟微信压图（长边 1280 / 960 / 720 / 540，JPEG q60 / q35）后用 pyzbar 解（比微信的 wechat_qrcode 弱，过了就更稳）。
#   python -I src/v2/shots/p20-feedback/qr-size.py
import json, io, os, sys
from PIL import Image, ImageDraw, ImageFilter
from pyzbar.pyzbar import decode
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../../..'))
mats = json.load(open(os.path.join(HERE, 'qr-mats.json'), encoding='utf-8'))
card0 = Image.open(os.path.join(ROOT, 'docs/反馈五条方案/desk_D2_明信片原图.jpg')).convert('RGB')
def draw(m, side):
    im = card0.copy(); g = ImageDraw.Draw(im)
    n = m['n']; tot = n + 8; cell = side / tot
    x0, y0 = 1080 - 56 - side, 1440 - 56 - side
    g.rectangle([x0 - 8, y0 - 8, x0 + side + 8, y0 + side + 8], fill='white')
    e = lambda i: round((i + 4) * cell)
    for r, row in enumerate(m['rows']):
        for c, ch in enumerate(row):
            if ch == '1': g.rectangle([x0 + e(c), y0 + e(r), x0 + e(c + 1) - 1, y0 + e(r + 1) - 1], fill=(31, 24, 18))
    return im
res = []
for m in mats:
    for side in (240, 280, 320, 380, 520):
        im = draw(m, side); row = []
        for L in (1440, 1280, 960, 720, 540):
            for q in (60, 35):
                s = L / 1440; t = im.resize((round(1080 * s), round(1440 * s)), Image.LANCZOS)
                b = io.BytesIO(); t.save(b, 'JPEG', quality=q); t = Image.open(io.BytesIO(b.getvalue()))
                got = decode(t); ok = bool(got) and got[0].data.decode('utf-8', 'replace') == m['url']
                row.append(ok)
        res.append({'len': m['len'], 'n': m['n'], 'side': side, 'pxPerModule': round(side / (m['n'] + 8), 2), 'ok': row})
        print(m['len'], m['n'], side, ''.join('o' if k else '.' for k in row), flush=True)
json.dump(res, open(os.path.join(ROOT, 'docs/反馈五条方案/qr_size.json'), 'w'), indent=1)
