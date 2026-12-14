// 第一阶段 G 线（做 / 听 / 收 三态）走查：桌面 + 手机模拟。
//   node src/v2/shots/p1-G/walk.mjs [a,b,c,d,r15,tool]（默认全跑）
//   a  默认「看」：20 次拖（含岛面、立件、底座、背景）+ 5 次点岛面，盒子改动格数 = 0；桌面鼠标 + 手机单指各一遍
//   tool 选工具不动镜头：逐个点工具栏，相机参数前后差 0
//   b  拧满 = 演出（整首）：锁编辑、工具栏收起；「看」的进度环 0/25/50/75/100% 截图；放完解锁
//   r15 放歌中点钥匙不停、按住 0.4 秒停下并解锁（桌面 + 手机）
//   c  轻拧（一圈）同样锁编辑（12-02 用户改判）：进度环只盖一圈、1 道刻度；放的时候改不了；放完解锁
//   d  收礼（手机模拟）：信笺、没有工具栏、20 次单指拖 + 点 0 改动、拧钥匙听完 → 「我也做一个」→ 回到做；链接往返逐字节相同
// 需要 dev 服务 127.0.0.1:5210。截图和 walk.json 写在本目录。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const OUT = 'src/v2/shots/p1-G';
const only = (process.argv[2] || 'a,tool,b,r15,c,d').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', '--window-size=1600,900'],
  protocolTimeout: 300000,
});
const DESK = { width: 1600, height: 900, deviceScaleFactor: 1 };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
async function open(vp, url = 'http://127.0.0.1:5210/v2.html', clear = true) {
  const page = await browser.newPage();
  await page.setViewport(vp);
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 240)); });
  if (clear) await page.evaluateOnNewDocument(() => { if (!sessionStorage.getItem('__kept')) { try { localStorage.clear(); } catch (e) { /* */ } } sessionStorage.setItem('__kept', '1'); window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
  await sleep(1500);
  return { page, errs };
}
const ev = (page, fn, a) => page.evaluate(fn, a);
const snap = (page) => ev(page, () => { const v = window.__v2; return { grid: Array.from(v.quantize()), code: v.encode(), props: v.props.filter((p) => !p.dying).map((p) => `${p.id}:${p.type}@${p.step}/${Math.round(p.r / 0.03)}`).join(' ') }; });
const diffCells = (a, b) => { let n = 0; for (let i = 0; i < a.grid.length; i++) if (a.grid[i] !== b.grid[i]) n++; return n; };
const shot = (page, name, clip) => page.screenshot({ path: path.join(OUT, name), type: 'jpeg', quality: 88, ...(clip ? { clip } : {}) });
/** 起点：岛面 / 立件 / 底座 / 背景各取几处（hitTest 分类） */
async function dragStarts(page, n = 20) {
  return ev(page, (n) => {
    const v = window.__v2, W = innerWidth, H = innerHeight, cls = { ground: [], prop: [], base: [], bg: [] };
    const U = document.getElementById('ui'), uiTop = U && getComputedStyle(U).display !== 'none' ? U.getBoundingClientRect().top : null;
    for (let y = 0.06; y < 0.9; y += 0.035) for (let x = 0.05; x < 0.95; x += 0.035) {
      if (document.elementFromPoint(x * W, y * H) !== document.getElementById('c') || (uiTop != null && y * H > uiTop - 12)) continue;   // 压在工具栏 / 信笺上的点不算
      const h = v.hitTest(x * W, y * H); if (h.key) continue;
      const p = { x: Math.round(x * W), y: Math.round(y * H) };
      if (h.prop != null) cls.prop.push(p); else if (h.ground) cls.ground.push(p); else if (!h.dome && y > 0.5) cls.base.push(p); else cls.bg.push(p);
    }
    const take = (a, k) => { const out = []; for (let i = 0; i < k && a.length; i++) out.push({ ...a[Math.floor((i + 0.5) * a.length / k)], c: '' }); return out; };
    const res = [...take(cls.ground, 9).map((p) => ({ ...p, c: 'ground' })), ...take(cls.prop, 5).map((p) => ({ ...p, c: 'prop' })), ...take(cls.base, 3).map((p) => ({ ...p, c: 'base' })), ...take(cls.bg, 3).map((p) => ({ ...p, c: 'bg' }))];
    return res.slice(0, n);
  }, n);
}
async function drag(page, touch, p, dx, dy, steps = 8) {
  const c0 = await ev(page, () => [window.__v2.camGoal.az, window.__v2.camGoal.pol]);
  if (touch) { await page.touchscreen.touchStart(p.x, p.y); for (let s = 1; s <= steps; s++) { await page.touchscreen.touchMove(p.x + dx * s / steps, p.y + dy * s / steps); await sleep(25); } }
  else { await page.mouse.move(p.x, p.y); await page.mouse.down(); for (let s = 1; s <= steps; s++) { await page.mouse.move(p.x + dx * s / steps, p.y + dy * s / steps); await sleep(25); } }
  const mode = await ev(page, () => window.__v2.mode);
  if (touch) await page.touchscreen.touchEnd(); else await page.mouse.up();
  await sleep(120);
  const c1 = await ev(page, () => [window.__v2.camGoal.az, window.__v2.camGoal.pol]);
  orbitSum += Math.abs(c1[0] - c0[0]) + Math.abs(c1[1] - c0[1]);
  return mode;
}
let orbitSum = 0;
/** 每拖一下回到开场机位：起点是按开场机位分的类（岛面 / 立件 / 底座 / 背景） */
const rewide = (page) => ev(page, () => window.__v2.setShot('wide'));
async function tap(page, touch, p) { if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y); await sleep(160); }
async function holdKey(page, touch, ms = 600) {
  const k = await ev(page, () => window.__v2.keyScreen());
  if (touch) { await page.touchscreen.touchStart(k.x, k.y); await sleep(ms); await page.touchscreen.touchEnd(); }
  else { await page.mouse.move(k.x, k.y); await page.mouse.down(); await sleep(ms); await page.mouse.up(); }
}
const report = (() => { try { return JSON.parse(fs.readFileSync(path.join(OUT, 'walk.json'), 'utf-8')); } catch (e) { return {}; } })();   // 分段跑时并进上次的结果
for (const k of only) delete report[k];
const save = () => fs.writeFileSync(path.join(OUT, 'walk.json'), JSON.stringify(report, null, 1));

// —— a 默认「看」拖动 0 改动 ——
if (only.includes('a')) {
  report.a = {};
  for (const [tag, vp, touch] of [['desktop', DESK, false], ['phone', PHONE, true]]) {
    const { page, errs } = await open(vp);
    const s0 = await snap(page);
    const tool = await ev(page, () => window.__v2.tool);
    const starts = await dragStarts(page, 20);
    const modes = {};
    orbitSum = 0;
    for (const [i, p] of starts.entries()) { const m = await drag(page, touch, p, (i % 2 ? -1 : 1) * (touch ? 70 : 110), (i % 3 - 1) * 20); (modes[p.c] ||= []).push(m); await rewide(page); }
    const orbitTotal = orbitSum;
    const islandTaps = starts.filter((p) => p.c === 'ground').slice(0, 5);
    for (const p of islandTaps) await tap(page, touch, p);
    const s1 = await snap(page);
    await shot(page, `a_${tag}_20次拖之后.jpg`);
    report.a[tag] = { tool, drags: starts.length, byKind: Object.fromEntries(Object.entries(modes).map(([k, v]) => [k, v.join(',')])), taps: islandTaps.length,
      changedCells: diffCells(s0, s1), propsSame: s0.props === s1.props, codeSame: s0.code === s1.code, orbitRadTotal: +orbitTotal.toFixed(2), musicState: await ev(page, () => window.__v2.music ? window.__v2.music.state : 'none'), errors: errs };
    await page.close();
  }
  save();
}

// —— tool 选工具不动镜头 ——
if (only.includes('tool')) {
  const { page, errs } = await open(DESK);
  const cam = () => ev(page, () => { const v = window.__v2; return [v.cam.az, v.cam.pol, v.cam.dist, v.cam.target.x, v.cam.target.y, v.cam.target.z, v.camGoal.az, v.camGoal.dist].map((x) => +x.toFixed(5)).join(','); });
  const c0 = await cam(), moved = [];
  for (const t of await ev(page, () => [...document.querySelectorAll('#ui [data-tool]')].filter((b) => !b.hidden).map((b) => b.dataset.tool))) {
    await page.click(`#ui [data-tool="${t}"]`); await sleep(350);
    if ((await cam()) !== c0) moved.push(t);
  }
  report.tool = { camMovedOn: moved, errors: errs };
  await page.close();
  save();
}

// —— b 拧满 = 演出 ——
if (only.includes('b')) {
  const { page, errs } = await open(DESK);
  const ui = async () => { const r = await ev(page, () => { const b = document.getElementById('ui').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }); return { x: Math.max(0, r.x - 30), y: Math.max(0, r.y - 30), width: Math.min(1600, r.w + 60), height: Math.min(900 - Math.max(0, r.y - 30), r.h + 50) }; };
  await shot(page, 'b_0_拧之前工具栏.jpg', await ui());
  const k = await ev(page, () => window.__v2.keyScreen());
  await page.mouse.click(k.x, k.y); await page.mouse.move(5, 5);
  const marks = [0, 0.25, 0.5, 0.75, 1], got = [];
  const trace = [];
  const t0 = Date.now();
  let lockTest = null;
  while (Date.now() - t0 < 120000) {
    const s = await ev(page, () => { const v = window.__v2; return { app: v.appState, frac: +v.toolbar.frac.toFixed(3), shown: v.toolbar.shown, ringOn: document.querySelector('#ui .prog').classList.contains('on'), performed: document.body.classList.contains('performed'), state: v.music && v.music.state }; });
    trace.push({ t: Date.now() - t0, ...s });
    const next = marks[got.length];
    if (next != null && s.ringOn && (next === 1 ? s.frac >= 0.999 : s.frac >= next)) {
      const tag = `${Math.round(next * 100)}`.padStart(3, '0');
      await shot(page, `b_ring_${tag}.jpg`, await ui());
      if (next === 0.5) {
        await shot(page, 'b_演出中_50.jpg');
        // 演出中试着改：选工具被拒、按岛面拖是转视角，盒子一格不变
        const s0 = await snap(page);
        const sel = await ev(page, () => { const v = window.__v2; v.selectTool('grass'); document.querySelector('#ui [data-tool="snow"]').click(); return v.tool; });
        const g = (await dragStarts(page, 20)).filter((p) => p.c === 'ground').slice(0, 4);
        const modes = []; for (const p of g) modes.push(await drag(page, false, p, 120, 10));
        const s1 = await snap(page);
        lockTest = { toolAfterTrySelect: sel, dragModes: modes.join(','), changedCells: diffCells(s0, s1), propsSame: s0.props === s1.props, undoHidden: await ev(page, () => getComputedStyle(document.querySelector('[data-act="undo"]')).display === 'none' || getComputedStyle(document.querySelector('.row2')).display === 'none') };
      }
      got.push({ mark: next, frac: s.frac, app: s.app, performed: s.performed });
    }
    if (got.length === marks.length && s.app === 'make') break;
    if (got.length === marks.length - 1 && s.app === 'make' && !s.ringOn) break;
    await sleep(80);
  }
  await sleep(1500);
  const after = await ev(page, () => { const v = window.__v2; v.selectTool('grass'); return { app: v.appState, tool: v.tool, performed: document.body.classList.contains('performed'), state: v.music.state }; });
  await shot(page, 'b_放完解锁.jpg', await ui());
  const firstListen = trace.find((x) => x.app === 'listen'), unlock = trace.find((x, i) => i > 0 && x.app === 'make' && trace[i - 1].app === 'listen');
  report.b = { marks: got, lockTest, enteredListenAtMs: firstListen ? firstListen.t : null, collapsedAtMs: (trace.find((x) => x.performed) || {}).t ?? null, unlockedAtMs: unlock ? unlock.t : null, afterEnd: after, errors: errs };
  await page.close();
  save();
}

// —— r15 点钥匙不停、按住停 ——
if (only.includes('r15')) {
  report.r15 = {};
  for (const [tag, vp, touch] of [['desktop', DESK, false], ['phone', PHONE, true]]) {
    const { page, errs } = await open(vp);
    const k = await ev(page, () => window.__v2.keyScreen());
    await tap(page, touch, k);
    await sleep(3500);
    const s0 = await ev(page, () => ({ state: window.__v2.music.state, app: window.__v2.appState }));
    await tap(page, touch, k);
    await sleep(800);
    const s1 = await ev(page, () => ({ state: window.__v2.music.state, app: window.__v2.appState, toast: document.getElementById('toast').classList.contains('on') ? document.getElementById('toast').textContent : null }));
    await holdKey(page, touch, 600);
    await sleep(100);
    const s2 = await ev(page, () => ({ state: window.__v2.music.state, app: window.__v2.appState }));
    await sleep(2000);
    const s3 = await ev(page, () => ({ state: window.__v2.music.state, app: window.__v2.appState, tool: window.__v2.tool }));
    report.r15[tag] = { playing: s0, afterTap: s1, afterHold: s2, settled: s3, errors: errs };
    await page.close();
  }
  save();
}

// —— c 轻拧（一圈）也锁编辑：进度环只盖这一圈（1 道刻度）；放的时候拖 / 点岛面、点工具都改不了；放完解锁 ——
if (only.includes('c')) {
  const { page, errs } = await open(DESK);
  const ui = async () => { const r = await ev(page, () => { const b = document.getElementById('ui').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }); return { x: Math.max(0, r.x - 30), y: Math.max(0, r.y - 30), width: Math.min(1600, r.w + 60), height: Math.min(900 - Math.max(0, r.y - 30), r.h + 50) }; };
  await ev(page, () => window.__v2.selectTool('snow'));           // 手里拿着刷子去拧：一拧就被收回「看」
  const k = await ev(page, () => window.__v2.keyScreen());
  await page.mouse.move(k.x, k.y); await page.mouse.down();
  for (let s = 1; s <= 8; s++) { await page.mouse.move(k.x + s * 14, k.y + s * 4); await sleep(30); }
  const whileWinding = await ev(page, () => ({ app: window.__v2.appState, tool: window.__v2.tool }));
  await page.mouse.up(); await page.mouse.move(5, 5);
  await sleep(3000);
  const st0 = await ev(page, () => { const v = window.__v2, m = v.music; return { laps: m.song && m.song.laps, app: v.appState, state: m.state, ticks: document.querySelectorAll('#ui .prog-ticks line').length, frac: +v.toolbar.frac.toFixed(3), performed: document.body.classList.contains('performed') }; });
  await shot(page, 'c_轻拧一圈_进度环.jpg', await ui());
  await shot(page, 'c_轻拧一圈_全屏.jpg');
  const s0 = await snap(page);
  const sel = await ev(page, () => { const v = window.__v2; v.selectTool('lamp'); document.querySelector('#ui [data-tool="tree"]').click(); document.querySelector('[data-act="clear"]').click(); return v.tool; });
  const g = (await dragStarts(page, 20)).filter((p) => p.c === 'ground' || p.c === 'prop').slice(0, 6);
  const modes = []; for (const p of g) { modes.push(await drag(page, false, p, 100, 10)); await tap(page, false, p); }
  const s1 = await snap(page);
  const t0 = Date.now(); let unlockedAfter = null;
  while (Date.now() - t0 < 40000) { if ((await ev(page, () => window.__v2.appState)) === 'make') { unlockedAfter = Date.now() - t0; break; } await sleep(150); }
  await sleep(1500);
  const after = await ev(page, () => { const v = window.__v2; v.selectTool('stone'); return { app: v.appState, tool: v.tool, state: v.music.state, performed: document.body.classList.contains('performed') }; });
  await shot(page, 'c_轻拧放完解锁.jpg', await ui());
  report.c = { whileWinding, playing: st0, triedTool: sel, modes: modes.join(','), changedCells: diffCells(s0, s1), propsSame: s0.props === s1.props, codeSame: s0.code === s1.code, unlockedAfterMs: unlockedAfter, after, errors: errs };
  await page.close();
  save();
}

// —— d 收礼（手机模拟） ——
if (only.includes('d')) {
  // 送礼人（桌面）：示范盒写一封信 → 链接；无信的链接也核往返
  const { page: dp } = await open(DESK);
  const codes = await ev(dp, () => { const v = window.__v2; const plain = v.encode(); const withLetter = v.setLetter({ to: '小林', text: '圣诞快乐！拧一下钥匙，听听我给你做的一夜雪。', from: '阿遥' }); v.setLetter(null); return { plain, withLetter }; });
  await dp.close();
  const base = 'http://127.0.0.1:5210/v2.html';
  const rt = {};
  for (const [k, code] of Object.entries(codes)) { const { page } = await open(DESK, `${base}#${code}`); rt[k] = await ev(page, (c) => ({ same: window.__v2.encode() === c, app: window.__v2.appState, len: c.length }), code); await page.close(); }
  // 收礼人（手机）
  const { page, errs } = await open(PHONE, `${base}#${codes.withLetter}`, true);
  await ev(page, () => { window.__over = []; window.__v2.bus.on('song:over', (p) => window.__over.push({ why: p.why, t: Math.round(performance.now()) })); });
  await sleep(1300);
  const view = await ev(page, () => { const L = document.getElementById('letter'), I = document.getElementById('invite'), ib = I.getBoundingClientRect();
    return { app: window.__v2.appState, uiHidden: getComputedStyle(document.getElementById('ui')).display === 'none', letter: L ? L.innerText : null, letterOn: L && L.classList.contains('on'),
      invite: { on: I.classList.contains('on'), x0: Math.round(ib.left), x1: Math.round(ib.right), inside: ib.left >= 0 && ib.right <= innerWidth } }; });
  await shot(page, 'd_1_收礼打开.jpg');
  const s0 = await snap(page);
  const starts = await dragStarts(page, 20);
  const modes = {};
  orbitSum = 0;
  for (const [i, p] of starts.entries()) { const m = await drag(page, true, p, (i % 2 ? -1 : 1) * 70, (i % 3 - 1) * 18); (modes[p.c] ||= []).push(m); await rewide(page); }
  const orbitTotal = orbitSum;
  for (const p of starts.filter((q) => q.c === 'ground' || q.c === 'prop').slice(0, 6)) await tap(page, true, p);
  const s1 = await snap(page);
  await ev(page, () => window.__v2.resetView());
  await sleep(900);
  const k = await ev(page, () => window.__v2.keyScreen());
  await tap(page, true, k);
  await sleep(4000);
  const playing = await ev(page, () => ({ state: window.__v2.music.state, app: window.__v2.appState, letterDim: document.getElementById('letter').classList.contains('dim') }));
  await shot(page, 'd_2_收礼播放中.jpg');
  // 播放中也拖几下：仍 0 改动
  for (const p of starts.slice(0, 6)) await drag(page, true, p, 60, 0);
  const s2 = await snap(page);
  const t0 = Date.now();
  while (Date.now() - t0 < 110000) { if (await ev(page, () => window.__v2.recv && window.__v2.recv.endShown)) break; await sleep(400); }
  const endAfter = Math.round((Date.now() - t0) / 1000) + 4;
  await sleep(900);
  await shot(page, 'd_3_听完我也做一个.jpg');
  const end = await ev(page, () => ({ over: window.__over, endShown: window.__v2.recv.endShown, buttons: [...document.querySelectorAll('#recv-end button')].map((b) => `${b.textContent}:${Math.round(b.getBoundingClientRect().height)}px`), howtoOpen: window.__v2.howto.isOpen, stored: localStorage.getItem('musicbox.v2.box') }));
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.tap('#recv-end .re-make')]);
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
  await sleep(1200);
  const made = await ev(page, () => ({ app: window.__v2.appState, origin: window.__v2.origin, hash: location.hash, tool: window.__v2.tool, uiShown: getComputedStyle(document.getElementById('ui')).display !== 'none' }));
  await shot(page, 'd_4_我也做一个之后.jpg');
  report.d = { roundTrip: rt, view, drags: starts.length, byKind: Object.fromEntries(Object.entries(modes).map(([kk, v]) => [kk, v.join(',')])),
    edits: { changedCells: diffCells(s0, s1) + diffCells(s1, s2), propsSame: s0.props === s1.props && s1.props === s2.props, codeSame: s0.code === s1.code && s1.code === s2.code }, orbitRadTotal: +orbitTotal.toFixed(2),
    playing, endPanelAfterSec: endAfter, end, made, errors: errs };
  await page.close();
  save();
}
console.log(JSON.stringify(report, null, 1));
save();
await browser.close();
