# [sq3] 拼对照图 / 姿态表 / 动作条。python src/v2/shots/p3-squirrel3/compose.py
import os, glob, json
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../../..'))
REF = os.path.join(ROOT, 'lab/review/round11-松鼠/refs')
J = lambda *a: os.path.join(HERE, *a)

def fit(im, h):
    return im.resize((round(im.width * h / im.height), h), Image.LANCZOS)
def label(im, text):
    d = ImageDraw.Draw(im); d.rectangle([0, im.height - 26, im.width, im.height], fill=(0, 0, 0)); d.text((8, im.height - 21), text, fill=(255, 230, 190)); return im
def crop_box(im, cx, cy, w, h):
    x0 = max(0, int(cx - w / 2)); y0 = max(0, int(cy - h / 2)); return im.crop((x0, y0, min(im.width, x0 + w), min(im.height, y0 + h)))

# 1 参考近景 | 游戏近景（裁成和参考一样的 3:2）
if os.path.exists(J('game_close_34.jpg')):
    ref = Image.open(os.path.join(REF, '松鼠_近景.png')).convert('RGB')
    g = Image.open(J('game_close_34.jpg')).convert('RGB')
    g = crop_box(g, g.width / 2, g.height * 0.46, g.width, int(g.width / 1.5))
    H = 640
    a, b = label(fit(ref, H), 'reference: refs/松鼠_近景.png'), label(fit(g, H), 'in game [sq3]: 3/4 proud sit, island lamps (v2.html, close camera outside the dome)')
    out = Image.new('RGB', (a.width + b.width + 12, H), (20, 16, 14)); out.paste(a, (0, 0)); out.paste(b, (a.width + 12, 0))
    out.save(J('cmp_ref_close.jpg'), quality=90)

# 3 姿态表（2×3）
ps = sorted(glob.glob(J('pose_*.jpg')))
if ps:
    names = ['sit', 'nibble cone', 'mid-hop', 'proud sit', 'curl-doze', 'bow']
    tiles = []
    for i, f in enumerate(ps):
        im = Image.open(f).convert('RGB'); im = crop_box(im, im.width / 2, im.height * 0.47, int(im.width * 0.66), int(im.height * 0.86))
        tiles.append(label(fit(im, 440), names[i] if i < len(names) else os.path.basename(f)))
    tw = max(t.width for t in tiles)
    out = Image.new('RGB', (tw * 3 + 16, 440 * 2 + 8), (20, 16, 14))
    for i, t in enumerate(tiles): out.paste(t, ((i % 3) * (tw + 8), (i // 3) * 448))
    out.save(J('poses.jpg'), quality=88)

# 动作条：一跳（带每帧的状态）、啃松果
def strip(sub, js, key, name, cols, title, crop):
    fs = sorted(glob.glob(J(sub, 'f*.jpg')))
    if not fs: return
    meta = json.load(open(J(js), encoding='utf-8')).get('stripFrames', [])
    tiles = []
    for i, f in enumerate(fs):
        im = Image.open(f).convert('RGB')
        im = crop_box(im, im.width * crop[0], im.height * crop[1], int(im.width * crop[2]), int(im.height * crop[3]))
        im = fit(im, 230)
        m = meta[i] if i < len(meta) else {}
        h = m.get('hop') or {}
        txt = f"t={m.get('t', 0):.2f}s {h.get('kind') or m.get('act') or ''} lift {h.get('lift', 0):.3f} sq {h.get('sq', 0):+.2f}" if key == 'hop' else f"t={m.get('t', 0):.2f}s"
        tiles.append(label(im, txt))
    tw = tiles[0].width
    rows = (len(tiles) + cols - 1) // cols
    out = Image.new('RGB', (tw * cols, 230 * rows + 30), (20, 16, 14))
    ImageDraw.Draw(out).text((8, 8), title, fill=(240, 220, 190))
    for i, t in enumerate(tiles): out.paste(t, ((i % cols) * tw, 30 + (i // cols) * 230))
    out.save(J(name), quality=88)

strip('_hopf', 'motion_hop.json', 'hop', 'strip_hop.jpg', 9, 'one hop, 1/30 s per frame: anticipation crouch (sq<0) -> push-off stretch (sq>0, heels up) -> airborne, tail lags -> paws land first -> landing squash -> tail settles', (0.56, 0.5, 0.78, 0.9))
strip('_nibf', 'motion_nibble.json', 'nib', 'strip_nibble.jpg', 7, 'nibble, 1/4 s per frame: picks the cone up, both paws hold it at the mouth and turn it in steps (one paw lets go and regrips per step), jaw chews, nose twitches', (0.5, 0.45, 0.6, 0.75))
print('composed')
