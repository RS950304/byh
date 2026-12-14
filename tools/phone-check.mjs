// 手机与编辑机位自检：全景 / 编辑机位整页截图（带界面）、触摸事件「选铃兰→按住→拖→松手」断言落到虚影所在的格位、
// 点一下吸附、空白处拖动转盘、双指缩放、选中后一直停住、听听看、圈距像素；
// 连点 30 次（成功 + 明确拒绝 = 30）、水洼 10 次、两指快点、拉线命中区、面板不遮托盘撤销。
// 用法：node tools/phone-check.mjs [输出目录，默认 review/app/phone] [--box review/boxes/full24.json]
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const out = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'review/app/phone';
const bi = process.argv.indexOf('--box');
const boxJson = JSON.parse(fs.readFileSync(bi > 0 ? process.argv[bi + 1] : 'review/boxes/full24.json', 'utf8'));
fs.mkdirSync(out, { recursive: true });
const BASE = (process.env.MB_BASE || 'http://127.0.0.1:5210') + '/index.html';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const lines = [];
const check = (name, ok, detail = '') => { lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? '  — ' + detail : ''}`); if (!ok) failed++; };

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 300000,
});
async function open(qs, vp) {
  const page = await browser.newPage();
  await page.setViewport(vp);
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(BASE + qs, { waitUntil: 'load' });
  await page.waitForFunction('window.__mb && window.__mb.ready === true', { timeout: 120000 });
  return { page, errs };
}
const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 88 });
const ev = (page, f, ...a) => page.evaluate(f, ...a);

// ================= 手机 =================
{
  const { page, errs } = await open('?capture=1&quality=low', { width: 390, height: 844, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true });
  const cdp = await page.createCDPSession();
  const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });

  await ev(page, (b) => { window.__mb.load(b); window.__mb.setTime(2); }, boxJson);
  await shot(page, 'wide-full24');
  lines.push('INFO  手机全景圈距 ' + JSON.stringify(await ev(page, () => window.__mb.pitch())));

  await ev(page, () => { window.__mb.ui('select:bell'); window.__mb.setTime(2); });
  await shot(page, 'edit-full24');
  const pitch = await ev(page, () => window.__mb.pitch());
  lines.push('INFO  手机编辑机位圈距 ' + JSON.stringify(pitch));
  lines.push('INFO  手机编辑机位 stats ' + JSON.stringify(await ev(page, () => { const s = window.__mb.stats(); return { calls: s.calls, tris: s.triangles, ms: s.frameMs }; })));
  check('编辑机位转盘直径为屏宽 1.8 到 2.2 倍', pitch.diameter >= 390 * 1.8 && pitch.diameter <= 390 * 2.2, `${pitch.diameter}px = ${(pitch.diameter / 390).toFixed(2)} 倍`);

  // —— 触摸：从头来 ——
  await ev(page, () => { window.__mb.ui('select:none'); window.__mb.load({ items: [{ kind: 'pond', ring: 3, step: 0 }] }); window.__mb.resume(); window.__mb.play(); });
  await sleep(400);
  const tray = await ev(page, () => { const r = document.querySelector('.mb-item[data-kind="bell"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await T('touchStart', [tray]); await sleep(40); await T('touchEnd', []);
  await sleep(1300);
  let v = await ev(page, () => window.__mb.view());
  check('点托盘里的铃兰：进编辑机位、转盘停住', v.on && v.k === 1 && !v.playing && v.kind === 'bell', JSON.stringify({ on: v.on, k: v.k, playing: v.playing, kind: v.kind }));
  const b0 = v.beat; await sleep(400);
  check('编辑时转盘不动', Math.abs((await ev(page, () => window.__mb.view())).beat - b0) < 1e-6);

  // 按住 → 拖 → 松手
  const front = (await ev(page, () => window.__mb.pitch())).step;
  const goal = { ring: 2, step: front };
  const g = await ev(page, (c) => window.__mb.cellScreen(c.ring, c.step), goal);
  const start = [g[0] - 70, g[1] + 20];
  await T('touchStart', [start]);
  await sleep(350);
  v = await ev(page, () => window.__mb.view());
  check('按住后出现落点与虚影', v.stroke === 'aim' && v.ghost && !!v.target, JSON.stringify(v.target));
  check('按住时还没放下', (await ev(page, () => window.__mb.getBox().items.length)) === 1);
  const steps = 8, end = [g[0], g[1] + 60];
  for (let i = 1; i <= steps; i++) { await T('touchMove', [[start[0] + ((end[0] - start[0]) * i) / steps, start[1] + ((end[1] - start[1]) * i) / steps]]); await sleep(40); }
  await sleep(350);
  v = await ev(page, () => window.__mb.view());
  await ev(page, (p) => { const d = document.createElement('div'); d.id = '__finger'; d.style.cssText = `position:fixed;left:${p[0] - 22}px;top:${p[1] - 22}px;width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,.35);z-index:99;pointer-events:none`; document.body.appendChild(d); }, end);
  await shot(page, 'drag-ghost');
  await ev(page, () => document.getElementById('__finger').remove());
  check('拖动中落点 = 手指上方 60 像素的格位', v.target && v.target.ring === goal.ring && v.target.step === goal.step, JSON.stringify({ target: v.target, goal }));
  await T('touchEnd', []);
  await sleep(250);
  const items = await ev(page, () => window.__mb.getBox().items);
  check('松手后铃兰落到目标格位', items.length === 2 && items[1].kind === 'bell' && items[1].ring === goal.ring && items[1].step === goal.step, JSON.stringify(items[1]));

  // 点已有的东西 = 选中它（浮条），不放新的；再点一下取消
  const occ = await ev(page, (c) => window.__mb.cellScreen(c.ring, c.step), goal);
  await T('touchStart', [[occ[0] + 3, occ[1] - 4]]); await sleep(60); await T('touchEnd', []);
  await sleep(250);
  const sel0 = await ev(page, () => ({ sel: window.__mb.view().sel, n: window.__mb.getBox().items.length, bar: window.__mb.ui('layout').bar, text: document.querySelector('.mb-bar').textContent }));
  check('点已有的东西：选中、出浮条、没放新的', sel0.n === 2 && sel0.sel && sel0.sel.ring === goal.ring && sel0.sel.step === goal.step && sel0.bar && sel0.bar.h >= 44 && sel0.text.includes('移动') && sel0.text.includes('拿走'), JSON.stringify(sel0));
  await T('touchStart', [[occ[0] + 3, occ[1] - 4]]); await sleep(60); await T('touchEnd', []);
  await sleep(150);
  check('再点一下取消选中', !(await ev(page, () => window.__mb.view().sel)));
  // 点一下普通空格位（偏 8 像素）
  const g4 = { ring: 5, step: (front + 2) % 32 };
  const p4 = await ev(page, (c) => window.__mb.cellScreen(c.ring, c.step), g4);
  await T('touchStart', [[p4[0] + 6, p4[1] - 6]]); await sleep(60); await T('touchEnd', []);
  await sleep(200);
  const it4 = (await ev(page, () => window.__mb.getBox().items))[2];
  check('点偏 8 像素仍落在想要的格位', it4 && it4.ring === g4.ring && it4.step === g4.step, JSON.stringify({ it4, g4 }));
  // 拖到盘外松手 = 不放
  await T('touchStart', [p4]); await sleep(260);
  for (let i = 1; i <= 5; i++) { await T('touchMove', [[p4[0], p4[1] + i * 60]]); await sleep(30); }
  await sleep(200);
  const outT = await ev(page, () => window.__mb.view().target);
  await T('touchEnd', []); await sleep(150);
  check('拖出盘外松手不放', (await ev(page, () => window.__mb.getBox().items.length)) === 3, 'target ' + JSON.stringify(outT));

  // 空白处横拖：转动转盘（盒沿一带）
  const rim = await ev(page, () => { const s = window.__mb.app.toScreen(new window.__mb.world.camera.position.constructor(0, 0, 7.85)); return [s.x, s.y]; });
  const bA = (await ev(page, () => window.__mb.view())).beat;
  await T('touchStart', [rim]);
  for (let i = 1; i <= 8; i++) { await T('touchMove', [[rim[0] + i * 14, rim[1]]]); await sleep(25); }
  await T('touchEnd', []); await sleep(600);
  const bB = (await ev(page, () => window.__mb.view())).beat;
  check('盒沿横拖转动转盘', Math.abs(bB - bA) > 1 && (await ev(page, () => window.__mb.getBox().items.length)) === 3, `${(bB - bA).toFixed(2)} 拍`);
  // 双指张开：放大
  const z0 = (await ev(page, () => window.__mb.view())).zoom;
  await T('touchStart', [[150, 400]]); await sleep(20); await T('touchStart', [[150, 400], [240, 400]]);
  for (let i = 1; i <= 6; i++) { await T('touchMove', [[150 - i * 8, 400], [240 + i * 8, 400]]); await sleep(30); }
  await T('touchEnd', []); await sleep(300);
  const z1 = (await ev(page, () => window.__mb.view())).zoom;
  check('双指张开放大，且不误放', z1 > z0 * 1.3 && (await ev(page, () => window.__mb.getBox().items.length)) === 3, `${z0.toFixed(2)} → ${z1.toFixed(2)}`);
  await shot(page, 'edit-zoomed');
  lines.push('INFO  放大后圈距 ' + JSON.stringify(await ev(page, () => window.__mb.pitch())));

  // 听听看：推回全景、转盘恢复
  const L = await ev(page, () => { const r = document.querySelector('.mb-listen').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width, r.height]; });
  check('「听听看」可点', L[2] > 40 && L[3] >= 36, JSON.stringify(L.map(Math.round)));
  const bC = (await ev(page, () => window.__mb.view())).beat;
  await T('touchStart', [[L[0], L[1]]]); await sleep(40); await T('touchEnd', []);
  await sleep(1500);
  v = await ev(page, () => window.__mb.view());
  check('听听看：回全景、转盘从当前拍续上', !v.on && v.k === 0 && v.playing && v.beat > bC + 1 && v.beat < bC + 6 && !v.kind, JSON.stringify({ k: v.k, playing: v.playing, from: +bC.toFixed(2), to: +v.beat.toFixed(2) }));

  // 选中之后一直停着：停手 8 秒镜头与转盘都不动，紧接着点一下照样放上
  await T('touchStart', [tray]); await sleep(40); await T('touchEnd', []);
  await sleep(1300);
  const held0 = await ev(page, () => ({ beat: window.__mb.view().beat, p: window.__mb.cellScreen(5, 0) }));
  await sleep(8000);
  v = await ev(page, () => window.__mb.view());
  const held1 = await ev(page, () => window.__mb.cellScreen(5, 0));
  check('停手 8 秒：镜头与转盘没动、东西仍在手里', v.on && v.k === 1 && !v.playing && v.kind === 'bell' && Math.abs(v.beat - held0.beat) < 1e-6 && Math.hypot(held1[0] - held0.p[0], held1[1] - held0.p[1]) < 0.5, JSON.stringify({ on: v.on, beat: +(v.beat - held0.beat).toFixed(4) }));
  await T('touchStart', [[195, 520]]); await sleep(60); await T('touchEnd', []); await sleep(200);
  check('停手之后点一下照样放上', (await ev(page, () => window.__mb.getBox().items.length)) === 4);
  // 取消选中后点空地：说「先从下面挑一样」，温和推近一半，盒沿还看得见
  await ev(page, () => window.__mb.ui('select:bell'));
  await T('touchStart', [tray]); await sleep(40); await T('touchEnd', []); await sleep(1300);
  const gap = await ev(page, () => { const b = window.__mb.getBox().items; const f = window.__mb.pitch().step; for (let d = 0; d < 32; d++) for (const s of [-1, 1]) { const st = (f + s * d + 64) % 32; const p = window.__mb.cellScreen(2, st); if (p[1] < 700 && b.every((x) => { const q = window.__mb.cellScreen(x.ring, x.step); return Math.hypot(p[0] - q[0], p[1] - q[1]) > 60; })) return p; } });
  const d0 = await ev(page, () => window.__mb.pitch().diameter);
  await T('touchStart', [gap]); await sleep(60); await T('touchEnd', []); await sleep(120);
  const deny0 = await ev(page, () => ({ t: document.querySelector('.mb-deny.show')?.textContent, n: window.__mb.getBox().items.length, on0: window.__mb.view().k > 0.4 }));
  await sleep(1500);
  const pk = await ev(page, () => { const v = window.__mb.view(), V = window.__mb.world.camera.position.constructor, S = (x, z) => window.__mb.app.toScreen(new V(x, 0, z)); return { half: v.half, k: v.k, d: window.__mb.pitch().diameter, back: S(0, -7.9).y, front: S(0, 7.9).y, tray: window.__mb.ui('layout').tools.y }; });
  check('取消选中推回全景；点空地说「先挑一样」并温和推近约一半，前后盒沿都在画面里', !deny0.on0 && deny0.t === '先从下面挑一样' && deny0.n === 4 && pk.half && pk.k === 0.5 && pk.d > d0 * 1.3 && pk.d < 560 && pk.back > 0 && pk.front < pk.tray, JSON.stringify({ ...deny0, d0, ...pk }));
  await shot(page, 'peek');
  await ev(page, () => window.__mb.ui('listen')); await sleep(1200);

  // —— 放置可靠 ——
  const tapAt = async (x, y, ms = 12) => { await T('touchStart', [[x, y]]); await sleep(ms); await T('touchEnd', []); };
  const st0 = () => ev(page, () => window.__mb.editStats());
  await ev(page, () => { window.__mb.ui('select:none'); window.__mb.load({ items: [] }); window.__mb.ui('select:stone'); });
  await sleep(1300);
  // 连点 30 次（每次间隔 40 毫秒）：盘面、舞台、盘外、挤满的地方都有
  let a0 = await st0();
  for (let i = 0; i < 30; i++) { await ev(page, () => window.__mb.ui('pick:none')); await Promise.all([tapAt(40 + ((i * 83) % 310), 120 + ((i * 137) % 560)), sleep(40)]); }
  await sleep(300);
  let a1 = await st0();
  const nItems = await ev(page, () => window.__mb.getBox().items.length);
  check('手机连点 30 次：成功 + 选中 + 明确拒绝 = 30', a1.placed - a0.placed + a1.selected - a0.selected + a1.refused - a0.refused === 30 && nItems === a1.placed - a0.placed, `成功 ${a1.placed - a0.placed}，选中 ${a1.selected - a0.selected}，拒绝 ${a1.refused - a0.refused} ${JSON.stringify(a1.reasons)}`);
  // 同一处连点 30 次：只放一样，之后是选中、取消选中轮着来
  await ev(page, () => { window.__mb.load({ items: [] }); });
  a0 = await st0();
  for (let i = 0; i < 30; i++) await tapAt(195 + (i % 3), 500, 8);
  await sleep(100);
  a1 = await st0();
  await shot(page, 'same-spot');
  check('手机同一处连点 30 次：只放一样，其余是选中与取消', a1.placed - a0.placed === 1 && a1.selected - a0.selected === 15 && a1.refused === a0.refused, JSON.stringify({ placed: a1.placed - a0.placed, selected: a1.selected - a0.selected, refused: a1.refused - a0.refused }));
  // 两根手指轮流快点（第一根没抬第二根已落下）
  await ev(page, () => { window.__mb.load({ items: [] }); });
  a0 = await st0();
  for (let i = 0; i < 5; i++) {
    const A = [90 + i * 12, 380 + i * 30], B = [270 + i * 8, 400 + i * 30];
    await T('touchStart', [A]); await sleep(15); await T('touchStart', [A, B]); await sleep(25); await T('touchEnd', [A]); await sleep(10); await T('touchEnd', []); await sleep(60);
  }
  a1 = await st0();
  check('两指轮流快点 10 次不丢', a1.placed - a0.placed + a1.refused - a0.refused === 10, JSON.stringify({ placed: a1.placed - a0.placed, refused: a1.refused - a0.refused }));
  // 舞台与盘外的拒绝各一张
  const C = await ev(page, () => { const s = window.__mb.app.toScreen(new window.__mb.world.camera.position.constructor(0, 0, 0)); return [s.x, s.y]; });
  await tapAt(C[0], C[1] + 20); await sleep(120);
  check('点舞台：说离中间太近', (await ev(page, () => document.querySelector('.mb-deny.show')?.textContent)) === '这里要离中间远一点');
  await shot(page, 'deny-center');
  // 水洼：每次先点托盘里的水洼（露出来的那一截）再点盘面，10 次
  await ev(page, () => { window.__mb.ui('select:none'); window.__mb.load({ items: [] }); });
  await sleep(1000);
  const pond = await ev(page, () => { const el = document.querySelector('.mb-item[data-kind="pond"]'), t = document.querySelector('.mb-tray').getBoundingClientRect(), r = el.getBoundingClientRect(); const x = (r.left + Math.min(r.right, t.right - 2)) / 2; const h = document.elementFromPoint(x, r.y + 30); return { x, y: r.y + 30, w: Math.min(r.right, t.right) - r.left, hit: h?.closest('.mb-item')?.dataset.kind || h?.className }; });
  check('托盘里第七样（水洼）露出来且点得到', pond.hit === 'pond' && pond.w >= 20, JSON.stringify(pond));
  await T('touchStart', [[pond.x, pond.y]]); await sleep(40); await T('touchEnd', []); await sleep(1300);
  let okP = 0;
  for (let i = 0; i < 10; i++) {
    const q = await ev(page, () => { const t = document.querySelector('.mb-tray').getBoundingClientRect(), r = document.querySelector('.mb-item[data-kind="pond"]').getBoundingClientRect(); return [(Math.max(r.left, t.left) + Math.min(r.right, t.right - 2)) / 2, r.y + 30]; });
    if (i) { await T('touchStart', [q]); await sleep(40); await T('touchEnd', []); await sleep(120); }
    const n0 = await ev(page, () => window.__mb.getBox().items.length);
    const c = await ev(page, (i) => { const f = window.__mb.pitch().step; return window.__mb.cellScreen(1 + Math.floor(i / 3), (f - 2 + (i % 3) * 2 + 32) % 32); }, i);
    await tapAt(c[0], c[1], 40); await sleep(150);
    if ((await ev(page, () => window.__mb.getBox().items.filter((x) => x.kind === 'pond').length)) === n0 + 1) okP++;
  }
  check('手机水洼连放 10 次成 10 次（每次都先点托盘）', okP === 10, String(okP));
  // 放满
  await ev(page, (b) => { window.__mb.load({ items: Array.from({ length: 36 }, (_, i) => ({ kind: 'stone', ring: i % 8, step: (Math.floor(i / 8) * 6 + i) % 32 })) }); });
  await tapAt(195, 470); await sleep(120);
  check('放满 36 样：说放满了', (await ev(page, () => document.querySelector('.mb-deny.show')?.textContent)) === '放满 36 样了');
  await shot(page, 'deny-full');

  // —— 拉线：拖、点两下 ——
  await ev(page, () => { window.__mb.ui('select:none'); window.__mb.load({ items: [{ kind: 'bell', ring: 3, step: 4 }, { kind: 'lamp', ring: 2, step: 10 }, { kind: 'star', ring: 5, step: 20 }, { kind: 'pine', ring: 1, step: 26 }] }); window.__mb.ui('tool:wire'); });
  await sleep(1500);
  const at = (r, s) => ev(page, (r, s) => window.__mb.cellScreen(r, s), r, s);
  const w1 = await at(3, 4), w2 = await at(2, 10), w3 = await at(5, 20), w4 = await at(1, 26);
  // 起点偏 30 像素、终点偏 34 像素，照样抓得住
  await T('touchStart', [[w1[0] + 30, w1[1]]]); await sleep(40);
  for (let i = 1; i <= 8; i++) { await T('touchMove', [[w1[0] + 30 + ((w2[0] - w1[0] - 64) * i) / 8, w1[1] + ((w2[1] - w1[1]) * i) / 8]]); await sleep(25); }
  await sleep(120);
  await shot(page, 'wire-drag');
  await T('touchEnd', []); await sleep(150);
  check('拉线：起点偏 30、终点偏 34 像素也连上', (await ev(page, () => window.__mb.getBox().wires.length)) === 1, JSON.stringify(await ev(page, () => window.__mb.getBox().wires)));
  await tapAt(w3[0] + 20, w3[1] + 10, 50); await sleep(300);
  await shot(page, 'wire-tap');
  await tapAt(w4[0] - 20, w4[1], 50); await sleep(200);
  check('拉线：点起点再点终点也连上', (await ev(page, () => JSON.stringify(window.__mb.getBox().wires[1]))) === '{"from":2,"to":3}', JSON.stringify(await ev(page, () => window.__mb.getBox().wires)));
  await ev(page, () => window.__mb.ui('tool:none'));

  // —— 面板不遮托盘与撤销 ——
  const over = (a, b) => a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const [name, act, part] of [['抽屉', 'drawer', 'rack'], ['曲子', 'songs', 'sheet'], ['天气', 'weather', 'sheet'], ['图鉴', 'journal:reactions', 'journal']]) {
    await ev(page, (x) => window.__mb.ui(x), act); await sleep(600);
    const L2 = await ev(page, () => window.__mb.ui('layout'));
    check(`${name}不遮托盘和撤销`, L2[part] && !over(L2[part], L2.tray) && !over(L2[part], L2.undo) && L2[part].y >= 0, JSON.stringify({ [part]: L2[part], undo: L2.undo, tray: L2.tray }));
    await shot(page, 'panel-' + act.split(':')[0]);
    await ev(page, () => { window.__mb.ui('sheet-close'); window.__mb.ui('journal-close'); });
  }
  await ev(page, () => window.__mb.ui('drawer-close'));

  // 橡皮、拉线机位
  await ev(page, (b) => { window.__mb.load(b); window.__mb.ui('tool:wire'); window.__mb.setTime(2); }, boxJson);
  await shot(page, 'edit-wire');
  await ev(page, () => { window.__mb.ui('tool:none'); window.__mb.resume(); });

  // —— 虚影 = 落点：快点、慢点、按住拖、从托盘拖、挪已有的，各 5 次共 25 次；拖的时候镜头与转盘一动不动 ——
  {
    // 松手那一刻屏幕上的虚影（在编辑器收到 pointerup 之前记下）
    await ev(page, () => window.addEventListener('pointerup', () => { const v = window.__mb.view(); window.__up = { c: v.ghostCell, p: v.ghostPos }; }, true));
    const G = () => ev(page, () => window.__up);
    // 盘面上第 i 个不同的落点：格位中心加几个像素的偏移，只取画面里露着的
    const spot = (i, top = 330) => ev(page, (i, top) => { const L = []; for (let r = 0; r < 8; r++) for (let s = 0; s < 32; s++) { const q = window.__mb.cellScreen(r, s); if (q[0] > 45 && q[0] < 345 && q[1] > top && q[1] < 660) L.push(q); } const q = L[(i * 37 + 11) % L.length]; return [q[0] + (i * 7) % 11 - 5, q[1] + (i * 5) % 9 - 4]; }, i, top);
    const pose = () => ev(page, () => { const c = window.__mb.world.camera; return [...c.position.toArray(), ...c.projectionMatrix.elements, window.__mb.world.turntable.rotation.y].map((x) => +x.toFixed(6)).join(); });
    const local = ([r, s]) => [(6.7 - 0.6 * r) * Math.sin(s * Math.PI / 16), (6.7 - 0.6 * r) * Math.cos(s * Math.PI / 16)];
    let off = 0, drift = 0, moved = 0, n = 0;
    const log = [];
    const judge = (how, g, it) => {
      n++;
      const ok = g.c && it && g.c.ring === it.ring && g.c.step === it.step;
      const d = ok && g.p ? Math.hypot(g.p.x - local([it.ring, it.step])[0], g.p.z - local([it.ring, it.step])[1]) : 9;
      if (!ok) off++;
      if (d > 0.06) drift++;
      if (!ok || d > 0.06) log.push({ how, ghost: g.c, placed: it && [it.ring, it.step], d: +d.toFixed(3) });
    };
    const last = () => ev(page, () => window.__mb.getBox().items.at(-1));
    await ev(page, () => { window.__mb.ui('select:none'); window.__mb.load({ items: [{ kind: 'stone', ring: 0, step: 0 }] }); window.__mb.play(); });
    await sleep(1000);
    await ev(page, () => window.__mb.ui('select:bell'));
    for (let i = 0; i < 10; i++) {                              // 前两次镜头还在推、转盘还在停
      const p = await spot(i), hold = i < 5 ? 70 : 750;
      await T('touchStart', [p]); await sleep(hold);
      await T('touchEnd', []); await sleep(120);
      judge(hold < 100 ? '快点' : '慢点', await G(), await last());
      await ev(page, () => { window.__mb.ui('pick:none'); window.__mb.undo(); });
      await sleep(60);
    }
    await sleep(1000);
    for (let i = 0; i < 5; i++) {                               // 按住拖
      const a = await spot(i + 10), b2 = await spot(i + 23, 430);
      const p0 = await pose();
      await T('touchStart', [a]); await sleep(30);
      for (let k = 1; k <= 8; k++) { await T('touchMove', [[a[0] + (b2[0] - a[0]) * k / 8, a[1] + (b2[1] - a[1]) * k / 8]]); await sleep(25); }
      await sleep(320);
      if ((await pose()) !== p0) moved++;
      await T('touchEnd', []); await sleep(120);
      judge('按住拖', await G(), await last());
      await ev(page, () => { window.__mb.ui('pick:none'); window.__mb.undo(); }); await sleep(60);
    }
    // 挪已有的：从全景、转盘正转着开始
    await ev(page, () => { window.__mb.ui('select:none'); window.__mb.load({ items: [{ kind: 'stone', ring: 1, step: 0 }, { kind: 'pine', ring: 4, step: 16 }], wires: [{ from: 0, to: 1 }] }); window.__mb.play(); });
    await sleep(1200);
    for (let i = 0; i < 5; i++) {
      const a = await ev(page, () => window.__mb.cellScreen(window.__mb.getBox().items[0].ring, window.__mb.getBox().items[0].step));
      const b2 = [[120, 600], [280, 560], [200, 640], [100, 480], [300, 640]][i];
      await T('touchStart', [[a[0] + 3, a[1] - 4]]); await sleep(30);
      let p0 = null;
      for (let k = 1; k <= 10; k++) { await T('touchMove', [[a[0] + (b2[0] - a[0]) * k / 10, a[1] + (b2[1] - a[1]) * k / 10]]); await sleep(25); if (k === 5) p0 = await pose(); }
      await sleep(320);
      if ((await pose()) !== p0) moved++;
      if (i === 1) await shot(page, 'move-drag');
      await T('touchEnd', []); await sleep(1400);
      judge('挪', await G(), await ev(page, () => window.__mb.getBox().items[0]));
    }
    const wiresKept = await ev(page, () => window.__mb.getBox().wires.length);
    // 从托盘拖
    await ev(page, () => { window.__mb.ui('listen'); window.__mb.load({ items: [] }); window.__mb.play(); });
    await sleep(1200);
    const tb = await ev(page, () => { const r = document.querySelector('.mb-item[data-kind="pine"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    for (let i = 0; i < 5; i++) {
      const b2 = [[120, 600], [250, 640], [200, 560], [300, 600], [90, 660]][i];
      await T('touchStart', [tb]); await sleep(30);
      let p0 = null;
      for (let k = 1; k <= 10; k++) { await T('touchMove', [[tb[0] + (b2[0] - tb[0]) * k / 10, tb[1] + (b2[1] - tb[1]) * k / 10]]); await sleep(25); if (k === 5) p0 = await pose(); }
      await sleep(320);
      if ((await pose()) !== p0) moved++;
      if (i === 1) await shot(page, 'tray-drag');
      await T('touchEnd', []); await sleep(1400);
      judge('托盘拖', await G(), await last());
    }
    const trayN = await ev(page, () => ({ n: window.__mb.getBox().items.filter((x) => x.kind === 'pine').length, kind: window.__mb.view().kind, half: window.__mb.view().half }));
    check('虚影 = 落点：25 次偏差零格', n === 25 && off === 0 && drift === 0, JSON.stringify({ n, off, drift, log }));
    check('拖东西时镜头与转盘不动（15 次）', moved === 0, String(moved));
    check('从托盘拖图标放了 5 样；放完温和推近、手里没留东西', trayN.n === 5 && !trayN.kind && trayN.half, JSON.stringify(trayN));
    check('挪东西时红绳跟着走', wiresKept === 1, String(wiresKept));
    // 横滑托盘仍是翻托盘；拖回托盘松手 = 不放
    const n0 = await ev(page, () => window.__mb.getBox().items.length);
    await T('touchStart', [tb]); await sleep(30);
    for (let k = 1; k <= 6; k++) { await T('touchMove', [[tb[0] + k * 2, tb[1] - k * 20]]); await sleep(20); }
    for (let k = 6; k >= 0; k--) { await T('touchMove', [[tb[0], tb[1] - k * 20]]); await sleep(20); }
    await T('touchEnd', []); await sleep(200);
    check('拖回托盘松手 = 不放', (await ev(page, () => window.__mb.getBox().items.length)) === n0);
    // 空手在盘面空地竖拖不转、横拖转
    await ev(page, () => { window.__mb.load({ items: [{ kind: 'bell', ring: 0, step: 0 }] }); });
    const bt = () => ev(page, () => window.__mb.view().beat);
    const q0 = await bt();
    await T('touchStart', [[200, 520]]); for (let k = 1; k <= 8; k++) { await T('touchMove', [[200, 520 + k * 14]]); await sleep(20); } await T('touchEnd', []); await sleep(400);
    const q1 = await bt();
    await T('touchStart', [[120, 560]]); for (let k = 1; k <= 8; k++) { await T('touchMove', [[120 + k * 16, 560]]); await sleep(20); } await T('touchEnd', []); await sleep(600);
    const q2 = await bt();
    check('空地竖拖不转、横拖才转', Math.abs(q1 - q0) < 1e-6 && Math.abs(q2 - q1) > 0.8, JSON.stringify([+(q1 - q0).toFixed(3), +(q2 - q1).toFixed(3)]));
    // 浮条三件事
    const bar = async (id) => { const r = await ev(page, (id) => { const b = document.querySelector(`.mb-bar:not(.mb-hidden) [data-b="${id}"]`); if (!b) return null; const q = b.getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2, q.width, q.height]; }, id); if (r) { await tapAt(r[0], r[1], 40); await sleep(250); } return r; };
    await ev(page, () => { window.__mb.ui('listen'); window.__mb.load({ items: [{ kind: 'bell', ring: 2, step: 10 }, { kind: 'lamp', ring: 5, step: 20 }], wires: [{ from: 0, to: 1 }] }); window.__mb.ui('pick:2,10'); });
    await sleep(1400);
    const b1 = await bar('move');
    await shot(page, 'bar-move');
    await tapAt(250, 600, 40); await sleep(300);
    const it0 = await ev(page, () => window.__mb.getBox().items[0]);
    check('浮条「移动」：点一个空格就挪过去，按钮 ≥ 44 像素', b1 && b1[3] >= 44 && b1[2] >= 44 && !(it0.ring === 2 && it0.step === 10) && (await ev(page, () => window.__mb.view().sel?.ring)) === it0.ring, JSON.stringify(it0));
    await ev(page, () => window.__mb.ui('select:shroom')); await sleep(900);
    await shot(page, 'bar-swap');
    await bar('swap');
    const sw = await ev(page, () => ({ k: window.__mb.getBox().items[0], w: window.__mb.getBox().wires.length, n: window.__mb.getBox().items.length }));
    check('浮条「换成手上的」：格位与红绳不变', sw.k.kind === 'shroom' && sw.k.ring === it0.ring && sw.k.step === it0.step && sw.w === 1 && sw.n === 2, JSON.stringify(sw));
    await ev(page, () => window.__mb.ui('select:none')); await ev(page, (c) => window.__mb.ui(`pick:${c.ring},${c.step}`), it0); await sleep(1300);
    await bar('remove');
    check('浮条「拿走」', (await ev(page, () => window.__mb.getBox().items.map((x) => x.kind).join())) === 'lamp' && !(await ev(page, () => window.__mb.view().sel)));
    // 快满：到 32 样说一次「还能放 4 样」
    await ev(page, () => { window.__mb.ui('listen'); window.__mb.load({ items: Array.from({ length: 31 }, (_, i) => ({ kind: 'stone', ring: i % 8, step: (Math.floor(i / 8) * 6 + i) % 32 })) }); window.__mb.place('bell', 7, 31); });
    await sleep(350);
    const cap1 = await ev(page, () => document.querySelector('.mb-toast.show')?.textContent);
    await shot(page, 'cap-32');
    await sleep(2600);
    await ev(page, () => window.__mb.place('bell', 7, 29)); await sleep(300);
    check('到 32 样提示一次「还能放 4 样」', cap1 === '还能放 4 样' && !(await ev(page, () => document.querySelector('.mb-toast.show'))), String(cap1));

    // —— 拉线：八个方向 43 像素都抓得住；四种失败各说原因；拉的时候转盘停 ——
    await ev(page, () => { window.__mb.load({ items: [{ kind: 'bell', ring: 3, step: 12 }, { kind: 'pond', ring: 3, step: 22 }, { kind: 'star', ring: 5, step: 2 }], wires: [] }); window.__mb.play(); window.__mb.ui('tool:wire'); });
    await sleep(1500);
    let caught = 0;
    for (const [r, s] of [[3, 12], [3, 22], [5, 2]]) for (let a = 0; a < 8; a++) {
      const c = await at(r, s);
      const x = c[0] + 43 * Math.cos(a * Math.PI / 4), y = c[1] + 43 * Math.sin(a * Math.PI / 4);
      await tapAt(x, y, 25); await sleep(40);
      const i = await ev(page, () => window.__mb.view().wireFrom);
      if (i >= 0 && (await ev(page, (i) => { const k = window.__mb.getBox().items[i]; return `${k.ring},${k.step}`; }, i)) === `${r},${s}`) caught++;
      if (i >= 0) { await tapAt(c[0], c[1], 25); await sleep(40); }
    }
    check('拉线命中：离脚下 43 像素、八个方向 24 次全抓住', caught === 24, String(caught));
    const drag = async (A, B) => { await T('touchStart', [A]); await sleep(30); for (let i = 1; i <= 6; i++) { await T('touchMove', [[A[0] + (B[0] - A[0]) * i / 6, A[1] + (B[1] - A[1]) * i / 6]]); await sleep(25); } await sleep(60); const tag = await ev(page, () => document.querySelector('.mb-tag:not(.mb-hidden)')?.textContent); await T('touchEnd', []); await sleep(120); return { tag, say: await ev(page, () => document.querySelector('.mb-deny.show')?.textContent) }; };
    const P = [await at(3, 12), await at(3, 22), await at(5, 2)];
    const bs0 = await bt();
    await drag(P[0], P[1]);
    const dup = await drag(P[0], P[1]), cyc = await drag(P[1], P[0]);
    await shot(page, 'wire-why');
    const none = await drag(P[0], [P[0][0], P[0][1] - 190]);
    const miss = await drag([P[1][0] + 100, P[1][1] - 120], P[2]);
    check('拉线时转盘不动', Math.abs((await bt()) - bs0) < 1e-6);
    await ev(page, () => { const items = Array.from({ length: 10 }, (_, i) => ({ kind: 'bell', ring: 2 + (i % 2) * 3, step: i * 3 })); window.__mb.load({ items, wires: Array.from({ length: 8 }, (_, i) => ({ from: i, to: i + 1 })) }); });
    await sleep(200);
    const f8 = await drag(await at(2, 0), await at(5, 27));
    check('拉线失败说原因', dup.say === '已经有一根了' && cyc.say === '绕成圈了' && none.say?.startsWith('没碰到东西') && miss.say?.startsWith('没碰到东西') && f8.say === '满 8 根了' && cyc.tag === '绕成圈了', JSON.stringify({ dup, cyc, none, miss, f8 }));
    await ev(page, () => window.__mb.ui('tool:none'));
    await sleep(900);

    // —— 奇观差一点：四个奇观各一次，同一状态只说一次 ——
    const near = async (items, lastOne, name) => {
      await ev(page, (items) => { window.__mb.ui('listen'); window.__mb.load({ items: items.map(([kind, ring, step]) => ({ kind, ring, step })) }); }, items);
      await sleep(300);
      await ev(page, (l) => { window.__mb.place(...l); }, lastOne);
      let say = null;
      for (let i = 0; i < 40 && !say; i++) { await sleep(120); say = await ev(page, () => document.querySelector('.mb-whisper.show')?.textContent || null); }
      await sleep(350);
      const br = await ev(page, () => window.__mb.near().breathing?.length || 0);
      await shot(page, 'near-' + name);
      // 拿掉再放回同一处：不再说
      await sleep(3600);
      await ev(page, (l) => { window.__mb.remove(l[1], l[2]); window.__mb.place(...l); }, lastOne);
      await sleep(2600);
      const again = await ev(page, () => document.querySelector('.mb-whisper.show')?.textContent || null);
      return { say, br, again };
    };
    const N = {
      W3: await near([['star', 1, 11], ['star', 3, 11]], ['star', 5, 11], 'W3'),
      W4: await near([['pond', 3, 11], ['stone', 3, 10]], ['lamp', 3, 9], 'W4'),
      W1: await near([['pine', 3, 11], ['star', 3, 12]], ['snow', 2, 12], 'W1'),
      W2: await near([['pond', 3, 10], ['pond', 3, 11], ['pond', 3, 12], ['snow', 2, 11], ['snow', 2, 13]], ['star', 4, 11], 'W2'),
    };
    check('奇观差一点：四个都呼吸并说一句，同一状态只说一次', Object.values(N).every((x) => x.say && x.br > 0 && !x.again), JSON.stringify(N));
  }
  // 封面图
  const cover = await ev(page, () => window.__mb.app.captureWide(1080, 1440).toDataURL('image/jpeg', 0.9));
  fs.writeFileSync(path.join(out, 'cover-1080x1440.jpg'), Buffer.from(cover.split(',')[1], 'base64'));
  check('手机页面无报错', errs.length === 0, errs.slice(0, 4).join(' | '));
  await page.close();
}

// ================= 桌面 =================
{
  const { page, errs } = await open('?capture=1', { width: 1600, height: 900, deviceScaleFactor: 1 });
  await ev(page, (b) => { window.__mb.load(b); window.__mb.setTime(2); }, boxJson);
  await shot(page, 'desktop-wide');
  lines.push('INFO  桌面全景圈距 ' + JSON.stringify(await ev(page, () => window.__mb.pitch())));
  await ev(page, () => { window.__mb.ui('select:shroom'); window.__mb.setTime(2); window.__mb.ui('hover:3,5'); });
  await shot(page, 'desktop-edit');
  lines.push('INFO  桌面编辑机位圈距 ' + JSON.stringify(await ev(page, () => window.__mb.pitch())));
  // 鼠标：移动出虚影，按下即放
  await ev(page, () => { window.__mb.load({ items: [] }); window.__mb.resume(); });
  await sleep(900);
  const front = (await ev(page, () => window.__mb.pitch())).step;
  const p = await ev(page, (s) => window.__mb.cellScreen(3, s), front);
  await page.mouse.move(p[0] + 4, p[1] + 3); await sleep(80);
  let v = await ev(page, () => window.__mb.view());
  check('桌面悬停：虚影与落点', v.ghost && v.target && v.target.ring === 3 && v.target.step === front, JSON.stringify(v.target));
  await page.mouse.down(); await page.mouse.up(); await sleep(100);
  const it = (await ev(page, () => window.__mb.getBox().items))[0];
  check('桌面点击放下', it && it.kind === 'shroom' && it.ring === 3 && it.step === front, JSON.stringify(it));
  // 连点 30 次 + 水洼 10 次（每次都先点托盘，隔几次停手 7 秒）
  const ms = () => ev(page, () => window.__mb.editStats());
  await ev(page, () => { window.__mb.ui('select:none'); window.__mb.load({ items: [] }); window.__mb.ui('select:bell'); });
  await sleep(1200);
  let a0 = await ms();
  for (let i = 0; i < 30; i++) { await ev(page, () => window.__mb.ui('pick:none')); await page.mouse.click(200 + ((i * 173) % 1200), 90 + ((i * 97) % 600)); }
  await sleep(150);
  let a1 = await ms();
  check('桌面连点 30 次：成功 + 选中 + 明确拒绝 = 30', a1.placed - a0.placed + a1.selected - a0.selected + a1.refused - a0.refused === 30, `成功 ${a1.placed - a0.placed}，选中 ${a1.selected - a0.selected}，拒绝 ${a1.refused - a0.refused} ${JSON.stringify(a1.reasons)}`);
  await shot(page, 'desktop-deny');
  await ev(page, () => { window.__mb.ui('select:none'); window.__mb.load({ items: [{ kind: 'stone', ring: 3, step: 0 }, { kind: 'stone', ring: 3, step: 2 }] }); });
  const pb = await ev(page, () => { const r = document.querySelector('.mb-item[data-kind="pond"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  let okP = 0;
  for (let i = 0; i < 10; i++) {
    await page.mouse.click(...pb); await sleep(i % 4 === 0 ? 7000 : 400);
    const n0 = await ev(page, () => window.__mb.getBox().items.length);
    const c = await ev(page, (i) => { const f = window.__mb.pitch().step; return window.__mb.cellScreen(i < 5 ? 1 : 4, (f - 4 + (i % 5) * 2 + 32) % 32); }, i);
    await page.mouse.click(c[0], c[1]); await sleep(120);
    if ((await ev(page, () => window.__mb.getBox().items.length)) === n0 + 1) okP++;
  }
  check('桌面水洼 10 次成 10 次（每次都先点托盘，含 7 秒停手）', okP === 10, String(okP));
  // 点在已有东西上：选中它
  const occ = await ev(page, () => { const it = window.__mb.getBox().items[2]; return window.__mb.cellScreen(it.ring, it.step); });
  const n1 = await ev(page, () => window.__mb.getBox().items.length);
  await page.mouse.click(occ[0], occ[1]); await sleep(120);
  check('桌面点已有的东西：选中，不放新的', (await ev(page, () => window.__mb.getBox().items.length)) === n1 && !!(await ev(page, () => window.__mb.view().sel)));
  await shot(page, 'desktop-select');
  // 鼠标拉线：偏 35 像素
  await ev(page, () => { window.__mb.ui('select:none'); window.__mb.load({ items: [{ kind: 'bell', ring: 3, step: 4 }, { kind: 'lamp', ring: 2, step: 10 }] }); window.__mb.ui('tool:wire'); });
  await sleep(1300);
  const A = await ev(page, () => window.__mb.cellScreen(3, 4)), B = await ev(page, () => window.__mb.cellScreen(2, 10));
  await page.mouse.move(A[0] + 35, A[1]); await page.mouse.down(); await page.mouse.move((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, { steps: 6 }); await page.mouse.move(B[0] - 33, B[1], { steps: 6 }); await sleep(120);
  await shot(page, 'desktop-wire');
  await page.mouse.up(); await sleep(120);
  check('桌面拉线：两头各偏约 35 像素也连上', (await ev(page, () => window.__mb.getBox().wires.length)) === 1);
  await ev(page, () => { window.__mb.ui('tool:none'); window.__mb.ui('drawer'); window.__mb.ui('weather'); });
  await sleep(500);
  await shot(page, 'desktop-drawer-weather');
  // 鼠标：悬停虚影 = 落点 20 次（前几次镜头还在推）；拖已有的挪；从托盘拖；拍线
  {
    await ev(page, () => { window.__mb.ui('tool:none'); window.__mb.ui('drawer-close'); window.__mb.load({ items: [] }); window.__mb.play(); });
    await sleep(1200);
    await ev(page, () => window.__mb.ui('select:pine'));
    let off = 0; const log = [];
    for (let i = 0; i < 20; i++) {
      await page.mouse.move(380 + ((i * 197) % 840), 260 + ((i * 89) % 420)); await sleep(i < 4 ? 30 : 90);
      const g = await ev(page, () => { const v = window.__mb.view(); return { c: v.ghostCell, over: document.querySelector('canvas').classList.contains('over-item') }; });
      const n0 = await ev(page, () => window.__mb.getBox().items.length);
      await page.mouse.down(); const gd = await ev(page, () => window.__mb.view().ghostCell); await page.mouse.up(); await sleep(60);
      const b = await ev(page, () => window.__mb.getBox().items);
      const it = b.length > n0 ? b.at(-1) : null;
      const want = i < 4 ? gd : g.c;               // 镜头还在推：悬停到按下之间世界在动，以按下时的虚影为准
      if (it ? !(want && want.ring === it.ring && want.step === it.step) : !!want) { off++; log.push({ i, want, it }); }
      await ev(page, () => { window.__mb.ui('pick:none'); });
    }
    check('桌面虚影 = 落点：20 次偏差零格', off === 0, JSON.stringify({ off, placed: await ev(page, () => window.__mb.getBox().items.length), log }));
    await ev(page, () => { window.__mb.ui('select:none'); window.__mb.load({ items: [{ kind: 'bell', ring: 2, step: 12 }, { kind: 'star', ring: 5, step: 4 }] }); window.__mb.play(); });
    await sleep(1400);
    const A0 = await ev(page, () => window.__mb.cellScreen(2, 12));
    await page.mouse.move(A0[0], A0[1] - 4); await page.mouse.down(); await page.mouse.move(700, 520, { steps: 4 });
    const pose = () => ev(page, () => [...window.__mb.world.camera.position.toArray(), window.__mb.world.turntable.rotation.y].map((x) => +x.toFixed(6)).join());
    const p0 = await pose();
    await page.mouse.move(940, 430, { steps: 12 }); await sleep(200);
    const p1 = await pose(), g = await ev(page, () => window.__mb.view().ghostCell);
    await shot(page, 'desktop-move');
    await page.mouse.up(); await sleep(200);
    const m = await ev(page, () => window.__mb.getBox().items[0]);
    check('桌面拖已有的 = 挪：镜头与转盘不动，落在虚影处', p0 === p1 && g && m.ring === g.ring && m.step === g.step && !(m.ring === 2 && m.step === 12), JSON.stringify({ g, m }));
    await sleep(1300);
    const tb = await ev(page, () => { const r = document.querySelector('.mb-item[data-kind="gift"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await page.mouse.move(...tb); await page.mouse.down(); await page.mouse.move(800, 560, { steps: 12 }); await sleep(250);
    const tg = await ev(page, () => window.__mb.view().ghostCell);
    await page.mouse.up(); await sleep(200);
    const ti = await ev(page, () => window.__mb.getBox().items.at(-1));
    check('桌面从托盘拖到盘上', ti.kind === 'gift' && tg && ti.ring === tg.ring && ti.step === tg.step && !(await ev(page, () => window.__mb.view().kind)), JSON.stringify({ tg, ti }));
    await ev(page, () => { window.__mb.ui('tool:wire'); }); await sleep(1300);
    let caught = 0;
    for (let a = 0; a < 8; a++) {
      const c = await ev(page, () => { const i = window.__mb.getBox().items[1]; return window.__mb.cellScreen(i.ring, i.step); });
      await page.mouse.click(c[0] + 31 * Math.cos(a * Math.PI / 4), c[1] + 31 * Math.sin(a * Math.PI / 4)); await sleep(40);
      if ((await ev(page, () => window.__mb.view().wireFrom)) === 1) caught++;
      await page.mouse.click(c[0], c[1]); await sleep(40);
    }
    check('桌面拉线命中：离脚下 31 像素八个方向全抓住', caught === 8, String(caught));
    await ev(page, () => window.__mb.ui('tool:none'));
    const W = await ev(page, () => window.__mb.ui('layout'));
    check('天气在托盘上方常驻（与撤销、橡皮并列），不在抽屉里', W.weather && Math.abs(W.weather.y - W.undo.y) < 2 && !(await ev(page, () => document.querySelector('.mb-drawer [data-id="weather"]'))), JSON.stringify(W.weather));
  }
  check('桌面页面无报错', errs.length === 0, errs.slice(0, 4).join(' | '));
  await page.close();
}
// ================= 停与续：真声音 =================
{
  const { page, errs } = await open('?edit=1', { width: 1200, height: 800, deviceScaleFactor: 1 });
  await page.mouse.click(600, 60);
  await page.waitForFunction('window.__mb.audio.unlocked === true', { timeout: 10000 }).catch(() => {});
  await ev(page, () => {
    window.__mb.load({ items: Array.from({ length: 32 }, (_, i) => ({ kind: 'stone', ring: 1, step: i })) });
    const A = window.__mb.audio, orig = A.trigger; window.__n = 0;
    window.__beats = []; A.trigger = (e) => { window.__n++; window.__beats.push(e.when); return orig.call(A, e); };
  });
  await sleep(1500);
  const n1 = await ev(page, () => window.__n);
  await ev(page, () => window.__mb.ui('select:bell'));
  await sleep(900);
  const n2 = await ev(page, () => window.__n);
  await sleep(2000);
  const n3 = await ev(page, () => window.__n);
  check('声音：编辑停住后不再按拍触发', n1 >= 3 && n3 === n2, JSON.stringify({ 走时: n1, 停住: n2, 两秒后: n3 }));
  await ev(page, () => window.__mb.place('bell', 4, 3));
  await sleep(150);
  check('声音：放下的东西单独响一声', (await ev(page, () => window.__n)) === n3 + 1, String(await ev(page, () => window.__n - 0)));
  const bt = (await ev(page, () => window.__mb.view())).beat;
  await ev(page, () => { window.__beats = []; window.__mb.ui('listen'); });
  await sleep(2500);
  const r = await ev(page, () => ({ beats: window.__beats, beat: window.__mb.view().beat }));
  const gaps = r.beats.slice(1).map((x, i) => x - r.beats[i]).filter((x) => x > 0.01);
  check('声音：续上后按拍响，拍距稳定在 0.375 秒附近', r.beats.length >= 4 && gaps.slice(1).every((x) => Math.abs(x - 0.375) < 0.03), JSON.stringify({ from: +bt.toFixed(2), to: +r.beat.toFixed(2), gaps: gaps.map((x) => +x.toFixed(3)) }));
  check('声音页面无报错', errs.length === 0, errs.slice(0, 3).join(' | '));
  await page.close();
}
await browser.close();
console.log(lines.join('\n'));
console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
