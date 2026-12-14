// [sq3] 迭代用：默认机位 + 近景（3/4、正脸、侧面、背 3/4），冻住（不做小事）再拍。
//   node src/v2/shots/p3-squirrel3/look.mjs <tag> [--views -0.75,0,1.25,2.6] [--dist 4.2] [--act nibble --at 2300]
import { launch, open, frames, sleep, BASE, shot, closeCam } from './_lib.mjs';
const args = process.argv.slice(2);
const tag = args.find((a) => !a.startsWith('--')) || 'look';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const browser = await launch(1280, 960);
const { page, errs } = await open(browser, BASE + '?capture', { W: 1280, H: 960 });
await page.addStyleTag({ content: '#ui,#toast,#hint{display:none!important}' });
await frames(page, 20); await sleep(1200);
await page.evaluate(() => { const c = window.__v2.companion; c.doAct('glance'); });
await sleep(2200);
const info = await page.evaluate(() => { const v = window.__v2; return { progs: v.ctx.renderer.info.programs.length, screen: v.companion.screen() }; });
await shot(page, `_${tag}_default.jpg`);
const f = info.screen;
await shot(page, `_${tag}_defzoom.jpg`, { x: f.x - 110, y: f.y - 60, width: 220, height: 220 });
const act = opt('act', null);
if (act) {
  await closeCam(page, { rel: +opt('rel', -0.75), dist: +opt('dist', 4.2), pol: +opt('pol', 1.36), h: 1.05 });
  await page.evaluate((a) => window.__v2.companion.doAct(a), act);
  await sleep(+opt('at', 2000));
  await page.evaluate(() => { const c = window.__v2.companion; c._u = c.update; c.update = () => {}; });
  await frames(page, 3);
  await shot(page, `_${tag}_${act}.jpg`);
} else {
  await page.evaluate(() => { const c = window.__v2.companion; c._u = c.update; c.update = () => {}; });
  const views = opt('views', '-0.75,0,1.25,2.6').split(',').map(Number);
  for (const rel of views) {
    await closeCam(page, { rel, dist: +opt('dist', 4.2), pol: +opt('pol', 1.36), h: 1.05 });
    await frames(page, 30); await sleep(250);
    await shot(page, `_${tag}_v${rel}.jpg`);
  }
}
console.log(JSON.stringify({ ...info, errs: errs.slice(0, 8) }));
await browser.close();
