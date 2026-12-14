import { launch, open, frames, sleep, BASE } from './_lib.mjs';
const browser = await launch(1280, 960);
const { page } = await open(browser, BASE + '?capture', { W: 1280, H: 960 });
await frames(page, 30); await sleep(1500);
const r = await page.evaluate(() => {
  const v = window.__v2, R = v.ctx.renderer;
  return R.info.programs.filter((p) => /fox:1|d2st-depth/.test(p.cacheKey)).map((p) => p.cacheKey.split(',').slice(0, 60).map((s) => s.length > 40 ? s.slice(0, 40) + '…' : s).join(','));
});
console.log(r.join('\n\n'));
// who uses guest material
const who = await page.evaluate(() => { const out = []; window.__v2.ctx.scene.traverse((o) => { if (o.isMesh && o.material && o.material.customProgramCacheKey && /fox/.test(o.material.customProgramCacheKey())) out.push([o.name, o.parent && o.parent.name, o.visible, !!o.morphTargetInfluences]); }); return out; });
console.log(JSON.stringify(who));
await browser.close();
