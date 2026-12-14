// [resize·r12] 立件大小进链接（codec3 头部标志 HDR_FLAG_SIZE）：旧链接照常、调过的往返一致、只认规范写法、不影响人格判定
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  encodeBox3, decodeBox3, crc16, base64urlToBytes, bytesToBase64url, quantSize, sizeLevel, sizeValue, SIZE_TOP, SIZE_ONE, MAX_PROPS, PROP_KINDS,
} from '../src/v2/data/codec3.js';
import { personaOf } from '../src/v2/persona/classify.js';

const FIX = JSON.parse(fs.readFileSync(new URL('../src/v2/react/fixtures/boxes.json', import.meta.url), 'utf8'));
const REAL = JSON.parse(fs.readFileSync(new URL('../lab/review/round9-人格/data/real-links.json', import.meta.url), 'utf8'));
const OLD = [['fixtures.demo', FIX.demo], ...Object.entries(FIX.random).map(([k, v]) => [`fixtures.${k}`, v]),
  ['real.demo', REAL.demo], ...Object.entries(REAL.random || {}).map(([k, v]) => [`real.${k}`, typeof v === 'string' ? v : v.code]).filter(([, v]) => typeof v === 'string')];

/** 位级改写（改完重算 CRC）：fn(bytes, setBits, getBits) */
function patch(code, fn) {
  const b = base64urlToBytes(code);
  const set = (pos, bits, v) => { for (let k = 0; k < bits; k++) { const p = pos + k, bit = (v >> (bits - 1 - k)) & 1; b[p >> 3] = (b[p >> 3] & ~(1 << (7 - (p & 7)))) | (bit << (7 - (p & 7))); } };
  const get = (pos, bits) => { let v = 0; for (let k = 0; k < bits; k++) { const p = pos + k; v = (v << 1) | ((b[p >> 3] >> (7 - (p & 7))) & 1); } return v; };
  fn(b, set, get);
  const c = crc16(b, b.length - 2);
  b[b.length - 2] = c >> 8; b[b.length - 1] = c & 0xff;
  return bytesToBase64url(b);
}
const FLAGS_POS = 8 + 8;          // 版本 8 位 | speed 2 | 立件数 6 | 标志 4
const SIZE_POS = (n) => 8 + 12 + 22 * n;   // 大小块紧跟立件位

test('旧链接：照常解码、没有 size 键（= 全部 1×）、再编码逐字节不变', () => {
  assert.ok(OLD.length >= 10, `样例 ${OLD.length} 个`);
  for (const [name, code] of OLD) {
    const d = decodeBox3(code);
    assert.ok(d.ok, `${name} 解码失败：${d.error && d.error.message}`);
    for (const p of d.box.props) assert.equal('size' in p, false, `${name} 的立件不该带 size`);
    assert.equal(encodeBox3(d.box), code, `${name} 再编码`);
    // 显式写 1×（以及缺项）也不写大小块
    assert.equal(encodeBox3({ ...d.box, props: d.box.props.map((p) => ({ ...p, size: { s: 1, w: 1, h: 1 } })) }), code, `${name} 全 1× 不写`);
    assert.equal(encodeBox3({ ...d.box, props: d.box.props.map((p) => ({ ...p, size: { s: 1.004 } })) }), code, `${name} 取整回 1× 不写`);
  }
});

test('调过大小的盒子：往返一致（只有调过的那件带 size），再编码逐字节不变', () => {
  const d = decodeBox3(FIX.demo).box;
  const gi = d.props.findIndex((p) => p.kind === 'snowman');
  const ti = d.props.findIndex((p) => p.kind === 'tree');
  assert.ok(gi >= 0 && ti >= 0);
  const props = d.props.map((p, i) => (i === gi ? { ...p, size: { s: 1.4, w: 0.8, h: 1.2 } } : i === ti ? { ...p, size: { s: 0.6, w: 1.6, h: 0.6 } } : p));
  const code = encodeBox3({ ...d, props });
  const back = decodeBox3(code);
  assert.ok(back.ok, back.error && back.error.message);
  back.box.props.forEach((p, i) => {
    if (i === gi) assert.deepEqual(p.size, { s: 1.4, w: 0.8, h: 1.2 });
    else if (i === ti) assert.deepEqual(p.size, { s: 0.6, w: 1.6, h: 0.6 });
    else assert.equal('size' in p, false);
    assert.deepEqual([p.kind, p.step, p.rq, p.yaw], [d.props[i].kind, d.props[i].step, d.props[i].rq, d.props[i].yaw], '位置 / 朝向不变');
  });
  assert.equal(encodeBox3(back.box), code, '再编码');
  // 外观 / 信 / 人格戳 / 歌号和大小块一起：都还原
  const full = encodeBox3({ ...d, props, look: { style: 1, handle: 1, bg: 1 }, letter: { to: '小满', text: '圣诞快乐', from: '阿树' }, persona: { v: 1, index: 3 }, song: 2 });
  const f = decodeBox3(full);
  assert.ok(f.ok);
  assert.deepEqual(f.box.props[gi].size, { s: 1.4, w: 0.8, h: 1.2 });
  assert.deepEqual([f.box.look, f.box.letter.text, f.box.persona, f.box.song], [{ style: 1, handle: 1, bg: 1 }, '圣诞快乐', { v: 1, index: 3 }, 2]);
  assert.equal(encodeBox3(f.box), full);
  // 长度：1 件调过 = 每件 1 位 + 15 位
  const grow = (code.length - FIX.demo.length);
  assert.ok(grow <= Math.ceil((d.props.length + 30 + 8) / 6), `两件调过多 ${grow} 字符`);
});

test('档：0.04 一档，整体 0.6–1.8、宽高 0.6–1.6，1× 是档 10；超出夹住', () => {
  assert.deepEqual(SIZE_TOP, { s: 30, w: 25, h: 25 });
  assert.deepEqual(SIZE_ONE, { s: 10, w: 10, h: 10 });
  assert.equal(sizeValue('s', 10), 1); assert.equal(sizeValue('s', 30), 1.8); assert.equal(sizeValue('w', 25), 1.6); assert.equal(sizeValue('h', 0), 0.6);
  for (let i = 0; i <= 30; i++) assert.equal(sizeLevel('s', sizeValue('s', i)), i);
  assert.deepEqual(quantSize({ s: 1.234, w: 0.71, h: 9 }), { s: 1.24, w: 0.72, h: 1.6 });
  assert.deepEqual(quantSize({ s: 0.1 }), { s: 0.6, w: 1, h: 1 });
  assert.deepEqual(quantSize(null), { s: 1, w: 1, h: 1 });
  // 编码时同样取整、夹住
  const d = decodeBox3(FIX.demo).box;
  const b = decodeBox3(encodeBox3({ ...d, props: d.props.map((p, i) => (i === 0 ? { ...p, size: { s: 3, w: 0.01, h: 1.119 } } : p)) })).box;
  assert.deepEqual(b.props[0].size, { s: 1.8, w: 0.6, h: 1.12 });
});

test('满盒 36 件全调到极端：能装下、往返一致；长度增量', () => {
  const d = decodeBox3(FIX.demo).box;
  const props = Array.from({ length: MAX_PROPS }, (_, i) => ({ kind: PROP_KINDS[i % PROP_KINDS.length], step: i % 32, rq: 40 + i, yaw: 0, size: { s: i % 2 ? 1.8 : 0.6, w: i % 3 ? 1.6 : 0.6, h: i % 5 ? 0.6 : 1.6 } }));
  const code = encodeBox3({ ...d, props });
  const back = decodeBox3(code);
  assert.ok(back.ok, back.error && back.error.message);
  back.box.props.forEach((p, i) => assert.deepEqual(p.size, props[i].size));
  const plain = encodeBox3({ ...d, props: props.map(({ size, ...p }) => p) });
  assert.ok(code.length - plain.length <= 97, `36 件全调多 ${code.length - plain.length} 字符（36 × 16 位 ≈ 96 字符）`);
});

test('只认规范写法：有标志却没调过 / 调过却全 1× / 档超范围 → INVALID_BOX；最低位保留位仍是 UNKNOWN_VERSION', () => {
  const d = decodeBox3(FIX.demo).box;
  const n = d.props.length;
  const one = encodeBox3({ ...d, props: d.props.map((p, i) => (i === 0 ? { ...p, size: { s: 1.2 } } : p)) });
  assert.ok(decodeBox3(one).ok);
  // 第 0 件整体档改成 10（= 1×，宽高本来就是 1×）
  const allOne = patch(one, (b, set) => set(SIZE_POS(n) + 1, 5, 10));
  assert.match(decodeBox3(allOne).error?.message || '', /三项都是 1×/);
  // 整体档 31（> 30）
  assert.equal(decodeBox3(patch(one, (b, set) => set(SIZE_POS(n) + 1, 5, 31))).error?.code, 'INVALID_BOX');
  // 宽档 26（> 25）
  assert.equal(decodeBox3(patch(one, (b, set) => set(SIZE_POS(n) + 6, 5, 26))).error?.code, 'INVALID_BOX');
  // 有标志、块里 n 位全是 0：没有一件调过 → INVALID_BOX（在立件位之后插 n 个 0 位造一个）
  {
    const b0 = base64urlToBytes(FIX.demo), bits = [];
    for (let p = 0; p < (b0.length - 2) * 8; p++) bits.push((b0[p >> 3] >> (7 - (p & 7))) & 1);
    bits[FLAGS_POS + 1] = 1;
    bits.splice(SIZE_POS(n), 0, ...Array(n).fill(0));
    // 网格从整字节开始：头部（含插入的 n 位）补齐到整字节，网格字节原样接上
    const head = bits.slice(0, SIZE_POS(n) + n);
    const grid = bits.slice(Math.ceil(SIZE_POS(n) / 8) * 8 + n);   // 原来的网格字节（插入前从 ⌈立件位末尾⌉ 开始）
    while (head.length % 8) head.push(0);
    const all = head.concat(grid.slice(0, grid.length - (grid.length % 8)));
    const out = new Uint8Array(all.length / 8 + 2);
    all.forEach((v, p) => { out[p >> 3] |= v << (7 - (p & 7)); });
    const c = crc16(out, out.length - 2); out[out.length - 2] = c >> 8; out[out.length - 1] = c & 0xff;
    assert.match(decodeBox3(bytesToBase64url(out)).error?.message || '', /立件大小块是空的/, '空的大小块');
  }
  for (const bit of [0b0001]) {   // [fb·F1] 0b0010 已启用为第二扩展块（tests/codec-ext2.test.js）
    const bad = patch(FIX.demo, (b) => { b[2] |= bit << 4; });
    assert.equal(decodeBox3(bad).error?.code, 'UNKNOWN_VERSION', `标志位 ${bit}`);
  }
});

test('大小不影响人格判定（同一盒子调不调大小，型号一样）', () => {
  for (const [name, code] of OLD.slice(0, 6)) {
    const box = decodeBox3(code).box;
    const sized = decodeBox3(encodeBox3({ ...box, props: box.props.map((p, i) => ({ ...p, size: { s: i % 2 ? 1.6 : 0.7, w: 1.3, h: 0.8 } })) })).box;
    assert.deepEqual(personaOf(sized), personaOf(box), name);
  }
});
