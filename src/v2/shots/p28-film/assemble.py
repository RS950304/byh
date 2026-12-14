# p28 成片：把各段的帧按时间线接起来，配上 配乐.wav，编码 H.264 high / yuv420p / CRF 18 + AAC 192k + faststart；
#   另出封面（K1 第一帧）和逐秒总览。python -I src/v2/shots/p28-film/assemble.py [--draft]
import os, sys, json, glob, shutil, subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../..'))
OUT = os.path.join(ROOT, 'docs', '宣传短片', '成片'); FR = os.path.join(OUT, '_frames')
SEG = json.load(open(os.path.join(FR, 'segments.json'), encoding='utf-8'))
ORDER = ['K1', 'K2', 'K3', 'B1', 'B2', 'B3', 'W1a', 'W1b', 'W2', 'P1', 'S1', 'R1a', 'R1b', 'R1c', 'R2']
draft = '--draft' in sys.argv
GRADE = {'K2', 'W1a', 'W1b'}
from PIL import ImageFilter
def gold(im):
    """平安夜几镜的调色：中间调压一点、随亮度往暖金偏（越亮越暖），亮处（灯、星、金粉）加一层暖色泛光（屏幕叠加）。只调颜色、不改画面内容"""
    a = np.asarray(im).astype(np.float32) / 255
    lum = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    base = a ** 1.1
    w = np.clip((lum - 0.06) / 0.38, 0, 1)[..., None]
    tone = lum[..., None] ** 1.05 * np.array([1.22, 0.96, 0.6], np.float32)   # 同亮度的暖金
    m = 0.72 * w
    warm = np.clip(base * (1 - m) + tone * m, 0, 1)
    br = (np.clip((lum - 0.68) / 0.32, 0, 1) ** 1.4)[..., None] * a
    small = Image.fromarray((br * 255).astype(np.uint8)).resize((270, 480), Image.BILINEAR)
    g1 = np.asarray(small.filter(ImageFilter.GaussianBlur(3)).resize(im.size, Image.BILINEAR)).astype(np.float32) / 255
    g2 = np.asarray(small.filter(ImageFilter.GaussianBlur(11)).resize(im.size, Image.BILINEAR)).astype(np.float32) / 255
    glow = np.clip((g1 * 0.7 + g2 * 0.8) * np.array([1.0, 0.76, 0.4], np.float32) * 1.1, 0, 1)
    out = 1 - (1 - warm) * (1 - glow)
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8))
seq = os.path.join(FR, '_seq'); shutil.rmtree(seq, ignore_errors=True); os.makedirs(seq)
k = 0; fps = None; marks = []
for name in ORDER:
    s = SEG[name]; fs = sorted(glob.glob(os.path.join(FR, name, '*.jpg')))
    assert len(fs) >= s['n'], (name, len(fs), s['n']); fs = fs[:s['n']]   # 段重拍变短时目录里可能留着旧的尾帧
    f = round(s['n'] / (s['t1'] - s['t0'])); fps = fps or f
    assert f == fps, (name, f, fps)
    marks.append((name, s['t0'], k))
    zl = s.get('zoom')
    for j, p in enumerate(fs):
        dst = os.path.join(seq, f'{k:05d}.jpg')
        im = None
        if zl:   # 信封两镜：按拍片时记下的每帧 zoom / 中心裁切（高像素比截图，裁下来不用放大）
            im = Image.open(p).convert('RGB'); Wb, Hb = im.size; z, cx, cy = zl[j]
            wc, hc = Wb / z, Hb / z
            x0 = min(max(cx - wc / 2, 0), Wb - wc); y0 = min(max(cy - hc / 2, 0), Hb - hc)
            im = im.resize((1080, 1920), Image.LANCZOS, box=(x0, y0, x0 + wc, y0 + hc))
        if name in GRADE:
            im = gold(im if im is not None else Image.open(p).convert('RGB'))
        if im is None:
            im0 = Image.open(p)
            if im0.size != (1080, 1920): im = im0.convert('RGB').resize((1080, 1920), Image.LANCZOS)
        if im is not None: im.save(dst, quality=95)
        else:
            try: os.link(p, dst)
            except OSError: shutil.copyfile(p, dst)
        k += 1
print('frames', k, 'fps', fps, 'sec', k / fps)
name = '拧给你听_40s_草稿.mp4' if draft else '拧给你听_40s.mp4'
mp4 = os.path.join(OUT, name)
audio = os.path.join(OUT, '配乐.wav')
cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(fps), '-i', os.path.join(seq, '%05d.jpg')]
if os.path.exists(audio): cmd += ['-i', audio]
cmd += ['-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-crf', '24' if draft else '18', '-preset', 'veryfast' if draft else 'slow',
        '-vf', ('scale=540:960' if draft else 'scale=1080:1920') + ':in_range=pc:out_range=tv,format=yuv420p', '-color_range', 'tv', '-r', str(fps)]
if os.path.exists(audio): cmd += ['-c:a', 'aac', '-b:a', '192k', '-shortest']
cmd += ['-movflags', '+faststart', mp4]
subprocess.run(cmd, check=True)
if not draft:
    Image.open(os.path.join(seq, '00000.jpg')).convert('RGB').save(os.path.join(OUT, '封面.jpg'), quality=95)
# 逐秒总览：每秒取一帧（t = k + 0.5），标上秒数和镜号
FONT = 'C:/Windows/Fonts/NotoSerifSC-VF.ttf'
def font(sz):
    f = ImageFont.truetype(FONT, sz)
    try: f.set_variation_by_axes([600])
    except Exception: pass
    return f
w, h, cols = 216, 384, 10; lab = 30
sheet = Image.new('RGB', (cols * w, 4 * (h + lab)), (12, 16, 20)); d = ImageDraw.Draw(sheet)
for sec in range(40):
    fi = min(k - 1, int((sec + 0.5) * fps)); seg = [m for m in marks if m[2] <= fi][-1][0]
    im = Image.open(os.path.join(seq, f'{fi:05d}.jpg')).resize((w, h))
    x, y = (sec % cols) * w, (sec // cols) * (h + lab)
    sheet.paste(im, (x, y + lab)); d.text((x + 6, y + 4), f'{sec + 0.5:.1f}s  {seg}', font=font(17), fill=(242, 215, 154))
sheet.save(os.path.join(OUT, '逐秒_草稿.jpg' if draft else '逐秒.jpg'), quality=88)
print(mp4)
