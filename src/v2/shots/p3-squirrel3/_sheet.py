# [sq3] 拼逐帧小图：python _sheet.py <tag> [cols] [crop x0,y0,x1,y1]
import sys, glob
from PIL import Image
tag = sys.argv[1]; cols = int(sys.argv[2]) if len(sys.argv) > 2 else 4
box = tuple(int(v) for v in sys.argv[3].split(',')) if len(sys.argv) > 3 else (200, 140, 1080, 860)
fs = sorted(f for f in glob.glob(f'_{tag}_*.jpg') if not f.endswith('sheet.jpg'))
W = 320; H = round(W * (box[3] - box[1]) / (box[2] - box[0]))
tiles = [Image.open(f).crop(box).resize((W, H)) for f in fs]
rows = (len(tiles) + cols - 1) // cols
o = Image.new('RGB', (W * cols, H * rows))
for i, t in enumerate(tiles): o.paste(t, ((i % cols) * W, (i // cols) * H))
o.save(f'_{tag}_sheet.jpg', quality=85)
