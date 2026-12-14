# p28 拍片：从 _raw 里挑定代表帧、拼 W2 三联、出分镜总览。python -I src/v2/shots/p28-film/compose.py
import os, shutil, json
from PIL import Image, ImageDraw, ImageFont, ImageFilter
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../..'))
OUT = os.path.join(ROOT, 'docs', '宣传短片', '分镜'); RAW = os.path.join(OUT, '_raw')
SHOTS = [('K1', '0.0–1.2'), ('K2', '1.2–3.0'), ('K3', '3.0–4.5'), ('B1', '4.5–7.5'), ('B2', '7.5–12.5'), ('B3', '12.5–14.5'),
         ('W1', '14.5–19.5'), ('W2', '19.5–22.0'), ('P1', '22.0–26.0'), ('S1', '26.0–30.5'), ('R1', '30.5–37.0'), ('R2', '37.0–40.0')]
DESC = {'K1': '收礼信封 · 指尖点蜡封', 'K2': '平安夜峰值 · 第 3 圈', 'K3': '倒放落到空罩 · 霜字', 'B1': '托盘拿起小松 · 按进罩子',
        'B2': '摆哪唱哪 · 金铃落光 + 音符', 'B3': '钥匙特写 · 拧一下', 'W1': '星挂树顶 · 礼物自己拆开', 'W2': '背景三换 · 炉边/小镇/窗台',
        'P1': '人格落定 · 佳音领唱人', 'S1': '压印 · 蜡封「树」', 'R1': '守盒人 · 同一位小指挥', 'R2': '片尾卡'}
fin = lambda sid: os.path.join(OUT, f'{[s for s, _ in SHOTS].index(sid) + 1:02d}_{sid}.jpg')
PICK = {'K2': 'K2p_10.jpg', 'W1': 'W1_A_02.jpg', 'P1': 'P1_card_settled.jpg', 'S1': 'S1_17_3734.jpg', 'R1': 'R1_guard.jpg'}
for sid, f in PICK.items():
    im = Image.open(os.path.join(RAW, f)).convert('RGB'); assert im.size == (1080, 1920), (f, im.size)
    im.save(fin(sid), quality=93)
# W2 三联：同一机位、同一转角的三张，竖切三条，接缝一道细金线
ims = [Image.open(os.path.join(RAW, f'W2_{k}.jpg')).convert('RGB') for k in ('warm', 'town', 'window')]
W, H = 1080, 1920
out = Image.new('RGB', (W, H))
cuts = [0, 360, 720, 1080]
for i, im in enumerate(ims):
    out.paste(im.crop((cuts[i], 0, cuts[i + 1], H)), (cuts[i], 0))
d = ImageDraw.Draw(out)
for x in cuts[1:3]:
    glow = Image.new('RGBA', (W, H), (0, 0, 0, 0)); g = ImageDraw.Draw(glow)
    g.line([(x, 0), (x, H)], fill=(242, 215, 154, 150), width=8)
    glow = glow.filter(ImageFilter.GaussianBlur(5))
    out = Image.alpha_composite(out.convert('RGBA'), glow).convert('RGB'); d = ImageDraw.Draw(out)
    d.line([(x, 0), (x, H)], fill=(242, 215, 154), width=2)
out.save(fin('W2'), quality=93)
# 分镜总览：4 × 3，每格 镜号 + 时间段
FONT = 'C:/Windows/Fonts/NotoSerifSC-VF.ttf'
def font(sz, wght=600):
    f = ImageFont.truetype(FONT, sz)
    try: f.set_variation_by_axes([wght])
    except Exception: pass
    return f
tw, th = 360, 640; pad = 28; lab = 74; cols = 4; rows = 3; head = 120
sheet = Image.new('RGB', (pad + cols * (tw + pad), head + rows * (th + lab + pad) + pad), (14, 20, 24))
d = ImageDraw.Draw(sheet)
d.text((pad, 34), '拧给你听 · 40 秒竖屏短片 · 12 镜静帧分镜（方案 v3）', font=font(38, 700), fill=(242, 215, 154))
d.text((pad, 84), '1080×1920 真页面截取 · 霜字 / 音符 / 指尖光点 / 片尾卡为合成层', font=font(20, 500), fill=(184, 201, 192))
for i, (sid, t) in enumerate(SHOTS):
    c, r = i % cols, i // cols
    x, y = pad + c * (tw + pad), head + r * (th + lab + pad)
    im = Image.open(fin(sid)).convert('RGB').resize((tw, th), Image.LANCZOS)
    sheet.paste(im, (x, y))
    d.rectangle([x - 1, y - 1, x + tw, y + th], outline=(70, 86, 80))
    d.text((x, y + th + 10), sid, font=font(30, 700), fill=(242, 215, 154))
    d.text((x + 62, y + th + 16), f'{t} s', font=font(22, 600), fill=(237, 244, 237))
    d.text((x, y + th + 46), DESC[sid], font=font(19, 500), fill=(184, 201, 192))
sheet.save(os.path.join(OUT, '分镜总览.jpg'), quality=90)
print('ok', sheet.size)
