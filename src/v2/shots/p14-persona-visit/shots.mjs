// [persona·visit 12-07] 人格出场走查：一首放完（总线模拟）→ 雪聚成小镇居民站到桌上 → 小签挂头上 → 点它 → 卡从它身上飞出来，
//   正面分段揭晓（剪影 → 上色 → 名字 → 印章 → 翻过来）→ 翻面 → 收起 → 改盒子居民化雪走掉。
//   node src/v2/shots/p14-persona-visit/shots.mjs [--phone] [--box=warm|snow]   产出：本目录 <dev>_*.jpg + report_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep } from '../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const phone = process.argv.includes('--phone');
const which = (process.argv.find((a) => a.startsWith('--box=')) || '--box=warm').slice(6);
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = (phone ? 'phone' : 'desk') + '_' + which;
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box; delete demo.codecV;
const P = (kind, step, rq) => ({ kind, step, rq, yaw: 0 });
const BOXES = {
  warm: encodeBox3({ ...demo, persona: null, props: [...demo.props, P('lamp', 5, 110), P('lamp', 13, 100), P('lamp', 21, 120), P('guest', 5, 118)] }),
  snow: encodeBox3({ ...demo, persona: null, look: { ...demo.look, bg: 1 }, props: Array.from({ length: 8 }, (_, i) => P(i % 2 ? 'star' : 'snowman', i * 4, 140)) }),
};
const ev = (page, fn, a) => page.evaluate(fn, a);
const report = { phone, box: which, checks: {} };
const ok = (k, v, extra) => { report.checks[k] = { pass: !!v, extra }; if (!v) console.log('FAIL', k, JSON.stringify(extra || '').slice(0, 300)); };
const browser = await launch(W, H);
const { page, errs } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture', { phone, W, H });
await ev(page, () => { const v = window.__v2; if (v.welcome && v.welcome.close) v.welcome.close(); });
await ev(page, (c) => window.__v2.applyCode(c), BOXES[which]);
await frames(page, 20); await sleep(1800);
const prog0 = await ev(page, () => window.__v2.ctx.renderer.info.programs.length);
const shot = (n) => page.screenshot({ path: path.join(HERE, `${D}_${n}.jpg`), type: 'jpeg', quality: 86 });
// 一首放完（总线模拟：拧满 4 圈，放到第 3 圈截图，放完）
await ev(page, () => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.persona.capture(); v.bus.emit('song:over', { why: 'end' }); });
for (const [ms, n] of [[350, '01_雪聚'], [700, '02_长出来'], [900, '03_站稳']]) { await sleep(ms); await shot(n); }
await sleep(900);
const vis = await ev(page, () => window.__v2.persona.visitor);
ok('V1 居民来了、站稳', vis && vis.ready && vis.code, vis);
ok('V2 在画面里', vis && vis.rect && vis.rect.x0 > 0 && vis.rect.x1 < W && vis.rect.y0 > 0 && vis.rect.y1 < H, vis && vis.rect);
const tag = await ev(page, () => { const t = document.querySelector('#pz-tag'); const r = t.getBoundingClientRect(); return { on: t.classList.contains('on'), visit: t.classList.contains('visit'), text: t.textContent, r: [r.left, r.top, r.right, r.bottom] }; });
ok('V3 小签挂在它头上', tag.on && tag.visit && tag.text === '这只盒子像你', tag);
await shot('04_小签');
// 点它 → 卡飞出来、揭晓
const r = vis.rect;
if (phone) await page.touchscreen.tap((r.x0 + r.x1) / 2, (r.y0 + r.y1) * 0.5); else await page.mouse.click((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
for (const [ms, n] of [[250, '05_飞出来'], [700, '06_剪影'], [900, '07_上色'], [1300, '08_名字'], [1500, '09_印章']]) { await sleep(ms); await shot(n); }
await sleep(1200);
const st = await ev(page, () => window.__v2.persona.state);
ok('C1 卡开着、揭晓演完', st.open && !st.revealing, st);
await shot('10_正面');
await ev(page, () => window.__v2.persona.turn(true)); await sleep(500); await shot('11_翻面中'); await sleep(700); await shot('12_背面');
let model = true;
try { await page.waitForFunction(() => window.__v2.persona.state.source === 'model', { timeout: 12000, polling: 200 }); await sleep(1200); } catch (e) { model = false; }
report.model = model; await shot('13_背面_模型句');
const exp = await ev(page, () => window.__v2.persona.exportUrl);
ok('C2 导出图在', !!exp);
if (exp) { const b64 = await ev(page, async (u) => { const b = await (await fetch(u)).blob(); return await new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result.split(',')[1]); f.readAsDataURL(b); }); }, exp); fs.writeFileSync(path.join(HERE, `${D}_card_export.png`), Buffer.from(b64, 'base64')); }
await ev(page, () => window.__v2.persona.turn(false)); await sleep(1100);
await ev(page, () => window.__v2.persona.closeCard()); await sleep(700);
const tag2 = await ev(page, () => document.querySelector('#pz-tag').classList.contains('on'));
ok('C3 收起后小签回到它头上', tag2);
await shot('14_收起');
// 再打开：不再从剪影演
await ev(page, () => window.__v2.persona.openCard()); await sleep(300);
const st2 = await ev(page, () => window.__v2.persona.state);
ok('C4 再打开不重演', st2.open && !st2.revealing, st2);
await ev(page, () => window.__v2.persona.closeCard()); await sleep(500);
// 改盒子：化雪走掉
await ev(page, () => { const v = window.__v2; v.bus.emit('edit:begin', { source: 'brush' }); v.bus.emit('edit:end', {}); });
await sleep(250); await shot('15_化雪'); await sleep(700);
const vis2 = await ev(page, () => window.__v2.persona.visitor);
ok('V4 改盒子后走了', vis2 && !vis2.on, vis2);
const prog1 = await ev(page, () => window.__v2.ctx.renderer.info.programs.length);
report.programs = [prog0, prog1];
ok('E 无报错', errs.filter((e) => !/favicon/.test(e)).length === 0, errs);
fs.writeFileSync(path.join(HERE, `report_${D}.json`), JSON.stringify(report, null, 1));
console.log(D, 'checks', Object.keys(report.checks).length, 'fail', Object.values(report.checks).filter((c) => !c.pass).length, 'programs', report.programs, 'model', model);
await browser.close();
