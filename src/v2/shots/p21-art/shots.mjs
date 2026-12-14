// [art·12-08] 背景与材质方向：现状取证（只读，不改盒子以外的任何东西）。
//   node src/v2/shots/p21-art/shots.mjs [--phone] [--part=T,G,R]   需要 dev 服务（5210）
//   T 五个主题的默认机位（看背景）
//   G 做礼物：编辑态 → 听完守盒人来串门 → 写信页 → 封存（蜡滴进罩子）→ 送礼成功 → 明信片
//   R 收礼：首屏信封 + 封蜡 → 拆开读信 → 听完守盒人出来 → 守盒人卡正面 / 背面
//   产出：docs/背景与材质方向/now/<dev>_*.jpg + report_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const OUT = path.join(ROOT, 'docs/背景与材质方向/now');
fs.mkdirSync(OUT, { recursive: true });
const phone = process.argv.includes('--phone');
const parts = (process.argv.find((a) => a.startsWith('--part=')) || '--part=T,G,R').slice(7).split(',');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const ev = (page, fn, a) => page.evaluate(fn, a);
const repPath = path.join(OUT, `report_${D}.json`);
const report = fs.existsSync(repPath) ? JSON.parse(fs.readFileSync(repPath, 'utf8')) : {};
const save = () => fs.writeFileSync(repPath, JSON.stringify(report, null, 1));
const shot = (page, n) => page.screenshot({ path: path.join(OUT, `${D}_${n}.jpg`), type: 'jpeg', quality: 88 });
const closeWelcome = (page) => ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
const LETTER = { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。', from: '阿树' };
const fill = (page, L) => ev(page, (L) => { const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea'); const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }; put(to, L.to); put(tx, L.text); put(fr, L.from); tx.blur(); }, L);
// 守盒人要「和起步盒不一样」才出：照 p18-guard 的做法，在示范盒上加三盏灯 + 一位住客
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box; delete demo.codecV;
const PP = (kind, step, rq) => ({ kind, step, rq, yaw: 0 });
const WARM = encodeBox3({ ...demo, persona: null, props: [...demo.props, PP('lamp', 5, 110), PP('lamp', 13, 100), PP('lamp', 21, 120), PP('guest', 5, 118)] });
const browser = await launch(W, H);

if (parts.includes('T')) {
  const { page } = await open(browser, BASE + '?capture', { phone, W, H });
  await closeWelcome(page);
  for (const P of PRESETS) {
    await ev(page, (c) => window.__v2.applyCode(c), P.code);
    await sleep(2600); await ev(page, () => window.__v2.resetView()); await ev(page, () => window.__v2.settle && window.__v2.settle()); await sleep(2600);
    await shot(page, `T_${P.id}`);
  }
  await page.close();
}

// C 干净帧（界面藏掉，给示意图当底）
if (parts.includes('C')) {
  const { page } = await open(browser, BASE + '?capture', { phone, W, H });
  await closeWelcome(page);
  await ev(page, () => { const s = document.createElement('style'); s.textContent = '#ui, .dock, #hint, #toast, .pz-tag, #pz-tag, [id^="onb"], .onb, .help, #help { display: none !important; }'; document.head.appendChild(s); });
  for (const id of ['hearth', 'lake']) {
    await ev(page, (c) => window.__v2.applyCode(c), PRESETS.find((p) => p.id === id).code);
    await sleep(2600); await ev(page, () => window.__v2.resetView()); await sleep(2600);
    await shot(page, `C_${id}_干净`);
  }
  await page.close();
}

let code = report.code || null;
if (parts.includes('G')) {
  const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
  await closeWelcome(page);
  await ev(page, (c) => window.__v2.applyCode(c), WARM);
  await sleep(2500); await ev(page, () => window.__v2.resetView()); await sleep(1800);
  await shot(page, 'G1_做礼物_编辑');
  await ev(page, () => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.persona.capture(); v.bus.emit('song:over', { why: 'end' }); });
  await sleep(3000);
  report.visitor = await ev(page, () => window.__v2.persona.visitor);
  await shot(page, 'G2_守盒人来串门');
  await ev(page, () => document.querySelector('[data-act="seal"]').click()); await sleep(3000);
  await fill(page, LETTER); await sleep(1200);
  await shot(page, 'G3_写信页');
  await ev(page, () => document.querySelector('#rt-write .rt-btn.main').click());
  for (const [ms, n] of [[400, 'G4_封存_1'], [900, 'G4_封存_2'], [1400, 'G4_封存_3']]) { await sleep(ms); await shot(page, n); }
  await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 40000 });
  await sleep(2500);
  await shot(page, 'G5_送礼成功');
  code = report.code = await ev(page, () => window.__v2.ritual.sealed.code);
  try {
    await page.click('#rt-done .rt-pcb');
    await page.waitForFunction(() => document.querySelector('#pc-card.on img'), { timeout: 20000 });
    await sleep(900);
    await shot(page, 'G6_明信片面板');
    const b64 = await ev(page, async () => {
      const im = document.querySelector('#pc-card img');
      const buf = new Uint8Array(await (await fetch(im.src)).arrayBuffer());
      let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    });
    fs.writeFileSync(path.join(OUT, `${D}_G7_明信片原图.jpg`), Buffer.from(b64, 'base64'));
  } catch (e) { report.postcardErr = String(e).slice(0, 200); }
  report.errsMake = errs.filter((e) => !/wish/.test(e)).slice(0, 8);
  save();
  await page.close();
}

if (parts.includes('R') && code) {
  const { page, errs } = await open(browser, `${BASE}?capture#${code}`, { phone, W, H });
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 }); await sleep(2500);
  await shot(page, 'R1_收礼首屏');
  await ev(page, () => window.__v2.ritual.unseal());
  await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 }); await sleep(1600);
  await shot(page, 'R2_读信');
  await ev(page, () => window.__v2.ritual.putAway()); await sleep(1600);
  await ev(page, () => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.bus.emit('song:over', { why: 'end' }); });
  await sleep(3200);
  const vis = await ev(page, () => window.__v2.persona.visitor);
  report.guard = vis;
  await shot(page, 'R3_守盒人出来');
  if (vis && vis.rect) {
    const r = vis.rect;
    if (phone) await page.touchscreen.tap((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2); else await page.mouse.click((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
    await sleep(5500); await shot(page, 'R4_守盒人卡正面');
    await ev(page, () => window.__v2.persona.turn(true)); await sleep(1400); await shot(page, 'R5_守盒人卡背面');
  }
  report.errsRecv = errs.filter((e) => !/wish/.test(e)).slice(0, 8);
  save();
  await page.close();
}
await browser.close();
console.log('done', D, JSON.stringify({ errsMake: report.errsMake, errsRecv: report.errsRecv, postcardErr: report.postcardErr }));
