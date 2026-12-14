// [sq4·2f] 阶段 2e/2f 闸门证据（v7 = 2e，v7f = 2f 当前代码；v3 在这里重拍只为盲评取整幅图）（同 p3-squirrel4/gate.mjs）：真实 v2.html 场景（岛上的光、完整后期链），新（N4D 头）/ 旧（第三版，?sq=3）各拍一套：
//   A 电脑默认机位（1440×900）  B 拉近到松鼠约 420 像素高（3/4，和目标图同向）  C 手机默认机位（390×844 @2x）  D 3/4 脸部特写
//   每张都量松鼠在屏上的真实像素高（投影全部顶点），写 gate.json；拼图由 compose.py 做（和目标图同尺寸并排）。
//   node src/v2/shots/p3-squirrel4/gate.mjs [--only v4|v3]
import { launch, open, frames, sleep, BASE, shot, closeCam, writeJSON, HERE } from './_lib.mjs';
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
const only = (() => { const i = args.indexOf('--only'); return i >= 0 ? args[i + 1] : null; })();
const out = fs.existsSync(path.join(HERE, 'gate.json')) ? JSON.parse(fs.readFileSync(path.join(HERE, 'gate.json'), 'utf8')) : {};

/** 松鼠在屏上的包围框（CSS 像素）：投影所有可见网格的顶点 */
const bbox = (page) => page.evaluate(() => {
  const v = window.__v2, cam = v.camera, g = v.companion.group, V3 = cam.position.constructor, p = new V3();
  g.updateMatrixWorld(true);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  g.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    const P = o.geometry.attributes.position;
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
      if (o.name === 'limbs' && p.distanceTo(o.parent.children.find((c) => c.name === 'nut').getWorldPosition(new V3())) < 0.02) continue;   // 收着的松果（缩到 1e-4）
      p.project(cam);
      const x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  });
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
});
/** 冻住：坐着、头朝身子的正前方略抬（和目标图一样的 3/4），不再做随机小事 */
async function freeze(page, { headFwd = false } = {}) {
  await page.evaluate((hf) => {
    const c = window.__v2.companion;
    if (!c._u) c._u = c.update;
    c.update = () => {};
    if (hf) {   // 掉头朝左坐（SIT_L 那个朝向，平时也会这样坐）：脸朝画面左、尾巴在右，和目标图同向；头朝身子正前方、下巴略抬
      c.yawDev = Math.PI - 0.2; c._u(0, 0, 0); c.update = () => {};
      const P = c.squirrel.parts; P.neck.rotation.set(-0.16 - P.hip.rotation.x, 0, 0); P.neck.updateMatrixWorld(true);
      // [sq4·2d] 真朝左坐时（be ≈ π − 0.1）尾巴的静止偏转是往 +x（罩子外侧）：这里整只是用 yawDev 掉的头，内部朝向还是朝右，偏转符号要手动换过来
      const sk = c.squirrel.skin; if (c.squirrel.rig.tailYaw) { sk.restYaw = -c.squirrel.rig.tailYaw * Math.cos(0.1); sk.Mprev.fill(NaN); sk.update(); }
    }
  }, headFwd);
}
const crop = async (page, name, b, pad = 0.18, scale = 1) => {
  const m = Math.max(b.w, b.h) * pad;
  const clip = { x: Math.max(0, b.x - m), y: Math.max(0, b.y - m), width: b.w + 2 * m, height: b.h + 2 * m, scale };
  await page.screenshot({ path: path.join(HERE, name), type: 'png', clip, captureBeyondViewport: false });   // 不扩视口：扩了会触发 resize → 机位被重新取景
  return clip;
};

/** 同一机位、把松鼠藏起来再拍一张（拼图 / 统计用：两张一减 = 松鼠的像素） */
async function maskShot(page, name, clip) {
  await page.evaluate(() => { window.__v2.companion.group.visible = false; });
  await frames(page, 4);
  await page.screenshot({ path: path.join(HERE, name), type: 'png', clip, captureBeyondViewport: false });
  await page.evaluate(() => { window.__v2.companion.group.visible = true; });
  await frames(page, 4);
}
for (const ver of (process.env.VERS || 'v5').split(',')) {
  if (only && only !== ver) continue;
  const q = '?capture' + (ver === 'v3' ? '&sq=3' : ver.endsWith('r') ? '&tail=ready' : '');   // [sq4·2d] v6 = Blender 精修尾巴（默认）；v6r = N4D 原样尾巴（?tail=ready，A/B）   // v5 = 当前代码（第四版阶段 2）；v4 的图沿用 p3-squirrel4 那套（阶段 1 的代码已被替换，不重拍）
  const R = (out[ver] = {});
  // —— 电脑 ——
  {
    const browser = await launch(1440, 900);
    const { page, errs } = await open(browser, BASE + q, { W: 1440, H: 900 });
    await page.addStyleTag({ content: '#ui,#toast,#hint,#recv,.toolbar{display:none!important}' });
    await frames(page, 20); await sleep(1000);
    await freeze(page);
    await frames(page, 4);
    R.sculpt = await page.evaluate(() => window.__v2.companion.squirrel.sculpt);
    // A 默认机位
    let b = await bbox(page); R.A = { h: +b.h.toFixed(1), w: +b.w.toFixed(1), box: [b.x, b.y, b.w, b.h] };
    await page.screenshot({ path: path.join(HERE, `${ver}_A_full.png`), type: 'png', captureBeyondViewport: false });   // [sq4·2f] 盲评要同样大小的框：存整幅 + 包围框
    await shot(page, `${ver}_A_default_full.jpg`);
    let clip = await crop(page, `${ver}_A_default.png`, b);
    await maskShot(page, `${ver}_A_bg.png`, clip);
    // B 拉近到约 420 像素高：头朝身子正前方，相机绕到它右手边（脸朝画面左，同目标图），按量到的高度调距离
    await freeze(page, { headFwd: true });
    let dist = 4.2;
    for (let k = 0; k < 3; k++) {
      await closeCam(page, { rel: 0.75, pol: 1.38, dist, h: 0.95 });
      await frames(page, 6); b = await bbox(page);
      if (process.env.DBG) console.log('B iter', dist, JSON.stringify(b));
      dist *= b.h / 420;
    }
    await closeCam(page, { rel: 0.75, pol: 1.38, dist, h: 0.95 }); await frames(page, 20); await sleep(200);
    b = await bbox(page); R.B = { h: +b.h.toFixed(1), dist: +dist.toFixed(3), box: [b.x, b.y, b.w, b.h] };
    await page.screenshot({ path: path.join(HERE, `${ver}_B_full.png`), type: 'png', captureBeyondViewport: false });
    if (process.env.DBG) { console.log('B final', JSON.stringify(b)); await shot(page, `_dbgB_${ver}.jpg`); }
    clip = await crop(page, `${ver}_B_420.png`, b, 0.08);
    await maskShot(page, `${ver}_B_bg.png`, clip);
    // D 3/4 脸部特写（头约占画面一半）
    await closeCam(page, { rel: 0.75, pol: 1.4, dist: 1.35, h: 1.55 }); await frames(page, 20); await sleep(200);
    await shot(page, `${ver}_D_face.jpg`);
    R.errs = errs.slice(0, 6);
    await browser.close();
  }
  // —— 手机 ——
  {
    const browser = await launch(390, 844);
    const { page, errs } = await open(browser, BASE + q, { W: 390, H: 844, phone: true });
    await page.addStyleTag({ content: '#ui,#toast,#hint,#recv,.toolbar{display:none!important}' });
    await frames(page, 20); await sleep(1000);
    await freeze(page);
    await frames(page, 4);
    const b = await bbox(page); R.C = { h: +b.h.toFixed(1), hDevice: +(b.h * 2).toFixed(1) };
    await shot(page, `${ver}_C_phone_full.jpg`);
    await crop(page, `${ver}_C_phone.png`, b, 0.25);
    R.errsPhone = errs.slice(0, 6);
    await browser.close();
  }
  console.log(ver, JSON.stringify(R));
}
writeJSON('gate.json', out);
