// [gift] 排查：电脑上手拧（真鼠标画圈）之后钥匙位置 / 相机有没有变
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
const browser = await launch(1440, 900);
const { page } = await open(browser, 'http://127.0.0.1:5210/v2.html?ff=-welcome,-hint60', { W: 1440, H: 900 });
await sleep(3000);
const st = (n) => page.evaluate((n) => { const v = window.__v2, k = v.keyScreen(), el = document.elementFromPoint(k.x, k.y); return n + ' ' + JSON.stringify({ k: [Math.round(k.x), Math.round(k.y)], el: el ? el.tagName + '.' + el.className : null, cam: { az: +v.cam.az.toFixed(3), pol: +v.cam.pol.toFixed(3), dist: +v.cam.dist.toFixed(2), ty: +(v.cam.target ? v.cam.target.y : 0).toFixed(2) }, alpha: +v.alpha.toFixed(3), app: v.appState, music: v.music && v.music.state }); }, n);
console.log(await st('before'));
const k = await page.evaluate(() => window.__v2.keyScreen());
await page.mouse.move(k.x, k.y); await page.mouse.down();
for (let i = 1; i <= 4; i++) { await page.mouse.move(k.x + 70 * i / 4, k.y); await sleep(16); }
for (let a = 8; a <= 860; a += 8) { await page.mouse.move(k.x + 70 * Math.cos(a * Math.PI / 180), k.y + 70 * Math.sin(a * Math.PI / 180)); await sleep(16); }
await sleep(180); await page.mouse.up();
console.log(await st('released'));
await sleep(3000); console.log(await st('playing+3s'));
await page.waitForFunction(() => window.__v2.appState === 'make', { timeout: 150000, polling: 500 });
console.log(await st('over'));
await sleep(3000); console.log(await st('over+3s'));
console.log(await page.evaluate(() => [...document.querySelectorAll('#ui .pnl')].map((e) => { const r = e.getBoundingClientRect(); return e.className + ' ' + Math.round(r.top); }).join(' | ')));
await browser.close();
