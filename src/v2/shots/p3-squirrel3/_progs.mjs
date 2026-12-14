// [sq3] 探针：列出页面上的着色程序（cacheKey 摘要），以及松鼠网格用到的
import { launch, open, frames, sleep, BASE } from './_lib.mjs';
const browser = await launch(1280, 960);
const { page, errs } = await open(browser, BASE + '?capture' + (process.argv[2] || ''), { W: 1280, H: 960 });
await frames(page, 30); await sleep(1500);
const r = await page.evaluate(() => {
  const v = window.__v2, R = v.ctx.renderer;
  const progs = R.info.programs.map((p) => (p.cacheKey || '').split(',').filter((s) => /prop-|d2st|fox|depth/.test(s)).join(' ') || p.name);
  let calls = R.info.render.calls;
  return { n: R.info.programs.length, calls, progs: progs.filter((s) => /prop-|d2st|fox|depth/i.test(s)) };
});
console.log(JSON.stringify(r, null, 1), JSON.stringify(errs.slice(0, 5)));
await browser.close();
