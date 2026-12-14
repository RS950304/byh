# [fb·F1] 新明信片的二维码能不能扫：微信开源的识别引擎（OpenCV wechat_qrcode），模拟微信压图：
#   长边缩到 1440 / 1280 / 960 / 720 / 540，各存 JPEG q60 / q35，另加一档 960 + 轻微模糊（手机拍屏）。
#   读 docs/反馈五条方案/F1/qr_<dev>_<n>.jpg 和 check_<dev>.json 里的链接（f1-check.mjs 产出）。
#   python -I src/v2/shots/p20-feedback/f1-decode.py   → 打印每张每档、写 F1/qr_decode.json。
#   过线 = 长边 1440 / 1280 / 960 / 720 四档（q60、q35）全过（微信发图一般压到 1080–1280）；540 档、「960 + 模糊」只记录不卡
import io, json, os, glob
import cv2, numpy as np
from PIL import Image, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__))
D = os.path.abspath(os.path.join(HERE, '../../../../docs/反馈五条方案/F1'))
det = cv2.wechat_qrcode_WeChatQRCode()
def dec(pil):
    res, _ = det.detectAndDecode(cv2.cvtColor(np.array(pil.convert('RGB')), cv2.COLOR_RGB2BGR))
    return res[0] if res else None
TIERS = [(L, q) for L in (1440, 1280, 960, 720, 540) for q in (60, 35)]
out, bad = {}, 0
for dev in ('desk', 'phone'):
    cp = os.path.join(D, f'check_{dev}.json')
    if not os.path.exists(cp): continue
    urls = json.load(open(cp, encoding='utf-8'))['data']['urls']
    for f in sorted(glob.glob(os.path.join(D, f'qr_{dev}_*.jpg'))):
        k = os.path.basename(f)[len(f'qr_{dev}_'):-4]
        want = urls.get(k)
        im = Image.open(f)
        row = {}
        for L, q in TIERS:
            s = L / max(im.size); t = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
            b = io.BytesIO(); t.save(b, 'JPEG', quality=q); t = Image.open(io.BytesIO(b.getvalue()))
            row[f'{L}q{q}'] = dec(t) == want
        s = 960 / max(im.size); t = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.2))
        row['960blur'] = dec(t) == want
        need = all(v for kk, v in row.items() if kk.startswith(('1440q', '1280q', '960q', '720q')))
        bad += not need
        out[f'{dev}_{k}'] = {'urlLen': len(want or ''), 'pass720': need, 'tiers': row}
        print(f'{dev:5} {k:5} len={len(want or ""):4}', ' '.join(f'{kk}:{"ok" if v else "X"}' for kk, v in row.items()), 'PASS' if need else 'FAIL')
json.dump(out, open(os.path.join(D, 'qr_decode.json'), 'w'), indent=1)
print('ALL PASS (>= 720)' if not bad else f'FAIL {bad}')
