// D1 立件进盒子：v2.html 示范盒里加星星、礼物盒，拆开，截全景 / 近景；再量首帧卡顿（同 measure-tree-stall 的口径）。
//   node lab/props/scene-d1.mjs [输出目录=src/v2/shots/m2-D1] [--stall-only]
// 需要 dev 服务在 127.0.0.1:5210。只读页面状态，不改源码。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const out = args[0] && !args[0].startsWith('--') ? args[0] : 'src/v2/shots/m2-D1';
const stallOnly = args.includes('--stall-only');
fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--window-size=1920,1080'],
  protocolTimeout: 300000,
});
const errs = [];
async function open() {
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 300)); });
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) errs.push('http ' + r.status() + ' ' + r.url()); });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto('http://127.0.0.1:5210/v2.html?capture=1&ff=kinds', { waitUntil: 'load' });
  try { await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 90000 }); } catch (e) { console.log('未就绪', errs); await browser.close(); process.exit(1); }
  await page.addStyleTag({ content: '#hint,#toast{display:none!important}' });
  return page;
}
const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const report = {};

if (!stallOnly) {
  const page = await open();
  await frames(page, 30);
  report.precompileMs = await page.evaluate(() => window.__v2precompileMs);
  report.modules = await page.evaluate(() => window.__v2.modules);
  report.demoKinds = await page.evaluate(() => window.__v2.props.map((p) => p.type));
  await page.screenshot({ path: path.join(out, 'scene_1_示范盒.jpg'), type: 'jpeg', quality: 90 });
  report.statsDemo = await page.evaluate(() => window.__v2.stats());
  // 加两颗星星（一颗挨着溪边小松 → 冷光点亮；一颗在灯与礼物之间）和一个礼物盒（挨着铺石广场的灯 → 彩纸），再拆开两个礼物盒
  report.added = await page.evaluate(async () => {
    const V = window.__v2, C = await import('/src/v2/data/codec3.js');
    const d = C.decodeBox3(V.encode()).box;
    const R = (b) => 6.6 - ((b + 0.5) * 5.6) / 8;
    d.props.push({ kind: 'star', step: 18, r: R(5), yaw: 0 }, { kind: 'star', step: 1, r: R(4), yaw: 0 }, { kind: 'gift', step: 14, r: R(5), yaw: 0.4 });
    const err = V.applyCode(C.encodeBox3(d));
    return { err, kinds: V.props.map((p) => p.type) };
  });
  await frames(page, 30);
  report.opened = await page.evaluate(() => {
    const gifts = window.__v2.props.filter((p) => p.type === 'gift');
    const contents = ['snowman', 'confetti', 'sprout'];
    gifts.forEach((p, i) => p.g.userData.applyState({ open: 1, content: contents[i % 3], appear: 1 }));
    const stars = window.__v2.props.filter((p) => p.type === 'star');
    if (stars[0]) stars[0].g.userData.applyState({ glow: 1 });
    return { gifts: gifts.map((p) => ({ id: p.id, step: p.step, band: p.band, palette: p.g.userData.palette })), stars: stars.map((p) => ({ id: p.id, step: p.step, band: p.band })) };
  });
  await frames(page, 10);
  await page.screenshot({ path: path.join(out, 'scene_2_加星星与礼物_拆开.jpg'), type: 'jpeg', quality: 90 });
  report.statsAfter = await page.evaluate(() => window.__v2.stats());
  // 近景：每个礼物盒、星星各一张（机位在盒子坐标里，目标 = 立件位置）
  const shots = await page.evaluate(() => window.__v2.props.filter((p) => p.type === 'gift' || p.type === 'star').map((p) => ({ id: p.id, type: p.type, x: p.x, z: p.z, y: p.g.position.y })));
  for (const s of shots) {
    await page.evaluate((s) => {
      const V = window.__v2;
      // 机位在「盒子坐标」里（applyCamera 会再转 alpha），立件在岛坐标：先把立件转 −alpha
      const a = -V.alpha, x = s.x * Math.cos(a) + s.z * Math.sin(a), z = -s.x * Math.sin(a) + s.z * Math.cos(a);
      const th = Math.atan2(x, z);       // 从岛外往里看这件
      for (const c of [V.cam, V.camGoal]) { c.az = th + 0.2; c.pol = 0.98; c.dist = s.type === 'star' ? 7.5 : 6.5; c.target.set(x, s.y + (s.type === 'star' ? 0.8 : 0.45), z); }
    }, s);
    await frames(page, 12);
    await page.screenshot({ path: path.join(out, `scene_3_近景_${s.type}_${s.id}.jpg`), type: 'jpeg', quality: 90 });
  }
  // 播放中一帧（盒子转起来，看星星 / 礼物在动态里的读感）
  await page.evaluate(() => window.__v2.setShot('wide'));
  await frames(page, 10);
  await page.close();
}

// —— 首帧卡顿（v2 的启动预编译已包含 gift / star）：同一盒子里一次加 N 件某种立件（整盒还原），量之后的帧 ——
{
  const page = await open();
  await new Promise((r) => setTimeout(r, 2500));
  report.precompileMs2 = await page.evaluate(() => window.__v2precompileMs);
  const runs = [];
  for (const [kind, n] of [['none', 0], ['stone', 1], ['gift', 1], ['star', 1], ['stone', 12], ['gift', 12], ['star', 12], ['stone', 36], ['gift', 36], ['star', 36]]) {
    runs.push(await page.evaluate(async (KIND, NUM) => {
      const V = window.__v2, C = await import('/src/v2/data/codec3.js');
      const raf = () => new Promise((r) => requestAnimationFrame(r));
      // 先回到同一个基准盒（示范盒），等稳
      await V.paintDemo(false);
      for (let k = 0; k < 20; k++) await raf();
      const d = C.decodeBox3(V.encode()).box;
      if (NUM >= 12) d.props = [];
      const used = new Set(d.props.map((p) => p.step + ':' + Math.round(p.r * 10)));
      for (let k = 0, added = 0; added < NUM && k < 600; k++) {
        const step = (k * 7 + 3) % 32, r = 2.0 + ((k * 3) % 9) * 0.45, key = step + ':' + Math.round(r * 10);
        if (used.has(key)) continue; used.add(key); d.props.push({ kind: KIND, step, r, yaw: 0 }); added++;
      }
      const code = C.encodeBox3(d);
      let R = null; V.scene.onBeforeRender = (r) => { R = r; }; await raf(); await raf();
      const p0 = R.info.programs.length;
      const t0 = performance.now(); V.applyCode(code); const applyMs = Math.round(performance.now() - t0);
      const ft = []; let last = performance.now();
      for (let k = 0; k < 8; k++) { await raf(); const t = performance.now(); ft.push(Math.round(t - last)); last = t; }
      return { kind: KIND, n: NUM, applyMs, frameMs: ft, max: Math.max(...ft.slice(0, 4)), newPrograms: R.info.programs.length - p0 };
    }, kind, n));
  }
  report.stallRestore = runs;
  // 第一次拆开（蹦出物几何第一次上传）：示范盒里那个礼物盒
  report.firstOpen = await page.evaluate(async () => {
    const V = window.__v2;
    const raf = () => new Promise((r) => requestAnimationFrame(r));
    await V.paintDemo(false);
    for (let k = 0; k < 20; k++) await raf();
    const g = V.props.find((p) => p.type === 'gift');
    if (!g) return null;
    let R = null; V.scene.onBeforeRender = (r) => { R = r; }; await raf(); await raf();
    const p0 = R.info.programs.length;
    const res = {};
    { const ft = []; let last = performance.now(); for (let k = 0; k < 10; k++) { await raf(); const t = performance.now(); ft.push(Math.round(t - last)); last = t; } res.idle = ft; }
    for (const c of ['boat', 'confetti']) {
      const t0 = performance.now(); g.g.userData.applyState({ open: 1, content: c, appear: 1 }); const ms = performance.now() - t0;
      const ft = []; let last = performance.now();
      for (let k = 0; k < 5; k++) { await raf(); const t = performance.now(); ft.push(Math.round(t - last)); last = t; }
      res[c] = { applyMs: +ms.toFixed(2), frameMs: ft };
    }
    res.newPrograms = R.info.programs.length - p0;
    return res;
  });
  await page.close();
}
report.errors = errs;
console.log(JSON.stringify(report, null, 1));
fs.writeFileSync(path.join(out, 'report_scene.json'), JSON.stringify(report, null, 2));
await browser.close();
