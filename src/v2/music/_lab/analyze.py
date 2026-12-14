# 【试验】声音试听样的指标：python -I src/v2/music/_lab/analyze.py <目录> [输出.json]
# 读目录里的 *.wav（连同 render-demo 写的同名 .json / .notes.csv），算响度、频谱、分圈电平、开头空档、收尾。
import sys, os, json, csv, wave
import numpy as np
from scipy import signal


def read_wav(p):
    w = wave.open(p, 'rb')
    sr, n, ch = w.getframerate(), w.getnframes(), w.getnchannels()
    x = np.frombuffer(w.readframes(n), dtype='<i2').astype(np.float64) / 32768.0
    w.close()
    return sr, x.reshape(-1, ch)


def db(x):
    return float(20 * np.log10(max(x, 1e-9)))


def kweight(sr):
    # BS.1770 的两级滤波（按采样率重算系数）
    f0, G, Q = 1681.974450955533, 3.999843853973347, 0.7071752369554196
    K = np.tan(np.pi * f0 / sr); Vh = 10 ** (G / 20); Vb = Vh ** 0.4996667741545416
    a0 = 1 + K / Q + K * K
    b1 = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0]
    a1 = [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    f0, Q = 38.13547087602444, 0.5003270373238773
    K = np.tan(np.pi * f0 / sr); a0 = 1 + K / Q + K * K
    b2 = [1, -2, 1]
    a2 = [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    return (b1, a1), (b2, a2)


def lufs(x, sr):
    (b1, a1), (b2, a2) = kweight(sr)
    y = signal.lfilter(b2, a2, signal.lfilter(b1, a1, x, axis=0), axis=0)
    blk, hop = int(0.4 * sr), int(0.1 * sr)
    z = []
    for i in range(0, len(y) - blk + 1, hop):
        z.append(np.sum(np.mean(y[i:i + blk] ** 2, axis=0)))
    z = np.array(z)
    l = -0.691 + 10 * np.log10(np.maximum(z, 1e-12))
    g = z[l > -70]
    if not len(g):
        return -99.0
    rel = -0.691 + 10 * np.log10(np.mean(g)) - 10
    g2 = z[(l > -70) & (l > rel)]
    return float(-0.691 + 10 * np.log10(np.mean(g2)))


BANDS = [(0, 200), (200, 500), (500, 1000), (1000, 2000), (2000, 4000), (4000, 8000), (8000, 22050)]


def spectrum(m, sr):
    f, p = signal.welch(m, sr, nperseg=8192, noverlap=4096)
    tot = p.sum()
    cen = float((f * p).sum() / tot)
    bands = [float(p[(f >= a) & (f < b)].sum() / tot) for a, b in BANDS]
    return cen, bands, float(p[f >= 2000].sum() / tot), float(p[f >= 3000].sum() / tot), float(p[f < 150].sum() / tot)


def analyze(p):
    sr, x = read_wav(p)
    m = x.mean(axis=1)
    out = {'file': os.path.basename(p), 'seconds': round(len(x) / sr, 1)}
    out['peakDbfs'] = round(db(np.abs(x).max()), 2)
    up = signal.resample_poly(x, 4, 1, axis=0)
    out['truePeakDbtp'] = round(db(np.abs(up).max()), 2)
    out['rmsDb'] = round(db(np.sqrt(np.mean(x ** 2))), 1)
    out['lufs'] = round(lufs(x, sr), 1)
    cen, bands, hi2, hi3, lo = spectrum(m, sr)
    out['centroidHz'] = round(cen)
    out['bandsPct'] = [round(100 * b, 1) for b in bands]
    out['above2kPct'] = round(100 * hi2, 1)
    out['above3kPct'] = round(100 * hi3, 1)
    out['below150Pct'] = round(100 * lo, 2)
    L, R = x[:, 0], x[:, 1]
    out['lrCorr'] = round(float(np.corrcoef(L, R)[0, 1]), 2)
    # 每秒的频谱重心：取中位数和 10–90 分位（看是不是一直闷着）
    cs = []
    for i in range(0, len(m) - sr, sr):
        seg = m[i:i + sr]
        if np.sqrt(np.mean(seg ** 2)) < 10 ** (-45 / 20):
            continue
        f, pp = signal.welch(seg, sr, nperseg=4096)
        cs.append((f * pp).sum() / pp.sum())
    if cs:
        out['centroidPerSec'] = [round(float(np.percentile(cs, q))) for q in (10, 50, 90)]
    # 50 ms 的电平曲线
    hop = int(0.05 * sr)
    env = np.array([np.sqrt(np.mean(x[i:i + hop] ** 2)) for i in range(0, len(x) - hop, hop)])
    envdb = 20 * np.log10(np.maximum(env, 1e-9))
    j = p[:-4] + '.json'
    notes = []
    c = p[:-4] + '.notes.csv'
    if os.path.exists(c):
        with open(c, encoding='utf-8') as fh:
            for r in csv.DictReader(fh):
                if r['freq_hz']:
                    notes.append((float(r['time_s']), r['voice'], r['role'], float(r['freq_hz']), float(r['velocity'] or 0)))
    if notes:
        import re
        base = lambda v: re.sub(r'^v2s\d+_', '', v)
        voices = sorted(set(base(n[1]) for n in notes))
        out['voices'] = voices
        out['voiceCount'] = len(voices)
        fr = [n[3] for n in notes]
        out['lowestHz'] = round(min(fr), 1)
        out['highestHz'] = round(max(fr), 1)
        out['notesBelowG3Pct'] = round(100 * sum(1 for f in fr if f < 195) / len(fr), 1)
        out['noteCount'] = len(notes)
        roles = {}
        for n in notes:
            roles[n[2]] = roles.get(n[2], 0) + 1
        out['roles'] = roles
        # 开头：前奏最后一个音到第 1 圈第一个旋律音之间，最长的无起音间隔 + 那段的最低 50 ms 电平
        mel = [n[0] for n in notes if n[2] == 'mel']
        if mel:
            t1 = mel[0]
            on = sorted(n[0] for n in notes if n[0] <= t1 + 1e-6)
            gaps = np.diff(on) if len(on) > 1 else np.array([0.0])
            out['introMaxGapSec'] = round(float(gaps.max()), 2)
            a = int((max(0, on[0]) + 0.15) / 0.05); b = int(t1 / 0.05)
            if b > a:
                out['introMinDb'] = round(float(envdb[a:b].min()), 1)
        # 收尾：最后一个旋律音 → 收尾琶音第一个音的间隔、琶音每音间隔
        coda = sorted(n[0] for n in notes if n[2] == 'coda')
        if coda and mel:
            out['codaAfterLastMelSec'] = round(coda[0] - mel[-1], 2)
            out['codaStepMs'] = round(1000 * float(np.mean(np.diff(coda))), 0) if len(coda) > 1 else 0
            # 最后一个起音之后 1–3 秒的电平斜率（dB/s）：垫音 = 接近 0，自然余音 = 明显为负
            tl = max(n[0] for n in notes)
            a, b = int((tl + 1.0) / 0.05), int((tl + 3.0) / 0.05)
            if b <= len(envdb) and b > a + 4:
                tt = np.arange(b - a) * 0.05
                out['tailSlopeDbPerSec'] = round(float(np.polyfit(tt, envdb[a:b], 1)[0]), 1)
                out['tailLevelDb'] = round(float(envdb[a:b].mean()), 1)
    if os.path.exists(j):
        J = json.load(open(j, encoding='utf-8'))
        if J.get('song'):
            b = J['song']['boundsSec']
            nl = (J['song'].get('beats') or {}).get('laps') or 4
            ends = b[2:2 + nl]   # [声音重做] 拧 1–3 圈：只量这几圈（最后一圈量到 lapEndSec，不含发条走完的尾巴和余音）
            if J['song'].get('lapEndSec') is not None and len(ends) >= nl:
                ends = ends[:nl - 1] + [J['song']['lapEndSec']]
            laps = []
            for k in range(nl):
                a0, a1 = b[1 + k], ends[k] if k < len(ends) else None
                if a1 is not None and a1 > a0:
                    seg = x[int(a0 * sr):int(a1 * sr)]
                    laps.append(round(db(np.sqrt(np.mean(seg ** 2))), 1))
            out['lapRmsDb'] = laps
            out['lapSpreadDb'] = round(max(laps) - min(laps), 1) if laps else None
            out['songSec'] = J['song']['startToStopSec']
        out['mode'] = J.get('mode')
        ms = J.get('musicStats') or {}
        out['maxActive'] = ms.get('maxActive')
        out['lab'] = ms.get('lab') or ms.get('comb')
        out['drops'] = {k: ms.get(k) for k in ('bedYield', 'decorDrop', 'followDrop', 'melTailTrim', 'propHeadAtRisk', 'engineStolen') if ms.get(k) is not None}
        out['evicted'] = ms.get('evicted')
        out['errors'] = J.get('errors')
    return out


if __name__ == '__main__':
    d = sys.argv[1]
    res = [analyze(os.path.join(d, f)) for f in sorted(os.listdir(d)) if f.lower().endswith('.wav')]
    s = json.dumps(res, ensure_ascii=False, indent=1)
    if len(sys.argv) > 2:
        open(sys.argv[2], 'w', encoding='utf-8').write(s)
    sys.stdout.reconfigure(encoding='utf-8')
    print(s)
