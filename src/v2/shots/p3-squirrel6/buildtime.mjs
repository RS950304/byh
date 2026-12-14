// [sq4] 建模的主线程耗时：页面里直接 import 松鼠模块，各建 5 次（第三版 / 第四版，电脑档 / 手机档）取中位；另量 bin 解析
import { launch, open, frames, sleep, BASE, writeJSON } from './_lib.mjs';
const browser = await launch(1280, 800);
const { page } = await open(browser, BASE + '?capture', { W: 1280, H: 800 });
await frames(page, 10); await sleep(1500);
const r = await page.evaluate(async () => {
  const sq = await import('/src/v2/companion/squirrel.js'), sc = await import('/src/v2/companion/sculpt.js');
  const buf = await (await fetch('companion/squirrel-n4d.bin')).arrayBuffer();
  const med = (f) => { const t = []; for (let i = 0; i < 5; i++) { const t0 = performance.now(); f(); t.push(performance.now() - t0); } t.sort((a, b) => a - b); return +t[2].toFixed(1); };
  const d = sc.parseN4D(buf);
  return { bytes: buf.byteLength, parseMs: med(() => sc.parseN4D(buf)), prepHeadMs: med(() => sc.prepHead(d.head)),
    v3Desk: med(() => sq.buildSquirrel({ low: false })), v4Desk: med(() => sq.buildSquirrel({ low: false, n4d: d })),
    v3Phone: med(() => sq.buildSquirrel({ low: true })), v4Phone: med(() => sq.buildSquirrel({ low: true, n4d: d })) };
});
console.log(JSON.stringify(r)); writeJSON('buildtime.json', r);
await browser.close();
