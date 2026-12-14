// 实验样板共用：随机数、噪声、调色板、着色器片段
import * as THREE from 'three';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
/**
 * [perf] geometry.computeBoundingSphere() 的同式快算：直接走 Float32Array（three 的通用版每个顶点两次 fromBufferAttribute，1.6 万顶点约 0.6 ms）。
 * 算法、运算顺序和 three r170 完全一样（包围盒中心 → 最远顶点），结果逐位相同。只用于：非交错、无变形目标的 position。
 */
export function boundingSphereFast(geometry) {
  const a = geometry.attributes.position.array, n = a.length;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i += 3) {
    const x = a[i], y = a[i + 1], z = a[i + 2];
    if (x < x0) x0 = x; if (y < y0) y0 = y; if (z < z0) z0 = z;
    if (x > x1) x1 = x; if (y > y1) y1 = y; if (z > z1) z1 = z;
  }
  if (!geometry.boundingSphere) geometry.boundingSphere = new THREE.Sphere();
  const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, cz = (z0 + z1) * 0.5;
  let m = 0;
  for (let i = 0; i < n; i += 3) {
    const dx = cx - a[i], dy = cy - a[i + 1], dz = cz - a[i + 2], d = dx * dx + dy * dy + dz * dz;
    if (d > m) m = d;
  }
  geometry.boundingSphere.center.set(cx, cy, cz);
  geometry.boundingSphere.radius = Math.sqrt(m);
}
export function easeOutBack(t) { const c1 = 1.9, c3 = c1 + 1; const u = t - 1; return 1 + c3 * u * u * u + c1 * u * u; }

const h2raw = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
// [p24·加载] h2 只在 vnoise 里按整数格点调用，值只取决于 (i, j)：常用范围（各 ±256）里算过的记进表（同一个表达式只算一次，值逐位相同），
//   之后查表。地形、散布层、石头、收礼时由链接重建地形（grid.js rebuild）都走它，sin 调用少一大半。表 2 MB，按需填
const H2N = 512, H2O = 256, H2T = new Float64Array(H2N * H2N).fill(NaN);
const h2 = (i, j) => {
  const a = i + H2O, b = j + H2O;
  if (a >= 0 && a < H2N && b >= 0 && b < H2N && a === (a | 0) && b === (b | 0)) { const k = b * H2N + a; let v = H2T[k]; if (v !== v) { v = h2raw(i, j); H2T[k] = v; } return v; }
  return h2raw(i, j);
};
export function vnoise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j;
  const u = f * f * (3 - 2 * f), w = g * g * (3 - 2 * g);
  const a = h2(i, j), b = h2(i + 1, j), c = h2(i, j + 1), d = h2(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
}
export const fbm2 = (x, z) => vnoise(x, z) * 0.6 + vnoise(x * 2.1 + 5.3, z * 2.1 + 1.7) * 0.3 + vnoise(x * 4.3 + 9.1, z * 4.3 + 3.3) * 0.1;

// 冬夜调色：雪白、松绿、暖橙灯、少量朱红、深蓝夜
const c = (h) => new THREE.Color(h);
export const PAL = {
  bgIn: '#1d2446', bgOut: '#0b0f22',
  snowA: c('#f4f7fc'), snowB: c('#a9bde0'), snowDeep: c('#7489bd'),
  soil: c('#5a4a3c'), soil2: c('#6d5a45'), moss: c('#4f6a45'),
  gFloorA: c('#24503a'), gFloorB: c('#3b6d43'),
  gRoot: c('#173a2e'), gMid: c('#3b7a4c'), gTip: c('#a9cf6c'), gTip2: c('#d4e08a'), frost: c('#e8f0fa'),
  pathA: c('#9c7656'), pathB: c('#b9906a'), pathPeb: c('#d9c2a0'),
  rockL: c('#bdb8b0'), rockD: c('#5e6276'), rockTop: c('#d6d1c8'),
  stoneLit: c('#ece2cc'), stoneShade: c('#a09cab'), stoneCool: c('#7a7fa2'),
  mossL: c('#b5c96a'), mossD: c('#5d8a45'),
  bed: c('#1b3c44'),
  wDeep: c('#1a4a57'), wMid: c('#2f7378'), wLight: c('#6cb3a6'), wFoam: c('#d9efe8'),
  leafD: c('#163d33'), leafM: c('#2f6b4c'), leafL: c('#8fbf68'), leafTip: c('#c8dc86'),
  bark: c('#5a3a2a'), barkD: c('#2e1f1c'),
  lamp: c('#ffb15a'), lampGlow: c('#ffd9a0'),
  red: c('#d8432b'), coal: c('#1d1b22'), carrot: c('#f08a2c'),
  wood: c('#6b3d22'), woodD: c('#3a2014'), brass: c('#d1a95c'),
};

export const GLSL_NOISE = /* glsl */ `
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(h12(i), h12(i+vec2(1,0)), u.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ return vnoise(p)*.55 + vnoise(p*2.07+5.3)*.28 + vnoise(p*4.13+9.1)*.17; }
vec2 rot2(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c*p.x - s*p.y, s*p.x + c*p.y); }
// 手绘笔触：沿两个方向拉长的噪声
float strokes(vec2 p){ return vnoise(rot2(p, .6) * vec2(3., 17.)) * .6 + vnoise(rot2(p, -.9) * vec2(4., 21.) + 7.) * .4; }
`;

// 双面卡片用：不按正反面翻法线（法线已在顶点里指向外/上）
export const NORMAL_NOFLIP = /* glsl */ `
float faceDirection = 1.0;
vec3 normal = normalize( vNormal );
vec3 nonPerturbedNormal = normal;
`;

export function u3(col) { return { value: col.clone ? col.clone() : new THREE.Color(col) }; }
