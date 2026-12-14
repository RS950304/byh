// [p24·加载] three 的 mergeVertices（examples/jsm/utils/BufferGeometryUtils.js，r170）的同式快算。
//   原版每个顶点把所有属性的量化整数拼成一条字符串（"123,-45,…,"）当键，放进普通对象里查重：松鼠一只就几万个顶点 × 十几个分量，
//   手机 4× 降速下三次合成要 1.3 秒，几乎全花在拼字符串、字符串哈希上。
//   这里换成：同样的量化（~~(v × hashMultiplier + hashAdditive)，常数同式算）→ 存进 Int32Array → 数值哈希 + 开放寻址表，
//   键相同 ⇔ 每个量化整数都相同 ⇔ 原版的字符串相同（同样的分量个数、同样的格式），所以合并关系、新顶点的顺序、写出的值、
//   结果几何（clone 原几何再换属性、setIndex 传普通数组）都和原版逐位相同。tests/merge-verts.test.js 拿原版比对。
//   不处理的情形（交错属性、属性和索引都没有的怪几何）直接交给原版。
import { mergeVertices as mergeVerticesThree } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const GET = ['getX', 'getY', 'getZ', 'getW'];
const SET = ['setX', 'setY', 'setZ', 'setW'];

export function mergeVertices(geometry, tolerance = 1e-4) {
  const names = Object.keys(geometry.attributes);
  for (const n of names) if (geometry.attributes[n].isInterleavedBufferAttribute) return mergeVerticesThree(geometry, tolerance);
  for (const n in geometry.morphAttributes) for (const a of geometry.morphAttributes[n]) if (a.isInterleavedBufferAttribute) return mergeVerticesThree(geometry, tolerance);
  tolerance = Math.max(tolerance, Number.EPSILON);
  const indices = geometry.getIndex();
  const positions = geometry.getAttribute('position');
  if (!indices && !positions) return mergeVerticesThree(geometry, tolerance);
  const vertexCount = indices ? indices.count : positions.count;
  // 与原版同式：量化常数
  const halfTolerance = tolerance * 0.5;
  const exponent = Math.log10(1 / tolerance);
  const hashMultiplier = Math.pow(10, exponent);
  const hashAdditive = halfTolerance * hashMultiplier;

  const attrs = names.map((n) => geometry.attributes[n]);
  let C = 0; for (const a of attrs) C += a.itemSize;            // 每个顶点的分量总数（= 原版字符串里的整数个数）
  // 量化后的键：唯一顶点按出现顺序存（第 k 个唯一顶点的键在 keys[k*C .. k*C+C)）
  let keys = new Int32Array(Math.max(16, Math.min(vertexCount, 1 << 16)) * C);
  const cur = new Int32Array(C);
  let cap = 1; while (cap < vertexCount * 2) cap <<= 1;          // 开放寻址表（装载率 ≤ 0.5）
  const table = new Int32Array(cap).fill(-1), mask = cap - 1;
  const srcOf = new Int32Array(vertexCount);                    // 唯一顶点 → 原顶点号（拷值用）
  const newIndices = new Array(vertexCount);
  let nextIndex = 0;
  // 读值：非归一化的普通数组直接读（= getX 的返回值）；归一化的走 getter（反归一化，和原版一样）
  const direct = attrs.map((a) => !a.normalized);
  for (let i = 0; i < vertexCount; i++) {
    const index = indices ? indices.getX(i) : i;
    let c = 0, h = 0x811c9dc5 | 0;
    for (let j = 0; j < attrs.length; j++) {
      const a = attrs[j], s = a.itemSize;
      if (direct[j]) {
        const arr = a.array, o = index * s;
        for (let k = 0; k < s; k++) { const q = ~~(arr[o + k] * hashMultiplier + hashAdditive); cur[c++] = q; h = Math.imul(h ^ q, 0x01000193); }
      } else {
        for (let k = 0; k < s; k++) { const q = ~~(a[GET[k]](index) * hashMultiplier + hashAdditive); cur[c++] = q; h = Math.imul(h ^ q, 0x01000193); }
      }
    }
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
    let slot = h & mask, found = -1;
    for (;;) {
      const v = table[slot];
      if (v < 0) break;
      const o = v * C;
      let eq = true;
      for (let k = 0; k < C; k++) if (keys[o + k] !== cur[k]) { eq = false; break; }
      if (eq) { found = v; break; }
      slot = (slot + 1) & mask;
    }
    if (found >= 0) { newIndices[i] = found; continue; }
    if ((nextIndex + 1) * C > keys.length) { const k2 = new Int32Array(Math.min(vertexCount, nextIndex * 2 + 16) * C); k2.set(keys); keys = k2; }
    keys.set(cur, nextIndex * C);
    table[slot] = nextIndex;
    srcOf[nextIndex] = index;
    newIndices[i] = nextIndex;
    nextIndex++;
  }
  // 结果：和原版一样先 clone 原几何，再按唯一顶点的顺序写属性（含变形目标）
  const result = geometry.clone();
  for (let j = 0; j < names.length; j++) {
    const name = names[j], a = attrs[j], s = a.itemSize;
    const out = new a.constructor(new a.array.constructor(nextIndex * s), s, a.normalized);
    if (direct[j]) {
      const src = a.array, dst = out.array;
      for (let v = 0; v < nextIndex; v++) { const so = srcOf[v] * s, d = v * s; for (let k = 0; k < s; k++) dst[d + k] = src[so + k]; }
    } else {
      for (let v = 0; v < nextIndex; v++) for (let k = 0; k < s; k++) out[SET[k]](v, a[GET[k]](srcOf[v]));
    }
    result.setAttribute(name, out);
    const morphs = geometry.morphAttributes[name];
    if (!morphs) continue;
    for (let m = 0; m < morphs.length; m++) {
      const ma = morphs[m], ms = ma.itemSize;
      // 原版的临时变形属性按「主属性的分量数」写（itemSize 不同时它只写前 s 个分量）——照它
      const mo = new ma.constructor(new ma.array.constructor(nextIndex * ms), ms, ma.normalized);
      if (!ma.normalized && !mo.normalized) {
        const src = ma.array, dst = mo.array;
        for (let v = 0; v < nextIndex; v++) { const so = srcOf[v] * ms, d = v * ms; for (let k = 0; k < s; k++) dst[d + k] = src[so + k]; }
      } else {
        for (let v = 0; v < nextIndex; v++) for (let k = 0; k < s; k++) mo[SET[k]](v, ma[GET[k]](srcOf[v]));
      }
      result.morphAttributes[name][m] = mo;
    }
  }
  result.setIndex(newIndices);
  return result;
}
