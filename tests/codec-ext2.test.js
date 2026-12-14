// [fb·F1] 链接第二扩展块（头部 HDR_FLAG_EXT2）：朝向 FACE、图章 SEAL。旧链接逐字节不变；往返一致；只认规范写法。docs/反馈五条方案.html 第六节
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { encodeBox3, decodeBox3, crc16, base64urlToBytes, bytesToBase64url } from '../src/v2/data/codec3.js';
import { SEAL_STYLES } from '../src/v2/contract.js';
import { PRESETS } from '../src/v2/data/presets.js';

const FIX = JSON.parse(fs.readFileSync(new URL('../src/v2/react/fixtures/boxes.json', import.meta.url), 'utf8'));
const REAL = JSON.parse(fs.readFileSync(new URL('../lab/review/round9-人格/data/real-links.json', import.meta.url), 'utf8'));
const OLD = [['fixtures.demo', FIX.demo], ...Object.entries(FIX.random).map(([k, v]) => [`fixtures.${k}`, v]),
  ['real.demo', REAL.demo], ...Object.entries(REAL.random || {}).map(([k, v]) => [`real.${k}`, typeof v === 'string' ? v : v.code]).filter(([, v]) => typeof v === 'string'),
  ...PRESETS.map((p) => [`preset.${p.id}`, p.code])];
const LETTER = { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。', from: '小燕子' };
const plain = (b) => { const { codecV, ...r } = b; void codecV; return r; };
const same = (a, b) => assert.deepEqual({ ...a, grid: Array.from(a.grid) }, { ...b, grid: Array.from(b.grid) });

function patch(code, fn) {
  const b = base64urlToBytes(code);
  const set = (pos, bits, v) => { for (let k = 0; k < bits; k++) { const p = pos + k, bit = (v >> (bits - 1 - k)) & 1; b[p >> 3] = (b[p >> 3] & ~(1 << (7 - (p & 7)))) | (bit << (7 - (p & 7))); } };
  fn(b, set);
  const c = crc16(b, b.length - 2); b[b.length - 2] = c >> 8; b[b.length - 1] = c & 0xff;
  return bytesToBase64url(b);
}
const EXT2_POS = (n) => 8 + 12 + 22 * n;   // 没有大小块、没有第一扩展块时：紧跟立件位

test('旧链接：解出 face 0、seal null；原样再编码逐字节不变；显式给默认值也不写', () => {
  assert.ok(OLD.length >= 15);
  for (const [name, code] of OLD) {
    const d = decodeBox3(code);
    assert.ok(d.ok, name);
    assert.equal(d.box.face, 0, name); assert.equal(d.box.seal, null, name);
    assert.equal(encodeBox3(d.box), code, `${name} 再编码`);
    assert.equal(encodeBox3({ ...d.box, face: 0, seal: null }), code, `${name} 默认值不写`);
    assert.equal(encodeBox3({ ...d.box, face: 32, seal: { style: 'nope' } }), code, `${name} 32 ≡ 0、不认识的图章不写`);
  }
});

test('朝向 1..31、四种图章（首字带 0..3 号）往返一致，和信 / 人格戳 / 歌 / 大小同时在也一样', () => {
  const base = plain(decodeBox3(FIX.demo).box);
  const variants = [
    base,
    { ...base, letter: LETTER, song: 2, songV: 1 },
    { ...base, letter: LETTER, persona: { v: 2, index: 7 }, song: 5, songV: 1, props: base.props.map((p, i) => (i === 1 ? { ...p, size: { s: 1.6 } } : p)) },
  ];
  for (const v of variants) {
    for (const face of [0, 1, 7, 16, 31]) {
      for (const seal of [null, ...SEAL_STYLES.filter((s) => s !== 'initial').map((style) => ({ style })), ...[0, 1, 2, 3].map((idx) => ({ style: 'initial', idx }))]) {
        const code = encodeBox3({ ...v, face, seal });
        const d = decodeBox3(code);
        assert.ok(d.ok, `${face} ${JSON.stringify(seal)}: ${d.error && d.error.message}`);
        assert.equal(d.box.face, face);
        assert.deepEqual(d.box.seal, seal);
        same(plain(d.box), { ...plain(decodeBox3(encodeBox3({ ...v })).box), face, seal });
        assert.equal(encodeBox3(d.box), code, '再编码逐字节不变');
      }
    }
  }
});

test('取值规整：朝向取模、四舍五入；首字序号夹到 0..3、缺省 0；非首字不带序号', () => {
  const base = plain(decodeBox3(FIX.demo).box);
  const f = (face) => decodeBox3(encodeBox3({ ...base, face })).box.face;
  assert.equal(f(33), 1); assert.equal(f(-1), 31); assert.equal(f(4.4), 4); assert.equal(f('x'), 0);
  const s = (seal) => decodeBox3(encodeBox3({ ...base, seal })).box.seal;
  assert.deepEqual(s({ style: 'initial' }), { style: 'initial', idx: 0 });
  assert.deepEqual(s({ style: 'initial', idx: 9 }), { style: 'initial', idx: 3 });
  assert.deepEqual(s({ style: 'pine', idx: 2 }), { style: 'pine' });
});

test('长度：朝向 + 图章最多多 3 个字符（13 位 + 补齐整字节）', () => {
  for (const [name, code] of OLD) {
    const b = plain(decodeBox3(code).box);
    const n0 = encodeBox3(b).length, n1 = encodeBox3({ ...b, face: 17, seal: { style: 'initial', idx: 2 } }).length;
    assert.ok(n1 - n0 <= 3, `${name} ${n0} → ${n1}`);
  }
});

test('只认规范写法：掩码 0 / 写了朝向 0 → INVALID_BOX；保留字段位 / 头部最低位 → UNKNOWN_VERSION；截断 → 解不开不抛异常', () => {
  const base = plain(decodeBox3(FIX.demo).box);
  const n = base.props.length;
  const one = encodeBox3({ ...base, face: 5 });          // 只有第二扩展块：位置好算
  assert.equal(decodeBox3(one).box.face, 5);
  assert.equal(decodeBox3(patch(one, (b, set) => set(EXT2_POS(n), 4, 0))).error?.code, 'INVALID_BOX', '掩码 0');
  assert.equal(decodeBox3(patch(one, (b, set) => set(EXT2_POS(n) + 4, 5, 0))).error?.code, 'INVALID_BOX', '朝向 0');
  // [gift·b5] 0b0010 现在是 HAND（tests/codec-hand.test.js），只剩最低位保留
  for (const bit of [0b0001]) assert.equal(decodeBox3(patch(one, (b, set) => set(EXT2_POS(n), 4, 0b1000 | bit))).error?.code, 'UNKNOWN_VERSION', `保留字段 ${bit}`);
  assert.equal(decodeBox3(patch(FIX.demo, (b) => { b[2] |= 0b0001 << 4; })).error?.code, 'UNKNOWN_VERSION', '头部最低位');
  const bytes = base64urlToBytes(encodeBox3({ ...base, letter: LETTER, face: 9, seal: { style: 'snow' } }));
  for (let cut = 1; cut < bytes.length; cut += 3) {
    const r = decodeBox3(bytesToBase64url(bytes.subarray(0, cut)));
    assert.equal(r.ok, false);
  }
});
