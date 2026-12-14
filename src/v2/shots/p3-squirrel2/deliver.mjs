// [sq2] 对照图 + 姿态表：
//   cmp_ref_close.jpg  参考近景 | 游戏里同姿态（骄傲地坐着、3/4、头转向你）的近景，岛上的光
//   cmp_fox.jpg        松鼠和小狐狸并排：同一个近景机位、同一距离（狐狸是岛上那只小住客的同款模型，坐姿，放在松鼠旁边的台面上，按坐高缩放到和松鼠一样高）
//   poses.jpg          坐 / 啃松果 / 跳在空中 / 骄傲地坐 / 卷尾巴打盹 / 鞠躬
//   node src/v2/shots/p3-squirrel2/deliver.mjs
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, open, frames, sleep, BASE, HERE, shot, closeCam, rimCam, writeJSON } from './_lib.mjs';
const W = 1280, H = 960;
const browser = await launch(W, H);
const out = {};
const fresh = async () => {
  const { page, errs } = await open(browser, BASE + '?capture', { W, H });
  await page.addStyleTag({ content: '#ui,#toast,#hint{display:none!important}' });
  await frames(page, 20); await sleep(1200);
  return { page, errs };
};
// 等它闲着（不在做小事、睁着眼）再冻住，拍一张
const settleIdle = (page) => page.waitForFunction(() => { const c = window.__v2.companion; return !c.act && !c.cue && c.squirrel.parts.eyes.visible; }, { timeout: 20000, polling: 100 });
const freeze = (page) => page.evaluate(() => { const c = window.__v2.companion; c._u = c.update; c.update = () => {}; });
const thaw = (page) => page.evaluate(() => { const c = window.__v2.companion; if (c._u) c.update = c._u; });

// —— 1 参考近景对照 ——
{
  const { page, errs } = await fresh();
  await closeCam(page, { rel: 0.8, pol: 1.38, dist: 5.6, h: 1.25 });
  await sleep(1500); await settleIdle(page); await freeze(page); await frames(page, 4);
  await shot(page, 'game_close_34.jpg');
  out.close = { errs: errs.slice(0, 3) };
  await page.close();
}
// —— 2 和小狐狸并排 ——
{
  const { page, errs } = await fresh();
  out.fox = await page.evaluate(async () => {
    const v = window.__v2, T = v.ctx.THREE, c = v.companion, r = c.squirrel.root;
    const { buildGuest } = await import('/lab/props/guest.js');
    const fox = buildGuest({ low: v.LOW });
    fox.userData.applyState({ pose: 1, ear: 1 });
    // 松鼠的坐高（不算耳簇）：头网格顶
    const box = new T.Box3().setFromObject(c.squirrel.parts.head); const sqTop = box.max.y - r.position.y;
    const foxH = fox.userData.height * 1.0;   // 坐姿耳尖高（guest.js 自报；头顶点在着色器里转，包围盒量不准）
    const az = -0.42, R = 8.3;
    fox.scale.setScalar(sqTop / foxH);
    fox.position.set(Math.sin(az) * R, r.position.y, Math.cos(az) * R);
    fox.rotation.y = az + Math.PI / 2 - 0.5;
    v.caseRig.add(fox);
    window.__fox = fox;
    return { sqTop: +sqTop.toFixed(2), foxH: +foxH.toFixed(2), foxScale: +(sqTop / foxH).toFixed(2), programs: v.ctx.renderer.info.programs.length };
  });
  await rimCam(page, { az0: -0.28, azc: -0.22, pol: 1.36, dist: 10.5, h: 1.25 });
  await sleep(1500); await settleIdle(page); await freeze(page); await frames(page, 4);
  await shot(page, 'cmp_fox.jpg');
  out.fox.errs = errs.slice(0, 3);
  await page.close();
}
// —— 3 姿态表 ——
{
  const { page, errs } = await fresh();
  const P = [];
  const cam = () => closeCam(page, { rel: 0.75, pol: 1.36, dist: 6.2, h: 1.2 });
  await cam(); await sleep(1500);
  await settleIdle(page); await freeze(page); await frames(page, 3); await shot(page, 'pose_1_坐.jpg'); await thaw(page);
  await page.evaluate(() => window.__v2.companion.doAct('nibble')); await sleep(2300); await freeze(page); await frames(page, 3); await shot(page, 'pose_2_啃松果.jpg'); await thaw(page);
  await sleep(3200);
  await page.evaluate(() => window.__v2.companion.doAct('hop'));
  await page.waitForFunction(() => window.__v2.companion.hop.lift > 0.055, { timeout: 5000, polling: 'raf' }); await freeze(page); await frames(page, 2); await shot(page, 'pose_3_跳在空中.jpg'); await thaw(page);
  await sleep(1500); await cam(); await sleep(400);
  await page.evaluate(() => window.__v2.companion.doAct('look')); await sleep(2700); await freeze(page); await frames(page, 3); await shot(page, 'pose_4_骄傲地坐.jpg'); await thaw(page);
  await sleep(800);
  await page.evaluate(() => window.__v2.companion.doAct('curl')); await sleep(2300); await freeze(page); await frames(page, 3); await shot(page, 'pose_5_卷尾巴打盹.jpg'); await thaw(page);
  await sleep(2600);
  await page.evaluate(() => window.__v2.companion.play('bow')); await sleep(950); await freeze(page); await frames(page, 3); await shot(page, 'pose_6_鞠躬.jpg'); await thaw(page);
  out.poses = { errs: errs.slice(0, 3) };
  await page.close();
}
writeJSON('deliver.json', out);
// 拼图
execFileSync('python', [path.join(HERE, 'compose.py')], { stdio: 'inherit' });
console.log(JSON.stringify(out));
await browser.close();
