# 拼图：python tools/sheet.py 输出.jpg 高度 图1 图2 ...（等高并排）
import sys
from PIL import Image
out, h, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = [Image.open(f).convert('RGB') for f in files]
ims = [im.resize((round(im.width * h / im.height), h), Image.LANCZOS) for im in ims]
w = sum(i.width for i in ims) + 6 * (len(ims) - 1)
s = Image.new('RGB', (w, h), (0, 0, 0)); x = 0
for i in ims: s.paste(i, (x, 0)); x += i.width + 6
s.save(out, quality=92)
