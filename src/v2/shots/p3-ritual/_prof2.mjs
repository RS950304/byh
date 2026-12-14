import { launch, open, frames, sleep, BASE } from './_lib.mjs';
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const browser = await launch(W, H);
const { page } = await open(browser, BASE, { phone, W, H });
await frames(page, 20); await sleep(3000);
if (process.argv.includes('--lamp')) {
  await page.click('[data-tool="lamp"]');
  const spot = await page.evaluate(() => { const v = window.__v2; for (let y = innerHeight * 0.3; y < innerHeight * 0.75; y += 6) for (let x = innerWidth * 0.15; x < innerWidth * 0.85; x += 6) { const h = v.hitTest(x, y); if (h.ground && h.prop == null && !h.key) return { x, y }; } return null; });
  if (phone) await page.touchscreen.tap(spot.x, spot.y); else await page.mouse.click(spot.x, spot.y);
  await sleep(1500); await page.click('[data-tool="look"]');
}
await page.click('[data-act="seal"]'); await sleep(800);
const r = await page.evaluate(async () => {
  const tx = document.querySelector('.rt-sheet textarea'); tx.value = '圣诞快乐'; tx.dispatchEvent(new Event('input'));
  await new Promise((r) => requestAnimationFrame(r));
  const v = window.__v2, out = {};
  const T = (k, f) => { const t = performance.now(); const x = f(); out[k] = +(performance.now() - t).toFixed(1); return x; };
  T('encode', () => v.encode()); T('mint', () => v.encode(true));
  const t0 = performance.now();
  document.querySelector('#rt-write .rt-btn.main').click();
  out.syncClick = +(performance.now() - t0).toFixed(1);
  const fr = []; let last = performance.now(); const base = t0;
  await new Promise((res) => { let n = 0; const f = () => { const t = performance.now(); fr.push([Math.round(last - base), Math.round(t - last)]); last = t; if (++n < 40) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  out.frames = fr.filter((x) => x[1] > 30); out.marks = performance.getEntriesByType('mark').filter((m) => m.name.startsWith('rt-')).map((m) => [m.name, Math.round(m.startTime - base)]);
  return out;
});
console.log(JSON.stringify(r));
await browser.close();
