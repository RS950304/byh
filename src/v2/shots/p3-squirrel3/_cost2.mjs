import { launch, open, frames, sleep, BASE } from './_lib.mjs';
const browser = await launch(1440, 900);
const { page } = await open(browser, BASE + '?capture', { W: 1440, H: 900 });
await frames(page, 30); await sleep(2000);
const r = await page.evaluate(() => {
  const c = window.__v2.companion, sk = c.squirrel.skin;
  let t0 = performance.now();
  for (let i = 0; i < 1000; i++) { sk.Mprev.fill(NaN); sk.update(); }
  const full = (performance.now() - t0) / 1000;
  let pts = 0; sk.eachProbe(() => pts++);
  t0 = performance.now();
  for (let i = 0; i < 1000; i++) sk.eachProbe(() => {});
  const probe = (performance.now() - t0) / 1000;
  return { fullSkin: +full.toFixed(4), probePts: pts, probeMs: +probe.toFixed(4) };
});
console.log(JSON.stringify(r));
await browser.close();
