// p3-ritual 走查：陪伴角色（12-03 起是雪地松鼠，见 ../p3-squirrel/）+ 写信封存仪式 + 收礼拆封。
//   node src/v2/shots/p3-ritual/walk.mjs [--phone] [--quick]
// 产出（本目录）：<dev>_A*（陪伴：平时 / 拧钥匙 / 摇 / 高潮 / 放完）、<dev>_B*（写信 / 仪式逐帧 / 封好 / 卡片 / 拆封）、<dev>_C*（收礼拆封逐帧）、report_<dev>.json
// 需要 dev 服务（5210）。
import fs from 'node:fs';
import path from 'node:path';
import { launch, open, shot, frames, sleep, BASE, HERE, writeJSON } from './_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';

const phone = process.argv.includes('--phone');
const quick = process.argv.includes('--quick');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const D = phone ? 'phone' : 'desk';
const ROOT = path.resolve(HERE, '../../../..');
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box;
const warm = encodeBox3({ ...demo, speed: 2, props: [...demo.props, { kind: 'lamp', step: 5, rq: 110, yaw: 0 }, { kind: 'lamp', step: 13, rq: 100, yaw: 0 }, { kind: 'lamp', step: 21, rq: 120, yaw: 0 }, { kind: 'guest', step: 5, rq: 118, yaw: 0 }] });
const LETTER = { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。小松鼠会一直陪着你。', from: '阿树' };

const report = { phone };
const browser = await launch(W, H);
await browser.defaultBrowserContext().overridePermissions('http://127.0.0.1:5210', ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
const ev = (page, fn, arg) => page.evaluate(fn, arg);
/** 小田鼠附近的一块（放大 2 倍） */
async function zoomMouse(page, name, k = 1) {
  const f = await ev(page, () => window.__v2.companion.screen());
  const cw = (phone ? 150 : 300) * k;
  return shot(page, name, { x: Math.max(0, f.x - cw * 0.55), y: Math.max(0, f.y - cw * 0.45), width: cw, height: cw, scale: 2 });
}
const progs = (page) => ev(page, () => window.__v2.ctx.renderer.info.programs.length);

// ———————————————— A 陪伴 ————————————————
{
  const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
  await ev(page, (c) => window.__v2.applyCode(c), warm);
  await frames(page, 40);
  await sleep(4000);                                     // 后台编译放完
  report.programs0 = await progs(page);
  // 程序复用：小田鼠 / 手轮用到的程序是不是也被别的东西用着
  report.shared = await ev(page, () => {
    const v = window.__v2, r = v.ctx.renderer, out = {};
    v.companion.group.traverse((o) => { if (!o.isMesh) return; const p = r.properties.get(o.material).currentProgram; if (p) out[o.material.type + ':' + (p.cacheKey || '').slice(0, 12)] = p.usedTimes; });
    return out;
  });
  await shot(page, `${D}_A0_全景_平时.jpg`);
  await zoomMouse(page, `${D}_A1_平时.jpg`);
  // 拧钥匙（自动上弦）→ 看钥匙
  await ev(page, () => window.__v2.autoWind());
  await sleep(500);
  await zoomMouse(page, `${D}_A2_拧钥匙.jpg`);
  // 摇：逐帧（每 0.25 秒一张，2 拍）
  await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 20000 });
  await sleep(2500);
  const crank = [];
  for (let i = 0; i < (quick ? 3 : 6); i++) { await zoomMouse(page, `${D}_A3_摇_${i}.jpg`); crank.push(await ev(page, () => window.__v2.companion.hop)); await sleep(180); }
  report.hop = crank;   // 12-03 换成松鼠：没有手轮了，记跳的状态
  await shot(page, `${D}_A3_全景_摇.jpg`);
  // 帧率：放歌中，有 / 没有陪伴（同一段曲子里交替量）
  if (!phone) {
    await ev(page, () => window.__v2.resetPerf());
    const fpsOn = await ev(page, () => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else r(+(n * 1000 / (performance.now() - t0)).toFixed(1)); }; requestAnimationFrame(f); }));
    const cpuOn = await ev(page, () => window.__v2.stats().cpuRenderMs);
    const callsOn = await ev(page, () => { const v = window.__v2; v.ctx.renderer.info.reset(); return v.stats().calls; });
    await ev(page, () => { window.__v2.companion.group.visible = false; window.__v2.resetPerf(); });
    const fpsOff = await ev(page, () => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else r(+(n * 1000 / (performance.now() - t0)).toFixed(1)); }; requestAnimationFrame(f); }));
    const cpuOff = await ev(page, () => window.__v2.stats().cpuRenderMs);
    const callsOff = await ev(page, () => window.__v2.stats().calls);
    await ev(page, () => { window.__v2.companion.group.visible = true; });
    report.perf = { fpsOn, fpsOff, cpuOn, cpuOff, callsOn, callsOff };
  }
  // 第 3 圈（高潮）：等 lap 2
  await page.waitForFunction(() => window.__v2.eventLog.some((e) => e.type === 'lap' && e.lap === 2) && window.__v2.audio.now() > window.__v2.eventLog.find((e) => e.type === 'lap' && e.lap === 2).when + 1.5, { timeout: 60000 });
  await zoomMouse(page, `${D}_A4_第3圈_高潮.jpg`);
  await shot(page, `${D}_A4_全景_第3圈.jpg`);
  // 放完：擦汗、鞠躬
  await page.waitForFunction(() => window.__v2.appState === 'make' && window.__v2.companion.cue === 'rest', { timeout: 90000 });
  for (let i = 0; i < 4; i++) { await zoomMouse(page, `${D}_A5_放完_${i}.jpg`); await sleep(650); }
  report.A = { errs: errs.slice(0, 10), programs1: await progs(page) };
  await page.close();
}

// ———————————————— B 写信封存 ————————————————
let sealedCode = null;
{
  const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
  await ev(page, (c) => window.__v2.applyCode(c), warm);
  await frames(page, 20); await sleep(3500);
  const p0 = await progs(page);
  await page.click('[data-act="seal"]');
  await sleep(700);
  await shot(page, `${D}_B1_写信_空.jpg`);
  await ev(page, (L) => {
    const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea');
    const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); };
    put(to, L.to); put(tx, L.text); put(fr, L.from);
  }, LETTER);
  await sleep(200);
  await shot(page, `${D}_B2_写信_写好.jpg`);
  // 仪式逐帧
  await ev(page, () => { window.__rtFrames = []; document.querySelector('#rt-write .rt-btn.main').click(); });
  const t0 = Date.now(), seq = [];
  let k = 0;
  while (Date.now() - t0 < 7600) {
    const t = Date.now() - t0;
    const f = await shot(page, `${D}_B3_仪式_${String(k).padStart(2, '0')}.jpg`);
    seq.push({ k, t, st: await ev(page, () => window.__v2.ritual.state) });
    k++;
    await sleep(phone ? 120 : 160);
    void f;
  }
  report.ritualFrames = seq;
  report.timeline = await ev(page, () => window.__v2.ritual.timeline);
  await sleep(1200);
  await shot(page, `${D}_B4_封好_卡片.jpg`);
  // 收起卡片 → 面板
  await ev(page, () => window.__v2.persona.closeCard());
  await sleep(700);
  await shot(page, `${D}_B5_封好_面板.jpg`);
  await zoomMouse(page, `${D}_B5b_蜡封与小田鼠.jpg`, 1.8);
  const sealed = await ev(page, () => window.__v2.ritual.sealed);
  sealedCode = sealed && sealed.code;
  const copied = await ev(page, () => window.__v2.ritual.copy());
  report.B = { state: await ev(page, () => window.__v2.ritual.state), sealedSig: sealed && sealed.sig, copied, programsBefore: p0, programsAfter: await progs(page), errs: errs.slice(0, 10), cardOpenedAuto: true };
  // 链接往返：信 + 人格戳
  const d = decodeBox3(sealedCode);
  report.B.link = { ok: d.ok, letter: d.box.letter, persona: d.box.persona, reEncodeSame: encodeBox3({ ...d.box }) === sealedCode, len: sealedCode.length };
  // 收起面板 → 小签；重新载入 → 认出还是封着的
  await ev(page, () => window.__v2.ritual.hideDone());
  await sleep(600);
  await shot(page, `${D}_B6_收起_小签.jpg`);
  await page.evaluate(() => { sessionStorage.setItem('rt-keep', '1'); location.reload(); });   // 重新载入不清本机存储
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 });
  await sleep(800);
  report.B.reload = await ev(page, () => ({ state: window.__v2.ritual.state, seal: window.__v2.ritual.sealVisible, bodySealed: document.body.classList.contains('rt-sealed') }));
  // 拆开封印
  await ev(page, () => window.__v2.ritual.showDone());
  await sleep(500);
  await ev(page, () => window.__v2.ritual.askBreak());
  await sleep(400);
  await shot(page, `${D}_B7_拆封_确认.jpg`);
  await ev(page, () => document.querySelector('#rt-confirm .rt-btn.main').click());
  await sleep(250);
  await zoomMouse(page, `${D}_B8_拆封_碎.jpg`, 1.8);
  await sleep(900);
  report.B.broken = await ev(page, () => ({ state: window.__v2.ritual.state, seal: window.__v2.ritual.sealVisible, tools: getComputedStyle(document.querySelector('[data-tool="grass"]')).display, store: localStorage.getItem('musicbox.v2.seal') }));
  await shot(page, `${D}_B9_拆封后.jpg`);
  report.B.errs2 = errs.slice(0, 10);
  await page.close();
}

// ———————————————— C 收礼拆封 ————————————————
{
  const { page, errs } = await open(browser, BASE + '?capture#' + sealedCode, { phone, W, H });
  const p0 = await progs(page);
  await sleep(1600);
  await shot(page, `${D}_C1_收礼_封着.jpg`);
  report.C = { state0: await ev(page, () => window.__v2.ritual.state), letterShown0: await ev(page, () => !!document.querySelector('#letter.on')) };
  // 点钥匙：先拆信，不放歌
  const kp = await ev(page, () => window.__v2.keyScreen());
  if (phone) { await page.touchscreen.tap(kp.x, kp.y); } else { await page.mouse.click(kp.x, kp.y); }
  const t0 = Date.now(); let k = 0;
  while (Date.now() - t0 < 3600) { await shot(page, `${D}_C2_拆封_${String(k).padStart(2, '0')}.jpg`); k++; await sleep(140); }
  report.C.afterKey = await ev(page, () => ({ state: window.__v2.ritual.state, music: window.__v2.music ? window.__v2.music.state : 'none' }));
  await sleep(600);
  await shot(page, `${D}_C3_读信.jpg`);
  await ev(page, () => document.querySelector('.rt-sheet.read').click());
  await sleep(1600);
  await shot(page, `${D}_C4_收起_信笺.jpg`);
  report.C.after = await ev(page, () => ({ state: window.__v2.ritual.state, letterOn: !!document.querySelector('#letter.on'), letterText: document.querySelector('#letter') && document.querySelector('#letter').textContent }));
  await ev(page, () => window.__v2.autoWind());
  await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 20000 });
  await sleep(2000);
  await shot(page, `${D}_C5_收礼_放歌.jpg`);
  report.C.programs = { before: p0, after: await progs(page) };
  report.C.errs = errs.slice(0, 10);
  await page.close();
}
writeJSON(`report_${D}.json`, report);
console.log(JSON.stringify(report, null, 1).slice(0, 4000));
await browser.close();
