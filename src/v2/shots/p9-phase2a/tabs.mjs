// [fb·p2a] 六页签在 1440 / 1100 / 390 / 360 宽：只有选中的带剪影；≤ 370 横滑 + 右缘渐隐。node tabs.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE, writeJSON } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const out = {};
for (const [W, H, phone, tag] of [[1440, 900, false, 'desk1440'], [1100, 800, false, 'desk1100'], [390, 844, true, 'phone390'], [360, 780, true, 'phone360']]) {
  const b = await launch(W, H);
  const { page, errs } = await open(b, BASE + '?capture', { phone, W, H });
  await frames(page, 20); await sleep(1500);
  const clip = phone ? { x: 0, y: H - 260, width: W, height: 260 } : { x: 0, y: H - 190, width: W, height: 190 };
  const m = [];
  for (const cat of ['surface', 'look', 'bg']) {
    await page.evaluate((c) => window.__v2.dock.setCat(c), cat);
    await frames(page, 6); await sleep(300);
    m.push(await page.evaluate(() => {
      const box = document.querySelector('#ui .tabs'), r = box.getBoundingClientRect(), ui = document.getElementById('ui').getBoundingClientRect();
      const tabs = [...box.querySelectorAll('.tab')].map((t) => { const q = t.getBoundingClientRect(); return { cat: t.dataset.cat, x0: Math.round(q.left), x1: Math.round(q.right), sil: getComputedStyle(t.querySelector('.sil')).display !== 'none', wrap: t.querySelector('b').getBoundingClientRect().height > 24 }; });
      return { cat: box.querySelector('.tab.on').dataset.cat, boxW: Math.round(r.width), scrollW: box.scrollWidth, ovf: box.classList.contains('ovf'), uiX: [Math.round(ui.left), Math.round(ui.right)], tabs, cats: Math.round(document.querySelector('.pnl-cats').getBoundingClientRect().width), pageOverflow: document.documentElement.scrollWidth > innerWidth };
    }));
    await page.screenshot({ path: path.join(HERE, `tabs_${tag}_${cat}.jpg`), type: 'jpeg', quality: 86, clip });
  }
  out[tag] = { m, errs: errs.slice(0, 4) };
  await b.close();
}
writeJSON('../p9-phase2a/tabs_report.json', out);
for (const [k, v] of Object.entries(out)) for (const x of v.m) console.log(k, x.cat, 'box', x.boxW, 'scroll', x.scrollW, 'ovf', x.ovf, 'cats', x.cats, 'ui', x.uiX.join('-'), 'sil', x.tabs.filter((t) => t.sil).map((t) => t.cat).join(','), 'wrap', x.tabs.some((t) => t.wrap), 'lastTabRight', x.tabs[x.tabs.length - 1].x1);
