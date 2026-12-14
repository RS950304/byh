// [fb·p2b] 链接 v4 前后对比（纯离线）：同一只盒子 + 同一封信，v3（codecV: 3）和 v4 各编一次，比 '#' 后的字符数。
//   node src/v2/shots/p9-phase2b/link-len-v4.mjs
// 盒子来自 p7 分析的 boxes.json（示范盒 + 25 个随机盒），信与 p7 link-len.mjs 同一份（短 / 典型 / 满信）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeBox3, decodeBox3, base64urlToBytes, PROP_KINDS } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const boxes = JSON.parse(fs.readFileSync(path.join(HERE, '../p7-feedback/share/boxes.json'), 'utf8'));
const LETTERS = {
  none: null,
  short: { to: '小雨', text: '圣诞快乐！', from: '阿森' },
  typical: { to: '小雨', text: '今年冬天给你做了一只会响的小盒子，拧一下钥匙就能听到。圣诞快乐，明年也要一起看雪呀。', from: '阿森' },
  full: { to: '亲爱的小雨同学和她的猫咪', text: ('今年冬天给你做了一只会响的小盒子，拧一下钥匙就能听到。里面有你喜欢的雪人和小松树，还有一盏一直亮着的灯，'
    + '就像那年我们在北海道看到的那条街。最近工作很忙，没能常常陪你说话，希望它替我把想说的都唱给你听。等过完年，我们再去一次温泉，'
    + '看一整晚的雪，好不好？').slice(0, 120), from: '永远爱你的阿森和他的狗狗' },
  emoji: { to: 'Mia', text: 'Merry Christmas 🎄 希望你喜欢❤️ 哒哒～', from: '阿森' },
};
const v = (box, codecV) => encodeBox3({ ...box, codecV });
const demo = decodeBox3(boxes.find((x) => x.kind === 'demo').stamped).box;
const fresh = (b) => ({ ...b, persona: null });   // 新链接不带人格戳（fb·p1）
const rows = [];
const add = (name, box) => {
  const a = v(box, 3), b = v(box, 4);
  const da = decodeBox3(a), db = decodeBox3(b);
  const same = da.ok && db.ok && JSON.stringify({ ...da.box, codecV: 0 }) === JSON.stringify({ ...db.box, codecV: 0 });
  rows.push({ 场景: name, v3: a.length, v4: b.length, 省: a.length - b.length, '省%': +((1 - b.length / a.length) * 100).toFixed(1), 往返一致: same });
};
for (const k of Object.keys(LETTERS)) add(`示范盒·${k}`, fresh({ ...demo, letter: LETTERS[k] }));
for (const kind of ['newbie', 'sparse', 'careful', 'plateau']) { const x = boxes.find((q) => q.kind === kind); add(`${kind}·典型信`, fresh({ ...decodeBox3(x.plain).box, letter: LETTERS.typical })); }
// 满载：36 件全调大小 + 最重的地 + 满信
{
  const heaviest = boxes.reduce((a, x) => (x.plain.length > a.plain.length ? x : a));
  const g = decodeBox3(heaviest.plain).box.grid;
  let s = 7; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const props = Array.from({ length: 36 }, () => ({ kind: PROP_KINDS[Math.floor(rnd() * 10)], step: Math.floor(rnd() * 32), rq: Math.floor(rnd() * 230), yaw: rnd() * 6.28, size: { s: 0.6 + rnd(), w: 0.6 + rnd(), h: 0.6 + rnd() } }));
  add('满载·满信(理论上限)', { grid: g, props, speed: 1, look: { style: 1, handle: 1, bg: 1 }, letter: LETTERS.full, song: 2 });
}
// 25 个盒子（无信）网格：v3 vs v4 实际字节
let g3 = 0, g4 = 0;
for (const x of boxes) { const b = decodeBox3(x.plain).box; const e = { grid: b.grid, props: [], speed: 1 }; g3 += base64urlToBytes(v(e, 3)).length - 5; g4 += base64urlToBytes(v(e, 4)).length - 5; }
console.table(rows);
const out = { rows, grid25: { v3Bytes: g3, v4Bytes: g4, saved: +((1 - g4 / g3) * 100).toFixed(1) + '%' } };
console.log(JSON.stringify(out.grid25));
fs.writeFileSync(path.join(HERE, 'link-len-v4.json'), JSON.stringify(out, null, 1));
