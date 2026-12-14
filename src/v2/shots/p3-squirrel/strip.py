# 把 walk.mjs 的逐帧拼成条：python src/v2/shots/p3-squirrel/strip.py [desk|phone]
#   strip_<dev>_放歌.jpg（跳 / 第 3 圈 / 渐慢停下 / 鞠躬，每行一段）、strip_<dev>_平时.jpg（每件小事一行）
import glob, os, sys, json
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
dev = sys.argv[1] if len(sys.argv) > 1 else 'desk'
if len(sys.argv) > 2: HERE = os.path.join(os.path.dirname(HERE), sys.argv[2])   # [sq2] python strip.py desk p3-squirrel2
rep = json.load(open(os.path.join(HERE, f'report_{dev}.json'), encoding='utf-8'))
T = 220  # 每格边长

def row(prefix, n=None, label=None, frames=None):
    fs = sorted(glob.glob(os.path.join(HERE, f'{dev}_{prefix}_[0-9][0-9].jpg')))
    if n: fs = fs[:n]
    ims = []
    for i, f in enumerate(fs):
        im = Image.open(f).convert('RGB').resize((T, T))
        d = ImageDraw.Draw(im)
        if frames and i < len(frames):
            h = frames[i].get('hop') or {}
            txt = f"{h.get('kind') or frames[i].get('act') or ''} b{h.get('beat')} r{frames[i].get('rate')}" if 'rate' in frames[i] else f"{frames[i].get('act') or ''}"
            lift = h.get('lift', frames[i].get('lift'))
            if lift is not None: txt += f" h{lift}"
            d.rectangle([0, T - 16, T, T], fill=(0, 0, 0))
            d.text((3, T - 14), txt, fill=(255, 230, 180))
        ims.append(im)
    return label, ims

def sheet(rows, out):
    rows = [r for r in rows if r[1]]
    cols = max(len(r[1]) for r in rows)
    LW = 110
    img = Image.new('RGB', (LW + cols * T, len(rows) * T), (20, 16, 14))
    d = ImageDraw.Draw(img)
    for y, (label, ims) in enumerate(rows):
        d.text((6, y * T + T // 2 - 6), label, fill=(240, 220, 190))
        for x, im in enumerate(ims): img.paste(im, (LW + x * T, y * T))
    img.save(os.path.join(HERE, out), quality=86)

F = rep.get('frames', {})
play = [row('P_跳', 18, 'play: hop', F.get('play')), row('J_第3圈', 14, 'lap 3 (joy)', F.get('joy')), row('R_渐慢停下', 20, 'rit -> stop', F.get('rit')), row('R_鞠躬', 4, 'song end bow', F.get('bow'))]
# 每行最多 10 格：长的拆成两行
def split(rows, k=10):
    out = []
    for label, ims in rows:
        for i in range(0, len(ims), k): out.append((label if i == 0 else '', ims[i:i + k]))
    return out
sheet(split(play), f'strip_{dev}_放歌.jpg')
idle = [row(f'I_{n}', 5, n, [dict(act=f['act'], lift=f['lift']) for f in rep['idle'].get(n, [])]) for n in ['look', 'wash', 'nibble', 'flick', 'scratch', 'curl', 'glance', 'hop']]
sheet(idle, f'strip_{dev}_平时.jpg')
print('ok')
