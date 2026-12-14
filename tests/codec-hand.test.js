// [gift·b5] 链接第二扩展块 HAND（亲手痕迹）：老链接逐字节不变；往返一致；只认规范写法；和起步盒的比对（data/hand.js）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { encodeBox3, decodeBox3, crc16, base64urlToBytes, bytesToBase64url, GRID, inside } from '../src/v2/data/codec3.js';
import { handMarks, brushSpots, handLine, recvHandLine } from '../src/v2/data/hand.js';
import { PRESETS } from '../src/v2/data/presets.js';

const FIX = JSON.parse(fs.readFileSync(new URL('../src/v2/react/fixtures/boxes.json', import.meta.url), 'utf8'));
const REAL = JSON.parse(fs.readFileSync(new URL('../lab/review/round9-人格/data/real-links.json', import.meta.url), 'utf8'));
const OLD = [['fixtures.demo', FIX.demo], ...Object.entries(FIX.random).map(([k, v]) => [`fixtures.${k}`, v]),
  ['real.demo', REAL.demo], ...Object.entries(REAL.random || {}).map(([k, v]) => [`real.${k}`, typeof v === 'string' ? v : v.code]).filter(([, v]) => typeof v === 'string'),
  ...PRESETS.map((p) => [`preset.${p.id}`, p.code])];
const LETTER = { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。', from: '阿树' };
const plain = (b) => { const { codecV, ...r } = b; void codecV; return r; };
const handsOf = (box) => box.props.map((p) => !!p.hand);
const withHands = (box, pick) => ({ ...box, props: box.props.map((p, i) => { const { hand, ...q } = p; void hand; return pick(i) ? { ...q, hand: true } : q; }) });
function patch(code, fn) {
  const b = base64urlToBytes(code);
  const set = (pos, bits, v) => { for (let k = 0; k < bits; k++) { const p = pos + k, bit = (v >> (bits - 1 - k)) & 1; b[p >> 3] = (b[p >> 3] & ~(1 << (7 - (p & 7)))) | (bit << (7 - (p & 7))); } };
  fn(b, set);
  const c = crc16(b, b.length - 2); b[b.length - 2] = c >> 8; b[b.length - 1] = c & 0xff;
  return bytesToBase64url(b);
}
const EXT2_POS = (n) => 8 + 12 + 22 * n;   // 没有大小块、没有第一扩展块时：紧跟立件位

test('老链接：解出来没有一件带 hand；原样再编码逐字节不变；显式写 hand: false 也不写', () => {
  assert.ok(OLD.length >= 15);
  for (const [name, code] of OLD) {
    const d = decodeBox3(code);
    assert.ok(d.ok, name);
    assert.ok(d.box.props.every((p) => !('hand' in p)), `${name} 不带 hand`);
    assert.equal(encodeBox3(d.box), code, `${name} 再编码`);
    assert.equal(encodeBox3({ ...d.box, props: d.box.props.map((p) => ({ ...p, hand: false })) }), code, `${name} 全 false 不写`);
  }
});

test('逐件往返一致；和朝向 / 图章 / 信 / 人格戳 / 歌 / 大小同时在也一样；再编码逐字节不变', () => {
  const base = plain(decodeBox3(FIX.demo).box);
  const n = base.props.length;
  assert.ok(n >= 4);
  const variants = [
    base,
    { ...base, face: 9, seal: { style: 'pine' } },
    { ...base, letter: LETTER, persona: { v: 2, index: 7 }, song: 3, songV: 1, face: 31, seal: { style: 'initial', idx: 2 }, props: base.props.map((p, i) => (i === 1 ? { ...p, size: { s: 1.6 } } : p)) },
  ];
  const picks = [(i) => i === 0, (i) => i === n - 1, (i) => i % 2 === 1, () => true, (i) => i === 2 || i === 3];
  for (const v of variants) for (const pick of picks) {
    const box = withHands(v, pick);
    const code = encodeBox3(box);
    const d = decodeBox3(code);
    assert.ok(d.ok, d.error && d.error.message);
    assert.deepEqual(handsOf(d.box), box.props.map((p) => !!p.hand));
    assert.equal(d.box.face, v.face || 0); assert.deepEqual(d.box.seal, v.seal || null); assert.deepEqual(d.box.letter, v.letter || null);
    assert.equal(encodeBox3(d.box), code, '再编码逐字节不变');
    // 去掉 hand 之后和不写 HAND 的链接解出来一样
    const strip = (b) => ({ ...plain(b), props: b.props.map((p) => { const { hand, ...q } = p; void hand; return q; }), grid: Array.from(b.grid) });
    assert.deepEqual(strip(d.box), strip(decodeBox3(encodeBox3(withHands(v, () => false))).box));
  }
});

test('满 36 件也装得下；长度只多「1 位 / 件 + 掩码」', () => {
  for (const [name, code] of OLD) {
    const b = plain(decodeBox3(code).box);
    if (!b.props.length) continue;
    const n0 = encodeBox3(b).length, n1 = encodeBox3(withHands(b, () => true)).length;
    const maxBits = b.props.length + 4 + 8;   // 每件 1 位 + 掩码 4 位 + 补齐整字节最多 7 位（+ 头部标志位不占新位）
    assert.ok(n1 - n0 <= Math.ceil(maxBits / 6) + 1, `${name} ${n0} → ${n1}`);
  }
  const P = PRESETS[0];
  const b = plain(decodeBox3(P.code).box);
  const many = { ...b, props: Array.from({ length: 36 }, (_, i) => ({ ...b.props[i % b.props.length], step: i % 32, hand: i % 3 === 0 })) };
  const d = decodeBox3(encodeBox3(many));
  assert.ok(d.ok);
  assert.deepEqual(handsOf(d.box), many.props.map((p) => p.hand));
});

test('只认规范写法：写了 HAND 却全 0 → INVALID_BOX；最低保留位 → UNKNOWN_VERSION；截断解不开、不抛异常', () => {
  const base = plain(decodeBox3(FIX.demo).box);
  const n = base.props.length;
  const one = encodeBox3(withHands({ ...base, face: 5 }, (i) => i === 0));   // 只有第二扩展块：掩码 4 | 朝向 5 | 每件 1 位
  assert.deepEqual(handsOf(decodeBox3(one).box), base.props.map((_, i) => i === 0));
  assert.equal(decodeBox3(patch(one, (b, set) => set(EXT2_POS(n) + 4 + 5, 1, 0))).error?.code, 'INVALID_BOX', '全 0');
  assert.equal(decodeBox3(patch(one, (b, set) => set(EXT2_POS(n), 4, 0b1011))).error?.code, 'UNKNOWN_VERSION', '最低保留位');
  const bytes = base64urlToBytes(encodeBox3(withHands({ ...base, letter: LETTER, face: 9, seal: { style: 'snow' } }, (i) => i % 2 === 0)));
  for (let cut = 1; cut < bytes.length; cut += 2) assert.equal(decodeBox3(bytesToBase64url(bytes.subarray(0, cut))).ok, false);
});

// —— 和起步盒的比对 ——
const ref = plain(decodeBox3(PRESETS.find((p) => p.id === 'pine').code).box);
test('handMarks：和起步盒一模一样 = 一件都不算；新放的、挪过的算；同一格放两件只认一件是自带的；起点不知道 = 都不算', () => {
  assert.deepEqual(handMarks(ref.props, ref), ref.props.map(() => false));
  const extra = { kind: 'lamp', step: 7, r: 3.3 };
  assert.deepEqual(handMarks([...ref.props, extra], ref), [...ref.props.map(() => false), true]);
  const moved = ref.props.map((p, i) => (i === 0 ? { ...p, rq: undefined, r: (p.rq + 5) * 0.03 } : p));
  assert.deepEqual(handMarks(moved, ref), ref.props.map((_, i) => i === 0));
  const dup = [ref.props[0], { ...ref.props[0] }];
  assert.deepEqual(handMarks(dup, ref), [false, true]);
  assert.deepEqual(handMarks([{ type: ref.props[0].kind, step: ref.props[0].step, r: ref.props[0].rq * 0.03 }], ref), [false], '壳里的立件用 type / r');
  assert.deepEqual(handMarks([extra], null), [false]);
});

test('brushSpots：一片算一处；两片分开算两处；太碎的不算；没动 = 0', () => {
  assert.equal(brushSpots(ref.grid, ref), 0);
  const g = Uint8Array.from(ref.grid);
  const paint = (i0, j0, w, h) => { for (let j = j0; j < j0 + h; j++) for (let i = i0; i < i0 + w; i++) if (inside(i, j)) g[j * GRID + i] = g[j * GRID + i] === 3 ? 6 : 3; };
  paint(20, 20, 3, 3);
  assert.equal(brushSpots(g, ref), 1);
  paint(30, 30, 4, 2);
  assert.equal(brushSpots(g, ref), 2);
  paint(10, 24, 1, 2);                       // 两格：太碎
  assert.equal(brushSpots(g, ref), 2);
  paint(23, 23, 2, 2);                       // 斜着挨着第一片：并成一处
  assert.equal(brushSpots(g, ref), 2);
  assert.equal(brushSpots(g, null), 0);
});

test('文案', () => {
  assert.equal(handLine(4, 3).text, '这只盒子里，你亲手放了 4 件、刷了 3 处');
  assert.equal(handLine(2, 0).text, '这只盒子里，你亲手放了 2 件');
  assert.equal(handLine(0, 1).text, '这只盒子里，你亲手刷了 1 处');
  assert.equal(handLine(0, 0).soft, true);
  assert.equal(recvHandLine(4, '阿树'), '里面有 4 样，是阿树亲手摆的');
  assert.equal(recvHandLine(1, ''), '里面有 1 样，是 TA 亲手摆的');
  assert.equal(recvHandLine(2, 'Ryan'), '里面有 2 样，是 Ryan 亲手摆的');
});
