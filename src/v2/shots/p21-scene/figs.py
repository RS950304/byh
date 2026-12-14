# [scene·r2] 对比拼图 → docs/第二批/场景/：
#   cmp_主题_<dev>.jpg      改前五个 / 改后五个（默认机位，标「上部空」= 球顶到最高件 ÷ 球顶到岛面；F1 口径连灯晕、烟这类精灵一起算，括号里「实体」只算网格）
#   cmp_主题卡_<dev>.jpg    「主题」卡改前 / 改后（缩略图重拍）
#   cmp_底座_脚与接触暗部.jpg  底座球脚、罩内接触暗部改前 / 改后（电脑全景局部放大）
#   cmp_B3_<dev>.jpg        B 第 3 批三处漏项的实拍
#   python -I src/v2/shots/p21-scene/figs.py
import json, os
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
D = os.path.abspath(os.path.join(HERE, '../../../../docs/第二批/场景'))
F = 'C:/Windows/Fonts/msyh.ttc'
def label(im, text, s=22):
    g = ImageDraw.Draw(im); f = ImageFont.truetype(F, s); w = g.textlength(text, font=f)
    g.rounded_rectangle([6, 6, w + 22, s + 20], 8, fill=(14, 34, 33)); g.text((14, 8), text, font=f, fill=(242, 215, 154)); return im
def grid(ims, cols, out, gap=8):
    w, h = ims[0].size; rows = (len(ims) + cols - 1) // cols
    sh = Image.new('RGB', (cols * w + (cols - 1) * gap, rows * h + (rows - 1) * gap), (250, 246, 238))
    for k, im in enumerate(ims): sh.paste(im.resize((w, h)), ((k % cols) * (w + gap), (k // cols) * (h + gap)))
    sh.save(os.path.join(D, out), quality=85); print(out, sh.size)
ORDER = ['hearth', 'pine', 'snowmen', 'garden', 'lake']
OLDN = {'hearth': '炉边小夜', 'pine': '节日大松', 'snowmen': '雪原', 'garden': '糖梅花园', 'lake': '冰湖'}
for dev in ('desk', 'phone'):
    ims = []
    for tag, word in (('before', '改前'), ('after', '改后')):
        jp = os.path.join(D, f'{tag}_{dev}.json')
        if not os.path.exists(jp): break
        T = json.load(open(jp, encoding='utf-8'))['themes']
        for pid in ORDER:
            im = Image.open(os.path.join(D, f'{tag}_{dev}_{pid}.jpg')).convert('RGB')
            # 只留球和底座（去掉工具栏），电脑横裁、手机竖裁
            W, H = im.size
            im = im.crop((int(W * 0.24), 0, int(W * 0.76), int(H * 0.84))) if dev == 'desk' else im.crop((0, int(H * 0.08), W, int(H * 0.62)))
            s = 0.62 if dev == 'desk' else 0.5
            im = im.resize((int(im.width * s), int(im.height * s)))
            t = T[pid]; e1 = t.get('emptyF1', t['empty'])
            txt = f'{word} {t["name"]} 上部空 {round(e1 * 100)}%' + (f'（实体 {round(t["empty"] * 100)}%）' if 'emptyF1' in t else '')
            ims.append(label(im, txt, 18 if dev == 'desk' else 20))
    if len(ims) == 10: grid(ims, 5, f'cmp_主题_{dev}.jpg')
    a, b = os.path.join(D, f'before_{dev}_主题卡.jpg'), os.path.join(D, f'after_{dev}_主题卡.jpg')
    if os.path.exists(a) and os.path.exists(b):
        A = Image.open(a).convert('RGB'); B = Image.open(b).convert('RGB'); k = 0.6 if dev == 'desk' else 0.5
        A = label(A.resize((int(A.width * k), int(A.height * k))), '改前「主题」卡'); B = label(B.resize(A.size), '改后（缩略图重拍）')
        grid([A, B], 2, f'cmp_主题卡_{dev}.jpg')
# 底座：球脚 + 接触暗部（同一主题改前 / 改后的局部放大）
pairs = []
for pid in ('hearth', 'snowmen'):
    a, b = os.path.join(D, f'ao0_desk_{pid}.jpg'), os.path.join(D, f'after_desk_{pid}.jpg')
    if os.path.exists(a) and os.path.exists(b):
        for im, word in ((a, '改前'), (b, '改后')):
            I = Image.open(im).convert('RGB').crop((420, 330, 1020, 720)); pairs.append(label(I, f'{word} {OLDN[pid]}：接触暗部 0.9→1.45（窄退晕）、球脚放大'))
if pairs: grid(pairs, 2, 'cmp_底座_脚与接触暗部.jpg')
for dev in ('desk', 'phone'):
    names = ['1a_刷雪_抬手0.25秒', '1b_刷雪_3秒后', '2a_小住客落地_0.7秒', '2b_小鸟落地_0.7秒', '2c_小松鼠落地_0.7秒', '3a_换礼盒款_扫光中']
    fs = [os.path.join(D, f'b3_{dev}_{n}.jpg') for n in names]
    if not all(os.path.exists(f) for f in fs): continue
    ims = []
    for f, n in zip(fs, names):
        im = Image.open(f).convert('RGB')
        if not n.startswith('1'):
            W, H = im.size; im = im.crop((int(W * 0.2), int(H * 0.25), int(W * 0.8), int(H * 0.85))) if dev == 'desk' else im.crop((0, int(H * 0.15), W, int(H * 0.6)))
        ims.append(label(im.resize((640, int(640 * im.height / im.width))), n.split('_', 1)[1], 22))
    h = max(i.height for i in ims); ims = [i.resize((640, h)) for i in ims]
    grid(ims, 2, f'cmp_B3_{dev}.jpg')
