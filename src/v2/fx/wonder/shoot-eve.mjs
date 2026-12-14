// S-p1（星上树 + 平安夜）截图与自测：真 v2.html、真鼠标（星星工具指到小松 → 树顶虚影 → 松手挂上；礼物工具放到树下 → 平安夜揭晓）、
// 真音乐（拧满放一首，按 lap / seg 事件在每圈截默认机位），以及「星只挨着」的差一点。
//   node src/v2/fx/wonder/shoot-eve.mjs [输出目录=src/v2/shots/p1-star] [--no-laps] [--no-swap]
// 需要 dev 服务在 127.0.0.1:5210。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const out = args[0] && !args[0].startsWith('--') ? args[0] : 'src/v2/shots/p1-star';
const W = 1920, H = 1080;
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
  protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 300)); });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); localStorage.setItem('musicbox.v2.onboard', JSON.stringify({ done: true, howto: true, invite: 9 })); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/v2.html?capture=1', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready', { timeout: 120000 });
await page.addStyleTag({ content: '#hint,#toast,.howto,#howto{display:none!important}' });
const frameOn = (x, y, z, dist, pol = 1.22, daz = 0) => page.evaluate(([x, y, z, dist, pol, daz]) => { const v = window.__v2, a = -v.alpha, bx = x * Math.cos(a) + z * Math.sin(a), bz = -x * Math.sin(a) + z * Math.cos(a); v.camGoal.target.set(bx, y, bz); v.camGoal.az = Math.atan2(bx, bz) + daz; v.camGoal.pol = pol; v.camGoal.dist = dist; }, [x, y, z, dist, pol, daz]);
const programs = () => page.evaluate(() => { const r = window.__v2.composer.renderer; return r.info.programs.length; });
const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const shot = async (name) => { await frames(3); await page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 92 }); console.log('shot', name); };
const report = { errors: errs, steps: {} };
const log = (k, v) => { report.steps[k] = v; console.log(k, JSON.stringify(v)); };

// —— 场景：前景（第 4 拍方向）一棵临池小松 + 一盏灯（节日树·灯路）；后面一棵小松、两块苔石 ——
//    再挂一颗星（工具），再放礼物盒（工具）→ 平安夜。另一处（第 12 拍）：节日树 + 礼物 + 星只挨着 = 差一点
const SCENE = await page.evaluate(async () => {
  const C = await import('/src/v2/data/codec3.js');
  const KI = Object.fromEntries(C.KINDS.map((k, i) => [k, i]));
  const g = new Uint8Array(C.GRID * C.GRID).fill(C.OUT);
  const disk = (cx, cz, rad, kind, lv) => { for (let j = 0; j < C.GRID; j++) for (let i = 0; i < C.GRID; i++) { const n = j * C.GRID + i; const [x, z] = C.cellCenter(i, j); if (kind === null) { if (Math.hypot(x, z) < C.GRID_R) g[n] = C.sym(KI.snowgrass, 0); } else if (g[n] !== C.OUT && Math.hypot(x - cx, z - cz) <= rad) g[n] = C.sym(KI[kind], lv); } };
  disk(0, 0, 0, null);
  disk(1.0, 2.2, 2.0, 'grass', 0);
  disk(3.35, 3.35, 1.1, 'water', 2);          // 前景池（挖低蓄水）
  disk(-3.2, 2.4, 1.0, 'water', 2);           // 第 12 拍那棵的池
  const P = (kind, step, r) => ({ kind, step, r: Math.round(r / 0.03) * 0.03, rq: Math.round(r / 0.03), yaw: 0 });
  const props = [P('tree', 4, 3.0), P('lamp', 6, 3.6), P('stone', 8, 2.2), P('tree', 20, 3.4),
    P('tree', 12, 3.6), P('lamp', 13, 4.4), P('gift', 11, 3.0), P('star', 12, 1.95)];
  const code = C.encodeBox3({ grid: g, props, speed: 1 });
  const e = window.__v2.applyCode(code);
  return { code, err: e && e.message };
});
await frames(40);
await page.evaluate(() => window.__v2.settle());
await sleep(800);
const st0 = await page.evaluate(() => { const r = window.__v2.getResult(); return { wonders: r.wonders.map((w) => w.key + '/' + w.variant), near: r.near.filter((n) => n.wid).map((n) => `${n.key}?${n.missing}>${n.need || ''}`) }; });
log('场景', { err: SCENE.err, ...st0, programs: await programs() });
await shot('0_场景_默认机位');

// —— 1 星星工具：指到前景小松 → 树顶虚影 ——
const treeId = await page.evaluate(() => window.__v2.props.find((p) => p.type === 'tree' && p.step === 4).id);
await page.evaluate(() => window.__v2.selectTool('star'));
await frames(5);
const crown = await page.evaluate((id) => { const p = window.__v2.props.find((q) => q.id === id); const h = p.g.userData.height * p.g.scale.y; return window.__v2.worldScreen(p.x, p.g.position.y + h * 0.62, p.z); }, treeId);
await page.mouse.move(crown.x - 30, crown.y + 20);
await page.mouse.move(crown.x, crown.y, { steps: 6 });
await frames(20);
const ghost = await page.evaluate(() => { const G = window.__v2.ctx && null; const v = window.__v2; const gh = v.scene.children.find((o) => o.userData && o.userData.type === 'star' && o.renderOrder === 9); return gh ? { visible: gh.visible, lift: +gh.userData.state.lift.toFixed(2), size: gh.userData.state.size } : null; });
log('虚影', ghost);
await shot('1_星星指到小松_树顶虚影');
// 近一点的同一画面
{ const tp = await page.evaluate((id) => { const p = window.__v2.props.find((q) => q.id === id); return [p.x, p.z]; }, treeId); await frameOn(tp[0], 3.6, tp[1], 10, 1.25, 0.25); }
await sleep(900); await page.mouse.move(crown.x + 1, crown.y + 1);
{ const c2 = await page.evaluate((id) => { const p = window.__v2.props.find((q) => q.id === id); return window.__v2.worldScreen(p.x, p.g.position.y + p.g.userData.height * p.g.scale.y * 0.62, p.z); }, treeId); await page.mouse.move(c2.x, c2.y, { steps: 4 }); await frames(15); }
await shot('1b_树顶虚影_近');

// —— 2 松手挂上 ——
await page.mouse.down(); await sleep(60); await page.mouse.up();
await sleep(400);
const hung = await page.evaluate((id) => { const v = window.__v2, r = v.getResult(), ps = r.propStates[id]; const sid = ps.partner.crown; const s = v.props.find((q) => q.id === sid); return { crown: sid, treeStates: ps.states, starStates: sid ? r.propStates[sid].states : null, starState: s ? Object.fromEntries(Object.entries(s.g.userData.state).map(([k, x]) => [k, +(+x).toFixed(2)])) : null, n: v.props.filter((q) => !q.dying).length }; }, treeId);
log('挂上', { ...hung, programs: await programs() });
await page.evaluate(() => window.__v2.selectTool('look'));
await page.mouse.move(40, 1000);
await sleep(1800);
const starAt = (id) => page.evaluate((id) => { const v = window.__v2, r = v.getResult(), sid = r.propStates[id].partner.crown, s = v.props.find((q) => q.id === sid); const b = s.g.children.find((o) => o.name === 'star'); const w = b.getWorldPosition(b.position.clone()); return [w.x, w.y, w.z]; }, id);
{ const sp = await starAt(treeId); await frameOn(sp[0], sp[1] - 0.55, sp[2], 5.2, 1.36, 0.3); }
await sleep(1500);
await shot('2_挂上_银白近景');
await page.evaluate(() => window.__v2.resetView());
await sleep(1500);
await shot('2b_挂上_默认机位');
{ const sp = await starAt(treeId); await frameOn(sp[0], sp[1] - 3.2, sp[2], 18, 1.22, 0.3); }   // 平安夜揭晓：整棵树 + 树下
await sleep(1800);

// —— 3 平安夜：礼物盒放到树下（真鼠标）——
const findGiftPt = () => page.evaluate((id) => { const v = window.__v2, p = v.props.find((q) => q.id === id); for (const d of [1.2, 1.4, 1.6]) for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2, x = p.x + d * Math.cos(a), z = p.z + d * Math.sin(a); const sp = v.worldScreen(x, v.terrain.height(x, z), z); const h = v.hitTest(sp.x, sp.y); const s = v.yieldPlace('gift', h.gx ?? x, h.gz ?? z); if (h.ground && h.prop == null && !h.key && s && Math.hypot(s.x - p.x, s.z - p.z) < 1.75 && sp.y < 930) return { ...sp, d, a }; } return null; }, treeId);
const giftPt = await findGiftPt();
log('礼物落点', giftPt);
await shot('3a_平安夜_揭晓前');
log('揭晓前机位', { camDist: await page.evaluate(() => +window.__v2.cam.dist.toFixed(2)) });
await page.evaluate(() => window.__v2.selectTool('gift'));
await page.mouse.move(giftPt.x, giftPt.y, { steps: 5 }); await frames(5);
await page.mouse.down(); await sleep(60); await page.mouse.up();
await page.mouse.move(40, 1000);
const t0 = Date.now();
const eveSt = await page.evaluate(() => { const r = window.__v2.getResult(); return { top: r.top, wonders: r.wonders.map((w) => `${w.key}/${w.variant}${w.top ? '*' : ''}`), members: (r.wonders.find((w) => w.wid === 'eve') || {}).members }; });
log('平安夜', eveSt);
const prog = () => page.evaluate(() => { const f = window.__v2.ctx.fx; const p = f && f.progress ? f.progress() : null; return p; });
let pr = null;
for (let i = 0; i < 400; i++) { pr = await prog(); if (pr && pr.key.startsWith('eve:')) break; await sleep(25); }
log('揭晓开始', { pr, afterMs: Date.now() - t0 });
for (let i = 0; i < 400; i++) { pr = await prog(); if (!pr || !pr.key.startsWith('eve:') || pr.u >= 0.4) break; await sleep(20); }
const gold = await page.evaluate((id) => { const v = window.__v2, r = v.getResult(); const sid = r.propStates[id].partner.crown; const s = v.props.find((q) => q.id === sid); return +s.g.userData.state.gold.toFixed(2); }, treeId);
log('揭晓中', { pr, gold, camDist: await page.evaluate(() => +window.__v2.cam.dist.toFixed(2)), snow: await page.evaluate(() => { let o = null; window.__v2.caseRig.traverse((q) => { if (q.name === 'snowfall') o = q; }); const F = o.userData.FX; return { size: +F.uSizeK.value.toFixed(2), frac: +F.uFrac.value.toFixed(2) }; }) });
await shot('3b_平安夜_揭晓中_由银转金');
for (let i = 0; i < 600; i++) { pr = await prog(); if (!pr) break; await sleep(25); }
await sleep(2200);
const after = await page.evaluate((id) => { const v = window.__v2, r = v.getResult(); const sid = r.propStates[id].partner.crown; const s = v.props.find((q) => q.id === sid); const w = v.ctx.fx; return { gold: +s.g.userData.state.gold.toFixed(2), silver: +s.g.userData.state.silver.toFixed(2), stats: window.__v2.stats() }; }, treeId);
log('揭晓后', { ...after, programs: await programs() });
await page.evaluate(() => window.__v2.selectTool('look'));
await shot('3c_平安夜_揭晓后_金');
{ // 手机画幅（390×844，2 倍像素）默认全景：金星要一眼是最亮的焦点
  await page.evaluate(() => window.__v2.resetView()); await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 }); await sleep(2500);
  await shot('3e_平安夜_手机默认机位');
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 }); await sleep(1500);
}
{ const sp = await starAt(treeId); await frameOn(sp[0], sp[1] - 2.5, sp[2], 16, 1.27, 0.3); }
await sleep(1500);
await shot('3d_平安夜_近景');
await page.evaluate(() => window.__v2.resetView());
await sleep(1600);

// —— 4 差一点（第 12 拍：节日树 + 礼物 + 星只挨着）——
{
  const t12 = await page.evaluate(() => window.__v2.props.find((p) => p.type === 'tree' && p.step === 12).id);
  const nr = await page.evaluate(() => window.__v2.getResult().near.filter((n) => n.wid === 'eve').map((n) => ({ key: n.key, missing: n.missing, need: n.need, other: n.other })));
  log('差一点', nr);
  { const tp = await page.evaluate((id) => { const p = window.__v2.props.find((q) => q.id === id); const m = p.g.userData.mounts.top; const w = m.getWorldPosition(m.position.clone()); return [w.x, w.y, w.z]; }, t12); await page.evaluate(([x, y, z]) => { const v = window.__v2, a = -v.alpha; v.camGoal.target.set(x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)); v.camGoal.dist = 21; }, [tp[0] * 0.8, tp[1] - 3.2, tp[2] * 0.8]); }   // 默认方位，推近到这棵树和它旁边的星
  await sleep(1800);
  // 树尖银光是一闪一闪的：挑亮的那一刻
  await page.evaluate(() => new Promise((r) => { const f = () => { const T = window.__v2.ctx && window.__v2.ctx.now ? 0 : 0; void T; r(); }; f(); }));
  for (let k = 0; k < 3; k++) { await sleep(330); await shot(`4_差一点_星只挨着_${k}`); }
  await page.evaluate(() => window.__v2.resetView());
  await sleep(1500);
}

// —— 5a 光纹特写：每段开头从树顶荡开（这里手发一个 seg 事件，不放歌）——
{ const sp = await starAt(treeId); await frameOn(sp[0], sp[1] - 4.4, sp[2], 22, 1.05, 0.3); }
await sleep(1800);
for (const ms of [350, 900]) { await page.evaluate(() => window.__v2.bus.emit('music:event', { type: 'seg', phase: 'lap', seg: 0, variation: 2, when: window.__v2.audio.now() })); await sleep(ms); await shot('5a_光纹_' + ms + 'ms'); await sleep(2600); }
await page.evaluate(() => window.__v2.resetView());
await sleep(1600);

// —— 5 每圈（真音乐拧满放一首，默认机位）——
if (!args.includes('--no-laps')) {
  await page.evaluate(() => { window.__laps = []; window.__v2.bus.on('music:event', (e) => { if (e.type === 'seg' && e.phase === 'lap') window.__laps.push({ seg: e.seg, variation: e.variation, when: e.when, at: window.__v2.audio.now() }); }); window.__v2.autoWind(); });
  const seen = new Set();
  for (let t = 0; t < 400 && seen.size < 4; t++) {
    const L = await page.evaluate(() => { const a = window.__laps; return a.length ? a[a.length - 1] : null; });
    if (L && !seen.has(L.variation) && L.seg >= 2) {
      // 这一段开头的光纹推出去约 0.7 秒时截
      await page.evaluate((w) => new Promise((r) => { const f = () => (window.__v2.audio.now() >= w + 0.7 ? r() : requestAnimationFrame(f)); f(); }), L.when);
      seen.add(L.variation);
      const s = await page.evaluate(() => { const v = window.__v2; let g = null; v.scene.traverse((o) => { if (o.name === 'look-glint') g = o; }); let gl = null; if (g && g.visible) { const w = g.getWorldPosition(g.position.clone()); gl = { ...v.worldScreen(w.x, w.y, w.z), opacity: +g.material.opacity.toFixed(2), color: '#' + g.material.color.getHexString() }; } return { fps: v.stats().fps, lookGlint: gl }; });
      await shot(`5_第${L.variation + 1}圈_默认机位`);
      log(`第${L.variation + 1}圈`, { seg: L.seg, ...s });
    }
    await sleep(250);
  }
}

// 放完才能再改（三态：放的时候锁编辑）
if (!args.includes('--no-laps')) {
  await page.waitForFunction(() => window.__v2.appState === 'make' && window.__v2.music && window.__v2.music.state === 'idle', { timeout: 240000, polling: 500 });
  await sleep(1500);
  log('放完', { programs: await programs(), opened: await page.evaluate(() => window.__v2.eventLog.filter((e) => e.type === 'prop' && e.open).map((e) => e.content)) });
}
// —— 8 来回切换（真鼠标）：撤销礼物 → 回到节日树；再放礼物 → 平安夜；把星拖下来 → 摘下；拖回树上 → 挂上；挪树 → 星跟着 ——
if (!args.includes('--no-swap')) {
  await page.evaluate(() => { window.__v2.resetView(); window.__v2.selectTool('look'); });
  await sleep(1500);
  const S = () => page.evaluate((id) => { const v = window.__v2, r = v.getResult(), ps = r.propStates[id]; const st = v.props.find((q) => q.type === 'star' && !q.dying && q.step === ps.step && Math.round(q.r / 0.03) === ps.rq) || null; const s0 = st || v.props.find((q) => q.id === ps.partner.crown) || null; const u = s0 ? s0.g.userData.state : null; return { top: r.top, wonders: r.wonders.map((w) => w.key), crown: ps.partner.crown ?? null, near: r.near.filter((n) => n.wid === 'eve').map((n) => `${n.missing}>${n.need || ''}`), star: u ? { gold: +u.gold.toFixed(2), silver: +u.silver.toFixed(2), lift: +u.lift.toFixed(2) } : null, n: v.props.filter((q) => !q.dying).length }; }, treeId);
  // a 撤销（拿走刚放的礼物）
  await page.evaluate(() => window.__v2.selectTool('gift'));
  const undo = () => page.evaluate(() => document.querySelector('[data-act="undo"]').click());
  await undo();
  await sleep(2500);
  const a = await S(); log('8a_撤销礼物', { ...a, programs: await programs() });
  await shot('8a_撤销礼物_回到节日树');
  // b 再放礼物
  const gp2 = await findGiftPt(); log('8b_礼物落点', gp2);
  await page.mouse.move(gp2.x, gp2.y, { steps: 4 }); await frames(4);
  await page.mouse.down(); await sleep(60); await page.mouse.up(); await page.mouse.move(40, 1000);
  await sleep(4800);
  log('8b_再放礼物', { ...(await S()), programs: await programs() });
  // c 把星拖下来（星星工具按在星上 = 拿起它；拖到树旁的空地）
  const starScr = await page.evaluate((id) => { const v = window.__v2, r = v.getResult(), sid = r.propStates[id].partner.crown, s = v.props.find((q) => q.id === sid); const b = s.g.children.find((o) => o.name === 'star'); const w = b.getWorldPosition(b.position.clone()); return v.worldScreen(w.x, w.y, w.z); }, treeId);
  const dropPt = await page.evaluate((id) => { const v = window.__v2, p = v.props.find((q) => q.id === id); for (const d of [1.5, 1.7]) for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2, x = p.x + d * Math.cos(a), z = p.z + d * Math.sin(a); const sp = v.worldScreen(x, v.terrain.height(x, z), z); const h = v.hitTest(sp.x, sp.y); const s = v.yieldPlace('star', h.gx ?? x, h.gz ?? z); if (h.ground && h.prop == null && !h.key && s && Math.hypot(s.x - p.x, s.z - p.z) < 1.78 && sp.y < 930) return sp; } return null; }, treeId);
  log('8c_拖星', { starScr, dropPt });
  await page.evaluate(() => window.__v2.selectTool('star'));
  await page.mouse.move(starScr.x, starScr.y, { steps: 3 }); await frames(3);
  await page.mouse.down(); await page.mouse.move(starScr.x + 20, starScr.y + 20, { steps: 3 });
  await page.mouse.move(dropPt.x, dropPt.y, { steps: 12 }); await frames(6);
  await page.mouse.up(); await page.mouse.move(40, 1000);
  await sleep(2500);
  log('8c_摘下', { ...(await S()), programs: await programs() });
  await shot('8c_星拖下来_摘下');
  // d 拖回树上（按住星，指到树冠中部松手）
  const star2 = await page.evaluate((id) => { const v = window.__v2, ps = v.getResult().propStates[id]; const s = v.props.filter((q) => q.type === 'star' && !q.dying).sort((x, y) => Math.hypot(x.x - v.props.find((t) => t.id === id).x, x.z - v.props.find((t) => t.id === id).z) - Math.hypot(y.x - v.props.find((t) => t.id === id).x, y.z - v.props.find((t) => t.id === id).z))[0]; const b = s.g.children.find((o) => o.name === 'star'); const w = b.getWorldPosition(b.position.clone()); void ps; return v.worldScreen(w.x, w.y, w.z); }, treeId);
  const crown2 = await page.evaluate((id) => { const p = window.__v2.props.find((q) => q.id === id); return window.__v2.worldScreen(p.x, p.g.position.y + p.g.userData.height * p.g.scale.y * 0.7, p.z); }, treeId);
  await page.mouse.move(star2.x, star2.y, { steps: 3 }); await frames(3);
  await page.mouse.down(); await page.mouse.move(star2.x + 15, star2.y - 15, { steps: 3 });
  await page.mouse.move(crown2.x, crown2.y, { steps: 12 }); await frames(8);
  await page.mouse.up(); await page.mouse.move(40, 1000);
  await sleep(5200);
  log('8d_挂回', { ...(await S()), programs: await programs() });
  await shot('8d_拖回树上_重新挂上');
  // e 挪树（小松工具按在树干上拖）：星跟着
  const trunk = await page.evaluate((id) => { const p = window.__v2.props.find((q) => q.id === id); return window.__v2.worldScreen(p.x, p.g.position.y + 0.9, p.z); }, treeId);
  await page.evaluate(() => window.__v2.selectTool('tree'));
  await page.mouse.move(trunk.x, trunk.y, { steps: 3 }); await frames(3);
  await page.mouse.down(); await page.mouse.move(trunk.x - 20, trunk.y, { steps: 3 });
  await page.mouse.move(trunk.x - 110, trunk.y + 10, { steps: 12 }); await frames(6);
  await page.mouse.up(); await page.mouse.move(40, 1000);
  await sleep(2500);
  const moved = await page.evaluate((id) => { const v = window.__v2, t = v.props.find((q) => q.id === id), r = v.getResult(); const sid = r.propStates[id].partner.crown; const s = v.props.find((q) => q.id === sid); return { tree: [t.step, Math.round(t.r / 0.03)], star: s ? [s.step, Math.round(s.r / 0.03)] : null, hung: !!sid, starLift: s ? +s.g.userData.state.lift.toFixed(2) : null, top: r.top }; }, treeId);
  log('8e_挪树带星', { ...moved, programs: await programs() });
  await shot('8e_挪树_星跟着');
  // f 撤销挪树：树和星一起回去
  await undo();
  await sleep(2500);
  log('8f_撤销挪树', { ...(await S()), programs: await programs() });
  await page.evaluate(() => window.__v2.selectTool('look'));
}

// —— 6 帧率（平安夜常驻，默认机位）——
if (args.includes('--perf') || true) {
  await page.evaluate(() => window.__v2.resetPerf());
  const fps = await page.evaluate((ms) => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(+(n * 1000 / (performance.now() - t0)).toFixed(1)); }; requestAnimationFrame(f); }), 4000);
  log('帧率', { fps, stats: await page.evaluate(() => window.__v2.stats()) });
}
// —— 7 链接往返：当前盒子编码 → 解码 → 再编码逐字节相同；挂上的星仍挂上 ——
log('链接往返', await page.evaluate(() => { const v = window.__v2; const a = v.encode(); const d = v.decode(a); v.applyCode(a); const b = v.encode(); const r = v.getResult(); return { same: a === b, len: a.length, hung: Object.values(r.propStates).filter((p) => p.states.includes('hung')).length, top: r.top }; }));
log('预编译', { ms: await page.evaluate(() => window.__v2precompileMs), programsEnd: await programs() });
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
console.log('errors:', errs.length ? errs.slice(0, 10).join('\n') : 0);
await browser.close();
