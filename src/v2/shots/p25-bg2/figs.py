# [bg2·12-09] 拼图：选定_电脑.jpg / 选定_手机.jpg / 缩略图示意.jpg（读 docs/背景二轮/shots/ 里 cand.mjs、tabshot.mjs 的截图）
#   python -I src/v2/shots/p25-bg2/figs.py [desk] [phone] [thumb]
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
ROOT = Path(__file__).resolve().parents[4]
D = ROOT / 'docs/背景二轮'; SH = D / 'shots'
F = lambda n: ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', n)
SEL = [('warm', 'warm_b', '炉边'), ('town', 'town_a', '小镇'), ('table', 'table_a', '工坊'), ('window', 'window_a', '窗台'), ('snowfield', 'snowfield_b', '雪原'), ('studio', 'studio_a', '素净')]
BG = (24, 30, 30); INK = (240, 232, 214); SUB = (170, 176, 170)
what = sys.argv[1:] or ['desk', 'phone', 'thumb']

def tag(d, xy, t, n=30):
    x, y = xy; b = d.textbbox((x, y), t, font=F(n)); d.rectangle((b[0] - 10, b[1] - 6, b[2] + 10, b[3] + 6), fill=(18, 44, 40)); d.text((x, y), t, font=F(n), fill=INK)

if 'desk' in what:
    w, h, gap, top = 720, 450, 12, 70
    c = Image.new('RGB', (w * 2 + gap * 3, top + len(SEL) * (h + gap) + gap), BG); d = ImageDraw.Draw(c)
    d.text((gap, 16), '选定横版 · 电脑 1440×900（左：做礼物全景，右：收礼首屏）· 运行时换图，盒子是真实 3D', font=F(26), fill=INK)
    for i, (slot, n, lb) in enumerate(SEL):
        y = top + i * (h + gap)
        for j, k in enumerate(('make', 'recv')):
            c.paste(Image.open(SH / f'desk_{n}_{k}.jpg').convert('RGB').resize((w, h), Image.LANCZOS), (gap + j * (w + gap), y))
        tag(d, (gap + 14, y + 12), f'{lb}  {slot} ← {n}')
    c.save(D / '选定_电脑.jpg', quality=88); print('选定_电脑.jpg', c.size)

if 'phone' in what:
    w, h, gap, top, left = 300, 649, 10, 70, 170
    c = Image.new('RGB', (left + 3 * (w + gap) + gap, top + len(SEL) * (h + gap) + gap), BG); d = ImageDraw.Draw(c)
    d.text((gap, 16), '竖版重画 · 手机 390×844（做礼物 / 凑近 / 收礼首屏）', font=F(26), fill=INK)
    for i, (slot, n, lb) in enumerate(SEL):
        y = top + i * (h + gap)
        d.text((gap + 6, y + 10), lb, font=F(40), fill=INK); d.text((gap + 6, y + 64), f'{slot}\n{n}_v2', font=F(20), fill=SUB)
        for j, k in enumerate(('make', 'near', 'recv')):
            f = SH / f'phone_{n}_v2_{k}.jpg'
            if f.exists(): c.paste(Image.open(f).convert('RGB').resize((w, h), Image.LANCZOS), (left + j * (w + gap), y))
    c.save(D / '选定_手机.jpg', quality=88); print('选定_手机.jpg', c.size)

if 'thumb' in what:
    # 上：现状和新卡的真实页签截图；下：六张新缩略图原尺寸放大 2 倍并排
    a = Image.open(SH / 'tab_desk_old.jpg').convert('RGB'); b = Image.open(SH / 'tab_desk_new.jpg').convert('RGB')
    th = [Image.open(ROOT / f'assets-src/bg2/thumb/bg_{s}.webp').convert('RGB').resize((320, 384), Image.LANCZOS) for s, _, _ in SEL]
    gap = 16; W = max(a.width, 6 * 320 + 7 * gap)
    H = 60 + a.height + 50 + b.height + 60 + 384 + 50
    c = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(c)
    y = 14; d.text((gap, y), '现状：六张都是同一间深绿墙的书桌，只截到窗角', font=F(26), fill=INK); y += 46
    c.paste(a, (gap, y)); y += a.height + 10
    d.text((gap, y), '新：整张背景缩小（中间约 87% 宽）+ 中间一个小八音盒剪影；「桌角」改名「工坊」', font=F(26), fill=INK); y += 40
    c.paste(b, (gap, y)); y += b.height + 14
    d.text((gap, y), '新缩略图原图（160×192，这里放大 2 倍；下面约 38% 在卡片上被名字条盖住）', font=F(22), fill=SUB); y += 40
    for i, im in enumerate(th): c.paste(im, (gap + i * (320 + gap), y))
    c = c.crop((0, 0, W, y + 384 + gap))
    c.save(D / '缩略图示意.jpg', quality=90); print('缩略图示意.jpg', c.size)

if 'merge' in what:
    # 接入前后（merge.mjs --tag=before|after 的真实代码路径截图）：每槽一行：改前做礼物 | 改后做礼物 | 改前收礼首屏 | 改后收礼首屏 | 改后听歌近景
    J = D / '接入'
    NAMES = {'warm': '炉边', 'town': '小镇', 'table': '工坊', 'window': '窗台', 'snowfield': '雪原', 'studio': '素净'}
    COLS = [('before', 'make', '改前 做礼物'), ('after', 'make', '改后 做礼物'), ('before', 'recv', '改前 收礼首屏'), ('after', 'recv', '改后 收礼首屏'), ('after', 'listen', '改后 听歌近景')]
    for dev, (w, h) in (('desk', (480, 300)), ('phone', (240, 519))):
        gap, top, left = 8, 90, 110
        c = Image.new('RGB', (left + len(COLS) * (w + gap), top + 6 * (h + gap)), BG); d = ImageDraw.Draw(c)
        d.text((gap, 10), f'背景二轮接入 · {"电脑 1440×900" if dev == "desk" else "手机 390×844"} · 真实代码路径（不是运行时换图）', font=F(24), fill=INK)
        for j, (_, _, t) in enumerate(COLS): d.text((left + j * (w + gap) + 4, 54), t, font=F(20), fill=SUB)
        for i, (slot, _, _) in enumerate(SEL):
            y = top + i * (h + gap)
            d.text((gap, y + 6), NAMES[slot], font=F(32), fill=INK); d.text((gap, y + 50), slot, font=F(18), fill=SUB)
            for j, (tg, k, _) in enumerate(COLS):
                f = J / tg / f'{dev}_{slot}_{k}.jpg'
                if f.exists(): c.paste(Image.open(f).convert('RGB').resize((w, h), Image.LANCZOS), (left + j * (w + gap), y))
        c.save(J / f'对比_{"电脑" if dev == "desk" else "手机"}.jpg', quality=86); print('对比', dev, c.size)
    ims = [(t, Image.open(J / tg / f'{dv}_tab.jpg').convert('RGB')) for t, tg, dv in (('电脑 改前', 'before', 'desk'), ('电脑 改后', 'after', 'desk'), ('手机 改前', 'before', 'phone'), ('手机 改后', 'after', 'phone'))]
    ims = [(t, im.resize((900, round(900 * im.height / im.width)), Image.LANCZOS) if im.width > 900 else im) for t, im in ims]
    Wd = max(im.width for _, im in ims) + 32; Ht = sum(im.height + 50 for _, im in ims) + 16
    c = Image.new('RGB', (Wd, Ht), BG); d = ImageDraw.Draw(c); y = 10
    for t, im in ims: d.text((16, y), t, font=F(24), fill=INK); y += 38; c.paste(im, (16, y)); y += im.height + 12
    c.save(J / '页签.jpg', quality=90); print('页签', c.size)
