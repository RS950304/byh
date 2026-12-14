// 小桥跨溪（12-02 用户拍板，扩展线 xB；docs/m2-contract-changes/X-B.md）：纯函数，只读粗网格底层 + 派生层的冰。
//
// 判定（全部在粗网格上，整数步 + 查表坐标，没有三角函数）：
//   1 候选：从每个路格出发，往 4 个「正」方向（右、下、右下、左下）走：先是 ≥ 1 格水（底层是水，含挖低），紧接着又是路格
//     → 一条候选 (a 路格, b 路格, 方向, 水格)。水面长度按「横竖 2、斜 3」的代价计，最多 2·STONES。
//   2 成团：a 或 b 互为 8 邻（含同格）的候选连成一团（按格桶并查集，近线性）。
//   3 一团取一个方向：候选最多的方向；平局取平均水格少的，再取方向序号小的。只留这个方向的候选。
//   4 两岸桥头 = 该方向候选的 a 格、b 格各自去重后的形心；len = 两形心距离；水面宽 span = (len − 1 格) / 格宽。
//   5 不算过河、不架：两岸桥头横向（垂直于桥）铺开超过 WIDE 格（沿岸平行的两条路）；两岸一高一低（台地对平地）；
//     窗口里两岸的路沿 4 连通走得到一起（溪头只在路面上咬了个口，路绕过去了）；
//     水在桥的两侧都不往外延（路绕着一汪水围成一圈，不是过河）。
//   6 span ≤ SPAN → 桥（bridge）；≤ STONES → 踏石（stones）；更宽不架。
//   7 冻：桥下的水格过半是冰（派生层）→ frozen。
// 输出按 key（桥中点所在格）升序；坐标取到 1e-4（JSON 逐字稳定）。
import { GRID, CELLS, CELL, OUT, DERIVED, BRIDGE, COS32, SIN32, STEPS } from '../contract.js';
import { CX, CZ, cellOf } from './geom.js';

const DIRS = [[1, 0, 2], [0, 1, 2], [1, 1, 3], [-1, 1, 3]];   // di, dj, 每步代价（横竖 2、斜 3 ≈ 2√2）
const R4 = (v) => Math.round(v * 10000) / 10000;
const asc = (a, b) => a - b;

/** 底层符号 → 路 / 水（同 evaluate.js 的 BASE_G：挖低一律算水；岛外、未知种类都不算） */
const IS_PATH = new Uint8Array(256), IS_WATER = new Uint8Array(256);
for (let s = 0; s < 256; s++) {
  const kind = (s / 3) | 0, level = s % 3;
  if (s === OUT || kind > 6) continue;
  if (level === 2 || kind === 3) IS_WATER[s] = 1;
  else if (kind === 5) IS_PATH[s] = 1;
}

/** 窗口（中点 (mx, mz) 所在格 ± R 格）里，A 岸的路格沿 4 连通的路能不能走到 B 岸的任一格 */
function joined(grid, A, B, mx, mz, R) {
  const c = cellOf(mx, mz);
  if (c < 0) return false;
  const ci = c % GRID, cj = (c - ci) / GRID;
  const inWin = (n) => { const i = n % GRID, j = (n - i) / GRID; return i >= ci - R && i <= ci + R && j >= cj - R && j <= cj + R; };
  const goal = new Set(B), seen = new Set(A), st = [...A];
  while (st.length) {
    const n = st.pop(), i = n % GRID;
    for (const m of [i > 0 ? n - 1 : -1, i < GRID - 1 ? n + 1 : -1, n - GRID, n + GRID]) {
      if (m < 0 || m >= CELLS || seen.has(m) || !IS_PATH[grid[m]] || !inWin(m)) continue;
      if (goal.has(m)) return true;
      seen.add(m); st.push(m);
    }
  }
  return false;
}

/**
 * @param {Uint8Array} grid     粗网格底层（codec3 符号）
 * @param {Uint8Array} derived  派生层（DERIVED.ICE = 冰）
 * @param {Uint8Array} terrace  每格 1 = 台地
 * @returns {import('../contract.js').Bridge[]}
 */
export function findBridges(grid, derived, terrace) {
  // —— 1 候选 ——
  const maxCost = 2 * BRIDGE.STONES;
  const C = [];   // { a, b, t, w: number[] }
  for (let a = 0; a < CELLS; a++) {
    if (!IS_PATH[grid[a]]) continue;
    const i0 = a % GRID, j0 = (a - i0) / GRID;
    for (let t = 0; t < 4; t++) {
      const [di, dj, cost] = DIRS[t];
      let i = i0 + di, j = j0 + dj, k = 0;
      const w = [];
      while (i >= 0 && j >= 0 && i < GRID && j < GRID && (k + 1) * cost <= maxCost) {
        const m = j * GRID + i;
        if (!IS_WATER[grid[m]]) break;
        w.push(m); k++; i += di; j += dj;
      }
      if (!k || i < 0 || j < 0 || i >= GRID || j >= GRID) continue;
      const b = j * GRID + i;
      if (IS_PATH[grid[b]]) C.push({ a, b, t, w });
    }
  }
  if (!C.length) return [];

  // —— 2 成团：两头（a、b 混在一起）按格分桶，端点 8 邻（含同格）的候选并在一起。
  //   混在一起：反方向（左下）的斜候选，a 落在别的候选的 b 那一岸 ——同一座桥的两头不分 a、b ——
  const par = C.map((_, k) => k);
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const union = (x, y) => { x = find(x); y = find(y); if (x !== y) { if (x < y) par[y] = x; else par[x] = y; } };
  {
    const bucket = new Map();
    const put = (n, k) => { const l = bucket.get(n); if (l) { if (l[l.length - 1] !== k) l.push(k); } else bucket.set(n, [k]); };
    C.forEach((c, k) => { put(c.a, k); put(c.b, k); });
    for (const [n, ks] of bucket) {
      for (let q = 1; q < ks.length; q++) union(ks[0], ks[q]);
      const i = n % GRID, j = (n - i) / GRID;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
        const o = bucket.get(jj * GRID + ii);
        if (o) union(ks[0], o[0]);
      }
    }
  }
  const groups = new Map();
  C.forEach((c, k) => { const r = find(k); const g = groups.get(r); if (g) g.push(c); else groups.set(r, [c]); });

  const out = [];
  const usedKey = new Set();
  for (const g of groups.values()) {
    // —— 3 主方向 ——
    const cnt = [0, 0, 0, 0], wsum = [0, 0, 0, 0];
    for (const c of g) { cnt[c.t]++; wsum[c.t] += c.w.length; }
    let T = -1;
    for (let t = 0; t < 4; t++) {
      if (!cnt[t]) continue;
      if (T < 0 || cnt[t] > cnt[T] || (cnt[t] === cnt[T] && wsum[t] * cnt[T] < wsum[T] * cnt[t])) T = t;
    }
    const cs = g.filter((c) => c.t === T);
    // —— 4 两岸桥头形心 ——
    const A = [...new Set(cs.map((c) => c.a))].sort(asc), B = [...new Set(cs.map((c) => c.b))].sort(asc);
    let ax = 0, az = 0, bx = 0, bz = 0;
    for (const n of A) { ax += CX[n]; az += CZ[n]; }
    for (const n of B) { bx += CX[n]; bz += CZ[n]; }
    ax /= A.length; az /= A.length; bx /= B.length; bz /= B.length;
    const dx = bx - ax, dz = bz - az, len = Math.sqrt(dx * dx + dz * dz);
    if (len < CELL * 1.5) continue;
    const ux = -dz / len, uz = dx / len;   // 横向单位向量
    // —— 5 不算过河的三种 ——
    let lo = Infinity, hi = -Infinity;
    for (const n of A) { const s = (CX[n] - ax) * ux + (CZ[n] - az) * uz; if (s < lo) lo = s; if (s > hi) hi = s; }
    for (const n of B) { const s = (CX[n] - bx) * ux + (CZ[n] - bz) * uz; if (s < lo) lo = s; if (s > hi) hi = s; }
    const across = hi - lo + CELL;   // 桥头横向铺开（世界单位）
    if (across > BRIDGE.WIDE * CELL + 1e-9) continue;
    let tA = 0, tB = 0;
    for (const n of A) tA += terrace[n];
    for (const n of B) tB += terrace[n];
    const terA = tA * 2 > A.length, terB = tB * 2 > B.length;
    if (terA !== terB) continue;
    // 水在桥两侧至少一侧往外延：最靠两边的候选，取它水段中间那格，横着往外一格还是水
    let cMin = null, cMax = null, sMin = Infinity, sMax = -Infinity;
    for (const c of cs) {
      const s = (CX[c.a] - ax) * ux + (CZ[c.a] - az) * uz;
      if (s < sMin || (s === sMin && c.a < cMin.a)) { sMin = s; cMin = c; }
      if (s > sMax || (s === sMax && c.a < cMax.a)) { sMax = s; cMax = c; }
    }
    const flows = (c, sgn) => {
      const m = c.w[(c.w.length - 1) >> 1];
      for (const f of [1, 1.5]) {
        const n = cellOf(CX[m] + sgn * ux * CELL * f, CZ[m] + sgn * uz * CELL * f);
        if (n >= 0 && n !== m && IS_WATER[grid[n]]) return true;
      }
      return false;
    };
    if (!flows(cMin, -1) && !flows(cMax, 1)) continue;
    // 水真的把路截断了：桥头附近（以桥中点为心的方窗）里，两岸的路格沿 4 连通的路走不到一起。
    //   走得到 = 溪流只是在路面上咬了个口（溪头伸进一片路里、路绕过去），不用架桥
    if (joined(grid, A, B, (ax + bx) / 2, (az + bz) / 2, Math.ceil(len / CELL / 2) + 5)) continue;
    // —— 6 跨度 → 种类 ——
    const span = (len - CELL) / CELL;
    const kind = span <= BRIDGE.SPAN + 1e-9 ? 'bridge' : span <= BRIDGE.STONES + 1e-9 ? 'stones' : null;
    if (!kind) continue;
    // —— 7 桥下的水、冻没冻 ——
    const W = [...new Set(cs.flatMap((c) => c.w))].sort(asc);
    let ice = 0;
    for (const n of W) if (derived[n] === DERIVED.ICE) ice++;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    let mc = cellOf(mx, mz);
    if (mc < 0) mc = W[0];
    let key = `br:${mc}`;
    for (let q = 2; usedKey.has(key); q++) key = `br:${mc}:${q}`;
    usedKey.add(key);
    // 桥中点最近的拍（cos 相似度最大；平局取小的拍）
    let step = 0, best = -Infinity;
    for (let s = 0; s < STEPS; s++) { const v = mx * COS32[s] + mz * SIN32[s]; if (v > best + 1e-12) { best = v; step = s; } }
    out.push({
      bid: 'bridge', key, kind,
      ax: R4(ax), az: R4(az), bx: R4(bx), bz: R4(bz), len: R4(len), span: R4(span), width: R4(across),
      step, cells: W, banks: [...new Set([...A, ...B])].sort(asc), frozen: ice * 2 > W.length, terrace: terA, _mc: mc,
    });
  }
  out.sort((p, q) => p._mc - q._mc || (p.key < q.key ? -1 : p.key > q.key ? 1 : 0));
  for (const b of out) delete b._mc;
  return out;
}
