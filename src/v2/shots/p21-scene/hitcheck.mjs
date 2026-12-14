// [scene·r2] 罩子 / 底座拾取改解析判定（lab/dome.js hitCase）的核对：屏幕上铺一张网格，逐点比「旧法：对罩子 + 底座网格 raycast」和「新法」
//   是否同一结论（点在玻璃上 / 不在）；再量 hitTest 每次多少毫秒。
//   node src/v2/shots/p21-scene/hitcheck.mjs [--phone]   → docs/第二批/场景/hitcheck_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../../docs/第二批/场景');
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const browser = await launch(W, H);
const { page } = await open(browser, 'http://127.0.0.1:5210/v2.html?ff=-welcome,-hint60', { phone, W, H });
await sleep(3000);
const rep = await page.evaluate(() => {
  const v = window.__v2, T = v.ctx.THREE, rc = new T.Raycaster(), [dome, base] = v.boxFrame().objects;
  const old = (x, y) => {
    rc.setFromCamera(new T.Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), v.camera);
    const h = rc.intersectObjects([dome, base], true)[0];
    if (!h) return null;
    let o = h.object; while (o && o !== dome && o !== base) o = o.parent;
    return o === dome ? h.point : null;
  };
  let n = 0, agree = 0; const diff = [];
  for (let y = 10; y < innerHeight - 10; y += innerHeight / 40) for (let x = 10; x < innerWidth - 10; x += innerWidth / 40) {
    const a = old(x, y), b = v.hitTest(x, y).dome;
    n++;
    if (!!a === !!b) agree++; else if (diff.length < 12) diff.push([Math.round(x), Math.round(y), !!a, !!b]);
  }
  let t = performance.now(); for (let i = 0; i < 20; i++) v.hitTest(innerWidth / 2, innerHeight * 0.66); const hit = (performance.now() - t) / 20;
  t = performance.now(); for (let i = 0; i < 20; i++) old(innerWidth / 2, innerHeight * 0.3); const oldMs = (performance.now() - t) / 20;
  return { n, agree, rate: +(agree / n).toFixed(4), diff, hitMs: +hit.toFixed(2), oldDomeMs: +oldMs.toFixed(2) };
});
console.log(D, JSON.stringify(rep));
fs.writeFileSync(path.join(OUT, `hitcheck_${D}.json`), JSON.stringify(rep, null, 1));
await browser.close();
