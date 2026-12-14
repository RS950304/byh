// 平时不拖住「歇着」：默认页（不碰）等 40 秒，看 pacer 歇没歇、最后一次被谁叫醒；--freeze 对照 = 冻住松鼠
//   node src/v2/shots/p3-squirrel/rest.mjs [--freeze]   （不带 ?capture：capture 模式下 pacer 不歇）
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
const freeze = process.argv.includes('--freeze');
const browser = await launch(1440, 900);
const { page, errs } = await open(browser, BASE, {});
await frames(page, 20);
if (freeze) await page.evaluate(() => { const c = window.__v2.companion; c.update = () => {}; });
await page.evaluate(() => { window.__acts = []; window.__why = []; setInterval(() => { const v = window.__v2, a = v.companion.act, p = v.perf.state; if (a && window.__acts[window.__acts.length - 1] !== a) window.__acts.push(a); if (window.__why[window.__why.length - 1] !== p.lastWhy) window.__why.push(p.lastWhy); }, 100); });
const samples = [];
for (let i = 0; i < 9; i++) { await sleep(5000); samples.push(await page.evaluate(() => { const p = window.__v2.perf.state; return { resting: p.resting, why: p.lastWhy, cue: window.__v2.companion.cue, act: window.__v2.companion.act }; })); }
const out = { freeze, samples, acts: await page.evaluate(() => window.__acts), whys: await page.evaluate(() => window.__why), errs: errs.slice(0, 5) };
console.log(JSON.stringify(out));
(await import('node:fs')).writeFileSync(new URL(`rest_${freeze ? 'freeze' : 'live'}.json`, import.meta.url), JSON.stringify(out, null, 1));
await browser.close();
