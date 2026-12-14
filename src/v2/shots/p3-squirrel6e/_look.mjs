// [sq4] 迭代用：默认机位 + 近景若干角度，冻住再拍。node src/v2/shots/p3-squirrel4/_look.mjs <tag> [--sq3] [--views -0.75,0] [--dist 4.2]
import { launch, open, frames, sleep, BASE, shot, closeCam } from './_lib.mjs';
const args = process.argv.slice(2);
const tag = args.find((a) => !a.startsWith('--')) || 'look';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const browser = await launch(1280, 960);
const { page, errs } = await open(browser, BASE + '?capture' + (args.includes('--sq3') ? '&sq=3' : ''), { W: 1280, H: 960 });
await page.addStyleTag({ content: '#ui,#toast,#hint{display:none!important}' });
await frames(page, 20); await sleep(1200);
await page.evaluate(() => { const c = window.__v2.companion; c.doAct('glance'); });
await sleep(2200);
const info = await page.evaluate(() => { const v = window.__v2; return { progs: v.ctx.renderer.info.programs.length, screen: v.companion.screen(), sculpt: v.companion.squirrel.sculpt, boot: window.__boot.marks }; });
await page.evaluate(() => { const c = window.__v2.companion; c._u = c.update; c.update = () => {}; });
await frames(page, 3);
await shot(page, `_${tag}_default.jpg`);
const f = info.screen;
await page.screenshot({ path: new URL(`./_${tag}_defzoom.png`, import.meta.url).pathname.slice(1), clip: { x: f.x - 90, y: f.y - 50, width: 180, height: 180, scale: 3 } });
const views = opt('views', '-0.75,0,1.25').split(',').map(Number);
for (const rel of views) {
  await closeCam(page, { rel, dist: +opt('dist', 4.2), pol: +opt('pol', 1.36), h: +opt('h', 1.05) });
  await frames(page, 30); await sleep(250);
  await shot(page, `_${tag}_v${rel}.jpg`);
}
console.log(JSON.stringify({ ...info, errs: errs.slice(0, 8) }));
await browser.close();
