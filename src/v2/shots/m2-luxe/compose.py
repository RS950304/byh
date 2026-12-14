# 精装器物拼图：python compose.py compare|styles|strip|phone
import sys, os
from PIL import Image, ImageDraw, ImageFont

D = os.path.dirname(os.path.abspath(__file__))
FONT = next((f for f in ['C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/simhei.ttf'] if os.path.exists(f)), None)


def font(px):
    return ImageFont.truetype(FONT, px) if FONT else ImageFont.load_default()


def tile(files, cols, w, labels, out, gap=6):
    ims = []
    for f in files:
        im = Image.open(os.path.join(D, f)).convert('RGB')
        ims.append(im.resize((w, int(im.size[1] * w / im.size[0])), Image.LANCZOS))
    h = max(i.size[1] for i in ims)
    rows = (len(ims) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * w + (cols - 1) * gap, rows * h + (rows - 1) * gap), (0, 0, 0))
    dr = ImageDraw.Draw(sheet)
    fs = max(16, w // 34)
    ft = font(fs)
    for k, im in enumerate(ims):
        x, y = (k % cols) * (w + gap), (k // cols) * (h + gap)
        sheet.paste(im, (x, y))
        t = labels[k]
        bw = dr.textlength(t, font=ft) + 18
        dr.rectangle([x, y, x + bw, y + fs + 14], fill=(0, 0, 0))
        dr.text((x + 9, y + 5), t, fill=(255, 255, 255), font=ft)
    sheet.save(os.path.join(D, out), quality=92)
    print('sheet', out, sheet.size)


what = sys.argv[1]
if what == 'compare':
    for s, name in [('wide', '全景'), ('key', '底座与钥匙'), ('rim', '罩边')]:
        tile([f'cur_{s}.jpg', f'luxe_{s}.jpg'], 2, 1280, [f'现状 · {name}', f'精装 ?ff=luxe · {name}'], f'cmp_{s}.jpg')
elif what == 'styles':
    n = ['walnut', 'ebony', 'peacock']
    cn = ['胡桃瘤木 + 黄铜', '黑檀 + 赤金', '孔雀绿漆 + 金']
    tile([f'luxe_style{s}_{n[s]}_wide.jpg' for s in range(3)], 3, 960, [f'精装 · {c}' for c in cn], 'sheet_luxe_styles_wide.jpg')
    hs = ['doubleRing', 'heart']
    hn = ['双环', '心形']
    tile([f'luxe_style{s}{h}_{n[s]}_{hs[h]}_key.jpg' for s in range(3) for h in range(2)], 2, 960,
         [f'精装 · {cn[s]} · {hn[h]}' for s in range(3) for h in range(2)], 'sheet_luxe_styles_key.jpg')
elif what == 'strip':
    tags = ['0_cur', '1_env', '2_base', '3_glass', '4_foot']
    lab = ['现状', '+ 暖色环境图', '+ 底座/钥匙', '+ 罩子折射', '+ 绿环/焦散（= 全开）']
    tile([f'strip_{t}_wide.jpg' for t in tags] + [f'strip_{t}_rim.jpg' for t in tags], 5, 768, lab + lab, 'sheet_strip.jpg')
elif what == 'phone':
    tile(['phone_cur.jpg', 'phone_luxe.jpg'], 2, 390 * 2, ['手机 · 现状', '手机 · 精装（无色散）'], 'sheet_phone.jpg')

if what == 'compare':
    # 罩边放大：玻璃轮廓处（石圈被折射拉到玻璃边上，现状这里是一条背景缝）
    box = (880, 330, 1420, 1000)
    crops = []
    for f in ['cur_rim.jpg', 'luxe_rim.jpg']:
        im = Image.open(os.path.join(D, f)).convert('RGB').crop(box)
        crops.append(im.resize((im.size[0] * 2, im.size[1] * 2), Image.LANCZOS))
    for k, im in enumerate(crops):
        im.save(os.path.join(D, f'_zoom{k}.jpg'), quality=95)
    tile(['_zoom0.jpg', '_zoom1.jpg'], 2, 1080, ['现状 · 罩边 2× 放大', '精装 · 罩边 2× 放大（折射把石圈、草拉到玻璃边，轮廓一丝色散）'], 'cmp_rim_zoom.jpg')
