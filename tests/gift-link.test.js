// [fb·p1] 人格只给做的人看（12-05）：新送出的礼物链接不再写人格戳；老链接（带戳）照样能开，戳被忽略或只用来画蜡印。
//   node --test tests/gift-link.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeBox3, decodeBox3 } from '../src/v2/data/codec3.js';
import { giftText, giftTitle, giftLead } from '../src/v2/ui/gift-share.js';

// 12-05 之前真实送出的一条链接（p7-feedback/share/boxes.json「newbie」，带人格戳 index 13）
const OLD_STAMPED = 'A0WDe4EHoM4j1khqPUH0UAy0iAQ73zj5JEd4ul8Lj_w-KY17-mMwTf8qtE9mM62Yi-2S9COTYIVISSKqy9LmigapG_bF5u2SjZDV8IE2TRpCw9wT_xmhGnLWZi9dj8qKad8h4xPTvaUrhZ7nltzG2T4wo3o09_EGM9H0yzUgBpp7cc0eiTlOLOEapNoKd7B6eMkNrJRucn-CG9Uud-1FCj1pEk-xCD7v7AZRHgARSgPxR_imlksIEkAgFuGGTwqqWIBz';

test('老链接带人格戳：照样解码，盒子内容不受戳影响', () => {
  const d = decodeBox3(OLD_STAMPED);
  assert.equal(d.ok, true);
  assert.deepEqual(d.box.persona, { v: 1, index: 13 });
  // 原样再编码（存盘 / 收礼页自己解码走的路）逐字节不变
  assert.equal(encodeBox3({ ...d.box }), OLD_STAMPED);
  // 去掉戳（新链接的写法）：其余字段一模一样，只是没有 persona
  const fresh = encodeBox3({ ...d.box, persona: null });
  assert.ok(fresh.length < OLD_STAMPED.length);
  const f = decodeBox3(fresh);
  assert.equal(f.ok, true);
  assert.equal(f.box.persona, null);
  const strip = (b) => ({ ...b, persona: null });
  assert.deepEqual(strip(f.box), strip(d.box));
});

test('新链接没有戳：去掉戳前后盒子一样（人格 v2 只在做盒子的人本机现算，不进链接）', () => {
  const d = decodeBox3(OLD_STAMPED);
  const f = decodeBox3(encodeBox3({ ...d.box, persona: null }));
  assert.deepEqual(f.box.grid, d.box.grid);
  assert.deepEqual(f.box.props, d.box.props);
});

test('带信 + 戳 + 歌的老礼物链接往返；新写法去掉戳后信和歌都在', () => {
  const d = decodeBox3(OLD_STAMPED).box;
  const old = encodeBox3({ ...d, letter: { to: '小满', text: '圣诞快乐', from: '阿树' }, song: 2 });
  const o = decodeBox3(old);
  assert.equal(o.ok, true);
  assert.deepEqual([o.box.letter.to, o.box.letter.from, o.box.persona, o.box.song], ['小满', '阿树', { v: 1, index: 13 }, 2]);
  const n = decodeBox3(encodeBox3({ ...o.box, persona: null }));
  assert.deepEqual([n.box.letter.text, n.box.persona, n.box.song], ['圣诞快乐', null, 2]);
});

test('复制文案：第一行署名，链接单独一行且是最后一行；标题按称呼', () => {
  const url = 'https://example.com/v2.html#A0abc';
  const t = giftText({ from: '阿森', to: '小雨' }, url);
  const lines = t.split('\n');
  assert.deepEqual(lines, ['🎁 阿森给你封了一只八音盒，拆开听听：', url]);
  assert.equal(giftLead({}), '🎁 有人给你封了一只八音盒，拆开听听：');
  assert.equal(giftTitle({ to: '小雨' }), '给小雨的八音盒');
  assert.equal(giftTitle({ to: '  ' }), '一只八音盒');
  assert.equal(giftTitle(null), '一只八音盒');
});
