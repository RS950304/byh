# p28 拍片：40 秒配乐小样（方案 §四）。钟声颂 = 盒子自己的八音盒音色（render-demo.mjs 离线渲染的几轨），音效是合成的占位。
#   先渲染（见 _audio/README 行）：full / s_mel / s_mb / s_mbf / s_mbfg（同一首按声部 solo）/ slow（speed 0）/ fast（speed 2）
#   python -I src/v2/shots/p28-film/mix.py   → docs/宣传短片/分镜/配乐小样.wav（再用 ffmpeg 出 mp3）
import os, json, wave, csv
import numpy as np
from scipy.signal import butter, sosfilt

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../..'))
OUT = os.path.join(ROOT, 'docs', '宣传短片', '分镜'); A = os.path.join(OUT, '_audio')
SR = 44100
DUR = 40.0
N = int(DUR * SR)
rng = np.random.default_rng(20261214)

def load(name):
    with wave.open(os.path.join(A, name + '.wav'), 'rb') as w:
        assert w.getframerate() == SR and w.getnchannels() == 2
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    return x.reshape(-1, 2)
def meta(name): return json.load(open(os.path.join(A, name + '.json'), encoding='utf-8'))
def notes(name):
    with open(os.path.join(A, name + '.notes.csv'), encoding='utf-8') as f: return [dict(r) for r in csv.DictReader(f)]

mix = np.zeros((N, 2), np.float32)
sfx = np.zeros((N, 2), np.float32)
S = lambda t: int(round(t * SR))

def fade(x, fi=0.01, fo=0.01):
    x = x.copy(); n = len(x)
    a, b = min(n, S(fi)), min(n, S(fo))
    if a: x[:a] *= np.linspace(0, 1, a)[:, None]
    if b: x[n - b:] *= np.linspace(1, 0, b)[:, None]
    return x
def put(buf, t, x, g=1.0):
    i = S(t); j = min(N, i + len(x))
    if j > i: buf[i:j] += x[:j - i] * g
def seg(src, t0, t1): return src[S(t0):S(t1)]
def lp(x, fc, order=2): return sosfilt(butter(order, fc, 'low', fs=SR, output='sos'), x, axis=0).astype(np.float32)
def hp(x, fc, order=2): return sosfilt(butter(order, fc, 'high', fs=SR, output='sos'), x, axis=0).astype(np.float32)
def bp(x, lo, hi, order=2): return sosfilt(butter(order, [lo, hi], 'band', fs=SR, output='sos'), x, axis=0).astype(np.float32)
def st(m, pan=0.0):  # 单声道 → 立体声（-1 左 … 1 右）
    l, r = np.sqrt(0.5 * (1 - pan)), np.sqrt(0.5 * (1 + pan)); return np.stack([m * l, m * r], 1).astype(np.float32)
def env_exp(n, tau): return np.exp(-np.arange(n) / (tau * SR)).astype(np.float32)
def noise(t): return rng.standard_normal(S(t)).astype(np.float32)

full, slow, fast = load('full'), load('slow'), load('fast')
stems = {k: load(k) for k in ('s_mel', 's_mb', 's_mbf', 's_mbfg')}
mf, ms, mfa = meta('full')['song'], meta('slow')['song'], meta('fast')['song']
B = mf['boundsSec']                      # [前奏起, 圈1, 圈2, 圈3, 圈4, 发条走完, 余音完]
LAP2, LAP3, LAP4 = B[2], B[3], B[4]
UNIT = (B[4] - B[3]) / 32                 # 一拍（圈 = 32 拍）；钟声颂一小节 = 2 拍（3 个四分）
BAR = 2 * UNIT
mel = [float(r['time_s']) for r in notes('full') if r['role'] == 'mel']
def downbeat(t):                          # 离 t 最近的旋律起音（固定音型 E♭–D–E♭–C 的头）
    return min(mel, key=lambda x: abs(x - t))

# ———— 0.00 K1：蜡封「啪」+ 一个八音盒音（前奏第一个音，单独拿出来）
first = [float(r['time_s']) for r in notes('full') if r['role'] in ('intro', 'mel')][0]
one = fade(seg(full, first - 0.01, first + 0.9), 0.003, 0.5)
def wax_crack(k=1.0):
    n = S(0.5); x = np.zeros(n, np.float32)
    for dt, a in ((0.0, 1.0), (0.018, 0.55), (0.041, 0.35), (0.075, 0.2), (0.11, 0.12)):
        m = S(0.012); c = noise(0.012) * env_exp(m, 0.0025) * a
        i = S(dt); x[i:i + m] += c
    x = hp(x, 900) * 0.9
    th = np.sin(2 * np.pi * np.cumsum(np.linspace(170, 70, S(0.12))) / SR) * env_exp(S(0.12), 0.03) * 0.5
    x[:len(th)] += th
    return st(x * k, 0.0)
put(sfx, 0.05, wax_crack(0.55))
put(mix, 0.12, one, 0.9)

# ———— 1.20–3.00 K2：全曲最满的两小节（第 3 圈：众钟齐鸣）
k2a = downbeat(LAP3 + 8 * BAR)
peak = seg(full, k2a, k2a + 2 * BAR)
put(mix, 1.20, fade(peak, 0.02, 0.03), 1.0)

# ———— 3.00–4.50 K3：音轨倒卷（同两小节倒着放、越卷越慢、越来越暗），落到单音
rev = peak[::-1]
dur_out = 1.25
tt = np.linspace(0, 1, S(dur_out))
rate = 1.6 - 1.15 * tt                    # 起手快卷，渐慢
pos = np.cumsum(rate) / SR * SR          # 以样本为单位的读头
pos = np.clip(pos, 0, len(rev) - 2)
i0 = pos.astype(int); fr = (pos - i0)[:, None]
roll = rev[i0] * (1 - fr) + rev[i0 + 1] * fr
roll = lp(roll * np.linspace(1, 0.15, len(roll))[:, None] ** 1.2, 2600)
put(mix, 3.0, fade(roll, 0.01, 0.12), 0.95)
put(mix, 4.25, fade(seg(full, first - 0.01, first + 1.6), 0.003, 0.9), 0.7)   # 单音，留着余音进「造」

# ———— 4.50–14.50 造：刷子 → 一件一个声部（同一首歌的分轨按时间对齐，一路往上叠）→ 咔哒卡拍，全曲进入
def brush(t, pan):
    x = noise(0.7); x = bp(x, 1400, 5200) * np.sin(np.linspace(0, np.pi, len(x))) ** 1.6 * 0.22
    x *= (1 + 0.35 * np.sin(np.linspace(0, 40, len(x))))
    put(sfx, t, st(x, pan))
brush(4.60, -0.4); brush(5.45, 0.35)
def drop(t, pan=0.0, k=1.0):
    n = S(0.16); th = np.sin(2 * np.pi * np.cumsum(np.linspace(210, 95, n)) / SR) * env_exp(n, 0.035) * 0.42
    tick = hp(noise(0.02), 3000) * env_exp(S(0.02), 0.004) * 0.12
    x = th.copy(); x[:len(tick)] += tick
    put(sfx, t, st(x * k, pan))
SONG0 = downbeat(LAP2) - 6.40              # 影片 6.40 s = 第 2 圈开头（第一件落下）
sm = lambda t: SONG0 + t                   # 影片时间 → 曲子时间（造这一段一直按这条对齐）
LAYERS = [(6.40, 's_mel'), (7.60, 's_mb'), (8.80, 's_mbf'), (10.00, 's_mbfg'), (11.20, 'full')]
for i, (t0, k) in enumerate(LAYERS):
    t1 = LAYERS[i + 1][0] if i + 1 < len(LAYERS) else 12.55
    src = full if k == 'full' else stems[k]
    put(mix, t0 - 0.04, fade(seg(src, sm(t0) - 0.04, sm(t1) + 0.04), 0.04, 0.04), 1.0)
    drop(t0 - 0.02, [-0.3, 0.25, -0.15, 0.35, 0.0][i])
# B3：拧钥匙。音乐先收一口气（12.55–13.5 只剩余音），三声咔哒落在拍上，13.6 全曲（第 3 圈）进来
tail = seg(full, sm(12.55), sm(12.55) + 1.0) * np.linspace(1, 0, S(1.0))[:, None] ** 2
put(mix, 12.55, tail, 0.9)
def click(t, k=1.0):
    x = bp(noise(0.03), 1800, 6500) * env_exp(S(0.03), 0.004) * 0.5
    r = np.sin(2 * np.pi * 2350 * np.arange(S(0.03)) / SR) * env_exp(S(0.03), 0.006) * 0.25
    put(sfx, t, st((x + r) * k, 0.45))
for j, t in enumerate((12.75, 13.05, 13.35)): click(t, 0.8 + 0.1 * j)
F3 = downbeat(LAP3) - 13.60                # 影片 13.6 s = 第 3 圈开头
# ———— 13.60–23.80 全曲第 3 圈（奇观最满 W1、背景三换 W2）→ 23.8 起换快档（像你：动机加速）
put(mix, 13.60, fade(seg(full, F3 + 13.60, F3 + 23.86), 0.01, 0.06), 1.0)
fb = mfa['boundsSec']; fUNIT = (fb[4] - fb[3]) / 32
pos_at = (23.80 + F3 - LAP3) / UNIT       # 23.8 s 时在第 3 圈的第几拍
fmel = [float(r['time_s']) for r in notes('fast') if r['role'] == 'mel']
f0 = min(fmel, key=lambda x: abs(x - (fb[3] + pos_at * fUNIT)))
put(mix, 23.80, fade(seg(fast, f0, f0 + 2.25), 0.05, 0.05), 1.0)
# 26.0–29.6 封：快档收住，回到第 4 圈（只剩钟声），纸声、封口、滴蜡
p4 = downbeat(LAP4 + 4 * BAR)
put(mix, 26.0, fade(seg(full, p4, p4 + 3.62), 0.06, 0.004), 0.92)
def paper(t, d=0.45, k=1.0, pan=0.0):
    x = bp(noise(d), 2000, 7500) * (0.4 + 0.6 * np.abs(lp(st(noise(d))[:, 0], 30) * 6)).clip(0, 1.5) * np.sin(np.linspace(0, np.pi, S(d))) * 0.12
    put(sfx, t, st(x * k, pan))
paper(26.15); paper(26.9, 0.3, 0.8); drop(27.55, 0, 0.6)             # 折信、滑进信封、封口合上
drip = np.sin(2 * np.pi * np.cumsum(np.linspace(900, 520, S(0.09))) / SR) * env_exp(S(0.09), 0.02) * 0.12
put(sfx, 28.7, st(drip.astype(np.float32)))
# 29.6 压印：全片唯一的重音 —— 音乐骤停，只留炉火
def press(t):
    n = S(0.45); th = np.sin(2 * np.pi * np.cumsum(np.linspace(95, 48, n)) / SR) * env_exp(n, 0.09) * 0.75
    x = th + lp(noise(0.45), 500) * env_exp(n, 0.03) * 0.3
    put(sfx, t, st(x.astype(np.float32)))
STOP = 29.60
press(STOP)
mix[S(STOP):S(30.5)] = 0
def fire(t0, t1, k=1.0):
    n = S(t1 - t0)
    bed = lp(hp(np.cumsum(noise(t1 - t0)), 40), 380); bed = bed / (np.sqrt((bed ** 2).mean()) + 1e-9) * 0.018   # 低沉的炉膛底噪，RMS 固定
    x = bed.copy()
    lam = 7.0; t = 0.0
    while True:
        t += rng.exponential(1 / lam)
        if t > t1 - t0 - 0.05: break
        m = S(0.006 + rng.random() * 0.012); a = 0.03 + rng.random() ** 3 * 0.22
        c = bp(noise(m / SR), 1500 + rng.random() * 3000, 9000) * env_exp(m, 0.002) * a
        i = S(t); x[i:i + m] += c[:max(0, min(m, n - i))]
    e = np.ones(n, np.float32); a = S(0.08); e[:a] = np.linspace(0, 1, a); b = S(1.2); e[-b:] = np.linspace(1, 0, b)
    put(sfx, t0, st(x * e * k, 0.15))
fire(STOP, 33.4, 1.0)

# ———— 30.5–40.0 收到：拆信（轻一点的蜡裂、纸声）→ 拧（咔哒）→ 更慢、更轻地重新弹起，借发条走完的渐慢收尾
put(sfx, 30.65, wax_crack(0.28)); paper(31.55, 0.6, 0.8, -0.2)
for t in (32.65, 32.9, 33.15): click(t, 0.5)
sb = ms['boundsSec']
# 慢档的结尾（最后一圈的渐慢 + 末音 + 慢琶音 + 余音）对到影片 33.4–40.0：末音的延音落在 R2 片名上
tail_len = 40.0 - 33.4
last = max(float(r['time_s']) for r in notes('slow'))          # 尾声慢琶音的最后一个音（落在主音高八度）
s0 = last - (37.6 - 33.4)                  # 末音落在影片 37.6 s（R2 点「我也做一个」之后），延音铺到片名下
rec = seg(slow, s0, s0 + tail_len)
from scipy.signal import fftconvolve
ir_n = S(3.2); ir = rng.standard_normal((ir_n, 2)).astype(np.float32) * np.exp(-np.arange(ir_n) / (0.75 * SR))[:, None]
ir = lp(ir, 3200) * 0.035
wet = np.stack([fftconvolve(rec[:, c], ir[:, c])[:len(rec)] for c in range(2)], 1).astype(np.float32)
k = np.clip((np.arange(len(rec)) / SR - 3.4) / 1.0, 0, 1)[:, None]   # 只给最后几秒加长尾（末音的延音），前面保持干
rec = rec + wet * (0.12 + 0.5 * k)
rec = lp(rec, 5200) * 0.56                 # 更轻、更暗一点
rec = fade(rec, 0.35, 0.9)
put(mix, 33.4, rec, 1.0)

# ———— 总线：两路相加、柔限幅、导出
out = mix + sfx
pk = np.max(np.abs(out)); g = min(1.0, 0.89 / pk) if pk > 0 else 1
out = np.tanh(out * g * 1.05) / np.tanh(1.05)
out = (out * 0.94).astype(np.float32)
out[-S(0.25):] *= np.linspace(1, 0, S(0.25))[:, None]
pcm = (np.clip(out, -1, 1) * 32767).astype('<i2')
with wave.open(os.path.join(OUT, '配乐小样.wav'), 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
cue = {'K2_peak_song_s': k2a, 'bar_s': BAR, 'build_song0': SONG0, 'lap3_offset': F3, 'fast_from': f0, 'lap4_from': p4, 'stop': STOP, 'slow_tail_from': s0, 'peak_in': float(pk)}
json.dump(cue, open(os.path.join(A, 'mix_cues.json'), 'w'), indent=1)
print(json.dumps(cue))
