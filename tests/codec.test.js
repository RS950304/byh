import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeBox, decodeBox, toHash, fromHash, crc16, bytesToBase64url, base64urlToBytes, CODEC_VERSION } from '../src/core/codec.js';
import { createBox, validateBox } from '../src/core/state.js';
import { ITEM_ORDER } from '../src/core/items.js';

function fullBox() {
  const b = createBox();
  for (let i = 0; i < 36; i++) b.items.push({ kind: ITEM_ORDER[i % 10], ring: i % 8, step: (i * 5 + Math.floor(i / 8)) % 32 });
  b.wires = Array.from({ length: 8 }, (_, i) => ({ from: i, to: i + 1 }));
  b.speed = 2;
  b.scale = 'hepta';
  b.secret = false;
  return b;
}

const roundtrip = (b) => {
  const s = encodeBox(b);
  assert.match(s, /^[A-Za-z0-9_-]+$/);
  const r = decodeBox(s);
  assert.equal(r.ok, true, r.error && r.error.message);
  assert.deepEqual(r.box, b);
  return s;
};

// 位级改写工具：改完重算 CRC，用来造「校验正确但内容坏」的数据
const bytesOf = (s) => base64urlToBytes(s);
const setBits = (u8, pos, bits, v) => {
  for (let i = 0; i < bits; i++) {
    const p = pos + i;
    const bit = (v >> (bits - 1 - i)) & 1;
    u8[p >> 3] = (u8[p >> 3] & ~(1 << (7 - (p & 7)))) | (bit << (7 - (p & 7)));
  }
};
const reseal = (body) => {
  const c = crc16(body);
  return bytesToBase64url(Uint8Array.from([...body, c >> 8, c & 0xff]));
};
const bodyOf = (s) => bytesOf(s).slice(0, -2);
const code = (s) => decodeBox(s).error?.code;

test('往返：空盒子', () => {
  const s = roundtrip(createBox());
  assert.equal(s.length, 12);
});

test('往返：满载盒子（36 样、8 根线、80 字中文信）长度 448 字符', () => {
  const b = fullBox();
  b.letter = { to: '亲爱的小雨', text: '雪'.repeat(80), from: '阿哲' };
  assert.ok(validateBox(b).ok);
  const s = roundtrip(b);
  assert.equal(s.length, 448);
});

test('往返：最坏情况（四段文字全是 4 字节表情、各取上限）长度 783 字符', () => {
  const b = fullBox();
  b.letter = { to: '🎄'.repeat(16), text: '🎄'.repeat(80), from: '🎄'.repeat(16) };
  b.remixOf = '🎄'.repeat(16);
  assert.equal(roundtrip(b).length, 783);
});

test('往返：中文、表情、组合表情、改自、保密与公开', () => {
  const b = fullBox();
  b.items = b.items.slice(0, 5);
  b.wires = [{ from: 0, to: 4 }, { from: 1, to: 4 }, { from: 0, to: 2 }];
  b.letter = { to: '外婆', text: '圣诞快乐🎄，雪下得好大❄️ 👨‍👩‍👧 想你了！', from: '小满' };
  b.remixOf = '阿哲🎁';
  roundtrip(b);
  roundtrip({ ...b, secret: true });
});

test('保留东西的放置顺序（不重排），线下标原样', () => {
  const b = createBox();
  b.items = [{ kind: 'bell', ring: 7, step: 31 }, { kind: 'lamp', ring: 0, step: 0 }];
  b.wires = [{ from: 0, to: 1 }];
  roundtrip(b);
});

test('# 前缀与前后空白可以带；toHash/fromHash', () => {
  const b = fullBox();
  const h = toHash(b);
  assert.ok(h.startsWith('#'));
  assert.deepEqual(fromHash(h).box, b);
  assert.deepEqual(decodeBox(`  ${h}\n`).box, b);
});

test('损坏数据：每一种都返回明确错误，不抛异常', () => {
  const good = encodeBox({ ...createBox(), letter: { to: '', text: 'A', from: '' } });
  assert.equal(code(''), 'EMPTY');
  assert.equal(code('#'), 'EMPTY');
  assert.equal(code(undefined), 'EMPTY');
  assert.equal(code('ab!c'), 'BAD_BASE64');
  assert.equal(code('A'), 'BAD_BASE64', 'base64 长度非法');
  assert.equal(code('AQ'), 'TRUNCATED', '只有版本号一个字节');
  // 未知版本（在校验和之前判断，给出「来自更新版本」的提示）
  const v3 = bytesOf(good); v3[0] = 3;
  assert.equal(code(bytesToBase64url(v3)), 'UNKNOWN_VERSION');
  assert.match(decodeBox(bytesToBase64url(v3)).error.message, /更新版本/);
  // 截断、改一个字符
  assert.equal(code(good.slice(0, -2)), 'CHECKSUM');
  const flipped = (good[3] === 'A' ? 'B' : 'A');
  assert.equal(code(good.slice(0, 3) + flipped + good.slice(4)), 'CHECKSUM');
  // 校验正确但 UTF-8 坏：空盒子的信从第 8+48 位开始
  const u = bodyOf(good); setBits(u, 56, 8, 0xff);
  assert.equal(code(reseal(u)), 'BAD_UTF8');
  // 速度 = 3
  const sp = bodyOf(good); setBits(sp, 9, 2, 3);
  assert.equal(code(reseal(sp)), 'INVALID_BOX');
  // 多一个字节
  assert.equal(code(reseal(Uint8Array.from([...bodyOf(good), 0]))), 'BAD_PADDING');
  // 补零位不为零：空盒子放一样东西共 8+60 位，最后 4 位是补零
  const pad = bodyOf(encodeBox({ ...createBox(), items: [{ kind: 'bell', ring: 0, step: 0 }] })); setBits(pad, 68, 4, 1);
  assert.equal(code(reseal(pad)), 'BAD_PADDING');
  // 未知东西编号
  const one = encodeBox({ ...createBox(), items: [{ kind: 'bell', ring: 0, step: 0 }] });
  const k = bodyOf(one); setBits(k, 8 + 18, 4, 12);
  assert.equal(code(reseal(k)), 'INVALID_BOX');
  // 结构合法但盒子不合法：两样东西同一格
  const two = encodeBox({ ...createBox(), items: [{ kind: 'bell', ring: 0, step: 0 }, { kind: 'snow', ring: 0, step: 1 }] });
  const t2 = bodyOf(two); setBits(t2, 8 + 18 + 12 + 7, 5, 0);
  const r = decodeBox(reseal(t2));
  assert.equal(r.error.code, 'INVALID_BOX');
  assert.match(r.error.message, /格位/);
  // 线连回自己（1→1）、线端点不存在（0→5）
  const w = encodeBox({ ...createBox(), items: [{ kind: 'bell', ring: 0, step: 0 }, { kind: 'bell', ring: 0, step: 1 }], wires: [{ from: 0, to: 1 }] });
  const selfW = bodyOf(w); setBits(selfW, 8 + 18 + 24, 6, 1);
  assert.match(decodeBox(reseal(selfW)).error.message, /连回自己/);
  const farW = bodyOf(w); setBits(farW, 8 + 18 + 24 + 6, 6, 5);
  assert.equal(code(reseal(farW)), 'INVALID_BOX');
  assert.equal(CODEC_VERSION, 2);
});

test('乱码与随机改动：永不抛异常，要么报错要么得到合法盒子', () => {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const good = encodeBox({ ...fullBox(), letter: { to: '你', text: '好', from: '呀' } });
  for (let t = 0; t < 2000; t++) {
    let s;
    if (t % 2) {
      s = Array.from({ length: rnd(60) }, () => A[rnd(64)]).join('');
    } else {
      const arr = [...good];
      for (let k = 0; k <= rnd(3); k++) arr[rnd(arr.length)] = A[rnd(64)];
      s = arr.join('');
    }
    const r = decodeBox(s);
    assert.equal(typeof r.ok, 'boolean');
    if (r.ok) assert.ok(validateBox(r.box).ok);
    else assert.ok(r.error.code && r.error.message);
  }
});

test('encodeBox 拒绝不合法的盒子（这是调用方错误，直接抛）', () => {
  assert.throws(() => encodeBox({ ...createBox(), speed: 5 }), /encodeBox/);
});

test('base64url 工具往返', () => {
  for (let n = 0; n < 20; n++) {
    const u = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 0xff);
    assert.deepEqual(base64urlToBytes(bytesToBase64url(u)), u);
  }
});

test('天气：四种都能往返；没有这个字段的旧盒子按 0 编码；更新版本才有的天气按 0 显示', () => {
  const b = fullBox();
  for (let t = 0; t < 4; t++) roundtrip({ ...b, theme: t });
  const noTheme = { ...b }; delete noTheme.theme;
  assert.equal(encodeBox(noTheme), encodeBox({ ...b, theme: 0 }));
  const future = bodyOf(encodeBox(createBox())); setBits(future, 8 + 4, 4, 9);
  assert.equal(decodeBox(reseal(future)).box.theme, 0);
});

test('版本 1 的旧链接照样能解，天气为 0；再编码成版本 2 内容不变', () => {
  assert.deepEqual(decodeBox('ATAAAAAAAGYj').box, createBox());
  const r = decodeBox('ASVFIA4E4JYMIQEh0kEwDAHQFgByKcahA5BQhUZpJtT4j8QcMDQwblpJblqYbpm6rljJbkuobwn46E5bCP5ruh6Zi_5ZOyAlMQ');
  const items = [['lamp', 4, 0], ['stone', 4, 1], ['stone', 4, 2], ['snow', 4, 3], ['bell', 4, 4], ['bell', 2, 8], ['mill', 2, 9], ['bell', 2, 12], ['bell', 1, 16], ['bell', 3, 20], ['bell', 2, 24], ['bell', 0, 28], ['star', 5, 7], ['pine', 5, 8], ['lamp', 0, 14], ['lamp', 0, 20], ['shroom', 0, 21], ['pine', 4, 26], ['lamp', 4, 27], ['snow', 1, 30], ['shroom', 1, 31]];
  const want = {
    ...createBox(), items: items.map(([kind, ring, step]) => ({ kind, ring, step })), wires: [{ from: 4, to: 7 }],
    letter: { to: '外婆', text: '雪化了🎄', from: '小满' }, secret: false, remixOf: '阿哲',
  };
  assert.equal(r.ok, true);
  assert.deepEqual(r.box, want);
  assert.deepEqual(decodeBox(encodeBox(r.box)).box, want);
});
