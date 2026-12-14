// [fb·p3] 背景页签：6 张卡（电脑一排 / 手机横滑），点一张马上换，选中打勾
import path from 'node:path';
import { launch, open, frames, sleep } from '../p3-ritual/_lib.mjs';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
for (const phone of [false, true]) {
  const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
  const b = await launch(W, H);
  const { page, errs } = await open(b, 'http://127.0.0.1:5210/v2.html?capture', { phone, W, H });
  await frames(page, 20); await sleep(2000);
  await page.click('#ui .tab[data-cat="bg"]'); await sleep(600);
  await page.click('#ui .pc[data-pick="bg"][data-v="3"]'); await sleep(2200); await frames(page, 10);
  await page.screenshot({ path: path.join(HERE, `${D}_tab.jpg`), type: 'jpeg', quality: 88 });
  console.log(D, await page.evaluate(() => window.__v2.look), errs.slice(0, 3));
  await b.close();
}
