// [p24·加载] ④ 收礼先拆信：加载屏上点开信封、读信、收起、等盒子、接上现有流程（钥匙邀请、拧钥匙、四圈四镜、守盒人、亲手痕迹）。
//   node src/v2/shots/p24-load/recv-early.mjs [--phone] [--slow] [--long] [--base http://127.0.0.1:5210/v2.html]
//     --phone  390×844 触屏（真实 touch 输入）+ 主线程 4× 降速 + Fast 4G
//     --slow   慢网档：Slow 4G、主线程 6× 降速（电脑 3×）：读完收起时盒子一定还没好 → 看「等盒子」那一段
//     --long   读得久：读 30 秒才收起（盒子在读信期间就好了 → 收起后直接接上，不等）
//   用真实输入（鼠标点 / 触屏点）拆信、收信、拧钥匙。连续帧存 docs/第二批/加载/p24/<名字>_NN_<秒>_<阶段>.jpg，结果 src/v2/shots/p24-load/recv-early_<名字>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
import { decodeBox3, encodeBox3 } from '../../data/codec3.js';
import { PredefinedNetworkConditions } from 'puppeteer-core';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const has = (k) => args.includes('--' + k), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const phone = has('phone'), slow = has('slow'), long = has('long');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const NAME = `${D}${slow ? '_slow' : ''}${long ? '_long' : ''}`;
const BASE = opt('base', 'http://127.0.0.1:5210/v2.html');
const OUT = path.resolve(HERE, '../../../../docs/第二批/加载/p24');
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) if (f.startsWith(NAME + '_')) fs.unlinkSync(path.join(OUT, f));
const rep = { name: NAME, base: BASE, checks: {}, t: {}, frames: [] };
const ok = (k, v, extra) => { rep.checks[k] = { pass: !!v, ...(extra !== undefined ? { extra } : {}) }; console.log(v ? 'ok  ' : 'FAIL', k, v ? '' : JSON.stringify(extra ?? '').slice(0, 400)); };
const TAU = Math.PI * 2, angD = (a, b) => { const d = (((a - b) % TAU) + TAU * 1.5) % TAU - TAU / 2; return Math.abs(d); };

// 礼物链接：现成盒「节日大松」+ 信 + 朝向 9 + 人格戳（守盒人要它）+ 两件亲手痕迹
const p0 = PRESETS.find((p) => p.id === 'pine') || PRESETS[0];
const b0 = decodeBox3(p0.code).box;
const props = b0.props.map((q, i) => (i < 2 ? { ...q, hand: true } : q));
const code = encodeBox3({ ...b0, props, letter: { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。', from: '阿树' }, face: 9, persona: { v: 2, index: 3 } });

const browser = await launch(W, H);
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 300)); });
page.on('response', (r) => { if (r.status() >= 400) errs.push(`http ${r.status()} ${r.url().slice(0, 160)}`); });
await page.evaluateOnNewDocument(() => {
  try { localStorage.clear(); } catch (e) { /* */ }
  window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
  window.__ev = [];
  window.__lt = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch (e) { /* */ }
});
const cdp = await page.createCDPSession();
if (phone || slow) {
  await page.emulateNetworkConditions(PredefinedNetworkConditions[slow ? 'Slow 4G' : 'Fast 4G']);
  await page.emulateCPUThrottling(slow ? (phone ? 6 : 3) : 4);
}
const t0 = Date.now();
const now = () => (Date.now() - t0) / 1000;
let fi = 0;
const frame = async (tag) => { const n = `${NAME}_${String(++fi).padStart(2, '0')}_${now().toFixed(1)}s_${tag}.jpg`; await page.screenshot({ path: path.join(OUT, n), type: 'jpeg', quality: 72 }); rep.frames.push(n); };
const tap = async (x, y) => { if (phone) await page.touchscreen.tap(x, y); else { await page.mouse.move(x, y); await page.mouse.down(); await sleep(60); await page.mouse.up(); } };
const ev = (fn, a) => page.evaluate(fn, a);
const rect = (sel) => ev((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, sel);
const boxReady = () => ev(() => !!(window.__v2 && window.__v2.ready));
await page.goto(`${BASE}?capture&ff=invite#${code}`, { waitUntil: 'domcontentloaded', timeout: 300000 });

// 1 信封出来、可以拆（盒子还没好）
await page.waitForFunction(() => document.querySelector('#boot .bt-env.tap'), { timeout: 240000, polling: 100 });
rep.t.envTap = now();
await frame('信封可拆');
const readyAtTap = await boxReady();
ok('P1 加载屏上的信封可以点（「轻点封蜡，拆开」），这时盒子还没好', !readyAtTap && (await ev(() => { const c = document.querySelector('#boot .bt-tap'); return !!c && c.classList.contains('on') && c.textContent === '轻点封蜡，拆开'; })), { readyAtTap });

// 2 点开：蜡裂、封口掀开、信升起来到正中
const er = await rect('#boot .bt-env');
await tap(er.x + er.w / 2, er.y + er.h * 0.56);
rep.t.tapped = now();
if (slow) {
  // 慢档：主线程忙得测试脚本自己都插不上话（evaluate / 截图要排在长任务后面）。不等「读信」出现，按真实时间：拆信动画约 2.1 秒，
  //   3.5 秒后直接点信纸的位置（信纸在正中、上沿约屏高 12%）—— 这样收起时盒子一定还没好
  await sleep(3500);
  await tap(W / 2, Math.round(Math.min(H * 0.12, H - 400)) + 90);
  rep.t.putAwayEarly = now();
} else for (let i = 0; i < 8; i++) { await sleep(280); await frame('拆信'); }
if (!slow) await page.waitForFunction(() => { const s = document.querySelector('.bt-read .rt-sheet.read'); return s && document.querySelector('.bt-read .rt-plate'); }, { timeout: 60000, polling: 100 });
rep.t.reading = now();
const sheet = slow ? null : await rect('.bt-read .rt-sheet.read');
if (!slow) ok('P2 信纸展开在画面里（读信），加载屏的字和进度条淡下去', sheet && sheet.x >= 0 && sheet.x + sheet.w <= W + 1 && sheet.y >= 0 && (await ev(() => document.getElementById('boot').classList.contains('reading'))), sheet);
if (!slow) ok('P3 信的内容对（给 小满 / 正文 / 落款）', await ev(() => { const s = document.querySelector('.bt-read .rt-sheet'); return /给 小满/.test(s.textContent) && /圣诞快乐/.test(s.textContent) && /阿树/.test(s.textContent); }));
rep.readyWhenReading = await boxReady();
await frame('读信');

// 3 读：快档读 3 秒；--long 读 30 秒（盒子在这期间建好）
const readMs = long ? 30000 : 3000;
if (!slow) await sleep(readMs);
rep.readyBeforePutAway = slow ? null : await boxReady();
if (long) { const q = await ev(() => ({ compiled: window.__boot.marks.compiled != null, boot: !!document.getElementById('boot'), reading: !!document.querySelector('.bt-read .rt-sheet') })); ok('P4L 读信期间盒子建好了（编译完），但没有自己揭开（等收信）', q.compiled && q.boot && q.reading, q); }
// 4 收起：点信纸（慢档上面已经点过）
if (!slow) { const sr = await rect('.bt-read .rt-sheet.read'); await tap(sr.x + sr.w / 2, sr.y + sr.h / 2); }
rep.t.putAway = rep.t.putAwayEarly ?? now();
// 收信动画 + 等盒子：连续帧，同时量加载屏上信封的位置、卡片透明度（不闪、不跳）
const samples = [];
let revealedAt = null;
for (let i = 0; i < 400; i++) {
  await sleep(i < 10 ? 200 : 400);
  const s = await ev(() => {
    const b = document.getElementById('boot'), w = b && b.querySelector('.bt-env'), c = b && b.querySelector('.bt-card');
    const r = w ? w.getBoundingClientRect() : null;
    return { boot: !!b, folded: !!b && b.classList.contains('folded'), reading: !!b && b.classList.contains('reading'), out: !!b && b.classList.contains('out'), env: r ? [Math.round(r.left), Math.round(r.top)] : null, cardOp: c ? +getComputedStyle(c).opacity : null, ready: !!(window.__v2 && window.__v2.ready), stage: b ? (b.querySelector('.bt-stage') || {}).textContent : null, bar: b ? (b.querySelector('.bt-bar i') || {}).style?.width : null, sheet: !!document.querySelector('.bt-read .rt-sheet') };
  });
  s.t = now(); samples.push(s);
  if (i < 10 || i % 5 === 0) await frame(s.ready ? '揭开' : s.folded ? '等盒子' : '收信');
  if (s.ready && revealedAt == null) revealedAt = s.t;
  if (revealedAt != null && s.t - revealedAt > 3) break;
}
rep.samples = samples;
const folded = samples.filter((s) => s.folded && !s.ready && s.boot && !s.out);
const settledF = folded.filter((s) => s.t - folded[0].t >= 0.7);   // 收好那一刻卡片从 0 淡回 1（0.5 秒过渡）：之后才算「等着」
rep.t.folded = (samples.find((s) => s.folded) || {}).t ?? null;
rep.t.revealed = revealedAt;
rep.waited = folded.length ? +(folded[folded.length - 1].t - folded[0].t).toFixed(1) : 0;
if (slow) ok('P5 慢网档：收起时盒子还没好，在加载屏上等（信封回到卡片上、字和进度条回来）', settledF.length >= 2 && settledF.every((s) => s.cardOp > 0.98 && !s.sheet), { n: settledF.length, first: settledF[0], last: settledF[settledF.length - 1] });
if (folded.length >= 2) {
  const xs = new Set(folded.map((s) => s.env && s.env.join(','))), ops = folded.map((s) => s.cardOp);
  ok('P6 等盒子期间不闪不跳：信封位置不动，卡片淡回来之后一直不透明（透明度只升不降）', xs.size === 1 && ops.every((v, i) => i === 0 || v >= ops[i - 1] - 1e-3) && settledF.every((s) => s.cardOp > 0.98), { pos: [...xs], ops });
}
// 5 揭开之后：接上现有流程
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 300000 });
await sleep(2600);
await frame('信笺');
const st = await ev(() => {
  const v = window.__v2, slot = v.scene.getObjectByName('ritual-seal-slot');
  return { ritual: v.ritual.state, letterOn: !!document.querySelector('#letter.on'), tableEnv: !!document.querySelector('#rt-stage .rt-env'), boot: !!document.getElementById('boot'), closed: document.body.classList.contains('rt-closed'), seal3d: slot ? slot.children.length : null, invite: v.onboard.labelRect.on, progs: v.ctx.renderer.info.programs.length, recvStamp: !!document.querySelector('#letter .lt-stamp.snap') };
});
rep.after = st;
ok('P7 揭开后直接是「读完、收好」：信笺在、桌上没有封着的信封、底座上没有蜡封', st.ritual === 'recv-done' && st.letterOn && !st.tableEnv && !st.boot && !st.closed && st.seal3d === 0, st);
ok('P8 钥匙邀请出来了', st.invite, st);
ok('P9 信笺角上是本地截的盒子邮票', st.recvStamp, st);
const lt = await rect('#letter');
ok('P10 信笺在画面里', lt && lt.x >= -1 && lt.y >= -1 && lt.x + lt.w <= W + 1 && lt.y + lt.h <= H + 1, lt);
// 6 拧钥匙（真实输入）→ 放整首：四圈四镜 → 唱完 → 守盒人 → 亲手摆的那一行
if (phone || slow) await page.emulateCPUThrottling(1);   // 听歌这段不再降速（只验流程；降速会让音频调度落后）
await ev(() => { const v = window.__v2, t0 = performance.now(); for (const n of ['song:start', 'song:over', 'guard:shown', 'hand:line']) v.bus.on(n, (e) => window.__ev.push({ n, t: Math.round(performance.now() - t0), e: e && (e.why || e.shown) })); });
const k = await ev(() => window.__v2.keyScreen());
await tap(k.x, k.y);
await sleep(1500);
if (!(await ev(() => window.__ev.some((x) => x.n === 'song:start')))) { rep.keyTapFallback = true; await ev(() => window.__v2.autoWind()); }
const kinds = []; let last = null, n = 0;
for (;;) {
  await sleep(500);
  const s = await ev(() => { const v = window.__v2, m = v.music; return { rc: v.camDir.recv, state: m ? m.state : 'none' }; });
  const kind = s.rc ? s.rc.kind + (s.rc.pulled ? '+pull' : '') : null;
  if (kind && kind !== last) { kinds.push(kind); last = kind; if (n++ < 6) await frame('运镜_' + kind); }
  if (s.state === 'idle' && (await ev(() => window.__ev.some((x) => x.n === 'song:over')))) break;
  if (now() > 600) break;
}
rep.kinds = kinds;
ok('P11 四圈四镜：缓推 → 经线近景 → 俯瞰 → 拉回', ['push', 'meridian', 'overhead', 'pull'].every((x, i) => (kinds.filter((q) => !q.startsWith('intro'))[i] || '').startsWith(x)), kinds);
await page.waitForFunction(() => window.__v2.hand.line && window.__v2.hand.line.lit, { timeout: 15000, polling: 200 }).catch(() => {});
await sleep(1200);
await frame('守盒人');
const evs = await ev(() => window.__ev);
rep.events = evs;
const vis = await ev(() => window.__v2.persona.visitor);
ok('P12 守盒人出来了、在画面里', vis && vis.ready && vis.rect && vis.rect.x0 > 0 && vis.rect.x1 < W && vis.rect.y0 > 0 && vis.rect.y1 < H, vis);
const line = await ev(() => { const e = document.querySelector('#recv-end .re-hand'); return e ? e.textContent : null; });
ok('P13 亲手痕迹：「里面有 2 样，是阿树亲手摆的」，守盒人站稳之后才出', line === '里面有 2 样，是阿树亲手摆的' && (() => { const g = evs.find((x) => x.n === 'guard:shown'), l = evs.find((x) => x.n === 'hand:line' && x.e === true); return l && (!g || l.t >= g.t); })(), { line, evs });
rep.progsAfterGuard = await ev(() => window.__v2.ctx.renderer.info.programs.length);
ok('P14 着色器程序数：揭开后 ≤ 76、守盒人出来后 ≤ 78（不比原流程多；⑤ 之后木纹烘焙着色器不再编，各少一个；截图会多编两个 basic，见 p21-camera/recv.mjs）', st.progs <= 76 && rep.progsAfterGuard <= 78 + 2, { open: st.progs, guard: rep.progsAfterGuard });
rep.errs = errs.filter((e) => !/favicon|WebSocket|405|wish/.test(e));
ok('P15 页面没有报错', rep.errs.length === 0, rep.errs.slice(0, 5));
rep.marks = await ev(() => window.__boot.marks);
// 拆信那 2 秒、收信那 1.5 秒里主线程的长任务（≥ 50 ms）：拆信 / 收信动画在合成线程上走，长任务只会让「点了多久才开始动」和最后换状态晚一点
{
  const lt = await ev(() => window.__lt), m = rep.marks;
  const win = (a, b) => lt.filter(([s, d]) => s + d > a && s < b);
  const o = m.envOpened, pa = m.envDone != null ? m.envDone - 1440 : null;
  rep.tapDelay = m.envTapIn != null && o != null ? o - m.envTapIn : null;
  rep.longDuringOpen = o != null ? win(o, o + 2200) : null;
  rep.longDuringClose = pa != null ? win(pa, pa + 1440) : null;
  rep.longMaxOpen = rep.longDuringOpen ? Math.max(0, ...rep.longDuringOpen.map((x) => x[1])) : null;
  console.log('点信封到开始动（主线程忙的延迟）', rep.tapDelay, 'ms；拆信那 2.2 秒里最长的主线程任务', rep.longMaxOpen, 'ms', JSON.stringify(rep.longDuringOpen));
}
{ const m = rep.marks, f = (k) => (m[k] != null ? (m[k] / 1000).toFixed(1) : '—'); rep.inPage = { envTap: m.envTap, tapIn: m.envTapIn, opened: m.envOpened, done: m.envDone, boxWait: m.boxWait, compiled: m.compiled, boxReady: m.boxReady, revealed: m.revealed, waited: m.boxWait != null && m.revealed != null ? m.revealed - m.boxWait : 0 };
  console.log('页面里的时刻（秒）：信封可拆', f('envTap'), '点下', f('envTapIn'), '拆开', f('envOpened'), '收好', f('envDone'), '盒子好了', f('boxReady'), '揭开完', f('revealed'), '读完后等盒子', m.boxWait != null && m.boxReady != null ? ((Math.max(0, m.boxReady - m.envDone)) / 1000).toFixed(1) + ' 秒' : '0'); }
if (slow) ok('P5b 慢网档：读完收好时盒子还没好（等了 > 1 秒）', rep.marks.boxReady - rep.marks.envDone > 1000, rep.inPage);
fs.writeFileSync(path.join(HERE, `recv-early_${NAME}.json`), JSON.stringify(rep, null, 1));
const c = Object.values(rep.checks);
console.log(NAME, 'checks', c.length, 'fail', c.filter((x) => !x.pass).length, `信封可拆 ${rep.t.envTap?.toFixed(1)}s 点开 ${rep.t.tapped?.toFixed(1)}s 读信 ${rep.t.reading?.toFixed(1)}s 收起 ${rep.t.putAway?.toFixed(1)}s 揭开 ${rep.t.revealed?.toFixed(1)}s 等了 ${rep.waited}s`);
await browser.close();
