// 打包产物冒烟：按 GitHub Pages 的子路径（/byh-site/）打开，看有没有报错、截一张
import { launch, open, sleep } from '../p3-squirrel6g/_lib.mjs';
const browser = await launch(1440, 900);
const { page, errs } = await open(browser, 'http://127.0.0.1:5299/byh-site/', { W: 1440, H: 900 });
const fails = []; page.on('requestfailed', (r) => fails.push(r.url()));
await sleep(10000);
await page.screenshot({ path: process.argv[2] });
console.log(JSON.stringify({ errs: errs.slice(0, 8), fails: fails.slice(0, 8) }));
await browser.close();
