// 求值器的桩：A 线的 src/v2/react/index.js 还没交付（或 ?stub=react）时，壳用它把「松手求值 → diff → 演出 / 音乐」这条线接通。
// 只实现壳自己要用的一小部分（照 docs/m2-contract.md §2.1 的同一套规则和数字）：
//   暖区、N1 融雪、N2 结冰、N4 挂霜、N17 炉边、N10 拆礼物的内容、差一点 N1 / N2（far）。
// 其余反应、奇观、点亮一律不产出。结果的形状照 contract.js 的 Result / Diff；A 交付后这个文件不再被加载。
import { GRID, CELL, CELLS, OUT, R_Q, COS32, SIN32, R2, NEAR_D, DERIVED, GT, PROP_KINDS, RESULT_VERSION,
  GIFT_BY_NEIGHBOR, GIFT_BY_GROUND, KIND_ATTRS, STATE_ORDER, PLANTS } from '../contract.js';

export const STUB = true;
const KI = (s) => (s / 3) | 0, LV = (s) => s % 3;            // codec3 符号 → 种类 / 高度级
const BK = ['none', 'grass', 'snow', 'water', 'flower', 'path', 'snow'];   // snowgrass 对外算雪
const cx = (i) => -7 + (i + 0.5) * CELL;
const isSnow = (s) => s !== OUT && (KI(s) === 2 || KI(s) === 6);
const isWater = (s) => s !== OUT && (KI(s) === 3 || LV(s) === 2);
const sq = (x) => x * x;

function placeOf(p) { const r = p.rq * R_Q; return { x: r * COS32[p.step], z: r * SIN32[p.step] }; }
function cellOf(x, z) { const i = Math.floor((x + 7) / CELL), j = Math.floor((z + 7) / CELL); return i >= 0 && j >= 0 && i < GRID && j < GRID ? j * GRID + i : -1; }
const canon = (a, b) => a.step - b.step || a.rq - b.rq || PROP_KINDS.indexOf(a.kind) - PROP_KINDS.indexOf(b.kind) || a.id - b.id;

export function evaluate(base) {
  const g = base.grid, props = base.props.slice().sort(canon).map((p) => ({ ...p, ...placeOf(p) }));
  const lamps = props.filter((p) => p.kind === 'lamp'), men = props.filter((p) => p.kind === 'snowman');
  const derived = new Uint8Array(CELLS), warm = new Uint8Array(CELLS), ground = new Uint8Array(CELLS), terrace = new Uint8Array(CELLS);
  const reactions = [], near = [], gifts = [], propStates = {};
  const minD2 = (p, test) => { let best = Infinity, bn = -1; for (let n = 0; n < CELLS; n++) { if (!test(g[n])) continue; const d = sq(cx(n % GRID) - p.x) + sq(cx((n / GRID) | 0) - p.z); if (d < best) { best = d; bn = n; } } return { d2: best, n: bn }; };
  // 1 暖区
  for (let n = 0; n < CELLS; n++) {
    if (g[n] === OUT) continue;
    const x = cx(n % GRID), z = cx((n / GRID) | 0);
    for (const l of lamps) if (sq(x - l.x) + sq(z - l.z) <= R2.MELT) { warm[n] = 1; break; }
    terrace[n] = LV(g[n]) === 1 ? 1 : 0;
  }
  for (const p of props) {
    const cell = cellOf(p.x, p.z);
    propStates[p.id] = { kind: p.kind, step: p.step, rq: p.rq, band: 0, cell, ground: 'none', terrace: cell >= 0 && terrace[cell] === 1, attrs: (KIND_ATTRS[p.kind] || []).slice(), states: [], light: null, litBy: null, litHop: 0, partner: {} };
  }
  const add = (id, s) => { const st = propStates[id].states; if (!st.includes(s)) st.push(s); };
  // 2 融雪 N1
  for (const l of lamps) {
    const cells = [];
    for (let n = 0; n < CELLS; n++) if (isSnow(g[n]) && sq(cx(n % GRID) - l.x) + sq(cx((n / GRID) | 0) - l.z) <= R2.MELT) { cells.push(n); derived[n] = DERIVED.MELT; }
    if (cells.length) { reactions.push({ rid: 'N1', key: `N1:${l.id}`, layer: 2, anchor: l.id, cause: [l.id], cells, pairs: [{ from: { prop: l.id }, to: { cells } }] }); add(l.id, 'melting'); }
    else {
      const m = minD2(l, isSnow), d = Math.sqrt(m.d2) - 1.2;
      if (m.n >= 0 && d > 0 && d <= NEAR_D) near.push({ key: `N1:${l.id}:far`, rid: 'N1', kind: 'far', anchor: l.id, other: { cells: [m.n] }, gap: Math.round(d * 100) / 100, blocker: null, missing: null });
    }
  }
  // 3 结冰 N2
  for (const s of men) {
    const cells = [];
    for (let n = 0; n < CELLS; n++) if (isWater(g[n]) && !warm[n] && sq(cx(n % GRID) - s.x) + sq(cx((n / GRID) | 0) - s.z) <= R2.FREEZE) { cells.push(n); derived[n] = DERIVED.ICE; }
    if (cells.length) { reactions.push({ rid: 'N2', key: `N2:${s.id}`, layer: 3, anchor: s.id, cause: [s.id], cells, pairs: [{ from: { prop: s.id }, to: { cells } }] }); add(s.id, 'freezing'); }
    else {
      const m = minD2(s, isWater), d = Math.sqrt(m.d2) - 1.0;
      if (m.n >= 0 && d > 0 && d <= NEAR_D) near.push({ key: `N2:${s.id}:far`, rid: 'N2', kind: 'far', anchor: s.id, other: { cells: [m.n] }, gap: Math.round(d * 100) / 100, blocker: null, missing: null });
    }
  }
  // 有效地面
  for (let n = 0; n < CELLS; n++) {
    if (g[n] === OUT) { ground[n] = 0; continue; }
    const b = BK[KI(g[n])], gt = derived[n] === DERIVED.MELT ? 'melt' : derived[n] === DERIVED.ICE ? 'ice' : b;   // 挖低没水的格照 groundAt 报原种类（音乐不变）
    ground[n] = GT.indexOf(gt);
  }
  for (const p of props) { const st = propStates[p.id]; st.ground = st.cell >= 0 ? GT[ground[st.cell]] : 'none'; }
  // 4 挂霜 N4、炉边 N17、拆礼物 N10
  for (const p of props) {
    const st = propStates[p.id];
    if (PLANTS.includes(p.kind)) {
      const onSnow = st.ground === 'snow', byMan = men.some((s) => sq(s.x - p.x) + sq(s.z - p.z) <= R2.ADJ);
      if ((onSnow || byMan) && !(st.cell >= 0 && warm[st.cell])) { add(p.id, 'frost'); reactions.push({ rid: 'N4', key: `N4:${p.id}`, layer: 4, anchor: p.id, cause: [p.id], cells: [], pairs: [] }); }
    }
    if (p.kind === 'snowman') {
      let best = null, bd = Infinity;
      for (const l of lamps) { const d = sq(l.x - p.x) + sq(l.z - p.z); if (d <= R2.ADJ && d < bd) { bd = d; best = l; } }
      if (best) { add(p.id, 'hearth'); add(best.id, 'hearthLamp'); st.partner.hearth = best.id; reactions.push({ rid: 'N17', key: `N17:${p.id}`, layer: 4, anchor: p.id, cause: [best.id, p.id].sort((a, b) => a - b), cells: [], pairs: [{ from: { prop: best.id }, to: { prop: p.id } }] }); }
    }
    if (p.kind === 'gift') {
      let best = null, bd = Infinity;
      for (const q of props) { if (q === p || q.kind === 'gift' || q.kind === 'guest') continue; const d = sq(q.x - p.x) + sq(q.z - p.z); if (d <= R2.ADJ && d < bd) { bd = d; best = q; } }
      const content = best ? GIFT_BY_NEIGHBOR[best.kind] : GIFT_BY_GROUND[st.ground] || 'confetti';
      gifts.push({ id: p.id, content, from: best ? { prop: best.id } : { ground: st.ground } });
      reactions.push({ rid: 'N10', key: `N10:${p.id}`, layer: 4, anchor: p.id, cause: [p.id], cells: [], pairs: [] });
    }
  }
  for (const id in propStates) propStates[id].states.sort((a, b) => STATE_ORDER.indexOf(a) - STATE_ORDER.indexOf(b));
  reactions.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  near.sort((a, b) => a.gap - b.gap || (a.key < b.key ? -1 : 1));
  const label = new Int16Array(CELLS).fill(-1);
  return { version: RESULT_VERSION, derived, warm, ground, terrace, ice: { label, comps: [] }, propStates, reactions, wonders: [], top: null, near, gifts, stub: true };
}

export function diff(prev, cur) {
  const ids = (r) => Object.keys(r ? r.propStates : {}).map(Number);
  const keyed = (a) => new Map(a.map((x) => [x.key, x]));
  const pr = keyed(prev ? prev.reactions : []), cr = keyed(cur.reactions), pn = keyed(prev ? prev.near : []), cn = keyed(cur.near);
  const pi = new Set(ids(prev)), ci = new Set(ids(cur));
  const cellsDiff = (code) => { const added = [], removed = []; for (let n = 0; n < CELLS; n++) { const a = prev ? prev.derived[n] === code : false, b = cur.derived[n] === code; if (b && !a) added.push(n); if (a && !b) removed.push(n); } return { added, removed }; };
  const states = [];
  for (const id of ci) { const a = prev && prev.propStates[id] ? prev.propStates[id].states : [], b = cur.propStates[id].states; const ad = b.filter((s) => !a.includes(s)), rm = a.filter((s) => !b.includes(s)); if (ad.length || rm.length) states.push({ id, added: ad, removed: rm }); }
  const pg = new Map((prev ? prev.gifts : []).map((x) => [x.id, x.content]));
  return {
    initial: !prev,
    props: { added: [...ci].filter((i) => !pi.has(i)), removed: [...pi].filter((i) => !ci.has(i)) },
    reactions: { added: [...cr.values()].filter((x) => !pr.has(x.key)), removed: [...pr.values()].filter((x) => !cr.has(x.key)), kept: [...cr.keys()].filter((k) => pr.has(k)), grew: [], shrank: [] },
    cells: { melt: cellsDiff(DERIVED.MELT), ice: cellsDiff(DERIVED.ICE), warm: { added: [], removed: [] } },
    states, light: [],
    wonders: { added: [], removed: [], top: { from: prev ? prev.top : null, to: cur.top } },
    near: { added: [...cn.values()].filter((x) => !pn.has(x.key)), removed: [...pn.values()].filter((x) => !cn.has(x.key)) },
    gifts: cur.gifts.filter((x) => pg.get(x.id) !== x.content).map((x) => ({ id: x.id, from: pg.get(x.id) ?? null, to: x.content })),
  };
}

export function sampleGround(result) {
  return (x, z) => {
    const n = cellOf(x, z);
    if (n < 0 || Math.hypot(x, z) > 7) return { type: 'none', terrace: false, melt: false };
    const t = GT[result.ground[n]];
    return { type: t === 'melt' ? 'water' : t, terrace: result.terrace[n] === 1, melt: t === 'melt' };
  };
}
export function validate() { return { ok: true, stub: true }; }
