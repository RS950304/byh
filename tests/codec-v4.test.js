// [fb·p2b] 链接 v4：信走 12 位常用字表 + 转义、网格上下文加强。新编码写 v4，v3 老链接照常解码、原样再编码逐字节不变。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { encodeBox3, decodeBox3, base64urlToBytes, bytesToBase64url, crc16, CODEC_VERSION, LETTER_MAX, PROP_KINDS } from '../src/v2/data/codec3.js';
import { CHAR_TABLE, CHAR_INDEX, CHAR_ESC } from '../src/v2/data/chartable.js';

const FIX = JSON.parse(fs.readFileSync(new URL('../src/v2/react/fixtures/boxes.json', import.meta.url), 'utf8'));
const REAL = JSON.parse(fs.readFileSync(new URL('../lab/review/round9-人格/data/real-links.json', import.meta.url), 'utf8'));
const OLD = [['fixtures.demo', FIX.demo], ...Object.entries(FIX.random).map(([k, v]) => [`fixtures.${k}`, v]),
  ['real.demo', REAL.demo], ...Object.entries(REAL.random || {}).map(([k, v]) => [`real.${k}`, typeof v === 'string' ? v : v.code]).filter(([, v]) => typeof v === 'string')];
const TYPICAL = { to: '小雨', text: '今年冬天给你做了一只会响的小盒子，拧一下钥匙就能听到。圣诞快乐，明年也要一起看雪呀。', from: '阿森' };
const strip = (b) => { const { codecV, ...rest } = b; void codecV; return { ...rest, grid: Array.from(rest.grid) }; };

test('字表：写死、无重复、4095 留给转义、常用字都在表里', () => {
  assert.equal(CODEC_VERSION, 4);
  assert.ok(CHAR_TABLE.length >= 3878 && CHAR_TABLE.length < CHAR_ESC, `表长 ${CHAR_TABLE.length}`);
  assert.equal(new Set(CHAR_TABLE).size, CHAR_TABLE.length);
  // 前几位、一级汉字首尾位置固定（换位置 = 旧 v4 链接读错）
  assert.deepEqual(CHAR_TABLE.slice(0, 3), ['\n', '，', '。']);
  assert.equal(CHAR_INDEX.get('啊'), 134); assert.equal(CHAR_INDEX.get('座'), 134 + 3754);
  for (const ch of '圣诞快乐给你小雨阿森，。！？ abcXYZ019~') assert.ok(CHAR_INDEX.has(ch), ch);
});

test('v3 老链接：照常解码（标 codecV 3），原样再编码逐字节不变；不带 codecV 再编码 = v4、解出同一只盒子', () => {
  assert.ok(OLD.length >= 10);
  for (const [name, code] of OLD) {
    const d = decodeBox3(code);
    assert.ok(d.ok, name);
    assert.equal(d.box.codecV, 3, name);
    assert.equal(encodeBox3(d.box), code, `${name} 原样再编码`);
    const { codecV, ...rest } = d.box; void codecV;
    const v4 = encodeBox3(rest);
    assert.equal(base64urlToBytes(v4)[0], 4, `${name} 新编码是 v4`);
    const d4 = decodeBox3(v4);
    assert.ok(d4.ok, name);
    assert.equal(d4.box.codecV, 4);
    assert.deepEqual(strip(d4.box), strip(d.box), `${name} v4 往返同一只盒子`);
    assert.equal(encodeBox3(d4.box), v4, `${name} v4 再编码逐字节不变`);
    assert.ok(v4.length <= code.length + 6, `${name} v4 至多长几个字（极简地面的模型学习成本，${v4.length} vs ${code.length}）`);
  }
});

test('v3 老链接里的信 / 人格戳 / 歌号 / 大小：解码结果和以前一字不差', () => {
  const d = decodeBox3(FIX.demo).box;
  const props = d.props.map((p, i) => (i === 0 ? { ...p, size: { s: 1.4, w: 0.8, h: 1.2 } } : p));
  const v3 = encodeBox3({ ...d, props, letter: TYPICAL, persona: { v: 1, index: 5 }, song: 3, look: { style: 1, handle: 1, bg: 1 }, codecV: 3 });
  assert.equal(base64urlToBytes(v3)[0], 3);
  const a = decodeBox3(v3);
  assert.ok(a.ok);
  assert.deepEqual(a.box.letter, TYPICAL);
  assert.deepEqual(a.box.persona, { v: 1, index: 5 });
  assert.equal(a.box.song, 3);
  assert.deepEqual(a.box.props[0].size, { s: 1.4, w: 0.8, h: 1.2 });
  assert.equal(encodeBox3(a.box), v3);
  // 同一只盒子写成 v4：除版本外全一样
  const { codecV, ...rest } = a.box; void codecV;
  const b = decodeBox3(encodeBox3(rest));
  assert.ok(b.ok);
  assert.deepEqual(strip(b.box), strip(a.box));
});

test('v4：示范盒 + 典型信比 v3 短 ≥ 18%（实测 504 → 395）', () => {
  const d = decodeBox3(FIX.demo).box;
  const v3 = encodeBox3({ ...d, letter: TYPICAL, persona: null, codecV: 3 });
  const { codecV, ...rest } = d; void codecV;
  const v4 = encodeBox3({ ...rest, letter: TYPICAL, persona: null });
  assert.ok(v4.length <= v3.length * 0.82, `${v3.length} → ${v4.length}`);
  assert.deepEqual(decodeBox3(v4).box.letter, TYPICAL);
});

test('v4 信：表外字（生僻字 / 表情 / 变体符）转义往返；换行、空格、全角标点照原样', () => {
  const d = decodeBox3(FIX.demo).box; delete d.codecV;
  const cases = [
    { to: '𠮷野家', text: 'Merry Christmas 🎄❤️\n第二行　全角空格～「引号」', from: '喆' },
    { to: '', text: '只有一句', from: '' },
    { to: 'A', text: '', from: '' },
    { to: '', text: '', from: '阿树' },
    { to: '🦊🦊', text: '👨‍👩‍👧 家人', from: 'Zoë' },
  ];
  for (const L of cases) {
    const c = encodeBox3({ ...d, letter: L });
    const r = decodeBox3(c);
    assert.ok(r.ok, JSON.stringify(L));
    assert.deepEqual(r.box.letter, L);
    assert.equal(encodeBox3(r.box), c);
  }
});

test('v4 信：超长照 UTF-8 字节截断（和 v3 同一规则），满长往返', () => {
  const d = decodeBox3(FIX.demo).box; delete d.codecV;
  const long = { to: '称'.repeat(80), text: '字'.repeat(400), from: 'x'.repeat(300) };
  const r = decodeBox3(encodeBox3({ ...d, letter: long }));
  assert.ok(r.ok);
  assert.equal(r.box.letter.to, '称'.repeat(Math.floor(LETTER_MAX.to / 3)));
  assert.equal(r.box.letter.text, '字'.repeat(Math.floor(LETTER_MAX.text / 3)));
  assert.equal(r.box.letter.from, 'x'.repeat(LETTER_MAX.from));
  const r3 = decodeBox3(encodeBox3({ ...d, letter: long, codecV: 3 }));
  assert.deepEqual(r3.box.letter, r.box.letter, 'v3 / v4 截断结果一样');
});

/** 改 v4 信的第一个字码（改完重算 CRC） */
function patchFirstChar(code, val, bits = 12) {
  const b = base64urlToBytes(code);
  const d = decodeBox3(code).box;
  // 位置：版本 8 | 头 12 | 立件 22n | 掩码 4 | 长度 23 → 第一个字
  const pos = 8 + 12 + 22 * d.props.length + 4 + 23;
  for (let k = 0; k < bits; k++) { const p = pos + k, bit = (val >> (bits - 1 - k)) & 1; b[p >> 3] = (b[p >> 3] & ~(1 << (7 - (p & 7)))) | (bit << (7 - (p & 7))); }
  const c = crc16(b, b.length - 2); b[b.length - 2] = c >> 8; b[b.length - 1] = c & 0xff;
  return bytesToBase64url(b);
}
test('v4 信：未来追加的字码 → UNKNOWN_VERSION；表里有的字被转义（非规范）→ INVALID_BOX', () => {
  const d = decodeBox3(FIX.demo).box; delete d.codecV;
  const c = encodeBox3({ ...d, letter: { to: '', text: '好好', from: '' } });
  assert.ok(decodeBox3(c).ok);
  const fut = decodeBox3(patchFirstChar(c, CHAR_TABLE.length));
  assert.equal(fut.ok, false); assert.equal(fut.error.code, 'UNKNOWN_VERSION');
  // 转义 + 码点 = '好'（表里有）：12 + 21 位放不下原来两字的 24 位位置之外，直接造一封
  const esc = encodeBox3({ ...d, letter: { to: '', text: '𠮷𠮷', from: '' } });
  const b = base64urlToBytes(esc), pos = 8 + 12 + 22 * d.props.length + 4 + 23 + 12;
  const cp = '好'.codePointAt(0);
  for (let k = 0; k < 21; k++) { const p = pos + k, bit = (cp >> (20 - k)) & 1; b[p >> 3] = (b[p >> 3] & ~(1 << (7 - (p & 7)))) | (bit << (7 - (p & 7))); }
  const cc = crc16(b, b.length - 2); b[b.length - 2] = cc >> 8; b[b.length - 1] = cc & 0xff;
  const bad = decodeBox3(bytesToBase64url(b));
  assert.equal(bad.ok, false); assert.equal(bad.error.code, 'INVALID_BOX');
  void CHAR_ESC;
});

test('版本：5 及以上 → UNKNOWN_VERSION', () => {
  const b = base64urlToBytes(encodeBox3({ ...decodeBox3(FIX.demo).box, codecV: 4 }));
  b[0] = 5; const c = crc16(b, b.length - 2); b[b.length - 2] = c >> 8; b[b.length - 1] = c & 0xff;
  const r = decodeBox3(bytesToBase64url(b));
  assert.equal(r.ok, false); assert.equal(r.error.code, 'UNKNOWN_VERSION');
});

test('fuzz：随机盒子 + 随机信 v4 往返；随机改位解码不抛异常', () => {
  let s = 12345; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const grids = [FIX.demo, ...Object.values(FIX.random)].map((c) => decodeBox3(c).box.grid);
  const pool = [...CHAR_TABLE.slice(0, 600), '🎄', '𠮷', '❤', '️', 'é', '喆', '\n', ' '];
  const rstr = (n) => Array.from({ length: Math.floor(rnd() * n) }, () => pool[Math.floor(rnd() * pool.length)]).join('');
  let n = 0;
  for (let t = 0; t < 120; t++) {
    const props = Array.from({ length: Math.floor(rnd() * 37) }, () => ({ kind: PROP_KINDS[Math.floor(rnd() * 10)], step: Math.floor(rnd() * 32), rq: Math.floor(rnd() * 256), yaw: rnd() * 6.28, ...(rnd() < 0.2 ? { size: { s: 0.6 + rnd(), w: 0.6 + rnd(), h: 0.6 + rnd() } } : {}) }));
    const letter = rnd() < 0.8 ? { to: rstr(14), text: rstr(130), from: rstr(14) } : null;
    const box = { grid: grids[t % grids.length], props, speed: Math.floor(rnd() * 3), letter, song: rnd() < 0.5 ? 1 + Math.floor(rnd() * 6) : null, look: rnd() < 0.3 ? { style: 1, handle: 0, bg: 1 } : null };
    const c = encodeBox3(box);
    const d = decodeBox3(c);
    assert.ok(d.ok, `#${t} ${d.error && d.error.message}`);
    assert.equal(encodeBox3(d.box), c, `#${t} 再编码`);
    if (letter && (letter.to || letter.text || letter.from)) {
      const want = decodeBox3(encodeBox3({ ...box, codecV: 3 })).box.letter;   // 截断规则和 v3 一样
      assert.deepEqual(d.box.letter, want, `#${t} 信`);
    }
    // 随机翻几个位：不许抛异常（CRC 拦住，或者重算 CRC 后照样只返回 ok / error）
    const b = base64urlToBytes(c);
    for (let k = 0; k < 4; k++) {
      const q = Uint8Array.from(b), i = 1 + Math.floor(rnd() * (q.length - 3));
      q[i] ^= 1 << Math.floor(rnd() * 8);
      if (rnd() < 0.7) { const cc = crc16(q, q.length - 2); q[q.length - 2] = cc >> 8; q[q.length - 1] = cc & 0xff; }
      const r = decodeBox3(bytesToBase64url(q));
      assert.equal(typeof r.ok, 'boolean');
      n++;
    }
    // 截短
    const r2 = decodeBox3(c.slice(0, Math.floor(rnd() * c.length)));
    assert.equal(typeof r2.ok, 'boolean');
  }
  assert.ok(n >= 400);
});
