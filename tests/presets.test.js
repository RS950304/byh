import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SONGS, songBox, READY_BOXES, readyBox } from '../src/core/presets.js';
import { validateBox, createBox } from '../src/core/state.js';
import { evaluate } from '../src/core/reactions.js';
import { schedule } from '../src/core/sequencer.js';
import { encodeBox, decodeBox } from '../src/core/codec.js';

// 期望旋律（MIDI，按拍排列），逐首对照谱子写死
const MELODY = {
  'jingle-bells': [[0, 64], [2, 64], [4, 64], [8, 64], [10, 64], [12, 64], [16, 64], [18, 67], [20, 60], [23, 62], [24, 64]],
  // 圣诞夜：Deck the Halls 前 4 小节（4/4，C 大调，八分音符为一拍）
  // G. F E D | C D E C | D E F D E. D | C B C
  'christmas-eve': [[0, 67], [3, 65], [4, 64], [6, 62], [8, 60], [10, 62], [12, 64], [14, 60],
    [16, 62], [17, 64], [18, 65], [19, 62], [20, 64], [23, 62], [24, 60], [26, 59], [28, 60]],
  'silent-night': [[0, 67], [3, 69], [4, 67], [6, 64], [12, 67], [15, 69], [16, 67], [18, 64]],
  'we-wish-you': [[0, 55], [2, 60], [4, 60], [5, 62], [6, 60], [7, 59], [8, 57], [10, 57], [12, 57],
    [14, 62], [16, 62], [17, 64], [18, 62], [19, 60], [20, 59], [22, 55]],
};

test('三首曲子：都能通过校验，七声音阶，一圈 32 拍放得下，旋律与谱一致', () => {
  assert.equal(SONGS.length, 3);
  for (const s of SONGS) {
    const b = songBox(s.id);
    assert.ok(validateBox(b).ok, s.id);
    assert.equal(b.scale, 'hepta');
    assert.ok(s.bars && s.credit);
    const sc = schedule(b);
    assert.deepEqual(sc.events.map((e) => [e.beat, e.midi]), MELODY[s.id], s.id);
    // 曲子里不该意外起反应（反应只加不改，但现成曲子要干净）
    assert.equal(evaluate(b).events.length, 0, `${s.id} 起了反应`);
  }
  assert.equal(songBox('nope'), null);
});

test('铺曲子保留信、保密与改自', () => {
  const base = { ...createBox(), letter: { to: '小雨', text: '听', from: '阿哲' }, secret: false, remixOf: '某某' };
  const b = songBox('silent-night', base);
  assert.deepEqual([b.letter, b.secret, b.remixOf], [base.letter, false, '某某']);
  assert.equal(base.items.length, 0, '不改原盒子');
});

test('四个现成盒子：通过校验，各至少演示两条反应、有线、有两步以上的连锁、任意四分之一圈有光', () => {
  assert.equal(READY_BOXES.length, 4);
  assert.equal(READY_BOXES[0].id, 'christmas-eve', '圣诞夜排第一');
  for (const r of READY_BOXES) {
    const b = readyBox(r.id);
    assert.ok(validateBox(b).ok, r.id);
    const d = evaluate(b);
    assert.ok(d.fired.length >= 2, `${r.id}: ${d.fired}`);
    for (const id of r.demonstrates) assert.ok(d.fired.includes(id), `${r.id} 应演示 ${id}`);
    assert.ok(b.wires.length >= 1);
    assert.ok(d.longestChain >= 2, `${r.id} 连锁 ${d.longestChain}`);
    assert.deepEqual(d.wonderIds, r.id === 'christmas-eve' ? ['W1'] : [], '只有圣诞夜带节日树，其余不剧透奇观');
    const lit = new Set(d.items.filter((x) => x.kind === 'lamp' || x.kind === 'star' || x.attrs.includes('light') || x.states.includes('lit')).map((x) => x.step));
    for (let s = 0; s < 32; s++) assert.ok(Array.from({ length: 8 }, (_, k) => (s + k) % 32).some((x) => lit.has(x)), `${r.id} 从第 ${s} 拍起四分之一圈没有光`);
    assert.deepEqual(decodeBox(encodeBox(b)).box, b);
  }
  const a = readyBox('thaw');
  a.items.pop();
  assert.equal(readyBox('thaw').items.length, 21, 'readyBox 返回副本');
});

test('圣诞夜：旋律逐音与谱一致，反应只加不改', () => {
  const r = READY_BOXES[0];
  const b = readyBox(r.id);
  const ev = schedule(b).events.filter((e) => e.source === 'lamp' && e.item < r.melody);
  assert.deepEqual(ev.map((e) => [e.beat, e.midi]).sort((x, y) => x[0] - y[0]), MELODY['christmas-eve']);
});

test('四个现成盒子各用一种天气；前 6 秒内必有一处两步以上的连锁走到灯下', () => {
  assert.deepEqual(READY_BOXES.map((r) => r.box.theme), [0, 1, 2, 3]);
  for (const r of READY_BOXES) {
    const b = readyBox(r.id), d = evaluate(b), beat = schedule(b).beatSeconds;
    const ok = d.events.some((e) => e.depth >= 2 && b.items[e.target].step * beat <= 6);
    assert.ok(ok, r.id);
  }
});

test('三个旧盒子：铃兰的旋律没有动', () => {
  const bells = (id) => readyBox(id).items.filter((x) => x.kind === 'bell').map((x) => [x.ring, x.step]);
  assert.deepEqual(bells('thaw'), [[4, 4], [2, 8], [2, 12], [1, 16], [3, 20], [2, 24], [0, 28]]);
  assert.deepEqual(bells('one-star'), [[1, 0], [1, 4], [2, 16], [1, 20], [0, 24]]);
  assert.deepEqual(bells('spring'), [[4, 18], [2, 0], [2, 4], [3, 8], [1, 24], [2, 28]]);
});
