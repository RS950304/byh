// [fixlight] 放一整首，页面里每帧量所有立件（含挂件）离玻璃的最小余量，记全程最小值（含过线一抖、放下轻弹、滋长）
import { openPage, buildBox, settle, sleep } from './lib.mjs';
import fs from 'node:fs';
const q = process.argv[2] || '';
const outJson = process.argv[3];
const { browser, page, errs } = await openPage({ query: q });
await buildBox(page); await settle(page, 1500);
await page.evaluate(async () => {
  const T = await import('/lab/terrain.js');
  const v = window.__v2, P = new v.camera.position.constructor();
  const min = window.__gapMin = {};
  let n = 0;
  const tick = () => {
    if (window.__gapStop) return;
    n++;
    for (const p of v.props) {
      if (p.dying || p.t < 1) continue;
      p.g.updateMatrixWorld(true);
      let g0 = Infinity;
      p.g.traverse((o) => {
        if (!o.visible || !o.geometry || !o.geometry.attributes.position || o.isSprite || o.isPoints) return;
        for (let q = o.parent; q; q = q.parent) if (!q.visible) return;
        const a = o.geometry.attributes.position, dr = o.geometry.drawRange, idx = o.geometry.index;
        const lim = idx && dr && Number.isFinite(dr.count) ? Math.min(idx.count, dr.start + dr.count) : a.count;
        const st = Math.max(1, Math.floor(lim / 2500));
        for (let k = (idx && dr && Number.isFinite(dr.count)) ? dr.start : 0; k < lim; k += st) {
          P.fromBufferAttribute(a, idx && dr && Number.isFinite(dr.count) ? idx.getX(k) : k).applyMatrix4(o.matrixWorld);
          const gap = T.RD - Math.hypot(P.x, P.y - T.BASE_TOP, P.z); if (gap < g0) g0 = gap;
        }
      });
      const key = p.id + ':' + p.type;
      if (!(key in min) || g0 < min[key]) min[key] = g0;
    }
    window.__gapN = n;
    setTimeout(tick, 30);
  };
  tick();
  window.__lap = -1; v.bus.on('song:lap', (m) => { window.__lap = m.lap; }); v.autoWind();
});
const t0 = Date.now();
while (Date.now() - t0 < 130000) { await sleep(2000); const st = await page.evaluate(() => window.__v2.music && window.__v2.music.state); if (st === 'idle' && Date.now() - t0 > 15000) break; }
const r = await page.evaluate(() => { window.__gapStop = true; return { n: window.__gapN, min: window.__gapMin }; });
const arr = Object.entries(r.min).map(([k, g]) => [k, +g.toFixed(3)]).sort((a, b) => a[1] - b[1]);
console.log(q || 'default', 'samples', r.n, 'lowest', JSON.stringify(arr.slice(0, 8)));
if (outJson) fs.writeFileSync(outJson, JSON.stringify({ q, samples: r.n, min: Object.fromEntries(arr) }, null, 1));
console.log('errs', errs);
await browser.close();
