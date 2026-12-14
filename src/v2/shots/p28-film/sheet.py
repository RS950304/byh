# 拍片自查：把某段（或全部）帧拼成小图。python -I sheet.py <段,段> <每隔几帧> <输出>
import sys, os, glob
from PIL import Image
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../..'))
F = os.path.join(ROOT, 'docs', '宣传短片', '成片', '_frames')
segs = sys.argv[1].split(','); step = int(sys.argv[2]); out = sys.argv[3]
fs = []
for s in segs: fs += sorted(glob.glob(os.path.join(F, s, '*.jpg')))[::step]
w, h, cols = 180, 320, 10
rows = (len(fs) + cols - 1) // cols
im = Image.new('RGB', (w * cols, h * rows), (0, 0, 0))
for i, f in enumerate(fs): im.paste(Image.open(f).resize((w, h)), ((i % cols) * w, (i // cols) * h))
im.save(out, quality=80); print(len(fs))
