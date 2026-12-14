// [sq4·2e] 尾巴在屏上的比例（420 像素 3/4，同 gate 的 B 机位）：尾巴的高 / 宽 vs 坐高（头顶到脚底，不含尾巴、耳簇）/ 后腿总宽（身子网格的屏上宽）
import { launch, open, frames, sleep, BASE, closeCam } from './_lib.mjs';
const browser = await launch(1440, 900);
const { page } = await open(browser, BASE + '?capture' + (process.argv[2] || ''), { W: 1440, H: 900 });
await frames(page, 20); await sleep(1000);
await page.evaluate(() => { const c = window.__v2.companion; c._u = c.update; c.update = () => {}; c.yawDev = Math.PI - 0.2; c._u(0, 0, 0); c.update = () => {}; const P = c.squirrel.parts; P.neck.rotation.set(-0.16 - P.hip.rotation.x, 0, 0); const sk = c.squirrel.skin; if (c.squirrel.rig.tailYaw) { sk.restYaw = -c.squirrel.rig.tailYaw * Math.cos(0.1); sk.Mprev.fill(NaN); sk.update(); } });
await closeCam(page, { rel: 0.75, pol: 1.38, dist: 11.6, h: 0.95 }); await frames(page, 20);
const r = await page.evaluate(() => {
  const v = window.__v2, cam = v.camera, c = v.companion, sq = c.squirrel, V3 = cam.position.constructor, p = new V3();
  c.group.updateMatrixWorld(true);
  const box = () => ({ x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 });
  const add = (b, o, i) => { p.fromBufferAttribute(o.geometry.attributes.position, i).applyMatrix4(o.matrixWorld).project(cam); const x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); };
  const tail = box(), body = box(), sit = box();
  const L = sq.parts.limbs, B = sq.skin.sk.B, nb = sq.skin.bones.length;
  for (let i = 0; i < L.geometry.attributes.position.count; i++) { if (B[i * 2] >= nb) add(tail, L, i); else add(sit, L, i); }
  const bd = sq.parts.body; for (let i = 0; i < bd.geometry.attributes.position.count; i++) { add(body, bd, i); add(sit, bd, i); }
  const hd = sq.parts.head; const hp = hd.geometry.attributes.position;
  for (let i = 0; i < hp.count; i++) { p.fromBufferAttribute(hp, i); if (p.y < 0.115) add(sit, hd, i); }   // 头：耳簇以下（头本地 y < 0.115 ≈ 头顶）
  const W = (b) => b.x1 - b.x0, H = (b) => b.y1 - b.y0;
  return { tailH: H(tail), tailW: W(tail), sitH: H(sit), haunchW: W(body), ratioH: +(H(tail) / H(sit)).toFixed(3), ratioW: +(W(tail) / W(body)).toFixed(3) };
});
console.log(JSON.stringify(r));
await browser.close();
