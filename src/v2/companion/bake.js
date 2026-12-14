// [p24·加载] 松鼠几何的离线烘焙格式（squirrel.js 的 squirrelGeo 结果 ⇄ 一个二进制文件）。
//   为什么：松鼠的几何（N4D 雕刻件 → 躯干 / 头的合并焊点、尾巴绑骨、四肢、回索引、形变目标）每次打开页面都在主线程上现算，
//   手机 4× 降速约 3–4 秒；结果只取决于代码和 N4D 资产，构建时算一次存成二进制，运行时下载（public/companion/squirrel-bake-{hi,lo}.bin）。
//   要求：解出来的几何和现算的逐字节相同（属性、变形目标、索引、包围体、蒙皮数据、撑点、眼 / 耳位置……全部原样双精度 / 原类型）。
//   版本：文件头记着烘焙时的「源码指纹」（vite.config.js 的 squirrelBake 插件按 squirrel.js 及其依赖、N4D 资产、three 版本算），
//   运行时和本包的指纹（__SQ_BAKE_VER__）对不上、或文件取不到、或解析出错 → 回到现算（squirrel.js），画面一样，只是慢。
//
// 格式：'SQB1' | u32 头长 | 头（JSON，UTF-8，补齐到 4 字节） | 若干数据块（每块补齐到 4 字节）
//   头：{ ver, low, blobs: [[类型, 字节偏移, 元素个数, 同某块]...], data: <结构，类型化数组用 { $: 块号 } 引用、THREE 对象用 { $g / $v } 标记> }
//   体积（线上 gzip）：内容完全相同的数组只存一份（形变目标里的法线 = 原法线等；解开时各给一份拷贝，蒙皮改一份不影响另一份）；
//   多字节的数组按字节拆成「第 0 字节面、第 1 字节面……」存（字节洗牌，浮点数的指数 / 高位字节排在一起，gzip 压得多），解开时洗回来。
//   电脑款约 0.43 MB、手机款约 0.37 MB（gzip 后），原样 Float32 直接 gzip 是 0.64 / 0.53 MB。
import * as THREE from 'three';

const TYPES = { Float32Array, Float64Array, Uint16Array, Uint32Array, Int32Array, Uint8Array, Int16Array, Int8Array };

/** 把 squirrelGeo 的结果编码成 ArrayBuffer */
export function encodeBake(data, { ver, low }) {
  const blobs = [];
  const blob = (ta) => { blobs.push(ta); return { $: blobs.length - 1 }; };
  const attr = (a) => ({ t: a.array.constructor.name, b: blob(a.array), s: a.itemSize, n: a.normalized, u: a.usage });
  const geo = (g) => {
    const o = { $g: 1, a: {}, m: {}, i: g.index ? attr(g.index) : null, gr: g.groups, bs: g.boundingSphere ? [g.boundingSphere.center.x, g.boundingSphere.center.y, g.boundingSphere.center.z, g.boundingSphere.radius] : null,
      bb: g.boundingBox ? [...g.boundingBox.min.toArray(), ...g.boundingBox.max.toArray()] : null, mr: g.morphTargetsRelative, ud: g.userData, nm: g.name };
    for (const k of Object.keys(g.attributes)) o.a[k] = attr(g.attributes[k]);
    for (const k of Object.keys(g.morphAttributes)) o.m[k] = g.morphAttributes[k].map(attr);
    return o;
  };
  const walk = (v) => {
    if (v == null || typeof v !== 'object') return v;
    if (v.isBufferGeometry) return geo(v);
    if (v.isVector3) return { $v: [v.x, v.y, v.z] };
    if (ArrayBuffer.isView(v)) return blob(v);
    if (Array.isArray(v)) return v.map(walk);
    const o = {}; for (const k of Object.keys(v)) o[k] = walk(v[k]); return o;
  };
  const tree = walk(data);
  // 去重：同类型、同长度、逐字节相同 → 只存第一份
  const bytesOf = (b) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  const sameBytes = (x, y) => { if (x.length !== y.length) return false; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false; return true; };
  const keyOf = (b) => { const u = bytesOf(b); let h = 0; for (let i = 0; i < u.length; i += 7) h = (Math.imul(h, 31) + u[i]) | 0; return `${b.constructor.name}:${b.length}:${h}`; };
  const firstOf = new Map(), ref = blobs.map((b, i) => {
    const k = keyOf(b), list = firstOf.get(k) || [];
    for (const j of list) if (sameBytes(bytesOf(blobs[j]), bytesOf(b))) return j;
    list.push(i); firstOf.set(k, list); return -1;
  });
  let off = 0; const table = [];
  blobs.forEach((b, i) => { if (ref[i] >= 0) { table.push([b.constructor.name, -1, b.length, ref[i]]); return; } table.push([b.constructor.name, off, b.length, -1]); off += b.byteLength; off = (off + 3) & ~3; });
  const head = new TextEncoder().encode(JSON.stringify({ ver, low, blobs: table, data: tree }));
  const hl = (head.length + 3) & ~3, base = 8 + hl;
  const out = new Uint8Array(base + off);
  out.set([83, 81, 66, 49], 0);                         // 'SQB1'
  new DataView(out.buffer).setUint32(4, hl, true);
  out.set(head, 8); out.fill(32, 8 + head.length, base);   // 头补空格（JSON 允许）
  table.forEach(([, o], i) => { if (o < 0) return; const b = blobs[i], u = bytesOf(b), s = b.BYTES_PER_ELEMENT, n = b.length, at = base + o; if (s === 1) { out.set(u, at); return; } for (let e = 0; e < n; e++) for (let j = 0; j < s; j++) out[at + j * n + e] = u[e * s + j]; });   // 字节洗牌
  return out.buffer;
}

/** 解码；格式不对抛错。返回 { ver, low, data } */
export function decodeBake(buf) {
  const u8 = new Uint8Array(buf);
  if (u8[0] !== 83 || u8[1] !== 81 || u8[2] !== 66 || u8[3] !== 49) throw new Error('squirrel bake: 文件头不对');
  const hl = new DataView(buf).getUint32(4, true), base = 8 + hl;
  const H = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + hl)));
  const own = [];
  const blobs = H.blobs.map(([t, o, n, r]) => {
    const T = TYPES[t]; if (!T) throw new Error('squirrel bake: 未知类型 ' + t);
    if (o < 0) { const src = own[r]; if (!src || src.length !== n) throw new Error('squirrel bake: 引用坏了'); const c = new T(n); c.set(src); own.push(c); return c; }   // 同内容：给一份拷贝
    const s = T.BYTES_PER_ELEMENT, at = base + o, a = new T(n);
    if (s === 1) a.set(u8.subarray(at, at + n));
    else { const v = new Uint8Array(a.buffer); for (let j = 0; j < s; j++) { const p = at + j * n; for (let e = 0; e < n; e++) v[e * s + j] = u8[p + e]; } }   // 洗回来
    own.push(a); return a;
  });
  const attr = (a) => { const ta = blobs[a.b.$]; if (ta.constructor.name !== a.t) throw new Error('squirrel bake: 类型不符'); const x = new THREE.BufferAttribute(ta, a.s, a.n); x.usage = a.u; return x; };
  const geo = (o) => {
    const g = new THREE.BufferGeometry();
    g.name = o.nm || '';
    for (const k of Object.keys(o.a)) g.setAttribute(k, attr(o.a[k]));
    for (const k of Object.keys(o.m)) g.morphAttributes[k] = o.m[k].map(attr);
    g.morphTargetsRelative = !!o.mr;
    if (o.i) g.setIndex(attr(o.i));
    for (const gr of o.gr || []) g.addGroup(gr.start, gr.count, gr.materialIndex);
    if (o.bs) g.boundingSphere = new THREE.Sphere(new THREE.Vector3(o.bs[0], o.bs[1], o.bs[2]), o.bs[3]);
    if (o.bb) g.boundingBox = new THREE.Box3(new THREE.Vector3(o.bb[0], o.bb[1], o.bb[2]), new THREE.Vector3(o.bb[3], o.bb[4], o.bb[5]));
    g.userData = o.ud || {};
    return g;
  };
  const walk = (v) => {
    if (v == null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(walk);
    if (v.$g) return geo(v);
    if (v.$v) return new THREE.Vector3(v.$v[0], v.$v[1], v.$v[2]);
    if (v.$ != null && Object.keys(v).length === 1) return blobs[v.$];
    const o = {}; for (const k of Object.keys(v)) o[k] = walk(v[k]); return o;
  };
  return { ver: H.ver, low: H.low, data: walk(H.data) };
}

/** 两份 squirrelGeo 结果逐字节比对：返回不同之处的列表（空 = 相同）。测试 / 自检用 */
export function diffBake(a, b, path = '', { ignoreAttrs = [] } = {}) {   // ignoreAttrs：运行时才加的属性（shell.js 给会动那只加的 aShell / aRest）不比
  const out = [];
  const bytes = (x) => new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  const eqTA = (x, y) => { if (x.constructor !== y.constructor || x.length !== y.length) return false; const p = bytes(x), q = bytes(y); for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return false; return true; };
  const rec = (x, y, p) => {
    if (out.length > 20) return;
    if (x === y) return;
    if (x == null || y == null || typeof x !== 'object' || typeof y !== 'object') { if (!Object.is(x, y)) out.push(`${p}: ${String(x).slice(0, 40)} ≠ ${String(y).slice(0, 40)}`); return; }
    if (ArrayBuffer.isView(x) || ArrayBuffer.isView(y)) { if (!ArrayBuffer.isView(x) || !ArrayBuffer.isView(y) || !eqTA(x, y)) out.push(`${p}: 数组不同`); return; }
    if (x.isBufferGeometry || y.isBufferGeometry) {
      const ka = Object.keys(x.attributes || {}).filter((k) => !ignoreAttrs.includes(k)), kb = Object.keys(y.attributes || {}).filter((k) => !ignoreAttrs.includes(k));
      if (ka.join() !== kb.join()) { out.push(`${p}: 属性名 ${ka} ≠ ${kb}`); return; }
      for (const k of ka) { const A = x.attributes[k], B = y.attributes[k]; if (A.itemSize !== B.itemSize || A.normalized !== B.normalized || A.usage !== B.usage) out.push(`${p}.${k}: 属性参数不同`); rec(A.array, B.array, `${p}.${k}`); }
      const ma = Object.keys(x.morphAttributes), mb = Object.keys(y.morphAttributes);
      if (ma.join() !== mb.join()) out.push(`${p}: 变形目标名不同`);
      for (const k of ma) x.morphAttributes[k].forEach((A, i) => rec(A.array, (y.morphAttributes[k][i] || {}).array, `${p}.morph.${k}${i}`));
      if (!!x.index !== !!y.index) out.push(`${p}: 索引有无不同`); else if (x.index) rec(x.index.array, y.index.array, `${p}.index`);
      rec(x.groups, y.groups, `${p}.groups`);
      rec(x.boundingSphere ? [x.boundingSphere.center.x, x.boundingSphere.center.y, x.boundingSphere.center.z, x.boundingSphere.radius] : null, y.boundingSphere ? [y.boundingSphere.center.x, y.boundingSphere.center.y, y.boundingSphere.center.z, y.boundingSphere.radius] : null, `${p}.bs`);
      rec(x.boundingBox ? [...x.boundingBox.min.toArray(), ...x.boundingBox.max.toArray()] : null, y.boundingBox ? [...y.boundingBox.min.toArray(), ...y.boundingBox.max.toArray()] : null, `${p}.bb`);
      if (x.morphTargetsRelative !== y.morphTargetsRelative) out.push(`${p}: morphTargetsRelative`);
      return;
    }
    if (x.isVector3 || y.isVector3) { rec([x.x, x.y, x.z], [y.x, y.y, y.z], p); return; }
    const kx = Object.keys(x), ky = Object.keys(y);
    if (kx.join() !== ky.join()) { out.push(`${p}: 键 ${kx} ≠ ${ky}`); return; }
    for (const k of kx) rec(x[k], y[k], `${p}.${k}`);
  };
  rec(a, b, path || 'geo');
  return out;
}
