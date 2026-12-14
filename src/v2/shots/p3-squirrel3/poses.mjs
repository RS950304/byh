// [sq3] 姿态表：一个会话里依次做 小事 / 演一段，按模拟时间推到指定时刻再拍（update 由我们按固定步长推进）
//   node src/v2/shots/p3-squirrel3/poses.mjs <tag> [--rel 0.75] [--dist 5.2]
import { launch, open, frames, sleep, BASE, shot, closeCam } from './_lib.mjs';
const args = process.argv.slice(2);
const tag = args[0] || 'p';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const LIST = (opt('list', 'sit:glance:1.6,nibble:nibble:2.4,hop:hop:0.68,proud:look:2.7,curl:curl:2.6,bow:cue:bow:0.95,wash:wash:1.3,scratch:scratch:1.0,greet:cue:greet:0.9')).split(',').map((s) => s.split(':'));
const browser = await launch(1280, 960);
const { page, errs } = await open(browser, BASE + '?capture', { W: 1280, H: 960 });
await page.addStyleTag({ content: '#ui,#toast,#hint{display:none!important}' });
await frames(page, 20); await sleep(1000);
await page.evaluate(() => { const c = window.__v2.companion; c._u = c.update; c.update = () => {}; window.__step = (dt) => c._u(dt, 0, 0); window.__run = (s) => { for (let t = 0; t < s; t += 1 / 120) window.__step(1 / 120); }; });
const out = [];
for (const it of LIST) {
  const name = it[0], cue = it[1] === 'cue', what = cue ? it[2] : it[1], at = +(cue ? it[3] : it[2]);
  await page.evaluate(() => { window.__run(3.5); });   // 回到平时
  await page.evaluate((o) => { const c = window.__v2.companion; if (o.cue) c.play(o.what); else c.doAct(o.what); window.__run(o.at); }, { cue, what, at });
  await closeCam(page, { rel: +opt('rel', 0.75), dist: +opt('dist', 5.2), pol: +opt('pol', 1.36), h: +opt('h', 1.0) });
  await frames(page, 3);
  await shot(page, `_${tag}_${name}.jpg`);
  out.push({ name, hop: await page.evaluate(() => window.__v2.companion.hop) });
}
console.log(JSON.stringify({ out: out.map((o) => [o.name, o.hop.lift]), errs: errs.slice(0, 5) }));
await browser.close();
