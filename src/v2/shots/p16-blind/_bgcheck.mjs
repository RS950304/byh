// 手机换景后背景图有没有换上（线上）
import { launch, sleep } from '../p3-ritual/_lib.mjs';
const W = 390, H = 844, b = await launch(W, H), page = await b.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const bad = []; page.on('requestfailed', (r) => bad.push(r.url().slice(-60) + ' ' + r.failure()?.errorText));
await page.goto('https://shenqili.github.io/byh/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 });
await page.evaluate(() => window.__v2.welcome.close());
const ps = await page.evaluate(() => [...document.querySelectorAll('.wc-pc[data-preset]')].map((x) => x.dataset.preset));
await page.evaluate((p) => { window.__v2.welcome.open('scene'); document.querySelector(`.wc-pc[data-preset="${p}"]`).click(); }, ps[1]);
await sleep(6000);
await page.screenshot({ path: process.argv[2], type: 'jpeg', quality: 80 });
console.log(JSON.stringify({ bad }));
await b.close();
