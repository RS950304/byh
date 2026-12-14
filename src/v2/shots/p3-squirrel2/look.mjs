// [sq2] 迭代用：近景几张（3/4 坐、正脸、侧面、背 3/4、平时一件小事）+ 默认机位一张
//   node src/v2/shots/p3-squirrel2/look.mjs <tag> [--act nibble] [--rel -0.6]
import { launch, open, frames, sleep, BASE, shot, closeCam } from './_lib.mjs';
const args = process.argv.slice(2);
const tag = args.find((a) => !a.startsWith('--')) || 'look';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const browser = await launch(1280, 960);
const { page, errs } = await open(browser, BASE + '?capture', { W: 1280, H: 960 });
await page.addStyleTag({ content: '#ui,#toast,#hint{display:none!important}' });
await frames(page, 20); await sleep(1500);
await shot(page, `_${tag}_default.jpg`);
const views = opt('views', '-0.75,0,1.25,2.6').split(',').map(Number);
for (const rel of views) {
  await closeCam(page, { rel, dist: +opt('dist', 5.2), pol: +opt('pol', 1.32) });
  await frames(page, 30); await sleep(300);
  await shot(page, `_${tag}_v${rel}.jpg`);
}
const act = opt('act', null);
if (act) {
  await closeCam(page, { rel: +opt('rel', -0.75), dist: 5.2, pol: 1.32 });
  await page.evaluate((a) => window.__v2.companion.doAct(a), act);
  for (let i = 0; i < 6; i++) { await sleep(+opt('gap', 450)); await shot(page, `_${tag}_${act}_${i}.jpg`); }
}
console.log(JSON.stringify({ errs: errs.slice(0, 5) }));
await browser.close();
