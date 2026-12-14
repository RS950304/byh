import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RINGS, STEPS, CELLS, ADJACENT_DIST, ringRadius, cellToLocal, localToCell, cellDistance,
  isAdjacent, neighborsOf, cellFromIndex, isValidCell, neighborCountByRing,
} from '../src/core/grid.js';

const all = Array.from({ length: CELLS }, (_, i) => cellFromIndex(i));

test('圈半径：ring 0 最外 6.7，ring 7 最内 2.5，间隔 0.6', () => {
  assert.equal(ringRadius(0), 6.7);
  assert.equal(ringRadius(7), 2.5);
  for (let r = 1; r < RINGS; r++) assert.ok(Math.abs(ringRadius(r - 1) - ringRadius(r) - 0.6) < 1e-12);
});

test('角度约定：step 0 在 +z，step 8 在 +x', () => {
  const a = cellToLocal(0, 0);
  assert.ok(Math.abs(a.x) < 1e-12 && Math.abs(a.z - 6.7) < 1e-12);
  const b = cellToLocal(0, 8);
  assert.ok(Math.abs(b.x - 6.7) < 1e-12 && Math.abs(b.z) < 1e-9);
});

test('格位 ↔ 坐标往返（全部 256 格，含小偏移）', () => {
  for (const c of all) {
    const p = cellToLocal(c.ring, c.step);
    const back = localToCell(p.x, p.z);
    assert.deepEqual([back.ring, back.step], [c.ring, c.step]);
    assert.ok(back.dist < 1e-9);
    const off = localToCell(p.x + 0.1, p.z - 0.1);
    assert.deepEqual([off.ring, off.step], [c.ring, c.step]);
  }
});

test('相邻判定对称，且与 neighborsOf 一致，自己不与自己相邻', () => {
  for (const a of all) {
    assert.equal(isAdjacent(a, a), false);
    const ns = new Set(neighborsOf(a.ring, a.step).map((c) => `${c.ring}:${c.step}`));
    for (const b of all) {
      assert.equal(isAdjacent(a, b), isAdjacent(b, a));
      assert.equal(isAdjacent(a, b), ns.has(`${b.ring}:${b.step}`));
      assert.ok(Math.abs(cellDistance(a, b) - cellDistance(b, a)) < 1e-12);
    }
  }
});

test('阈值 1.35：同拍隔一圈相邻、隔两圈不相邻；最外圈左右相邻、斜对角不相邻', () => {
  assert.equal(ADJACENT_DIST, 1.35);
  assert.ok(isAdjacent({ ring: 3, step: 5 }, { ring: 5, step: 5 }));
  assert.ok(!isAdjacent({ ring: 3, step: 5 }, { ring: 6, step: 5 }));
  assert.ok(isAdjacent({ ring: 0, step: 0 }, { ring: 0, step: 1 }));
  assert.ok(isAdjacent({ ring: 0, step: 0 }, { ring: 0, step: 31 }), '跨 0/31 也相邻');
  assert.ok(!isAdjacent({ ring: 0, step: 0 }, { ring: 1, step: 1 }));
  // 圈 4（r=4.3）隔一拍不相邻
  assert.ok(!isAdjacent({ ring: 4, step: 0 }, { ring: 4, step: 2 }));
  // 最内圈隔两拍仍相邻
  assert.ok(isAdjacent({ ring: 7, step: 0 }, { ring: 7, step: 2 }));
});

test('没有任何一对格位的距离贴着阈值（浮点安全边距 > 0.005）', () => {
  let min = Infinity;
  for (const a of all) for (const b of all) if (a !== b) min = Math.min(min, Math.abs(cellDistance(a, b) - ADJACENT_DIST));
  assert.ok(min > 0.005, `最近 ${min}`);
});

test('内圈相邻数多于最外圈（预期行为）', () => {
  const n = neighborCountByRing();
  assert.deepEqual(n, [4, 7, 10, 10, 10, 12, 13, 12]);
  assert.ok(n[7] > n[0]);
});

test('isValidCell 边界', () => {
  assert.ok(isValidCell(0, 0) && isValidCell(7, 31));
  for (const [r, s] of [[-1, 0], [8, 0], [0, 32], [0, -1], [1.5, 0], [0, '1']]) assert.equal(isValidCell(r, s), false);
  assert.equal(STEPS, 32);
});
