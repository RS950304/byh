// [fb·p2b] 第二期 2B 走查：写信页邮票 / 页内预览（进出状态干净）/ 新蜡封压印 / 送礼成功页 / 人格预告 / 收礼首屏（信封 + 球）/ 拆开 / 信笺 / 转屏重排。
//   node src/v2/shots/p9-phase2b/walk.mjs [--phone]
// 需要 dev 服务（5210）。产出：本目录 <dev>_NN_*.jpg + report_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { launch, open, frames, sleep } from '../p3-ritual/_lib.mjs';
import { fileURLToPath } from 'node:url';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box; delete demo.codecV;
const warm = encodeBox3({ ...demo, persona: null, speed: 2, props: [...demo.props, { kind: 'lamp', step: 5, rq: 110, yaw: 0 }, { kind: 'lamp', step: 13, rq: 100, yaw: 0 }, { kind: 'lamp', step: 21, rq: 120, yaw: 0 }, { kind: 'guest', step: 5, rq: 118, yaw: 0 }] });
const LETTER = { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。小松鼠会一直陪着你。', from: '阿树' };
const shotP = (page, name, clip) => page.screenshot({ path: path.join(HERE, `${D}_${name}.jpg`), type: 'jpeg', quality: 88, ...(clip ? { clip } : {}) });
const ev = (page, fn, a) => page.evaluate(fn, a);
const progs = (page) => ev(page, () => window.__v2.ctx.renderer.info.programs.length);
const report = { phone, checks: {} };
const ok = (k, v, extra) => { report.checks[k] = { pass: !!v, ...(extra ? { extra } : {}) }; if (!v) console.log('FAIL', k, extra ? JSON.stringify(extra).slice(0, 400) : ''); };
/** 页面状态快照：body 类、各面板 */
const snap = (page) => ev(page, () => ({
  body: [...document.body.classList].filter((c) => /^(receiving|performing|performed|rt-|capture)/.test(c) && c !== 'capture'),
  rstate: window.__v2.ritual.state, app: window.__v2.appState, preview: window.__v2.ritual.preview,
  letter: !!document.querySelector('#letter'), recvEnd: !!document.querySelector('#recv-end'),
  write: document.querySelector('#rt-write').classList.contains('on'), done: document.querySelector('#rt-done').classList.contains('on'),
  pvbar: document.querySelector('#rt-pvbar').classList.contains('on'),
  tag: window.__v2.persona.state.tag, card: window.__v2.persona.state.open, howto: !!(window.__v2.howto && window.__v2.howto.isOpen),
  seal3d: window.__v2.ritual.sealVisible, stageKids: document.querySelector('#rt-stage').children.length,
  music: window.__v2.music ? window.__v2.music.state : 'none',
  inputs: (() => { const s = document.querySelector('#rt-write') && document.querySelector('.rt-sheet'); if (!s) return null; const [a, b] = s.querySelectorAll('input'); const t = s.querySelector('textarea'); return a && t ? [a.value, t.value, b.value] : null; })(),
}));
const clean = (s) => !s.body.some((c) => ['receiving', 'performing', 'performed', 'rt-preview', 'rt-closed', 'rt-recv-l', 'rt-recv-b', 'rt-busy'].includes(c)) && !s.letter && !s.recvEnd && !s.pvbar && !s.tag && !s.howto;

const browser = await launch(W, H);
await browser.defaultBrowserContext().overridePermissions('http://127.0.0.1:5210', ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
let code = null;
// ———————————————— A 做的一侧 ————————————————
{
  const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
  await ev(page, (c) => window.__v2.applyCode(c), warm);
  await frames(page, 20); await sleep(3500);
  report.programs0 = await progs(page);
  await ev(page, () => { const w = document.querySelector('#welcome, .wc'); if (w) w.remove(); });   // 2A 的欢迎卡（若有）不挡截图
  await page.click('[data-act="seal"]');
  await sleep(2600);
  await ev(page, (L) => { const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea'); const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }; put(to, L.to); put(tx, L.text); put(fr, L.from); tx.blur(); }, LETTER);
  await sleep(700);
  await shotP(page, '01_写信页_自家邮票');
  const post = await ev(page, () => { const r = document.querySelector('.rt-sheet .rt-post').getBoundingClientRect(); const im = document.querySelector('.rt-sheet .rt-snap'); return { x: r.x, y: r.y, w: r.width, h: r.height, snap: !!(im && im.complete && im.naturalWidth), nat: im ? [im.naturalWidth, im.naturalHeight] : null }; });
  ok('A1 邮票 = 自家盒子定格（2× 位图）', post.snap && post.nat[0] === Math.round(post.w) * 2, post);
  ok('A1 邮票尺寸', phone ? Math.round(post.w) === 72 && Math.round(post.h) === 90 : Math.round(post.w) === 96 && Math.round(post.h) === 120, post);
  await shotP(page, '01b_邮票与蜡封特写', { x: Math.max(0, post.x - (phone ? 210 : 330)), y: Math.max(0, post.y - 10), width: phone ? 290 : 440, height: phone ? 330 : 470, scale: 2 });
  const btns = await ev(page, () => [...document.querySelectorAll('#rt-write .rt-acts .rt-btn')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent, w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) }; }));
  report.writeButtons = btns;
  ok('A1 预览次按钮', btns.length === 2 && btns[1].t === '预览 TA 收到的样子' && (phone ? btns[1].y > btns[0].y && btns[1].h === 44 : btns[1].y === btns[0].y), btns);

  // —— 页内预览（从写信页）——
  const before = await snap(page);
  await page.click('#rt-write .rt-ghost');
  await page.waitForFunction(() => window.__v2.ritual.state === 'recv-sealed' && document.querySelector('.rt-env'), { timeout: 20000 });
  await sleep(1300);
  await shotP(page, '02_预览_信封与顶条');
  const p1 = await snap(page);
  ok('B1 预览：顶条 + 工具栏收起 + 底座蜡封', p1.pvbar && p1.body.includes('receiving') && p1.seal3d && p1.app === 'make', p1);
  await ev(page, () => window.__v2.ritual.unseal());
  await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 });
  await sleep(500);
  await shotP(page, '03_预览_读信');
  await ev(page, () => window.__v2.ritual.putAway());
  await sleep(1500);
  await shotP(page, '04_预览_信笺');
  await ev(page, () => window.__v2.autoWind());
  await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 20000 });
  await sleep(1500);
  await shotP(page, '05_预览_放歌');
  const p2 = await snap(page);
  ok('B2 预览放歌中：小签 / 怎么玩不出来', !p2.tag && !p2.howto && p2.pvbar, p2);
  await ev(page, () => window.__v2.stopSong());          // 听完（这里直接停）：出「再听一遍 / 回去接着写」
  await sleep(1500);
  await shotP(page, '05b_预览_听完按钮');
  const endBtns = await ev(page, () => [...document.querySelectorAll('#recv-end.on button:not(.re-hand)')]   /* [gift·b5] 「亲手摆的」那一行也在 #recv-end 里（p21-gift/check.mjs 单独测），这里只数两个按钮 */.map((b) => b.textContent));
  ok('B2b 预览听完：再听一遍 / 回去接着写', JSON.stringify(endBtns) === JSON.stringify(['再听一遍', '回去接着写']), endBtns);
  await page.waitForFunction(() => window.__v2.music.state === 'idle', { timeout: 20000 });
  await page.click('#recv-end .re-again');                // 「再听一遍」
  await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 20000 });
  await sleep(800);
  await page.click('#rt-pvbar button');                   // 放歌中退出
  await sleep(1400);
  const after = await snap(page);
  await shotP(page, '06_预览退出_回到写信');
  ok('B3 退出预览：回到写信、无残留类 / 面板、信原样、无 3D 蜡封', after.rstate === 'writing' && after.write && clean(after) && !after.seal3d && JSON.stringify(after.inputs) === JSON.stringify(before.inputs) && after.app === 'make', { before, after });
  // 预览途中（信封阶段）直接退
  await page.click('#rt-write .rt-ghost');
  await page.waitForFunction(() => window.__v2.ritual.state === 'recv-sealed', { timeout: 20000 });
  await sleep(300);
  await ev(page, () => window.__v2.ritual.exitPreview());
  await sleep(700);
  const after2 = await snap(page);
  ok('B4 预览中途退出也干净', after2.rstate === 'writing' && after2.write && clean(after2) && after2.stageKids <= 2, after2);
  report.programsPreview = await progs(page);

  // —— 封存：压印逐帧 ——
  await ev(page, () => { window.__rtT0 = performance.now(); document.querySelector('#rt-write .rt-btn.main').click(); });
  await page.waitForFunction(() => window.__v2.ritual.timeline.wax != null, { timeout: 20000 });
  const wr = await ev(page, () => { const c = document.querySelector('.rt-wax'); const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const clip = { x: Math.max(0, wr.x - wr.w * 0.7), y: Math.max(0, wr.y - wr.h * 1.9), width: wr.w * 2.4, height: wr.h * 3.0, scale: 2 };
  for (let k = 0; k < 7; k++) { await shotP(page, `07_压印_${k}`, clip); await sleep(phone ? 110 : 120); }
  await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 20000 });
  await sleep(1600);
  report.timeline = await ev(page, () => window.__v2.ritual.timeline);
  const s3 = await snap(page);
  await shotP(page, '08_送礼成功');
  ok('C1 封完：完成页、不自动弹人格卡、钥匙旁无小签', s3.done && !s3.card && !s3.tag, s3);
  const doneBox = await ev(page, () => { const r = document.querySelector('#rt-done').getBoundingClientRect(); const c = document.querySelector('#rt-done .rt-copy').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), copyW: Math.round(c.width), copyH: Math.round(c.height) }; });
  const seal = await ev(page, () => window.__v2.ritual.sealScreen());
  report.done = { panel: doneBox, seal3dScreen: seal };
  ok('C2 完成页布局', phone ? doneBox.y + doneBox.h >= H - 2 && doneBox.h < 520 && doneBox.copyH === 52 : doneBox.w === 400 && doneBox.copyH === 52 && seal.x < doneBox.x - 20 && seal.y < H, report.done);
  await ev(page, () => document.querySelector('#rt-done .rt-copy').click());
  await sleep(500);
  await shotP(page, '08b_已复制');
  report.copied = await ev(page, async () => ({ btn: document.querySelector('#rt-done .rt-copy').textContent, field: document.querySelector('#rt-done .rt-linkf').value.slice(-30), clip: await navigator.clipboard.readText().catch(() => null) }));
  ok('C3 复制礼物链接', /已复制/.test(report.copied.btn) && report.copied.clip && report.copied.clip.includes('#'), report.copied);
  await shotP(page, '10_底座蜡封特写', { x: Math.max(0, seal.x - 90), y: Math.max(0, seal.y - 70), width: 180, height: 140, scale: 3 });
  // 人格预告 → 卡片；收起后不冒小签
  const hasPz = await ev(page, () => !!document.querySelector('#rt-done .rt-pz'));
  report.personaTeaser = hasPz;
  if (hasPz) {
    await page.click('#rt-done .rt-pz');
    await sleep(1800);
    await shotP(page, '09_人格卡_从预告打开');
    await ev(page, () => window.__v2.persona.closeCard());
    await sleep(600);
    const s4 = await snap(page);
    ok('C4 收起人格卡：回完成页、钥匙旁不冒小签', s4.done && !s4.tag && !s4.card, s4);
  }
  // 从完成页预览，再退回
  await page.click('#rt-done .rt-row2 .rt-ghost');
  await page.waitForFunction(() => window.__v2.ritual.state === 'recv-sealed' && document.querySelector('.rt-env'), { timeout: 20000 });
  await sleep(1200);
  await shotP(page, '11_完成页预览_信封');
  await page.click('#rt-pvbar button');
  await sleep(1300);
  const s5 = await snap(page);
  ok('C5 完成页预览退出：完成页 + 底座蜡封都回来', s5.rstate === 'sealed' && s5.done && s5.seal3d && clean({ ...s5, body: s5.body.filter((c) => c !== 'rt-sealed' && c !== 'rt-done-open') }), s5);
  // 收起 → 小签 pill；再点开
  await ev(page, () => window.__v2.ritual.hideDone());
  await sleep(700);
  const pill = await ev(page, () => document.querySelector('#rt-pill').classList.contains('on'));
  await ev(page, () => document.querySelector('#rt-pill').click());
  await sleep(700);
  const reopened = await ev(page, () => document.querySelector('#rt-done').classList.contains('on') && !document.querySelector('#rt-pill').classList.contains('on'));
  ok('C6 收起成小签、再点开', pill && reopened, { pill, reopened });
  code = await ev(page, () => window.__v2.ritual.sealed.code);
  report.code = { len: code.length, version: decodeBox3(code).box.codecV, letter: decodeBox3(code).box.letter, persona: decodeBox3(code).box.persona };
  ok('C7 链接 v4、带信、带人格戳（[blind·12-08 守盒人] 12-08 用户改判：封存时盖戳，收礼端听完出守盒人）', report.code.version === 4 && report.code.letter.from === LETTER.from && report.code.persona && report.code.persona.v === 2, report.code);
  report.programsMake = await progs(page);
  report.errsMake = errs.slice(0, 10);
  await page.close();
}
// ———————————————— R 收礼 ————————————————
{
  const { page, errs } = await open(browser, `${BASE}?capture#${code}`, { phone, W, H });
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 });
  await sleep(1900);
  await shotP(page, '12_收礼首屏_信封与球');
  const m = await ev(page, () => {
    const v = window.__v2, T = v.camera;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    v.caseRig.traverseVisible((q) => { if (!q.isMesh || !q.geometry || !q.geometry.attributes.position) return; if (!q.geometry.boundingSphere) q.geometry.computeBoundingSphere(); const sc = q.getWorldScale(new (q.position.constructor)()); if (q.geometry.boundingSphere.radius * Math.max(sc.x, sc.y, sc.z) > 14) return;   // 只量罩子 + 底座 + 钥匙（桌面 / 背景这类大网格不算）
 const pa = q.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 300)); for (let i = 0; i < pa.count; i += st) { const w = q.localToWorld(new (q.position.constructor)(pa.getX(i), pa.getY(i), pa.getZ(i))).project(T); if (w.z > 1) continue; const sx = (w.x + 1) / 2 * innerWidth, sy = (1 - w.y) / 2 * innerHeight; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); } });
    const e = document.querySelector('.rt-env .rt-back').getBoundingClientRect();
    const inv = document.querySelector('#invite'); const ir = inv && inv.getBoundingClientRect();
    return { box: { x0: Math.round(x0), x1: Math.round(x1), y0: Math.round(y0), y1: Math.round(y1) }, env: { x0: Math.round(e.left), x1: Math.round(e.right), y0: Math.round(e.top), y1: Math.round(e.bottom) }, layout: v.ritual.recvLayout(), key: v.keyScreen(), stamp: !!v.ritual.stampURL, sig: v.ritual.recvSigName, seal: v.ritual.recvSeal, body: [...document.body.classList], capBottom: Math.round(document.querySelector('.rt-cap').getBoundingClientRect().bottom) };
  });
  report.recv = m;
  const ov = Math.max(0, Math.min(m.env.x1, m.box.x1) - Math.max(m.env.x0, m.box.x0)) * Math.max(0, Math.min(m.env.y1, m.box.y1) - Math.max(m.env.y0, m.box.y0));
  report.recv.overlapPx = ov;
  ok('R1 收礼首屏：球完整在画面里', m.box.y0 >= -2 && m.box.x1 <= W + 2 && m.box.x0 >= -2, m.box);
  ok('R1 信封不挡球', phone ? m.env.y0 >= m.box.y1 - 40 && m.env.y1 <= H - 30 && Math.abs(m.box.y0 - (H - m.capBottom)) < 60 : ov === 0, { ov, env: m.env, box: m.box, capBottom: m.capBottom });   // 手机：球 + 信封 + 提示字一组竖向居中；信封只压住底座木头前沿一点
  ok('R1 收礼端蜡封 = 送的人选的图章（[fb·F1] 新封的默认星星）', m.seal === 'star' && m.stamp, { sig: m.sig, seal: m.seal, stamp: m.stamp });
  await shotP(page, '12b_信封特写', { x: Math.max(0, m.env.x0 - 40), y: Math.max(0, m.env.y0 - 40), width: Math.min(W - Math.max(0, m.env.x0 - 40), m.env.x1 - m.env.x0 + 80), height: Math.min(H - Math.max(0, m.env.y0 - 40), m.env.y1 - m.env.y0 + 110), scale: 2 });
  // 转屏 / 改窗口：信封重排
  if (phone) await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true, isLandscape: true });
  else await page.setViewport({ width: 1180, height: 820, deviceScaleFactor: 1 });
  await sleep(1300);
  await page.screenshot({ path: path.join(HERE, `${D}_12c_转屏重排.jpg`), type: 'jpeg', quality: 85 });
  const rot = await ev(page, () => { const e = document.querySelector('.rt-env .rt-back').getBoundingClientRect(); return { e: [Math.round(e.left), Math.round(e.top), Math.round(e.right), Math.round(e.bottom)], vw: innerWidth, vh: innerHeight, n: document.querySelectorAll('.rt-env').length }; });
  ok('R2 转屏后信封在屏内、只有一只', rot.n === 1 && rot.e[0] >= 0 && rot.e[2] <= rot.vw && rot.e[3] <= rot.vh, rot);
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  await sleep(1300);
  const kp = await ev(page, () => window.__v2.keyScreen());
  if (phone) await page.touchscreen.tap(kp.x, kp.y); else await page.mouse.click(kp.x, kp.y);
  await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 });
  await sleep(500);
  await shotP(page, '13_信展开');
  await ev(page, () => document.querySelector('.rt-sheet.read').click());
  await sleep(1800);
  await shotP(page, '14_收起_信笺');
  const n = await ev(page, () => { const l = document.querySelector('#letter').getBoundingClientRect(); const inv = document.querySelector('#invite'); const ir = inv ? inv.getBoundingClientRect() : null; return { letter: [Math.round(l.left), Math.round(l.top), Math.round(l.right), Math.round(l.bottom)], invite: ir && ir.width ? [Math.round(ir.left), Math.round(ir.top), Math.round(ir.right), Math.round(ir.bottom)] : null, stamp: !!document.querySelector('#letter .lt-stamp.snap') }; });
  report.recvNote = n;
  ok('R3 信笺不压罩顶', phone ? n.letter[1] > m.box.y0 + (m.box.y1 - m.box.y0) * 0.6 : n.letter[2] < m.box.x0 + 40 || n.letter[1] > m.box.y1 - 40, { n, box: m.box });
  ok('R3 钥匙邀请字在屏内', !n.invite || (n.invite[0] >= 0 && n.invite[2] <= W && n.invite[1] >= 0 && n.invite[3] <= H), n.invite);
  await ev(page, () => window.__v2.autoWind());
  await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 20000 });
  await sleep(1500);
  await ev(page, () => window.__v2.stopSong());
  await sleep(1600);
  await shotP(page, '15_听完_信笺与按钮');
  const endR = await ev(page, () => { const e = document.querySelector('#recv-end.on'); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; });
  ok('R4 听完的按钮在屏内', endR && endR[0] >= 0 && endR[2] <= W && endR[3] <= H, endR);
  report.programsRecv = await progs(page);
  report.errsRecv = errs.slice(0, 10);
  await page.close();
}
ok('P 程序数：做 84、收礼页 76（收礼页不预热立件；[blind·12-08 守盒人] 收礼页 +3 = 守盒人，揭开后后台编；[persona·visit] 做的一侧 +3 = 来串门的居民，揭开后后台编，不进首帧；[p24·加载 ⑤] 木纹 / 漆面贴图改离线出图，烘焙着色器不再编：85 → 84、77 → 76）', [report.programs0, report.programsPreview, report.programsMake].every((x) => x === 84) && report.programsRecv === 76, [report.programs0, report.programsPreview, report.programsMake, report.programsRecv]);
ok('E 无报错', !report.errsMake.length && !report.errsRecv.length, [report.errsMake, report.errsRecv]);
fs.writeFileSync(path.join(HERE, `report_${D}.json`), JSON.stringify(report, null, 1));
const fails = Object.entries(report.checks).filter(([, v]) => !v.pass).map(([k]) => k);
console.log(D, 'checks', Object.keys(report.checks).length, 'fail', fails.length, fails.join(' | '));
await browser.close();
