// 手写的「求值结果」（contract.js 的 Result 形状），给 selftest 的 M2 部分用：不依赖 A 线的求值器，规则改了也不影响音乐自测。
// 地面按格画（有效地面 GT 名字），立件的状态直接写死。
import { GT, GRID, GRID_EXT, CELL, CELLS, RESULT_VERSION } from '../../contract.js';

const GI = Object.fromEntries(GT.map((g, i) => [g, i]));
const STATE_RID = { melting: 'N1', freezing: 'N2', grown: 'N3', frost: 'N4', lit: 'N5', warmth: 'N6', reflect: 'N12', hearth: 'N17', echo: 'N18' };

/**
 * spec = { ground(x, z, r, deg) → 'grass' | ['snow', terrace?] …（GT 名字，含 melt / ice）,
 *          props: [{ id, kind, step, band, states?, light?, litBy?, partner? }], top?, wonders?, gifts? }
 * 返回 { score, result }：score 可直接 music.setScore（band 由 spec 给，react = result）
 */
export function fakeBox(spec) {
  const ground = new Uint8Array(CELLS), terrace = new Uint8Array(CELLS), derived = new Uint8Array(CELLS);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const x = -GRID_EXT + (i + 0.5) * CELL, z = -GRID_EXT + (j + 0.5) * CELL, r = Math.hypot(x, z);
    if (r >= 7) continue;
    let v = spec.ground(x, z, r, ((Math.atan2(z, x) * 180) / Math.PI + 360) % 360);
    if (typeof v === 'string') v = [v, false];
    const n = j * GRID + i;
    ground[n] = GI[v[0]] ?? 0;
    terrace[n] = v[1] ? 1 : 0;
    if (v[0] === 'melt') derived[n] = 1; else if (v[0] === 'ice') derived[n] = 2;
  }
  const propStates = {}, reactions = [];
  for (const p of spec.props) {
    const states = p.states || [];
    propStates[p.id] = { kind: p.kind, step: p.step, rq: 100, band: p.band, cell: 0, ground: 'grass', terrace: states.includes('echo'), attrs: [], states,
      light: p.light ?? null, litBy: p.litBy ?? null, litHop: p.litBy != null ? 1 : -1, partner: p.partner || {} };
    for (const s of states) if (STATE_RID[s]) reactions.push({ rid: STATE_RID[s], key: `${STATE_RID[s]}:${p.id}`, layer: 4, anchor: p.id, cause: [], cells: [], pairs: [] });
  }
  const result = { version: RESULT_VERSION, derived, warm: new Uint8Array(CELLS), ground, terrace, ice: { label: new Int16Array(CELLS).fill(-1), comps: [] },
    propStates, reactions, wonders: spec.wonders || [], top: spec.top ?? null, near: [], gifts: spec.gifts || [] };
  const score = { ground: { sample: () => ({ type: 'none', terrace: false }) }, props: spec.props.map((p) => ({ id: p.id, kind: p.kind, step: p.step, band: p.band })), speed: spec.speed ?? 2, react: result };
  return { score, result };
}

const seg = (deg) => Math.floor(deg / 45);
/** 一个覆盖 M2 大多数规则的盒子：8 段 = 草 / 雪 / 水 / 冰 / 草 / 融水 / 草 / 路；立件带各种状态，含新三样和小住客 */
export function m2Box(opts = {}) {
  return fakeBox({
    speed: 2,
    ground: (x, z, r, d) => {
      const s = seg(d);
      if (s === 1) return 'snow';
      if (s === 2) return 'water';
      if (s === 3) return 'ice';
      if (s === 5) return 'melt';
      if (s === 7) return 'path';
      return [s === 0 && r < 3 ? 'flower' : 'grass', s === 6 && r < 3.5];
    },
    props: [
      { id: 1, kind: 'lamp', step: 0, band: 5, states: ['melting', 'hearthLamp'] },
      { id: 2, kind: 'snowman', step: 1, band: 3, states: ['hearth'], partner: { hearth: 1 } },     // +2 拍被第 3 拍的立件占了 → 挪到 1.5
      { id: 3, kind: 'tree', step: 3, band: 4, states: ['lit', 'warmth', 'grown', ...(opts.top === 'festive' ? ['festive'] : [])], light: 'warm', litBy: 1 },   // 点亮 > 暖意：只挂一个跟随音
      { id: 4, kind: 'gift', step: 6, band: 3 },
      { id: 5, kind: 'star', step: 9, band: 4, states: ['reflect'] },
      { id: 6, kind: 'snowman', step: 13, band: 4, states: ['freezing'] },
      { id: 7, kind: 'lily', step: 15, band: 5, states: ['frost'] },
      { id: 8, kind: 'lily', step: 16, band: 3 },                       // 下一件只隔 1 拍：三连音不压缩
      { id: 9, kind: 'guest', step: 18, band: 2 },
      { id: 10, kind: 'stone', step: 20, band: 2, states: ['echo'] },
      { id: 11, kind: 'tree', step: 24, band: 3, states: ['warmth', ...(opts.eve ? ['festive', 'crowned'] : [])], ...(opts.eve ? { partner: { crown: 15 } } : {}) },
      { id: 12, kind: 'lamp', step: 28, band: 6, states: ['reflect'] },
      // 雪人在水边（+2 拍空）但没有 hearth 状态：有 react 时不该自己算炉边
      { id: 13, kind: 'snowman', step: 30, band: 5 },
      { id: 14, kind: 'lamp', step: 31, band: 5 },
      // opts.eve（S-p1）：一颗星挂在第 24 拍那棵小松的树顶（同坐标），平安夜成立
      ...(opts.eve ? [{ id: 15, kind: 'star', step: 24, band: 3, states: ['hung'], partner: { host: 11 } }] : []),
    ],
    gifts: [{ id: 4, content: opts.content || 'boat', from: { ground: 'water' } }],
    top: opts.eve ? 'eve' : opts.top ?? null,
    wonders: opts.eve ? [{ wid: 'eve', key: 'eve:p11', rank: 3, anchor: { prop: 11 }, variant: 'lamp', members: [4, 11, 15], top: true }]
      : opts.top ? [{ wid: opts.top, key: `${opts.top}:p3`, rank: 1, anchor: { prop: 3 }, variant: opts.top === 'festive' ? 'lamp' : null, members: [3], top: true }] : [],
  });
}
/**
 * 调式回差 / 按圈锁存用：第 0..nSnow−1 拍那几条线是雪，接着 nGrass 条是草，其余是路（每条线 = 11.25°）。
 * half = true：第 nSnow 拍那条线只有内半圈（r < 3.5）是雪、外面是路——雪比草多半条线（≈ 1.6%，在 3% 回差以内）
 */
export function coverBox(nSnow, nGrass, half = false, eve = false) {
  const W = 11.25;
  return fakeBox({
    speed: 2,
    ground: (x, z, r, d) => {
      const k = Math.floor(d / W + 0.5) % 32;   // 离这格最近的那条线
      if (k < nSnow) return 'snow';
      if (half && k === nSnow) return r < 3.5 ? 'snow' : 'path';
      const g0 = nSnow + (half ? 1 : 0);
      return k < g0 + nGrass ? 'grass' : 'path';
    },
    props: [{ id: 1, kind: 'tree', step: 2, band: 3, ...(eve ? { states: ['festive', 'crowned'], partner: { crown: 5 } } : {}) }, { id: 2, kind: 'stone', step: 10, band: 4 }, { id: 3, kind: 'lamp', step: 18, band: 5 }, { id: 4, kind: 'snowman', step: 26, band: 2 },
      ...(eve ? [{ id: 5, kind: 'star', step: 2, band: 3, states: ['hung'], partner: { host: 1 } }, { id: 6, kind: 'gift', step: 3, band: 3 }] : [])],
    // eve：小调盒里平安夜成立（S-p1 W9：下一个圈界转大调）
    top: eve ? 'eve' : null,
    wonders: eve ? [{ wid: 'eve', key: 'eve:p1', rank: 3, anchor: { prop: 1 }, variant: 'lamp', members: [1, 5, 6], top: true }] : [],
  });
}
