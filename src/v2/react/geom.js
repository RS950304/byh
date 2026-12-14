// 求值器的几何：全部是查表 + 四则运算 + sqrt / floor，没有三角函数（docs/m2-contract.md §3 确定性第 1 条）。
//   立件位置：r = rq * R_Q；x = r * COS32[step]；z = r * SIN32[step]（这个运算顺序，预先算成 32 × 256 的表）
//   格心：x = −GRID_EXT + (i + 0.5) · CELL
//   音高带：与 main.js 的 bandOf 同式（按 rq 预算成 256 项的表）
import { COS32, SIN32, R_Q, GRID, GRID_EXT, CELL, CELLS, STEPS } from '../contract.js';

export const RQ_N = 256;

/** 格心坐标 */
export const CX = new Float64Array(CELLS);
export const CZ = new Float64Array(CELLS);
for (let n = 0; n < CELLS; n++) {
  const i = n % GRID, j = (n - i) / GRID;
  CX[n] = -GRID_EXT + (i + 0.5) * CELL;
  CZ[n] = -GRID_EXT + (j + 0.5) * CELL;
}

/** 立件位置表：下标 step * 256 + rq */
export const PX = new Float64Array(STEPS * RQ_N);
export const PZ = new Float64Array(STEPS * RQ_N);
for (let s = 0; s < STEPS; s++) for (let q = 0; q < RQ_N; q++) {
  const r = q * R_Q;
  PX[s * RQ_N + q] = r * COS32[s];
  PZ[s * RQ_N + q] = r * SIN32[s];
}

/** 音高带（0 外圈 … 7 内圈），与 src/v2/main.js、src/v2/music/score.js 的 bandOf 同式 */
export const BAND = new Uint8Array(RQ_N);
for (let q = 0; q < RQ_N; q++) {
  const r = q * R_Q, b = Math.floor(((6.6 - r) / (6.6 - 1.0)) * 8);
  BAND[q] = b < 0 ? 0 : b > 7 ? 7 : b;
}

/** 岛坐标 → 格号（网格外 −1；不判岛外，调用方看 grid[n] === OUT） */
export function cellOf(x, z) {
  const i = Math.floor((x + GRID_EXT) / CELL), j = Math.floor((z + GRID_EXT) / CELL);
  return i >= 0 && j >= 0 && i < GRID && j < GRID ? j * GRID + i : -1;
}

/**
 * 以 (x, z) 为心、距离平方 ≤ r2 的格，按格号升序回调 fn(n, d2)。
 * 包围盒按 sqrt(r2) 外扩一格取，真正的判定只看 d2 ≤ r2。
 */
export function forCells(x, z, r2, fn) {
  const r = Math.sqrt(r2);
  let i0 = Math.floor((x - r + GRID_EXT) / CELL) - 1, i1 = Math.floor((x + r + GRID_EXT) / CELL) + 1;
  let j0 = Math.floor((z - r + GRID_EXT) / CELL) - 1, j1 = Math.floor((z + r + GRID_EXT) / CELL) + 1;
  if (i0 < 0) i0 = 0; if (j0 < 0) j0 = 0; if (i1 > GRID - 1) i1 = GRID - 1; if (j1 > GRID - 1) j1 = GRID - 1;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const n = j * GRID + i, dx = CX[n] - x, dz = CZ[n] - z, d2 = dx * dx + dz * dz;
    if (d2 <= r2) fn(n, d2);
  }
}

/** 取到 0.01 */
export const round2 = (v) => Math.round(v * 100) / 100;
