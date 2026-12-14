# [fb·F1] 对比拼图 → docs/反馈五条方案/F1/：
#   cmp_主题_<dev>.jpg（改前五个现成盒 / 改后五个主题，标「上部空」）、cmp_主题卡_<dev>.jpg、cmp_明信片.jpg（改前 / 改后）、cmp_写信页图章_<dev>.jpg
#   python -I src/v2/shots/p20-feedback/f1-figs.py
import json, os
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
D0 = os.path.abspath(os.path.join(HERE, '../../../../docs/反馈五条方案'))
D1 = os.path.join(D0, 'F1')
F = 'C:/Windows/Fonts/msyh.ttc'
def label(im, text, s=24):
    g = ImageDraw.Draw(im); f = ImageFont.truetype(F, s); w = g.textlength(text, font=f)
    g.rounded_rectangle([6, 6, w + 22, s + 20], 8, fill=(14, 34, 33)); g.text((14, 8), text, font=f, fill=(242, 215, 154)); return im
def grid(ims, cols, out, gap=8):
    w, h = ims[0].size; rows = (len(ims) + cols - 1) // cols
    sh = Image.new('RGB', (cols * w + (cols - 1) * gap, rows * h + (rows - 1) * gap), (250, 246, 238))
    for k, im in enumerate(ims): sh.paste(im, ((k % cols) * (w + gap), (k // cols) * (h + gap)))
    sh.save(os.path.join(D1, out), quality=84); print(out, sh.size)
OLD = [('hearth', '炉边小夜'), ('pine', '挂灯的松'), ('snowmen', '雪人一家'), ('garden', '糖梅花园'), ('study', '书房一角')]
for dev in ('desk', 'phone'):
    tp = os.path.join(D1, f'themes_{dev}.json')
    if not os.path.exists(tp): continue
    T = json.load(open(tp, encoding='utf-8'))['themes']
    R0 = json.load(open(os.path.join(D0, f'p20_{dev}.json'), encoding='utf-8'))['presets']
    s = 0.36 if dev == 'desk' else 0.3
    ims = []
    for pid, nm in OLD:
        im = Image.open(os.path.join(D0, f'{dev}_A_{pid}.jpg')).convert('RGB'); im = im.resize((int(im.width * s), int(im.height * s)))
        sc = R0[pid]['scr']; e = (sc['top'] - sc['apex']) / (sc['ground'] - sc['apex'])
        ims.append(label(im, f'改前 {nm} {round(e * 100)}%空', 18 if dev == 'desk' else 22))
    for pid, t in T.items():
        im = Image.open(os.path.join(D1, f'{dev}_主题_{pid}.jpg')).convert('RGB'); im = im.resize((int(im.width * s), int(im.height * s)))
        ims.append(label(im, f'改后 {t["name"]} {round(t["empty"] * 100)}%空', 18 if dev == 'desk' else 22))
    grid(ims, 5, f'cmp_主题_{dev}.jpg')
    a = Image.open(os.path.join(D0, f'{dev}_A_换景卡.jpg')).convert('RGB'); b = Image.open(os.path.join(D1, f'{dev}_主题卡.jpg')).convert('RGB')
    k = 0.6 if dev == 'desk' else 0.5
    a = label(a.resize((int(a.width * k), int(a.height * k))), '改前「换景」'); b = label(b.resize(a.size), '改后「主题」（缩略图重拍）')
    grid([a, b], 2, f'cmp_主题卡_{dev}.jpg')
    fs = [f'{dev}_写信页_图章_默认星星.jpg', f'{dev}_写信页_图章_首字子.jpg', f'{dev}_写信页_图章_松枝.jpg']
    if all(os.path.exists(os.path.join(D1, f)) for f in fs):
        full = Image.open(os.path.join(D1, fs[0])).convert('RGB'); k = 0.5 if dev == 'desk' else 0.42
        full = label(full.resize((int(full.width * k), int(full.height * k))), '写信页（默认星星）')
        crops = [Image.open(os.path.join(D1, f)).convert('RGB') for f in fs[1:]]
        cw = max(c.width for c in crops); ch = sum(c.height for c in crops) + 40
        col = Image.new('RGB', (cw, ch), (250, 246, 238)); y = 0
        for c, t in zip(crops, ['再点「首字」→ 子', '选松枝']):
            g = ImageDraw.Draw(col); g.text((4, y), t, font=ImageFont.truetype(F, 16), fill=(60, 45, 30)); col.paste(c, (0, y + 20)); y += c.height + 20
        sh = Image.new('RGB', (full.width + col.width + 16, max(full.height, col.height)), (250, 246, 238)); sh.paste(full, (0, 0)); sh.paste(col, (full.width + 16, 0))
        sh.save(os.path.join(D1, f'cmp_写信页图章_{dev}.jpg'), quality=86); print('cmp_写信页图章', dev)
# 明信片：改前 / 改后（电脑、手机）
ims = [Image.open(os.path.join(D0, 'desk_D2_明信片原图.jpg')).convert('RGB')]
for dev in ('desk', 'phone'):
    p = os.path.join(D1, f'qr_{dev}_real.jpg')
    if os.path.exists(p): ims.append(Image.open(p).convert('RGB'))
ims = [im.resize((540, 720)) for im in ims]
for im, t in zip(ims, ['改前', '改后（电脑上封的）', '改后（手机上封的）']): label(im, t, 22)
grid(ims, len(ims), 'cmp_明信片.jpg', gap=16)
