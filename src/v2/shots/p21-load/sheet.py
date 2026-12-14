# [p21·加载] 把 load-probe --shots 录下的逐秒画面拼成前后对照的一张图（上一行改前、下一行改后，每格标秒数）。
#   python -I src/v2/shots/p21-load/sheet.py <shots目录> <before前缀> <after前缀> <输出.jpg> [格宽]
import sys, os
from PIL import Image, ImageDraw, ImageFont
d, pa, pb, out = sys.argv[1:5]
cw = int(sys.argv[5]) if len(sys.argv) > 5 else 240
T = ['0_5', '1', '2', '3', '5', '8', '10', '15', '20', '25', '30', '35', '40']
def font(sz):
    for f in ['C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/simhei.ttf']:
        if os.path.exists(f): return ImageFont.truetype(f, sz)
    return ImageFont.load_default()
F, FL = font(16), font(18)
rows = []
for p in (pa, pb):
    cells = []
    for t in T:
        f = os.path.join(d, f'{p}_{t}s.jpg')
        cells.append((t, Image.open(f).convert('RGB') if os.path.exists(f) else None))
    rows.append(cells)
sample = next(im for r in rows for _, im in r if im is not None)
ch = round(sample.height * cw / sample.width)
lab = 110
W, H = lab + len(T) * (cw + 6), 2 * (ch + 30) + 10
o = Image.new('RGB', (W, H), (24, 20, 18)); g = ImageDraw.Draw(o)
for ri, (name, cells) in enumerate(zip(['改前', '改后'], rows)):
    y = 10 + ri * (ch + 30)
    g.text((12, y + ch // 2 - 10), name, fill=(239, 227, 200), font=FL)
    for ci, (t, im) in enumerate(cells):
        x = lab + ci * (cw + 6)
        if im is not None: o.paste(im.resize((cw, ch)), (x, y + 22))
        else: g.rectangle([x, y + 22, x + cw, y + 22 + ch], outline=(70, 60, 50))
        g.text((x + 2, y), t.replace('_', '.') + ' 秒', fill=(201, 184, 150), font=F)
o.save(out, quality=86)
print(out, o.size)
