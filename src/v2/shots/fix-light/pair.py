# [fixlight] 前后对照拼图：python -I pair.py <before 目录> <after 目录> <输出目录>（同名文件左右拼，左 = 修之前，右 = 现在）
import sys, os
from PIL import Image, ImageDraw
b, a, out = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out, exist_ok=True)
for f in sorted(os.listdir(a)):
    if not f.endswith(('.jpg', '.png')) or not os.path.exists(os.path.join(b, f)):
        continue
    A, B = Image.open(os.path.join(b, f)).convert('RGB'), Image.open(os.path.join(a, f)).convert('RGB')
    w, h = A.size
    S = Image.new('RGB', (w * 2 + 8, h + 28), (20, 20, 20))
    S.paste(A, (0, 28)); S.paste(B, (w + 8, 28))
    d = ImageDraw.Draw(S)
    d.text((8, 8), 'before  ' + f, fill=(255, 210, 120)); d.text((w + 16, 8), 'after  ' + f, fill=(140, 255, 160))
    S.save(os.path.join(out, 'pair_' + os.path.splitext(f)[0] + '.jpg'), quality=88)
print('ok')
