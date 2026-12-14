// [bg2·12-09] 背景页签截图：现状 / 新缩略图（运行时拦截 ui/postcard/bg_<槽>.webp 换成 assets-src/bg2/thumb/ 里的，不改源码）。
//   node src/v2/shots/p25-bg2/tabshot.mjs [--phone] [--new]
//   --new 时「桌角」卡的名字在页面里临时改成「工坊」（正式改在 v2.html，第二步做）。
//   产出：docs/背景二轮/shots/tab_<desk|phone>_<old|new>.jpg（只截底部面板那一块）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const OUT = path.join(ROOT, 'docs/背景二轮/shots'); fs.mkdirSync(OUT, { recursive: true });
const THUMB = path.join(ROOT, 'assets-src/bg2/thumb');
const phone = process.argv.includes('--phone'), NEW = process.argv.includes('--new');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const browser = await launch(W, H);
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
if (NEW) {
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    const m = /\/ui\/postcard\/bg_(\w+)\.webp/.exec(r.url()), f = m && path.join(THUMB, `bg_${m[1]}.webp`);
    if (f && fs.existsSync(f)) r.respond({ status: 200, contentType: 'image/webp', body: fs.readFileSync(f), headers: { 'cache-control': 'no-store' } });
    else r.continue();
  });
}
await page.goto('http://127.0.0.1:5210/v2.html?capture', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 });
await page.evaluate(() => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
await sleep(800);
await page.evaluate((NEW) => {
  document.querySelector('#ui .tab[data-cat="bg"]').click();
  if (NEW) { const b = document.querySelector('#ui .pc[data-cat="bg"] .pc-ic[data-bg="table"]'); if (b) b.parentElement.querySelector('.lb').textContent = '工坊'; }
}, NEW);
await sleep(2500);
const r = await page.evaluate(() => { const cs = [...document.querySelectorAll('#ui .pc[data-cat="bg"]')].map((e) => e.getBoundingClientRect()); const x0 = Math.min(...cs.map((c) => c.left)), x1 = Math.max(...cs.map((c) => c.right)), y0 = Math.min(...cs.map((c) => c.top)), y1 = Math.max(...cs.map((c) => c.bottom)); return { x0, x1, y0, y1 }; });
const pad = 14;
await page.screenshot({ path: path.join(OUT, `tab_${phone ? 'phone' : 'desk'}_${NEW ? 'new' : 'old'}.jpg`), type: 'jpeg', quality: 92, clip: { x: Math.max(0, r.x0 - pad), y: Math.max(0, r.y0 - pad - 46), width: Math.min(W, r.x1 - r.x0 + pad * 2), height: r.y1 - r.y0 + pad * 2 + 46 } });
await browser.close();
console.log('ok', phone, NEW, JSON.stringify(r));
