// [ui·r12] 快速看一眼：node quick.mjs <名字> [--phone] [js 表达式（在页面里执行，返回后截图）]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const phone = args.includes('--phone');
const sizeArg = args.find((a) => a.startsWith('--size='));
const rest = args.filter((a) => a !== '--phone' && !a.startsWith('--size='));
const name = rest[0] || 'quick', js = rest[1] || '';
const [W, H] = sizeArg ? sizeArg.slice(7).split('x').map(Number) : phone ? [390, 844] : [1440, 900];
const browser = await launch(W, H);
const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
await frames(page, 20); await sleep(1500);
if (js) { const r = await page.evaluate(js); if (r !== undefined) console.log(JSON.stringify(r)); await sleep(800); }
await page.screenshot({ path: path.join(HERE, `${name}.png`) });
console.log('errs', JSON.stringify(errs.slice(0, 8)));
await browser.close();
