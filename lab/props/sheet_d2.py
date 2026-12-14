# D2 验收图拼版：python lab/props/sheet_d2.py <目录>  → 每种立件一张 sheet_<kind>.jpg（缩略图 + 文件名标签）
import sys, os, glob
from PIL import Image, ImageDraw, ImageFont

d = sys.argv[1]
W, H, COLS = 640, 480, 4
try:
    font = ImageFont.truetype('C:/Windows/Fonts/consola.ttf', 18)
except Exception:
    font = ImageFont.load_default()
for kind in ['tree', 'lily', 'guest', 'snowman']:
    fs = sorted(glob.glob(os.path.join(d, kind + '_*.jpg')), key=lambda f: int(os.path.basename(f).split('_')[1]))
    if not fs:
        continue
    rows = (len(fs) + COLS - 1) // COLS
    sheet = Image.new('RGB', (W * COLS, H * rows), (20, 22, 40))
    for i, f in enumerate(fs):
        im = Image.open(f).convert('RGB')
        im.thumbnail((W, H))
        x, y = (i % COLS) * W, (i // COLS) * H
        sheet.paste(im, (x, y))
        dr = ImageDraw.Draw(sheet)
        label = os.path.basename(f)[:-4]
        dr.rectangle([x, y, x + 10 * len(label) + 12, y + 26], fill=(0, 0, 0))
        dr.text((x + 6, y + 3), label, fill=(255, 230, 180), font=font)
    sheet.save(os.path.join(d, 'sheet_' + kind + '.jpg'), quality=88)
    print('sheet', kind, len(fs))
