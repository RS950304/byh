# [sq4·2d] 动作条拼图：每行一个动作（洗脸 / 啃松果 / 小跳 / 放歌踩拍），每格裁出松鼠那一块
import os, glob
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
FONT = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 22)
rows = [('wash', '洗脸'), ('nibble', '啃松果'), ('hop', '平时小跳'), ('beat', '放歌踩拍（真实时间，每 ~0.12 秒）'), ('big', '第 3 圈高潮：小节末大跳（真实时间）'), ('rit', '渐慢停下（每 ~0.25 秒）')]
CW, CH = 300, 330
ims = {k: sorted(glob.glob(os.path.join(HERE, f'act_{k}_*.jpg'))) for k, _ in rows}
W = max(len(v) for v in ims.values()) * CW
out = Image.new('RGB', (W, len(rows) * (CH + 36)), (24, 22, 28)); d = ImageDraw.Draw(out)
for r, (k, lb) in enumerate(rows):
    y = r * (CH + 36); d.text((8, y + 4), lb, fill=(235, 225, 215), font=FONT)
    for i, f in enumerate(ims[k]):
        im = Image.open(f); w, h = im.size
        c = im.crop((w // 2 - 330, h // 2 - 400, w // 2 + 330, h // 2 + 330)).resize((CW, CH), Image.LANCZOS)
        out.paste(c, (i * CW, y + 36))
out.save(os.path.join(HERE, 'action_strip.jpg'), quality=88); print(out.size)
