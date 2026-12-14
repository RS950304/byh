// [fb·p1] 上弦那 1.2 秒里点「回到布置」：拧完就收，不出声、解锁。node src/v2/shots/p8-phase1/back-during-wind.mjs
import { launch, open, sleep, BASE } from '../p3-ritual/_lib.mjs';
const b = await launch(1440, 900);
const { page, errs } = await open(b, BASE + '?capture', { W: 1440, H: 900 });
await sleep(1500);
await page.evaluate(() => window.__v2.autoWind());
await sleep(450);
await page.click('.pnl-music [data-act="back"]');
await sleep(2200);
console.log(JSON.stringify(await page.evaluate(() => ({ app: window.__v2.appState, music: window.__v2.music && window.__v2.music.state, performing: document.body.classList.contains('performing'), started: window.__v2.eventLog.length })), null, 0), errs.slice(0, 3));
await b.close();
