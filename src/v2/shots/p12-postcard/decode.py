# 二维码可识别性：OpenCV 的 wechat_qrcode（微信开源的识别引擎）。模拟微信压图：长边缩到 1280 / 960 / 720 / 540，再存 JPEG q60 / q35；另加一档轻微模糊（手机拍屏）。
#   python decode.py <img...>   打印每档能不能解出、解出来是否和 report 里的链接一致
import sys, json, glob, io, os
import cv2, numpy as np
from PIL import Image, ImageFilter
det = cv2.wechat_qrcode_WeChatQRCode()
urls = {}
for rp in glob.glob('report_*.json'):
    r = json.load(open(rp, encoding='utf-8'))
    for k, c in r['cases'].items(): urls[('phone' if r['phone'] else 'desk') + '_' + k] = c['url']
def dec(pil):
    a = cv2.cvtColor(np.array(pil.convert('RGB')), cv2.COLOR_RGB2BGR)
    res, _ = det.detectAndDecode(a)
    return res[0] if res else None
bad = 0
for f in sys.argv[1:]:
    key = os.path.basename(f).replace('_postcard.jpg', '')
    want = urls.get(key)
    im = Image.open(f)
    row = []
    for L in (1440, 1280, 960, 720, 540):
        for q in (60, 35):
            s = L / max(im.size); t = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
            b = io.BytesIO(); t.save(b, 'JPEG', quality=q); t = Image.open(io.BytesIO(b.getvalue()))
            got = dec(t); okk = got is not None and (want is None or got == want)
            bad += not okk; row.append(f'{L}/q{q}:{"ok" if okk else "X"}')
    s = 960 / max(im.size); t = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.2))
    got = dec(t); okk = got is not None and (want is None or got == want); bad += not okk; row.append(f'960blur:{"ok" if okk else "X"}')
    print(key, len(want or ''), ' '.join(row))
print('FAIL' if bad else 'ALL OK', bad)
