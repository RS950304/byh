// [sq3] 交付图：
//   cmp_ref_close.jpg  参考近景 | 游戏里 3/4 近景（骄傲地坐着、头转向你；为了和参考同样的受光，拍这张时把松鼠转向岛上的灯 −2.2 rad，机位在罩外）
//   cmp_fox.jpg        松鼠和小狐狸并排：同一机位、同一距离（狐狸 = 小住客同款模型，坐姿，缩放到和松鼠同样的坐高）
//   poses.jpg          坐 / 啃松果 / 跳在空中 / 骄傲地坐 / 卷尾巴打盹 / 鞠躬（同一转向、同一机位；update 由脚本按 1/120 s 推进）
//   desk_default.jpg / phone_default.jpg  默认机位全景（+ 放大框）
//   node src/v2/shots/p3-squirrel3/deliver.mjs
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, open, frames, sleep, BASE, HERE, shot, closeCam, writeJSON } from './_lib.mjs';
const out = {};
const take = async (browser, o = {}) => {
  const { page, errs } = await open(browser, BASE + '?capture', o);
  await page.addStyleTag({ content: '#ui,#toast,#hint{display:none!important}' });
  await frames(page, 20); await sleep(1200);
  await page.evaluate(() => { const c = window.__v2.companion; c._u = c.update; c.update = () => {}; window.__step = (dt) => c._u(dt, 0, 0); window.__run = (s) => { for (let t = 0; t < s; t += 1 / 120) window.__step(1 / 120); }; window.__yaw0 = c.squirrel.root.rotation.y; });
  return { page, errs };
};
const YAW = -2.2;
const turn = (page) => page.evaluate((dy) => { window.__v2.companion.yawDev = dy; window.__run(0.05); }, YAW);
{
  const browser = await launch(1280, 960);
  // 1 参考近景
  {
    const { page, errs } = await take(browser, { W: 1280, H: 960 });
    await turn(page);
    await closeCam(page, { rel: 0.8, dist: 6.3, pol: 1.36, h: 0.95 });
    await frames(page, 25);
    await page.evaluate(() => { window.__v2.companion.doAct('glance'); window.__run(1.5); });   // 头转过来看你（机位已就位）
    await frames(page, 25); await sleep(300);
    await shot(page, 'game_close_34.jpg');
    out.close = { errs: errs.slice(0, 3) };
    await page.close();
  }
  // 2 和小狐狸并排
  {
    const { page, errs } = await take(browser, { W: 1280, H: 960 });
    out.fox = await page.evaluate(async () => {
      const v = window.__v2, T = v.ctx.THREE, c = v.companion, r = c.squirrel.root;
      const { buildGuest } = await import('/lab/props/guest.js');
      const fox = buildGuest({ low: v.LOW });
      fox.userData.applyState({ pose: 1, ear: 1 });
      const box = new T.Box3().setFromObject(c.squirrel.parts.head); const sqTop = box.max.y - r.position.y;
      const foxH = 0.98;
      const az = -0.42, R = 8.3;
      fox.scale.setScalar(sqTop / foxH);
      fox.position.set(Math.sin(az) * R, r.position.y, Math.cos(az) * R);
      fox.rotation.y = az + Math.PI / 2 - 0.5;
      v.caseRig.add(fox);
      c.doAct('glance'); window.__run(1.6);
      for (const cc of [v.cam, v.camGoal]) { cc.az = -0.22; cc.pol = 1.36; cc.dist = 9.2; cc.target.set(Math.sin(-0.28) * 8.3, r.position.y + 1.15, Math.cos(-0.28) * 8.3); }
      return { sqTop: +sqTop.toFixed(3), foxScale: +(sqTop / foxH).toFixed(3) };
    });
    await frames(page, 25); await sleep(300);
    await shot(page, 'cmp_fox.jpg');
    out.fox.programs = await page.evaluate(() => window.__v2.ctx.renderer.info.programs.length);
    out.fox.errs = errs.slice(0, 3);
    await page.close();
  }
  // 3 姿态表
  {
    const { page, errs } = await take(browser, { W: 1280, H: 960 });
    const LIST = [['1_sit', 'glance', 1.6], ['2_nibble', 'nibble', 2.4], ['3_midhop', 'hop', 0.7], ['4_proud', 'look', 2.7], ['5_curl', 'curl', 2.6], ['6_bow', 'cue:bow', 0.95]];
    await turn(page);
    for (const [name, what, at] of LIST) {
      await page.evaluate(() => window.__run(3.5));
      await page.evaluate((o) => { const c = window.__v2.companion; if (o.what.startsWith('cue:')) c.play(o.what.slice(4)); else c.doAct(o.what); window.__run(o.at); }, { what, at });
      await closeCam(page, { rel: 0.8, dist: 6.6, pol: 1.34, h: 0.95 });
      await frames(page, 6);
      await shot(page, `pose_${name}.jpg`);
    }
    out.poses = { errs: errs.slice(0, 3) };
    await page.close();
  }
  await browser.close();
}
// 4 默认机位（桌面 / 手机）
for (const phone of [false, true]) {
  const W = phone ? 390 : 1440, H = phone ? 844 : 900;
  const browser = await launch(W, H);
  const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
  await frames(page, 30); await sleep(2500);
  await page.evaluate(() => window.__v2.companion.doAct('glance'));
  await sleep(1400);
  const m = await page.evaluate(() => {
    const v = window.__v2, T = v.ctx.THREE, g = v.companion.group, p = new T.Vector3();
    const b = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
    g.traverse((o) => { if (!o.isMesh || !o.visible) return; const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i += 3) { p.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).project(v.camera); const x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); } });
    return { box: { x: Math.round(b.x0), y: Math.round(b.y0), w: Math.round(b.x1 - b.x0), h: Math.round(b.y1 - b.y0) }, programs: v.ctx.renderer.info.programs.length };
  });
  const D = phone ? 'phone' : 'desk';
  await shot(page, `${D}_default.jpg`);
  const cw = phone ? 120 : 280, cx = m.box.x + m.box.w / 2, cy = m.box.y + m.box.h / 2;
  await shot(page, `${D}_default_zoom.jpg`, { x: Math.max(0, cx - cw / 2), y: Math.max(0, cy - cw * 0.55), width: cw, height: cw, scale: phone ? 3 : 2 });
  out[D] = { ...m, errs: errs.slice(0, 3) };
  await browser.close();
}
writeJSON('deliver.json', out);
execFileSync('python', [path.join(HERE, 'compose.py')], { stdio: 'inherit' });
console.log(JSON.stringify(out));
