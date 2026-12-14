// v2 自测：打开 v2.html，查页面报错，截「默认全景 / 播放中 / 编辑中」，测 1920×1080 帧率与绘制调用；再查 lab/brush.html 和 v1 首页；
// 再测 M2 壳（G）：钥匙邀请、影响圈、松手求值、点立件 / 点罩子、摇一摇 / 暴风雪、让位、相机最近距离、60 秒提示、选款、「怎么玩」、午夜钟。
//   node src/v2/shoot-v2.mjs [输出目录=src/v2/shots] [--stub all|music|stage|react|fx|wonders|look|props] [--q high|low] [--phone] [--no-m2] [--howto] [--only-m2] [--only-newbie] [--ff luxe]
// 最后是新手路径回归（report.newbie，硬停点 2 · H1/H7/H9）：从默认状态起（默认工具「看」），两课之间不撤销、第一首不换机位。
// 第一阶段三态（12-02）：拧了钥匙（拧满、轻拧都算）= 演出：锁编辑，放完或按住钥匙 0.4 秒停下才解锁；点钥匙不再停（R15）。
// 需要 dev 服务在 127.0.0.1:5210。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const out = args[0] && !args[0].startsWith('--') ? args[0] : 'src/v2/shots';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const stub = opt('stub', ''), q = opt('q', 'high');
const FFQ = opt('ff', '') ? '&ff=' + opt('ff', '') : '';   // 功能开关透传（如 --ff luxe：精装器物开着跑一遍回归）
const phone = args.includes('--phone');
const onlyM2 = args.includes('--only-m2');   // 只跑 M2 壳那一段（迭代用）
const onlyNewbie = args.includes('--only-newbie');   // 只跑新手路径回归（迭代用）
const W = phone ? 390 : 1920, H = phone ? 844 : 1080;
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
  protocolTimeout: 300000,
});
async function openPage(url, ready) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 300)); });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(url, { waitUntil: 'load' });
  if (ready) await page.waitForFunction(ready, { timeout: 120000 });
  return { page, errs };
}
/** 刷子的一笔要从空地上起笔（H1 之后，按在立件上拖 = 挪立件）：从 (x, y) 起往右下找最近一个「点得到地面、不在立件 / 钥匙上」的点 */
const bareStart = (page, x, y) => page.evaluate(([x, y]) => {
  const v = window.__v2;
  for (let d = 0; d < 200; d += 6) for (const [dx, dy] of [[d, 0], [0, d], [-d, 0], [0, -d], [d, d], [-d, d]]) { const h = v.hitTest(x + dx, y + dy); if (h.ground && h.prop == null && !h.key) return { x: x + dx, y: y + dy }; }
  return { x, y };
}, [x, y]);
const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const fpsOver = (page, ms) => page.evaluate((ms) => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(+(n * 1000 / (performance.now() - t0)).toFixed(1)); }; requestAnimationFrame(f); }), ms);
const report = {};
/** R15：放歌中点钥匙不停，按住 0.4 秒才停。这里按住 0.6 秒 */
async function holdKey(page, touch = false) {
  const k = await page.evaluate(() => window.__v2.keyScreen());
  if (touch) { await page.touchscreen.touchStart(k.x, k.y); await sleep(600); await page.touchscreen.touchEnd(); }
  else { await page.mouse.move(k.x, k.y); await page.mouse.down(); await sleep(600); await page.mouse.up(); }
}
/** 手动轻拧（拖钥匙约 1 咔就松手）= 只放一圈（同样锁编辑） */
async function lightWind(page) {
  const k = await page.evaluate(() => window.__v2.keyScreen());
  await page.mouse.move(k.x, k.y); await page.mouse.down();
  for (let s = 1; s <= 8; s++) { await page.mouse.move(k.x + s * 14, k.y + s * 4); await sleep(30); }
  await page.mouse.up();
}

// —— v2 ——
if (!onlyM2 && !onlyNewbie) {
  const url = `http://127.0.0.1:5210/v2.html?capture=1&q=${q}${FFQ}${stub ? '&stub=' + stub : ''}`;
  const { page, errs } = await openPage(url, 'window.__v2 && window.__v2.ready === true');
  await page.addStyleTag({ content: '#hint,#toast{display:none!important}' });
  await frames(page, 20);
  report.modules = await page.evaluate(() => window.__v2.modules);
  const tag = phone ? 'phone_' : '';
  await page.screenshot({ path: path.join(out, `${tag}1_默认全景.jpg`), type: 'jpeg', quality: 90 });
  report.idleFps = await fpsOver(page, 3000);
  report.idleStats = await page.evaluate(() => window.__v2.stats());
  // 点钥匙 → 上弦 → 播放
  const k = await page.evaluate(() => window.__v2.keyScreen());
  if (phone) await page.touchscreen.tap(k.x, k.y); else await page.mouse.click(k.x, k.y);
  await sleep(500);
  report.windState = await page.evaluate(() => window.__v2.music && window.__v2.music.state);
  await sleep(3500);
  report.playState = await page.evaluate(() => ({ state: window.__v2.music.state, pos: +window.__v2.music.pos().toFixed(2), alpha: +window.__v2.alpha.toFixed(3) }));
  await page.screenshot({ path: path.join(out, `${tag}2_播放中.jpg`), type: 'jpeg', quality: 90 });
  await page.evaluate(() => window.__v2.resetPerf());
  report.playFps = await fpsOver(page, 4000);
  report.playStats = await page.evaluate(() => window.__v2.stats());
  // 拧了 = 演出：工具选不了、按岛面拖是转视角，盒子一格不变；点一下钥匙不停（R15）
  {
    const before = await page.evaluate(() => ({ code: window.__v2.encode(), az: window.__v2.camGoal.az }));
    const lock = await page.evaluate(() => { const v = window.__v2; v.selectTool('snow'); return { appState: v.appState, tool: v.tool, performed: document.body.classList.contains('performed') }; });
    const g = await page.evaluate(() => { const v = window.__v2; for (let y = 0.45; y < 0.7; y += 0.02) for (let x = 0.35; x < 0.65; x += 0.02) { const h = v.hitTest(x * innerWidth, y * innerHeight); if (h.ground && h.prop == null && !h.key) return { x: x * innerWidth, y: y * innerHeight }; } return null; });
    if (phone) { await page.touchscreen.touchStart(g.x, g.y); for (let s = 1; s <= 8; s++) { await page.touchscreen.touchMove(g.x + s * 12, g.y); await sleep(30); } await page.touchscreen.touchEnd(); }
    else { await page.mouse.move(g.x, g.y); await page.mouse.down(); for (let s = 1; s <= 8; s++) { await page.mouse.move(g.x + s * 12, g.y); await sleep(30); } await page.mouse.up(); }
    const k1 = await page.evaluate(() => window.__v2.keyScreen());
    if (phone) await page.touchscreen.tap(k1.x, k1.y); else await page.mouse.click(k1.x, k1.y);
    await sleep(400);
    const after = await page.evaluate(() => ({ code: window.__v2.encode(), az: window.__v2.camGoal.az, state: window.__v2.music.state, appState: window.__v2.appState }));
    report.listenLock = { ...lock, boxUnchanged: after.code === before.code, orbited: +(after.az - before.az).toFixed(3), tapKeyKeepsPlaying: after.state === 'playing', stillListen: after.appState === 'listen' };
  }
  // 按住钥匙停下 → 解锁
  await holdKey(page, phone);
  await sleep(2500);
  report.afterStop = await page.evaluate(() => ({ state: window.__v2.music.state, appState: window.__v2.appState }));
  // 轻拧（一圈）同样锁编辑（12-02 用户改判）：拧了就收回「看」，放的时候按岛面拖是转视角；放完解锁再刷一笔
  if (!phone) {
    await page.evaluate(() => window.__v2.selectTool('snow'));
    await lightWind(page);
    await sleep(3000);
    const lw = await page.evaluate(() => ({ laps: window.__v2.music.song && window.__v2.music.song.laps, appState: window.__v2.appState, tool: window.__v2.tool }));
    const c0 = await page.evaluate(() => window.__v2.encode());
    const { x: x0, y: y0 } = await bareStart(page, W * 0.42, H * 0.55);
    await page.mouse.move(x0, y0); await page.mouse.down();
    for (let s = 0; s <= 10; s++) { await page.mouse.move(x0 + s * 8, y0); await sleep(30); }
    const midMode = await page.evaluate(() => window.__v2.mode);
    await page.mouse.up();
    const lockedSame = (await page.evaluate(() => window.__v2.encode())) === c0;
    for (let i = 0; i < 200 && (await page.evaluate(() => window.__v2.appState)) !== 'make'; i++) await sleep(200);
    await sleep(800);
    await page.evaluate(() => { window.__v2.selectTool('snow'); window.__v2.setSize(1.1); });
    const b = await bareStart(page, W * 0.42, H * 0.55);
    await page.mouse.move(b.x, b.y); await page.mouse.down();
    for (let s = 0; s <= 30; s++) { await page.mouse.move(b.x + s * 6, b.y + Math.sin(s / 6) * 30); await sleep(30); }
    const mid = await page.evaluate(() => ({ state: window.__v2.music.state, mode: window.__v2.mode }));
    await page.screenshot({ path: path.join(out, `${tag}3_编辑中.jpg`), type: 'jpeg', quality: 90 });
    await page.mouse.up();
    const painted = (await page.evaluate(() => window.__v2.encode())) !== c0;
    report.edit = { lightWind: lw, dragWhilePlaying: midMode, boxUnchangedWhilePlaying: lockedSame, afterEnd: { ...mid, painted } };
    await page.evaluate(() => window.__v2.selectTool('look'));
  }
  report.events = await page.evaluate(() => { const L = window.__v2.eventLog; const c = {}; for (const e of L) c[e.type] = (c[e.type] || 0) + 1; return { count: c, leadSec: L.filter((e) => e.type === 'prop').slice(0, 6).map((e) => +(e.when - e.at).toFixed(3)) }; });
  // 存盘 → 刷新还原；复制链接 → 新页面按 hash 还原
  if (!phone) {
    const saved = await page.evaluate(() => ({ ls: localStorage.getItem('musicbox.v2.box'), now: window.__v2.encode() }));
    const url = await page.evaluate(() => { const c = window.__v2.encode(); return `${location.origin}${location.pathname}#${c}`; });
    await page.evaluate(() => { window.__noClear = true; });
    const p2 = await browser.newPage();
    await p2.setViewport({ width: W, height: H });
    await p2.evaluateOnNewDocument((v) => { try { localStorage.setItem('musicbox.v2.box', v); } catch (e) { /* */ } }, saved.ls);
    await p2.goto(`http://127.0.0.1:5210/v2.html?capture=1${FFQ}`, { waitUntil: 'load' });
    await p2.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
    const reload = await p2.evaluate(() => ({ origin: window.__v2.origin, code: window.__v2.encode() }));
    await p2.goto('about:blank');
    await p2.goto(url, { waitUntil: 'load' });
    await p2.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
    const viaLink = await p2.evaluate(() => ({ origin: window.__v2.origin, code: window.__v2.encode(), appState: window.__v2.appState }));
    await p2.close();
    report.persist = {
      savedMatchesCurrent: saved.ls === saved.now,
      reloadOrigin: reload.origin, reloadSame: reload.code === saved.ls,
      linkChars: url.length, linkOrigin: viaLink.origin, linkSame: viaLink.code === saved.now, linkAppState: viaLink.appState,
    };
  }
  report.v2Errors = errs;
  await page.close();
}

if (!phone && !onlyM2 && !onlyNewbie) {
  // —— lab/brush.html 与 v1 首页 ——
  {
    const { page, errs } = await openPage('http://127.0.0.1:5210/lab/brush.html?capture=1', 'window.__lab && window.__lab.ready === true');
    await frames(page, 10);
    await page.screenshot({ path: path.join(out, '9_lab_brush.jpg'), type: 'jpeg', quality: 80 });
    report.labBrush = { ok: true, errors: errs };
    await page.close();
  }
  {
    const { page, errs } = await openPage('http://127.0.0.1:5210/', null);
    await sleep(6000);
    await page.screenshot({ path: path.join(out, '9_v1_index.jpg'), type: 'jpeg', quality: 80 });
    report.v1 = { canvas: await page.evaluate(() => !!document.querySelector('canvas')), errors: errs };
    await page.close();
  }
}
// —— M2 壳（G）：上手、交互、影响圈、选款、「怎么玩」、松手求值、让位、相机最近距离、彩蛋 ——
//   截图进 <输出目录>（建议 src/v2/shots/m2-G）；--no-m2 跳过；--howto 顺手重截「怎么玩」的三张图（src/v2/ui/howto/）
if (!phone && !args.includes('--no-m2') && !onlyNewbie) {
  const m2 = {};
  const shot = (page, name) => page.screenshot({ path: path.join(out, `m2_${name}.jpg`), type: 'jpeg', quality: 88 });
  const ev = (page, fn, a) => page.evaluate(fn, a);
  // 1 首屏：钥匙邀请（非截图模式；第一次来，旁边有一句话；工具栏半透明）
  const { page, errs } = await openPage(`http://127.0.0.1:5210/v2.html?q=${q}${FFQ}${stub ? '&stub=' + stub : ''}`, 'window.__v2 && window.__v2.ready === true');
  await page.evaluate(() => { window.__busLog = []; const B = window.__v2.bus; for (const n of Object.values(B.names)) B.on(n, (p) => window.__busLog.push({ n, cause: p && p.cause, added: p && p.diff ? p.diff.reactions.added.map((x) => x.key) : undefined })); for (const n of ['egg:blizzard', 'egg:midnight', 'hint:near', 'prop:move']) B.on(n, () => window.__busLog.push({ n })); });
  await sleep(2200);
  m2.modules = await ev(page, () => window.__v2.modules);
  m2.invite = await ev(page, () => ({ inviting: window.__v2.onboard.inviting, label: document.getElementById('invite').classList.contains('on'), dim: document.body.classList.contains('inviting') }));
  await shot(page, '01_首屏钥匙邀请');
  const near0 = await ev(page, () => window.__v2.getResult().near.map((n) => `${n.key} ${n.gap}`));
  m2.demo = await ev(page, async () => {
    const v = window.__v2, r = v.getResult();
    const sc = await import('/src/v2/music/score.js');
    const plan = sc.buildPlan(v.buildScore());
    return { props: v.props.map((p) => `${p.type}@${p.step}b${p.band}`).join(' '), chords: plan.sectors.map((x) => x.chord || '-').join(' '), mode: plan.mode, reactions: r.reactions.map((x) => x.key), gifts: r.gifts.map((g) => `${g.id}:${g.content}`) };
  });
  m2.demo.near = near0;
  // 2 刷子悬停：附近「因」的圈（刷雪 → 灯的 1.2 圈）
  const mainLamp = await ev(page, () => { const r = window.__v2.getResult(); const n = r.near.find((x) => x.rid === 'N1' && x.kind === 'far'); return n ? { id: n.anchor, gap: n.gap, cell: n.other && n.other.cells ? n.other.cells[0] : null } : null; });
  m2.mainLamp = mainLamp;
  await ev(page, () => { window.__v2.setShot('wide'); window.__v2.selectTool('snow'); window.__v2.setSize(0.8); });
  await sleep(400);
  const lampXY = await ev(page, (id) => { const p = window.__v2.props.find((q) => q.id === id); const s = window.__v2.worldScreen(p.x, window.__v2.terrain.height(p.x, p.z), p.z); return { ...s, x3: p.x, z3: p.z }; }, mainLamp.id);
  await page.mouse.move(lampXY.x + 40, lampXY.y + 10);
  await sleep(300);
  m2.brushRings = await ev(page, () => window.__v2.rings.count);
  await shot(page, '02_刷子悬停影响圈');
  // 3 拿着小灯悬停：它自己的两圈
  await ev(page, () => window.__v2.selectTool('lamp'));
  await page.mouse.move(lampXY.x - 120, lampXY.y + 80);
  await sleep(300);
  m2.holdRings = await ev(page, () => window.__v2.rings.count);
  await shot(page, '03_拿着小灯影响圈');
  // 4 上手那两处「差一点」：从开场机位，把灯 / 雪人往雪 / 水那边横着挪一拍（拖立件本身） → 松手才求值 → 融雪 / 结冰。前后各截一张
  async function nudge(id, dStep, tag) {
    await ev(page, () => { window.__v2.setShot('wide'); window.__v2.selectTool('lamp'); });
    await page.mouse.move(5, 5);
    await sleep(500);
    const d = await ev(page, ([id, dStep]) => {
      const v = window.__v2, p = v.props.find((q) => q.id === id);
      const th = (p.step + dStep) * Math.PI * 2 / 32, tx = p.r * Math.cos(th), tz = p.r * Math.sin(th);
      // 按在立件上半身拖（脚常被前景挡住）；脚跟着指针走同样的屏幕位移
      const hy = p.g.position.y + (p.g.userData.lightY || p.g.userData.height || 1) * 0.7;
      const a = v.worldScreen(p.x, hy, p.z), f0 = v.worldScreen(p.x, p.g.position.y, p.z), f1 = v.worldScreen(tx, v.terrain.height(tx, tz), tz);
      return { a, b: { x: a.x + f1.x - f0.x, y: a.y + f1.y - f0.y }, before: { step: p.step, band: p.band }, px: Math.round(Math.hypot(f1.x - f0.x, f1.y - f0.y)) };
    }, [id, dStep]);
    await shot(page, `${tag}a_挪之前`);
    const nRes0 = await ev(page, () => window.__busLog.filter((e) => e.n === 'react:result').length);
    await page.mouse.move(d.a.x, d.a.y); await page.mouse.down();
    for (let s = 1; s <= 10; s++) { await page.mouse.move(d.a.x + (d.b.x - d.a.x) * s / 10, d.a.y + (d.b.y - d.a.y) * s / 10); await sleep(30); }
    const during = await ev(page, () => ({ mode: window.__v2.mode, results: window.__busLog.filter((e) => e.n === 'react:result').length, holds: window.__busLog.filter((e) => e.n === 'prop:hold').length, rings: window.__v2.rings.count }));
    await shot(page, `${tag}b_拖着`);
    await page.mouse.up(); await page.mouse.move(5, 5);
    await sleep(250);
    const after = await ev(page, (id) => { const v = window.__v2, p = v.props.find((q) => q.id === id), r = v.getResult(); const last = window.__busLog.filter((e) => e.n === 'react:result').pop(); const mine = r.reactions.find((x) => x.anchor === id && (x.rid === 'N1' || x.rid === 'N2')); return { step: p.step, band: p.band, cells: mine ? mine.cells.length : 0, rid: mine ? mine.rid : null, lastCause: last ? last.cause : null, lastAdded: last ? last.added : null }; }, id);
    await sleep(3800);                                              // 首演（第一次发现 ×2）演完、派生层落定
    await shot(page, `${tag}c_松手之后`);
    return { screenPx: d.px, resultsWhileDragging: during.results - nRes0, holdEvents: during.holds, ringsWhileDragging: during.rings, mode: during.mode, before: d.before, after };
  }
  const enc0 = await ev(page, () => ({ code: window.__v2.encode(), grid: Array.from(window.__v2.quantize()).join(',') }));
  m2.dragLamp = await nudge(mainLamp.id, 1, '04');
  // 编码不变（约定 §4）：灯化了雪以后，底层粗网格逐格不变；撤销把灯挪回去，链接逐字节回到拖之前
  {
    const melt = await ev(page, () => { const r = window.__v2.getResult(); let n = 0; for (const d of r.derived) if (d === 1) n++; return n; });
    const grid1 = await ev(page, () => Array.from(window.__v2.quantize()).join(','));
    await page.click('[data-act="undo"]');
    await sleep(1200);
    const code2 = await ev(page, () => window.__v2.encode());
    m2.encodeInvariance = { meltCells: melt, gridSameAfterMelt: grid1 === enc0.grid, codeSameAfterUndo: code2 === enc0.code };
  }
  const nearMan = await ev(page, () => { const n = window.__v2.getResult().near.find((x) => x.rid === 'N2' && x.kind === 'far'); return n ? { id: n.anchor, gap: n.gap } : null; });
  m2.nearSnowman = nearMan;
  if (nearMan) {
    const dir = await ev(page, (id) => { const v = window.__v2, p = v.props.find((q) => q.id === id), b = v.getBase(); for (const ds of [1, -1]) { /* 朝水的那一边 */ const th = (p.step + ds) * Math.PI / 16; let n = 0; for (let k = 0; k < 2304; k++) { const i = k % 48, j = (k / 48) | 0, x = -7 + (i + 0.5) * 14 / 48, z = -7 + (j + 0.5) * 14 / 48, s = b.grid[k]; if (s !== 255 && ((s / 3 | 0) === 3 || s % 3 === 2) && Math.hypot(x - p.r * Math.cos(th), z - p.r * Math.sin(th)) <= 1) n++; } if (n) return ds; } return 1; }, nearMan.id);
    m2.freezeSnowman = await nudge(nearMan.id, dir, '05');
    await page.click('[data-act="undo"]');
    await sleep(800);
  }
  // 5 点立件：唱一声（不拿起、不移走）
  const nProps0 = await ev(page, () => window.__v2.props.length);
  const tp = await ev(page, () => window.__v2.propScreen(3));
  await page.mouse.click(tp.x, tp.y);
  await sleep(200);
  m2.tapProp = await ev(page, (n0) => ({ tapEvents: window.__busLog.filter((e) => e.n === 'tap:prop').length, propsSame: window.__v2.props.length === n0, unlocked: window.__v2.audio.unlocked }), nProps0);
  // 6 点罩子：扬一团雪
  const domePt = await ev(page, () => { const v = window.__v2; for (let y = 0.08; y < 0.5; y += 0.02) for (let x = 0.3; x < 0.7; x += 0.02) { const h = v.hitTest(x * innerWidth, y * innerHeight); if (h.dome && !h.ground && !h.prop && !h.key) return { x: x * innerWidth, y: y * innerHeight }; } return null; });
  await page.mouse.click(domePt.x, domePt.y);
  await sleep(350);
  m2.tapDome = await ev(page, () => ({ events: window.__busLog.filter((e) => e.n === 'tap:dome').length, flakes: window.__v2.snow.active }));
  await shot(page, '06_点罩子扬雪');
  // 7 摇一摇：拖视角时 1 秒内来回 3 次；持续摇 3 下 → 暴风雪
  const sx = 200, sy = 300;
  async function shakeOnce() {
    await page.mouse.move(sx, sy); await page.mouse.down();
    for (let k = 0; k < 4; k++) { await page.mouse.move(sx + 160, sy, { steps: 3 }); await page.mouse.move(sx - 20, sy, { steps: 3 }); }
    await page.mouse.up();
  }
  await shakeOnce();
  await sleep(250);
  m2.shake = await ev(page, () => ({ shakes: window.__busLog.filter((e) => e.n === 'shake').length, flakes: window.__v2.snow.active }));
  await shot(page, '07_摇一摇');
  await sleep(700); await shakeOnce(); await sleep(700); await shakeOnce();
  await sleep(600);
  m2.blizzard = await ev(page, () => ({ shakes: window.__busLog.filter((e) => e.n === 'shake').length, blizzard: window.__busLog.filter((e) => e.n === 'egg:blizzard').length, windK: +window.__v2.snow.windK.toFixed(2), flakes: window.__v2.snow.active }));
  await sleep(1500);
  await shot(page, '08_暴风雪');
  // 8 自动让位：在罩边放一个礼物盒（拆开后蹦出物伸出约 1.2，会碰玻璃）→ 同拍放下（同带调半径或挪到相邻带），不出字
  await ev(page, () => { window.__v2.setShot('wide'); window.__v2.selectTool('gift'); });
  await sleep(600);
  const edge = await ev(page, () => {
    const v = window.__v2;
    // 找一拍：r = 4.8（第 2 带）放松会顶罩、点下去打在地面上（不在别的立件上）
    let th = 0, r = 6.6, x = 0, z = 0;
    for (let st = 0; st < 32; st++) {
      th = st * Math.PI * 2 / 32; x = r * Math.cos(th); z = r * Math.sin(th);
      const sc = v.worldScreen(x, v.terrain.height(x, z), z), h = v.hitTest(sc.x, sc.y), y = v.yieldPlace('gift', x, z);
      if (h.ground && Math.hypot(h.gx - x, h.gz - z) < 0.15 && h.prop == null && !h.key && sc.y > 380 && y && y.r !== v.snapPlace(x, z).r) break;
    }
    const s0 = v.snapPlace(x, z), s = v.yieldPlace('gift', x, z), edge = v.yieldPlace('tree', 6.5 * Math.cos(th), 6.5 * Math.sin(th));
    return { s0: { step: s0.step, band: s0.band, r: +s0.r.toFixed(2) }, s: s && { step: s.step, band: s.band, r: +s.r.toFixed(2) }, treeAtRim: edge ? `b${edge.band}` : 'bounce', scr: v.worldScreen(x, v.terrain.height(x, z), z), n: v.props.length };
  });
  await page.mouse.click(edge.scr.x, edge.scr.y);
  await sleep(300);
  m2.yield = { ...edge, placed: await ev(page, (n) => { const v = window.__v2; const p = v.props[v.props.length - 1]; return v.props.length > n ? { step: p.step, band: p.band, r: +p.r.toFixed(2) } : null; }, edge.n), toastShown: await ev(page, () => document.getElementById('toast').classList.contains('on')) };
  // 8a 长大的松：每个音高带都能放；靠罩边的带夹住滋长、最外一带整件缩小（按 32 拍取最小 / 最大）
  m2.pineByBand = await ev(page, () => {
    const v = window.__v2, out = {};
    for (let b = 0; b < 8; b++) {
      const r = 6.6 - 0.7 * (b + 0.5); let gMin = 1, gMax = 0, sMin = 1, none = 0;
      for (let st = 0; st < 32; st++) { const th = st * Math.PI / 16, f = v.growFit('tree', r * Math.cos(th), r * Math.sin(th)); if (!f) { none++; continue; } gMin = Math.min(gMin, f.growMax); gMax = Math.max(gMax, f.growMax); sMin = Math.min(sMin, f.fitScale); }
      out['b' + b] = `grow ${gMin.toFixed(2)}–${gMax.toFixed(2)}（×${(1 + 0.25 * gMin).toFixed(2)}–${(1 + 0.25 * gMax).toFixed(2)}）scale≥${sMin.toFixed(2)}${none ? ' 放不下×' + none : ''}`;
    }
    return out;
  });
  // 8b 新立件：铃兰、小住客（D2 交付）放下，拧钥匙后小住客坐起来听
  m2.newKinds = { pickable: await ev(page, () => window.__v2.modules.pickable) };
  m2.newKinds.spots = {};
  for (const [kind, x, z] of [['lily', -1.2, 2.2], ['guest', 0.2, 2.9]]) {
    if (!m2.newKinds.pickable.includes(kind)) continue;
    await ev(page, (k) => window.__v2.selectTool(k), kind);
    await page.mouse.move(5, 5);
    // 目标附近由近到远找：屏幕点打得到地面、没压在别的立件 / 钥匙上、打到的地面就在试的那一点（不是透过别的东西），而且放得下
    const pt = await ev(page, ([kind, x, z]) => {
      const v = window.__v2;
      for (let d = 0; d <= 1.6; d += 0.2) for (let a = 0; a < 12; a++) {
        const th = a * Math.PI / 6, tx = x + d * Math.cos(th), tz = z + d * Math.sin(th);
        const sc = v.worldScreen(tx, v.terrain.height(tx, tz), tz), h = v.hitTest(sc.x, sc.y);
        if (h.ground && h.prop == null && !h.key && Math.hypot(h.gx - tx, h.gz - tz) < 0.2 && v.yieldPlace(kind, tx, tz)) return { ...sc, tx: +tx.toFixed(2), tz: +tz.toFixed(2) };
        if (d === 0) break;
      }
      return null;
    }, [kind, x, z]);
    m2.newKinds.spots[kind] = pt;
    if (!pt) continue;
    const n0 = await ev(page, () => window.__v2.props.length);
    await page.mouse.click(pt.x, pt.y);
    await sleep(250);
    m2.newKinds.spots[kind].placed = (await ev(page, () => window.__v2.props.length)) > n0;
  }
  m2.newKinds.placed = await ev(page, () => window.__v2.props.filter((p) => p.type === 'lily' || p.type === 'guest').map((p) => `${p.type}@${p.step}b${p.band}`));
  await ev(page, () => window.__v2.selectTool('look'));
  await page.mouse.move(5, 5);
  { const kk = await ev(page, () => window.__v2.keyScreen()); await page.mouse.click(kk.x, kk.y); }
  await sleep(3500);
  m2.newKinds.guestPose = await ev(page, () => { const g = window.__v2.props.find((p) => p.type === 'guest'); return g ? +(g.g.userData.state ? g.g.userData.state.pose : -1).toFixed(2) : null; });
  m2.newKinds.appState = await ev(page, () => window.__v2.appState);
  await shot(page, '08b_铃兰与小住客');
  await holdKey(page);
  await sleep(1500);
  m2.newKinds.afterHoldKey = await ev(page, () => ({ appState: window.__v2.appState, state: window.__v2.music.state }));
  // 8c 首演聚焦钩子（给 C1）：ctx.camera.focus 推近 → 滚轮一碰就取消、还给用户
  {
    await ev(page, () => window.__v2.setShot('wide'));
    await sleep(5000);                                             // 等 C1 前面的首演演完（它演完会 release 自己的聚焦）
    const d0 = await ev(page, () => window.__v2.cam.dist);
    const focusLamp = () => { const v = window.__v2, p = v.props.find((q) => q.type === 'lamp' && q.step === 4) || v.props.find((q) => q.type === 'lamp'); return v.ctx.camera.focus(new v.camera.position.constructor(p.x, 0.5, p.z), 0.3, 0.6); };
    const refusedInMake = !(await ev(page, focusLamp));
    await ev(page, () => { window.__v2.flags.focusMake = true; });
    const ok = await ev(page, focusLamp);
    await sleep(1200);
    const d1 = await ev(page, () => ({ dist: window.__v2.cam.dist, active: window.__v2.ctx.cameraFocus.active }));
    await page.mouse.move(W / 2, H / 3); await page.mouse.wheel({ deltaY: 1 });
    await sleep(900);
    const d2 = await ev(page, () => ({ dist: window.__v2.cam.dist, active: window.__v2.ctx.cameraFocus.active }));
    await ev(page, () => { window.__v2.flags.focusMake = false; });
    m2.cameraFocus = { refusedInMakeByDefault: refusedInMake, acceptedWithFlag: ok, distBefore: +d0.toFixed(2), distFocused: +d1.dist.toFixed(2), activeFocused: d1.active, distAfterWheel: +d2.dist.toFixed(2), activeAfterWheel: d2.active };
    await ev(page, () => window.__v2.setShot('wide'));
  }
  // 9 相机最近距离：滚轮推到底
  for (let k = 0; k < 30; k++) await page.mouse.wheel({ deltaY: -400 });
  await sleep(1200);
  m2.minDist = await ev(page, () => ({ dist: +window.__v2.camGoal.dist.toFixed(2), camToDomeCenter: +window.__v2.camera.position.distanceTo(new window.__v2.camera.position.constructor(0, -0.38, 0)).toFixed(2) }));
  await shot(page, '09_最近距离');
  await ev(page, () => window.__v2.setShot('wide'));
  // 10 60 秒提示：把安静计时拨到 59.5 秒 → 差一点的灯呼吸两下
  await ev(page, () => { window.__v2.onboard.quiet = 59.5; });
  await sleep(1400);
  m2.hint60 = await ev(page, () => { const h = window.__busLog.filter((e) => e.n === 'hint:near'); const v = window.__v2; return { hints: v.onboard.hints, breathing: v.props.filter((p) => p.breath > 0).map((p) => `${p.type}#${p.id}`) }; });
  await shot(page, '10_60秒提示灯呼吸');
  // 11 选款：打开面板，选黑檀 + 心形 + 深蓝 → 存盘 / 链接带外观，还原后一致
  const lookBtn = await page.$('[data-act="look"]');
  m2.picker = { visible: !!lookBtn && await ev(page, () => !document.querySelector('[data-act="look"]').hidden) };
  if (m2.picker.visible) {
    await lookBtn.click();
    await sleep(200);
    for (const sel of ['[data-k="style"][data-v="1"]', '[data-k="handle"][data-v="1"]', '[data-k="bg"][data-v="1"]']) { await page.click('#picker ' + sel); await sleep(150); }
    await sleep(600);
    await shot(page, '11_选款');
    const codeLook = await ev(page, () => ({ look: window.__v2.look, code: window.__v2.encode(), lookApi: window.__v2.ctx.look && window.__v2.ctx.look.get ? window.__v2.ctx.look.get() : null }));
    const p3 = await browser.newPage();
    await p3.setViewport({ width: W, height: H });
    await p3.goto(`http://127.0.0.1:5210/v2.html?capture=1${FFQ}#${codeLook.code}`, { waitUntil: 'load' });
    await p3.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
    const back = await p3.evaluate(() => ({ look: window.__v2.look, code: window.__v2.encode() }));
    await p3.close();
    Object.assign(m2.picker, { chosen: codeLook.look, lookApi: codeLook.lookApi, linkChars: codeLook.code.length, restoredLook: back.look, sameCode: back.code === codeLook.code });
    await lookBtn.click();
  }
  // 12 「怎么玩」
  await page.click('[data-act="howto"]');
  await sleep(500);
  m2.howto = await ev(page, () => ({ open: window.__v2.howto.isOpen, imgs: [...document.querySelectorAll('#howto img')].map((i) => i.naturalWidth > 0) }));
  await shot(page, '12_怎么玩');
  await page.click('#howto .ht-ok');
  // 13 午夜钟：拨钟到 23:59:58，拧钥匙放，跨过 0:00
  {
    const { page: p4, errs: e4 } = await openPage(`http://127.0.0.1:5210/v2.html?capture=1${FFQ}`, 'window.__v2 && window.__v2.ready === true');
    await p4.evaluate(() => { window.__eggs = 0; window.__v2.bus.on('egg:midnight', () => window.__eggs++); window.__v2.eggs.setClock('23:59:57'); });
    const k = await p4.evaluate(() => window.__v2.keyScreen());
    await p4.mouse.click(k.x, k.y);
    await sleep(4500);
    m2.midnight = { chimed: await p4.evaluate(() => window.__eggs), state: await p4.evaluate(() => window.__v2.music.state), errors: e4 };
    await p4.close();
  }
  m2.perf = await ev(page, async () => { const v = window.__v2; v.resetPerf(); return null; });
  m2.fps = await fpsOver(page, 3000);
  m2.stats = await ev(page, () => window.__v2.stats());
  m2.evalMs = await ev(page, () => +window.__v2.evalMs.toFixed(2));
  m2.busCounts = await ev(page, () => { const c = {}; for (const e of window.__busLog) c[e.n] = (c[e.n] || 0) + 1; return c; });
  m2.errors = errs;
  await page.close();
  // 「怎么玩」配图（截图模式，固定机位）：--howto
  if (args.includes('--howto')) {
    const dir = 'src/v2/ui/howto';
    fs.mkdirSync(dir, { recursive: true });
    const { page: hp } = await openPage(`http://127.0.0.1:5210/v2.html?capture=1&q=high${FFQ}`, 'window.__v2 && window.__v2.ready === true');
    const HW = 1600, HH = 1200;
    await hp.setViewport({ width: HW, height: HH });
    await hp.addStyleTag({ content: '#ui{display:none!important}' });
    await sleep(900);
    const crop = async (name, cx, cy, w = 960, h = 720) => {
      const x = Math.max(0, Math.min(HW - w, cx - w / 2)), y = Math.max(0, Math.min(HH - h, cy - h / 2));
      await hp.screenshot({ path: path.join(dir, name), type: 'jpeg', quality: 82, clip: { x, y, width: w, height: h } });
    };
    // 1 钥匙：钥匙 + 半个罩子
    const k1 = await hp.evaluate(() => window.__v2.keyScreen());
    await crop('1-key.jpg', k1.x - 260, k1.y - 200);
    // 2 刷地：雪地近景，刷一笔雪（光圈 + 刚刷上的雪）
    await hp.evaluate(() => { const v = window.__v2; v.setShot('stream'); v.selectTool('snow'); v.setSize(0.9); });
    await sleep(900);
    const b0 = await bareStart(hp, HW * 0.36, HH * 0.6);
    await hp.mouse.move(b0.x, b0.y); await hp.mouse.down();
    for (let s = 0; s <= 24; s++) { await hp.mouse.move(b0.x + s * 14, b0.y + Math.sin(s / 4) * 26); await sleep(35); }
    await hp.mouse.up(); await hp.mouse.move(b0.x + 24 * 14 + 30, b0.y);
    await sleep(600);
    await crop('2-brush.jpg', HW * 0.5, HH * 0.55);
    // 3 摆东西：拿着小灯的虚影 + 影响圈
    await hp.evaluate(() => { const v = window.__v2; v.setShot('snow'); v.selectTool('lamp'); });
    await sleep(900);
    await hp.mouse.move(HW * 0.47, HH * 0.6);
    await sleep(600);
    await crop('3-place.jpg', HW * 0.5, HH * 0.5);
    await hp.close();
    m2.howtoShots = ['1-key.jpg', '2-brush.jpg', '3-place.jpg'];
  }
  report.m2 = m2;
}

// —— 新手路径回归（硬停点 2 · H1 / H7 / H9）：一律从默认状态开始，像第一次来的人那样操作 ——
//   不预选工具（默认「草」）、两课之间不撤销、拧钥匙不换机位。Fable 的走查（lab/review/round6-反应与奇观/fable/m2/walk.mjs）撞出来的三处都在这里核：
//   A 第一课：按住上手那盏灯拖一拍 → 灯挪过去、化雪，地面一笔都没刷（H1①）
//   B 第二课（接着 A，不撤销）：按雪人上半身 → 拿起的是雪人，不是灯；拖一拍 → 结冰，灯和融雪不变（H1②）
//   C 默认外观：胡桃 + 黄铜 + 双环柄，链接里不写外观扩展（H7）
//   D 第一首（新页面，一来就拧）：礼物第一次过线拆开，默认机位下连续截帧，量礼物四周亮起来的暖色像素（H9）
//   E 同一首听完：「怎么玩」不在播放 / 结尾里弹，等回到入夜、钥匙停住再过约 1.5 秒（H1③）
if (!phone && !args.includes('--no-m2')) {
  const nb = {};
  const ev = (page, fn, a) => page.evaluate(fn, a);
  const shotN = (page, name) => page.screenshot({ path: path.join(out, `newbie_${name}.jpg`), type: 'jpeg', quality: 88 });
  // —— A、B、C ——
  {
    const { page, errs } = await openPage(`http://127.0.0.1:5210/v2.html?q=${q}${FFQ}`, 'window.__v2 && window.__v2.ready === true');
    await sleep(2200);
    const st = () => ev(page, () => { const v = window.__v2, r = v.getResult(); return {
      tool: document.querySelector('#ui [data-tool].on')?.dataset.tool, grid: Array.from(v.quantize()).join(','),
      props: Object.fromEntries(v.props.map((p) => [p.id, `${p.type}@${p.step}b${p.band}`])),
      cells: Object.fromEntries(r.reactions.filter((x) => x.rid === 'N1' || x.rid === 'N2').map((x) => [x.key, x.cells.length])),
      wonders: r.wonders.map((w) => w.wid) }; });
    const s0 = await st();
    nb.start = { tool: s0.tool, wonders: s0.wonders, defaultLook: s0.tool === 'look' };
    const ids = await ev(page, () => { const r = window.__v2.getResult(); const f = (rid) => (r.near.find((n) => n.rid === rid && n.kind === 'far') || {}).anchor ?? null; return { lamp: f('N1'), man: f('N2') }; });
    // 按在立件上半身（脚常被前景挡住），脚跟着指针走一拍的屏幕位移；松手后等首演（含聚焦）演完
    async function drag(id, dStep, tag, toolFor) {
      const d = await ev(page, ([id, dStep]) => {
        const v = window.__v2, p = v.props.find((q) => q.id === id);
        const th = (p.step + dStep) * Math.PI * 2 / 32, tx = p.r * Math.cos(th), tz = p.r * Math.sin(th);
        const hy = p.g.position.y + (p.g.userData.lightY || p.g.userData.height || 1) * 0.7;
        const a = v.worldScreen(p.x, hy, p.z), f0 = v.worldScreen(p.x, p.g.position.y, p.z), f1 = v.worldScreen(tx, v.terrain.height(tx, tz), tz);
        return { a, b: { x: a.x + f1.x - f0.x, y: a.y + f1.y - f0.y }, picked: v.hitTest(a.x, a.y).prop };
      }, [id, dStep]);
      await shotN(page, `${tag}a_之前`);
      await page.click(`#ui [data-tool="${toolFor}"]`); await page.mouse.move(5, 5); await sleep(200);
      await page.mouse.move(d.a.x, d.a.y); await page.mouse.down();
      for (let s = 1; s <= 10; s++) { await page.mouse.move(d.a.x + (d.b.x - d.a.x) * s / 10, d.a.y + (d.b.y - d.a.y) * s / 10); await sleep(30); }
      const mode = await ev(page, () => window.__v2.mode);
      await page.mouse.up(); await page.mouse.move(5, 5);
      await sleep(4200);
      await shotN(page, `${tag}b_之后`);
      return { picked: d.picked, modeWhileDragging: mode };
    }
    const dA = await drag(ids.lamp, 1, 'A1_第一课拖灯', 'lamp');
    const s1 = await st();
    nb.lesson1 = { ...dA, expect: ids.lamp, lamp: `${s0.props[ids.lamp]} → ${s1.props[ids.lamp]}`, meltCells: s1.cells[`N1:${ids.lamp}`] || 0, groundUnchanged: s1.grid === s0.grid };
    nb.lesson1.ok = dA.picked === ids.lamp && dA.modeWhileDragging === 'move' && nb.lesson1.meltCells > 0 && nb.lesson1.groundUnchanged && s1.props[ids.lamp] !== s0.props[ids.lamp];
    // 第二课之前：灯和雪人的屏幕外框（实体部分），看灯是不是挡在雪人前面
    nb.boxesAfterLesson1 = await ev(page, ([a, b]) => {
      const v = window.__v2, T = v.camera.position.constructor;
      const box = (id) => { const p = v.props.find((q) => q.id === id); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; p.g.updateWorldMatrix(true, true);
        p.g.traverse((o) => { if (!o.isMesh || o.isSprite || !o.visible) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox;
          for (let k = 0; k < 8; k++) { const q = new T(k & 1 ? bb.max.x : bb.min.x, k & 2 ? bb.max.y : bb.min.y, k & 4 ? bb.max.z : bb.min.z).applyMatrix4(o.matrixWorld), s = v.worldScreen(q.x, q.y, q.z); x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y); } });
        return { x0: Math.round(x0), x1: Math.round(x1), depth: +v.camera.position.distanceTo(p.g.position).toFixed(2) }; };
      return { lamp: box(a), snowman: box(b) };
    }, [ids.lamp, ids.man]);
    const dB = await drag(ids.man, 1, 'B1_第二课拖雪人', 'snowman');
    const s2 = await st();
    nb.lesson2 = { ...dB, expect: ids.man, snowman: `${s1.props[ids.man]} → ${s2.props[ids.man]}`, freezeCells: s2.cells[`N2:${ids.man}`] || 0,
      lampStill: s2.props[ids.lamp] === s1.props[ids.lamp], meltStill: (s2.cells[`N1:${ids.lamp}`] || 0) === nb.lesson1.meltCells, groundUnchanged: s2.grid === s0.grid };
    nb.lesson2.ok = dB.picked === ids.man && dB.modeWhileDragging === 'move' && nb.lesson2.freezeCells > 0 && nb.lesson2.lampStill && nb.lesson2.meltStill && nb.lesson2.groundUnchanged;
    nb.wondersAfter = s2.wonders;
    // C 默认外观
    // 链接逐字节不变：现在的编码 = 同一个盒子去掉外观再编一次（默认外观不写扩展）
    nb.look = await ev(page, async () => { const v = window.__v2, c = await import('/src/v2/data/codec3.js'), code = v.encode(), d = v.decode(code); const box = { ...d.box }; delete box.look; delete box.letter;
      return { look: v.look, lookApi: v.ctx.look ? v.ctx.look.get() : null, handles: Object.entries(v.key.userData.handles || {}).filter(([, g]) => g.visible).map(([n]) => n), linkSameAsNoLook: c.encodeBox3(box) === code }; });
    nb.look.ok = nb.look.look.style === 0 && nb.look.look.handle === 0 && nb.look.look.bg === 0 && nb.look.handles.join() === 'doubleRing' && nb.look.linkSameAsNoLook;
    nb.errorsLessons = errs;
    await page.close();
  }
  // —— D、E：新页面，一来就拧钥匙（第一首） ——
  {
    const { page, errs } = await openPage(`http://127.0.0.1:5210/v2.html?q=${q}${FFQ}`, 'window.__v2 && window.__v2.ready === true');
    await sleep(2200);
    await ev(page, () => { window.__nb = { gift: null, end: null, howto: null }; const B = window.__v2.bus;
      B.on('gift:open', (p) => { if (!window.__nb.gift) window.__nb.gift = { t: performance.now(), id: p.id, content: p.content }; });
      B.on('song:end', (p) => { window.__nb.end = { t: performance.now(), when: p.when }; });
      B.on('howto:auto', () => { window.__nb.howto = performance.now(); }); });
    const gift = await ev(page, () => { const g = window.__v2.props.find((p) => p.type === 'gift'); return g ? { id: g.id, step: g.step, band: g.band, palette: g.g.userData.palette, ground: window.__v2.ctx.sampleGround(g.x, g.z).type || window.__v2.ctx.sampleGround(g.x, g.z) } : null; });
    nb.gift = { ...gift };
    // 背景（12-02 修测量）：裁切框跟着礼物走，框里礼物以外的东西（灯照亮的草、灯头、经线铃）随盒子转角变化很大——
    // 同一套代码、不放歌、礼物不开，礼物过线前 1.5 拍框里有 300–450 个暖亮像素，过线后只剩 10 左右（旧版 435 → 240）。
    // 原来拿「拆开前几帧的最大值」当背景，量到的是过线前的环境，不是拆开时的环境，结果随机落在 1.0–1.9 秒之间。
    // 现在开歌前先把盒子转到礼物过线前后同样的拍位置（spinTo，不放歌、礼物没开），逐拍量同一个框的背景；实测每帧减掉同一拍位置的背景。
    const warmOf = (f) => ev(page, async (f) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + f.b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        const px = (i / 4) % c.width + f.clip.x, py = Math.floor(i / 4 / c.width) + f.clip.y;
        if (f.lamps.some((l) => (px - l.x) ** 2 + (py - l.y) ** 2 < 1600)) continue;
        const L = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
        if (L > 215 && d[i] - d[i + 2] > 40) n++;
      }
      return n;
    }, { b64: f.b64, clip: f.clip, lamps: f.lamps });
    const giftFrame = (gid, pos) => ev(page, ([gid, pos]) => { const v = window.__v2; if (pos != null) v.spinTo(pos); const p = v.props.find((q) => q.id === gid), s = v.worldScreen(p.x, p.g.position.y + 0.5, p.z);
      const lamps = v.props.filter((q) => q.type === 'lamp').map((q) => v.worldScreen(q.x, q.g.position.y + (q.g.userData.lightY || 2), q.z));
      return { t: performance.now(), x: s.x, y: s.y, lamps, pos: v.music ? v.music.pos() : v.ctx.pos(), open: window.__nb.gift ? window.__nb.gift.t : null }; }, [gid, pos]);
    const bgRows = [];
    for (let d = -3; d <= 5.001; d += 0.25) {
      await giftFrame(gift.id, gift.step + d); await sleep(60);
      const info = await giftFrame(gift.id, gift.step + d);
      const clip = { x: Math.round(info.x - 60), y: Math.round(info.y - 80), width: 145, height: 125 };
      bgRows.push({ d, warm: await warmOf({ b64: await page.screenshot({ type: 'png', clip, encoding: 'base64' }), clip, lamps: info.lamps }) });
    }
    await ev(page, () => window.__v2.spinTo(0));
    const bgAt = (d) => { if (d <= bgRows[0].d) return bgRows[0].warm; for (let i = 1; i < bgRows.length; i++) if (d <= bgRows[i].d) { const a = bgRows[i - 1], b = bgRows[i], u = (d - a.d) / (b.d - a.d); return a.warm + (b.warm - a.warm) * u; } return bgRows[bgRows.length - 1].warm; };
    const k = await ev(page, () => window.__v2.keyScreen());
    await page.mouse.click(k.x, k.y); await page.mouse.move(5, 5);
    // 等到礼物差约 1.5 拍过线，然后连续截礼物四周（PNG 小图），直到拆开后 3 秒
    for (let i = 0; i < 600; i++) {
      const s = await ev(page, (gid) => { const v = window.__v2, p = v.props.find((q) => q.id === gid); return { pos: v.music ? v.music.pos() : 0, step: p.step, open: !!window.__nb.gift }; }, gift.id);
      const dd = ((s.step - s.pos) % 32 + 32) % 32;
      if (s.open || (s.pos > 4 && dd > 0 && dd < 1.6)) break;
      await sleep(100);
    }
    const frames = [];
    const t0 = Date.now();
    while (Date.now() - t0 < 6000) {
      const info = await giftFrame(gift.id, null);
      const clip = { x: Math.round(info.x - 60), y: Math.round(info.y - 80), width: 145, height: 125 };
      const b64 = await page.screenshot({ type: 'png', clip, encoding: 'base64' });
      frames.push({ ...info, clip, b64 });
      if (frames.length % 2 === 0 || !info.open) await page.screenshot({ path: path.join(out, `newbie_D_拆礼物_${String(frames.length).padStart(2, '0')}.jpg`), type: 'jpeg', quality: 85, clip: { x: Math.round(info.x - 240), y: Math.round(info.y - 200), width: 420, height: 300 } });
      if (info.open && info.t - info.open > 3000) break;
    }
    // 每帧：亮（亮度 > 215）且偏暖（R − B > 40）的像素数，扣掉小灯灯头 40 px 以内；减掉同一拍位置的背景后多出 250 个以上算「看得见」
    for (const f of frames) { f.warm = await warmOf(f); delete f.b64; }
    const openT = frames.find((f) => f.open)?.open ?? null;
    const relD = (pos) => ((pos - gift.step + 16) % 32 + 32) % 32 - 16;   // 礼物过线后几拍
    const rows = frames.map((f) => { const d = relD(f.pos), bg = Math.round(bgAt(d)); return { dt: openT == null ? null : +((f.t - openT) / 1000).toFixed(2), d: +d.toFixed(2), warm: f.warm, bg, excess: f.warm - bg }; });
    let run = [], best = [];
    for (const r of rows) { if (r.dt != null && r.dt >= 0 && r.excess >= 250) { run.push(r); if (run.length > best.length) best = [...run]; } else run = []; }
    const pre = rows.filter((r) => r.dt != null && r.dt < 0);
    nb.giftReveal = { opened: openT != null, content: (await ev(page, () => window.__nb.gift))?.content ?? null, preOpenExcessMax: pre.length ? Math.max(...pre.map((r) => r.excess)) : null,
      background: bgRows.map((r) => `${r.d}:${r.warm}`).join(' '), frames: rows,
      visibleRun: best.length ? { frames: best.length, from: best[0].dt, to: best[best.length - 1].dt, span: +(best[best.length - 1].dt - best[0].dt).toFixed(2) } : null };
    nb.giftReveal.ok = !!(nb.giftReveal.visibleRun && nb.giftReveal.visibleRun.frames >= 3 && nb.giftReveal.visibleRun.span >= 1.3);
    // E：听完。每 0.25 秒记一次：「怎么玩」开没开、音乐状态、夜色第几圈、离发条停住多久
    const trace = [];
    const tE = Date.now();
    let endShot = false;
    while (Date.now() - tE < 110000) {
      const s = await ev(page, () => { const v = window.__v2, n = window.__nb; return { open: v.howto.isOpen, state: v.music.state, lap: v.ctx.look && v.ctx.look.night ? v.ctx.look.night.lap : null,
        sinceEnd: n.end ? +((performance.now() - n.end.t) / 1000).toFixed(2) : null, toEnd: n.end ? +(n.end.when - v.audio.now()).toFixed(2) : null }; });
      trace.push(s);
      if (s.sinceEnd != null && s.sinceEnd > 4 && !endShot) { endShot = true; await shotN(page, 'E1_结尾回入夜中'); }
      if (s.open) { await sleep(700); await shotN(page, 'E2_怎么玩'); break; }
      await sleep(250);
    }
    const first = trace.findIndex((s) => s.open);
    const firstOpen = first >= 0 ? trace[first] : null;
    const sungOpen = trace.filter((s) => s.open && (s.state !== 'idle' || s.sinceEnd == null));
    nb.howto = { opened: !!firstOpen, autoEvent: await ev(page, () => !!window.__nb.howto),
      openedAfterSongEnd: firstOpen ? firstOpen.sinceEnd : null, openedWhilePlaying: sungOpen.length,
      lookLapAtOpen: firstOpen ? firstOpen.lap : null, lapLastNonZero: (() => { let t = null; for (const s of trace) if (s.lap !== 0 && s.sinceEnd != null) t = s.sinceEnd; return t; })() };
    // 判定：在播放 / 结尾里一次都没开过；开的时候已经回到第 1 圈夜色，而且离发条停住 ≥ 9.5 + 1 秒（look：停后 3.5 秒起、6 秒退回入夜）
    nb.howto.ok = nb.howto.opened && nb.howto.openedWhilePlaying === 0 && nb.howto.lookLapAtOpen === 0 && nb.howto.openedAfterSongEnd >= 10.5;
    nb.errorsSong = errs;
    await page.close();
  }
  nb.ok = { defaultLook: nb.start.defaultLook, lesson1: nb.lesson1.ok, lesson2: nb.lesson2.ok, look: nb.look.ok, giftReveal: nb.giftReveal.ok, howto: nb.howto.ok, noWonderAtLoad: nb.start.wonders.length === 0 };
  report.newbie = nb;
}

console.log(JSON.stringify(report, null, 1));
fs.writeFileSync(path.join(out, phone ? 'selftest_phone.json' : onlyM2 ? 'selftest_m2.json' : onlyNewbie ? 'selftest_newbie.json' : 'selftest.json'), JSON.stringify(report, null, 1));
await browser.close();
