// [sq4·2b] 诊断（node 直接跑 sculpt.js 的 prepTorso）：补洞后的躯干 —— 洞数、边界边（应为 0 = 封闭）、重合反向的双层皮（应为 0）、补的皮里法线翻转
import fs from 'node:fs';
import * as THREE from 'three';
import { parseN4D, prepTorso } from '../../companion/sculpt.js';
const buf = fs.readFileSync(new URL('../../../../public/companion/squirrel-n4d.bin', import.meta.url));
const d = parseN4D(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const t0 = performance.now(); const T = prepTorso(d.torso); const ms = performance.now() - t0;
const P = T.geo.attributes.position, N = T.geo.attributes.normal, I = T.geo.index.array;
const E = new Map(); for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e], b = I[t + (e + 1) % 3], key = Math.min(a, b) * 1e6 + Math.max(a, b); E.set(key, (E.get(key) || 0) + 1); }
let open = 0, nonman = 0; for (const c of E.values()) { if (c === 1) open++; if (c > 2) nonman++; }
const idxs = []; for (let i = 0; i < P.count; i++) if (T.fillW[i] > 0) idxs.push(i);
let pairs = 0; const a = new THREE.Vector3(), b = new THREE.Vector3(), na = new THREE.Vector3(), nb = new THREE.Vector3();
for (const i of idxs) { a.fromBufferAttribute(P, i); na.fromBufferAttribute(N, i); for (let j = 0; j < P.count; j++) { if (j === i) continue; b.fromBufferAttribute(P, j); if (a.distanceTo(b) > 0.0018) continue; nb.fromBufferAttribute(N, j); if (na.dot(nb) < 0) pairs++; } }
// 法线朝外：补的皮的法线和「离竖轴的水平方向」同向
let inward = 0; for (const i of idxs) { a.fromBufferAttribute(P, i); na.fromBufferAttribute(N, i); if (T.fillW[i] === 1 && na.x * a.x + na.z * a.z < 0) inward++; }
console.log(JSON.stringify({ ms: +ms.toFixed(1), verts: P.count, tris: I.length / 3, holes: T.holes, openEdges: open, nonManifoldEdges: nonman, doubleLayerPairs: pairs, patchVertsFacingInward: inward }));
// 每个洞：洞边的位置范围（N4D 单位）
{
  const k = 0.45, seen = new Set(), loopsInfo = [];
  const cut = []; // 复算洞边：只被一个原三角形 + 一个补皮三角形共用的边上的原顶点（fillW 0.6 那圈的内侧）
  for (let i = 0; i < P.count; i++) if (T.fillW[i] === 1) { a.fromBufferAttribute(P, i); cut.push(a.clone().divideScalar(k)); }
  const bins = {}; for (const v of cut) { const key = `${Math.sign(v.x)}|${v.y > 0.25 ? 'arm' : 'foot'}`; (bins[key] = bins[key] || []).push(v); }
  for (const [key, vs] of Object.entries(bins)) { const mn = vs.reduce((m, v) => m.min(v), vs[0].clone()), mx = vs.reduce((m, v) => m.max(v), vs[0].clone()); console.log(key, vs.length, mn.toArray().map((x) => +x.toFixed(2)), mx.toArray().map((x) => +x.toFixed(2))); }
  // 双层的位置
  const where = []; for (const i of idxs) { a.fromBufferAttribute(P, i); na.fromBufferAttribute(N, i); for (let j = 0; j < P.count; j++) { if (j === i) continue; b.fromBufferAttribute(P, j); if (a.distanceTo(b) > 0.0018) continue; nb.fromBufferAttribute(N, j); if (na.dot(nb) < 0 && where.length < 8) where.push(a.clone().divideScalar(k).toArray().map((x) => +x.toFixed(2))); } }
  console.log('double layer at', JSON.stringify(where));
}
