// [globe·r12] 快速探针：node probe.mjs "<查询串>" "<页面里执行的 js 表达式>" [--phone] [截图名.png]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), phone = args.includes('--phone');
const rest = args.filter((a) => a !== '--phone');
const [q, js, shotName] = rest;
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const browser = await launch(W, H);
const { page, errs } = await open(browser, BASE + '?capture' + (q ? '&' + q : ''), { phone, W, H });
await frames(page, 20); await sleep(1200);
if (js) { const r = await page.evaluate(js); console.log(JSON.stringify(r)); }
if (shotName) { await frames(page, 4); await page.screenshot({ path: path.join(HERE, shotName) }); }
console.log('errs', JSON.stringify(errs.slice(0, 6)));
await browser.close();
