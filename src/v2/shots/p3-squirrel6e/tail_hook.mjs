// [sq4·2f] 找尾巴问号的摆法：仰角 × 静止偏转 × 放大，各拍默认机位（×3）和 420 像素 3/4，看问号的钩和缺口能不能在轮廓上读出来
import { launch, open, frames, sleep, BASE, closeCam, HERE } from './_lib.mjs';
import path from 'node:path';
const combos = JSON.parse(process.argv[2] || '[[0.17,1.14,0.7],[0.12,1.14,0.7],[0.08,1.14,0.7],[0.12,1.14,0.95],[0.08,1.14,0.95],[0.15,1.08,0.7]]');
const bbox = (page) => page.evaluate(() => {
  const v = window.__v2, cam = v.camera, g = v.companion.group, V3 = cam.position.constructor, p = new V3(); g.updateMatrixWorld(true);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  g.traverse((o) => { if (!o.isMesh || !o.visible) return; const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i += 2) { p.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).project(cam); const x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } });
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
});
const snap = async (page, name, pad, scale) => { const b = await bbox(page), m = Math.max(b.w, b.h) * pad; await page.screenshot({ path: path.join(HERE, name), clip: { x: b.x - m, y: b.y - m, width: b.w + 2 * m, height: b.h + 2 * m, scale }, captureBeyondViewport: false }); };
for (const [pitch, scale, yaw] of combos) {
  const browser = await launch(1440, 900);
  const { page } = await open(browser, BASE + `?capture&tailSeat=${pitch},${scale}`, { W: 1440, H: 900 });
  await page.addStyleTag({ content: '#ui,#toast,#hint,#recv,.toolbar{display:none!important}' });
  await frames(page, 20); await sleep(1000);
  await page.evaluate((yaw) => { const c = window.__v2.companion; c.squirrel.rig.tailYaw = yaw; c._u = c.update; for (let i = 0; i < 30; i++) c._u(1 / 60, 0, 0); c.update = () => {}; }, yaw);
  await frames(page, 4);
  const tag = `${pitch}_${scale}_${yaw}`;
  await snap(page, `_hook_A_${tag}.png`, 0.12, 3);
  await page.evaluate(() => { const c = window.__v2.companion; c.yawDev = Math.PI - 0.2; c._u(0, 0, 0); c.update = () => {}; const P = c.squirrel.parts; P.neck.rotation.set(-0.16 - P.hip.rotation.x, 0, 0); const sk = c.squirrel.skin; sk.restYaw = -c.squirrel.rig.tailYaw * Math.cos(0.1); sk.Mprev.fill(NaN); sk.update(); });
  await closeCam(page, { rel: 0.75, pol: 1.38, dist: 11.45, h: 0.95 }); await frames(page, 20);
  await snap(page, `_hook_B_${tag}.png`, 0.06, 1);
  await browser.close();
}
