from pathlib import Path
from PIL import Image, ImageFilter, ImageEnhance
HERE = Path(__file__).resolve().parent; ROOT = HERE.parents[3]
RAW = HERE / 'thumb_raw'
(ROOT / 'public/ui/presets').mkdir(parents=True, exist_ok=True)
for f in sorted(RAW.glob('*.png')):
    im = Image.open(f).convert('RGB')
    if f.stem.startswith('bg_'):
        W, H = im.size
        im = im.crop((0, 0, int(W * .34), int(H * .62)))          # 左上：没有盒子的一片背景
        im = im.resize((160, 192), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(5))
        im = ImageEnhance.Brightness(im).enhance(1.12)
        out = ROOT / 'public/ui/postcard' / f'{f.stem}.webp'; im.save(out, 'WEBP', quality=72)
    else:
        im = im.resize((320, 240), Image.Resampling.LANCZOS)
        out = ROOT / 'public/ui/presets' / f'{f.stem}.webp'
        q = 74
        while True:
            im.save(out, 'WEBP', quality=q, method=6)
            if out.stat().st_size <= 16000 or q <= 40: break
            q -= 6
    print(out.name, out.stat().st_size)
