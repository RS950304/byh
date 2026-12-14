// [sq4·2b] 只读试验（不改代码）：尾巴整根绕尾根的竖轴转 a（页面里临时改 Skin 的尾巴骨矩阵），看「尾巴的面正对默认机位」会不会更像目标图。
//   默认机位 + 420 像素（同 gate 的 B 机位）各拍一张。node src/v2/shots/p3-squirrel5b/tail_broadside.mjs
import { launch, open, frames, sleep, BASE, closeCam, HERE } from './_lib.mjs';
import path from 'node:path';
const browser = await launch(1440, 900);
const { page } = await open(browser, BASE + '?capture', { W: 1440, H: 900 });
await page.addStyleTag({ content: '#ui,#toast,#hint,#recv,.toolbar{display:none!important}' });
await frames(page, 20); await sleep(1000);
await page.evaluate(() => {
  const c = window.__v2.companion, sk = c.squirrel.skin, M4 = c.squirrel.root.matrix.constructor;
  c._u = c.update; c.update = () => {};
  const orig = sk._tailBones.bind(sk), nb = sk.bones.length, R = new M4(), T = new M4(), Ti = new M4(), m = new M4();
  window.__tailYaw = 0;
  sk._tailBones = function () {
    orig();
    if (!window.__tailYaw) return;
    const p = this.Crest[0].clone().applyMatrix4(this.hip.matrix);   // 尾根（root 本地）
    R.makeRotationY(window.__tailYaw); T.makeTranslation(p.x, p.y, p.z); Ti.makeTranslation(-p.x, -p.y, -p.z);
    const A = T.multiply(R).multiply(Ti);
    for (let i = 0; i < 24; i++) {
      const o = (nb + i) * 12, M = this.M, e = m.elements;
      e[0] = M[o]; e[1] = M[o + 1]; e[2] = M[o + 2]; e[3] = 0; e[4] = M[o + 3]; e[5] = M[o + 4]; e[6] = M[o + 5]; e[7] = 0; e[8] = M[o + 6]; e[9] = M[o + 7]; e[10] = M[o + 8]; e[11] = 0; e[12] = M[o + 9]; e[13] = M[o + 10]; e[14] = M[o + 11]; e[15] = 1;
      this._put(nb + i, m.premultiply(A));
    }
    T.identity();
  };
  sk.Mprev.fill(NaN);
});
const bbox = () => page.evaluate(() => {
  const v = window.__v2, cam = v.camera, g = v.companion.group, V3 = cam.position.constructor, p = new V3(); g.updateMatrixWorld(true);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  g.traverse((o) => { if (!o.isMesh || !o.visible) return; const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i += 2) { p.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).project(cam); const x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } });
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
});
const snap = async (name, pad) => { const b = await bbox(), m = Math.max(b.w, b.h) * pad; await page.screenshot({ path: path.join(HERE, name), clip: { x: Math.max(0, b.x - m), y: Math.max(0, b.y - m), width: b.w + 2 * m, height: b.h + 2 * m }, captureBeyondViewport: false }); return b; };
const out = {};
for (const a of [0, 0.7, -0.7, 1.2]) {
  await page.evaluate((a) => { window.__tailYaw = a; const c = window.__v2.companion; c.yawDev = 0; c._u(0, 0, 0); c.update = () => {}; c.squirrel.skin.Mprev.fill(NaN); c.squirrel.skin.update(); }, a);
  await page.evaluate(() => window.__v2.resetView && window.__v2.resetView());
  await frames(page, 30); await sleep(300);
  out['A' + a] = (await snap(`tb_A_${a}.png`, 0.18)).h;
  await page.evaluate(() => { const c = window.__v2.companion; c.yawDev = Math.PI - 0.2; c._u(0, 0, 0); c.update = () => {}; const P = c.squirrel.parts; P.neck.rotation.set(-0.16 - P.hip.rotation.x, 0, 0); c.squirrel.skin.Mprev.fill(NaN); c.squirrel.skin.update(); });
  await closeCam(page, { rel: 0.75, pol: 1.38, dist: 12.3, h: 0.95 }); await frames(page, 20); await sleep(200);
  out['B' + a] = (await snap(`tb_B_${a}.png`, 0.08)).h;
}
console.log(JSON.stringify(out));
await browser.close();
