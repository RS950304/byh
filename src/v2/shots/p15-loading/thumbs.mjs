// [fb·12-07] 换景缩略图的加载样子：现成盒缩略图压慢 4 秒、糖梅花园那张取不到 → 截「加载中」「到了」「没取到」
//   node src/v2/shots/p15-loading/thumbs.mjs   产出：本目录 phone_*.jpg
import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const W = 390, H = 844, browser = await launch(W, H);
const page0 = await browser.newPage();
await page0.close();
const { page, errs } = await open(browser, 'http://127.0.0.1:5210/v2.html', { phone: true, W, H });
await page.setRequestInterception(true);
page.on('request', (r) => {
  const u = r.url();
  if (/\/ui\/presets\/garden\.webp/.test(u)) return r.abort();
  if (/\/ui\/presets\/.*\.webp/.test(u)) return setTimeout(() => r.continue(), 4000);
  return r.continue();
});
// 换景：重新建一遍卡（缩略图按新拦截规则重新取）——直接打开「换景」页
await page.evaluate(() => { const v = window.__v2; if (v.welcome) v.welcome.close(); });
await page.evaluate(() => { document.querySelectorAll('.wc-th').forEach((t) => { t.className = 'wc-th'; t.style.backgroundImage = ''; delete t.dataset.fail; }); });
await page.evaluate(async () => { const { waitImg } = await import('/src/v2/ui/dock.js'); document.querySelectorAll('.wc-pc').forEach((b) => { const th = b.querySelector('.wc-th'); if (!th) return; waitImg(th, new URL(`ui/presets/${b.dataset.preset}.webp?t=${Date.now()}`, document.baseURI).href, (u) => { th.style.backgroundImage = `url("${u}")`; }, '图没加载出来\n点它照样能换'); }); window.__v2.welcome.open('scene'); });
await sleep(1200); await page.screenshot({ path: path.join(HERE, 'phone_1_加载中.jpg'), type: 'jpeg', quality: 85 });
await sleep(5200); await page.screenshot({ path: path.join(HERE, 'phone_2_到了_一张没取到.jpg'), type: 'jpeg', quality: 85 });
console.log('errs', errs.filter((e) => !/garden|ERR_FAILED|Failed to load/.test(e)));
await browser.close();
