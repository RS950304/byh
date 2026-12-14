import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  schedule, lapSeconds, beatSeconds, beatToSeconds, secondsToBeat, turntableAngle,
  ringMidi, degreeMidi, midiToFreq, wireDelayBetween, LAP_SECONDS,
} from '../src/core/sequencer.js';
import { createBox } from '../src/core/state.js';

const mk = (list, wires = [], extra = {}) => ({ ...createBox(), ...extra, items: list.map(([kind, ring, step]) => ({ kind, ring, step })), wires });
const of = (sc, item) => sc.events.filter((e) => e.item === item);

test('速度三档与拍秒换算', () => {
  assert.deepEqual(LAP_SECONDS, [16, 12, 9]);
  assert.equal(lapSeconds(0), 16);
  assert.equal(beatSeconds(1), 12 / 32);
  assert.equal(beatToSeconds(8, 1), 3);
  assert.equal(secondsToBeat(3, 1), 8);
  for (const sp of [0, 1, 2]) assert.ok(Math.abs(secondsToBeat(beatToSeconds(13.5, sp), sp) - 13.5) < 1e-12);
  assert.ok(Math.abs(turntableAngle(4, 0) + Math.PI / 2) < 1e-12, '16 秒一圈，4 秒转了四分之一（顺时针为负）');
});

test('音高：五声与七声，外圈低内圈高，叠东西的八度', () => {
  assert.deepEqual([...Array(8).keys()].map((r) => ringMidi('penta', r)), [60, 62, 64, 67, 69, 72, 74, 76]);
  assert.deepEqual([...Array(8).keys()].map((r) => ringMidi('hepta', r)), [60, 62, 64, 65, 67, 69, 71, 72]);
  assert.equal(degreeMidi('hepta', -1), 59);
  assert.equal(midiToFreq(69), 440);
  assert.ok(Math.abs(midiToFreq(60) - 261.6256) < 1e-3);
  const sc = schedule(mk([['pine', 0, 0], ['star', 0, 1], ['bell', 7, 2]]));
  assert.deepEqual(sc.events.map((e) => e.midi), [48, 72, 76]);
  assert.ok(Math.abs(sc.events[0].freq - midiToFreq(48)) < 1e-9);
});

test('提灯：每样东西在自己那一拍响一次', () => {
  const sc = schedule(mk([['bell', 2, 0], ['bell', 3, 31], ['snow', 5, 16]]));
  assert.deepEqual(sc.events.map((e) => [e.beat, e.source, e.lapCarry]), [[0, 'lamp', 0], [16, 'lamp', 0], [31, 'lamp', 0]]);
  assert.equal(sc.byBeat.length, 32);
  assert.equal(sc.byBeat[16][0].kind, 'snow');
});

test('叠音：三度（五声隔一个音，越过顶圈也对）、五度、高八度、低八度', () => {
  // 最内圈 E5 挨着水 → 三度 = A5(81)
  const s1 = schedule(mk([['pond', 6, 3], ['bell', 7, 3]]));
  const b1 = of(s1, 1)[0];
  assert.deepEqual(b1.layers.map((l) => [l.type, l.midi]), [['third', 81]]);
  // 七声：C4 + 三度 = E4
  const s2 = schedule(mk([['pond', 2, 3], ['bell', 0, 3]], [], { scale: 'hepta' }));
  assert.deepEqual(of(s2, 1)[0].layers.map((l) => l.midi), [64]);
  // 星星挨着铃兰 → 五度；雪挨着铃兰 → 高八度；星星挨着水 → 水低八度
  const s3 = schedule(mk([['star', 4, 0], ['bell', 4, 1], ['snow', 4, 2], ['pond', 4, 31]]));
  const bell = of(s3, 1)[0];
  assert.deepEqual(bell.layers.map((l) => [l.type, l.midi - bell.midi]), [['fifth', 7], ['octaveUp', 12]]);
  assert.equal(bell.mods.staccato, true);
  const pond = of(s3, 3)[0];
  assert.deepEqual(pond.layers.map((l) => [l.type, l.midi - pond.midi]), [['octaveDown', -12]]);
});

test('线的延迟：clamp(round(距离/1.7), 1, 8)', () => {
  assert.equal(wireDelayBetween({ ring: 4, step: 0 }, { ring: 4, step: 1 }), 1, '再近也至少 1 拍');
  assert.equal(wireDelayBetween({ ring: 4, step: 0 }, { ring: 4, step: 8 }), 4);
  assert.equal(wireDelayBetween({ ring: 0, step: 0 }, { ring: 0, step: 16 }), 8, '直径最远 8 拍');
  for (let s = 0; s < 32; s++) for (let r = 0; r < 8; r++) {
    const d = wireDelayBetween({ ring: 0, step: 0 }, { ring: r, step: s });
    assert.ok(Number.isInteger(d) && d >= 1 && d <= 8);
  }
});

test('线：接力、一拖多、多对一，延迟累加，记录来源', () => {
  // a(4:0) → b(4:8) → c(4:16)，a 另拉一根到 d(4:4)；e(2:4) 也拉到 d
  const box = mk([['bell', 4, 0], ['bell', 4, 8], ['bell', 4, 16], ['bell', 4, 4], ['bell', 2, 4]],
    [{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 0, to: 3 }, { from: 4, to: 3 }]);
  const sc = schedule(box);
  assert.deepEqual(sc.wires.map((w) => w.delay), [4, 4, 2, 1]);
  const c = of(sc, 2).map((e) => [e.beat, e.source, e.origin, e.hops, e.delay]);
  assert.deepEqual(c, [[8, 'wire', 0, 2, 8], [12, 'wire', 1, 1, 4], [16, 'lamp', 2, 0, 0]]);
  const viaA = of(sc, 2).find((e) => e.hops === 2);
  assert.equal(viaA.from, 1);
  assert.equal(viaA.wire, 1);
  const d = of(sc, 3).map((e) => [e.beat, e.source, e.from]);
  assert.deepEqual(d, [[2, 'wire', 0], [4, 'lamp', null], [5, 'wire', 4]]);
});

test('线：跨圈的延迟记 lapCarry；与提灯同拍同音的去重', () => {
  const sc = schedule(mk([['bell', 0, 30], ['bell', 0, 14]], [{ from: 0, to: 1 }]));
  const w = of(sc, 1).find((e) => e.source === 'wire');
  assert.deepEqual([w.beat, w.lapCarry], [6, 1]);
  const dup = schedule(mk([['bell', 4, 0], ['bell', 4, 1]], [{ from: 0, to: 1 }]));
  assert.deepEqual(of(dup, 1).map((e) => e.source), ['lamp']);
});

test('线触发等同提灯触发：终点的回声照常带上', () => {
  const sc = schedule(mk([['bell', 0, 20], ['bell', 4, 1], ['mill', 4, 0], ['mill', 4, 2]], [{ from: 0, to: 1 }]));
  const ev = of(sc, 1);
  assert.equal(ev.length, 2);
  for (const e of ev) assert.deepEqual(e.mods.echo, { count: 2, interval: 2, gain: 0.5 });
});

test('泉眼每四拍自鸣（对齐自己的拍位），自鸣也会沿线传', () => {
  const sc = schedule(mk([['stone', 4, 0], ['pond', 4, 1], ['bell', 0, 20]], [{ from: 1, to: 2 }]));
  const p = of(sc, 1);
  assert.deepEqual(p.map((e) => [e.beat, e.source]), [[1, 'lamp'], [5, 'self'], [9, 'self'], [13, 'self'], [17, 'self'], [21, 'self'], [25, 'self'], [29, 'self']]);
  assert.deepEqual(p[1].mods.self, { period: 4, pattern: 'same', role: 'same' });
  const bellWire = of(sc, 2).filter((e) => e.source === 'wire');
  assert.equal(bellWire.length, 8);
});

test('温泉：每两拍、低八度、根音与五度交替；全局混响', () => {
  const sc = schedule(mk([['lamp', 4, 24], ['stone', 4, 25], ['pond', 4, 26], ['stone', 4, 27], ['lamp', 4, 28]]));
  const self = of(sc, 2).filter((e) => e.source === 'self');
  assert.equal(self.length, 16);
  const at = (b) => self.find((e) => e.beat === b);
  assert.equal(at(26).midi, 69 - 12);
  assert.equal(at(28).midi, 69 - 12 + 7);
  assert.equal(at(30).midi, 69 - 12);
  assert.equal(at(26).mods.self.role, 'root');
  const lamp = of(sc, 2).find((e) => e.source === 'lamp');
  assert.equal(lamp.midi, 69);
  assert.equal(sc.reverb, true);
});

test('持续音：同时最多两个，新的来了截掉最早的', () => {
  // 三块映光的冰（拍 0、1、2），不够极光
  const list = [['star', 4, 31]];
  for (let s = 0; s < 3; s++) list.push(['pond', 4, s], ['snow', 6, s]);
  const sc = schedule(mk(list));
  const sus = sc.events.filter((e) => e.mods.sustain > 0 || e.kind === 'pond').map((e) => [e.beat, e.mods.sustain]);
  assert.deepEqual(sus, [[0, 2], [1, 4], [2, 4]]);
  // 任何时刻同时响着的持续音 ≤ 2
  for (let t = 0; t < 32; t += 0.5) {
    const n = sc.events.filter((e) => e.mods.sustain > 0 && t >= e.beat && t < e.beat + e.mods.sustain).length;
    assert.ok(n <= 2, `t=${t} 有 ${n} 个`);
  }
});

test('极光：一条持续和弦，成员冰不再各自持续', () => {
  const list = [['star', 4, 31]];
  for (let s = 0; s < 4; s++) list.push(['pond', 4, s], ['snow', 6, s]);
  const sc = schedule(mk(list));
  assert.equal(sc.drones.length, 1);
  assert.deepEqual(sc.drones[0].midis, [69]);
  assert.equal(sc.drones[0].voice, 'auroraPad');
  assert.ok(sc.events.every((e) => e.mods.sustain === 0));
});

test('节日树：每圈开头一串上行主和弦琶音', () => {
  const sc = schedule(mk([['pond', 4, 16], ['shroom', 4, 17], ['pine', 4, 18], ['star', 4, 19], ['snow', 6, 18]]));
  assert.deepEqual(sc.specials, [{ type: 'arpeggio', beat: 0, voice: 'xylophone', midis: [48, 52, 55, 60], items: [2] }]);
});

test('流星雨：同拍四颗星的提灯事件向上扫', () => {
  const sc = schedule(mk([['star', 0, 5], ['star', 2, 5], ['star', 4, 5], ['star', 6, 5]]));
  assert.equal(sc.byBeat[5].length, 4);
  assert.ok(sc.byBeat[5].every((e) => e.mods.strum === 'up'));
});

test('礼物盒：正拍一声咚，半拍后从下方一级上行的装饰音', () => {
  const sc = schedule(mk([['gift', 4, 0], ['snow', 4, 1]]));
  const g = of(sc, 0)[0];
  assert.equal(g.midi, 69 - 12);
  assert.deepEqual(g.mods.grace, { afterBeats: 0.5, voice: 'brush', midi: 69, fromMidi: 67 });
});

test('换音色：融雪与暖石标记 voiceChanged', () => {
  const sc = schedule(mk([['lamp', 4, 0], ['stone', 4, 1], ['snow', 4, 2]]));
  const [lamp, stone, snow] = [0, 1, 2].map((i) => of(sc, i)[0]);
  assert.equal(lamp.mods.voiceChanged, false);
  assert.deepEqual([stone.voice, stone.mods.voiceChanged, stone.midi], ['warmBass', true, 69 - 12]);
  assert.deepEqual([snow.voice, snow.form, snow.mods.voiceChanged], ['drip', 'pond', true]);
});

test('排程确定：同一盒子两次结果完全相同', () => {
  const box = mk([['lamp', 4, 0], ['stone', 4, 1], ['snow', 4, 2], ['bell', 4, 3], ['mill', 2, 3]], [{ from: 3, to: 0 }]);
  assert.deepEqual(schedule(box), schedule(box));
});
