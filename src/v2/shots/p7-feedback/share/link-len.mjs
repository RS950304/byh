// p7 反馈·分享链接长度拆账（纯离线，读 grab-boxes.mjs 的 boxes.json）。
//   node src/v2/shots/p7-feedback/share/link-len.mjs
// 输出：每种盒子的字节去向（头 / 立件 / 大小 / 扩展 / 信 / 网格 / CRC），以及几种纯前端改法的估算。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { encodeBox3, decodeBox3, base64urlToBytes, PROP_KINDS } from '../../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const boxes = JSON.parse(fs.readFileSync(path.join(HERE, 'boxes.json'), 'utf8'));

const PREFIX = { pages: 'https://shenqili.github.io/byh/#', short: 'https://ab.cn/#' };
const LETTERS = {
  none: null,
  short: { to: '小雨', text: '圣诞快乐！', from: '阿森' },
  typical: { to: '小雨', text: '今年冬天给你做了一只会响的小盒子，拧一下钥匙就能听到。圣诞快乐，明年也要一起看雪呀。', from: '阿森' },
  full: { to: '亲爱的小雨同学和她的猫咪', text: ('今年冬天给你做了一只会响的小盒子，拧一下钥匙就能听到。里面有你喜欢的雪人和小松树，还有一盏一直亮着的灯，'
    + '就像那年我们在北海道看到的那条街。最近工作很忙，没能常常陪你说话，希望它替我把想说的都唱给你听。等过完年，我们再去一次温泉，'
    + '看一整晚的雪，好不好？').slice(0, 120), from: '永远爱你的阿森和他的狗狗' },
};
const cjkLen = (s) => [...(s || '')].length;

// —— 字节拆账 ——
function breakdown(code) {
  const d = decodeBox3(code); if (!d.ok) throw new Error(d.error.message);
  const b = d.box, bytes = base64urlToBytes(code);
  const n = b.props.length, sized = b.props.filter((p) => p.size).length;
  const gridOnly = base64urlToBytes(encodeBox3({ grid: b.grid, props: [], speed: b.speed })).length - 5;
  const L = b.letter, lb = L ? ['to', 'text', 'from'].reduce((a, k) => a + new TextEncoder().encode(L[k]).length, 0) : 0;
  const bits = {
    version: 8, header: 12, props: 22 * n, size: sized ? n + 15 * sized : 0,
    extMeta: (b.look && (b.look.style || b.look.handle || b.look.bg) ? 8 : 0) + (L ? 23 : 0) + (b.persona ? 8 : 0) + (b.song ? 8 : 0),
    letter: lb * 8, grid: gridOnly * 8, crc: 16,
  };
  const ext = bits.extMeta || bits.letter ? 4 : 0; bits.extMeta += ext;
  return { bytes: bytes.length, chars: code.length, n, sized, letterBytes: lb, gridBytes: gridOnly, bits };
}

// —— 改法 A2：信改 12 位常用字表（GB2312 一级 3755 + ASCII 95 + 常用全角标点），表外字转义 1+21 位 ——
const gbk = new TextDecoder('gbk');
const TABLE = (() => {
  const t = [];
  for (let c = 0x20; c < 0x7f; c++) t.push(String.fromCharCode(c));
  for (const ch of '，。！？、；：“”‘’（）《》…—～·「」【】♡❤☆★♪') t.push(ch);
  for (let hi = 0xb0; hi <= 0xd7; hi++) for (let lo = 0xa1; lo <= 0xfe; lo++) { if (hi === 0xd7 && lo > 0xf9) break; t.push(gbk.decode(Uint8Array.from([hi, lo]))); }
  return t;
})();
const TIDX = new Map(TABLE.map((c, i) => [c, i]));
const tableBits = (s) => [...(s || '')].reduce((a, ch) => a + (TIDX.has(ch) ? 12 : 12 + 21), 0);
// 两档前缀码估算：最常用 ~500 字 1+9 位、其余 1+12 位；按 80% 落在常用档估（未用真实字频表校准）
const twoTierBits = (s) => cjkLen(s) * (0.8 * 10 + 0.2 * 13);

function letterBits(L, how) {
  if (!L) return 0;
  const parts = [L.to, L.text, L.from];
  if (how === 'utf8') return parts.reduce((a, s) => a + new TextEncoder().encode(s).length * 8, 0) + 23;
  if (how === 'table12') return parts.reduce((a, s) => a + tableBits(s), 0) + 5 + 7 + 5;          // 长度改按「字」计：12/120/12 → 4+7+4 位
  if (how === 'twoTier') return Math.round(parts.reduce((a, s) => a + twoTierBits(s), 0)) + 16;
  return 0;
}
const b64chars = (bits) => Math.ceil(Math.ceil(bits / 8) * 8 / 6);
const b32kChars = (bits) => Math.ceil(bits / 15);

// —— 满载盒：最复杂的地 + 36 件全调过大小 + 非默认外观 + 人格戳 + 歌号 + 满信 ——
function fullBox(gridCode, letter) {
  const g = decodeBox3(gridCode).box.grid;
  let s = 7; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const props = Array.from({ length: 36 }, () => ({ kind: PROP_KINDS[Math.floor(rnd() * 10)], step: Math.floor(rnd() * 32), rq: Math.floor(rnd() * 230), yaw: rnd() * 6.28, size: { s: 0.6 + rnd(), w: 0.6 + rnd(), h: 0.6 + rnd() } }));
  return encodeBox3({ grid: g, props, speed: 1, look: { style: 1, handle: 1, bg: 1 }, letter, persona: { v: 1, index: 3 }, song: 2 });
}
function withLetter(code, letter) { const b = decodeBox3(code).box; return encodeBox3({ ...b, letter }); }

const rows = [];
const byKind = {};
for (const x of boxes) (byKind[x.kind] ||= []).push(x);
const grids = Object.entries(byKind).map(([k, xs]) => ({ k, med: xs.map((x) => x.stamped.length).sort((a, b) => a - b)[Math.floor(xs.length / 2)], xs }));
const demo = boxes.find((x) => x.kind === 'demo');
const heaviest = boxes.reduce((a, x) => (x.plain.length > a.plain.length ? x : a));

const scenarios = [
  ['示范盒·无信', demo.stamped, 'none'],
  ['示范盒·短信(5字)', demo.stamped, 'short'],
  ['示范盒·典型信(40字)', demo.stamped, 'typical'],
  ['示范盒·满信(12/120/12)', demo.stamped, 'full'],
  ['新手乱刷(newbie)·典型信', byKind.newbie[1].stamped, 'typical'],
  ['留白(sparse)·典型信', byKind.sparse[0].stamped, 'typical'],
  ['满载(36件全调大小+最重的地)·典型信', fullBox(heaviest.plain, LETTERS.typical), null],
  ['满载·满信(理论上限)', fullBox(heaviest.plain, LETTERS.full), null],
];
for (const [name, base, lk] of scenarios) {
  const code = lk === null ? base : withLetter(base, LETTERS[lk]);
  const bd = breakdown(code);
  const L = decodeBox3(code).box.letter;
  const raw = base64urlToBytes(code);
  const deflated = zlib.deflateRawSync(Buffer.from(raw.subarray(0, raw.length - 2)), { level: 9 }).length + 2;
  const nonLetterBits = Object.values(bd.bits).reduce((a, b) => a + b, 0) - (L ? letterBits(L, 'utf8') : 0);
  const t12 = nonLetterBits + letterBits(L, 'table12'), t2 = nonLetterBits + letterBits(L, 'twoTier');
  rows.push({
    场景: name, 立件: bd.n, 调过大小: bd.sized, 信字数: L ? cjkLen(L.to) + cjkLen(L.text) + cjkLen(L.from) : 0,
    '#后字符': code.length, 'Pages整链': PREFIX.pages.length + code.length, '短域名整链': PREFIX.short.length + code.length,
    字节: bd.bytes, 网格字节: bd.gridBytes, 立件字节: +((bd.bits.props + bd.bits.size) / 8).toFixed(1), 信字节: +((bd.bits.letter + (L ? 23 : 0)) / 8).toFixed(1), 头尾字节: +((bd.bits.version + bd.bits.header + bd.bits.crc + bd.bits.extMeta - (L ? 23 : 0)) / 8).toFixed(1),
    deflateRaw后: b64chars(deflated * 8),
    信改12位字表: b64chars(t12), 信改两档码估: b64chars(t2),
    base32768可见字数: b32kChars(nonLetterBits + (L ? letterBits(L, 'utf8') : 0)), 'base32768+12位字表': b32kChars(t12),
  });
}
console.table(rows.map((r) => ({ 场景: r.场景, '#后': r['#后字符'], 整链: r['Pages整链'], 网格B: r.网格字节, 立件B: r.立件字节, 信B: r.信字节, 头尾B: r.头尾字节, deflate: r.deflateRaw后, 字表12: r.信改12位字表, 两档: r.信改两档码估, b32k: r.base32768可见字数 })));
const allPlain = boxes.map((x) => x.stamped.length).sort((a, b) => a - b);
const summary = { 随机与示范盒25个_无信_字符: { min: allPlain[0], median: allPlain[12], max: allPlain[allPlain.length - 1] }, prefix: PREFIX, tableSize: TABLE.length };
console.log(JSON.stringify(summary));
fs.writeFileSync(path.join(HERE, 'link-len.json'), JSON.stringify({ summary, rows }, null, 1));
