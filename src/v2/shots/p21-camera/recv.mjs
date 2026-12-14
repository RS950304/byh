// [cam·F3] 收礼运镜走查：真实收礼页（拆信、收起），拧满放整首 → 四圈四镜（缓推 / 经线近景 / 俯瞰 / 随渐慢拉回全景），
//   守盒人出来时是全景、唱完缓回 TA 的那一面；近景时「正在唱」条上有停止键；放第二首时拖一下 = 这一首交还给用户。
//   node src/v2/shots/p21-camera/recv.mjs [--phone] [--quick]   需要 dev 服务（5210）
//   产出：docs/第二批/镜头与界面/recv_<dev>_*.jpg（连续帧）+ recv_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../../docs/第二批/镜头与界面');
fs.mkdirSync(OUT, { recursive: true });
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const ev = (page, fn, a) => page.evaluate(fn, a);
const rep = { dev: D, checks: {}, samples: [], shots: [] };
const ok = (k, v, extra) => { rep.checks[k] = { pass: !!v, extra }; console.log(v ? 'ok  ' : 'FAIL', k, v ? '' : JSON.stringify(extra ?? '').slice(0, 400)); };
const TAU = Math.PI * 2, angD = (a, b) => { const d = (((a - b) % TAU) + TAU * 1.5) % TAU - TAU / 2; return Math.abs(d); };
const browser = await launch(W, H);
// 做一只礼物：节日大松 + 信 + 朝向 9
let code;
{
  const { page } = await open(browser, BASE + '?capture', { phone, W, H });
  await ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
  await ev(page, (c) => window.__v2.applyCode(c), (PRESETS.find((p) => p.id === 'pine') || PRESETS[0]).code);
  await sleep(1500);
  code = await ev(page, () => { const v = window.__v2; v.setLetter({ to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。', from: '阿树' }); v.setFace(9); return v.encode(true); });
  await page.close();
}
const { page, errs } = await open(browser, `${BASE}?capture#${code}`, { phone, W, H });
await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 }); await sleep(1200);
await ev(page, () => window.__v2.ritual.unseal());
await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 }); await sleep(400);
await ev(page, () => window.__v2.ritual.putAway()); await sleep(1800);
const progNames = () => ev(page, () => window.__v2.ctx.renderer.info.programs.map((p) => p.name + '|' + String(p.cacheKey)));
const pn0 = await progNames(); rep.progs0 = pn0.length;
const view = () => ev(page, () => { const v = window.__v2, c = v.cam, m = v.music, sg = m && m.song; const TAU = Math.PI * 2; return { az: +c.az.toFixed(3), pol: +c.pol.toFixed(3), dist: +c.dist.toFixed(2), alpha: +(((v.alpha % TAU) + TAU) % TAU).toFixed(3), presOff: +v.presOff.toFixed(3), pos: m ? +m.pos(v.audio.now()).toFixed(2) : null, state: m ? m.state : 'none', sg: sg ? { lapStart: sg.lapStart, end: sg.end, rit: sg.ritFrom, laps: sg.laps } : null, rc: v.camDir.recv, stop: document.getElementById('recv-now').classList.contains('near'), now: document.getElementById('recv-now').classList.contains('on') }; });
const v0 = await view();
rep.open = v0;
// 第一首：拧满
await ev(page, () => { const v = window.__v2; window.__laps = []; v.bus.on('song:lap', (e) => window.__laps.push({ lap: e.lap, laps: e.laps, stage: e.stage, when: +(+e.when).toFixed(2), now: +v.audio.now().toFixed(2), pos: +v.music.pos(v.audio.now()).toFixed(2) })); v.autoWind(); });
const t0 = Date.now();
let lastKind = null, k = 0, sawStop = false, sawStopHidden = false, wideAtEnd = null, endV = null;
const kinds = [];
for (;;) {
  await sleep(500);
  const s = await view();
  s.ms = Date.now() - t0;
  rep.samples.push(s);
  const kind = s.rc ? s.rc.kind + (s.rc.pulled ? '+pull' : '') : null;
  if (kind && kind !== lastKind) { kinds.push(kind); lastKind = kind; }
  if (s.stop) sawStop = true;
  // 连续帧：每 4 秒一张，再加每次换镜之后 2.5 秒一张
  if (s.ms % 4000 < 500 || (kinds.length && s.ms - (rep.kindAt || 0) > 2400 && s.ms - (rep.kindAt || 0) < 2900)) {
    const n = `recv_${D}_${String(++k).padStart(2, '0')}_${(s.ms / 1000).toFixed(0)}s_${kind || (s.state === 'idle' ? '唱完' : '前奏')}.jpg`;
    await page.screenshot({ path: path.join(OUT, n), type: 'jpeg', quality: 80 });
    rep.shots.push(n);
  }
  if (kind !== rep.lastKind2) { rep.kindAt = s.ms; rep.lastKind2 = kind; }
  // 唱完后壳按收礼结束界面重算全景并缓 0.6s 过去；守盒人 2–3s 后才出场 → 唱完 1s 时取样（p22-integrate/endwide.mjs 实测 0.7s 到位）
  if (s.state === 'idle' && s.ms > 8000) { await sleep(1000); endV = await view(); break; }
  if (s.ms > 150000) break;
}
rep.kinds = kinds;
rep.lapEvents = await ev(page, () => window.__laps);
rep.synth = endV && endV.rc ? endV.rc.synth : null;
console.log('lap events', JSON.stringify(rep.lapEvents));
ok('F3-1 四圈四镜：缓推 → 经线近景 → 俯瞰 → 拉回', ['push', 'meridian', 'overhead', 'pull'].every((x, i) => (kinds.filter((q) => !q.startsWith('intro'))[i] || '').startsWith(x)), kinds);
ok('F3-2 近景时「正在唱」条上出停止键', sawStop, null);
// 唱完：全景、守盒人出来时是全景（song:over 那一刻）
await sleep(300);
const atEnd = await view();
const wide = await ev(page, () => { const v = window.__v2, p = v.camRig.fitWide(); return { az: p.az, dist: p.dist }; });
ok('F3-3 唱完那一刻是全景（距离、方位回到收礼首屏）', Math.abs(endV.dist - wide.dist) / wide.dist < 0.04 && angD(endV.az, wide.az) < 0.03, { endV: { az: endV.az, dist: endV.dist }, wide });
ok('F3-4 停止键唱完收起', !atEnd.stop, atEnd.stop);
await sleep(2200);
const back = await view();
const pn1 = await progNames(); rep.progsSong1 = pn1.length; rep.progsAdded1 = pn1.filter((x, i) => pn1.indexOf(x) === i && pn1.filter((y) => y === x).length > pn0.filter((y) => y === x).length);
await page.screenshot({ path: path.join(OUT, `recv_${D}_${String(++k).padStart(2, '0')}_唱完缓回TA那一面.jpg`), type: 'jpeg', quality: 80 });
rep.back = back;
ok('F3-5 唱完缓回 TA 的那一面（α 回到打开时）', angD(back.alpha, v0.alpha) < 0.02, { open: v0.alpha, back: back.alpha, presOff: back.presOff });
// 第二首：一开始拖一下 = 交还给用户
await ev(page, () => window.__v2.autoWind());
await sleep(5200);
const before = await view();
const cx = W / 2, cy = H * 0.18;   // 拖在罩子上半：别按到守盒人（按到会开它的卡）
if (phone) { await page.touchscreen.touchStart(cx, cy); for (let i = 1; i <= 8; i++) { await page.touchscreen.touchMove(cx + i * 12, cy); await sleep(30); } await page.touchscreen.touchEnd(); }
else { await page.mouse.move(cx, cy); await page.mouse.down(); for (let i = 1; i <= 8; i++) { await page.mouse.move(cx + i * 12, cy); await sleep(30); } await page.mouse.up(); }
await sleep(18000);
const after = await view();
ok('F3-6 拖一下：这一首不再自动（停在用户拖到的机位）', after.rc && after.rc.released && Math.abs(after.dist - before.dist) / before.dist < 0.05, { before: { dist: before.dist, rc: before.rc }, after: { dist: after.dist, rc: after.rc } });
await ev(page, () => window.__v2.stopSong()); await sleep(2500);
const pn2 = await progNames(); rep.progs1 = pn2.length; rep.progsAdded2 = pn2.filter((x) => !pn1.includes(x));
// 截图本身会多编两个 basic 程序（progs.mjs --shots：运镜开 / 关一样 77 → 79；不截图时都是 77 → 77）
ok('F3-7 着色器程序数不因运镜增加（多出来的只有截图带来的 basic）', rep.progsAdded1.every((x) => x.startsWith('|basic,')) && rep.progsSong1 <= rep.progs0 + 2, { p0: rep.progs0, song1: rep.progsSong1, added1: rep.progsAdded1, end: rep.progs1, added2: rep.progsAdded2 });
rep.errs = errs.filter((e) => !/favicon|WebSocket|405|wish/.test(e));
ok('页面没有报错', rep.errs.length === 0, rep.errs.slice(0, 5));
fs.writeFileSync(path.join(OUT, `recv_${D}.json`), JSON.stringify(rep, null, 1));
const c = Object.values(rep.checks);
console.log(D, 'checks', c.length, 'fail', c.filter((x) => !x.pass).length, 'kinds', kinds.join(' → '));
await browser.close();
