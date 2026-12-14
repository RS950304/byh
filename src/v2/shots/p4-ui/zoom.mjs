// [ui·r12] 局部放大：node zoom.mjs <名字> <x> <y> <w> <h> [--phone] [js]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const phone = args.includes('--phone');
const [name, x, y, w, h, js] = args.filter((a) => a !== '--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const browser = await launch(W, H);
const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
await frames(page, 20); await sleep(1500);
if (js) { const r = await page.evaluate(js); if (r !== undefined) console.log(JSON.stringify(r)); await sleep(900); }
await page.screenshot({ path: path.join(HERE, `${name}.png`), clip: { x: +x, y: +y, width: +w, height: +h, scale: phone ? 1 : 2 } });
console.log('errs', JSON.stringify(errs.slice(0, 8)));
await browser.close();
