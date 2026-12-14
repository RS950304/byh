import test from 'node:test';
import assert from 'node:assert/strict';
import { createBox } from '../src/core/state.js';
import { evaluate } from '../src/core/reactions.js';
import { wonderProgress } from '../src/core/wonder-progress.js';

const mk = (list) => ({ ...createBox(), items: list.map(([kind, ring, step]) => ({ kind, ring, step })) });
const run = (list) => { const b = mk(list); return wonderProgress(b, evaluate(b)); };
const of = (list, id) => run(list).filter((p) => p.id === id);

test('流星雨：两颗不算差一点，三颗差一点，四颗就成了', () => {
  const S = [['star', 0, 5], ['star', 2, 5], ['star', 4, 5], ['star', 6, 5]];
  assert.deepEqual(of(S.slice(0, 2), 'W3').map((p) => [p.have, p.need, p.near]), [[2, 4, false]]);
  assert.deepEqual(of(S.slice(0, 3), 'W3').map((p) => [p.have, p.near, p.members]), [[3, true, [0, 1, 2]]]);
  assert.equal(of(S, 'W3').length, 0);
  assert.deepEqual(of([...S.slice(0, 2), ['star', 4, 6]], 'W3').map((p) => p.have), [2, 1]);
});

test('节日树：小松三个状态缺一才算差一点', () => {
  const pine = ['pine', 3, 0], star = ['star', 3, 1], pond = ['pond', 4, 31], snow = ['snow', 2, 1];
  const one = of([pine, star], 'W1');
  assert.deepEqual(one.map((p) => [p.have, p.near]), [[1, false]]);
  const two = of([pine, star, snow], 'W1');
  assert.deepEqual(two.map((p) => [p.have, p.near, p.lacks]), [[2, true, ['grown']]]);
  const full = [pine, star, pond, snow];
  assert.ok(evaluate(mk(full)).wonderIds.includes('W1'));
  assert.equal(of(full, 'W1').length, 0);
});

test('极光：三块映光冰相连差一点，断开就不是', () => {
  const ponds = [['pond', 3, 31], ['pond', 3, 0], ['pond', 3, 1]];
  const cold = [['snow', 2, 0], ['snow', 2, 2]];
  const list = [...ponds, ...cold, ['star', 4, 0]];
  const ice = evaluate(mk(list)).items.filter((x) => x.states.includes('litIce')).length;
  assert.equal(ice, 3);
  assert.deepEqual(of(list, 'W2').map((p) => [p.have, p.need, p.near]), [[3, 4, true]]);
  assert.deepEqual(of([ponds[0], ponds[2], ...cold, ['star', 4, 0]], 'W2').filter((p) => p.near), []);
});

test('温泉：水面挨着一块暖石差一点；石头没热不算', () => {
  const base = [['pond', 3, 0], ['stone', 3, 31]];
  assert.equal(of(base, 'W4').length, 0);
  const warm = of([...base, ['lamp', 3, 30]], 'W4');
  assert.deepEqual(warm.map((p) => [p.have, p.need, p.near, p.members[0]]), [[1, 2, true, 0]]);
});

test('与存储顺序无关；同一状态标识不变，换了格位就变；不改入参', () => {
  const a = [['star', 0, 5], ['star', 2, 5], ['star', 4, 5]];
  const k = (l) => of(l, 'W3')[0].key;
  assert.equal(k(a), k([a[2], a[0], a[1]]));
  assert.notEqual(k(a), k([a[0], a[1], ['star', 6, 5]]));
  const b = mk(a), D = evaluate(b), s = JSON.stringify([b, D]);
  wonderProgress(b, D);
  assert.equal(JSON.stringify([b, D]), s);
  assert.deepEqual(run([]), []);
});
