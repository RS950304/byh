// [sq3] 松鼠和小狐狸并排（同一机位、同一距离；狐狸 = 岛上小住客同款模型，坐姿，缩放到和松鼠一样的坐高）→ cmp_fox.jpg
//   node src/v2/shots/p3-squirrel3/fox.mjs [out.jpg]
import { launch, open, frames, sleep, BASE, shot, rimCam } from './_lib.mjs';
const name = process.argv[2] || 'cmp_fox.jpg';
const browser = await launch(1280, 960);
const { page, errs } = await open(browser, BASE + '?capture', { W: 1280, H: 960 });
await page.addStyleTag({ content: '#ui,#toast,#hint{display:none!important}' });
await frames(page, 20); await sleep(1200);
const info = await page.evaluate(async () => {
  const v = window.__v2, T = v.ctx.THREE, c = v.companion, r = c.squirrel.root;
  const { buildGuest } = await import('/lab/props/guest.js');
  const fox = buildGuest({ low: v.LOW });
  fox.userData.applyState({ pose: 1, ear: 1 });
  const box = new T.Box3().setFromObject(c.squirrel.parts.head); const sqTop = box.max.y - r.position.y;
  const foxH = 0.98;   // 小狐狸坐姿头顶（不算耳）≈ 0.98（guest.js：耳尖 1.13）
  const az = -0.42, R = 8.3;
  fox.scale.setScalar(sqTop / foxH);
  fox.position.set(Math.sin(az) * R, r.position.y, Math.cos(az) * R);
  fox.rotation.y = az + Math.PI / 2 - 0.5;
  v.caseRig.add(fox);
  c.doAct('glance');
  return { sqTop: +sqTop.toFixed(3), foxScale: +(sqTop / foxH).toFixed(3), programs: v.ctx.renderer.info.programs.length };
});
await rimCam(page, { az0: -0.28, azc: -0.22, pol: 1.36, dist: 9.2, h: 1.15 });
await sleep(2300);
await page.evaluate(() => { const c = window.__v2.companion; c._u = c.update; c.update = () => {}; });
await frames(page, 4);
await shot(page, name);
info.programsAfter = await page.evaluate(() => window.__v2.ctx.renderer.info.programs.length);
console.log(JSON.stringify({ ...info, errs: errs.slice(0, 5) }));
await browser.close();
