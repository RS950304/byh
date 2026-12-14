import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, validateRules, RULES, WONDERS, catalog } from '../src/core/reactions.js';
import { createBox } from '../src/core/state.js';
import { cellKey } from '../src/core/grid.js';

// 评审文档的「圈 k」（圈 1 最内）= 本仓库 ring 8−k（ring 0 最外）
const Q = (k) => 8 - k;
const mk = (list, wires = []) => ({ ...createBox(), items: list.map(([kind, ring, step]) => ({ kind, ring, step })), wires });
const find = (r, ring, step) => r.items.find((x) => x.ring === ring && x.step === step);

// ring 4（半径 4.3）：同圈相邻拍相邻，隔一拍不相邻
describe('十二条反应各一个最小用例', () => {
  test('N1 融雪：暖挨着雪堆 → 变成水洼，刷音变水滴', () => {
    const r = evaluate(mk([['lamp', 4, 0], ['snow', 4, 1]]));
    const s = find(r, 4, 1);
    assert.equal(s.form, 'pond');
    assert.deepEqual(s.formPath, ['snow', 'pond']);
    assert.deepEqual(s.attrs, ['water']);
    assert.equal(s.voice, 'drip');
    assert.deepEqual(s.reactions, ['N1', 'N12'], '化出的水照样映出小灯（N12）');
    assert.deepEqual(s.partners.N1, [0]);
    assert.ok(find(r, 4, 0).involvedIn.includes('N1'));
  });

  test('N2 结冰：冷挨着水面 → 冰面，玻璃音；冰不再是水也不是冷', () => {
    const r = evaluate(mk([['snow', 4, 0], ['pond', 4, 1]]));
    const p = find(r, 4, 1);
    assert.equal(p.form, 'ice');
    assert.equal(p.voice, 'glass');
    assert.deepEqual(p.attrs, []);
    assert.deepEqual(p.reactions, ['N2']);
  });

  test('N2 否定：水同时挨着暖就不结冰（暖压冷）', () => {
    const r = evaluate(mk([['snow', 4, 0], ['pond', 4, 1], ['lamp', 4, 2]]));
    assert.equal(find(r, 4, 1).form, 'pond');
    assert.ok(!r.fired.includes('N2'));
    assert.equal(find(r, 4, 0).form, 'snow', '灯不挨着雪，雪还在');
  });

  test('N3 滋长：水挨着生 → 长大，叠三度', () => {
    const r = evaluate(mk([['pond', 4, 0], ['bell', 4, 1]]));
    const b = find(r, 4, 1);
    assert.ok(b.states.includes('grown'));
    assert.equal(b.sound.third, true);
    assert.deepEqual(b.reactions, ['N3']);
  });

  test('N3 蘑菇传水：水洼 → 蘑菇 → 蘑菇 → 铃兰', () => {
    const r = evaluate(mk([['pond', 4, 0], ['shroom', 4, 1], ['shroom', 4, 2], ['bell', 4, 3]]));
    for (const s of [1, 2, 3]) assert.ok(find(r, 4, s).states.includes('grown'), `step ${s}`);
    assert.deepEqual(find(r, 4, 1).scoped, { water: ['N3'] });
    assert.ok(!find(r, 4, 1).attrs.includes('water'), '蘑菇的水不是通用属性');
    assert.equal(r.longestChain, 3);
  });

  test('蘑菇的水只对植物生效：不出泉眼、不结冰、不让礼物蹦纸船', () => {
    const r = evaluate(mk([['pond', 4, 0], ['shroom', 4, 1], ['stone', 4, 2], ['gift', 2, 1], ['snow', 6, 1]]));
    const sh = find(r, 4, 1);
    assert.ok(sh.states.includes('grown'));
    assert.ok(!find(r, 4, 2).states.includes('waterfall'), '石头只挨着蘑菇，不出泉');
    assert.equal(find(r, 2, 1).pop, 'sprout');
    assert.equal(sh.form, 'shroom');
  });

  test('N4 挂霜：冷挨着生 → 挂霜，叠高八度、余音变短', () => {
    const r = evaluate(mk([['snow', 4, 0], ['bell', 4, 1]]));
    const b = find(r, 4, 1);
    assert.ok(b.states.includes('frosted'));
    assert.equal(b.sound.octaveUp, true);
    assert.equal(b.sound.staccato, true);
  });

  test('N4 否定：植物同时挨着暖 → 不挂霜、改聚萤火', () => {
    const r = evaluate(mk([['snow', 4, 0], ['bell', 4, 1], ['lamp', 4, 2]]));
    const b = find(r, 4, 1);
    assert.ok(!b.states.includes('frosted'));
    assert.ok(b.states.includes('fireflies'));
  });

  test('N5 点亮：光挨着生 → 叠五度；铃兰不传光，小松传光，星星上树顶', () => {
    const r1 = evaluate(mk([['star', 4, 0], ['bell', 4, 1], ['bell', 4, 2]]));
    assert.ok(find(r1, 4, 1).states.includes('lit'));
    assert.equal(find(r1, 4, 1).sound.fifth, true);
    assert.ok(!find(r1, 4, 2).states.includes('lit'));
    const r2 = evaluate(mk([['star', 4, 0], ['pine', 4, 1], ['pine', 4, 2], ['pine', 4, 3]]));
    for (const s of [1, 2, 3]) {
      assert.ok(find(r2, 4, s).states.includes('lit'));
      assert.ok(find(r2, 4, s).attrs.includes('light'));
    }
    assert.ok(find(r2, 4, 0).states.includes('topper'));
    assert.equal(find(r2, 4, 0).links.topperOf, 1);
    assert.equal(r2.longestChain, 3);
  });

  test('N6 暖意：暖挨着生 → 萤火，延音一拍', () => {
    const r = evaluate(mk([['lamp', 4, 0], ['bell', 4, 1]]));
    const b = find(r, 4, 1);
    assert.ok(b.states.includes('fireflies'));
    assert.equal(b.sound.hold, 1);
  });

  test('N7 传热：暖挨着苔石 → 暖石（暖不光）、低八度暖低音，可接力', () => {
    const r = evaluate(mk([['lamp', 4, 0], ['stone', 4, 1], ['stone', 4, 2], ['bell', 4, 3]]));
    for (const s of [1, 2]) {
      const st = find(r, 4, s);
      assert.ok(st.states.includes('warmStone'));
      assert.deepEqual(st.attrs, ['stone', 'warm']);
      assert.equal(st.voice, 'warmBass');
      assert.equal(st.octave, -1);
    }
    const b = find(r, 4, 3);
    assert.ok(b.states.includes('fireflies'), '暖石给暖');
    assert.ok(!b.states.includes('lit'), '暖石不给光');
  });

  test('N8 映光：光挨着冰 → 冰算光，四拍持续音', () => {
    const r = evaluate(mk([['star', 4, 0], ['pond', 4, 1], ['snow', 6, 1]]));
    const p = find(r, 4, 1);
    assert.equal(p.form, 'ice');
    assert.ok(p.states.includes('litIce'));
    assert.ok(p.attrs.includes('light'));
    assert.equal(p.sound.sustain, 4);
    assert.deepEqual(p.reactions, ['N2', 'N8']);
  });

  test('N9 风带声：风车的邻居带回声，两架回声两次，上限三次', () => {
    const one = evaluate(mk([['mill', 4, 0], ['bell', 4, 1]]));
    assert.deepEqual(find(one, 4, 1).sound.echo, { count: 1, interval: 2, gain: 0.5 });
    const two = evaluate(mk([['mill', 4, 0], ['bell', 4, 1], ['mill', 4, 2]]));
    assert.equal(find(two, 4, 1).sound.echo.count, 2);
    assert.equal(find(two, 4, 0).sound.echo, null, '两架风车互不相邻');
    // 最内圈一格周围摆四架
    const many = evaluate(mk([['bell', 7, 0], ['mill', 7, 1], ['mill', 7, 31], ['mill', 6, 0], ['mill', 5, 0]]));
    assert.equal(find(many, 7, 0).sound.echo.count, 3);
  });

  test('N10 拆礼物：七种蹦出物', () => {
    const cases = [
      [['snow', 4, 1]], 'snowman',
      [['star', 4, 1]], 'confetti',
      [['bell', 4, 1]], 'sprout',
      [['pond', 4, 1]], 'paperBoat',
      [['mill', 4, 1]], 'balloon',
      [['stone', 4, 1]], 'clayBird',
    ];
    for (let k = 0; k < cases.length; k += 2) {
      const r = evaluate(mk([['gift', 4, 0], ...cases[k]]));
      assert.equal(find(r, 4, 0).pop, cases[k + 1]);
      assert.ok(find(r, 4, 0).sound.grace.afterBeats === 0.5);
    }
    // 暖：用暖石（暖 + 石，暖排在石前面）
    const w = evaluate(mk([['lamp', 4, 0], ['stone', 4, 1], ['gift', 4, 2]]));
    assert.equal(find(w, 4, 2).pop, 'gingerbread');
    assert.equal(find(w, 4, 2).sound.grace.voice, 'celesta');
    // 小灯是暖 + 光，光排在暖前面
    assert.equal(find(evaluate(mk([['gift', 4, 0], ['lamp', 4, 1]])), 4, 0).pop, 'confetti');
  });

  test('N10 多个邻居：取最近的；一样近按 冷、光、生、水、暖、风、石', () => {
    // 铃兰 0.84 近于雪 1.2 → 小芽
    const near = evaluate(mk([['gift', 4, 0], ['bell', 4, 1], ['snow', 2, 0]]));
    assert.equal(find(near, 4, 0).pop, 'sprout');
    // 雪和铃兰一样近 → 冷优先
    const tie = evaluate(mk([['snow', 4, 0], ['gift', 4, 1], ['bell', 4, 2]]));
    assert.equal(find(tie, 4, 1).pop, 'snowman');
    // 只挨着另一个礼物盒：藏不算 → 不打开
    const gg = evaluate(mk([['gift', 4, 0], ['gift', 4, 1]]));
    assert.equal(find(gg, 4, 0).pop, null);
    assert.ok(!gg.fired.includes('N10'));
  });

  test('N11 泉眼：石挨着水面 → 每四拍自鸣，石头挂瀑布', () => {
    const r = evaluate(mk([['stone', 4, 0], ['pond', 4, 1]]));
    assert.deepEqual(find(r, 4, 1).sound.self, { period: 4, pattern: 'same' });
    assert.ok(find(r, 4, 1).states.includes('spring'));
    assert.ok(find(r, 4, 0).states.includes('waterfall'));
  });

  test('N12 倒影：光挨着水面 → 叠低八度，记下映的是谁', () => {
    const r = evaluate(mk([['star', 4, 0], ['pond', 4, 1]]));
    const p = find(r, 4, 1);
    assert.ok(p.states.includes('reflection'));
    assert.equal(p.sound.octaveDown, true);
    assert.equal(p.links.reflects, 0);
  });

  test('苔蔓延只是装饰：不算反应、不进图鉴', () => {
    const r = evaluate(mk([['stone', 4, 0], ['bell', 4, 1]]));
    assert.deepEqual(find(r, 4, 0).decor, ['moss']);
    assert.deepEqual(r.fired, []);
    assert.equal(r.events.length, 0);
    assert.equal(catalog().reactions.length, 12);
  });
});

test('三步连锁：灯、雪、铃兰排成一线 → 雪化成水，水让铃兰长大', () => {
  const r = evaluate(mk([['lamp', 4, 0], ['snow', 4, 1], ['bell', 4, 2]]));
  assert.equal(find(r, 4, 1).form, 'pond');
  const b = find(r, 4, 2);
  assert.ok(b.states.includes('grown'));
  assert.ok(!b.states.includes('frosted'), '雪已化，不挂霜');
  assert.deepEqual(r.events.map((e) => [e.rule, e.depth]), [['N1', 1], ['N3', 2], ['N12', 2]]);
  assert.equal(r.longestChain, 2);
});

describe('评审 2.7 四条连锁与「拿走关键东西后退回」', () => {
  const JIA = [['lamp', Q(4), 0], ['stone', Q(4), 1], ['stone', Q(4), 2], ['snow', Q(4), 3], ['bell', Q(4), 4]];
  test('连锁甲：一盏灯化了三格外的雪（四步）', () => {
    const r = evaluate(mk(JIA));
    assert.ok(find(r, 4, 1).states.includes('warmStone'));
    assert.ok(find(r, 4, 2).states.includes('warmStone'));
    assert.equal(find(r, 4, 3).form, 'pond');
    const b = find(r, 4, 4);
    assert.ok(b.states.includes('grown'));
    assert.equal(b.sound.third, true);
    assert.equal(r.longestChain, 4);
    assert.deepEqual(r.events.filter((e) => e.rule !== 'N11').map((e) => [e.rule, e.depth]), [['N7', 1], ['N7', 2], ['N1', 3], ['N3', 4]]);
  });
  test('连锁甲退回：拿走小灯 → 石头变凉、雪回来、铃兰改挂霜（高八度，无三度）', () => {
    const r = evaluate(mk(JIA.slice(1)));
    assert.ok(!find(r, 4, 1).states.includes('warmStone'));
    assert.equal(find(r, 4, 3).form, 'snow');
    const b = find(r, 4, 4);
    assert.ok(b.states.includes('frosted'));
    assert.equal(b.sound.third, false);
    assert.equal(b.sound.octaveUp, true);
  });

  const YI = [['star', Q(5), 8], ['pond', Q(5), 9], ['pine', Q(5), 10], ['pine', Q(5), 11], ['snow', Q(3), 9]];
  test('连锁乙：一颗星隔着冰点亮一排树（四步）', () => {
    const r = evaluate(mk(YI));
    const ice = find(r, 3, 9);
    assert.equal(ice.form, 'ice');
    assert.ok(ice.states.includes('litIce'));
    assert.equal(ice.sound.sustain, 4);
    for (const s of [10, 11]) {
      assert.ok(find(r, 3, s).states.includes('lit'));
      assert.equal(find(r, 3, s).sound.fifth, true);
    }
    assert.ok(!find(r, 3, 8).states.includes('topper'), '星星不挨着松');
    assert.equal(r.longestChain, 4);
  });
  test('连锁乙退回：星星换成小灯 → 冰化掉（不结冰）、两棵松全灭', () => {
    const r = evaluate(mk([['lamp', Q(5), 8], ...YI.slice(1)]));
    assert.equal(find(r, 3, 9).form, 'pond');
    assert.ok(find(r, 3, 9).states.includes('reflection'));
    for (const s of [10, 11]) assert.ok(!find(r, 3, s).states.includes('lit'));
  });
  test('连锁乙退回：拿走雪堆 → 冰化回水，星星只留倒影，两棵松全灭', () => {
    const r = evaluate(mk(YI.slice(0, 4)));
    const p = find(r, 3, 9);
    assert.equal(p.form, 'pond');
    assert.ok(p.states.includes('reflection'));
    for (const s of [10, 11]) assert.ok(!find(r, 3, s).states.includes('lit'));
  });

  const BING = [['pond', Q(4), 16], ['shroom', Q(4), 17], ['pine', Q(4), 18], ['star', Q(4), 19], ['snow', Q(2), 18]];
  test('连锁丙：节日树（蘑菇引水、星星点亮、雪挂霜 → W1）', () => {
    const r = evaluate(mk(BING));
    const pine = find(r, 4, 18);
    for (const s of ['grown', 'lit', 'frosted', 'festiveTree']) assert.ok(pine.states.includes(s), s);
    assert.ok(find(r, 4, 17).states.includes('grown'));
    assert.equal(find(r, 4, 16).form, 'pond', '雪碰不到水洼，水没被冻');
    assert.deepEqual(r.wonderIds, ['W1']);
    assert.ok(find(r, 4, 19).states.includes('topper'));
    assert.equal(r.longestChain, 2);
  });
  test('连锁丙退回：拿走蘑菇 → 松不再长大，节日树消失', () => {
    const r = evaluate(mk(BING.filter(([k]) => k !== 'shroom')));
    assert.ok(!find(r, 4, 18).states.includes('grown'));
    assert.deepEqual(r.wonderIds, []);
  });
  test('连锁丙反例：水洼直接挨着松、雪也挨着水洼 → 水被冻住浇不了树', () => {
    const r = evaluate(mk([['pond', 4, 17], ['pine', 4, 18], ['star', 4, 19], ['snow', 6, 18], ['snow', 6, 17]]));
    assert.equal(find(r, 4, 17).form, 'ice');
    assert.ok(!find(r, 4, 18).states.includes('grown'));
    assert.deepEqual(r.wonderIds, []);
  });

  const DING = [['lamp', Q(4), 24], ['stone', Q(4), 25], ['pond', Q(4), 26], ['stone', Q(4), 27], ['lamp', Q(4), 28]];
  test('连锁丁：温泉（两块暖石夹一眼泉 → W4）', () => {
    const r = evaluate(mk(DING));
    const p = find(r, 4, 26);
    assert.ok(p.states.includes('spring') && p.states.includes('hotSpring'));
    assert.deepEqual(p.sound.self, { period: 2, pattern: 'rootFifthLow' });
    assert.equal(r.reverb, true);
    assert.deepEqual(r.wonderIds, ['W4']);
  });
  test('连锁丁退回：只留一边的灯 → 普通泉眼，没有温泉', () => {
    const r = evaluate(mk(DING.slice(0, 4)));
    const p = find(r, 4, 26);
    assert.ok(p.states.includes('spring'));
    assert.ok(!p.states.includes('hotSpring'));
    assert.deepEqual(p.sound.self, { period: 4, pattern: 'same' });
    assert.equal(r.reverb, false);
  });
});

describe('奇观：成立与不成立', () => {
  // 四块水洼连成一段（ring 4 拍 0..3），每块外侧各一堆雪（ring 6 同拍），星星在 ring 4 拍 31
  const aurora = (n) => {
    const list = [['star', 4, 31]];
    for (let s = 0; s < n; s++) list.push(['pond', 4, s], ['snow', 6, s]);
    return mk(list);
  };
  test('W2 极光：四块映光的冰连成一段', () => {
    const r = evaluate(aurora(4));
    assert.deepEqual(r.wonderIds, ['W2']);
    const w = r.wonders.find((x) => x.id === 'W2');
    assert.equal(w.members.length, 4);
    assert.deepEqual(w.rings, [4]);
  });
  test('W2 不成立：只有三块', () => {
    assert.deepEqual(evaluate(aurora(3)).wonderIds, []);
  });
  test('W2 不成立：四块冰但没有光', () => {
    const b = aurora(4);
    b.items = b.items.filter((x) => x.kind !== 'star');
    assert.deepEqual(evaluate(b).wonderIds, []);
  });
  test('W1 不成立：缺挂霜', () => {
    const r = evaluate(mk([['pond', 4, 16], ['shroom', 4, 17], ['pine', 4, 18], ['star', 4, 19]]));
    assert.deepEqual(r.wonderIds, []);
  });
  test('W3 流星雨：同一拍四颗星；三颗或不同拍不成立', () => {
    const yes = evaluate(mk([['star', 0, 5], ['star', 2, 5], ['star', 4, 5], ['star', 6, 5]]));
    assert.deepEqual(yes.wonderIds, ['W3']);
    assert.equal(yes.wonders[0].step, 5);
    assert.equal(find(yes, 0, 5).sound.strum, 'up');
    assert.deepEqual(evaluate(mk([['star', 0, 5], ['star', 2, 5], ['star', 4, 5]])).wonderIds, []);
    assert.deepEqual(evaluate(mk([['star', 0, 5], ['star', 2, 5], ['star', 4, 5], ['star', 6, 6]])).wonderIds, []);
  });
  test('W4 不成立：两块普通苔石夹水（没被烤热）', () => {
    const r = evaluate(mk([['stone', 4, 25], ['pond', 4, 26], ['stone', 4, 27]]));
    assert.deepEqual(r.wonderIds, []);
    assert.ok(find(r, 4, 26).states.includes('spring'));
  });
});

test('泉眼上限：全盒最多三眼自鸣；温泉优先，其余按格位', () => {
  const pairs = (steps) => steps.flatMap((s) => [['pond', 4, s], ['stone', 4, s + 1]]);
  const r = evaluate(mk(pairs([0, 8, 16, 24])));
  const selfOn = r.items.filter((x) => x.sound.self).map((x) => x.step);
  assert.deepEqual(selfOn.sort((a, b) => a - b), [0, 8, 16]);
  assert.equal(find(r, 4, 24).selfMuted, true);
  assert.ok(find(r, 4, 24).states.includes('spring'), '画面保留');
  // 把拍 24 那眼做成温泉 → 它优先，拍 16 那眼让位
  const hot = evaluate(mk([...pairs([0, 8, 16]), ['lamp', 4, 22], ['stone', 4, 23], ['pond', 4, 24], ['stone', 4, 25], ['lamp', 4, 26]]));
  assert.ok(find(hot, 4, 24).sound.self);
  assert.equal(find(hot, 4, 16).selfMuted, true);
});

test('派生结果与东西的存储顺序无关', () => {
  const list = [
    ['lamp', 4, 0], ['stone', 4, 1], ['stone', 4, 2], ['snow', 4, 3], ['bell', 4, 4], ['mill', 2, 4],
    ['star', 3, 8], ['pond', 3, 9], ['pine', 3, 10], ['pine', 3, 11], ['snow', 5, 9], ['gift', 6, 9],
    ['pond', 4, 16], ['shroom', 4, 17], ['pine', 4, 18], ['star', 4, 19], ['snow', 6, 18],
    ['lamp', 4, 24], ['stone', 4, 25], ['pond', 4, 26], ['stone', 4, 27], ['lamp', 4, 28],
    ['star', 0, 12], ['star', 2, 12], ['star', 4, 12], ['star', 6, 12], ['gift', 7, 12],
  ];
  const canon = (box) => {
    const r = evaluate(box);
    const key = (i) => cellKey(box.items[i].ring, box.items[i].step);
    const items = Object.fromEntries(r.items.map((x) => [cellKey(x.ring, x.step), {
      ...x, index: undefined,
      partners: Object.fromEntries(Object.entries(x.partners).map(([k, v]) => [k, v.map(key).sort()])),
      links: Object.fromEntries(Object.entries(x.links).map(([k, v]) => [k, key(v)])),
    }]));
    const events = r.events.map((e) => `${e.rule}@${key(e.target)}<${e.partners.map(key).sort()}>d${e.depth}`).sort();
    const wonders = r.wonders.map((w) => `${w.id}:${w.members.map(key).sort()}`).sort();
    return { items, events, wonders, fired: r.fired, wonderIds: r.wonderIds, longestChain: r.longestChain, reverb: r.reverb };
  };
  const base = canon(mk(list));
  assert.deepEqual(base.wonderIds, ['W1', 'W3', 'W4']);
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let t = 0; t < 20; t++) {
    const sh = [...list];
    for (let i = sh.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [sh[i], sh[j]] = [sh[j], sh[i]]; }
    assert.deepEqual(canon(mk(sh)), base);
  }
});

test('表自检：发布的表合法；换形成环、否定条件引用后层属性都会被查出', () => {
  assert.deepEqual(validateRules(), { ok: true });
  const cyc = [
    { id: 'X1', layer: 1, target: { form: 'snow' }, partner: {}, form: { snow: 'pond' }, states: [] },
    { id: 'X2', layer: 1, target: { form: 'pond' }, partner: {}, form: { pond: 'snow' }, states: [] },
  ];
  const v = validateRules(cyc, []);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes('换形成环')));
  const neg = [...RULES.map((r) => (r.id === 'N2' ? { ...r, layer: 1 } : r))];
  assert.ok(validateRules(neg, WONDERS).errors.some((e) => e.includes('N2')));
});

test('迭代上限：坏表（换形成环）也会停下并报告未收敛', () => {
  const cyc = [
    { id: 'X1', layer: 1, target: { form: 'snow' }, partner: {}, form: { snow: 'pond' }, states: [] },
    { id: 'X2', layer: 1, target: { form: 'pond' }, partner: {}, form: { pond: 'snow' }, states: [] },
  ];
  const r = evaluate(mk([['snow', 4, 0], ['bell', 4, 1]]), { rules: cyc, wonders: [], maxRounds: 10 });
  assert.equal(r.converged, false);
  assert.equal(r.rounds, 10);
  assert.equal(evaluate(mk([['snow', 4, 0], ['bell', 4, 1]])).converged, true);
});

test('空盒子', () => {
  const r = evaluate(createBox());
  assert.deepEqual([r.items, r.events, r.wonders, r.fired, r.longestChain], [[], [], [], [], 0]);
});
