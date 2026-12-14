// [sq4·2w] 用户 12-04「更像雪地松鼠，整体白一点，现在偏黄」：?coat=w1|w2|w3 三档冬毛色表 vs 当前（2g），默认机位 x3 裁切 + 420 像素 3/4
import { launch, open, frames, sleep, BASE, closeCam } from '../p3-squirrel6g/_lib.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const bbox = (page) => page.evaluate(() => {
  const v = window.__v2, cam = v.camera, g = v.companion.group, V3 = cam.position.constructor, p = new V3();
  g.updateMatrixWorld(true); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  g.traverse((o) => { if (!o.isMesh || !o.visible) return; const P = o.geometry.attributes.position;
    for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
      if (o.name === 'limbs' && p.distanceTo(o.parent.children.find((c) => c.name === 'nut').getWorldPosition(new V3())) < 0.02) continue;
      p.project(cam); const x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } });
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; });
async function freeze(page, hf) { await page.evaluate((hf) => { const c = window.__v2.companion; if (!c._u) c._u = c.update; c.update = () => {};
  if (hf) { c.yawDev = Math.PI - 0.2; c._u(0, 0, 0); c.update = () => {}; const P = c.squirrel.parts; P.neck.rotation.set(-0.16 - P.hip.rotation.x, 0, 0); P.neck.updateMatrixWorld(true);
    const sk = c.squirrel.skin; if (c.squirrel.rig.tailYaw) { sk.restYaw = -c.squirrel.rig.tailYaw * Math.cos(0.1); sk.Mprev.fill(NaN); sk.update(); } } }, hf); }
const crop = (page, name, b, pad, scale) => { const m = Math.max(b.w, b.h) * pad;
  return page.screenshot({ path: path.join(HERE, name), type: 'png', clip: { x: Math.max(0, b.x - m), y: Math.max(0, b.y - m), width: b.w + 2 * m, height: b.h + 2 * m, scale }, captureBeyondViewport: false }); };
const VS = (process.env.VS || 'g,w1,w2,w3').split(',');
const Q = (v) => v === 'cur' ? '' : v.split('+').map((t) => t.startsWith('r') ? '&rim=' + t.slice(1) : t === 'F0' ? '&fur=0' : t.startsWith('B') ? '&boost=' + t.slice(1) : t.startsWith('S') ? '&strand=' + t.slice(1).replace(/_/g, ',') : '&coat=' + t).join('');
for (const v of VS) {
  const browser = await launch(1440, 900);
  const { page, errs } = await open(browser, BASE + '?capture' + Q(v), { W: 1440, H: 900 });
  await page.addStyleTag({ content: '#ui,#toast,#hint,#recv,.toolbar{display:none!important}' });
  await frames(page, 20); await sleep(1000); await freeze(page, false); await frames(page, 4);
  await crop(page, `${v}_A.png`, await bbox(page), 0.5, 3);
  await freeze(page, true); let dist = 4.2, b;
  for (let k = 0; k < 3; k++) { await closeCam(page, { rel: 0.75, pol: 1.38, dist, h: 0.95 }); await frames(page, 6); b = await bbox(page); dist *= b.h / 420; }
  await closeCam(page, { rel: 0.75, pol: 1.38, dist, h: 0.95 }); await frames(page, 20); await sleep(200);
  await crop(page, `${v}_B.png`, await bbox(page), 0.08, 1);
  const inf = await page.evaluate(() => { const r = window.__v2.composer.renderer; return { programs: r.info.programs.length, tris: r.info.render.triangles, calls: r.info.render.calls }; }).catch(() => null);
  await browser.close(); console.log(v, 'ok', JSON.stringify(inf), errs.filter((e) => !/api/.test(e)).slice(0, 4).join(' | '));
}
