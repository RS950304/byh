// [cam·F3] 着色器程序数对照：收礼页同一首歌，运镜开 / 关（开头就把镜头交还给用户），比唱完后多出来哪些程序
//   node src/v2/shots/p21-camera/progs.mjs [--phone]
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const BASE = 'http://127.0.0.1:5210/v2.html';
const ev = (page, fn, a) => page.evaluate(fn, a);
const browser = await launch(W, H);
let code;
{ const { page } = await open(browser, BASE + '?capture', { phone, W, H });
  await ev(page, (c) => window.__v2.applyCode(c), (PRESETS.find((p) => p.id === 'pine') || PRESETS[0]).code); await sleep(1500);
  code = await ev(page, () => { const v = window.__v2; v.setLetter({ to: '小满', text: '圣诞快乐', from: '阿树' }); v.setFace(9); return v.encode(true); }); await page.close(); }
const names = (page) => ev(page, () => window.__v2.ctx.renderer.info.programs.map((p) => p.name + '|' + String(p.cacheKey)));
const out = {};
for (const cam of [false, true]) {
  const { page } = await open(browser, `${BASE}?capture#${code}`, { phone, W, H });
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 }); await sleep(1200);
  await ev(page, () => window.__v2.ritual.unseal()); await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 }); await sleep(400);
  await ev(page, () => window.__v2.ritual.putAway()); await sleep(1800);
  const a = await names(page);
  await ev(page, (cam) => { window.__v2.autoWind(); if (!cam) setTimeout(() => window.__v2.camDir.touch('orbit'), 2500); }, cam);
  const shots = process.argv.includes('--shots');   // 和 recv.mjs 一样边唱边截图（看程序数的变化是不是截图带来的）
  const t0 = Date.now();
  while (Date.now() - t0 < 200000) { await sleep(2000); if (shots) await page.screenshot({ type: 'jpeg', quality: 60 }); if (await ev(page, () => window.__v2.music && window.__v2.music.state === 'idle' && window.__v2.camDir.recv == null)) break; }
  await sleep(4000);
  const b = await names(page);
  out[cam ? 'cam' : 'nocam'] = { before: a.length, after: b.length, added: b.filter((x) => !a.includes(x)).map((x) => x.slice(0, 160)) };
  await page.close();
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
