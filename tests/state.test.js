import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBox, placeItem, removeItem, moveItem, addWire, removeWire, setSpeed, setScale, setLetter,
  setSecret, setRemixOf, setTheme, themeOf, THEMES, remixBox, validateBox, normalizeBox, boxSeed, seededRandom, itemAt,
} from '../src/core/state.js';
import { MAX_ITEMS, MAX_WIRES } from '../src/core/items.js';

const ok = (r) => { assert.equal(r.ok, true, r.error && r.error.message); return r.box; };
const err = (r, code) => { assert.equal(r.ok, false); assert.equal(r.error.code, code); assert.ok(r.error.message); };

function boxWith(n) {
  let b = createBox();
  for (let i = 0; i < n; i++) b = ok(placeItem(b, 'bell', i % 8, Math.floor(i / 8)));
  return b;
}

test('默认盒子：空、五声、中速、默认保密、改自为空', () => {
  const b = createBox();
  assert.deepEqual(b, { items: [], wires: [], speed: 1, scale: 'penta', theme: 0, letter: { to: '', text: '', from: '' }, secret: true, remixOf: '' });
  assert.ok(validateBox(b).ok);
});

test('放置：成功且不改原盒子', () => {
  const a = createBox();
  const b = ok(placeItem(a, 'lamp', 3, 7));
  assert.equal(a.items.length, 0);
  assert.deepEqual(b.items, [{ kind: 'lamp', ring: 3, step: 7 }]);
  assert.equal(itemAt(b, 3, 7), 0);
});

test('放置的每一种拒绝', () => {
  const b = ok(placeItem(createBox(), 'bell', 0, 0));
  err(placeItem(b, 'dragon', 1, 1), 'UNKNOWN_KIND');
  err(placeItem(b, 'bell', 8, 0), 'BAD_CELL');
  err(placeItem(b, 'bell', 0, 32), 'BAD_CELL');
  err(placeItem(b, 'bell', -1, 0), 'BAD_CELL');
  err(placeItem(b, 'bell', 0.5, 0), 'BAD_CELL');
  err(placeItem(b, 'snow', 0, 0), 'OCCUPIED');
  const full = boxWith(MAX_ITEMS);
  assert.equal(full.items.length, 36);
  err(placeItem(full, 'bell', 7, 31), 'CAPACITY_ITEMS');
});

test('删除：没东西拒绝；连带删线并重排下标', () => {
  let b = boxWith(4);
  err(removeItem(b, 7, 31), 'NO_ITEM');
  b = ok(addWire(b, 0, 1));
  b = ok(addWire(b, 2, 3));
  b = ok(addWire(b, 1, 3));
  const c = ok(removeItem(b, b.items[1].ring, b.items[1].step));
  assert.equal(c.items.length, 3);
  assert.deepEqual(c.wires, [{ from: 1, to: 2 }]);
  assert.equal(b.wires.length, 3, '原盒子不变');
});

test('移动：线跟着走；每一种拒绝', () => {
  let b = ok(addWire(boxWith(2), 0, 1));
  err(moveItem(b, 7, 31, 6, 6), 'NO_ITEM');
  err(moveItem(b, 0, 0, 1, 0), 'OCCUPIED');
  err(moveItem(b, 0, 0, 9, 0), 'BAD_CELL');
  const c = ok(moveItem(b, 0, 0, 5, 20));
  assert.deepEqual(c.items[0], { kind: 'bell', ring: 5, step: 20 });
  assert.deepEqual(c.wires, [{ from: 0, to: 1 }]);
  assert.deepEqual(ok(moveItem(b, 0, 0, 0, 0)).items, b.items);
});

test('线：允许一拖多、多对一与接力；每一种拒绝', () => {
  let b = boxWith(10);
  b = ok(addWire(b, 0, 1));
  b = ok(addWire(b, 0, 2)); // 一拖多
  b = ok(addWire(b, 3, 2)); // 多对一
  b = ok(addWire(b, 2, 4)); // 接力
  err(addWire(b, 0, 99), 'WIRE_ENDPOINT');
  err(addWire(b, -1, 0), 'WIRE_ENDPOINT');
  err(addWire(b, 5, 5), 'WIRE_SELF');
  err(addWire(b, 0, 1), 'WIRE_DUPLICATE');
  err(addWire(b, 1, 0), 'WIRE_CYCLE');
  err(addWire(b, 4, 0), 'WIRE_CYCLE'); // 0→2→4→0
  for (let i = 5; i < 9; i++) b = ok(addWire(b, i, i + 1));
  assert.equal(b.wires.length, MAX_WIRES);
  err(addWire(b, 0, 9), 'CAPACITY_WIRES');
  err(removeWire(b, 9, 0), 'NO_WIRE');
  assert.equal(ok(removeWire(b, 0, 1)).wires.length, 7);
});

test('速度、音阶、信、保密、改自的拒绝与成功', () => {
  const b = createBox();
  err(setSpeed(b, 3), 'BAD_SPEED');
  err(setSpeed(b, 1.5), 'BAD_SPEED');
  assert.equal(ok(setSpeed(b, 2)).speed, 2);
  err(setScale(b, 'blues'), 'BAD_SCALE');
  assert.equal(ok(setScale(b, 'hepta')).scale, 'hepta');
  err(setLetter(b, { text: 5 }), 'BAD_TEXT');
  err(setLetter(b, null), 'BAD_TEXT');
  err(setLetter(b, { text: '雪'.repeat(81) }), 'TEXT_TOO_LONG');
  assert.equal(ok(setLetter(b, { text: '雪'.repeat(80) })).letter.text.length, 80);
  assert.ok(ok(setLetter(b, { text: '🎄'.repeat(80) })), '表情按码点计数：80 个可以');
  err(setLetter(b, { to: '名'.repeat(17) }), 'TEXT_TOO_LONG');
  const c = ok(setLetter(b, { to: '小雨' }));
  assert.deepEqual(ok(setLetter(c, { from: '阿哲' })).letter, { to: '小雨', text: '', from: '阿哲' });
  err(setSecret(b, 'no'), 'BAD_FLAG');
  assert.equal(ok(setSecret(b, false)).secret, false);
  err(setRemixOf(b, 3), 'BAD_TEXT');
  err(setRemixOf(b, '名'.repeat(17)), 'TEXT_TOO_LONG');
  assert.equal(ok(setRemixOf(b, '阿哲')).remixOf, '阿哲');
});

test('拆开接着改：保密盒子拒绝；公开盒子得到清空信的副本', () => {
  let b = ok(placeItem(createBox(), 'bell', 0, 0));
  b = ok(setLetter(b, { to: '小雨', text: '圣诞快乐', from: '阿哲' }));
  err(remixBox(b), 'SECRET_BOX');
  const pub = ok(setSecret(b, false));
  const r = ok(remixBox(pub));
  assert.deepEqual(r.letter, { to: '', text: '', from: '' });
  assert.equal(r.remixOf, '阿哲');
  assert.equal(r.secret, true);
  assert.deepEqual(r.items, pub.items);
});

test('validateBox 对原始数据的每一种拒绝', () => {
  const codes = (b) => validateBox(b).errors.map((e) => e.code);
  assert.deepEqual(codes(null), ['BAD_BOX']);
  const base = createBox();
  assert.deepEqual(codes({ ...base, items: [{ kind: 'x', ring: 0, step: 0 }] }), ['UNKNOWN_KIND']);
  assert.deepEqual(codes({ ...base, items: [{ kind: 'bell', ring: 0, step: 40 }] }), ['BAD_CELL']);
  assert.deepEqual(codes({ ...base, items: [{ kind: 'bell', ring: 0, step: 1 }, { kind: 'snow', ring: 0, step: 1 }] }), ['OCCUPIED']);
  assert.ok(codes({ ...boxWith(36), items: [...boxWith(36).items, { kind: 'bell', ring: 7, step: 31 }] }).includes('CAPACITY_ITEMS'));
  const two = boxWith(3);
  assert.deepEqual(codes({ ...two, wires: [{ from: 0, to: 5 }] }), ['WIRE_ENDPOINT']);
  assert.deepEqual(codes({ ...two, wires: [{ from: 1, to: 1 }] }), ['WIRE_SELF']);
  assert.deepEqual(codes({ ...two, wires: [{ from: 0, to: 1 }, { from: 0, to: 1 }] }), ['WIRE_DUPLICATE']);
  assert.deepEqual(codes({ ...two, wires: [{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 2, to: 0 }] }), ['WIRE_CYCLE']);
  const many = boxWith(10);
  assert.ok(codes({ ...many, wires: Array.from({ length: 9 }, (_, i) => ({ from: i, to: i + 1 })) }).includes('CAPACITY_WIRES'));
  assert.deepEqual(codes({ ...base, speed: 7 }), ['BAD_SPEED']);
  assert.deepEqual(codes({ ...base, scale: 'x' }), ['BAD_SCALE']);
  assert.deepEqual(codes({ ...base, letter: { to: '', text: '字'.repeat(81), from: '' } }), ['TEXT_TOO_LONG']);
  assert.deepEqual(codes({ ...base, secret: 1 }), ['BAD_FLAG']);
  assert.deepEqual(codes({ ...base, remixOf: null }), ['BAD_TEXT']);
});

test('规范形与种子：与存储顺序无关，内容变了种子就变', () => {
  let b = createBox();
  b = ok(placeItem(b, 'lamp', 4, 0));
  b = ok(placeItem(b, 'snow', 4, 1));
  b = ok(placeItem(b, 'bell', 2, 9));
  b = ok(addWire(b, 0, 2));
  const shuffled = { ...b, items: [b.items[2], b.items[0], b.items[1]], wires: [{ from: 1, to: 0 }] };
  assert.deepEqual(normalizeBox(b), normalizeBox(shuffled));
  assert.equal(boxSeed(b), boxSeed(shuffled));
  assert.notEqual(boxSeed(b), boxSeed(ok(moveItem(b, 2, 9, 2, 10))));
  const r1 = seededRandom(boxSeed(b));
  const r2 = seededRandom(boxSeed(b));
  for (let i = 0; i < 5; i++) { const x = r1(); assert.equal(x, r2()); assert.ok(x >= 0 && x < 1); }
});

test('天气：四种，默认 0；旧盒子没有这个字段也合法，规范形补 0；不影响种子', () => {
  assert.deepEqual(THEMES.map((t) => t.id), ['xmas', 'thaw', 'deepsnow', 'spring']);
  const b = createBox();
  for (let i = 0; i < THEMES.length; i++) assert.equal(ok(setTheme(b, i)).theme, i);
  assert.equal(b.theme, 0, '不改原盒子');
  for (const bad of [-1, 4, 1.5, '1', undefined]) err(setTheme(b, bad), 'BAD_THEME');
  const old = { ...b }; delete old.theme;
  assert.ok(validateBox(old).ok);
  assert.equal(themeOf(old), 0);
  assert.equal(normalizeBox(old).theme, 0);
  assert.equal(ok(placeItem(old, 'bell', 0, 0)).theme, 0);
  assert.equal(normalizeBox({ ...b, theme: 99 }).theme, 0);
  assert.equal(validateBox({ ...b, theme: 99 }).errors[0].code, 'BAD_THEME');
  const t3 = ok(setTheme(b, 3));
  assert.equal(boxSeed(t3), boxSeed(b));
  assert.equal(ok(placeItem(t3, 'bell', 0, 0)).theme, 3, '别的修改保留天气');
  assert.equal(remixBox({ ...t3, secret: false }).box.theme, 3, '拆开接着改保留天气');
});
