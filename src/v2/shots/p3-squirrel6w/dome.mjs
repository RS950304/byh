// 用户 12-04：罩子太低、里面挤 → 罩高对比（默认机位整幅：电脑 1440×900、手机 390×844）
import { launch, open, frames, sleep, BASE } from '../p3-squirrel6g/_lib.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
for (const d of (process.env.DS || 'hemi,hemi12,hemi135,tall').split(',')) {
  for (const [W, H, ph] of [[1440, 900, false], [390, 844, true]]) {
    const browser = await launch(W, H);
    const { page, errs } = await open(browser, BASE + '?capture&dome=' + d, { W, H, phone: ph });
    await page.addStyleTag({ content: '#toast,#hint,#recv{display:none!important}' });
    await frames(page, 30); await sleep(1500);
    await page.screenshot({ path: path.join(HERE, `dome_${d}_${ph ? 'phone' : 'desk'}.jpg`), type: 'jpeg', quality: 90 });
    const h = await page.evaluate(() => { const v = window.__v2, cam = v.camera, g = v.companion.group, p = new cam.position.constructor(); g.updateMatrixWorld(true); let y0 = 1e9, y1 = -1e9;
      g.traverse((o) => { if (!o.isMesh || !o.visible) return; const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i += 7) { p.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).project(cam); const y = (1 - p.y) / 2 * innerHeight; y0 = Math.min(y0, y); y1 = Math.max(y1, y); } });
      return +(y1 - y0).toFixed(1); });
    console.log(d, ph ? 'phone' : 'desk', 'squirrel px', h);
    if (errs.length) console.log(d, errs.slice(0, 3));
    await browser.close();
  }
  console.log(d, 'ok');
}
