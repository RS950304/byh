# p28 拍片：程序合成的音效（numpy 现算，不用任何录音素材；种子固定 → 每次一样）。
#   蜡封裂、刷子（雪 / 水）、落件、钥匙棘轮、纸声、炉火、黄铜印压下、礼物拆开。全部单声道 float32，44.1 kHz。
import numpy as np
from scipy.signal import butter, sosfilt

SR = 44100
_rng = np.random.default_rng(424242)
S = lambda t: int(round(t * SR))
def _bp(x, lo, hi, o=2): return sosfilt(butter(o, [lo, hi], 'band', fs=SR, output='sos'), x).astype(np.float32)
def _lp(x, f, o=2): return sosfilt(butter(o, f, 'low', fs=SR, output='sos'), x).astype(np.float32)
def _hp(x, f, o=2): return sosfilt(butter(o, f, 'high', fs=SR, output='sos'), x).astype(np.float32)
def _n(n): return _rng.standard_normal(n).astype(np.float32)
def _modes(dur, modes):
    """模态合成：Σ a·sin(2πft)·e^(−t/τ)"""
    t = np.arange(S(dur)) / SR; y = np.zeros_like(t)
    for f, a, tau in modes: y += a * np.sin(2 * np.pi * f * t + _rng.random() * 6.28) * np.exp(-t / tau)
    return y.astype(np.float32)
def _place(buf, t, x, g=1.0):
    i = S(t); j = min(len(buf), i + len(x))
    if j > i: buf[i:j] += x[:j - i] * g

def wax_crack(k=1.0):
    """脆蜡裂开：几下不规则的细碎「咔」（窄带共振）+ 第一下底下一点闷的「哒」，最后几粒碎屑"""
    out = np.zeros(S(0.45), np.float32); t = 0.0
    for j in range(6):
        snap = _modes(0.05, [(2600 + _rng.random() * 3200, 1.0, 0.004 + _rng.random() * 0.004), (900 + _rng.random() * 500, 0.5, 0.012), (6500 + _rng.random() * 2500, 0.35, 0.002)])
        exc = _n(len(snap)) * np.exp(-np.arange(len(snap)) / (0.0012 * SR))
        a = (1.0 if j == 0 else 0.75 * (0.65 ** j)) * (0.7 + 0.6 * _rng.random())
        _place(out, t, (snap * 0.7 + _hp(exc, 1500) * 0.5) * a)
        t += 0.008 + _rng.random() * 0.03
    tock = _modes(0.09, [(170, 0.55, 0.018), (310, 0.25, 0.012)]); _place(out, 0.0, tock)
    for _ in range(5):                                   # 碎屑
        c = _hp(_n(S(0.006)), 3000) * np.exp(-np.arange(S(0.006)) / (0.0015 * SR)) * (0.08 + 0.08 * _rng.random())
        _place(out, 0.09 + _rng.random() * 0.25, c)
    return out * 0.55 * k

def brush(dur=0.7, kind='snow', k=1.0):
    """刷子：成千上万粒极短的毛刷摩擦颗粒（泊松），按笔速包络；雪 = 偏高偏碎，水 = 偏低带一点湿"""
    n = S(dur); x = np.zeros(n, np.float32)
    rate = 2600 if kind == 'snow' else 1500
    m = _rng.poisson(rate * dur)
    pos = _rng.integers(0, max(1, n - 40), m); amp = _rng.random(m) ** 2
    for p, a in zip(pos, amp): x[p:p + 24] += _n(24) * np.hanning(24).astype(np.float32) * a
    lo, hi = (2200, 9000) if kind == 'snow' else (700, 3800)
    x = _bp(x, lo, hi)
    bed = _bp(_n(n), lo * 0.6, hi * 0.8) * 0.25
    u = np.linspace(0, 1, n); env = np.sin(np.pi * u) ** 0.7 * (1 + 0.25 * np.sin(2 * np.pi * 3.1 * u + 1))
    y = (x + bed) * env
    if kind == 'water': y = y + _lp(_n(n), 500) * env * 0.12
    return (y / (np.abs(y).max() + 1e-9) * 0.16 * k).astype(np.float32)

def thud(k=1.0, f0=190):
    """落件：毛毡 / 木头的一下「笃」—— 往下滑的低频 + 很短的木头脆响"""
    n = S(0.22); t = np.arange(n) / SR
    f = f0 * (1 + 0.6 * np.exp(-t / 0.012)); ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t / 0.045)
    knock = _lp(_n(n), 1400) * np.exp(-t / 0.008) * 0.5
    tick = _modes(0.03, [(2300, 0.25, 0.005), (3700, 0.12, 0.003)])
    y = body + knock; y[:len(tick)] += tick
    return (y * 0.36 * k).astype(np.float32)

def ratchet(k=1.0):
    """钥匙棘轮的一声「嗒」：金属小件的三个共振峰 + 一点机芯的闷响"""
    y = _modes(0.06, [(2850, 1.0, 0.006), (4650, 0.6, 0.004), (7100, 0.35, 0.0025), (410, 0.3, 0.01)])
    exc = _hp(_n(S(0.004)), 2000) * np.exp(-np.arange(S(0.004)) / (0.0008 * SR))
    y[:len(exc)] += exc * 0.6
    return (y * 0.22 * k).astype(np.float32)

def paper(dur=0.5, k=1.0):
    """纸：成簇的细碎脆响（揉、折、滑）+ 一层很轻的摩擦"""
    n = S(dur); x = np.zeros(n, np.float32); t = 0.0
    while t < dur - 0.02:
        burst = _rng.integers(3, 10)
        for _ in range(burst):
            L = S(0.002 + _rng.random() * 0.007)
            c = _bp(_n(L + 64), 1400 + _rng.random() * 2000, 7000)[:L] * np.hanning(L).astype(np.float32) * (0.2 + _rng.random())
            _place(x, t, c); t += 0.003 + _rng.random() * 0.012
        t += 0.02 + _rng.random() * 0.06
    u = np.linspace(0, 1, n); x += _bp(_n(n), 1800, 6000) * 0.05 * np.sin(np.pi * u)
    return (x / (np.abs(x).max() + 1e-9) * 0.12 * k).astype(np.float32)

def fire(dur, k=1.0):
    """炉火：低沉的炉膛气流（粉红噪声低通 + 缓慢明暗）+ 偶尔的木柴噼啪（不规则，有大有小）+ 很轻的嘶声"""
    n = S(dur)
    w = _n(n); b = np.cumsum(w); b -= np.convolve(b, np.ones(2205) / 2205, mode='same')
    bed = _lp(b, 420); bed /= (np.sqrt((bed ** 2).mean()) + 1e-9)
    flick = 1 + 0.35 * _lp(_n(n), 3)[:n] * 40
    y = bed * np.clip(flick, 0.4, 1.8) * 0.016
    y += _hp(_n(n), 5000) * 0.0025
    t = 0.0
    while True:
        t += _rng.exponential(1 / 6.5)
        if t > dur - 0.08: break
        big = _rng.random() < 0.18
        pop = _modes(0.06, [(900 + _rng.random() * 2600, 1.0, 0.003 + _rng.random() * 0.006), (300 + _rng.random() * 300, 0.4, 0.01)])
        _place(y, t, pop * (0.09 if big else 0.03 + 0.03 * _rng.random()))
        if big:
            for _ in range(_rng.integers(2, 5)): _place(y, t + _rng.random() * 0.05, _modes(0.03, [(2000 + _rng.random() * 3000, 1, 0.002)]) * 0.03)
    e = np.ones(n, np.float32); a, z = S(0.06), S(1.0); e[:a] = np.linspace(0, 1, a); e[-z:] = np.linspace(1, 0, z)
    return (y * e * k).astype(np.float32)

def press(k=1.0):
    """黄铜印压进热蜡：沉的一下（低频 + 闷噪），尾巴里一点蜡被挤开的软声"""
    n = S(0.5); t = np.arange(n) / SR
    f = 75 * (1 + 0.5 * np.exp(-t / 0.02)); body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.11)
    knock = _lp(_n(n), 700) * np.exp(-t / 0.018) * 0.6
    squish = _bp(_n(n), 250, 1200) * np.exp(-((t - 0.06) / 0.05) ** 2) * 0.12
    metal = _modes(0.12, [(1650, 0.08, 0.03), (2480, 0.05, 0.02)])
    y = body + knock + squish; y[:len(metal)] += metal
    return (y * 0.62 * k).astype(np.float32)

def gift_open(k=1.0):
    """礼物盒掀开：纸盒盖子一下软「噗」+ 几颗往上飘的细小亮音（高频正弦短闪）"""
    n = S(1.1); y = np.zeros(n, np.float32)
    _place(y, 0, _lp(_n(S(0.08)), 900) * np.exp(-np.arange(S(0.08)) / (0.02 * SR)) * 0.35)
    for j in range(9):
        f = 2600 * 2 ** (_rng.integers(0, 12) / 12) * (1 + j * 0.04)
        _place(y, 0.05 + j * 0.07 + _rng.random() * 0.03, _modes(0.35, [(f, 0.05, 0.08), (2 * f, 0.015, 0.04)]))
    return y * k
