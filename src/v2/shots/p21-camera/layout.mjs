// [cam·p21] 手机 / 电脑布局对比：首开（手里没东西）→ 点「摆件」页签 → 拿起小灯 → 拿起草 → 放歌。改前改后各跑一次（--tag=before / after）
//   node src/v2/shots/p21-camera/layout.mjs [--phone] [--tag=after]    需要 dev 服务（5210）
//   产出：docs/第二批/镜头与界面/<tag>_<dev>_NN_*.jpg + layout_<tag>_<dev>.json（界面高度、岛面在屏幕上的外框）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../../docs/第二批/镜头与界面');
fs.mkdirSync(OUT, { recursive: true });
const phone = process.argv.includes('--phone');
const TAG = (process.argv.find((a) => a.startsWith('--tag=')) || '--tag=after').slice(6);
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const ev = (page, fn, a) => page.evaluate(fn, a);
const shot = (page, n) => page.screenshot({ path: path.join(OUT, `${TAG}_${D}_${n}.jpg`), type: 'jpeg', quality: 84 });
const tap = async (page, sel) => { if (phone) await page.tap(sel); else await page.click(sel); await sleep(300); };
/** 岛面（地块圆 RI）在屏幕上的外框 + 界面顶 + 能放东西的空点数 */
const measure = (page) => ev(page, () => {
  const v = window.__v2, RI = 7.0, y = 0.1;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (let k = 0; k < 64; k++) { const a = (k / 64) * Math.PI * 2, s = v.worldScreen(Math.cos(a) * RI, y, Math.sin(a) * RI); x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y); }
  const ui = document.getElementById('ui').getBoundingClientRect();
  let free = 0, n = 0;
  for (let yy = Math.max(0, y0); yy < Math.min(ui.top, y1); yy += 10) for (let xx = Math.max(0, x0); xx < Math.min(innerWidth, x1); xx += 10) { const h = v.hitTest(xx, yy); if (h.ground) { n++; if (h.prop == null && !h.key) free++; } }
  return { island: { w: Math.round(x1 - x0), h: Math.round(y1 - y0), top: Math.round(y0), bottom: Math.round(y1) }, uiTop: Math.round(ui.top), uiH: Math.round(innerHeight - ui.top), groundPts: n, freePts: free, cam: { pol: +v.cam.pol.toFixed(3), dist: +v.cam.dist.toFixed(1) } };
});
const browser = await launch(W, H);
const { page, errs } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture', { phone, W, H });
await ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
await sleep(2500);
const rep = { tag: TAG, dev: D };
rep.idle = await measure(page); await shot(page, '01_手里没东西');
await tap(page, '.tab[data-cat="decor"]'); await sleep(1200);
rep.tab = await measure(page); await shot(page, '02_点摆件页签');
await tap(page, '.pc[data-tool="lamp"]'); await sleep(1200);
rep.lamp = await measure(page); await shot(page, '03_拿着小灯');
await tap(page, '.tab[data-cat="surface"]'); await sleep(400); await tap(page, '.pc[data-tool="grass"]'); await sleep(1200);
rep.grass = await measure(page); await shot(page, '04_拿着草');
// 刷一笔（手机：托盘收成手持条）
{
  const pts = await ev(page, () => { const v = window.__v2, top = document.getElementById('ui').getBoundingClientRect().top, out = []; for (let y = innerHeight * 0.3; y < top - 70 && out.length < 1; y += 6) { const row = []; for (let x = 20; x < innerWidth - 20; x += 6) { const h = v.hitTest(x, y); if (h.ground && h.prop == null && !h.key) row.push([x, y]); else if (row.length > 12) break; else row.length = 0; } if (row.length > 12) out.push(row.slice(0, 14)); } return out[0] || []; });
  if (pts.length) {
    if (phone) { await page.touchscreen.touchStart(pts[0][0], pts[0][1]); for (const [x, y] of pts.slice(1)) { await page.touchscreen.touchMove(x, y); await sleep(30); } await page.touchscreen.touchEnd(); }
    else { await page.mouse.move(pts[0][0], pts[0][1]); await page.mouse.down(); for (const [x, y] of pts.slice(1)) { await page.mouse.move(x, y); await sleep(30); } await page.mouse.up(); }
  }
  await sleep(1200);
  rep.stroke = { ...(await measure(page)), pts: pts.length, hand: await ev(page, () => { const h = document.querySelector('#ui .hand'); return h ? { shown: getComputedStyle(h).display !== 'none', text: h.textContent.replace(/\s+/g, ' ').trim() } : null; }) };
  await shot(page, '04b_刷了一笔_手持条');
}
await ev(page, () => window.__v2.selectTool('look')); await sleep(1200);
await ev(page, () => window.__v2.autoWind()); await sleep(4000);
rep.play = await measure(page); await shot(page, '05_放歌');
await ev(page, () => window.__v2.stopSong()); await sleep(2000);
rep.errs = errs.filter((e) => !/favicon|404/.test(e)).slice(0, 10);
fs.writeFileSync(path.join(OUT, `layout_${TAG}_${D}.json`), JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep));
await browser.close();
