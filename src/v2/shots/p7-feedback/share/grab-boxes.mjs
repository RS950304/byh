// p7 反馈·分享链接：在真页面里生成示范盒 + 8 种随机刷法 × 3 个种子，存下编码（不带信），给 link-len.mjs 离线拆账。
//   node src/v2/shots/p7-feedback/share/grab-boxes.mjs     （需要 dev 服务 5210）
import fs from 'node:fs';
import path from 'node:path';
import { launch, open, frames, HERE as _H } from '../../p3-ritual/_lib.mjs';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
void _H;

const browser = await launch(1280, 720);
const { page, errs } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture=1&q=high', { W: 1280, H: 720 });
const out = [];
const kinds = await page.evaluate(() => window.__v2.RANDOM_KINDS);
const cases = [['demo', 0], ...kinds.flatMap((k) => [1, 2, 3].map((s) => [k, s]))];
for (const [kind, seed] of cases) {
  await page.evaluate((kind, seed) => (kind === 'demo' ? window.__v2.paintDemo(false) : window.__v2.paintRandom(kind, seed)), kind, seed);
  await frames(page, 3);
  const r = await page.evaluate(() => {
    const v = window.__v2;
    v.setLetter(null);
    return { plain: v.encode(false), stamped: v.encode(true), props: v.getBase().props.length };
  });
  out.push({ kind, seed, ...r });
  console.log(kind, seed, r.props, r.plain.length, r.stamped.length);
}
fs.writeFileSync(path.join(HERE, 'boxes.json'), JSON.stringify(out, null, 1));
console.log('errors', errs.length, errs.slice(0, 3));
await browser.close();
