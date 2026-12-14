// node --test src/v2/music/test/clock.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClock } from '../clock.js';
import { buildPlan } from '../score.js';

test('起步 / 减速 / 恢复 / 换速：pos 与 timeAt 互逆、单调、连续', () => {
  const c = createClock();
  const r = 32 / 12;
  c.ramp(1.0, r, 8, r / 1.9);
  const { tEnd } = c.ramp(6.0, 0, 2);
  c.ramp(9.0, r, 2);
  c.ramp(12.0, 32 / 9, 2);
  let prev = -1;
  for (let t = 0; t < 20; t += 0.001) {
    const p = c.posAt(t);
    assert.ok(p >= prev - 1e-12, `不单调 t=${t}`);
    prev = p;
  }
  for (let p = 0.001; p < c.posAt(19); p += 0.37) {
    const t = c.timeAt(p);
    if (!Number.isFinite(t)) continue;
    assert.ok(Math.abs(c.posAt(t) - p) < 1e-9, `互逆误差 p=${p}`);
  }
  // 停住段：到不了的拍返回 Infinity
  assert.ok(Math.abs(c.posAt(tEnd) - c.posAt(8.9)) < 1e-9);
  assert.equal(c.rateAt(8.5), 0);
  // 起步：第一拍长约 1.9 倍
  const d0 = c.timeAt(1) - c.timeAt(0);
  assert.ok(Math.abs(d0 - 1.9 / r) < 0.2 / r, `起步拍长 ${d0}`);
});

test('暂停到 0 后，停住处之后的拍是 Infinity', () => {
  const c = createClock();
  c.ramp(0, 2, 0);
  const { tEnd, pEnd } = c.ramp(3, 0, 2);
  assert.ok(Math.abs(pEnd - 8) < 1e-9);
  assert.ok(c.timeAt(7.9) < tEnd && c.timeAt(7.9) > tEnd - 0.5);
  assert.equal(c.timeAt(8.01), Infinity);
});

test('buildPlan：空、雪多转小调、留白、耗时', () => {
  const e = buildPlan(null);
  assert.equal(e.anyGround, false);
  const snow = buildPlan({ ground: { sample: () => ({ type: 'snow' }) }, props: [] });
  assert.equal(snow.mode, 'minor');
  assert.ok(snow.sectors.every((s) => s.chord === 'i'));
  const half = buildPlan({ ground: { sample: (r, th) => ({ type: th < Math.PI ? 'grass' : 'none' }) }, props: [{ id: 1, kind: 'lamp', step: 20, band: 3 }] });
  assert.equal(half.sectors[6].type, 'none');
  assert.equal(half.sectors[6].ctxChord, 'I');
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) buildPlan({ ground: { sample: (r, th) => ({ type: r < 3 ? 'water' : 'grass', terrace: r < 2 }) }, props: Array.from({ length: 36 }, (_, k) => ({ id: k, kind: ['tree', 'stone', 'lamp', 'snowman'][k % 4], step: k % 32, band: k % 8 })) });
  const ms = (performance.now() - t0) / 200;
  assert.ok(ms < 5, `buildPlan ${ms} ms`);
});

test('发条走完（第六轮）：渐慢 + 滑停到整拍，终点那一拍到得了、再往后到不了', () => {
  const c = createClock();
  const r = 32 / 12, E = 132;
  c.ramp(0.2, r, 8, r / 1.9);
  const tr = c.timeAt(E - 8);
  c.ramp(tr, r * 0.45, 7);
  const t1 = c.timeAt(E - 1);
  c.ramp(t1, 0, E - c.posAt(t1));
  const tE = c.timeAt(E);
  assert.ok(Number.isFinite(tE), '终点拍到得了');
  assert.ok(Math.abs(c.posAt(tE + 5) - E) < 1e-9, '停在终点');
  assert.equal(c.timeAt(E + 0.01), Infinity);
  const lens = []; for (let q = E - 8; q < E; q++) lens.push(c.timeAt(q + 1) - c.timeAt(q));
  for (let i = 1; i < lens.length; i++) assert.ok(lens[i] >= lens[i - 1] - 1e-9, '越来越慢');
});
