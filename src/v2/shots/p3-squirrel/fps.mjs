// 放歌中帧率 / 每帧 CPU：松鼠开、关交替量 3 轮（排除机器上别的负载造成的偶然）+ 松鼠 update 本身的耗时
//   node src/v2/shots/p3-squirrel/fps.mjs
import fs from 'node:fs';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
const browser = await launch(1440, 900);
const { page, errs } = await open(browser, BASE + '?capture', {});
await frames(page, 20); await sleep(3000);
await page.evaluate(() => window.__v2.autoWind());
await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 30000 });
await sleep(1500);
await page.evaluate(() => { const c = window.__v2.companion, u = c.update; window.__cu = { n: 0, ms: 0 }; c.update = (...a) => { const t = performance.now(); u(...a); window.__cu.ms += performance.now() - t; window.__cu.n++; }; });
const fps = () => page.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2500) requestAnimationFrame(f); else r(+(n * 1000 / (performance.now() - t0)).toFixed(1)); }; requestAnimationFrame(f); }));
const rounds = [];
for (let i = 0; i < 3; i++) {
  await page.evaluate(() => { window.__v2.companion.group.visible = true; window.__v2.resetPerf(); });
  const on = await fps(), cpuOn = await page.evaluate(() => window.__v2.stats().cpuRenderMs);
  await page.evaluate(() => { window.__v2.companion.group.visible = false; window.__v2.resetPerf(); });
  const off = await fps(), cpuOff = await page.evaluate(() => window.__v2.stats().cpuRenderMs);
  rounds.push({ on, off, cpuOn, cpuOff });
}
const upd = await page.evaluate(() => ({ frames: window.__cu.n, msPerFrame: +(window.__cu.ms / window.__cu.n).toFixed(4) }));
const out = { rounds, update: upd, errs: errs.slice(0, 5) };
fs.writeFileSync(new URL('fps_desk.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out));
await browser.close();
