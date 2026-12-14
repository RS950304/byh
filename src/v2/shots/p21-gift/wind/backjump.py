# [gift] 从 wind-mouse 的报告里算：松手后 0–800 ms 钥匙往回跳了多少度（相对松手那一刻的转角，正 = 往回）；补满那一咔的震动、电平
#   python -I src/v2/shots/p21-gift/wind/backjump.py <report.json> [...]
import json, sys
for f in sys.argv[1:]:
    r = json.load(open(f, encoding='utf-8'))
    print('==', f, r.get('device'))
    for c in r['cases']:
        tr = c.get('keyTrace') or []
        if not tr: print(f"{c['case']:8s} 无轨迹"); continue
        at0 = [k for t, k in tr if t <= 0]
        k0 = at0[-1] if at0 else tr[0][1]
        after = [(t, k) for t, k in tr if 0 < t <= 800]
        pk = max(after, key=lambda x: x[1], default=(0, k0))          # 补满时钥匙会往前（正向）再拧一点
        if c.get('autoClicksAfterRelease', 0) > 0: k0 = max(k0, max((k for t, k in tr if 0 < t <= 600), default=k0))
        # 往回跳 = 松手（或补满到顶）之后的转角比那一刻小多少（唱歌本身 0.8 秒只倒转零点几度，扣掉）
        back = max((k0 - k for t, k in after), default=0) * 360
        print(f"{c['case']:8s} 咔 {c.get('clicksBeforeRelease')}+{c.get('autoClicksAfterRelease')} 圈 {c.get('songStartLaps')} 回跳 {back:5.1f}° 震动 {c.get('vibrate')} 前2秒电平 {[d for t, d in (c.get('audioFirst2sDb') or []) if -0.25 <= t <= 0.75]}")
