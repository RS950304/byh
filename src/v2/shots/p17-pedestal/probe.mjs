// [p17] 快速探针：只拍默认全景 + 底座特写（调参用）。node probe.mjs <name> [--phone] [--js "<在页面里执行的表达式>"] [--q "<url 查询串>"]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const name = process.argv[2] || 'probe';
const phone = process.argv.includes('--phone');
const ai = process.argv.indexOf('--js'), js = ai > 0 ? process.argv[ai + 1] : null;
const qi = process.argv.indexOf('--q'), q = qi > 0 ? process.argv[qi + 1] : '';
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const browser = await launch(W, H);
try {
  const { page, errs } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture' + q, { phone, W, H });
  await frames(page, 20); await sleep(2500);
  await page.evaluate(() => { const w = document.querySelector('#welcome, .wc'); if (w) w.remove(); });
  if (js) { const r = await page.evaluate(js); if (r !== undefined) console.log('js:', JSON.stringify(r)); await frames(page, 10); await sleep(500); }
  const info = await page.evaluate(() => {
    const v = window.__v2, T = v.camera, base = v.key.parent;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    base.traverseVisible((o) => {
      if (!o.isMesh || o.userData.contactShadow) return;
      const pa = o.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 400));
      for (let i = 0; i < pa.count; i += st) { const w = o.localToWorld(new (o.position.constructor)(pa.getX(i), pa.getY(i), pa.getZ(i))).project(T); const sx = (w.x + 1) / 2 * innerWidth, sy = (1 - w.y) / 2 * innerHeight; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
    });
    let tris = 0; base.traverse((o) => { if (o.isMesh) { const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
    return { box: { x0, x1, y0, y1 }, p1: window.__boot.programsAfterFrame1, pn: v.ctx.renderer.info.programs.length, tris, fit: v.key.userData.fit };
  });
  console.log(JSON.stringify(info), errs.slice(0, 5));
  await page.screenshot({ path: path.join(HERE, `_${name}_full.jpg`), type: 'jpeg', quality: 90 });
  const b = info.box, cx = Math.max(0, b.x0 - 20), cy = Math.max(0, b.y0 - 10);
  await page.screenshot({ path: path.join(HERE, `_${name}_base.jpg`), type: 'jpeg', quality: 92, clip: { x: cx, y: cy, width: Math.min(W - cx, b.x1 - b.x0 + 40), height: Math.min(H - cy, b.y1 - b.y0 + 30), scale: phone ? 1 : 1.5 } });
} finally { await browser.close(); }
