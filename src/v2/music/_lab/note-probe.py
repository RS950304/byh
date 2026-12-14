# 【试验】单音解剖：取《钟声颂》最后一个旋律音（它后面约 0.95 秒没有别的起音），量基频 / 2 倍 / 第二振型的电平和基频的衰减。
#   python -I src/v2/music/_lab/note-probe.py <钟声颂.wav>   （旁边要有同名 .notes.csv）
import sys, csv, wave, json
import numpy as np

p = sys.argv[1]
w = wave.open(p, 'rb'); sr = w.getframerate()
x = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').astype(np.float64).reshape(-1, 2).mean(axis=1) / 32768
rows = [r for r in csv.DictReader(open(p[:-4] + '.notes.csv', encoding='utf-8')) if r['freq_hz']]
mel = [r for r in rows if r['role'] == 'mel']
t0, f0 = float(mel[-1]['time_s']), float(mel[-1]['freq_hz'])


def level(t, dur, f, bw=0.03):
    seg = x[int(t * sr):int((t + dur) * sr)]
    seg = seg * np.hanning(len(seg))
    sp = np.abs(np.fft.rfft(seg, 1 << 16)) / (len(seg) / 4)
    fr = np.fft.rfftfreq(1 << 16, 1 / sr)
    m = (fr > f * (1 - bw)) & (fr < f * (1 + bw))
    return 20 * np.log10(max(sp[m].max(), 1e-9))


out = {'file': p.replace('\\', '/').split('/')[-1], 'noteHz': round(f0, 1), 'at': round(t0, 2)}
a = level(t0 + 0.01, 0.08, f0)
out['f1Db'] = round(a, 1)
out['f2RelDb'] = round(level(t0 + 0.01, 0.08, 2 * f0) - a, 1)
out['mode2RelDb_10to90ms'] = round(level(t0 + 0.01, 0.08, 6.27 * f0) - a, 1)
out['mode2RelDb_300to400ms'] = round(level(t0 + 0.3, 0.1, 6.27 * f0) - level(t0 + 0.3, 0.1, f0), 1)
l1, l2 = level(t0 + 0.15, 0.15, f0), level(t0 + 0.65, 0.15, f0)
out['f1DecayDbPerSec'] = round((l2 - l1) / 0.5, 1)
out['f1T60Sec'] = round(-60 / ((l2 - l1) / 0.5), 2) if l2 < l1 else None
# 起音 12 ms 里 3 kHz 以上的能量占比（拨片）
seg = x[int((t0 - 0.002) * sr):int((t0 + 0.012) * sr)]
sp = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), 4096)) ** 2
fr = np.fft.rfftfreq(4096, 1 / sr)
out['attackAbove3kPct'] = round(100 * sp[fr > 3000].sum() / sp.sum(), 1)
sys.stdout.reconfigure(encoding='utf-8')
print(json.dumps(out, ensure_ascii=False))
