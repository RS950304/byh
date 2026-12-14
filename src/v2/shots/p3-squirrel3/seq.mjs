// [sq3] 迭代用：做一件小事 / 演一段，按固定的模拟时间步逐帧截图（页面的 update 由我们按 dt 推进，画面和步长无关）
//   node src/v2/shots/p3-squirrel3/seq.mjs <tag> <act|cue:name> [--n 16] [--dt 0.05] [--rel 1.3] [--dist 5.5] [--t0 0]
import { launch, open, frames, sleep, BASE, shot, closeCam } from './_lib.mjs';
const args = process.argv.slice(2);
const tag = args[0], what = args[1];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const browser = await launch(1280, 960);
const { page, errs } = await open(browser, BASE + '?capture', { W: 1280, H: 960 });
await page.addStyleTag({ content: '#ui,#toast,#hint{display:none!important}' });
await frames(page, 20); await sleep(1000);
await page.evaluate(() => { const c = window.__v2.companion; c.doAct('glance'); });
await sleep(2100);
// 接管：update 不再由壳推进；我们手动推
await page.evaluate(() => { const c = window.__v2.companion; c._u = c.update; c.update = () => {}; window.__step = (dt) => c._u(dt, 0, 0); });
await closeCam(page, { rel: +opt('rel', 1.3), dist: +opt('dist', 5.5), pol: +opt('pol', 1.38), h: +opt('h', 0.9), follow: true });
await frames(page, 20);
await page.evaluate((w) => { const c = window.__v2.companion; if (w.startsWith('cue:')) c.play(w.slice(4)); else c.doAct(w); }, what);
const n = +opt('n', 16), dt = +opt('dt', 0.05), t0 = +opt('t0', 0);
const sub = 1 / 120;
await page.evaluate((o) => { for (let t = 0; t < o.t0; t += o.sub) window.__step(o.sub); }, { t0, sub });
const log = [];
for (let k = 0; k < n; k++) {
  await frames(page, 2);
  await shot(page, `_${tag}_${String(k).padStart(2, '0')}.jpg`);
  log.push(await page.evaluate(() => window.__v2.companion.hop));
  await page.evaluate((o) => { for (let t = 0; t < o.dt - 1e-6; t += o.sub) window.__step(o.sub); }, { dt, sub });
}
console.log(JSON.stringify({ log: log.map((h) => [h.lift, h.sq]), errs: errs.slice(0, 5) }));
await browser.close();
