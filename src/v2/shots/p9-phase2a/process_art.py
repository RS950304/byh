# [fb·p2a] Codex 原图 → 去品红底 → 裁边居中 → public/ui/postcard/（同 _production/process_assets.py 的抠图）
import sys
from pathlib import Path
from PIL import Image, ImageOps
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(ROOT / 'public/ui/postcard/_production'))
from process_assets import remove_chroma_key
OUT = ROOT / 'public/ui/postcard'
SPEC = {'look_walnut.png': (256, 256), 'look_ebony.png': (256, 256), 'look_peacock.png': (256, 256), 'key_ring.png': (256, 256), 'key_heart.png': (256, 256), 'sil_look.png': (384, 256), 'sil_bg.png': (384, 256)}
for name, size in SPEC.items():
    im = remove_chroma_key(Image.open(HERE / 'art_raw' / name))
    bbox = im.getchannel('A').point(lambda p: 255 if p > 32 else 0).getbbox()
    im = im.crop(bbox)
    k = .84 if name.startswith('sil') else .80
    fit = ImageOps.contain(im, (round(size[0] * k), round(size[1] * k)), Image.Resampling.LANCZOS)
    res = Image.new('RGBA', size)
    res.alpha_composite(fit, ((size[0] - fit.width) // 2, (size[1] - fit.height) // 2 if not name.startswith('sil') else size[1] - fit.height - 4))
    res.save(OUT / name, optimize=True)
    print(name, res.size, (OUT / name).stat().st_size)
# 联系表（深色、浅色底各一）
W = 8 * 140
sheet = Image.new('RGB', (W, 300), (18, 44, 42))
for i, name in enumerate(SPEC):
    im = Image.open(OUT / name); im.thumbnail((130, 130))
    sheet.paste(im, (i * 140 + 5, 10), im)
    lt = Image.new('RGB', (130, 130), (236, 242, 236)); lt.paste(im, (0, 0), im); sheet.paste(lt, (i * 140 + 5, 160))
sheet.save(HERE / '_art_contact.jpg', quality=88)
