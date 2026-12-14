# p28 成片配乐：钟声颂（盒子自己的八音盒音色，_audio/ 里的离线渲染）按成片时间线拼 + 程序合成音效（sfx.py）。
#   事件时刻全部读 _frames/segments.json（拍片时记下的真实时刻），画面和声音对得上。
#   python -I src/v2/shots/p28-film/mix_film.py   → docs/宣传短片/成片/配乐.wav
import os, sys, json, wave, csv, subprocess, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # -I 不带脚本目录：sfx.py 在同目录
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
import sfx

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../..'))
A = os.path.join(ROOT, 'docs', '宣传短片', '分镜', '_audio')
OUT = os.path.join(ROOT, 'docs', '宣传短片', '成片')
SEG = json.load(open(os.path.join(OUT, '_frames', 'segments.json'), encoding='utf-8'))
SR = 44100; DUR = 40.0; N = int(DUR * SR)
S = lambda t: int(round(t * SR))
rng = np.random.default_rng(7)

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
    if i < 0: x = x[-i:]; j = min(N, len(x)); i = 0
    if j > i: buf[i:j] += x[:j - i] * g
def pan(m, p): l, r = np.sqrt(0.5 * (1 - p)), np.sqrt(0.5 * (1 + p)); return np.stack([m * l, m * r], 1).astype(np.float32)
def seg(src, a, b): return src[S(a):S(b)]
def atempo(x, k):
    """变速不变调（ffmpeg atempo）"""
    d = tempfile.mkdtemp(); fi, fo = os.path.join(d, 'i.wav'), os.path.join(d, 'o.wav')
    with wave.open(fi, 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', fi, '-filter:a', f'atempo={k}', fo], check=True)
    with wave.open(fo, 'rb') as w: y = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    return y.reshape(-1, 2)

full, slow, fast = load('full'), load('slow'), load('fast')
st = {k: load(k) for k in ('s_mel', 's_mb', 's_mbf', 's_mbfg')}
mf, ms, mfa = meta('full'), meta('slow'), meta('fast')
B = mf['boundsSec']; LAP2, LAP3, LAP4 = B[2], B[3], B[4]; UNIT = (LAP4 - LAP3) / 32; BAR = 2 * UNIT
mel = [float(r['time_s']) for r in notes('full') if r['role'] == 'mel']
db = lambda t: min(mel, key=lambda x: abs(x - t))
first = [float(r['time_s']) for r in notes('full') if r['role'] in ('intro', 'mel')][0]
intro = [float(r['time_s']) for r in notes('full') if r['role'] == 'intro']

# ———— K1：第一帧一个八音盒音；0.9 s 指尖点下去 → 蜡封裂
put(mus, 0.04, fade(seg(full, first - 0.01, first + 1.0), 0.003, 0.55), 0.8)
put(fxb, SEG['K1']['tapAt'] + 0.02, pan(sfx.wax_crack(1.0), 0.0))
# ———— K2 1.2–3.0：全曲最满的两小节（第 3 圈：众钟齐鸣）
k2 = db(LAP3 + 8 * BAR); peak = seg(full, k2, k2 + 2 * BAR)
put(mus, 1.2, fade(peak, 0.015, 0.03))
# ———— K3 3.0–4.5：同两小节倒着卷，越卷越慢越暗 → 4.3 落到一个单音
rev = peak[::-1]; n = S(1.25); rate = 1.6 - 1.15 * np.linspace(0, 1, n); pos = np.clip(np.cumsum(rate), 0, len(rev) - 2)
i0 = pos.astype(int); fr = (pos - i0)[:, None]
roll = lp((rev[i0] * (1 - fr) + rev[i0 + 1] * fr) * np.linspace(1, 0.15, n)[:, None] ** 1.2, 2600)
put(mus, 3.0, fade(roll, 0.01, 0.12), 0.95)
put(mus, 4.3, fade(seg(full, first - 0.01, first + 1.7), 0.003, 1.0), 0.6)
# ———— B1：两笔刷子（雪坡、池塘）、托盘点按，小松落下 = 第一个声部进来
b1 = SEG['B1']['EV']
# 四遍刷地：每遍一段刷子声（草 = 长而宽的扫、雪 = 细碎、池塘 = 偏低偏湿、小路 = 短）；换工具时托盘卡片一声轻的「嗒」
for k, kind, d, p, g in (('grass', 'snow', 0.95, -0.3, 1.0), ('snow', 'snow', 0.5, 0.25, 0.9), ('water', 'water', 0.32, -0.1, 1.0), ('path', 'snow', 0.22, 0.2, 0.7)):
    put(fxb, b1[k] - 0.02, pan(sfx.brush(d, kind, g), p))
for k in ('snow', 'water', 'path', 'tabD', 'card'): put(fxb, b1[k] - (0.08 if k in ('snow', 'water', 'path') else 0), pan(sfx.ratchet(0.22), 0.3))
TREE = b1['release'] + 0.05
put(fxb, TREE, pan(sfx.thud(0.9, 170), -0.1))
# ———— B2：三件落下，每件多一个声部；推近后转盘转过去，被弹到的那件响一声（八音盒单音），全曲织体
b2 = SEG['B2']; L = sorted(t for _, t in b2['landed'])
FIRST = 4.95                                           # 空盘一开刷，第一个声部（旋律）就轻轻进来
starts = [FIRST, TREE] + L                            # 旋律 → +低音（小松）→ +音型 → +伴奏 → 全曲
SONG0 = db(LAP2) - FIRST                                # 影片时刻 → 曲子时刻
sm = lambda t: SONG0 + t
lay = [(starts[0], 's_mel'), (starts[1], 's_mb'), (starts[2], 's_mbf'), (starts[3], 's_mbfg'), (starts[4], 'full')]
for k, (t0, name) in enumerate(lay):
    t1 = lay[k + 1][0] if k + 1 < len(lay) else 12.62
    src = full if name == 'full' else st[name]
    x = fade(seg(src, sm(t0) - 0.03, sm(t1) + 0.03), 0.45 if k == 0 else 0.03, 0.03)
    if k == 0: x = x * np.linspace(0.55, 0.85, len(x))[:, None]   # 第一个声部轻一点、慢慢起来
    put(mus, t0 - 0.03, x)
for k, t in enumerate(L): put(fxb, t, pan(sfx.thud(0.75, 200 + 15 * k), [-0.3, 0.3, 0.1][k % 3]))
# 被弹到：取前奏里四个单音当「这件唱的那一声」
grains = [fade(seg(full, t - 0.005, t + 0.42), 0.002, 0.25) for t in intro[:6]]
for k, (_, t) in enumerate(sorted(b2['hits'], key=lambda h: h[1])): put(mus, t, grains[[0, 1, 3, 2, 0, 1][k % 6]], 0.55)
# ———— B3：音乐收一口气，钥匙棘轮四声落在拍上，全曲第 3 圈进来
tail = seg(full, sm(12.62), sm(12.62) + 1.0) * np.linspace(1, 0, S(1.0))[:, None] ** 2
put(mus, 12.62, tail, 0.85)
w = SEG['B3']['wind']
for j in range(5): put(fxb, w + j * 0.24, pan(sfx.ratchet(0.85 + 0.05 * j), 0.35))
ENTER = w + 1.25
F3 = db(LAP3) - ENTER
put(mus, ENTER, fade(seg(full, F3 + ENTER, F3 + 23.2), 0.01, 0.05))
# ———— W1：星挂上（一点亮闪），礼物拆开（软「噗」+ 亮音）
put(fxb, SEG['W1a']['t0'] + 0.42, sfx.gift_open(0.35)[:S(0.8)])
if SEG['W1b'].get('openedAt'): put(fxb, SEG['W1b']['openedAt'], pan(sfx.gift_open(0.9), 0.1))
# ———— P1 22–26：动机加速（第 3 圈 → 快档 → 再快两级），听得出来地一路赶上去
fb = mfa['boundsSec']; fU = (fb[4] - fb[3]) / 32
fmel = [float(r['time_s']) for r in notes('fast') if r['role'] == 'mel']
def fast_at(film_t):
    beats = (F3 + film_t - LAP3) / UNIT
    return min(fmel, key=lambda x: abs(x - (fb[3] + beats * fU)))
put(mus, 23.2, fade(seg(full, F3 + 23.2, F3 + 23.2 + 0.04), 0.0, 0.04))   # 接缝
f0 = fast_at(23.2)
put(mus, 23.2, fade(seg(fast, f0, f0 + 1.0), 0.04, 0.03))
c1 = atempo(seg(fast, f0 + 1.0, f0 + 1.0 + 1.1 * 1.25), 1.25); put(mus, 24.2, fade(c1[:S(0.92)], 0.02, 0.02))
c2 = atempo(seg(fast, f0 + 2.375, f0 + 2.375 + 0.9 * 1.55), 1.55); put(mus, 25.12, fade(c2[:S(0.9)], 0.02, 0.05))
# ———— S1：回到第 4 圈「只剩钟声」，信纸、折、封口、滴蜡 —— 压印那一下：音乐骤停，只剩炉火
s1 = SEG['S1']; PRESS = s1['press']
p4 = db(LAP4 + 4 * BAR)
put(mus, 26.0, fade(seg(full, p4, p4 + (PRESS - 26.0)), 0.08, 0.004), 0.85)
mk = s1['marks']
put(fxb, mk['envelope'] - 0.45, pan(sfx.paper(0.5, 0.9), -0.1)); put(fxb, mk.get('tucked', mk['envelope'] + 0.4) - 0.3, pan(sfx.paper(0.4, 0.8), 0.1))
put(fxb, s1['flap'], pan(sfx.thud(0.35, 260), 0)); put(fxb, s1['wax'], pan(sfx.thud(0.25, 520), 0))
put(fxb, PRESS, pan(sfx.press(1.0), 0))
mus[S(PRESS):S(SEG['R1a']['t0'] + 2.9)] = 0
put(fxb, PRESS + 0.02, pan(sfx.fire(4.4, 1.0), 0.12))
# ———— R1：同一只信封（轻一点的蜡裂、纸声）→ 拧（棘轮）→ 慢档的结尾：更慢更轻，自带发条走完的渐慢；末音落在 R2 片名下
put(fxb, SEG['R1a']['tapAt'] + 0.02, pan(sfx.wax_crack(0.6), 0)); put(fxb, SEG['R1a']['tapAt'] + 0.35, pan(sfx.paper(0.7, 0.7), -0.15))
for j in range(4): put(fxb, SEG['R1b']['wind'] + j * 0.24, pan(sfx.ratchet(0.55), 0.3))
last = max(float(r['time_s']) for r in notes('slow'))
R_IN = SEG['R1b']['wind'] + 0.9
LAND = 38.15                                           # 尾声慢琶音的末音
s0 = last - (LAND - R_IN)
rec = seg(slow, s0, s0 + (DUR - R_IN))
ir_n = S(3.2); ir = rng.standard_normal((ir_n, 2)).astype(np.float32) * np.exp(-np.arange(ir_n) / (0.75 * SR))[:, None]
ir = lp(ir, 3200) * 0.035
wet = np.stack([fftconvolve(rec[:, c], ir[:, c])[:len(rec)] for c in range(2)], 1).astype(np.float32)
k = np.clip((np.arange(len(rec)) / SR - (LAND - R_IN - 0.6)) / 1.0, 0, 1)[:, None]
rec = lp(rec + wet * (0.12 + 0.5 * k), 5200) * 0.58
put(mus, R_IN, fade(rec, 0.4, 0.9))
# ———— 总线：音乐 + 音效（音效在音乐下面）、柔限幅
out = mus + fxb * 0.9
pk = np.max(np.abs(out)); g = min(1.0, 0.9 / pk)
out = np.tanh(out * g * 1.05) / np.tanh(1.05) * 0.94
out[-S(0.3):] *= np.linspace(1, 0, S(0.3))[:, None]
os.makedirs(OUT, exist_ok=True)
with wave.open(os.path.join(OUT, '配乐.wav'), 'wb') as wv:
    wv.setnchannels(2); wv.setsampwidth(2); wv.setframerate(SR); wv.writeframes((np.clip(out, -1, 1) * 32767).astype('<i2').tobytes())
print(json.dumps({'press': PRESS, 'tree': TREE, 'enter': ENTER, 'r_in': R_IN, 'peak': float(pk), 'hits': len(b2['hits'])}))
