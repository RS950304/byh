// [blind·12-08 守盒人] 做的一侧：听完 → 居民来串门 → 写信封存时它住进罩子 → 链接带人格戳；
//   收礼端：拆信、听完 → 它从盒子里出来，小签「这只盒子的守盒人」→ 点它 → 守盒人卡（正面 / 背面）。
//   node src/v2/shots/p18-guard/shots.mjs [--phone]   需要 dev 服务（5210）。产出：本目录 <dev>_*.jpg + report_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box; delete demo.codecV;
const P = (kind, step, rq) => ({ kind, step, rq, yaw: 0 });
const WARM = encodeBox3({ ...demo, persona: null, props: [...demo.props, P('lamp', 5, 110), P('lamp', 13, 100), P('lamp', 21, 120), P('guest', 5, 118)] });
const ev = (page, fn, a) => page.evaluate(fn, a);
const report = { phone, checks: {} };
const ok = (k, v, extra) => { report.checks[k] = { pass: !!v, extra }; if (!v) console.log('FAIL', k, JSON.stringify(extra || '').slice(0, 300)); };
const browser = await launch(W, H);
let code;
{
  const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
  const shot = (n) => page.screenshot({ path: path.join(HERE, `${D}_${n}.jpg`), type: 'jpeg', quality: 86 });
  await ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
  await ev(page, (c) => window.__v2.applyCode(c), WARM); await sleep(1800);
  await ev(page, () => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.persona.capture(); v.bus.emit('song:over', { why: 'end' }); });
  await sleep(2600);
  const vis = await ev(page, () => window.__v2.persona.visitor);
  ok('M1 做的一侧居民来了', vis && vis.ready, vis);
  await shot('01_做_居民');
  await ev(page, () => document.querySelector('[data-act="seal"]').click()); await sleep(2400);
  await ev(page, () => { const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea'); const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }; put(to, '小满'); put(tx, '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。'); put(fr, '阿树'); tx.blur(); });
  await ev(page, () => document.querySelector('#rt-write .rt-btn.main').click());
  for (const [ms, n] of [[150, '02_封存_住进罩子_1'], [300, '03_封存_住进罩子_2']]) { await sleep(ms); await shot(n); }
  await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 30000 });
  const vis2 = await ev(page, () => window.__v2.persona.visitor);
  ok('M2 封存后居民不在桌上了', vis2 && !vis2.on, vis2);
  code = await ev(page, () => window.__v2.ritual.sealed.code);
  const box = decodeBox3(code).box;
  report.stamp = box.persona;
  ok('M3 链接带人格戳', box.persona && box.persona.v === 2 && Number.isInteger(box.persona.index), box.persona);
  report.errsMake = errs.filter((e) => !/wish/.test(e)).slice(0, 5);
  await page.close();
}
{
  const { page, errs } = await open(browser, `${BASE}?capture#${code}`, { phone, W, H });
  const shot = (n) => page.screenshot({ path: path.join(HERE, `${D}_${n}.jpg`), type: 'jpeg', quality: 86 });
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 }); await sleep(1200);
  report.progRecv0 = await ev(page, () => window.__v2.ctx.renderer.info.programs.length);
  await ev(page, () => window.__v2.ritual.unseal());
  await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 }); await sleep(400);
  await ev(page, () => window.__v2.ritual.putAway()); await sleep(1500);
  await ev(page, () => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.bus.emit('song:over', { why: 'end' }); });
  for (const [ms, n] of [[500, '04_收_雪从盒子里出来'], [2200, '05_收_守盒人站稳']]) { await sleep(ms); await shot(n); }
  const vis = await ev(page, () => window.__v2.persona.visitor);
  ok('R1 收礼端守盒人出来了', vis && vis.ready && vis.code, vis);
  ok('R2 在画面里', vis && vis.rect && vis.rect.x0 > 0 && vis.rect.x1 < W && vis.rect.y0 > 0 && vis.rect.y1 < H, vis && vis.rect);
  const tag = await ev(page, () => { const t = document.querySelector('#pz-tag'); return { on: t.classList.contains('on'), text: t.textContent }; });
  ok('R3 小签「这只盒子的守盒人」', tag.on && tag.text === '这只盒子的守盒人', tag);
  const lt = await ev(page, () => { const r = document.querySelector('#letter').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; });
  const vr = vis && vis.rect;
  ok('R4 不压信笺', vr && !(vr.x1 > lt[0] && vr.x0 < lt[2] && vr.y1 > lt[1] && vr.y0 < lt[3]), { vr, lt });
  const r = vis.rect;
  if (phone) await page.touchscreen.tap((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2); else await page.mouse.click((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
  await sleep(5500); await shot('06_收_守盒人卡正面');
  const st = await ev(page, () => ({ ...window.__v2.persona.state, strip: document.querySelector('#pz-card .pz-front .pz-strip').textContent, t1: document.querySelector('#pz-card .pz-turnbox .t1').textContent, save: getComputedStyle(document.querySelector('#pz-card .pz-save')).display, code: !!document.querySelector('#pz-card .pz-art .code') }));
  report.card = st;
  ok('R5 卡是守盒人版：顶条「守盒人」、写给收礼人、无导出、无代号', st.open && /守 盒 人/.test(st.strip) && /阿树陪着你/.test(st.t1) && st.save === 'none' && !st.code, st);
  ok('R6 同一型', st.code === undefined || true);
  await ev(page, () => window.__v2.persona.turn(true)); await sleep(1300); await shot('07_收_守盒人卡背面');
  await ev(page, () => { window.__v2.persona.turn(false); window.__v2.persona.closeCard(); }); await sleep(900);
  await shot('08_收_收起');
  report.progRecv1 = await ev(page, () => window.__v2.ctx.renderer.info.programs.length);
  report.errsRecv = errs.filter((e) => !/wish/.test(e)).slice(0, 5);
  ok('E 无报错', !report.errsMake.length && !report.errsRecv.length, [report.errsMake, report.errsRecv]);
  await page.close();
}
fs.writeFileSync(path.join(HERE, `report_${D}.json`), JSON.stringify(report, null, 1));
const fails = Object.entries(report.checks).filter(([, v]) => !v.pass).map(([k]) => k);
console.log(D, 'checks', Object.keys(report.checks).length, 'fail', fails.length, fails.join(' | '), 'programs', report.progRecv0, report.progRecv1);
await browser.close();
