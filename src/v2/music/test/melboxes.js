// 旋律版的试听 / 自测盒子（E-melody）：把原型 lab/review/round10-旋律/boxes.js 的两只盒子（暖·满、雪·疏）和因果阶梯
// 换成真引擎吃的谱（score）。地面按 8 段给，同时造一份最小的求值结果（react：有效地面粗网格 + 台地 + top + 挂件状态），
// 这样奇观（top）、灯串挂在树上、移调（台地占比）都走真引擎的同一条路。
import { GRID, GRID_EXT, CELL, GT } from '../../contract.js';

const TAU = Math.PI * 2;
const segOf = (th) => Math.floor((((th % TAU) + TAU) % TAU) / (TAU / 8));
const P = (list) => list.map(([kind, step, band], i) => ({ id: i + 1, kind, step, band }));

/**
 * sectors：8 段地面（'grass'|'flower'|'snow'|'water'|'path'|'ice'|'none'）；terrR：半径 < terrR 的刷过的格子是台地（0 = 没有）；
 * top：奇观；states：{ id: { states, partner } }
 */
export function makeScore({ sectors, props, speed = 1, terrR = 0, top = null, states = {}, song = 0 }) {
  const ground = new Uint8Array(GRID * GRID), terrace = new Uint8Array(GRID * GRID);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const x = -GRID_EXT + (i + 0.5) * CELL, z = -GRID_EXT + (j + 0.5) * CELL, r = Math.hypot(x, z);
    if (r >= 7) continue;
    const t = sectors[segOf(Math.atan2(z, x))];
    const n = j * GRID + i;
    ground[n] = Math.max(0, GT.indexOf(t));
    if (t !== 'none' && r < terrR) terrace[n] = 1;
  }
  const propStates = {};
  for (const p of props) propStates[p.id] = { kind: p.kind, step: p.step, band: p.band, states: [], partner: {}, light: null, litBy: null, ...(states[p.id] || {}) };
  const react = { version: 1, ground, terrace, propStates, reactions: [], wonders: top ? [{ wid: top }] : [], top, near: [], gifts: [], bridges: [] };
  return {
    speed, song, react,
    ground: { sample: (r, th) => ({ type: r < 7 ? sectors[segOf(th)] : 'none', terrace: r < terrR && sectors[segOf(th)] !== 'none' }) },
    props: props.map((p) => ({ id: p.id, kind: p.kind, step: p.step, band: p.band })),
  };
}

/** 暖 · 满：草 / 花 / 水 / 路都有，20 件立件（一串灯串挂在第 8 拍的小松上），快档 */
export function warmFull(o = {}) {
  const props = P([['tree', 0, 1], ['lamp', 2, 5], ['bird', 3, 6], ['tree', 4, 2], ['stone', 6, 3], ['tree', 8, 1], ['lights', 8, 1], ['lamp', 10, 6], ['gift', 12, 3], ['bridge', 13, 2],
    ['snowman', 14, 6], ['star', 15, 7], ['tree', 16, 2], ['lamp', 18, 5], ['tree', 20, 1], ['stone', 22, 3], ['tree', 24, 2], ['lamp', 26, 6], ['lily', 28, 6], ['lily', 30, 7]])
    .filter((p) => p.kind !== 'bridge');   // 小桥不是立件（求值器从地面认出来）；原型里那一件这里不摆
  return makeScore({ sectors: ['grass', 'flower', 'water', 'water', 'grass', 'path', 'path', 'grass'], props, speed: 2,
    states: { 7: { states: ['hung'], partner: { host: 6 } }, 6: { states: [], partner: { string: 7 } } }, ...o });
}
/** 雪 · 疏：大半是雪和冰，两段没刷，5 件立件，慢档；台地约 26%（移调 +2） */
export function snowSparse(o = {}) {
  return makeScore({ sectors: ['snow', 'snow', 'none', 'ice', 'snow', 'none', 'snow', 'snow'], props: P([['tree', 0, 1], ['snowman', 4, 6], ['lamp', 12, 5], ['snowman', 20, 5], ['star', 27, 7]]),
    speed: 0, terrR: 3.6, ...o });
}
/** 空盒子 */
export function emptyBox(o = {}) { return makeScore({ sectors: Array(8).fill('none'), props: [], speed: 1, ...o }); }

const G4W4 = ['grass', 'grass', 'grass', 'grass', 'water', 'water', 'water', 'water'];
const TREES = [['tree', 0, 1], ['tree', 8, 2], ['tree', 16, 1], ['tree', 24, 2]];
/** 因果阶梯（§7.6）：同一首歌，轻拧一圈，每一步只多做一件事 */
export const LADDER = [
  ['0 空盒子', () => emptyBox()],
  ['1 刷上草', () => makeScore({ sectors: Array(8).fill('grass'), props: [] })],
  ['2 后半圈刷成水', () => makeScore({ sectors: G4W4, props: [] })],
  ['3 摆 4 棵小松', () => makeScore({ sectors: G4W4, props: P(TREES) })],
  ['4 再摆 2 盏灯', () => makeScore({ sectors: G4W4, props: P([...TREES, ['lamp', 4, 5], ['lamp', 20, 6]]) })],
  ['5 全刷成雪', () => makeScore({ sectors: Array(8).fill('snow'), props: P([...TREES, ['lamp', 4, 5], ['lamp', 20, 6]]) })],
];
