# 拼图：python sheet.py out.jpg cols width 文件1 标签1 文件2 标签2 ...
import sys
from PIL import Image, ImageDraw, ImageFont
out, cols, w = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
pairs = list(zip(sys.argv[4::2], sys.argv[5::2]))
F = next((f for f in ['C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/simhei.ttf'] if __import__('os').path.exists(f)), None)
ft = ImageFont.truetype(F, max(14, w // 30)) if F else ImageFont.load_default()
ims = []
for f, _ in pairs:
    im = Image.open(f).convert('RGB'); ims.append(im.resize((w, int(im.height * w / im.width)), Image.LANCZOS))
h = max(i.height for i in ims); rows = (len(ims) + cols - 1) // cols; g = 4
S = Image.new('RGB', (cols * w + (cols - 1) * g, rows * h + (rows - 1) * g)); d = ImageDraw.Draw(S)
for k, (im, (_, lab)) in enumerate(zip(ims, pairs)):
    x, y = (k % cols) * (w + g), (k // cols) * (h + g); S.paste(im, (x, y))
    tw = d.textlength(lab, font=ft); d.rectangle([x, y, x + tw + 14, y + ft.size + 10], fill=(0, 0, 0)); d.text((x + 7, y + 4), lab, fill=(255, 255, 255), font=ft)
S.save(out, quality=90)
