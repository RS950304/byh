# [sq4] N4D 松鼠资产打包：assets-src/n4d-squirrel/<ready|blender>/*.glb → public/companion/squirrel-n4d.bin（运行时 sculpt.js 读）
#   只要形体：位置（按包围盒量化成 u16）+ 三角索引（u16）+ 每顶点 u8×3（头 / 躯干 = N4D 基础色，运行时取奶白 / 深色遮罩；
#   尾巴 = 有 COLOR_0 就是 Blender 写的霜边遮罩（R 0..1，G 保留，B 写 1 作标记），没有就全 0 → 运行时按位置算霜边）。
#   不带贴图、不带法线（运行时按焊接后的网格重算平滑法线）、不带 UV。UV 接缝处的重复顶点按位置焊接。
#   [sq4·2d] 加尾巴：tail（电脑档）、tailLo（手机档）、tailLine（中心线，float32 原样）。
#   python src/v2/companion/n4d/pack.py [--tail ready|blender]   （尾巴从哪个目录取；头 / 躯干固定 ready/）
import io, json, os, struct, sys
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../..'))
SRCDIR = os.path.join(ROOT, 'assets-src/n4d-squirrel')
TAILDIR = sys.argv[sys.argv.index('--tail') + 1] if '--tail' in sys.argv else 'ready'
ONLY_TAIL = '--only-tail' in sys.argv   # A/B 用：只打尾巴（python pack.py --tail ready --only-tail → squirrel-tail-ready.bin，?tail=ready 时才下）
OUT = os.path.join(ROOT, 'public/companion/' + (f'squirrel-tail-{TAILDIR}.bin' if ONLY_TAIL else 'squirrel-n4d.bin'))
PARTS = ([] if ONLY_TAIL else [('head', 'ready/squirrel-head.glb', 'tex'), ('torso', 'ready/squirrel-torso.glb', 'tex')]) +         [('tail', f'{TAILDIR}/squirrel-tail.glb', 'frost'), ('tailLo', f'{TAILDIR}/squirrel-tail-lod1.glb', 'frost')]
NUL = bytes(1)


def load(fn):
    b = open(fn, 'rb').read()
    L = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + L]); bo = 20 + L + 8
    def view(k):
        v = j['bufferViews'][k]; o = bo + v.get('byteOffset', 0); return b[o:o + v['byteLength']]
    def acc(k):
        a = j['accessors'][k]; v = j['bufferViews'][a['bufferView']]; o = bo + v.get('byteOffset', 0) + a.get('byteOffset', 0)
        n = {'VEC4': 4, 'VEC3': 3, 'VEC2': 2, 'SCALAR': 1}[a['type']]
        dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a['componentType']]
        x = np.frombuffer(b[o:o + a['count'] * n * np.dtype(dt).itemsize], dtype=dt)
        x = x.reshape(a['count'], n) if n > 1 else x
        if a.get('normalized') and dt != np.float32: x = x.astype(np.float64) / np.iinfo(dt).max
        return x
    prim = j['meshes'][0]['primitives'][0]
    at = prim['attributes']
    P = acc(at['POSITION']).astype(np.float64)
    I = acc(prim['indices']).astype(np.int64)
    UV = acc(at['TEXCOORD_0']).astype(np.float64) if 'TEXCOORD_0' in at else None
    COL = acc(at['COLOR_0']).astype(np.float64) if 'COLOR_0' in at else None
    img = None
    try:
        tex = j['materials'][0]['pbrMetallicRoughness']['baseColorTexture']['index']
        img = np.asarray(Image.open(io.BytesIO(view(j['images'][j['textures'][tex]['source']]['bufferView']))).convert('RGB'), dtype=np.float64) / 255
    except (KeyError, IndexError):
        pass
    return P, UV, I, img, COL


def sample(img, uv):
    H, W, _ = img.shape
    x = np.clip(uv[:, 0] * W - 0.5, 0, W - 1.001); y = np.clip(uv[:, 1] * H - 0.5, 0, H - 1.001)   # glTF：UV 原点在左上
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int); fx = (x - x0)[:, None]; fy = (y - y0)[:, None]
    return img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x0 + 1] * fx * (1 - fy) + img[y0 + 1, x0] * (1 - fx) * fy + img[y0 + 1, x0 + 1] * fx * fy


def block(out, name):
    nm = name.encode()
    out += struct.pack('<B', len(nm)) + nm
    out += NUL * ((-len(out)) % 4)


out = bytearray(b'SQ4' + NUL + struct.pack('<II', 2, len(PARTS) + 1))   # 版本 2
for name, fn, kind in PARTS:
    P, UV, I, img, COL = load(os.path.join(SRCDIR, fn))
    if kind == 'tex':
        col = sample(img, UV)
    elif COL is not None:
        col = np.zeros((len(P), 3)); col[:, 0] = COL[:, 0]; col[:, 1] = COL[:, 1]; col[:, 2] = 1
    else:
        col = np.zeros((len(P), 3))
    q = np.round(P * 1e5).astype(np.int64)
    u, first, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
    inv = inv.reshape(-1)
    nV = len(u)
    Pw = P[first]
    Cw = np.zeros((nV, 3)); cnt = np.zeros(nV)
    np.add.at(Cw, inv, col); np.add.at(cnt, inv, 1); Cw /= cnt[:, None]
    Iw = inv[I].reshape(-1, 3)
    Iw = Iw[(Iw[:, 0] != Iw[:, 1]) & (Iw[:, 1] != Iw[:, 2]) & (Iw[:, 0] != Iw[:, 2])].reshape(-1)
    lo, hi = Pw.min(0), Pw.max(0)
    Pq = np.round((Pw - lo) / (hi - lo) * 65535).astype(np.uint16)
    Cq = np.round(np.clip(Cw, 0, 1) * 255).astype(np.uint8)
    block(out, name)
    out += struct.pack('<II', nV, len(Iw)) + struct.pack('<6f', *lo, *hi)
    out += Pq.tobytes()
    out += Iw.astype(np.uint16).tobytes()
    out += Cq.tobytes()
    out += NUL * ((-len(out)) % 4)
    note = '' if kind == 'tex' else ('COLOR_0 frost mask' if COL is not None else 'no COLOR_0 -> positional frost')
    print(name, fn, 'verts', nV, 'tris', len(Iw) // 3, 'bbox', lo.round(4), hi.round(4), note)
# 尾巴中心线：'tailLine' 块，nV = 点数、nI = 0，位置 float32 原样（不量化），没有颜色
clf = os.path.join(SRCDIR, TAILDIR, 'squirrel-tail-centerline.json')
if not os.path.exists(clf): clf = os.path.join(SRCDIR, 'ready/squirrel-tail-centerline.json')
cl = json.load(open(clf, encoding='utf-8'))
pts = np.array(cl['points'], dtype=np.float32)
block(out, 'tailLine')
out += struct.pack('<II', len(pts), 0) + struct.pack('<6f', *pts.min(0), *pts.max(0))
out += pts.tobytes()
out += NUL * ((-len(out)) % 4)
print('tailLine', len(pts), 'points from', os.path.relpath(clf, SRCDIR), '; insertion', cl['insertionDirection'])
os.makedirs(os.path.dirname(OUT), exist_ok=True)
open(OUT, 'wb').write(out)
import gzip
print('bytes', len(out), 'gzip', len(gzip.compress(bytes(out), 9)), '->', OUT, '| tail from', TAILDIR)
