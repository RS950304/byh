// 迭代用：只看摇手轮的逐帧（放大）
import { launch, open, shot, frames, sleep, BASE } from './_lib.mjs';
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const browser = await launch(W, H);
const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
await frames(page, 20);
const z = async (name) => { const f = await page.evaluate(() => window.__v2.companion.screen()); const cw = phone ? 150 : 240; await shot(page, name, { x: f.x - cw * 0.55, y: f.y - cw * 0.3, width: cw, height: cw, scale: phone ? 3 : 3 }); };
await z('it_idle.jpg');
await page.evaluate(() => window.__v2.autoWind());
await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 20000 });
await sleep(2200);
for (let i = 0; i < 8; i++) { await z(`it_crank_${i}.jpg`); await sleep(110); }
console.log(JSON.stringify(errs));
await browser.close();
