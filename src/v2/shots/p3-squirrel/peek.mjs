// 迭代用：默认机位全景 + 松鼠特写（可带 ?cmp），量罩子穿插
//   node src/v2/shots/p3-squirrel/peek.mjs [--phone] [tag]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const tag = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'peek';
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const browser = await launch(W, H);
const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
await frames(page, 30); await sleep(1500);
const shot = (name, clip) => page.screenshot({ path: path.join(HERE, name), type: 'jpeg', quality: 90, ...(clip ? { clip } : {}) });
await shot(`_${tag}_${phone ? 'phone' : 'desk'}_full.jpg`);
const f = await page.evaluate(() => window.__v2.companion.screen());
const cw = phone ? 150 : 300;
await shot(`_${tag}_${phone ? 'phone' : 'desk'}_zoom.jpg`, { x: Math.max(0, f.x - cw * 0.5), y: Math.max(0, f.y - cw * 0.4), width: cw, height: cw, scale: 2 });
console.log(JSON.stringify({ f, errs: errs.slice(0, 5) }));
await browser.close();
