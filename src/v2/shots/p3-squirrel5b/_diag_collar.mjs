// [sq4·2c] 诊断：头和围脖之间那圈深色是什么 —— 平时（默认机位拉近）和跳的第 6 帧，逐项：原样 / 松鼠不收月光阴影 / 藏头（看颈那截）/ 颈那截涂红
import { launch, open, frames, sleep, BASE, shot, closeCam } from './_lib.mjs';
const browser = await launch(1280, 960);
const { page } = await open(browser, BASE + '?capture', { W: 1280, H: 960 });
await page.addStyleTag({ content: '#ui,#toast,#hint,#recv,.toolbar{display:none!important}' });
await frames(page, 20); await sleep(1000);
await page.evaluate(() => { const c = window.__v2.companion; c._u = c.update; c.update = () => {}; window.__step = (dt) => c._u(dt, 0, 0); for (let i = 0; i < 120; i++) window.__step(1 / 60); });
const neck = () => page.evaluate(() => { const v = window.__v2, P = v.companion.squirrel.parts, w = P.neck.getWorldPosition(v.camera.position.clone()).project(v.camera); return { x: (w.x + 1) / 2 * innerWidth, y: (1 - w.y) / 2 * innerHeight }; });
const variants = async (tag) => {
  const n = await neck(), clip = { x: n.x - 150, y: n.y - 120, width: 300, height: 240 };
  await shot(page, `_col_${tag}_0.png`, clip);
  await page.evaluate(() => window.__v2.companion.group.traverse((o) => { if (o.isMesh) o.receiveShadow = false; })); await frames(page, 3);
  await shot(page, `_col_${tag}_1noshadow.png`, clip);
  await page.evaluate(() => window.__v2.companion.group.traverse((o) => { if (o.isMesh) o.receiveShadow = true; }));
  await page.evaluate(() => { window.__v2.companion.squirrel.parts.head.visible = false; }); await frames(page, 3);
  await shot(page, `_col_${tag}_2nohead.png`, clip);
  await page.evaluate(() => { window.__v2.companion.squirrel.parts.head.visible = true; window.__v2.companion.squirrel.parts.body.visible = false; }); await frames(page, 3);
  await shot(page, `_col_${tag}_3nobody.png`, clip);
  await page.evaluate(() => { window.__v2.companion.squirrel.parts.body.visible = true; }); await frames(page, 3);
};
await closeCam(page, { rel: -0.9, dist: 6, pol: 1.3, h: 1.4, follow: true }); await frames(page, 20);
await variants('sit');
await page.evaluate(() => { window.__v2.companion.doAct('hop'); for (let t = 0; t < 0.7; t += 1 / 120) window.__step(1 / 120); }); await frames(page, 10);
await variants('hop');
await browser.close();
