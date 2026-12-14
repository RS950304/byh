// 收礼唱完时全景距离探针：开唱时 / 唱完那一刻 / 唱完 1.5s 后，比较相机距离和 fitWide
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const BASE = 'http://127.0.0.1:5210/v2.html';
const ev = (page, fn, a) => page.evaluate(fn, a);
const browser = await launch(W, H);
let code;
{ const { page } = await open(browser, BASE + '?capture', { phone, W, H });
  await ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
  await ev(page, (c) => window.__v2.applyCode(c), (PRESETS.find((p) => p.id === 'pine') || PRESETS[0]).code);
  await sleep(1500);
  code = await ev(page, () => { const v = window.__v2; v.setLetter({ to: '小满', text: '圣诞快乐！', from: '阿树' }); v.setFace(9); return v.encode(true); });
  await page.close(); }
const { page } = await open(browser, `${BASE}?capture#${code}`, { phone, W, H });
await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 }); await sleep(1200);
await ev(page, () => window.__v2.ritual.unseal());
await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 }); await sleep(400);
await ev(page, () => window.__v2.ritual.putAway()); await sleep(1800);
await ev(page, () => { const v = window.__v2; window.__log = [];
  const snap = (tag) => { const p = v.camRig.fitWide(v.cam.az, v.cam.pol); window.__log.push({ tag, t: +performance.now().toFixed(0), dist: +v.cam.dist.toFixed(1), fit: +p.dist.toFixed(1), body: document.body.className }); };
  window.__snap = snap; snap('before');
  v.bus.on('song:start', () => { snap('start'); setTimeout(() => snap('start+1.5'), 1500); });
  v.bus.on('song:over', () => { snap('over'); for (const ms of [300, 700, 1500, 3000, 5000]) setTimeout(() => snap('over+' + ms), ms); });
  v.autoWind(); });
for (let i = 0; i < 300; i++) { await sleep(500); const n = await ev(page, () => window.__log.filter((x) => x.tag === 'over+5000').length); if (n) break; }
console.log(JSON.stringify(await ev(page, () => window.__log), null, 0).replace(/\},\{/g, '},\n{'));
await browser.close();
