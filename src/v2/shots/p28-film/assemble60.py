# p28 成片 v4（60 秒）：各镜帧按时间线接起来（信封 / 信纸按每帧 zoom 裁切、平安夜几镜调成暖金、第 11 镜四宫格拼格 + 横跨四格的霜字、
#   第 13 镜信封 → 桌上的盒子用一下暖白的光过渡），配上 配乐_60s.wav 编码。另出 封面_60s.jpg、逐秒_60s.jpg。
#   python -I src/v2/shots/p28-film/assemble60.py [--draft]
import os, sys, json, glob, shutil, subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../..'))
OUT = os.path.join(ROOT, 'docs', '宣传短片', '成片'); FR = os.path.join(OUT, '_f60')
SEG = json.load(open(os.path.join(FR, 'segments.json'), encoding='utf-8'))
ORDER = ['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S12', 'S13a', 'S13b', 'S14']
draft = '--draft' in sys.argv
GRADE = {'S02': (0.72, 0.06), 'S08': (0.55, 0.14), 'S09': (0.55, 0.14)}   # 段 → (暖金混合强度, 从多亮开始变暖：越高暗部越不受影响)

def gold(im, mk=0.72, lo=0.06):
    a = np.asarray(im).astype(np.float32) / 255
    lum = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    base = a ** 1.08
    w = np.clip((lum - lo) / 0.4, 0, 1)[..., None]
    tone = lum[..., None] ** 1.05 * np.array([1.22, 0.96, 0.6], np.float32)
    m = mk * w
    warm = np.clip(base * (1 - m) + tone * m, 0, 1)
    br = (np.clip((lum - 0.68) / 0.32, 0, 1) ** 1.4)[..., None] * a
    small = Image.fromarray((br * 255).astype(np.uint8)).resize((270, 480), Image.BILINEAR)
    g1 = np.asarray(small.filter(ImageFilter.GaussianBlur(3)).resize(im.size, Image.BILINEAR)).astype(np.float32) / 255
    g2 = np.asarray(small.filter(ImageFilter.GaussianBlur(11)).resize(im.size, Image.BILINEAR)).astype(np.float32) / 255
    glow = np.clip((g1 * 0.7 + g2 * 0.8) * np.array([1.0, 0.76, 0.4], np.float32) * 1.1, 0, 1)
    out = 1 - (1 - warm) * (1 - glow)
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8))

def zoomed(p, z, cx, cy):
    im = Image.open(p).convert('RGB'); Wb, Hb = im.size
    wc, hc = Wb / z, Hb / z
    x0 = min(max(cx - wc / 2, 0), Wb - wc); y0 = min(max(cy - hc / 2, 0), Hb - hc)
    return im.resize((1080, 1920), Image.LANCZOS, box=(x0, y0, x0 + wc, y0 + hc))

def blend(im, col, k):
    a = np.asarray(im).astype(np.float32); c = np.array(col, np.float32)
    return Image.fromarray(np.clip(a * (1 - k) + c * k, 0, 255).astype(np.uint8))

seq = os.path.join(FR, '_seq'); shutil.rmtree(seq, ignore_errors=True); os.makedirs(seq)
k = 0; fps = None; marks = []
frost = Image.open(os.path.join(FR, 'S11_frost.png')).convert('RGBA') if os.path.exists(os.path.join(FR, 'S11_frost.png')) else None
for name in ORDER:
    if name == 'S11':
        cells = [sorted(glob.glob(os.path.join(FR, c, '*.jpg'))) for c in ('S11a', 'S11b', 'S11c', 'S11d')]
        s = SEG['S11a']; n = s['n']
        f = round(n / (s['t1'] - s['t0'])); fps = fps or f
        marks.append((name, s['t0'], k))
        LIT = [0.0, 0.95, 1.9, 2.85]
        for j in range(n):
            t = j / fps
            out = Image.new('RGB', (1080, 1920), (8, 10, 12))
            for ci, fl in enumerate(cells):
                im = Image.open(fl[min(j, len(fl) - 1)]).convert('RGB').resize((540, 960), Image.LANCZOS)
                lit = min(1.0, max(0.0, (t - LIT[ci]) / 0.4)); lit = lit * lit * (3 - 2 * lit)
                im = Image.fromarray((np.asarray(im).astype(np.float32) * (0.1 + 0.9 * lit)).astype(np.uint8))
                out.paste(im, ((ci % 2) * 540, (ci // 2) * 960))
            d = ImageDraw.Draw(out)
            d.line([(540, 0), (540, 1920)], fill=(120, 100, 60), width=3); d.line([(0, 960), (1080, 960)], fill=(120, 100, 60), width=3)
            if frost is not None:   # 横跨四格的霜字：一条起雾的玻璃带 + 字（0.5 s 淡入，停到镜尾）
                a = min(1.0, max(0.0, (t - 0.45) / 0.45))
                if a > 0:
                    band = out.crop((0, 760, 1080, 1160)).filter(ImageFilter.GaussianBlur(14))
                    band = Image.fromarray(np.clip(np.asarray(band).astype(np.float32) * 1.15 + 30, 0, 255).astype(np.uint8))
                    mask = Image.new('L', (1080, 400), 0); md = ImageDraw.Draw(mask)
                    for r in range(40): md.rectangle([0, r * 5 // 2, 1080, 400 - r * 5 // 2], fill=int(255 * a * (r + 1) / 40))
                    out.paste(band, (0, 760), mask.filter(ImageFilter.GaussianBlur(20)))
                    fr = frost.copy(); al = np.asarray(fr.split()[3]).astype(np.float32) * a
                    fr.putalpha(Image.fromarray(al.astype(np.uint8)))
                    out.paste(fr, (0, 0), fr)
            out.save(os.path.join(seq, f'{k:05d}.jpg'), quality=95); k += 1
        continue
    s = SEG[name]; fs = sorted(glob.glob(os.path.join(FR, name, '*.jpg')))
    assert len(fs) >= s['n'], (name, len(fs), s['n']); fs = fs[:s['n']]
    f = round(s['n'] / (s['t1'] - s['t0'])); fps = fps or f
    assert f == fps, (name, f, fps)
    marks.append((name, s['t0'], k))
    zl = s.get('zoom')
    for j, p in enumerate(fs):
        im = zoomed(p, *zl[j]) if zl else None
        if name in GRADE: im = gold(im if im is not None else Image.open(p).convert('RGB'), *GRADE[name])
        if im is None:
            im0 = Image.open(p)
            if im0.size != (1080, 1920): im = im0.convert('RGB').resize((1080, 1920), Image.LANCZOS)
        # 第 13 镜：信封 → 桌上的盒子，中间一下暖白的光
        if name == 'S13a' and j >= len(fs) - 5: im = blend(im if im is not None else Image.open(p).convert('RGB'), (255, 238, 205), 0.85 * (j - (len(fs) - 5) + 1) / 5)
        if name == 'S13b' and j < 6: im = blend(im if im is not None else Image.open(p).convert('RGB'), (255, 238, 205), 0.85 * (1 - (j + 1) / 7))
        dst = os.path.join(seq, f'{k:05d}.jpg')
        if im is not None: im.save(dst, quality=95)
        else:
            try: os.link(p, dst)
            except OSError: shutil.copyfile(p, dst)
        k += 1
print('frames', k, 'fps', fps, 'sec', k / fps)
mp4 = os.path.join(OUT, '拧给你听_60s_草稿.mp4' if draft else '拧给你听_60s.mp4')
audio = os.path.join(OUT, '配乐_60s.wav')
cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(fps), '-i', os.path.join(seq, '%05d.jpg')]
if os.path.exists(audio): cmd += ['-i', audio]
cmd += ['-c:v', 'libx264', '-profile:v', 'high', '-crf', '24' if draft else '18', '-preset', 'veryfast' if draft else 'slow',
        '-vf', ('scale=540:960' if draft else 'scale=1080:1920') + ':in_range=pc:out_range=tv,format=yuv420p', '-color_range', 'tv', '-r', str(fps)]
if os.path.exists(audio): cmd += ['-c:a', 'aac', '-b:a', '192k', '-shortest']
cmd += ['-movflags', '+faststart', mp4]
subprocess.run(cmd, check=True)
if not draft: Image.open(os.path.join(seq, '00000.jpg')).convert('RGB').save(os.path.join(OUT, '封面_60s.jpg'), quality=95)
FONT = 'C:/Windows/Fonts/NotoSerifSC-VF.ttf'
def font(sz):
    f = ImageFont.truetype(FONT, sz)
    try: f.set_variation_by_axes([600])
    except Exception: pass
    return f
w, h, cols, lab = 180, 320, 10, 28
sheet = Image.new('RGB', (cols * w, 6 * (h + lab)), (12, 16, 20)); d = ImageDraw.Draw(sheet)
for sec in range(60):
    fi = min(k - 1, int((sec + 0.5) * fps)); sg = [m for m in marks if m[2] <= fi][-1][0]
    im = Image.open(os.path.join(seq, f'{fi:05d}.jpg')).resize((w, h))
    x, y = (sec % cols) * w, (sec // cols) * (h + lab)
    sheet.paste(im, (x, y + lab)); d.text((x + 5, y + 3), f'{sec + 0.5:.1f}s  {sg}', font=font(16), fill=(242, 215, 154))
sheet.save(os.path.join(OUT, '逐秒_60s_草稿.jpg' if draft else '逐秒_60s.jpg'), quality=88)
print(mp4)
