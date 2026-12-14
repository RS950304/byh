// [sq4·2b] 把补好洞的躯干导出成 JSON（python 预览用）
import fs from 'node:fs';
import { parseN4D, prepTorso } from '../../companion/sculpt.js';
const buf = fs.readFileSync(new URL('../../../../public/companion/squirrel-n4d.bin', import.meta.url));
const d = parseN4D(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const T = prepTorso(d.torso);
fs.writeFileSync(process.argv[2], JSON.stringify({ P: Array.from(T.geo.attributes.position.array), I: Array.from(T.geo.index.array), w: Array.from(T.fillW), c: Array.from(T.cream) }));
