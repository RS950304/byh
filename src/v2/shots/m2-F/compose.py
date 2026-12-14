# F 线拼图：python compose.py styles|laps|bead|landing
import sys, os, random
from PIL import Image, ImageDraw, ImageFont

D = os.path.dirname(os.path.abspath(__file__))
FONT = None
for f in ['C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/simhei.ttf']:
    if os.path.exists(f):
        FONT = f
        break


def font(px):
    return ImageFont.truetype(FONT, px) if FONT else ImageFont.load_default()


def tile(files, cols, w, labels=None, crop=None, out='sheet.jpg'):
    ims = []
    for f in files:
        im = Image.open(os.path.join(D, f)).convert('RGB')
        if crop:
            W, H = im.size
            im = im.crop((int(crop[0] * W), int(crop[1] * H), int(crop[2] * W), int(crop[3] * H)))
        h = int(im.size[1] * w / im.size[0])
        ims.append(im.resize((w, h), Image.LANCZOS))
    h = max(i.size[1] for i in ims)
    rows = (len(ims) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * w + (cols - 1) * 6, rows * h + (rows - 1) * 6), (0, 0, 0))
    dr = ImageDraw.Draw(sheet)
    for k, im in enumerate(ims):
        x, y = (k % cols) * (w + 6), (k // cols) * (h + 6)
        sheet.paste(im, (x, y))
        if labels:
            t = labels[k]
            fs = max(16, w // 26)
            ft = font(fs)
            bw = dr.textlength(t, font=ft) + 16
            dr.rectangle([x, y, x + bw, y + fs + 12], fill=(0, 0, 0))
            dr.text((x + 8, y + 4), t, fill=(255, 255, 255), font=ft)
    sheet.save(os.path.join(D, out), quality=90)
    print('sheet', out, sheet.size)


what = sys.argv[1]
if what == 'styles':
    names = [('walnut', '胡桃+黄铜'), ('ebony', '黑檀+赤金'), ('peacock', '孔雀绿漆+金')]
    keys = [('doubleRing', '双环'), ('heart', '心形')]
    files, labels = [], []
    for s, (n, ln) in enumerate(names):
        for h, (k, lk) in enumerate(keys):
            files.append(f'style_{s}{h}_{n}_{k}.jpg'); labels.append(f'{ln} · {lk}')
    tile(files, 2, 960, labels, out='sheet_styles_3x2.jpg')
    tile([f'stylewide_{s}_{n}.jpg' for s, (n, _) in enumerate(names)] + ['bg_deepBlue.jpg'], 2, 960,
         [ln for _, ln in names] + ['深蓝背景（胡桃）'], out='sheet_styles_wide.jpg')
elif what == 'laps':
    files = [f'lap{i}.jpg' for i in range(1, 5)]
    tile(files, 4, 720, ['第 1 圈 入夜', '第 2 圈 更冷更闪', '第 3 圈 夜最深', '第 4 圈 天将亮'], out='sheet_laps_ordered.jpg')
    order = files[:]
    random.Random(20261130).shuffle(order)
    while order == files:
        random.Random().shuffle(order)
    tile(order, 4, 720, None, out='sheet_laps_blind.jpg')
    with open(os.path.join(D, 'sheet_laps_blind_key.txt'), 'w', encoding='utf-8') as f:
        f.write('盲排图从左到右 = ' + ', '.join(o.replace('.jpg', '') for o in order) + '\n')
    tile(['minor_frost.jpg', 'lap3_glint.jpg'], 2, 960, ['小调盒：罩脚霜边', '第 3 圈：经线对侧玻璃回光'], out='sheet_frost_glint.jpg')
elif what == 'bead':
    tile(['bead_rest.jpg', 'bead_hit.jpg', 'bead_swing.jpg'], 3, 900, ['静', '发声（闪）', '0.25 秒后（摆）'], out='sheet_bead.jpg')
elif what == 'landing':
    tile(['landing_before.jpg', 'landing_after.jpg'], 2, 960, ['落地 · 改前', '落地 · 改后（暖光斑、3D 台面、接触阴影、暗角）'], out='sheet_landing.jpg')
    tile(['landing_after.jpg', 'landing_after_pineTidy.jpg', 'landing_after_orbit.jpg'], 3, 720,
         ['改后', '+ 小松 0.8 倍、雪顶 0.75（页面内预演，等 G 接线）', '转到低机位：台面无硬边'], out='sheet_landing_extra.jpg')
    tile([f'snowTop_{v}.jpg' for v in ['0', '0.5', '0.75', '1']], 2, 960, ['雪顶 0', '雪顶 0.5', '雪顶 0.75', '雪顶 1'], out='sheet_snowTop.jpg')
