# p28 成片 v4 配乐（60 秒）：钟声颂主线（盒子自己的八音盒音色）+ 第 11 镜另外三只盒子各自的一小句（各自的歌、各自盒子的真实声音）
#   + 程序合成音效（sfx.py）。事件时刻读 _f60/segments.json。python -I src/v2/shots/p28-film/mix60.py → docs/宣传短片/成片/配乐_60s.wav
import os, sys, json, wave, csv, subprocess, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
import sfx

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../..'))
A = os.path.join(ROOT, 'docs', '宣传短片', '分镜', '_audio')
OUT = os.path.join(ROOT, 'docs', '宣传短片', '成片')
SEG = json.load(open(os.path.join(OUT, '_f60', 'segments.json'), encoding='utf-8'))
SR = 44100; DUR = 60.0; N = int(DUR * SR)
S = lambda t: int(round(t * SR))
rng = np.random.default_rng(11)

def load(name):
    with wave.open(os.path.join(A, name + '.wav'), 'rb') as w:
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    return x.reshape(-1, 2)
def meta(name): return json.load(open(os.path.join(A, name + '.json'), encoding='utf-8'))['song']
def notes(name):
    with open(os.path.join(A, name + '.notes.csv'), encoding='utf-8') as f: return [dict(r) for r in csv.DictReader(f)]
def lp(x, f): return sosfilt(butter(2, f, 'low', fs=SR, output='sos'), x, axis=0).astype(np.float32)
def fade(x, fi=0.01, fo=0.01):
    x = x.copy(); n = len(x); a, b = min(n, S(fi)), min(n, S(fo))
    if a: x[:a] *= np.linspace(0, 1, a)[:, None]
    if b: x[n - b:] *= np.linspace(1, 0, b)[:, None]
    return x
mus = np.zeros((N, 2), np.float32); fxb = np.zeros((N, 2), np.float32)
def put(buf, t, x, g=1.0):
    if x.ndim == 1: x = np.stack([x, x], 1)
    i = S(t); j = min(N, i + len(x))
    if j > i: buf[i:j] += x[:j - i] * g
def pan(m, p): l, r = np.sqrt(0.5 * (1 - p)), np.sqrt(0.5 * (1 + p)); return np.stack([m * l, m * r], 1).astype(np.float32)
def seg(src, a, b): return src[S(a):S(b)]

full, slow = load('full'), load('slow')
st = {k: load(k) for k in ('s_mel', 's_mb', 's_mbf', 's_mbfg')}
mf = meta('full'); B = mf['boundsSec']; LAP2, LAP3, LAP4 = B[2], B[3], B[4]; UNIT = (LAP4 - LAP3) / 32; BAR = 2 * UNIT
mel = [float(r['time_s']) for r in notes('full') if r['role'] == 'mel']
db = lambda t: min(mel, key=lambda x: abs(x - t))
first = [float(r['time_s']) for r in notes('full') if r['role'] in ('intro', 'mel')][0]
intro = [float(r['time_s']) for r in notes('full') if r['role'] == 'intro']
grain = lambda t, d=0.5, fo=0.3: fade(seg(full, t - 0.005, t + d), 0.002, fo)

# ———— 1（0–3）：安静的单音 → 蜡封「啪」
put(mus, 0.12, fade(seg(full, first - 0.01, first + 1.6), 0.003, 0.9), 0.7)
put(mus, 1.55, grain(intro[3], 1.2, 0.8), 0.45)
put(fxb, SEG['S01']['tap'] + 0.02, pan(sfx.wax_crack(1.0), 0))
# ———— 2（3–6）：最满的两小节，淡出成一个音
k2 = db(LAP3 + 8 * BAR); peak = seg(full, k2, k2 + 2 * BAR)
put(mus, 3.0, fade(peak, 0.02, 0.5))
put(mus, 4.75, fade(seg(full, first - 0.01, first + 1.6), 0.003, 1.1), 0.62)
# ———— 3（6–11）：界面一览：翻页签 = 轻纸声；八音盒一个音一个音地点
for j, t in enumerate(SEG['S03']['taps']):
    put(fxb, t, pan(sfx.paper(0.18, 0.55), 0.25)); put(mus, t + 0.05, grain(intro[j % len(intro)], 0.55, 0.35), 0.5)
# ———— 4（11–15.5）：刷地：每遍一段有质感的刷子声；第一个声部进来
P = SEG['S04']['pass']
for kname, kind, p in (('grass', 'snow', -0.3), ('snow', 'snow', 0.25), ('water', 'water', -0.1), ('path', 'snow', 0.2)):
    a, b = P[kname]; put(fxb, a - 0.02, pan(sfx.brush(b - a + 0.15, kind, 1.0), p))
    if kname != 'grass': put(fxb, a - 0.12, pan(sfx.ratchet(0.2), 0.3))
# ———— 4–6（11.4–25）：曲子按同一条时间线对齐，一个声部一个声部叠上去；第 6 镜全曲
L = [t for _, t, _ in SEG['S05']['landed']]
FIRST = 11.4
SONG0 = db(LAP2) - FIRST
sm = lambda t: SONG0 + t
lay = [(FIRST, 's_mel'), (L[0], 's_mb'), (L[1], 's_mbf'), (L[2], 's_mbfg'), (L[3], 'full')]
END2 = 25.05
for i, (t0, name) in enumerate(lay):
    t1 = lay[i + 1][0] if i + 1 < len(lay) else END2
    src = full if name == 'full' else st[name]
    x = fade(seg(src, sm(t0) - 0.03, sm(t1) + 0.03), 0.6 if i == 0 else 0.03, 0.03)
    if i == 0: x = x * np.linspace(0.5, 0.85, len(x))[:, None]
    put(mus, t0 - 0.03, x)
# 摆件落下：零碎几件一串轻响，主角四件各一声
for j in range(10): put(fxb, 15.58 + j * 0.06, pan(sfx.thud(0.22, 230 + 20 * (j % 4)), [-0.4, 0.3, -0.1, 0.4][j % 4]))
for j, t in enumerate(L): put(fxb, t, pan(sfx.thud(0.8, 180 + 20 * j), [-0.2, 0.25, 0.05, -0.15][j]))
# 第 6 镜：被弹到的那件响一声（八音盒单音），和画面一一对上
for j, (_, t) in enumerate(sorted(SEG['S06']['hits'], key=lambda h: h[1])): put(mus, t, grain(intro[[0, 1, 3, 2, 0][j % 5]], 0.45, 0.28), 0.6)
# ———— 7（25–28）：收一口气，8 声咔哒卡拍，全曲（第 3 圈）进来
tail = seg(full, sm(END2), sm(END2) + 0.9) * np.linspace(1, 0, S(0.9))[:, None] ** 2
put(mus, END2, tail, 0.85)
w = SEG['S07']['wind']
for j in range(8): put(fxb, w + j * 0.15, pan(sfx.ratchet(0.7 + 0.04 * j), 0.35))
ENTER = w + 1.25
F3 = db(LAP3) - ENTER
# ———— 8–9（28–38）：奇观，全曲最满（第 3 圈）；星挂上一点亮闪、礼物拆开
put(mus, ENTER, fade(seg(full, F3 + ENTER, F3 + 38.4), 0.01, 0.4))
put(fxb, SEG['S08']['star'], sfx.gift_open(0.35)[:S(0.8)])
if SEG['S09'].get('openedAt'): put(fxb, SEG['S09']['openedAt'], pan(sfx.gift_open(0.9), 0.1))
# ———— 10（38–42.5）：雪聚的细碎铃音；曲子收到第 4 圈「只剩钟声」，轻下来，准备交给四只盒子
p4 = db(LAP4)
x = fade(seg(full, p4, p4 + 4.7), 0.4, 0.8) * np.linspace(0.85, 0.5, S(4.7))[:, None]
put(mus, 38.0, x)
put(fxb, 38.25, pan(sfx.gift_open(0.55), -0.2)); put(fxb, 39.1, pan(sfx.gift_open(0.35), 0.2))
# ———— 11（42.5–47）：四只盒子四段不同的旋律依次接上（左上 钟声颂 → 炉边小夜 → 糖梅花园 → 雪原），各用各自盒子的真实声音
LIT = [0.0, 0.95, 1.9, 2.85]
def phrase(name, dur):
    m = meta(name); b = m['boundsSec']
    ns = [float(r['time_s']) for r in notes(name) if r['role'] in ('mel', 'motif', 'prop')]
    t0 = min([x for x in ns if x >= b[2] + 0.3] or [b[2]])
    return fade(load(name)[S(t0 - 0.02):S(t0 - 0.02 + dur)], 0.02, 0.35)
put(mus, 42.5 + LIT[0], fade(seg(full, db(LAP2 + 2 * BAR), db(LAP2 + 2 * BAR) + 1.2), 0.02, 0.35), 0.85)
for i, name in enumerate(('p_hearth', 'p_garden', 'p_snowmen')):
    d = 1.25 if i < 2 else 1.85
    put(mus, 42.5 + LIT[i + 1], phrase(name, d), 0.85)
# ———— 12（47–51）：信纸、折、封口、滴蜡 —— 铜印压下那一刻音乐骤停，只剩炉火
s12 = SEG['S12']; mk = s12['marks']; PRESS = s12['press']
p4b = db(LAP4 + 6 * BAR)
put(mus, 47.0, fade(seg(full, p4b, p4b + (PRESS - 47.0)), 0.5, 0.004), 0.6)
put(fxb, mk['envelope'] - 0.35, pan(sfx.paper(0.45, 0.9), -0.1)); put(fxb, mk.get('tucked', mk['envelope'] + 0.4) - 0.2, pan(sfx.paper(0.35, 0.8), 0.1))
put(fxb, mk['flap'], pan(sfx.thud(0.35, 260), 0)); put(fxb, mk['wax'], pan(sfx.thud(0.25, 520), 0))
put(fxb, PRESS, pan(sfx.press(1.0), 0))
mus[S(PRESS):] = 0
put(fxb, PRESS + 0.02, pan(sfx.fire(3.2, 1.0), 0.12))
# ———— 13（51–57）：同一只信封打开（轻一点的蜡裂、纸声）→ 更慢、更轻地重新弹起，渐慢；末音的延音铺到片尾
put(fxb, SEG['S13a']['tap'] + 0.02, pan(sfx.wax_crack(0.55), 0)); put(fxb, SEG['S13a']['tap'] + 0.3, pan(sfx.paper(0.5, 0.6), -0.15))
last = max(float(r['time_s']) for r in notes('slow'))
R_IN, LAND = 52.2, 57.55
s0 = last - (LAND - R_IN)
rec = seg(slow, s0, s0 + (DUR - R_IN))
ir_n = S(3.4); ir = rng.standard_normal((ir_n, 2)).astype(np.float32) * np.exp(-np.arange(ir_n) / (0.8 * SR))[:, None]
ir = lp(ir, 3200) * 0.035
wet = np.stack([fftconvolve(rec[:, c], ir[:, c])[:len(rec)] for c in range(2)], 1).astype(np.float32)
kk = np.clip((np.arange(len(rec)) / SR - (LAND - R_IN - 0.6)) / 1.0, 0, 1)[:, None]
rec = lp(rec + wet * (0.12 + 0.55 * kk), 5200) * 0.6
put(mus, R_IN, fade(rec, 0.5, 1.2))
# ———— 总线
out = mus + fxb * 0.9
pk = np.max(np.abs(out)); g = min(1.0, 0.9 / pk)
out = np.tanh(out * g * 1.05) / np.tanh(1.05) * 0.94
out[-S(0.4):] *= np.linspace(1, 0, S(0.4))[:, None]
with wave.open(os.path.join(OUT, '配乐_60s.wav'), 'wb') as wv:
    wv.setnchannels(2); wv.setsampwidth(2); wv.setframerate(SR); wv.writeframes((np.clip(out, -1, 1) * 32767).astype('<i2').tobytes())
print(json.dumps({'press': PRESS, 'enter': ENTER, 'landed': L, 'peak': float(pk)}))
