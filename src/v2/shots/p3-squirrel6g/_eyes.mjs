// [sq4·2g] 诊断：两只眼的位置 / 朝向是不是镜像（N4D 头不严格对称，眼心是各自按顶点平均算的）
import fs from 'node:fs';
import { parseN4D, prepHead } from '../../companion/sculpt.js';
const buf = fs.readFileSync(new URL('../../../../public/companion/squirrel-n4d.bin', import.meta.url));
const d = parseN4D(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const H = prepHead(d.head);
for (const e of H.eyes) console.log(e.sx, e.c.toArray().map((v) => +v.toFixed(4)), e.n.toArray().map((v) => +v.toFixed(3)));
