// p7 玩家反馈 · 写信封存页走查（只截图，不改源码）
//   node src/v2/shots/p7-feedback/seal/walk.mjs [--phone]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../../data/codec3.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../../..');
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const shot = (page, name, clip) => page.screenshot({ path: path.join(HERE, `${D}_${name}.jpg`), type: 'jpeg', quality: 88, ...(clip ? { clip } : {}) });
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box;
const warm = encodeBox3({ ...demo, speed: 2, props: [...demo.props, { kind: 'lamp', step: 5, rq: 110, yaw: 0 }, { kind: 'lamp', step: 13, rq: 100, yaw: 0 }, { kind: 'lamp', step: 21, rq: 120, yaw: 0 }, { kind: 'guest', step: 5, rq: 118, yaw: 0 }] });
const LETTER = { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。小松鼠会一直陪着你。', from: '阿树' };
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const report = { phone };
const browser = await launch(W, H);
await browser.defaultBrowserContext().overridePermissions('http://127.0.0.1:5210', ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
const { page, errs } = await open(browser, BASE, { phone, W, H });
await ev(page, (c) => window.__v2.applyCode(c), warm);
await frames(page, 20); await sleep(3500);
await ev(page, () => window.__v2.ritual.openWrite());
await sleep(800);
await ev(page, (L) => {
  const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea');
  const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); };
  put(to, L.to); put(tx, L.text); put(fr, L.from);
}, LETTER);
await sleep(300);
await shot(page, '01_写信页');
// 测量：邮票、按钮、说明
report.write = await ev(page, () => {
  const r = (q) => { const e = document.querySelector(q); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  const note = document.querySelector('#rt-write .rt-note');
  const lh = parseFloat(getComputedStyle(note).lineHeight);
  return { stamp: r('.rt-sheet .rt-stp'), sheet: r('.rt-sheet'), sealBtn: r('#rt-write .rt-btn.main'), later: r('#rt-write .rt-btn:not(.main)'), note: r('#rt-write .rt-note'), noteLines: Math.round(note.getBoundingClientRect().height / lh), sealspot: r('.rt-sheet .rt-sealspot') };
});
const st = report.write.stamp;
if (st) await page.screenshot({ path: path.join(HERE, `${D}_02_邮票特写.jpg`), type: 'jpeg', quality: 90, clip: { x: st.x - 90, y: st.y - 20, width: st.w + 130, height: st.h + 50 }, ...{} });
const sb = report.write.sealBtn, nt = report.write.note;
await page.screenshot({ path: path.join(HERE, `${D}_03_按钮与说明.jpg`), type: 'jpeg', quality: 90, clip: { x: Math.max(0, nt.x - 20), y: sb.y - 14, width: Math.min(W, nt.w + 40), height: nt.y + nt.h - sb.y + 28 } });
// 快照可行性：同一任务里 composer.render + drawImage 盒子那块
report.snapshot = await ev(page, () => { const t0 = performance.now(); const u = window.__v2.grab(0.85); return { ms: Math.round(performance.now() - t0), bytes: u.length }; });
// 仪式：逐帧（蜡与印的那几拍）
await ev(page, () => document.querySelector('#rt-write .rt-btn.main').click());
const t0 = Date.now(); let k = 0; const seq = [];
while (Date.now() - t0 < 7400) {
  const tl = await ev(page, () => window.__v2.ritual.timeline);
  const wax = await ev(page, () => { const c = document.querySelector('.rt-wax'); if (!c) return null; const b = c.getBoundingClientRect(); return b.width ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; });
  if (tl.wax && !tl.lifted && wax) { await page.screenshot({ path: path.join(HERE, `${D}_04_蜡印特写_${k}.jpg`), type: 'jpeg', quality: 92, clip: { x: wax.x - wax.w * 0.9, y: wax.y - wax.h * 1.7, width: wax.w * 2.8, height: wax.h * 3.2 } }); k++; }
  else if (tl.lifted && !tl.seal3d && seq.length < 40) { await shot(page, `05_落盒_${k}`); k++; }
  seq.push(Date.now() - t0);
  await sleep(110);
}
report.timeline = await ev(page, () => window.__v2.ritual.timeline);
await sleep(900);
await shot(page, '06_封好_自动弹卡');
report.after = await ev(page, () => ({ card: document.querySelector('#pz-card').classList.contains('on'), done: document.querySelector('#rt-done').classList.contains('on'), persona: window.__v2.persona && window.__v2.persona.state }));
await sleep(2500);
await shot(page, '07_封好_卡片_模型版');
await ev(page, () => window.__v2.persona.closeCard());
await sleep(800);
await shot(page, '08_收起卡片后_封好面板');
// 底座上的 3D 蜡封特写
const sp = await ev(page, () => window.__v2.ritual.sealScreen());
const cw = phone ? 120 : 220;
await page.screenshot({ path: path.join(HERE, `${D}_09_底座蜡封特写.jpg`), type: 'jpeg', quality: 92, clip: { x: Math.max(0, sp.x - cw / 2), y: Math.max(0, sp.y - cw / 2), width: cw, height: cw } });
report.errs = errs.slice(0, 10);
fs.writeFileSync(path.join(HERE, `report_${D}.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 1));
await browser.close();
