# 逐像素比对两张 PNG：python diff.py a.png b.png
import sys
from PIL import Image, ImageChops
a, b = (Image.open(p).convert('RGB') for p in sys.argv[1:3])
d = ImageChops.difference(a, b)
bbox = d.getbbox()
n = sum(1 for px in d.getdata() if px != (0, 0, 0))
print('size', a.size, 'diff_pixels', n, 'max', max(max(px) for px in d.getdata()), 'bbox', bbox)
