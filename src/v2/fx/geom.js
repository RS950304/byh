// fx 公共小工具：格 ↔ 坐标、立件位置、状态色。只依赖 contract.js（不依赖 three，node 自测可用）。
import { GRID, GRID_EXT, CELL, CELLS, R_Q, COS32, SIN32, STATE_COLOR, FOLLOW_PRIORITY, RID_ORDER, PROP_KINDS, LIGHT_TONE } from '../contract.js';

/** 格心（岛坐标 x, z） */
export const cellX = (n) => -GRID_EXT + ((n % GRID) + 0.5) * CELL;
export const cellZ = (n) => -GRID_EXT + (((n / GRID) | 0) + 0.5) * CELL;
export function cellAtXZ(x, z) {
  const i = Math.floor((x + GRID_EXT) / CELL), j = Math.floor((z + GRID_EXT) / CELL);
  return i < 0 || j < 0 || i >= GRID || j >= GRID ? -1 : j * GRID + i;
}
/** 立件在岛上的位置（contract §3 的运算顺序） */
export function propXZ(step, rq) { const r = rq * R_Q; return { x: r * COS32[step], z: r * SIN32[step] }; }

/** 一组格子的形心和外接半径（相对某点 (x, z) 的最远距离） */
export function cellsSpan(cells, x, z) {
  let cx = 0, cz = 0, far = 0;
  for (const n of cells) {
    const a = cellX(n), b = cellZ(n);
    cx += a; cz += b;
    if (x != null) far = Math.max(far, Math.hypot(a - x, b - z));
  }
  const k = cells.length || 1;
  cx /= k; cz /= k;
  let rad = 0;
  for (const n of cells) rad = Math.max(rad, Math.hypot(cellX(n) - cx, cellZ(n) - cz));
  return { cx, cz, rad: rad + CELL * 0.75, far: far + CELL * 0.75 };
}

/** 状态 → 反应号（过线取色用） */
export const STATE_RID = Object.freeze({
  melting: 'N1', freezing: 'N2', grown: 'N3', frost: 'N4', lit: 'N5', warmth: 'N6',
  reflect: 'N12', hearth: 'N17', hearthLamp: 'N17', echo: 'N18', glint: null, festive: null,
});
/** 过线的状态色：按 FOLLOW_PRIORITY，再按 RID_ORDER 取第一个有色的；没有返回 null。返回 '#rrggbb' */
export function crossColor(ps) {
  if (!ps || !ps.states || !ps.states.length) return null;
  const rids = new Set(ps.states.map((s) => STATE_RID[s]).filter(Boolean));
  const order = [...FOLLOW_PRIORITY, ...RID_ORDER.filter((r) => !FOLLOW_PRIORITY.includes(r))];
  for (const rid of order) {
    if (!rids.has(rid)) continue;
    if (rid === 'N5') return STATE_COLOR[ps.light === 'cold' ? 'N5cold' : 'N5warm'];
    if (rid === 'N12') return lightColor(ps);
    const c = STATE_COLOR[rid];
    if (c) return c;
  }
  return null;
}
/** 光源色：小灯暖、星星冷；被点亮的植物按它的光调 */
export function lightColor(ps) {
  const tone = ps.light || LIGHT_TONE[ps.kind] || 'warm';
  return STATE_COLOR[tone === 'cold' ? 'N5cold' : 'N5warm'];
}

/** 规范序键（step, rq, kindIndex, id） */
export function canonKey(ps, id) {
  if (!ps) return [99, 999, 99, id];
  return [ps.step, ps.rq ?? 0, PROP_KINDS.indexOf(ps.kind), id];
}
export function cmpKey(a, b) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; }

export { GRID, CELL, CELLS };
