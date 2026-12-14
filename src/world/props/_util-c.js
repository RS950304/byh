// 建模丙的公共小工具：礼物盒、红绳、主角啾啾、温泉里的泡泡共用。
// 以下划线开头，不会被 index.js 当成道具。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createToonMaterial, toneGeo } from '../materials.js';
import { mulberry32 } from '../shared.js';

export const C = (hex) => new THREE.Color(hex);
export const T3 = (lt, md, dk) => [C(lt), C(md), C(dk)];
export const d2r = THREE.MathUtils.degToRad;
export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth01 = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
export const easeOut = (x) => { const t = clamp01(x); return 1 - (1 - t) * (1 - t) * (1 - t); };
export const easeIn = (x) => { const t = clamp01(x); return t * t; };
/** 0→1→0 的单峰（正弦半周），x 不在 [0,1] 时为 0 */
export const hump = (x) => (x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x));
/** 阻尼回弹：从 1 衰减到 0，cycles 个来回，x 为 0..1 的进度 */
export const ring = (x, cycles = 2) => (x <= 0 || x >= 1 ? (x <= 0 ? 1 : 0) : Math.cos(x * Math.PI * 2 * cycles) * (1 - x) * (1 - x));

/** 整数哈希 → [0,1)，用于「按时间槽随机」，保证只依赖 t 和 seed */
export function hash01(a, b = 0) {
  return mulberry32(((a | 0) * 73856093) ^ ((b | 0) * 19349663) ^ 0x5bd1e995)();
}

/**
 * 把几何体整理成可合并的样子：非索引、去 uv、刷三级顶点色、写部件号。
 * extra：{ 属性名: [每顶点的值…] 或 (x,y,z,i) => 值 }，未给的公共附加属性在 mergeParts 里补零。
 */
export function piece(geo, tones, part = 0) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (typeof tones === 'function') toneBy(g, tones); else toneGeo(g, tones);
  const n = g.attributes.position.count;
  g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  return g;
}

/** 按顶点给三级色：fn(x, y, z, 三角形编号) → [亮, 中, 暗]。按三角形编号返回就是逐面着色，色块边缘干净 */
export function toneBy(g, fn) {
  const p = g.attributes.position, n = p.count;
  const a = new Float32Array(n * 3), l = new Float32Array(n * 3), d = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const t = fn(p.getX(i), p.getY(i), p.getZ(i), Math.floor(i / 3));
    a.set([t[1].r, t[1].g, t[1].b], i * 3); l.set([t[0].r, t[0].g, t[0].b], i * 3); d.set([t[2].r, t[2].g, t[2].b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.setAttribute('colorL', new THREE.BufferAttribute(l, 3));
  g.setAttribute('colorD', new THREE.BufferAttribute(d, 3));
  return g;
}

/** 合并部件；extraAttrs = { 名: 分量数 }，缺这个属性的几何体补零 */
export function mergeParts(list, extraAttrs = {}) {
  for (const g of list) {
    const n = g.attributes.position.count;
    for (const [k, size] of Object.entries(extraAttrs)) {
      if (!g.attributes[k]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * size), size));
    }
  }
  const m = mergeGeometries(list);
  if (!m) throw new Error('mergeParts: 属性不一致');
  return m;
}

/** 在 toon 材质的着色器上打补丁（锚点见 materials.js），找不到锚点就报错，避免静默失效 */
export function patchToon(mat, { vDecl = '', vBody = '', fDecl = '', fBody = '', fPre = '' }) {
  const vA = 'vec3 n = normal;';
  const fA = 'col += uEmissive;';
  const fB = 'vec3 n = normalize(vN);';
  if (!mat.vertexShader.includes(vA) || !mat.fragmentShader.includes(fA) || !mat.fragmentShader.includes(fB)) {
    throw new Error('patchToon: materials.js 的着色器锚点变了');
  }
  mat.vertexShader = vDecl + '\n' + mat.vertexShader.replace(vA, vA + '\n' + vBody);
  mat.fragmentShader = fDecl + '\n' + mat.fragmentShader.replace(fB, fB + '\n' + fPre).replace(fA, fA + '\n' + fBody);
  mat.needsUpdate = true;
  return mat;
}

/**
 * 多部件材质：每个顶点带 part 号，顶点着色器里乘 uParts[part]。
 * 这样会动的部件（尾巴、翅膀、盒盖、蹦出物、粒子）都在一个绘制调用里。
 */
export function partsMaterial(nParts, opts = {}, extra = {}) {
  const mat = createToonMaterial(opts);
  mat.uniforms.uParts = { value: Array.from({ length: nParts }, () => new THREE.Matrix4()) };
  patchToon(mat, {
    vDecl: `attribute float part;\nuniform mat4 uParts[${nParts}];\n` + (extra.vDecl || ''),
    vBody: `{ mat4 pm = uParts[int(part + 0.5)]; p = pm * p; n = mat3(pm) * n; }\n` + (extra.vBody || ''),
    fDecl: extra.fDecl || '', fBody: extra.fBody || '', fPre: extra.fPre || '',
  });
  return mat;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
/** 绕枢轴 pivot 的 TRS：out = T(at) · R(euler) · S(scale) · T(−pivot)。at 默认等于 pivot */
export function pivotMatrix(out, pivot, euler, scale = 1, at = pivot, order = 'XYZ') {
  _e.set(euler[0] || 0, euler[1] || 0, euler[2] || 0, order);
  _q.setFromEuler(_e);
  if (typeof scale === 'number') _s.set(scale, scale, scale); else _s.set(scale[0], scale[1], scale[2]);
  _v.set(at[0], at[1], at[2]);
  out.compose(_v, _q, _s);
  _m.makeTranslation(-pivot[0], -pivot[1], -pivot[2]);
  return out.multiply(_m);
}

/** 平面五角星（带厚度），中心在原点，躺在 xy 平面 */
export function starGeo(rOut, rIn, depth = 0.016) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? rIn : rOut, a = Math.PI / 2 + (i * Math.PI) / 5;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

/** 水滴形的环（蝴蝶结、丝带环）：一端尖一端圆，沿 +x 伸出，长 len、高 h、厚 t */
export function loopGeo(len, h, t, seg = 8, rows = 6) {
  const g = new THREE.SphereGeometry(0.5, seg, rows);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) + 0.5;                // 0..1
    const taper = 0.25 + 0.75 * Math.sin(Math.min(1, x * 1.15) * Math.PI * 0.5);
    p.setXYZ(i, x * len, p.getY(i) * h * taper, p.getZ(i) * t * taper);
  }
  g.computeVertexNormals();
  return g;
}

/** 索引三角网：顶点数组 + 三角形数组（每个 [a,b,c]），平滑法线 */
export function meshGeo(pos, tris) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(tris.flat());
  g.computeVertexNormals();
  return g;
}

/** 倒角方盒（44 面）：每个大面一份面法线，棱和角用插值法线，看上去是圆的棱。中心在原点 */
export function chamferBox(w, h, d, c) {
  const H = [w / 2, h / 2, d / 2], pos = [], nor = [], idx = [];
  const id = (ax, s) => ax * 8 + (s[0] > 0 ? 4 : 0) + (s[1] > 0 ? 2 : 0) + (s[2] > 0 ? 1 : 0);
  for (let ax = 0; ax < 3; ax++) for (let k = 0; k < 8; k++) {
    const s = [k & 4 ? 1 : -1, k & 2 ? 1 : -1, k & 1 ? 1 : -1];
    for (let j = 0; j < 3; j++) pos.push(s[j] * (j === ax ? H[j] : H[j] - c));
    for (let j = 0; j < 3; j++) nor.push(j === ax ? s[j] : 0);
  }
  const P = (i) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  const tri = (a, b, e) => {          // 凸体：法线朝外
    const pa = P(a), pb = P(b), pc = P(e);
    const n = pb.clone().sub(pa).cross(pc.clone().sub(pa));
    if (n.dot(pa.add(pb).add(pc)) >= 0) idx.push(a, b, e); else idx.push(a, e, b);
  };
  const quad = (a, b, e, f) => { tri(a, b, e); tri(a, e, f); };
  for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3;
    const at = (su, sv) => { const q = [0, 0, 0]; q[ax] = s; q[u] = su; q[v] = sv; return id(ax, q); };
    quad(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1));                // 面
    for (const t of [-1, 1]) {                                        // 沿 v 轴的棱：在面 ax(s) 与面 u(t) 之间
      const e = (face, sv) => { const q = [0, 0, 0]; q[ax] = s; q[u] = t; q[v] = sv; return id(face, q); };
      quad(e(ax, -1), e(ax, 1), e(u, 1), e(u, -1));
    }
  }
  for (let k = 0; k < 8; k++) { const s = [k & 4 ? 1 : -1, k & 2 ? 1 : -1, k & 1 ? 1 : -1]; tri(id(0, s), id(1, s), id(2, s)); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** 卡通球：低面数球，可指定段数 */
export const ball = (r, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h);
