// [p24·加载] lab/mergeVerts.js 的快版 mergeVertices 必须和 three r170 原版逐位相同（属性、变形目标、索引、顶点顺序）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeVertices as orig } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeVertices as fast } from '../lab/mergeVerts.js';
import { lumpSphere, lathe, sweep } from '../lab/props/kit.js';

function same(a, b, tag) {
  assert.deepEqual(Object.keys(b.attributes), Object.keys(a.attributes), tag + ' 属性名');
  for (const k of Object.keys(a.attributes)) {
    const x = a.attributes[k], y = b.attributes[k];
    assert.equal(y.array.constructor, x.array.constructor, tag + ' ' + k + ' 类型');
    assert.equal(y.itemSize, x.itemSize); assert.equal(y.normalized, x.normalized);
    assert.ok(Buffer.from(x.array.buffer, x.array.byteOffset, x.array.byteLength).equals(Buffer.from(y.array.buffer, y.array.byteOffset, y.array.byteLength)), tag + ' ' + k + ' 字节');
  }
  assert.deepEqual(Object.keys(b.morphAttributes), Object.keys(a.morphAttributes));
  for (const k of Object.keys(a.morphAttributes)) {
    assert.equal(b.morphAttributes[k].length, a.morphAttributes[k].length);
    a.morphAttributes[k].forEach((x, i) => { const y = b.morphAttributes[k][i]; assert.ok(Buffer.from(x.array.buffer, x.array.byteOffset, x.array.byteLength).equals(Buffer.from(y.array.buffer, y.array.byteOffset, y.array.byteLength)), tag + ' morph ' + k); });
  }
  assert.equal(b.index.array.constructor, a.index.array.constructor, tag + ' 索引类型');
  assert.deepEqual(Array.from(b.index.array), Array.from(a.index.array), tag + ' 索引');
  assert.deepEqual(b.groups, a.groups);
}
const rnd = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

test('快版 mergeVertices 与 three 原版逐位相同：球、车削、扫掠（多种容差）', () => {
  const gs = [new THREE.SphereGeometry(1, 24, 16).toNonIndexed(), new THREE.TorusKnotGeometry(1, 0.3, 64, 8), lathe([[0, 0], [0.3, 0.2], [0.2, 0.6], [0, 0.8]], 12),
    sweep(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.3, 0.5, 0.1), new THREE.Vector3(0.1, 1, 0.4)]), { segs: 12, radial: 6, rw: 0.05 })];
  for (const [i, g] of gs.entries()) for (const tol of [1e-4, 1e-5, 1e-6, 0.01]) same(orig(g, tol), fast(g, tol), `g${i} tol${tol}`);
  same(orig(gs[0]), fast(gs[0]), 'default');
});

test('快版：带变形目标、归一化属性、索引输入、重复顶点', () => {
  const R = rnd(7);
  const g = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3).toNonIndexed();
  const n = g.attributes.position.count;
  const c = new Uint8Array(n * 4); for (let i = 0; i < n * 4; i++) c[i] = Math.floor(R() * 3) * 100;
  g.setAttribute('color', new THREE.BufferAttribute(c, 4, true));
  g.morphAttributes.position = [new THREE.BufferAttribute(g.attributes.position.array.map((v) => v * 1.1), 3), new THREE.BufferAttribute(g.attributes.position.array.map((v) => v - 0.2), 3)];
  g.morphAttributes.normal = [new THREE.BufferAttribute(new Float32Array(g.attributes.normal.array), 3)];
  same(orig(g, 1e-6), fast(g, 1e-6), 'morph+norm');
  const idx = new THREE.SphereGeometry(1, 10, 6); same(orig(idx), fast(idx), 'indexed');
  // 大量完全重复 + 差一点点的顶点（量化边界）
  const P = new Float32Array(3000 * 3); for (let i = 0; i < P.length; i++) P[i] = Math.round(R() * 20) / 20 + (R() < 0.3 ? 4e-7 : 0);
  const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(P, 3));
  for (const tol of [1e-6, 1e-5, 1e-3]) same(orig(q, tol), fast(q, tol), 'dups ' + tol);
});

test('快版：lumpSphere（项目里最常用的那条）', () => {
  for (const d of [0, 1, 2, 3]) for (const seed of [1, 5, 11]) {
    const g = lumpSphere(1, { detail: d, amp: 0.03, seed });
    const raw = g.toNonIndexed();
    same(orig(raw, 1e-5), fast(raw, 1e-5), `lump d${d} s${seed}`);
  }
});
