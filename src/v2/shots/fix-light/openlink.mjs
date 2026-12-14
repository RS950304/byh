// [fixlight] 用户真实路径：直接打开链接（或刷新页面从本机存盘还原）——开机地形 → 链接里的盒子，addProp 时地形还没落定
import fs from 'node:fs';
import { openPage, settle, measure } from './lib.mjs';
const c1 = fs.readFileSync('src/v2/shots/fix-light/repro-link.txt', 'utf8').trim().split('#')[1];
const { browser, page, errs } = await openPage({ query: 'edit=1', hash: c1 });
await settle(page, 2500);
const g = await measure(page);
const bad = g.filter((x) => x.gap < 0).map((x) => `${x.id}:${x.type}@${x.step}/${x.r} gap ${x.gap}`);
const out = { port: process.env.PORT || 5210, minGap: Math.min(...g.map((x) => x.gap)), through: bad, errors: errs };
console.log(JSON.stringify(out));
fs.writeFileSync(`src/v2/shots/fix-light/openlink_${process.env.PORT ? 'before' : 'after'}.json`, JSON.stringify({ ...out, gaps: g }, null, 1));
await browser.close();
