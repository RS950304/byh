# [bg2·12-09] 候选原图 → 预览 webp（和 assets-src/bg-desk/export.py 同一套后期：整体压 10% + 柔和暗角 + 柔化 1.5 px），给 cand.mjs 运行时换图用。
#   python -I src/v2/shots/p25-bg2/prev.py      读 assets-src/bg2/cand/*.png → 写 assets-src/bg2/prev/<名>.webp（横 1600 宽 / 竖 900×1350）
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
ROOT = Path(__file__).resolve().parents[4]
SRC = ROOT / 'assets-src/bg2/cand'; OUT = ROOT / 'assets-src/bg2/prev'; OUT.mkdir(parents=True, exist_ok=True)
def grade(im, cy):
    a = np.asarray(im.convert('RGB')).astype(np.float32) / 255
    H, W = a.shape[:2]; yy, xx = np.mgrid[0:H, 0:W]
    r = np.sqrt(((xx / W - 0.5) * 1.25) ** 2 + ((yy / H - cy)) ** 2)
    vig = 1.0 - 0.36 * np.clip((r - 0.24) / 0.5, 0, 1) ** 1.6
    a = a * 0.9 * vig[..., None]
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5))
for f in sorted(SRC.glob('*.png')):
    im = Image.open(f); W, H = im.size
    v = H > W
    g = grade(im, 0.44 if v else 0.46).resize((900, 1350) if v else (1600, round(1600 * H / W)), Image.LANCZOS)
    p = OUT / f'{f.stem}.webp'; g.save(p, 'WEBP', quality=72, method=6)
    print(p.name, g.size, p.stat().st_size // 1024, 'KB')
