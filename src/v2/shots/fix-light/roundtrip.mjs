// [fixlight] 链接往返：合成的网格不是 quantize 的不动点（已知旧问题：浅挖格 / 岛缘台地，协调人 12-02 记录，一次往返后稳定），
// 所以先反复打开直到稳定，得到稳定码 c1（写回 repro-link.txt），再新开一页打开 c1 → encode 必须逐字节等于 c1；同页 applyCode(c1) 再 encode 也相等。
import fs from 'node:fs';
import { openPage, settle, measure } from './lib.mjs';
const LINK = 'src/v2/shots/fix-light/repro-link.txt';
const code0 = fs.readFileSync(LINK, 'utf8').trim().split('#')[1];
// 收敛到不动点（合成网格要两次往返：浅挖格一次、岛缘单格台地第二次）
let c1 = code0, browser, page, errs, hops = 0;
for (; hops < 5; hops++) {
  ({ browser, page, errs } = await openPage({ query: 'edit=1', hash: c1 }));
  await settle(page, 2500);
  const e = await page.evaluate(() => window.__v2.encode());
  await browser.close();
  if (e === c1) break;
  c1 = e;
}
({ browser, page, errs } = await openPage({ query: 'edit=1', hash: c1 }));
await settle(page, 2500);
const c2 = await page.evaluate(() => window.__v2.encode());
await page.evaluate((c) => window.__v2.applyCode(c), c1);
await settle(page, 1500);
const c3 = await page.evaluate(() => window.__v2.encode());
const gaps = await measure(page);
const out = { port: process.env.PORT || 5210, hops, stable: c1, openSame: c2 === c1, applySame: c3 === c1, len: c1.length, minGap: Math.min(...gaps.map((g) => g.gap)), props: gaps.length, errors: errs };
console.log(JSON.stringify({ ...out, stable: undefined }));
if (!process.env.PORT) { fs.writeFileSync(LINK, `http://127.0.0.1:5210/v2.html?edit=1#${c1}\n`); fs.writeFileSync('src/v2/shots/fix-light/roundtrip.json', JSON.stringify(out, null, 1)); }
await browser.close();
