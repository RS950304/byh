// 取当前示范盒（炉边小夜）的编码：开页（清本机存盘）→ 示范 → encode
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const b = await launch(1440, 900);
const { page, errs } = await open(b, BASE + '?capture', { W: 1440, H: 900 });
await frames(page, 10);
const code = await page.evaluate(() => window.__v2.encode());
const info = await page.evaluate(() => { const r = window.__v2.getResult(); return { origin: window.__v2.origin, reactions: r.reactions.map((x) => x.key), wonders: r.wonders.map((x) => x.key), near: r.near.map((n) => n.key + ':' + n.kind), bridges: (r.bridges || []).map((x) => x.key), progs: window.__v2.ctx.renderer.info.programs.length }; });
fs.writeFileSync(path.join(HERE, '_demo_code.txt'), code);
console.log(JSON.stringify({ len: code.length, info, errs: errs.slice(0, 5) }, null, 1));
await b.close();
