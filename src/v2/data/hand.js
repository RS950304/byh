// [gift·b5] 亲手痕迹（docs/编辑交互改版方案.html 2.2 节；用户拍板：逐件写进链接）。纯函数，不依赖 three。
//   「亲手放的」= 和起步盒（玩家从哪只现成盒 / 空景开始做的，壳记在本机 mb.v2.startRef）比对：起步盒里没有的同种、同拍、同半径的那件。
//     起步盒里本来就有一件一模一样的（同种、同拍、同半径），就算盒子自带的；挪过位置的算亲手放的（方案第六节第 4 题：这个误判方向可以接受）。
//   「刷了几处」= 地面和起步盒不同的格子，按八邻接连成片，数够大的片（太碎的不算，免得一笔擦边算成好几处）。
//   制作端（金粉圈、写信页那一句）和链接里的 HAND 位（收礼端的暖光、「亲手摆的」那一行）都从这里算，口径一致。
import { GRID, R_Q, inside } from './codec3.js';

/** 一处至少几格（一格 0.29 见方；最小的笔刷一点也有十来格） */
export const SPOT_MIN = 4;

const rqOf = (p) => (Number.isInteger(p.rq) ? p.rq : Math.round((p.r ?? 0) / R_Q));
const keyOf = (p) => `${p.kind ?? p.type}:${p.step}:${rqOf(p)}`;

/**
 * 每件是不是亲手放的。
 * @param props [{ kind | type, step, r | rq }]（顺序随意；返回同序）
 * @param ref   起步盒（decodeBox3 的 box）；null = 不知道起点 → 全算盒子自带的（宁可少说，不乱说）
 * @returns boolean[]
 */
export function handMarks(props, ref) {
  if (!ref || !Array.isArray(ref.props)) return props.map(() => false);
  const bag = new Map();
  for (const q of ref.props) { const k = keyOf(q); bag.set(k, (bag.get(k) || 0) + 1); }
  return props.map((p) => {
    const k = keyOf(p), c = bag.get(k) || 0;
    if (c > 0) { bag.set(k, c - 1); return false; }
    return true;
  });
}

/**
 * 地面刷了几处：grid 和 ref.grid 不同的岛内格，八邻接连成的片里 ≥ SPOT_MIN 格的个数。
 * @param grid   Uint8Array(48×48) 粗网格（quantize 的结果）
 * @param ref    起步盒；null → 0
 */
export function brushSpots(grid, ref, min = SPOT_MIN) {
  if (!grid || !ref || !ref.grid) return 0;
  const N = GRID, diff = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const n = j * N + i; if (inside(i, j) && grid[n] !== ref.grid[n]) diff[n] = 1; }
  const seen = new Uint8Array(N * N), stack = [];
  let spots = 0;
  for (let s = 0; s < N * N; s++) {
    if (!diff[s] || seen[s]) continue;
    let size = 0;
    seen[s] = 1; stack.push(s);
    while (stack.length) {
      const n = stack.pop(), i = n % N, j = (n / N) | 0;
      size++;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const x = i + di, y = j + dj;
        if (x < 0 || y < 0 || x >= N || y >= N) continue;
        const m = y * N + x;
        if (diff[m] && !seen[m]) { seen[m] = 1; stack.push(m); }
      }
    }
    if (size >= min) spots++;
  }
  return spots;
}

/** 写信页那一句（数来自和起步盒的比对） */
export function handLine(nProps, nSpots) {
  if (!nProps && !nSpots) return { text: '还没有你亲手放的东西，要不要添一件？', soft: true };
  const parts = [];
  if (nProps) parts.push(`放了 ${nProps} 件`);
  if (nSpots) parts.push(`刷了 ${nSpots} 处`);
  return { text: `这只盒子里，你亲手${parts.join('、')}`, soft: false };
}

/** 收礼端听完后那一行（who = 落款；没落款 = TA） */
export function recvHandLine(n, who) {
  const w = String(who || '').trim() || 'TA';
  const sp = (c) => (/[A-Za-z0-9]/.test(c) ? ' ' : '');   // 英文名两边留空格：「是 Ryan 亲手摆的」
  return `里面有 ${n} 样，是${sp(w[0])}${w}${sp(w[w.length - 1])}亲手摆的`;
}
