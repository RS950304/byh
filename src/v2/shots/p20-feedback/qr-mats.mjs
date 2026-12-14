// [fb·12-08 五条] 明信片小二维码可行性：按 postcard.js 的同一规则（M 级，> 21 版退 L 级）出几种长度链接的矩阵 → qr-size.py 画进模拟卡片再解码
//   node src/v2/shots/p20-feedback/qr-mats.mjs <真实链接>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { qrMatrix } from '../../ritual/postcard.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const real = process.argv[2];
const pad = (n) => real + 'x'.repeat(Math.max(0, n - real.length));
const out = [real, pad(600), pad(900), pad(1150)].map((u) => { const q = qrMatrix(u); const rows = []; for (let r = 0; r < q.n; r++) { let s = ''; for (let c = 0; c < q.n; c++) s += q.dark(r, c) ? '1' : '0'; rows.push(s); } return { len: u.length, n: q.n, url: u, rows }; });
fs.writeFileSync(path.join(HERE, 'qr-mats.json'), JSON.stringify(out));
console.log(out.map((o) => `${o.len}:${o.n}`).join(' '));
