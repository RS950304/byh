// 陪伴角色大小 / 位置比方案：默认机位全景（电脑 + 手机），量脸的像素高、有没有穿进罩子、挡不挡钥匙
//   node src/v2/shots/p3-ritual/size.mjs [--phone] az,r,s az,r,s ...
import { launch, open, shot, frames, sleep, BASE, writeJSON } from './_lib.mjs';
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const cands = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const browser = await launch(W, H);
const out = [];
for (const c of cands) {
  const { page, errs } = await open(browser, BASE + '?capture&cmp=' + c, { phone, W, H });
  await frames(page, 20); await sleep(1500);
  const m = await page.evaluate(() => {
    const v = window.__v2, T = v.ctx.THREE, g = v.companion.group, RD = 7.8, BT = -0.38;
    g.updateMatrixWorld(true);
    const inv = new T.Matrix4().copy(v.caseRig.matrixWorld).invert(), p = new T.Vector3();
    let pen = 0, outR = 0; const box = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
    g.traverse((o) => { if (!o.isMesh) return; const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i += 3) {
      p.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
      const s = p.clone().project(v.camera); const x = (s.x + 1) / 2 * innerWidth, y = (1 - s.y) / 2 * innerHeight;
      if (o.parent && o.parent.name !== 'companion-crank' && o.name !== 'post') { box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y); }
      p.applyMatrix4(inv); const r = Math.hypot(p.x, p.z), h = p.y - BT; const dr = h < RD ? Math.sqrt(RD * RD - h * h) : 0;
      pen = Math.max(pen, dr - r); outR = Math.max(outR, r); } });
    const k = v.keyScreen();
    return { pen: +pen.toFixed(3), outR: +outR.toFixed(2), mouse: { w: Math.round(box.x1 - box.x0), h: Math.round(box.y1 - box.y0), x0: Math.round(box.x0), y0: Math.round(box.y0) }, key: { x: Math.round(k.x), y: Math.round(k.y) } };
  });
  await shot(page, `size_${phone ? 'phone' : 'desk'}_${c.replace(/,/g, '_')}.jpg`);
  out.push({ c, ...m, errs: errs.slice(0, 3) });
  await page.close();
}
writeJSON(`size_${phone ? 'phone' : 'desk'}.json`, out);
console.log(JSON.stringify(out));
await browser.close();
