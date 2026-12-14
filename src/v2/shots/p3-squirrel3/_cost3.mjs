import { launch, open, frames, sleep, BASE } from './_lib.mjs';
const browser = await launch(1440, 900);
const { page } = await open(browser, BASE + '?capture', { W: 1440, H: 900 });
await frames(page, 30); await sleep(2000);
const r = await page.evaluate(() => {
  const c = window.__v2.companion, sk = c.squirrel.skin;
  let t0 = performance.now();
  for (let i = 0; i < 2000; i++) sk._tailBones();
  const tb = (performance.now() - t0) / 2000;
  t0 = performance.now();
  for (let i = 0; i < 2000; i++) sk.root.updateMatrixWorld(true);
  const umw = (performance.now() - t0) / 2000;
  const sizes = sk.groups.map((g) => g.idx.length).sort((a, b) => b - a);
  return { tailBones: +tb.toFixed(4), updMW: +umw.toFixed(4), groups: sk.groups.length, biggest: sizes.slice(0, 5) };
});
console.log(JSON.stringify(r));
await browser.close();
