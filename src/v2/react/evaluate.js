// 求值器：base → result（docs/m2-contract.md §2.1、§3）。纯函数，不改 base；层序照 rules.js 的 RULE_TABLE。
//
// 确定性：立件先按规范序 (step, rq, kindIndex, id) 排好再算；「最近」的平局一律按规范序取前者；
// 所有输出数组升序；propStates 按 id 升序建键。没有三角函数，几何全部查 geom.js 的表。
import {
  PROP_KINDS, KIND_ATTRS, LIGHT_TONE, GT, DERIVED, OUT, CELLS, GRID, CELL, R2, NEAR_D, AURORA_MIN_ICE, AURORA_NEAR_ICE, FREEZE_CAP,
  GIFT_BY_NEIGHBOR, GIFT_BY_GROUND, STATE_ORDER, RID_ORDER, WONDERS, REACTIONS, RESULT_VERSION, HANG_HOSTS,
} from '../contract.js';
import { CX, CZ, PX, PZ, BAND, RQ_N, cellOf, forCells, round2 } from './geom.js';
import { findBridges } from './bridges.js';   // 12-02 xB 小桥跨溪

// 有效地面下标
const G_NONE = 0, G_SNOW = 2, G_WATER = 3, G_MELT = 6, G_ICE = 7;
const WATERY = (g) => g === G_WATER || g === G_MELT || g === G_ICE;
const KIND_INDEX = Object.fromEntries(PROP_KINDS.map((k, i) => [k, i]));
const IS_PLANT = { tree: true, lily: true };
const NO_RULES = { guest: true, lights: true, bird: true, squirrel: true, cottage: true, plum: true };   // [scene·r2] 小木屋、糖梅树（主题大件）同小松鼠   // [fb·12-06] 小松鼠什么规则都不参加（连挂上也没有）   // [xA] 除了「挂上」什么规则都不参加的种类
const STATE_RANK = Object.fromEntries(STATE_ORDER.map((s, i) => [s, i]));
const RID_RANK = Object.fromEntries(RID_ORDER.map((r, i) => [r, i]));
const RID_LAYER = Object.fromEntries(REACTIONS.map((r) => [r.rid, r.layer]));
const WONDER = Object.fromEntries(WONDERS.map((w) => [w.wid, w]));
// 线性门槛（差一点要用距离差）
const R_ADJ = Math.sqrt(R2.ADJ), R_MELT = Math.sqrt(R2.MELT), R_FREEZE = Math.sqrt(R2.FREEZE), R_WATER = Math.sqrt(R2.WATER);
const sq = (v) => v * v;
const FAR2 = { ADJ: sq(R_ADJ + NEAR_D), MELT: sq(R_MELT + NEAR_D), FREEZE: sq(R_FREEZE + NEAR_D), WATER: sq(R_WATER + NEAR_D) };

/** 底层符号 → 底层地面下标（GT 前 6 项）：挖低一律算水（rebuild 在挖低处蓄水），snowgrass 算雪，岛外 none */
const BASE_G = new Uint8Array(256);
for (let s = 0; s < 256; s++) {
  const kind = (s / 3) | 0, level = s % 3;
  if (s === OUT || kind > 6) BASE_G[s] = G_NONE;
  else if (level === 2) BASE_G[s] = G_WATER;
  else BASE_G[s] = kind === 6 ? G_SNOW : kind;
}

const asc = (a, b) => a - b;
const uniqSorted = (xs) => { const s = [...new Set(xs)].sort(asc); return s; };

/**
 * 结冰蔓延（12-01 H2）。纯整数倒角距离 + 固定邻居顺序，结果与立件输入顺序无关（雪人已按规范序传进来）。
 * @param {Uint8Array} freezable  每格 1 = 能冻（底层是水且不在暖区）
 * @param {object[]} sm  挨着水的雪人（规范序），带 x、z、rank
 * @param {Map} touch  雪人 → 1.0 圈里的能冻格
 * @param {number} cap  每个雪人的上限（挨着几片水就按片平分）
 * @returns {Map} 雪人 → 归它的冰格（升序）
 */
function freezeBodies(freezable, sm, touch, cap) {
  const out = new Map();
  if (!sm.length) return out;
  // 1 水面连通片（4 连通，格号升序扫，片号 = 最小格号）
  const body = new Int32Array(CELLS).fill(-1);
  const stack = [];
  for (let n0 = 0; n0 < CELLS; n0++) {
    if (!freezable[n0] || body[n0] >= 0) continue;
    body[n0] = n0; stack.push(n0);
    while (stack.length) {
      const n = stack.pop(), i = n % GRID;
      if (i > 0 && freezable[n - 1] && body[n - 1] < 0) { body[n - 1] = n0; stack.push(n - 1); }
      if (i < GRID - 1 && freezable[n + 1] && body[n + 1] < 0) { body[n + 1] = n0; stack.push(n + 1); }
      if (n >= GRID && freezable[n - GRID] && body[n - GRID] < 0) { body[n - GRID] = n0; stack.push(n - GRID); }
      if (n < CELLS - GRID && freezable[n + GRID] && body[n + GRID] < 0) { body[n + GRID] = n0; stack.push(n + GRID); }
    }
  }
  // 2 每片的预算：挨着它的雪人的上限之和
  const budget = new Int32Array(CELLS), taken = new Int32Array(CELLS), cnt = new Int32Array(CELLS);
  //    一个雪人同时挨着几片水（站在两条溪中间）：上限按片平分（向下取整），余数给离它最近的那片；总数仍是 cap
  for (const S of sm) {
    const near = new Map();   // 片 → 到雪人最近的距离平方
    for (const n of touch.get(S)) { const dx = CX[n] - S.x, dz = CZ[n] - S.z, d2 = dx * dx + dz * dz, b = body[n]; if (!near.has(b) || d2 < near.get(b)) near.set(b, d2); }
    const bs = [...near.keys()].sort((a, c) => near.get(a) - near.get(c) || a - c);
    const share = Math.floor(cap / bs.length);
    bs.forEach((b, k) => { budget[b] += share + (k === 0 ? cap - share * bs.length : 0); });
  }
  // 3 多起点倒角距离（横竖 2、斜 3；起点距离 = round(2 · 到雪人的距离 / 格宽)）。桶队列，同距离按入队序
  const INF = 0x3fffffff;
  const dist = new Int32Array(CELLS).fill(INF), own = new Int32Array(CELLS).fill(-1), od2 = new Float64Array(CELLS);
  const d2of = (S, n) => { const dx = CX[n] - S.x, dz = CZ[n] - S.z; return dx * dx + dz * dz; };
  const buckets = [];
  const push = (d, n) => { (buckets[d] || (buckets[d] = [])).push(n); };
  // 同距离时：离格更近的雪人拿走这格，再平局取规范序在前的
  const better = (k, d2, n) => own[n] < 0 || d2 < od2[n] || (d2 === od2[n] && sm[k].rank < sm[own[n]].rank);
  sm.forEach((S, k) => {
    for (const n of touch.get(S)) {
      const d2 = d2of(S, n), d = Math.round((2 * Math.sqrt(d2)) / CELL);
      if (d < dist[n]) { dist[n] = d; own[n] = k; od2[n] = d2; push(d, n); }
      else if (d === dist[n] && better(k, d2, n)) { own[n] = k; od2[n] = d2; }
    }
  });
  // 挨着水的雪人至少拿到自己最近的那一格（站在别的雪人身后时，起点格都离别人更近）；只从起点不止一格的雪人那里拿
  const seeds = new Int32Array(sm.length);
  sm.forEach((S, k) => { for (const n of touch.get(S)) if (own[n] === k) seeds[k]++; });
  sm.forEach((S, k) => {
    if (seeds[k]) return;
    let bn = -1, bd = Infinity;
    for (const n of touch.get(S)) { const d2 = d2of(S, n); if (d2 < bd) { bd = d2; bn = n; } }
    const k0 = own[bn];
    if (k0 >= 0 && seeds[k0] < 2) return;
    if (k0 >= 0) seeds[k0]--;
    own[bn] = k; od2[bn] = bd; seeds[k] = 1;
  });
  const relax = (n, m, c) => {
    const nd = dist[n] + c, k = own[n];
    if (nd < dist[m]) { dist[m] = nd; own[m] = k; od2[m] = d2of(sm[k], m); push(nd, m); }
    else if (nd === dist[m] && own[m] !== k) { const d2 = d2of(sm[k], m); if (better(k, d2, m)) { own[m] = k; od2[m] = d2; } }
  };
  // 4 按桶（距离）推进，边推边取：每片取前「预算」格，排序键 (距离, 到归属雪人的距离平方, 格号)。
  //   一片取满就不再往外长（36 个雪人在满岛水上也不用把整岛走一遍）。桶 d 里的格在处理到 d 时距离和归属都已定型（代价 ≥ 2）。
  const sel = new Uint8Array(CELLS);
  const grab = (n) => { sel[n] = 1; };
  const expand = (n) => {
    const i = n % GRID, L = i > 0, Rr = i < GRID - 1, U = n >= GRID, D = n < CELLS - GRID;
    // 固定邻居顺序：左 右 上 下，再四个斜角（斜走要有一个横竖邻居也能冻）
    if (L && freezable[n - 1]) relax(n, n - 1, 2);
    if (Rr && freezable[n + 1]) relax(n, n + 1, 2);
    if (U && freezable[n - GRID]) relax(n, n - GRID, 2);
    if (D && freezable[n + GRID]) relax(n, n + GRID, 2);
    if (L && U && freezable[n - GRID - 1] && (freezable[n - 1] || freezable[n - GRID])) relax(n, n - GRID - 1, 3);
    if (Rr && U && freezable[n - GRID + 1] && (freezable[n + 1] || freezable[n - GRID])) relax(n, n - GRID + 1, 3);
    if (L && D && freezable[n + GRID - 1] && (freezable[n - 1] || freezable[n + GRID])) relax(n, n + GRID - 1, 3);
    if (Rr && D && freezable[n + GRID + 1] && (freezable[n + 1] || freezable[n + GRID])) relax(n, n + GRID + 1, 3);
  };
  const touched = [], cut = new Map();
  for (let d = 0; d < buckets.length; d++) {
    const B = buckets[d];
    if (!B) continue;
    // 先数这一桶每片有几格（片已满的不算）
    for (let q = 0; q < B.length; q++) {
      const n = B[q], b = body[n];
      if (dist[n] !== d || taken[b] >= budget[b]) continue;
      if (cnt[b]++ === 0) touched.push(b);
    }
    // 放得下的整桶取走并往外长；放不下的这片排序后取够、不再往外长
    for (let q = 0; q < B.length; q++) {
      const n = B[q], b = body[n];
      if (dist[n] !== d || taken[b] >= budget[b] || cnt[b] === 0) continue;
      if (cnt[b] <= budget[b] - taken[b]) { grab(n); expand(n); }
      else { let g = cut.get(b); if (!g) cut.set(b, (g = [])); g.push(n); }
    }
    for (const b of touched) { if (!cut.has(b)) taken[b] += cnt[b]; cnt[b] = 0; }
    touched.length = 0;
    for (const [b, g] of cut) {
      g.sort((x, y) => od2[x] - od2[y] || x - y);
      for (let q = 0, room = budget[b] - taken[b]; q < room; q++) grab(g[q]);
      taken[b] = budget[b];
    }
    cut.clear();
  }
  // 按格号升序收集（每个雪人的格天然升序，不用再排）
  for (let n = 0; n < CELLS; n++) {
    if (!sel[n]) continue;
    const S = sm[own[n]];
    let a = out.get(S); if (!a) out.set(S, (a = [])); a.push(n);
  }
  return out;
}

/**
 * @param {import('../contract.js').Base} base
 * @param {{ eve?: boolean }} [opts]  eve：平安夜求值（默认跟 contract 的 WONDERS.eve.built；12-02 起 true）
 * @returns {import('../contract.js').Result}
 */
export function evaluate(base, opts = {}) {
  const grid = base.grid;
  if (!grid || grid.length !== CELLS) throw new TypeError(`evaluate: grid 须为 Uint8Array(${CELLS})`);
  const eveOn = opts.eve ?? WONDER.eve.built;

  // —— 立件：规范序 ——
  const P = [];
  const seen = new Set();
  for (const p of base.props) {
    const k = KIND_INDEX[p.kind];
    if (k === undefined) throw new TypeError(`evaluate: 未知立件 ${p.kind}`);
    if (seen.has(p.id)) throw new TypeError(`evaluate: 立件 id 重复 ${p.id}`);
    seen.add(p.id);
    const step = ((Math.round(p.step) % 32) + 32) % 32;
    let rq = Math.round(p.rq); if (!(rq >= 0)) rq = 0; if (rq > RQ_N - 1) rq = RQ_N - 1;
    const x = PX[step * RQ_N + rq], z = PZ[step * RQ_N + rq];
    let cell = cellOf(x, z);
    if (cell >= 0 && grid[cell] === OUT) cell = -1;
    P.push({ id: p.id, kind: p.kind, k, step, rq, x, z, cell, states: new Set(), light: null, litBy: null, litHop: -1, partner: {}, rank: 0 });
  }
  P.sort((a, b) => a.step - b.step || a.rq - b.rq || a.k - b.k || a.id - b.id);
  P.forEach((p, i) => { p.rank = i; });
  const byId = new Map(P.map((p) => [p.id, p]));
  const d2pp = (a, b) => { const dx = a.x - b.x, dz = a.z - b.z; return dx * dx + dz * dz; };
  const ofKind = (...ks) => P.filter((p) => ks.includes(p.kind));
  const lamps = ofKind('lamp'), stars = ofKind('star'), snowmen = ofKind('snowman'), gifts = ofKind('gift'), guests = ofKind('guest');
  const plants = P.filter((p) => IS_PLANT[p.kind]);
  // 挂上（12-02 R6）：星星和某棵小松的 (step, rq) 完全相同 = 挂在它树顶。只看坐标，链接不加字段；
  //   同一处有几棵树取规范序第一棵；一棵树上不止一颗星时都算挂上，crown 取规范序第一颗。
  //   挂上的星星照旧是光源（点亮、倒影、映光不变），只是位置在树顶；平安夜要它（见层 6）。
  //   [xA] 12-02 扩到灯串（缠小松：树 +strung、partner.string 取规范序第一串）和小鸟（落小松 / 小灯 / 雪人，宿主不加状态）。
  //   宿主种类见 contract.js HANG_HOSTS；同一处几件宿主取规范序第一件。灯串、小鸟不是光源，挂上不改任何别的规则。
  for (const s of P) {
    const hk = HANG_HOSTS[s.kind];
    if (!hk) continue;
    let host = null;
    for (const t of P) if (t !== s && hk.includes(t.kind) && t.step === s.step && t.rq === s.rq) { host = t; break; }
    if (!host) continue;
    s.states.add('hung'); s.partner.host = host.id;
    if (s.kind === 'star' && host.partner.crown == null) { host.partner.crown = s.id; host.states.add('crowned'); }
    if (s.kind === 'lights' && host.partner.string == null) { host.partner.string = s.id; host.states.add('strung'); }
  }
  /** a 的「最近」一件（d2 ≤ lim；平局按规范序），返回 [p, d2] 或 null */
  const nearestOf = (a, list, lim) => {
    let best = null, bd = Infinity;
    for (const b of list) { if (b === a) continue; const d = d2pp(a, b); if (d <= lim && d < bd) { best = b; bd = d; } }
    return best ? [best, bd] : null;
  };

  const reactions = [];
  const addReaction = (rid, anchor, cause, cells, pairs) => {
    reactions.push({ rid, key: `${rid}:${anchor.id}`, layer: RID_LAYER[rid], anchor: anchor.id, cause: uniqSorted(cause), cells, pairs, _rank: anchor.rank });
  };
  const ref = (p) => ({ prop: p.id });

  // —— 层 1：暖区（所有小灯 1.2 圈的并集，按格） ——
  const warm = new Uint8Array(CELLS);
  const lampCells = new Map();
  for (const L of lamps) {
    const cs = [];
    forCells(L.x, L.z, R2.MELT, (n) => { if (grid[n] !== OUT) { warm[n] = 1; cs.push(n); } });
    lampCells.set(L, cs);
  }

  // —— 层 2：融雪 N1（雪 ∩ 暖区 → 融水），暖意 N6（画面，不写派生层） ——
  const derived = new Uint8Array(CELLS);
  const madeBy = new Map();   // 格 → 起因立件 id[]（融了它的灯 / 冻了它的雪人）
  const mark = (n, id) => { const a = madeBy.get(n); if (a) a.push(id); else madeBy.set(n, [id]); };
  const iceBy = new Int32Array(CELLS);   // 冰格 → 冻它的雪人 id（每格只归一个雪人）
  for (const L of lamps) {
    const cells = lampCells.get(L).filter((n) => BASE_G[grid[n]] === G_SNOW);
    if (!cells.length) continue;
    for (const n of cells) { derived[n] = DERIVED.MELT; mark(n, L.id); }
    L.states.add('melting');
    addReaction('N1', L, [L.id], cells, [{ from: ref(L), to: { cells } }]);
  }
  for (const p of plants) {
    const ls = lamps.filter((L) => d2pp(p, L) <= R2.ADJ);
    if (!ls.length) continue;
    p.states.add('warmth');
    addReaction('N6', p, ls.map((L) => L.id), [], ls.map((L) => ({ from: ref(L), to: ref(p) })));
  }

  // —— 层 3：结冰 N2（12-01 H2：冻雪人挨着的整片连通水面，每个雪人最多冻 FREEZE_CAP 格） ——
  //   能冻的格 = 底层是水且不在暖区（暖区按格挡，也挡住蔓延；融水在暖区里，永不结冰）。
  //   挨着 = 雪人 1.0 圈里有能冻的格（这些格是起点）。一片 4 连通的能冻水面上，预算 = FREEZE_CAP × 挨着它的雪人数。
  //   从所有起点一起往外长（整数倒角距离：横竖 2、斜 3，斜走要有一格横竖邻居也能冻，保证 4 连通），
  //   按 (距离, 到最近雪人的距离平方, 格号) 取前「预算」格。每格归最近的那个雪人（平局按规范序），那就是它的 N2 实例。
  const blockedIce = new Map();   // 雪人 → 被暖区挡住的格（差一点用）
  const freezable = new Uint8Array(CELLS);
  for (let n = 0; n < CELLS; n++) freezable[n] = BASE_G[grid[n]] === G_WATER && !warm[n] ? 1 : 0;
  const touch = new Map();        // 雪人 → 挨着的能冻格（格号升序）
  for (const S of snowmen) {
    const cells = [], blocked = [];
    forCells(S.x, S.z, R2.FREEZE, (n) => {
      if (BASE_G[grid[n]] !== G_WATER) return;
      if (warm[n]) blocked.push(n); else cells.push(n);
    });
    if (blocked.length) blockedIce.set(S, blocked);
    if (cells.length) touch.set(S, cells);
  }
  const owned = freezeBodies(freezable, snowmen.filter((S) => touch.has(S)), touch, FREEZE_CAP);
  for (const S of snowmen) {
    const cells = owned.get(S);
    if (!cells || !cells.length) continue;
    for (const n of cells) { derived[n] = DERIVED.ICE; iceBy[n] = S.id; }
    S.states.add('freezing');
    addReaction('N2', S, [S.id], cells, [{ from: ref(S), to: { cells } }]);
  }

  // 有效地面、台地
  const ground = new Uint8Array(CELLS), terrace = new Uint8Array(CELLS);
  for (let n = 0; n < CELLS; n++) {
    const s = grid[n];
    ground[n] = derived[n] === DERIVED.MELT ? G_MELT : derived[n] === DERIVED.ICE ? G_ICE : BASE_G[s];
    terrace[n] = s !== OUT && s % 3 === 1 ? 1 : 0;
  }
  const wateryNear = (p, r2) => { const cs = []; forCells(p.x, p.z, r2, (n) => { if (WATERY(ground[n])) cs.push(n); }); return cs; };
  const causeOfCells = (cells) => {
    const c = [];
    for (const n of cells) {
      if (derived[n] === DERIVED.ICE) { if (c[c.length - 1] !== iceBy[n]) c.push(iceBy[n]); }
      else for (const id of madeBy.get(n) || []) c.push(id);
    }
    return c;
  };

  // —— 层 4：地面给立件加状态 ——
  // N3 滋长：植物 0.9 内有算水的格（冰也算）
  for (const p of plants) {
    const cs = wateryNear(p, R2.WATER);
    if (!cs.length) continue;
    p.states.add('grown');
    const cause = uniqSorted(causeOfCells(cs));
    addReaction('N3', p, cause, [], [{ from: { cells: cs }, to: ref(p) }, ...cause.map((id) => ({ from: { prop: id }, to: ref(p) }))]);
  }
  // N4 挂霜：所在格有效地面是雪，或挨着雪人；且所在格不在暖区
  for (const p of plants) {
    if (p.cell >= 0 && warm[p.cell]) continue;
    const onSnow = p.cell >= 0 && ground[p.cell] === G_SNOW;
    const sm = snowmen.filter((S) => d2pp(p, S) <= R2.ADJ);
    if (!onSnow && !sm.length) continue;
    p.states.add('frost');
    const pairs = sm.map((S) => ({ from: ref(S), to: ref(p) }));
    if (onSnow) pairs.unshift({ from: { cells: [p.cell] }, to: ref(p) });
    addReaction('N4', p, sm.map((S) => S.id), [], pairs);
  }
  // N12 倒影：小灯 / 星星 0.9 内有算水的格
  for (const p of P) {
    if (p.kind !== 'lamp' && p.kind !== 'star') continue;
    const cs = wateryNear(p, R2.WATER);
    if (!cs.length) continue;
    p.states.add('reflect');
    p.partner.reflect = cs;
    addReaction('N12', p, causeOfCells(cs), [], [{ from: ref(p), to: { cells: cs } }]);
  }
  // N17 炉边：雪人挨着小灯，取最近的一盏
  for (const S of snowmen) {
    const hit = nearestOf(S, lamps, R2.ADJ);
    if (!hit) continue;
    const L = hit[0];
    S.states.add('hearth'); S.partner.hearth = L.id;
    L.states.add('hearthLamp');
    addReaction('N17', S, [L.id], [], [{ from: ref(L), to: ref(S) }]);
  }
  // N18 山谷回声：所在格底层是台地（小住客、灯串、小鸟什么都不参加）
  for (const p of P) {
    if (NO_RULES[p.kind] || p.cell < 0 || !terrace[p.cell]) continue;   // [xA] 灯串、小鸟也不参加
    p.states.add('echo');
    addReaction('N18', p, [], [], [{ from: { cells: [p.cell] }, to: ref(p) }]);
  }
  // N10 拆礼物：最近的邻居（≤1.8，跳过礼物盒、小住客），没有就看脚下有效地面
  const giftOut = [];
  const giftable = P.filter((p) => GIFT_BY_NEIGHBOR[p.kind]);
  for (const G of gifts) {
    const hit = nearestOf(G, giftable, R2.ADJ);
    if (hit) {
      const nb = hit[0];
      giftOut.push({ id: G.id, content: GIFT_BY_NEIGHBOR[nb.kind], from: { prop: nb.id } });
      addReaction('N10', G, [nb.id], [], [{ from: ref(nb), to: ref(G) }]);
    } else {
      const g = G.cell >= 0 ? GT[ground[G.cell]] : 'none';
      giftOut.push({ id: G.id, content: GIFT_BY_GROUND[g], from: { ground: g } });
      addReaction('N10', G, [], [], G.cell >= 0 ? [{ from: { cells: [G.cell] }, to: ref(G) }] : []);
    }
  }

  // —— 层 5：点亮 N5（按跳数 BFS：跳数少的定光调，同跳数暖优先，再按规范序） ——
  for (const p of P) if (LIGHT_TONE[p.kind]) { p.light = LIGHT_TONE[p.kind]; p.litHop = 0; }
  let frontier = P.filter((p) => LIGHT_TONE[p.kind]);
  const TONE_RANK = { warm: 0, cold: 1 };
  for (let hop = 1; frontier.length; hop++) {
    const next = [];
    for (const p of plants) {
      if (p.light) continue;
      let best = null;
      for (const f of frontier) {
        if (d2pp(p, f) > R2.ADJ) continue;
        if (!best || TONE_RANK[f.light] < TONE_RANK[best.light] || (f.light === best.light && f.rank < best.rank)) best = f;
      }
      if (best) next.push([p, best]);
    }
    for (const [p, f] of next) {
      p.light = f.light; p.litBy = f.id; p.litHop = hop;
      p.states.add('lit');
      addReaction('N5', p, [f.id], [], [{ from: ref(f), to: ref(p) }]);
    }
    frontier = next.map(([p]) => p);
  }
  const isLitPlant = (p) => IS_PLANT[p.kind] && p.litHop > 0;

  // 映光：冰连通片（4 连通）任一格挨着星星或被点亮的植物（小灯不能直接映）
  const label = new Int16Array(CELLS).fill(-1);
  const comps = [];
  const compOf = new Map();
  const compCells = new Map();
  for (let n0 = 0; n0 < CELLS; n0++) {
    if (ground[n0] !== G_ICE || label[n0] >= 0) continue;
    const q = [n0];
    label[n0] = n0;
    while (q.length) {
      const n = q.pop(), i = n % GRID;
      if (i > 0 && ground[n - 1] === G_ICE && label[n - 1] < 0) { label[n - 1] = n0; q.push(n - 1); }
      if (i < GRID - 1 && ground[n + 1] === G_ICE && label[n + 1] < 0) { label[n + 1] = n0; q.push(n + 1); }
      if (n >= GRID && ground[n - GRID] === G_ICE && label[n - GRID] < 0) { label[n - GRID] = n0; q.push(n - GRID); }
      if (n < CELLS - GRID && ground[n + GRID] === G_ICE && label[n + GRID] < 0) { label[n + GRID] = n0; q.push(n + GRID); }
    }
    compCells.set(n0, []);
  }
  for (let n = 0; n < CELLS; n++) if (label[n] >= 0) compCells.get(label[n]).push(n);   // 每片的格天然升序
  for (const [n0, cells] of compCells) {
    let sx = 0, sz = 0;
    for (const n of cells) { sx += CX[n]; sz += CZ[n]; }
    const c = { idx: n0, size: cells.length, cells, lit: false, litBy: [], cx: sx / cells.length, cz: sz / cells.length, _by: uniqSorted(causeOfCells(cells)) };
    comps.push(c); compOf.set(n0, c);
  }
  for (const p of P) {
    if (p.kind !== 'star' && !isLitPlant(p)) continue;
    const hit = new Set();
    forCells(p.x, p.z, R2.ADJ, (n) => { if (label[n] >= 0) hit.add(label[n]); });
    if (!hit.size) continue;
    p.states.add('glint');
    for (const idx of hit) { const c = compOf.get(idx); c.lit = true; c.litBy.push(p.id); }
  }
  for (const c of comps) c.litBy.sort(asc);

  // —— 第 5 层（12-02 R9，扩展线 xB）：只看立件之间的距离，不写地面、不改光 ——
  // N19 对望：两个雪人挨着（≤ 1.8），且都不在炉边（炉边的雪人看灯，优先）。一对一配：候选对按 (距离², 前者规范序, 后者规范序)
  //   升序，两头都还没配上就配成一对；剩下的单个不对望。anchor = 规范序在前的那个，cause = 对面那个。
  const gfree = snowmen.filter((S) => !S.states.has('hearth'));
  const gc = [];
  for (let x = 0; x < gfree.length; x++) for (let y = x + 1; y < gfree.length; y++) {
    const d = d2pp(gfree[x], gfree[y]);
    if (d <= R2.ADJ) gc.push([d, gfree[x], gfree[y]]);
  }
  gc.sort((u, v) => u[0] - v[0] || u[1].rank - v[1].rank || u[2].rank - v[2].rank);
  for (const [, a, b] of gc) {
    if (a.partner.gaze != null || b.partner.gaze != null) continue;
    a.states.add('gaze'); b.states.add('gaze'); a.partner.gaze = b.id; b.partner.gaze = a.id;
    addReaction('N19', a, [b.id], [], [{ from: ref(a), to: ref(b) }, { from: ref(b), to: ref(a) }]);
  }
  // N20 靠灯睡 / N21 看雪人（小住客）：挨着小灯 → 蜷在灯边睡（优先）；否则挨着雪人 → 坐着看最近的雪人。都取最近的一件（平局按规范序）
  for (const F of guests) {
    const L = nearestOf(F, lamps, R2.ADJ);
    if (L) { F.states.add('doze'); F.partner.doze = L[0].id; addReaction('N20', F, [L[0].id], [], [{ from: ref(L[0]), to: ref(F) }]); continue; }
    const S = nearestOf(F, snowmen, R2.ADJ);
    if (S) { F.states.add('watch'); F.partner.watch = S[0].id; addReaction('N21', F, [S[0].id], [], [{ from: ref(S[0]), to: ref(F) }]); }
  }

  // —— 层 6：奇观 ——
  let wonders = [];
  const chainOf = (p) => { const m = [p.id]; let q = p; while (q.litBy !== null) { q = byId.get(q.litBy); m.push(q.id); } return m; };
  // 节日树（12-01 H8）：小松要被「真水」养大——0.9 内有刷出来的水或它冻成的冰；融水只给 N3，不算节日树的水
  //   （否则「刷雪 + 松 + 旁边一盏灯」三步就成：灯化出的融水替玩家把松养大了）。三种变体都一样要这一条。
  const realWater = (p) => { let w = false; forCells(p.x, p.z, R2.WATER, (n) => { if (ground[n] === G_WATER || ground[n] === G_ICE) w = true; }); return w; };
  const fed = new Set(P.filter((p) => p.kind === 'tree' && p.states.has('grown') && realWater(p)));
  const festive = [];
  for (const p of P) {
    if (p.kind !== 'tree' || !fed.has(p) || !p.states.has('lit')) continue;
    const variant = p.states.has('frost') ? 'cedar' : p.light === 'warm' ? 'lamp' : 'star';
    p.states.add('festive');
    festive.push(p);
    wonders.push({ wid: 'festive', key: `festive:p${p.id}`, rank: WONDER.festive.rank, anchor: { prop: p.id }, variant, members: uniqSorted(chainOf(p)), top: false, _a: p.id });
  }
  for (const c of comps) {
    if (!c.lit || c.size < AURORA_MIN_ICE) continue;
    const viaStar = c.litBy.some((id) => byId.get(id).kind === 'star');
    wonders.push({ wid: 'aurora', key: `aurora:c${c.idx}`, rank: WONDER.aurora.rank, anchor: { comp: c.idx }, variant: viaStar ? 'star' : 'relay', members: uniqSorted([...c._by, ...c.litBy]), top: false, _a: c.idx });
  }
  // 平安夜（12-02 R7）：节日树 + 星星挂在它树顶（crown）+ 礼物盒挨着它（树下）；成立时代替这棵树的节日树实例。
  //   只缺一样才算差一点：有礼物缺星（星就在树旁 1.8 内没挂上 → need 'hang'，other = 那颗星）；有星缺礼物。
  //   星只是挨着、礼物也没有 = 缺两样，不报。
  const eveNear = [];
  if (eveOn) {
    for (const T of festive) {
      const g = nearestOf(T, gifts, R2.ADJ), s = T.partner.crown != null ? byId.get(T.partner.crown) : null;
      if (g && s) {
        const k = wonders.findIndex((w) => w.key === `festive:p${T.id}`);
        const fw = wonders[k];
        wonders[k] = { wid: 'eve', key: `eve:p${T.id}`, rank: WONDER.eve.rank, anchor: { prop: T.id }, variant: fw.variant, members: uniqSorted([...fw.members, g[0].id, s.id]), top: false, _a: T.id };
      } else if (s) eveNear.push({ T, miss: 'gift' });
      else if (g) {
        const adj = nearestOf(T, stars, R2.ADJ);
        eveNear.push(adj ? { T, miss: 'star', need: 'hang', other: ref(adj[0]) } : { T, miss: 'star' });
      }
    }
  }
  wonders.sort((a, b) => a.rank - b.rank || a._a - b._a);
  const top = wonders.length ? wonders[0].wid : null;
  for (const w of wonders) { w.top = w.wid === top; delete w._a; }

  // —— 差一点 ——
  const near = [];
  const pushNear = (o) => near.push({ key: `${o.rid || o.wid}:${o.anchor}:${o.kind}`, rid: o.rid, wid: o.wid, kind: o.kind, anchor: o.anchor, other: o.other ?? null, gap: o.gap ?? 0, blocker: o.blocker ?? null, missing: o.missing ?? null, ...(o.need ? { need: o.need } : {}) });
  const farCell = (p, pred, lim2, far2) => {   // 最近的满足 pred 的格，且距离在 (门槛, 门槛 + 0.6]
    let bn = -1, bd = Infinity;
    forCells(p.x, p.z, far2, (n, d2) => { if (d2 > lim2 && d2 < bd && pred(n)) { bn = n; bd = d2; } });
    return bn < 0 ? null : [bn, bd];
  };
  const farProp = (p, list, lim2, far2) => {
    let best = null, bd = Infinity;
    for (const b of list) { if (b === p) continue; const d = d2pp(p, b); if (d > lim2 && d <= far2 && d < bd) { best = b; bd = d; } }
    return best ? [best, bd] : null;
  };
  const gap = (d2, r) => round2(Math.sqrt(d2) - r);
  // 最近的、暖区盖住格 n 的那盏灯（离格心最近，平局按规范序）
  const blockerOf = (cells) => {
    let best = null, bd = Infinity;
    for (const L of lamps) for (const n of cells) {
      const dx = CX[n] - L.x, dz = CZ[n] - L.z, d = dx * dx + dz * dz;
      if (d <= R2.MELT && d < bd) { best = L; bd = d; }
    }
    return best ? best.id : null;
  };
  for (const L of lamps) {
    if (!L.states.has('melting')) {
      const h = farCell(L, (n) => ground[n] === G_SNOW, R2.MELT, FAR2.MELT);
      if (h) pushNear({ rid: 'N1', kind: 'far', anchor: L.id, other: { cells: [h[0]] }, gap: gap(h[1], R_MELT) });
    }
  }
  for (const S of snowmen) {
    const bl = blockedIce.get(S);
    if (bl) pushNear({ rid: 'N2', kind: 'blocked', anchor: S.id, other: { cells: bl }, blocker: blockerOf(bl) });
    else if (!S.states.has('freezing')) {
      const h = farCell(S, (n) => BASE_G[grid[n]] === G_WATER && !warm[n] && derived[n] !== DERIVED.ICE, R2.FREEZE, FAR2.FREEZE);
      if (h) pushNear({ rid: 'N2', kind: 'far', anchor: S.id, other: { cells: [h[0]] }, gap: gap(h[1], R_FREEZE) });
    }
  }
  const lightish = P.filter((p) => LIGHT_TONE[p.kind] || isLitPlant(p));
  for (const p of plants) {
    if (!p.states.has('grown')) {
      const h = farCell(p, (n) => WATERY(ground[n]), R2.WATER, FAR2.WATER);
      if (h) pushNear({ rid: 'N3', kind: 'far', anchor: p.id, other: { cells: [h[0]] }, gap: gap(h[1], R_WATER) });
    }
    if (!p.states.has('frost') && p.cell >= 0 && warm[p.cell]) {
      const sm = nearestOf(p, snowmen, R2.ADJ);
      if (BASE_G[grid[p.cell]] === G_SNOW || sm) {
        pushNear({ rid: 'N4', kind: 'blocked', anchor: p.id, other: sm ? ref(sm[0]) : { cells: [p.cell] }, blocker: blockerOf([p.cell]) });
      }
    }
    if (!p.states.has('lit')) {
      const h = farProp(p, lightish, R2.ADJ, FAR2.ADJ);
      if (h) pushNear({ rid: 'N5', kind: 'far', anchor: p.id, other: ref(h[0]), gap: gap(h[1], R_ADJ) });
    }
  }
  for (const p of P) {
    if ((p.kind === 'lamp' || p.kind === 'star') && !p.states.has('reflect')) {
      const h = farCell(p, (n) => WATERY(ground[n]), R2.WATER, FAR2.WATER);
      if (h) pushNear({ rid: 'N12', kind: 'far', anchor: p.id, other: { cells: [h[0]] }, gap: gap(h[1], R_WATER) });
    }
  }
  for (const S of snowmen) {
    if (S.states.has('hearth')) continue;
    const h = farProp(S, lamps, R2.ADJ, FAR2.ADJ);
    if (h) pushNear({ rid: 'N17', kind: 'far', anchor: S.id, other: ref(h[0]), gap: gap(h[1], R_ADJ) });
  }
  for (const p of P) {
    if (p.kind !== 'tree' || p.states.has('festive')) continue;
    // 只缺一样：缺水（含只被融水养大的）或缺光
    const g = fed.has(p), l = p.states.has('lit');
    if (g !== l) pushNear({ wid: 'festive', kind: 'missing', anchor: p.id, missing: g ? 'lit' : 'water' });
  }
  for (const c of comps) {
    if (c.lit && c.size >= AURORA_NEAR_ICE && c.size < AURORA_MIN_ICE) {
      // 还缺什么：这片冰所在的水面还有没冻上的能冻格 → 再放一个雪人；整片都冻了 → 池子要再大
      let more = false;
      for (const n of c.cells) {
        const i = n % GRID;
        if ((i > 0 && freezable[n - 1] && ground[n - 1] !== G_ICE) || (i < GRID - 1 && freezable[n + 1] && ground[n + 1] !== G_ICE)
          || (n >= GRID && freezable[n - GRID] && ground[n - GRID] !== G_ICE) || (n < CELLS - GRID && freezable[n + GRID] && ground[n + GRID] !== G_ICE)) { more = true; break; }
      }
      pushNear({ wid: 'aurora', kind: 'missing', anchor: c.litBy[0], other: { comp: c.idx }, missing: 'size', need: more ? 'snowman' : 'water' });
    } else if (!c.lit && c.size >= AURORA_MIN_ICE && c._by.length) pushNear({ wid: 'aurora', kind: 'missing', anchor: c._by[0], other: { comp: c.idx }, missing: 'light' });
  }
  for (const e of eveNear) pushNear({ wid: 'eve', kind: 'missing', anchor: e.T.id, missing: e.miss, other: e.other, need: e.need });
  for (const o of near) { if (!o.rid) delete o.rid; if (!o.wid) delete o.wid; }
  // 奇观差一点的 key 带片号，免得同一个雪人挨着两片冰时撞 key
  for (const o of near) if (o.wid === 'aurora') o.key = `aurora:c${o.other.comp}:missing`;
  near.sort((a, b) => a.gap - b.gap || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  // —— 收尾 ——
  reactions.sort((a, b) => RID_RANK[a.rid] - RID_RANK[b.rid] || a._rank - b._rank);
  for (const r of reactions) delete r._rank;
  for (const c of comps) delete c._by;
  const propStates = {};
  for (const p of [...P].sort((a, b) => a.id - b.id)) {
    const attrs = [...KIND_ATTRS[p.kind]];
    if (isLitPlant(p)) attrs.push('light');
    propStates[p.id] = {
      kind: p.kind, step: p.step, rq: p.rq, band: BAND[p.rq], cell: p.cell,
      ground: p.cell >= 0 ? GT[ground[p.cell]] : 'none', terrace: p.cell >= 0 && terrace[p.cell] === 1,
      attrs, states: [...p.states].sort((a, b) => STATE_RANK[a] - STATE_RANK[b]),
      light: p.light, litBy: p.litBy, litHop: p.litHop, partner: p.partner,
    };
  }
  giftOut.sort((a, b) => a.id - b.id);
  // 小桥跨溪（12-02 xB，第 4 层之后、只读底层的路和水 + 派生层的冰）：派生显示，链接不变
  const bridges = findBridges(grid, derived, terrace);
  return {
    version: RESULT_VERSION, derived, warm, ground, terrace,
    ice: { label, comps }, propStates, reactions, wonders, top, near, gifts: giftOut, bridges,
  };
}

/** 求值结果的地面采样：(x, z) => { type, terrace, melt }。type ∈ GT 去掉 melt（融水报 'water' + melt: true），'ice' 是新类型 */
export function sampleGround(result) {
  const g = result.ground, t = result.terrace;
  return (x, z) => {
    const n = cellOf(x, z);
    if (n < 0) return { type: 'none', terrace: false, melt: false };
    const v = g[n];
    return { type: v === G_MELT ? 'water' : GT[v], terrace: t[n] === 1, melt: v === G_MELT };
  };
}

/** 结果的不变量（自测和调试用）：返回问题列表，空 = 通过 */
export function checkResult(base, result) {
  const errs = [];
  for (let n = 0; n < CELLS; n++) {
    const d = result.derived[n], b = BASE_G[base.grid[n]];
    if (d === DERIVED.MELT && !result.warm[n]) errs.push(`格 ${n}: 融水不在暖区`);
    if (d === DERIVED.MELT && b !== G_SNOW) errs.push(`格 ${n}: 融水底下不是雪`);
    if (d === DERIVED.ICE && result.warm[n]) errs.push(`格 ${n}: 暖区里结了冰`);
    if (d === DERIVED.ICE && b !== G_WATER) errs.push(`格 ${n}: 冰底下不是水`);
    if ((result.ice.label[n] >= 0) !== (d === DERIVED.ICE)) errs.push(`格 ${n}: 冰片标号与派生层不符`);
    if (base.grid[n] === OUT && (d || result.warm[n])) errs.push(`格 ${n}: 岛外有派生`);
  }
  for (const c of result.ice.comps) if (c.idx !== c.cells[0]) errs.push(`冰片 ${c.idx}: 片号不是最小格号`);
  for (const r of result.reactions) if (r.key !== `${r.rid}:${r.anchor}`) errs.push(`反应 key 错 ${r.key}`);
  for (const p of Object.values(result.propStates)) if (p.states.includes('festive') && p.kind !== 'tree') errs.push('非小松成了节日树');
  for (const w of result.wonders) if (!WONDER[w.wid].built && w.wid !== 'eve') errs.push(`未建奇观 ${w.wid} 被产出`);
  // 挂上（12-02 R6）：挂上的星与它的树同坐标；树的 crown 也挂在它上面；平安夜的树必有 crown
  const PS = result.propStates;
  for (const [id, p] of Object.entries(PS)) {
    if (p.states.includes('hung')) {
      const t = PS[p.partner.host];
      const hk = HANG_HOSTS[p.kind];   // [xA] 星 / 灯串 → 小松；小鸟 → 小松 / 小灯 / 雪人
      if (!hk || !t || !hk.includes(t.kind) || t.step !== p.step || t.rq !== p.rq) errs.push(`立件 ${id}: 挂上但不在宿主的坐标上`);
    }
    if (p.states.includes('strung')) {   // [xA]
      const s = PS[p.partner.string];
      if (p.kind !== 'tree' || !s || s.kind !== 'lights' || !s.states.includes('hung') || s.partner.host !== +id) errs.push(`小松 ${id}: string 不一致`);
    }
    if ((p.kind === 'lights' || p.kind === 'bird') && p.states.some((x) => x !== 'hung')) errs.push(`${p.kind} ${id}: 只该有 hung，却有 ${p.states.join(',')}`);   // [xA]
    if (p.states.includes('crowned')) {
      const s = PS[p.partner.crown];
      if (p.kind !== 'tree' || !s || !s.states.includes('hung') || s.partner.host !== +id) errs.push(`小松 ${id}: crown 不一致`);
    }
  }
  for (const w of result.wonders) if (w.wid === 'eve' && !(PS[w.anchor.prop] && PS[w.anchor.prop].states.includes('crowned'))) errs.push(`平安夜 ${w.key}: 树顶没有星`);
  // 12-02 xB：对望成对且互指、不在炉边；小住客睡 / 看二选一；桥下全是底层的水、桥头全是底层的路
  for (const [id, p] of Object.entries(PS)) {
    if (p.states.includes('gaze')) {
      const o = PS[p.partner.gaze];
      if (p.kind !== 'snowman' || !o || o.partner.gaze !== +id || p.states.includes('hearth') || o.states.includes('hearth')) errs.push(`雪人 ${id}: 对望不成对`);
    }
    if (p.states.includes('doze') && p.states.includes('watch')) errs.push(`小住客 ${id}: 又睡又看`);
    if ((p.states.includes('doze') || p.states.includes('watch')) && p.kind !== 'guest') errs.push(`立件 ${id}: 不是小住客却在睡 / 看`);
  }
  for (const b of result.bridges || []) {
    for (const n of b.cells) if (BASE_G[base.grid[n]] !== G_WATER) errs.push(`${b.key}: 桥下有非水格 ${n}`);
    for (const n of b.banks) if (BASE_G[base.grid[n]] !== 5) errs.push(`${b.key}: 桥头有非路格 ${n}`);
  }
  return errs;
}
