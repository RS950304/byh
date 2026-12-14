# [sq4·2g] 盲评用的干净图：2g（本目录 v8）和 2f（p3-squirrel6e 的 v7f），各 136 / 420 两档；无标注、随机文件名。
#   同一档两个版本裁同样大小的框（取两版包围框的最大宽 / 高，各自以自己的包围框中心为中心）→ 图的尺寸不泄露是哪一版。
#   136 档另给一张 ×3 放大。对照表 p3-squirrel6g/_key.json（不在 blind/ 里，只把 blind/ 给评审）。
import json, os, secrets
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'blind'); os.makedirs(OUT, exist_ok=True)
for f in os.listdir(OUT): os.remove(os.path.join(OUT, f))
G = json.load(open(os.path.join(HERE, '../p3-squirrel6e/gate.json'), encoding='utf-8')); G.update(json.load(open(os.path.join(HERE, 'gate.json'), encoding='utf-8')))
VERS = {'2g': 'v8', '2f': 'v7f'}
DIR = {'v8': HERE, 'v7f': os.path.join(HERE, '../p3-squirrel6e')}
items = []
for size, shot, pad in [('136', 'A', 0.18), ('420', 'B', 0.06)]:
    boxes = {lab: G[v][shot]['box'] for lab, v in VERS.items()}
    W = round(max(b[2] for b in boxes.values()) + 2 * pad * max(max(b[2], b[3]) for b in boxes.values()))
    H = round(max(b[3] for b in boxes.values()) + 2 * pad * max(max(b[2], b[3]) for b in boxes.values()))
    for lab, v in VERS.items():
        x, y, w, h = boxes[lab]; cx, cy = x + w / 2, y + h / 2
        full = Image.open(os.path.join(DIR[v], f'{v}_{shot}_full.png')).convert('RGB')
        crop = full.crop((round(cx - W / 2), round(cy - H / 2), round(cx - W / 2) + W, round(cy - H / 2) + H))
        items.append((lab, size, '1x', crop))
        if size == '136': items.append((lab, size, 'x3', crop.resize((W * 3, H * 3), Image.LANCZOS)))
key = {}
for lab, size, scale, im in sorted(items, key=lambda _: secrets.randbits(32)):
    name = secrets.token_hex(4) + '.png'
    im.save(os.path.join(OUT, name)); key[name] = {'version': lab, 'size': size, 'scale': scale, 'px': list(im.size)}
json.dump(key, open(os.path.join(HERE, '_key.json'), 'w'), indent=1)
print(len(key), 'images ->', OUT); print(json.dumps(key, indent=1))
