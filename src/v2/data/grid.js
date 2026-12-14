// 地形 ⇄ 48×48 粗网格。
//   quantize(terrain)      精细图层（0.1 一格）→ 粗网格符号（每格 种类 × 3 + 高度级）
//   rebuild(terrain, grid) 粗网格 → 精细图层：各层指示场做 Catmull-Rom 双三次插值 + 边缘噪声 + 软阈值，
//                          写回 terrain 的 H 与 L（撤销快照同一格式），由地形自己的管线长出台地、水面、草花
//   groundAt(grid, x, z)   岛坐标 → { type, terrace }（music / stage 的地面采样都走它：做的人和收的人听到的完全一样）
import { RI, E, C, NV, LAYERS, H_ON } from '../../../lab/terrain.js';
import { fbm2, smooth } from '../../../lab/util.js';
import { GRID, GRID_EXT, CELL, KINDS, OUT, inside, cellCenter, sym, symKind, symLevel } from './codec3.js';

// 可见优先级：同一点多层都过半时，取画面上盖在最上面的那层（水 > 雪 > 路 > 花 > 草）
const PRIORITY = ['water', 'snow', 'path', 'flower', 'grass'];
const KI = Object.fromEntries(KINDS.map((k, i) => [k, i]));
const TH = 0.5;
const DIG_H = -0.12;            // 原始高度低于它算「挖低」（挖到 -0.1 以下开始自动蓄水）

/** 一点的地面种类（精细图层）。th 可按层给阈值 */
export function kindFromLayers(get, th = null) {
  for (const k of PRIORITY) if (get(k) > (th ? th[k] : TH)) return k;
  return 'none';
}
// 量化阈值：小路、溪流常常只有一两格宽，阈值低一点，免得还原后变细、断开（大片区域边界只外扩约 0.03）
const QTH = { water: 0.36, snow: 0.5, path: 0.32, flower: 0.5, grass: 0.5 };
const GRASS_UNDER = 0.55;       // 雪格里草层过这个值 → snowgrass（灌木、草缘修饰都看草层）

/** 精细图层 → 粗网格。每格取 3×3 个子点的均值再判定 */
export function quantize(terrain) {
  const g = new Uint8Array(GRID * GRID).fill(OUT);
  const L = terrain.L0 ?? terrain.L, H = terrain.H;   // 只量化底层：反应派生层不进编码、存盘（m2-contract §4）
  const off = [-CELL / 3, 0, CELL / 3];
  const acc = {};
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    if (!inside(i, j)) continue;
    const [cx, cz] = cellCenter(i, j);
    for (const k of LAYERS) acc[k] = 0;
    let h = 0, n = 0;
    for (const dz of off) for (const dx of off) {
      const x = cx + dx, z = cz + dz;
      for (const k of LAYERS) acc[k] += terrain.sample(L[k], x, z);
      h += terrain.sample(H, x, z); n++;
    }
    let kind = kindFromLayers((k) => acc[k] / n, QTH);
    if (kind === 'snow' && acc.grass / n > GRASS_UNDER) kind = 'snowgrass';
    h /= n;
    const level = h > H_ON ? 1 : h < DIG_H ? 2 : 0;
    g[j * GRID + i] = sym(KI[kind], level);
  }
  return g;
}

/** 岛坐标 → 粗网格格号（岛外 -1） */
export function cellAt(x, z) {
  const i = Math.floor((x + GRID_EXT) / CELL), j = Math.floor((z + GRID_EXT) / CELL);
  return inside(i, j) ? j * GRID + i : -1;
}
export function groundAt(grid, x, z) {
  if (Math.hypot(x, z) > RI) return { type: 'none', terrace: false };
  const n = cellAt(x, z);
  if (n < 0) return { type: 'none', terrace: false };
  const s = grid[n];
  const k = KINDS[symKind(s)];
  return { type: k === 'snowgrass' ? 'snow' : k, terrace: symLevel(s) === 1 };
}

// Catmull-Rom 一维权重
function crw(t, w) {
  const t2 = t * t, t3 = t2 * t;
  w[0] = -0.5 * t3 + t2 - 0.5 * t;
  w[1] = 1.5 * t3 - 2.5 * t2 + 1;
  w[2] = -1.5 * t3 + 2 * t2 + 0.5 * t;
  w[3] = 0.5 * t3 - 0.5 * t2;
}

/**
 * 粗网格 → 精细图层（写进 terrain，之后调用方 settle）。
 * 指示场：草 = 草 ∪ 花 ∪ 雪底草（snowgrass）∪（路格子中挨着草的：草在路底下接着长）；花、雪、路各自；
 *        水 = 水 ∪ 挖低；台地、挖低各一张。岛外格取最近的岛内格，岛缘不往外塌。
 */
export function rebuild(terrain, grid, { soft = 0.2, noise = 0.32 } = {}) {
  const G = GRID * GRID;
  const F = { grass: new Float32Array(G), snow: new Float32Array(G), water: new Float32Array(G), flower: new Float32Array(G), path: new Float32Array(G), terrace: new Float32Array(G), dig: new Float32Array(G) };
  // 岛外格 → 最近的岛内格
  const src = new Int32Array(G);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const n = j * GRID + i;
    if (inside(i, j)) { src[n] = n; continue; }
    const [x, z] = cellCenter(i, j), r = Math.hypot(x, z), s = Math.min(1, 6.95 / r);
    let ii = Math.floor((x * s + GRID_EXT) / CELL), jj = Math.floor((z * s + GRID_EXT) / CELL);
    ii = Math.max(0, Math.min(GRID - 1, ii)); jj = Math.max(0, Math.min(GRID - 1, jj));
    src[n] = inside(ii, jj) ? jj * GRID + ii : -1;
  }
  const kindOf = (n) => (src[n] < 0 ? 'none' : KINDS[symKind(grid[src[n]])]);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const n = j * GRID + i;
    if (src[n] < 0) continue;
    const s = grid[src[n]], k = KINDS[symKind(s)], lv = symLevel(s);
    if (k === 'snowgrass') { F.snow[n] = 1; F.grass[n] = 1; }
    else if (k !== 'none') F[k][n] = 1;
    if (k === 'flower') F.grass[n] = 1;
    if (k === 'path') {
      let g = false;
      for (let dj = -1; dj <= 1 && !g; dj++) for (let di = -1; di <= 1; di++) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= GRID || b >= GRID) continue;
        const kk = kindOf(b * GRID + a);
        if (kk === 'grass' || kk === 'flower' || kk === 'snowgrass') { g = true; break; }
      }
      if (g) F.grass[n] = 1;
    }
    if (lv === 1) F.terrace[n] = 1;
    if (lv === 2) { F.dig[n] = 1; F.water[n] = 1; }
  }
  // 双三次采样到精细网格
  const M = NV * NV;
  const snap = { H: new Float32Array(M) };
  for (const k of LAYERS) snap[k] = new Float32Array(M);
  const wx = new Float32Array(4), wz = new Float32Array(4);
  const fields = ['grass', 'snow', 'water', 'flower', 'path', 'terrace', 'dig'];
  const val = {};
  for (let fj = 0; fj < NV; fj++) for (let fi = 0; fi < NV; fi++) {
    const x = -E + fi * C, z = -E + fj * C, m = fj * NV + fi;
    if (Math.hypot(x, z) > RI + 0.3) continue;
    const u = (x + GRID_EXT) / CELL - 0.5, v = (z + GRID_EXT) / CELL - 0.5;
    const i0 = Math.floor(u), j0 = Math.floor(v);
    crw(u - i0, wx); crw(v - j0, wz);
    for (const f of fields) val[f] = 0;
    for (let b = 0; b < 4; b++) {
      const jj = Math.max(0, Math.min(GRID - 1, j0 - 1 + b));
      for (let a = 0; a < 4; a++) {
        const ii = Math.max(0, Math.min(GRID - 1, i0 - 1 + a)), w = wx[a] * wz[b], n = jj * GRID + ii;
        for (const f of fields) { const A = F[f]; if (A[n]) val[f] += w; }
      }
    }
    // 边缘噪声：两种频率（大波浪 + 碎边），各层错开相位
    const nz = (s) => ((fbm2(x * 1.25 + s, z * 1.25 - s * 0.7) - 0.5) * 0.75 + (fbm2(x * 3.1 - s, z * 3.1 + s) - 0.5) * 0.25) * noise * 2;
    const L = (f, s) => smooth(0.5 - soft, 0.5 + soft, val[f] + nz(s));
    snap.grass[m] = L('grass', 1.3);
    snap.flower[m] = L('flower', 4.1);
    snap.snow[m] = L('snow', 7.7);
    snap.path[m] = smooth(0.5 - soft * 0.6, 0.5 + soft * 0.6, val.path + nz(2.9) * 0.6);   // 小路边缘利落一点
    snap.water[m] = smooth(0.5 - soft * 0.7, 0.5 + soft * 0.7, val.water + nz(5.3) * 0.7);
    const t = smooth(0.5 - soft, 0.5 + soft, val.terrace + nz(9.1) * 0.8);
    const d = smooth(0.5 - soft, 0.5 + soft, val.dig + nz(11.7) * 0.6);
    snap.H[m] = Math.min(terrain.hMax[m], t * 1.0) - d * 0.45;
  }
  terrain.clear();
  terrain.restore(snap);
}
