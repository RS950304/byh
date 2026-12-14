// 规则线自测：node src/v2/react/selftest.mjs [--update]（--update 重写命名场景快照 fixtures/snapshots-xb.json；老快照 snapshots.json 不再重写，是旧链接不变的基准）
// 不依赖浏览器、three。失败时退出码 1。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { evaluate, diff, isEmptyDiff, validate, sampleGround, checkResult, RULE_TABLE } from './index.js';
import { PX, PZ, forCells } from './geom.js';
import {
  CELLS, OUT, DERIVED, GIFT_BY_NEIGHBOR, PROP_KINDS, MAX_PROPS, HDR_FLAG_EXT, LOOK_STYLES, LOOK_HANDLES, LOOK_BGS, BUDGET,
  FREEZE_CAP, AURORA_MIN_ICE, AURORA_NEAR_ICE, CELL,
  SONG_KNOWN, SONG_ARR_V,   // [melody]
} from '../contract.js';
import { encodeBox3, decodeBox3, inside, sym, crc16, base64urlToBytes, bytesToBase64url, LETTER_MAX, utf8Truncate, clampLetter } from '../data/codec3.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const UPDATE = process.argv.includes('--update');
const results = [];
let cur = null;
function test(name, fn) {
  cur = { name, ok: true, notes: [] };
  try { fn(); } catch (e) { cur.ok = false; cur.notes.push(String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); }
  results.push(cur);
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assert'); }
function eq(a, b, msg) { const A = String(JSON.stringify(a)), B = String(JSON.stringify(b)); if (A !== B) throw new Error(`${msg || 'eq'}: ${A.slice(0, 200)} ≠ ${B.slice(0, 200)}`); }
const note = (s) => cur.notes.push(s);

// —— 造盒子 ——
const KI = { none: 0, grass: 1, snow: 2, water: 3, flower: 4, path: 5, snowgrass: 6 };
const LV = { flat: 0, terrace: 1, dig: 2 };
function makeGrid(kind = 'grass', level = 'flat') {
  const g = new Uint8Array(CELLS).fill(OUT);
  for (let n = 0; n < CELLS; n++) if (inside(n % 48, (n / 48) | 0)) g[n] = sym(KI[kind], LV[level]);
  return g;
}
function disc(g, x, z, r, kind, level = 'flat') { forCells(x, z, r * r, (n) => { if (g[n] !== OUT) g[n] = sym(KI[kind], LV[level]); }); return g; }
let NID = 1;
const P = (kind, rq, step = 0, id = NID++) => ({ id, kind, step, rq, yaw: 0 });
const box = (grid, props) => ({ grid, props });
const R = (b) => { const r = evaluate(b); const errs = checkResult(b, r); if (errs.length) throw new Error('checkResult: ' + errs.slice(0, 3).join('; ')); return r; };
const has = (r, key) => r.reactions.some((x) => x.key === key);
const rx = (r, key) => r.reactions.find((x) => x.key === key);
const st = (r, id) => r.propStates[id].states;
const nearOf = (r, rid, anchor, kind) => r.near.find((n) => (n.rid || n.wid) === rid && n.anchor === anchor && (!kind || n.kind === kind));

// ———————————————————————— 1 规则表 ————————————————————————
test('validate() 通过', () => { const v = validate(); ok(v.ok, v.errors.join('; ')); });
test('validate() 抓得住：否定条件引用同层的东西', () => {
  const bad = RULE_TABLE.map((r) => (r.id === 'N4' ? { ...r, not: ['warm', 'state.grown'] } : r));
  const v = validate(bad);
  ok(!v.ok && v.errors.some((e) => e.includes('否定条件')), '应报否定条件错');
  const bad2 = RULE_TABLE.map((r) => (r.id === 'N2' ? { ...r, layer: 1 } : r));
  ok(!validate(bad2).ok, '层号与约定不一致应报错');
  const bad3 = RULE_TABLE.map((r) => (r.id === 'N1' ? { ...r, writes: [...r.writes, 'base.snow'] } : r));
  ok(!validate(bad3).ok, '写底层应报错');
});
test('求值器源码里没有禁用的函数', () => {
  const banned = /Math\.(random|cos|sin|tan|atan2|hypot|pow|exp|log)\b|\bDate\b|[\w)\]]\s*\*\*\s*[\w(]/;
  for (const f of fs.readdirSync(HERE)) {
    if (!f.endsWith('.js')) continue;
    const src = fs.readFileSync(path.join(HERE, f), 'utf8').split('\n');
    src.forEach((line, i) => { const code = line.replace(/\/\/.*$/, ''); if (banned.test(code)) throw new Error(`${f}:${i + 1} ${line.trim()}`); });
  }
});

// ———————————————————————— 2 每条反应：正例与反例 ————————————————————————
test('N1 融雪：灯在雪上化圈内的雪；远处没有', () => {
  const g = disc(makeGrid(), 3, 0, 2, 'snow');
  const L = P('lamp', 100);
  const r = R(box(g, [L]));
  const i = rx(r, `N1:${L.id}`);
  ok(i && i.cells.length > 40, 'N1 应化 40+ 格');
  ok(i.cells.every((n) => r.derived[n] === DERIVED.MELT && r.ground[n] === 6), '融水');
  ok(st(r, L.id).includes('melting'), '灯 +melting');
  const L2 = P('lamp', 100);
  const r2 = R(box(disc(makeGrid(), -3, 0, 1, 'snow'), [L2]));
  ok(!has(r2, `N1:${L2.id}`) && !r2.derived.some((v) => v), '没雪不化');
  ok(!nearOf(r2, 'N1', L2.id), '太远不算差一点');
  // snowgrass 也算雪
  const L3 = P('lamp', 100);
  const r3 = R(box(disc(makeGrid(), 3, 0, 2, 'snowgrass'), [L3]));
  ok(has(r3, `N1:${L3.id}`), 'snowgrass 也化');
});
// 12-01 H2：原「雪人冻圈内的水，不蔓延」改为「冻挨着的整片连通水面，每个雪人每片水 ≤ FREEZE_CAP」。
// 预期变化：大池中央一个雪人从 36 格变成 FREEZE_CAP 格；小池整片冻上；窄溪沿水冻出圈外。
const countGround = (r, gi) => { let k = 0; for (let n = 0; n < CELLS; n++) if (r.ground[n] === gi) k++; return k; };
const iceCells = (r) => { const a = []; for (let n = 0; n < CELLS; n++) if (r.derived[n] === DERIVED.ICE) a.push(n); return a; };
const cxz = (n) => [-7 + ((n % 48) + 0.5) * (14 / 48), -7 + (((n / 48) | 0) + 0.5) * (14 / 48)];
test('N2 结冰：冻挨着的整片连通水面（大池到上限、小池整片、窄溪沿水走）', () => {
  const g = disc(makeGrid(), 3, 0, 2.5, 'water');
  const S = P('snowman', 100);
  const r = R(box(g, [S]));
  const i = rx(r, `N2:${S.id}`);
  eq(i && i.cells.length, FREEZE_CAP, '大池：冻到上限');
  eq(r.ice.comps.length, 1, '冻成一片（4 连通）');
  let inCircle = 0, frozenInCircle = 0;
  forCells(PX[100], 0, 1.0, (n) => { if (g[n] === sym(KI.water, 0)) { inCircle++; if (r.derived[n] === DERIVED.ICE) frozenInCircle++; } });
  eq(frozenInCircle, inCircle, '1.0 圈里挨着的水全冻上');
  const far = Math.max(...i.cells.map((n) => { const [x, z] = cxz(n); return Math.hypot(x - PX[100], z); }));
  ok(far < 1.0 + 1.0, `大池里冻成一团、不拉成长条：最远 ${far.toFixed(2)}`);
  note(`一个雪人在大池中央冻 ${i.cells.length} 格（上限 ${FREEZE_CAP}，极光门槛 ${AURORA_MIN_ICE}），最远 ${far.toFixed(2)}`);
  ok(countGround(r, 3) > 100, '上限外的水不冻');
  ok(st(r, S.id).includes('freezing'));
  // 小池：整片冻上（不到上限）
  const Ss = P('snowman', 100);
  const gs = disc(makeGrid(), 3.9, 0, 0.75, 'water');
  let pond = 0; for (let n = 0; n < CELLS; n++) if (gs[n] === sym(KI.water, 0)) pond++;
  const rs = R(box(gs, [Ss]));
  eq(rx(rs, `N2:${Ss.id}`).cells.length, pond, `小池 ${pond} 格整片冻上`);
  // 窄溪：一条宽约 2 格的长溪，雪人站在一头，冰沿着溪走出 1.0 圈很远
  const gc = makeGrid();
  for (let x = -5.5; x <= 5.5; x += 0.1) disc(gc, x, 0.5, 0.25, 'water');
  const Sh = { id: NID++, kind: 'snowman', step: 16, rq: 196, yaw: 0 };   // 第 16 拍 = −x 方向：(−5.88, 0)，挨着溪头
  const rc = R(box(gc, [Sh]));
  const ic = rx(rc, `N2:${Sh.id}`);
  ok(ic && ic.cells.length === FREEZE_CAP, `窄溪冻 ${ic && ic.cells.length} 格`);
  const reach = Math.max(...ic.cells.map((n) => cxz(n)[0])) - PX[16 * 256 + 196];
  ok(reach > 4, `沿溪走出 ${reach.toFixed(2)}（圈只有 1.0）`);
  eq(rc.ice.comps.length, 1, '溪上冻成一段');
  note(`窄溪：雪人在溪头冻 ${ic.cells.length} 格，沿溪走出 ${reach.toFixed(2)}`);
  // 挖低蓄水也算水
  const S2 = P('snowman', 100);
  const r2 = R(box(disc(makeGrid(), 3, 0, 1.2, 'grass', 'dig'), [S2]));
  ok(has(r2, `N2:${S2.id}`), '挖低的水也冻');
  const S3 = P('snowman', 100);
  ok(!has(R(box(makeGrid(), [S3])), `N2:${S3.id}`), '草地上不冻');
});
test('N3 滋长：0.9 内有水 / 融水 / 冰', () => {
  const T = P('tree', 100);
  const r = R(box(disc(makeGrid(), 3.7, 0, 0.25, 'water'), [T]));
  ok(st(r, T.id).includes('grown'), '水边长大');
  const T2 = P('tree', 100);
  const r2 = R(box(disc(makeGrid(), 5, 0, 0.25, 'water'), [T2]));
  ok(!st(r2, T2.id).includes('grown') && !nearOf(r2, 'N3', T2.id), '远水不长，也不算差一点');
  const T3 = P('tree', 100);
  const r3 = R(box(disc(makeGrid(), 4.2, 0, 0.25, 'water'), [T3]));
  const n3 = nearOf(r3, 'N3', T3.id, 'far');
  ok(n3 && n3.gap > 0 && n3.gap <= 0.6, '差一点');
  // 冰也算水（雪人把树要的水冻上，树照样长：旧稿的矛盾不再成立）
  const T4 = P('tree', 100), S4 = P('snowman', 140);
  const r4 = R(box(disc(makeGrid(), 3.7, 0, 0.25, 'water'), [T4, S4]));
  ok(has(r4, `N2:${S4.id}`) && st(r4, T4.id).includes('grown'), '冰也算水');
  eq(rx(r4, `N3:${T4.id}`).cause, [S4.id], '起因是冻冰的雪人');
  // 融水也算水
  const T5 = P('tree', 100), L5 = P('lamp', 50);
  const r5 = R(box(disc(makeGrid(), 1.5, 0, 1.5, 'snow'), [T5, L5]));
  ok(st(r5, T5.id).includes('grown'), '融水也算水');
  ok(rx(r5, `N3:${T5.id}`).cause.includes(L5.id), '起因是化雪的灯');
});
test('N4 挂霜：站在雪上或挨着雪人，且不在暖区；被暖挡住是差一点', () => {
  const T = P('tree', 100);
  ok(st(R(box(disc(makeGrid(), 3, 0, 1, 'snow'), [T])), T.id).includes('frost'), '雪上挂霜');
  const T2 = P('tree', 100), S2 = P('snowman', 150);
  const r2 = R(box(makeGrid(), [T2, S2]));
  ok(st(r2, T2.id).includes('frost'), '挨着雪人挂霜');
  eq(rx(r2, `N4:${T2.id}`).cause, [S2.id]);
  const T3 = P('tree', 100), L3 = P('lamp', 80);
  const r3 = R(box(disc(makeGrid(), 3, 0, 1, 'snow'), [T3, L3]));
  ok(!st(r3, T3.id).includes('frost'), '暖区里不挂霜');
  const b = nearOf(r3, 'N4', T3.id, 'blocked');
  ok(b && b.blocker === L3.id, '被挡：blocker = 那盏灯');
  const T4 = P('tree', 100);
  const r4 = R(box(makeGrid(), [T4]));
  ok(!st(r4, T4.id).includes('frost') && !r4.near.length, '草地上什么都没有');
  const Ly = P('lily', 100);
  ok(st(R(box(disc(makeGrid(), 3, 0, 1, 'snow'), [Ly])), Ly.id).includes('frost'), '铃兰也挂霜');
});
test('N5 点亮：BFS 接力、跳数定光调、同跳数暖优先', () => {
  const L = P('lamp', 50), T = P('tree', 100);
  const r = R(box(makeGrid(), [L, T]));
  const s = r.propStates[T.id];
  ok(s.states.includes('lit') && s.light === 'warm' && s.litBy === L.id && s.litHop === 1, '灯点亮');
  ok(s.attrs.includes('light'), '被点亮的植物带 light');
  eq(r.propStates[L.id].light, 'warm'); eq(r.propStates[L.id].litHop, 0);
  const St = P('star', 50), T2 = P('tree', 100);
  eq(R(box(makeGrid(), [St, T2])).propStates[T2.id].light, 'cold', '星星冷光');
  // 接力：灯 → 小松 A → 铃兰 B → 小松 C
  const L3 = P('lamp', 20), A = P('tree', 70), B = P('lily', 120), C = P('tree', 170);
  const r3 = R(box(makeGrid(), [L3, A, B, C]));
  eq([A, B, C].map((p) => r3.propStates[p.id].litHop), [1, 2, 3], '跳数');
  eq(r3.propStates[C.id].litBy, B.id, '铃兰也能接力');
  eq(r3.propStates[C.id].light, 'warm', '继承光调');
  // 同跳数：暖优先
  const L4 = P('lamp', 50), T4 = P('tree', 100), S4 = P('star', 150);
  eq(R(box(makeGrid(), [S4, T4, L4])).propStates[T4.id].light, 'warm', '同跳数暖优先');
  // 跳数少的定光调：星星直接挨着（1 跳）胜过灯经一棵松（2 跳）
  const S5 = P('star', 50), T5 = P('tree', 100), A5 = P('tree', 150), L5 = P('lamp', 200);
  const r5 = R(box(makeGrid(), [S5, T5, A5, L5]));
  eq(r5.propStates[T5.id].light, 'cold', '少跳的星星定光调');
  eq(r5.propStates[A5.id].light, 'warm');
  // 反例 + 差一点
  const L6 = P('lamp', 30), T6 = P('tree', 100);
  const r6 = R(box(makeGrid(), [L6, T6]));
  ok(!st(r6, T6.id).includes('lit'), '2.1 外不亮');
  const n6 = nearOf(r6, 'N5', T6.id, 'far');
  ok(n6 && n6.gap === 0.3 && n6.other.prop === L6.id, `差一点 gap ${n6 && n6.gap}`);
  // 苔石、雪人、礼物不被点亮
  const L7 = P('lamp', 50), S7 = P('stone', 100), G7 = P('gift', 90);
  const r7 = R(box(makeGrid(), [L7, S7, G7]));
  ok(!st(r7, S7.id).includes('lit') && !st(r7, G7.id).includes('lit'), '只点植物');
});
test('N6 暖意：植物挨着灯；不写派生层', () => {
  const L = P('lamp', 50), T = P('tree', 100), Ly = P('lily', 117);
  const r = R(box(makeGrid(), [L, T, Ly]));
  ok(st(r, T.id).includes('warmth') && !st(r, Ly.id).includes('warmth'), '1.5 有，2.0 没有');
  ok(!r.derived.some((v) => v), '暖意不写派生层');
});
test('N10 拆礼物：最近邻居 → 蹦出物；没邻居看脚下', () => {
  for (const k of ['tree', 'lily', 'stone', 'snowman', 'lamp', 'star']) {
    const G = P('gift', 100), N = P(k, 130);
    const r = R(box(makeGrid(), [G, N]));
    eq(r.gifts, [{ id: G.id, content: GIFT_BY_NEIGHBOR[k], from: { prop: N.id } }], k);
    ok(has(r, `N10:${G.id}`));
  }
  const G = P('gift', 100), G2 = P('gift', 120), Gu = P('guest', 110);
  const r = R(box(makeGrid(), [G, G2, Gu]));
  eq(r.gifts.map((g) => g.from), [{ ground: 'grass' }, { ground: 'grass' }], '跳过礼物盒、小住客');
  // 最近的那个说了算
  const G3 = P('gift', 100), T3 = P('tree', 150), L3 = P('lamp', 70);
  eq(R(box(makeGrid(), [G3, T3, L3])).gifts[0].content, 'confetti', '最近的是灯');
  // 等距：按规范序取前者（拍小者）
  const G4 = P('gift', 100), A4 = P('tree', 100, 31), B4 = P('snowman', 100, 1);   // 第 1、31 拍关于 x 轴对称，距离逐位相同
  eq(R(box(makeGrid(), [G4, A4, B4])).gifts[0].from, { prop: B4.id }, '等距取规范序在前的');
  const ground = { grass: 'sprout', flower: 'sprout', snow: 'snowman', snowgrass: 'snowman', water: 'boat', path: 'confetti' };
  for (const [k, want] of Object.entries(ground)) {
    const G5 = P('gift', 100);
    eq(R(box(disc(makeGrid(), 3, 0, 0.6, k), [G5])).gifts[0].content, want, k);
  }
  const G6 = P('gift', 100);
  eq(R(box(disc(makeGrid(), 3, 0, 0.6, 'grass', 'dig'), [G6])).gifts[0].content, 'boat', '挖低蓄水 → 纸船');
  const G7 = P('gift', 252);
  eq(R(box(makeGrid(), [G7])).gifts[0], { id: G7.id, content: 'confetti', from: { ground: 'none' } }, '岛外 → none');
  // 融水里的礼物：造成融水的灯必在 1.2 + 半格内，所以灯总是邻居 → 彩纸（GIFT_BY_GROUND.melt 实际到不了）
  const G8 = P('gift', 100), L8 = P('lamp', 70);
  const r8 = R(box(disc(makeGrid(), 3, 0, 1.5, 'snow'), [G8, L8]));
  eq(r8.propStates[G8.id].ground, 'melt'); eq(r8.gifts[0].content, 'confetti');
});
test('N12 倒影：小灯 / 星星在水边（冰也算），partner.reflect = 那些格', () => {
  for (const k of ['lamp', 'star']) {
    const p = P(k, 100);
    const r = R(box(disc(makeGrid(), 3.5, 0, 0.3, 'water'), [p]));
    ok(st(r, p.id).includes('reflect'), k);
    ok(r.propStates[p.id].partner.reflect.length > 0 && r.propStates[p.id].partner.reflect.every((n) => [3, 6, 7].includes(r.ground[n])), '映的格都是水');
  }
  const T = P('tree', 100);
  ok(!st(R(box(disc(makeGrid(), 3.5, 0, 0.3, 'water'), [T])), T.id).includes('reflect'), '小松不倒影');
  const S = P('star', 100), Sm = P('snowman', 130);
  const r = R(box(disc(makeGrid(), 3.5, 0, 0.3, 'water'), [S, Sm]));
  const ice = r.propStates[S.id].partner.reflect.filter((n) => r.ground[n] === 7);
  ok(st(r, S.id).includes('reflect'), '冰上也有倒影');
  note(`星星映 ${r.propStates[S.id].partner.reflect.length} 格，其中冰 ${ice.length}`);
  const L2 = P('lamp', 100);
  const r2 = R(box(disc(makeGrid(), 4.4, 0, 0.3, 'water'), [L2]));
  ok(!st(r2, L2.id).includes('reflect') && nearOf(r2, 'N12', L2.id, 'far'), '差一点');
});
test('N17 炉边：雪人挨着灯，取最近的一盏', () => {
  const S = P('snowman', 100), L1 = P('lamp', 50), L2 = P('lamp', 135);
  const r = R(box(makeGrid(), [S, L1, L2]));
  eq(r.propStates[S.id].partner.hearth, L2.id, '最近的灯');
  ok(st(r, L2.id).includes('hearthLamp') && !st(r, L1.id).includes('hearthLamp'));
  ok(st(r, S.id).includes('hearth'));
  const S3 = P('snowman', 100), L3 = P('lamp', 30);
  const r3 = R(box(makeGrid(), [S3, L3]));
  ok(!st(r3, S3.id).includes('hearth') && nearOf(r3, 'N17', S3.id, 'far').gap === 0.3, '2.1 外差一点 0.3');
});
test('N18 山谷回声：所在格底层是台地；小住客不参加', () => {
  const g = disc(makeGrid(), 3, 0, 1, 'grass', 'terrace');
  const S = P('stone', 100), Gu = P('guest', 100, 0), L = P('lamp', 200);
  const r = R(box(g, [S, Gu, L]));
  ok(st(r, S.id).includes('echo') && !st(r, L.id).includes('echo'));
  eq(st(r, Gu.id), [], '小住客什么都没有');
  ok(r.propStates[S.id].terrace === true);
});
test('映光：冰片挨着星星或被点亮的植物；小灯不能直接映', () => {
  const g = disc(makeGrid(), 3, 0, 1.2, 'water');
  const S = P('snowman', 100), St = P('star', 160);
  const r = R(box(g, [S, St]));
  ok(r.ice.comps.length === 1 && r.ice.comps[0].lit && st(r, St.id).includes('glint'), '星星映亮');
  eq(r.ice.comps[0].litBy, [St.id]);
  const S2 = P('snowman', 100), L2 = P('lamp', 160);
  const r2 = R(box(disc(makeGrid(), 3, 0, 1.2, 'water'), [S2, L2]));
  ok(r2.ice.comps.length === 1 && !r2.ice.comps[0].lit && !st(r2, L2.id).includes('glint'), '小灯不能直接映');
});

// ———————————————————————— 3 暖冷同场（review1/design 推演 1） ————————————————————————
test('暖区挡结冰：灯的融水永不结冰，雪人照样冻暖区外的水，挡住的是差一点', () => {
  const g = disc(disc(makeGrid(), 2, 0, 1.5, 'snow'), 4.5, 0, 1.5, 'water');
  const L = P('lamp', 80), S = P('snowman', 130);
  const r = R(box(g, [L, S]));
  ok(has(r, `N1:${L.id}`) && has(r, `N2:${S.id}`), '两边都发生');
  ok(st(r, S.id).includes('hearth'), '炉边');
  for (let n = 0; n < CELLS; n++) if (r.derived[n] === DERIVED.ICE) ok(!r.warm[n], '暖区里没有冰');
  const b = nearOf(r, 'N2', S.id, 'blocked');
  ok(b && b.blocker === L.id && b.other.cells.every((n) => r.warm[n]), '被暖区挡住的格 + 挡它的灯');
  // 雪人站在融水旁：融水不再结冰
  const g2 = disc(makeGrid(), 3, 0, 2.5, 'snow');
  const L2 = P('lamp', 100), S2 = P('snowman', 133);
  const r2 = R(box(g2, [L2, S2]));
  let meltInFreeze = 0;
  forCells(PX[133], 0, 1.0, (n) => { if (r2.derived[n] === DERIVED.MELT) meltInFreeze++; });
  ok(meltInFreeze > 5 && !r2.derived.some((v) => v === DERIVED.ICE), `雪人 1.0 圈里 ${meltInFreeze} 格融水，一格都不结冰`);
});

// ———————————————————————— 3b 结冰蔓延（12-01 H2） ————————————————————————
const bigPond = () => disc(makeGrid(), 3, 0, 2.5, 'water');
test('结冰 · 同一片水上的雪人上限相加、冻成一片；不同的水各算各的', () => {
  const S1 = P('snowman', 85), S2 = P('snowman', 115);
  const r = R(box(bigPond(), [S1, S2]));
  eq(iceCells(r).length, 2 * FREEZE_CAP, '两个雪人 = 两份上限');
  eq(r.ice.comps.length, 1, '冻成一片');
  ok(has(r, `N2:${S1.id}`) && has(r, `N2:${S2.id}`), '两个雪人各有自己的 N2');
  const own = new Set(); for (const x of r.reactions.filter((y) => y.rid === 'N2')) for (const n of x.cells) { ok(!own.has(n), '一格只归一个雪人'); own.add(n); }
  // 加雪人只会多冻，不会少冻
  const S3 = P('snowman', 100, 2);
  ok(iceCells(R(box(bigPond(), [S1, S2, S3]))).length >= iceCells(r).length, '加雪人不减冰');
  // 两片水：小池上的雪人不把用不完的上限借给大池
  const g = disc(disc(makeGrid(), 3.9, 0, 0.6, 'water'), -3, 0, 2.2, 'water');
  const A = P('snowman', 100), B = P('snowman', 100, 16);
  const r2 = R(box(g, [A, B]));
  const small = rx(r2, `N2:${A.id}`).cells.length, big = rx(r2, `N2:${B.id}`).cells.length;
  ok(small < FREEZE_CAP && big === FREEZE_CAP, `小池 ${small}、大池 ${big}`);
  // 满岛的水上三个相距很远的雪人：各冻各的一团（还没长到一起之前是三片）
  const far3 = [P('snowman', 160, 0), P('snowman', 160, 11), P('snowman', 160, 22)];
  const r3 = R(box(makeGrid('water'), far3));
  eq(r3.ice.comps.length, 3, '相距很远：还没长到一起，是三片'); eq(iceCells(r3).length, 3 * FREEZE_CAP, '上限相加');
  // 站在两片水中间：上限按片平分，总数不超过一份
  const g2b = disc(disc(makeGrid(), 2.2, 0, 1.3, 'water'), 5.3, 0, 0.9, 'water');
  const Mid = P('snowman', 132);   // x = 3.96：左池边 3.5、右池边 4.4 都在 1.0 内，中间隔 3 格草
  const rm = R(box(g2b, [Mid]));
  const mid = rx(rm, `N2:${Mid.id}`).cells.length;
  ok(rm.ice.comps.length === 2 && mid <= FREEZE_CAP, `两片水各冻一半：${rm.ice.comps.map((c) => c.size).join('/')}（共 ${mid}）`);
  // 站在别的雪人身后（起点格都离别人更近）的雪人也至少拿到一格，有自己的 N2
  const F1 = P('snowman', 120), F2 = P('snowman', 83);
  const rb = R(box(disc(makeGrid(), 4.3, 0, 1.0, 'water'), [F1, F2]));
  ok(rx(rb, `N2:${F1.id}`) && rx(rb, `N2:${F2.id}`), `前后两个雪人都有 N2：${rb.reactions.filter((x) => x.rid === 'N2').map((x) => x.key + '[' + x.cells.length + ']').join(' ')}`);
  note(`两个雪人一片 ${iceCells(r).length} 格；小池 ${small} 格 + 大池 ${big} 格；满岛水上相距很远的三个雪人：三片 ${r3.ice.comps.map((c) => c.size).join('/')}（共用预算，按距离切）`);
});
test('结冰 · 暖区按格挡住蔓延：溪中间一盏灯把溪切断；融水永不结冰', () => {
  const g = makeGrid();
  for (let x = -5.5; x <= 5.5; x += 0.1) disc(g, x, 0.5, 0.25, 'water');
  const Sh = { id: NID++, kind: 'snowman', step: 16, rq: 196, yaw: 0 };   // (−5.88, 0) 溪头
  const L = { id: NID++, kind: 'lamp', step: 8, rq: 17, yaw: 0 };         // (0, 0.51) 溪中间
  const r = R(box(g, [Sh, L]));
  const ice = iceCells(r);
  ok(ice.length > 10 && ice.length < FREEZE_CAP, `溪被灯切断，只冻雪人这一段 ${ice.length} 格`);
  ok(ice.every((n) => !r.warm[n]), '暖区里没有冰');
  ok(Math.max(...ice.map((n) => cxz(n)[0])) < -1.0, '冰停在暖区这一侧');
  // 拿走灯：冻到上限
  eq(iceCells(R(box(g, [Sh]))).length, FREEZE_CAP, '没有灯就冻到上限');
  // 雪地里的融水旁放雪人：融水不结冰，也不把冰带过去
  const g2 = disc(disc(makeGrid(), 3, 0, 1.4, 'snow'), 4.6, 0, 0.5, 'water');
  const L2 = P('lamp', 100), S2 = P('snowman', 135);
  const r2 = R(box(g2, [L2, S2]));
  ok(iceCells(r2).every((n) => r2.derived[n] === DERIVED.ICE && !r2.warm[n]), '冰都不在暖区');
  ok(r2.derived.some((v) => v === DERIVED.MELT), '融水还在');
});
const fableBox = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures/fable-aurora.json'), 'utf8'));
test('极光 · Fable 的池子（真页面重放：88 格池子、池边雪人 + 1 颗星）', () => {
  const g = Uint8Array.from(fableBox.grid);
  const men = fableBox.props.filter((p) => p.kind === 'snowman'), star = fableBox.props.find((p) => p.kind === 'star');
  const out = [];
  for (let k = 1; k <= men.length; k++) {
    const r = R(box(g, [...men.slice(0, k), star]));
    const a = r.wonders.find((w) => w.wid === 'aurora');
    out.push(`${k} 雪人 + 星：冰 ${r.ice.comps.map((c) => c.size).join('/')}${a ? ' → 极光' : ''}`);
    if (k === 1) {
      ok(!a, '一个雪人不出极光');
      const m = r.near.find((n) => n.wid === 'aurora');
      ok(m && m.missing === 'size' && m.need === 'snowman', `一个雪人要有「差一点：再放一个雪人」${JSON.stringify(m)}`);
    } else {
      ok(a && a.variant === 'star' && r.top === 'aurora', `${k} 个雪人 + 星应出极光`);
      eq(r.ice.comps.length, 1, '冻成一片');
    }
  }
  // 只有雪人、没有星：够大没映亮 → 缺 light
  const r0 = R(box(g, men.slice(0, 2)));
  ok(r0.near.some((n) => n.wid === 'aurora' && n.missing === 'light'), '没映亮：缺 light');
  note(out.join('；') + '（旧规则：4 个雪人 56 格分 4 片，没有极光）');
});

// ———————————————————————— 4 奇观 ————————————————————————
test('节日树 · 灯点亮（lamp）', () => {
  const T = P('tree', 100), L = P('lamp', 50);
  const r = R(box(disc(makeGrid(), 3.7, 0, 0.25, 'water'), [T, L]));
  eq(r.wonders.map((w) => [w.key, w.variant, w.top]), [[`festive:p${T.id}`, 'lamp', true]]);
  eq(r.top, 'festive'); ok(st(r, T.id).includes('festive'));
  eq(r.wonders[0].members, [T.id, L.id].sort((a, b) => a - b));
});
test('节日树 · 星星点亮（star）', () => {
  const T = P('tree', 100), S = P('star', 50);
  const r = R(box(disc(makeGrid(), 3.7, 0, 0.25, 'water'), [T, S]));
  eq(r.wonders.map((w) => w.variant), ['star']);
});
test('节日树 · 雪松（cedar）：五条配方都能走通', () => {
  const recipes = [];
  // a 星星：树站雪上临水，没有灯
  { const T = P('tree', 100), S = P('star', 50); const g = disc(disc(makeGrid(), 3, 0, 1, 'snow'), 3.7, 0, 0.25, 'water'); recipes.push(['星星 + 雪上临水', g, [T, S], T]); }
  // b 灯在 1.2 外、1.8 内，树站雪上、旁边刷了水（12-01 H8：只靠灯的融水养大不再算，见下一条测试）
  { const T = P('tree', 100), L = P('lamp', 52); const g = disc(disc(makeGrid(), 2.5, 0, 2, 'snow'), 3.6, 0.55, 0.25, 'water'); recipes.push(['灯 1.44 外 + 雪地 + 旁边刷水', g, [T, L], T]); }
  // c 接力：灯 → 小松 A（草地）→ 小松 B（雪上临水，远离灯）
  { const L = P('lamp', 20), A = P('tree', 70), B = P('tree', 125); const g = disc(disc(makeGrid(), 3.75, 0, 0.8, 'snow'), 4.3, 0, 0.3, 'water'); recipes.push(['灯 → 松 → 雪上临水的松', g, [L, A, B], B]); }
  // d 雪人挨着树挂霜、同时把树的水冻上（冰也算水），星星点亮
  { const T = P('tree', 100), Sm = P('snowman', 140), S = P('star', 50); const g = disc(makeGrid(), 3.7, 0, 0.25, 'water'); recipes.push(['雪人冻水 + 挂霜 + 星星', g, [T, Sm, S], T]); }
  // e 铃兰接力（铃兰被点亮也能传）
  { const S = P('star', 20), Ly = P('lily', 70), T = P('tree', 120); const g = disc(disc(makeGrid(), 3.6, 0, 0.6, 'snow'), 4.2, 0, 0.25, 'water'); recipes.push(['星星 → 铃兰 → 雪上临水的松', g, [S, Ly, T], T]); }
  for (const [name, g, ps, T] of recipes) {
    const r = R(box(g, ps));
    const w = r.wonders.find((x) => x.key === `festive:p${T.id}`);
    ok(w && w.variant === 'cedar', `${name}: ${JSON.stringify(r.propStates[T.id].states)}`);
    note(`${name} → cedar（光调 ${r.propStates[T.id].light}，${r.propStates[T.id].litHop} 跳）`);
  }
});
test('节日树 · 反例与差一点：灯在 1.2 内挡霜 → 变成 lamp；缺 water / lit', () => {
  const T = P('tree', 100), L = P('lamp', 75);
  const r = R(box(disc(disc(makeGrid(), 3, 0, 1, 'snow'), 3.7, 0, 0.25, 'water'), [T, L]));
  eq(r.wonders.map((w) => w.variant), ['lamp'], '暖挡住霜');
  ok(nearOf(r, 'N4', T.id, 'blocked'), '挂霜被挡是差一点');
  const T2 = P('tree', 100), L2 = P('lamp', 50);
  const r2 = R(box(makeGrid(), [T2, L2]));
  eq(nearOf(r2, 'festive', T2.id, 'missing').missing, 'water', '12-01 H8：原 grown 改称 water');
  const T3 = P('tree', 100);
  const r3 = R(box(disc(makeGrid(), 3.7, 0, 0.25, 'water'), [T3]));
  eq(nearOf(r3, 'festive', T3.id, 'missing').missing, 'lit');
  const Ly = P('lily', 100), L4 = P('lamp', 50);
  const r4 = R(box(disc(makeGrid(), 3.7, 0, 0.25, 'water'), [Ly, L4]));
  ok(!r4.wonders.length, '铃兰不成节日树');
});
test('节日树 · 只靠灯的融水养大不算（12-01 H8）：刷雪 + 松 + 灯 → 差一点缺水；旁边刷上水才成', () => {
  // Fable 的走法：清空、刷雪、放一棵松、旁边放一盏灯（1.2 外 1.8 内：化雪、点亮、挂霜）
  const T = P('tree', 100), L = P('lamp', 52);
  const g = disc(makeGrid(), 2.5, 0, 2, 'snow');
  const r = R(box(g, [T, L]));
  ok(st(r, T.id).includes('grown') && st(r, T.id).includes('lit') && st(r, T.id).includes('frost'), '融水照样让松长大（N3 还在）');
  ok(!r.wonders.length, '但不成节日树');
  const m = nearOf(r, 'festive', T.id, 'missing');
  ok(m && m.missing === 'water', `差一点：缺水 ${JSON.stringify(m)}`);
  note(`刷雪 + 松 + 灯：反应 ${r.reactions.map((x) => x.rid).join(' ')}，奇观 0，差一点 festive?${m.missing}`);
  // 灯近一点（融雪 + 点亮，不挂霜）：同样缺水
  const T2 = P('tree', 100), L2 = P('lamp', 75);
  const r2 = R(box(g, [T2, L2]));
  ok(!r2.wonders.length && nearOf(r2, 'festive', T2.id, 'missing')?.missing === 'water', 'lamp 变体也要真水');
  // 旁边刷一小块水 → 成（三种变体同一条）
  const gw = disc(g.slice(), 3.6, 0.55, 0.25, 'water');
  const r3 = R(box(gw, [T, L]));
  eq(r3.wonders.map((w) => w.variant), ['cedar'], '刷上水：雪松');
  // 冰也算真水（它是刷出来的水冻的）
  const T4 = P('tree', 100), Sm = P('snowman', 140), St = P('star', 50);
  const r4 = R(box(disc(makeGrid(), 3.7, 0, 0.25, 'water'), [T4, Sm, St]));
  ok(r4.propStates[T4.id].states.includes('festive'), '冰也算');
});
test('首演批量（H8 配套）：刷雪 + 松 + 灯一次松手出的反应数', () => {
  const T = P('tree', 100), L = P('lamp', 52);
  const g = disc(disc(makeGrid(), 2.5, 0, 2, 'snow'), 3.6, 0.55, 0.25, 'water');
  const d = diff(evaluate(box(g, [T])), evaluate(box(g, [T, L])));
  note(`放灯那一次松手：新增反应 ${d.reactions.added.map((x) => x.rid).join(' ')}，奇观 ${d.wonders.added.map((w) => w.wid).join(' ')}（C1 只首演前 2 条，其余一起落常驻 + 一次闪）`);
  ok(d.reactions.added.length >= 3, '这一类松手正是批量规则要管的');
});
test('极光 · 星星直接映（两个雪人冻成一大片）', () => {
  const S1 = P('snowman', 85), S2 = P('snowman', 115), St = P('star', 170);
  const r = R(box(bigPond(), [S1, S2, St]));
  eq(r.ice.comps.length, 1); ok(r.ice.comps[0].size >= 40, `冰 ${r.ice.comps[0].size} 格`);
  const w = r.wonders.find((x) => x.wid === 'aurora');
  ok(w && w.variant === 'star' && w.key === `aurora:c${r.ice.comps[0].idx}` && w.top, '极光');
  eq(w.members, [S1.id, S2.id, St.id].sort((a, b) => a - b));
  note(`两个雪人冻 ${r.ice.comps[0].size} 格`);
});
test('极光 · 灯隔一棵点亮的松接力（relay）；只有灯不行', () => {
  const S1 = P('snowman', 85), S2 = P('snowman', 115), T = P('tree', 160), L = P('lamp', 200);
  const r = R(box(bigPond(), [S1, S2, T, L]));
  const w = r.wonders.find((x) => x.wid === 'aurora');
  ok(w && w.variant === 'relay', '接力出极光');
  ok(st(r, T.id).includes('glint') && !st(r, L.id).includes('glint'));
  // 同时有节日树（小松在水里、被灯点亮）→ 极光排第一
  eq(r.top, 'aurora'); ok(r.wonders.some((x) => x.wid === 'festive' && !x.top), '节日树不是 top');
  const S3 = P('snowman', 85), S4 = P('snowman', 115), L2 = P('lamp', 200);
  const r2 = R(box(bigPond(), [S3, S4, L2]));
  ok(!r2.wonders.length, '只有灯，没有极光');
  const m = r2.near.find((n) => n.wid === 'aurora');
  ok(m && m.missing === 'light' && m.anchor === Math.min(S3.id, S4.id), '差一点：缺光');
});
test(`极光 · 差一点：映亮的冰 ${AURORA_NEAR_ICE}–${AURORA_MIN_ICE - 1} 格（缺 size，说清缺雪人还是缺水）；够大没映亮（缺 light）`, () => {
  // 一个雪人 + 星星在大池：映亮了但只有上限那么大 → 缺 size，need = snowman（水还有）
  const S = P('snowman', 100), St = P('star', 160);
  const r = R(box(bigPond(), [S, St]));
  const c = r.ice.comps[0];
  ok(c.lit && c.size === FREEZE_CAP && c.size >= AURORA_NEAR_ICE && c.size < AURORA_MIN_ICE, `一个雪人 ${c.size} 格`);
  ok(!r.wonders.length, '一个雪人不出极光');
  const m = r.near.find((n) => n.wid === 'aurora');
  ok(m && m.missing === 'size' && m.need === 'snowman' && m.anchor === St.id && m.other.comp === c.idx, JSON.stringify(m));
  // 小池整片冻上还不够 → need = water（池子要再大）
  const g2 = disc(makeGrid(), 3.9, 0, 1.05, 'water');
  const A = P('snowman', 100), B2 = P('snowman', 130, 3), St2 = P('star', 165);
  const r2 = R(box(g2, [A, B2, St2]));
  const c2 = r2.ice.comps[0];
  ok(r2.ice.comps.length === 1 && c2.lit && c2.size >= AURORA_NEAR_ICE && c2.size < AURORA_MIN_ICE, `小池 ${c2 && c2.size} 格`);
  const m2 = r2.near.find((n) => n.wid === 'aurora');
  ok(m2 && m2.missing === 'size' && m2.need === 'water', JSON.stringify(m2));
  // 太小（< 下限）不提示
  const g3 = disc(makeGrid(), 3.9, 0, 0.55, 'water');
  const A3 = P('snowman', 100), St3 = P('star', 160);
  const r3 = R(box(g3, [A3, St3]));
  ok(r3.ice.comps[0].size < AURORA_NEAR_ICE && !r3.near.some((n) => n.wid === 'aurora'), `${r3.ice.comps[0].size} 格不提示`);
  note(`一个雪人 + 星：${c.size} 格 → 缺 size/need snowman；两个雪人在 ${c2.size} 格小池 → 缺 size/need water；${r3.ice.comps[0].size} 格不提示`);
});
test('不在范围：温泉、流星雨不产出；灯 + 两块苔石在雪上什么奇观都没有（review1/design 推演 2）', () => {
  const L = P('lamp', 100), A = P('stone', 70), B = P('stone', 130);
  const r = R(box(disc(makeGrid(), 3, 0, 2, 'snow'), [L, A, B]));
  ok(!r.wonders.length && r.top === null);
  eq(r.propStates[A.id].attrs, [], '苔石没有属性（不传热）');
  const stars = [50, 80, 110, 140].map((q) => P('star', q, 5));
  ok(!R(box(makeGrid(), stars)).wonders.length, '同一拍 4 颗星不出流星雨');
});
// ———————————————————————— 4.5 挂上（12-02 R6）与平安夜（R7） ————————————————————————
// 节日树的底子：松在 (0, 100) = x 3.0，0.9 内有刷出来的水；灯在 (0, 50) 挨着点亮它（lamp 变体）
const eveGrid = () => disc(makeGrid(), 3.7, 0, 0.25, 'water');
const isHung = (r, sid, tid) => st(r, sid).includes('hung') && r.propStates[sid].partner.host === tid && st(r, tid).includes('crowned') && r.propStates[tid].partner.crown === sid;
test('挂上：星与松同 (step, rq) = 挂在树顶；差一档不算；拿走树就落回悬浮', () => {
  const T = P('tree', 100, 3), S = P('star', 100, 3);
  const r = R(box(makeGrid(), [T, S]));
  ok(isHung(r, S.id, T.id), '挂上：星 hung + host，树 crowned + crown');
  eq(r.propStates[S.id].light, 'cold'); ok(st(r, T.id).includes('lit') && r.propStates[T.id].litBy === S.id, '挂上的星照旧点亮它的树（冷光）');
  for (const [q, s2] of [[101, 3], [99, 3], [100, 4]]) {
    const r2 = R(box(makeGrid(), [T, { ...S, rq: q, step: s2 }]));
    ok(!st(r2, S.id).includes('hung') && !st(r2, T.id).includes('crowned') && r2.propStates[S.id].partner.host === undefined, `(${s2}, ${q}) 不算挂上`);
  }
  const r3 = R(box(makeGrid(), [S]));
  ok(!st(r3, S.id).includes('hung'), '没有树：悬浮');
  // 铃兰同坐标不算（只挂小松）；两颗星在同一棵树上：都挂上，crown 取规范序第一颗
  const Ly = P('lily', 100, 3);
  ok(!st(R(box(makeGrid(), [Ly, S])), S.id).includes('hung'), '铃兰不挂星');
  const S2 = P('star', 100, 3);
  const r4 = R(box(makeGrid(), [S2, T, S]));
  ok(st(r4, S2.id).includes('hung') && st(r4, S.id).includes('hung') && r4.propStates[T.id].partner.crown === Math.min(S.id, S2.id), '两颗星：都挂上，crown = 规范序第一颗');
  // 摘下：diff 里星少了 hung、树少了 crowned
  const d = diff(r, R(box(makeGrid(), [T, { ...S, rq: 60 }])));
  ok(d.states.some((x) => x.id === S.id && x.removed.includes('hung')) && d.states.some((x) => x.id === T.id && x.removed.includes('crowned')), '摘下进 diff');
  note('同坐标 = 挂上；(3,101)/(3,99)/(4,100) 都不算；铃兰不挂；两颗星都挂、crown 取第一颗');
});
test('挪树带星：树和星一起换到新坐标仍是挂上；只挪树、星留原处 = 摘下', () => {
  const T = P('tree', 100, 3), S = P('star', 100, 3);
  const moved = R(box(makeGrid(), [{ ...T, step: 20, rq: 140 }, { ...S, step: 20, rq: 140 }]));
  ok(isHung(moved, S.id, T.id), '一起挪：仍挂上');
  const left = R(box(makeGrid(), [{ ...T, step: 20, rq: 140 }, S]));
  ok(!st(left, S.id).includes('hung') && !st(left, T.id).includes('crowned'), '只挪树：星落回悬浮');
});
test('旧链接：星与松恰好同坐标的盒子解码后就是挂上（编码不加字段，再编码逐字节相同）', () => {
  const g = eveGrid();
  const props = [{ kind: 'tree', step: 5, rq: 100, yaw: 0 }, { kind: 'star', step: 5, rq: 100, yaw: 0 }, { kind: 'gift', step: 9, rq: 80, yaw: 0 }].map((p) => ({ ...p, r: p.rq * 0.03 }));
  const code = encodeBox3({ grid: g, props, speed: 1 });
  const d = decodeBox3(code);
  ok(d.ok, '能解');
  const b = box(d.box.grid, d.box.props.map((p, i) => ({ id: i + 1, kind: p.kind, step: p.step, rq: p.rq })));
  ok(isHung(R(b), 2, 1), '解出来就是挂上');
  eq(encodeBox3({ grid: d.box.grid, props: d.box.props, speed: d.box.speed }), code, '再编码逐字节相同');
  // 已有的真链接（示范 + 8 种随机刷法）里本来就没有星松同坐标：挂上对它们不产生任何 hung
  const fx0 = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures/boxes.json'), 'utf8'));
  for (const [name, c] of [['demo', fx0.demo], ...Object.entries(fx0.random)]) {
    const x = decodeBox3(c).box, bb = box(x.grid, x.props.map((p, i) => ({ id: i + 1, kind: p.kind, step: p.step, rq: p.rq })));
    ok(!Object.values(evaluate(bb).propStates).some((p) => p.states.includes('hung')), `${name} 不该有挂上`);
  }
});
test('平安夜 · 成立：节日树 + 星挂树顶 + 礼物盒挨着；代替这棵树的节日树，top = eve', () => {
  const T = P('tree', 100), L = P('lamp', 50), G = P('gift', 130), S = P('star', 100);
  const r = R(box(eveGrid(), [T, L, G, S]));
  eq(r.wonders.map((w) => [w.wid, w.key, w.variant, w.top]), [['eve', `eve:p${T.id}`, 'lamp', true]], '只剩平安夜（节日树被代替，不重复）');
  eq(r.top, 'eve');
  eq(r.wonders[0].members, [T.id, L.id, G.id, S.id].sort((a, b) => a - b), 'members = 节日树链 + 礼物 + 星');
  ok(st(r, T.id).includes('festive'), '树仍带 festive 状态');
  ok(!r.near.some((n) => n.wid === 'eve'), '成立时不报差一点');
  // 只有挂上的星（没灯）：星自己点亮树 → 变体 star
  const r2 = R(box(eveGrid(), [T, G, S]));
  eq(r2.wonders.map((w) => [w.wid, w.variant]), [['eve', 'star']]);
  // evaluate 的开关仍能关掉（回到节日树）
  const off = evaluate(box(eveGrid(), [T, L, G, S]), { eve: false });
  eq(off.wonders.map((w) => w.wid), ['festive']); ok(!off.near.some((n) => n.wid === 'eve'));
  // diff：节日树 → 平安夜 = festive 删、eve 增、top 换；这次松手挂上了星
  const d = diff(R(box(eveGrid(), [T, L, G, { ...S, rq: 150 }])), r);
  ok(d.wonders.removed.some((w) => w.key === `festive:p${T.id}`) && d.wonders.added.some((w) => w.key === `eve:p${T.id}`), 'festive → eve');
  eq(d.wonders.top, { from: 'festive', to: 'eve' });
  ok(d.states.some((x) => x.id === S.id && x.added.includes('hung')), '挂上进 diff');
  ok(d.near.removed.some((n) => n.key === `eve:${T.id}:missing`), '差一点撤掉');
});
test('平安夜 · 不成立与差一点：星只挨着（缺 star，need hang）/ 没星 / 缺礼物 / 缺两样不报 / 不是节日树不报', () => {
  const T = P('tree', 100), L = P('lamp', 50), G = P('gift', 130), Sa = P('star', 150), Sh = P('star', 100);
  const r1 = R(box(eveGrid(), [T, L, G, Sa]));
  eq(r1.wonders.map((w) => w.wid), ['festive'], '星只挨着：仍是节日树');
  const n1 = nearOf(r1, 'eve', T.id, 'missing');
  ok(n1 && n1.missing === 'star' && n1.need === 'hang' && n1.other && n1.other.prop === Sa.id && n1.key === `eve:${T.id}:missing`, '差一点：把星挂上去');
  const n2 = nearOf(R(box(eveGrid(), [T, L, G])), 'eve', T.id, 'missing');
  ok(n2 && n2.missing === 'star' && n2.need === undefined && n2.other === null, '差一点：缺星');
  const n3 = nearOf(R(box(eveGrid(), [T, L, Sh])), 'eve', T.id, 'missing');
  ok(n3 && n3.missing === 'gift' && n3.other === null, '差一点：缺礼物');
  const r4 = R(box(eveGrid(), [T, L, Sh, P('gift', 170)]));
  ok(!r4.wonders.some((w) => w.wid === 'eve') && nearOf(r4, 'eve', T.id).missing === 'gift', '礼物 1.8 外 = 缺礼物');
  ok(!R(box(eveGrid(), [T, L, Sa])).near.some((n) => n.wid === 'eve'), '星只挨着 + 没礼物 = 缺两样，不报');
  const r6 = R(box(makeGrid(), [T, L, G, Sh]));
  ok(!r6.wonders.length && !r6.near.some((n) => n.wid === 'eve') && nearOf(r6, 'festive', T.id).missing === 'water', '不是节日树：没有平安夜，只报节日树缺水');
  const T2 = P('tree', 100, 4), S2 = P('star', 100, 4);
  const r7 = R(box(eveGrid(), [T, L, G, T2, S2]));
  ok(!r7.wonders.some((w) => w.wid === 'eve' && w.anchor.prop === T.id), '星挂在邻树上不算这棵');
});
test('平安夜 · 优先级：平安夜 > 极光 > 节日树；同盒时 top = eve，其余 top = false', () => {
  // 极光在 x ≈ +3 的大池；平安夜在对面 x ≈ −3（step 16）；普通节日树在 step 8（z ≈ +3）
  const g = disc(disc(disc(makeGrid(), 3, 0, 2.5, 'water'), -3.7, 0, 0.25, 'water'), 0, 3.7, 0.25, 'water');
  const aur = [P('snowman', 85), P('snowman', 115), P('star', 170)];
  const T = P('tree', 100, 16), L = P('lamp', 50, 16), G = P('gift', 130, 16), S = P('star', 100, 16);
  const T3 = P('tree', 100, 8), L3 = P('lamp', 50, 8);
  const r = R(box(g, [...aur, T, L, G, S, T3, L3]));
  eq(r.wonders.map((w) => [w.wid, w.top]), [['eve', true], ['aurora', false], ['festive', false]], 'eve > aurora > festive');
  eq(r.top, 'eve');
  eq(R(box(g, [...aur, T, L, G, T3, L3])).top, 'aurora', '没有平安夜时极光是 top');
});

// ———————————————————————— 4b 扩展线 A（12-02 xA）：灯串缠松、小鸟落树 ————————————————————————
const hungOn = (r, id, host) => st(r, id).includes('hung') && r.propStates[id].partner.host === host;
test('灯串挂上：与松同 (step, rq) = 缠上（灯串 hung、树 strung）；不是光源：不化雪、不点亮、不算节日树的光', () => {
  const T = P('tree', 100, 3), Ls = P('lights', 100, 3), Ly = P('lily', 130, 3);
  const g = disc(makeGrid(), PX[3 * 256 + 100], PZ[3 * 256 + 100], 1.6, 'snow');
  const r = R(box(g, [T, Ls, Ly]));
  ok(hungOn(r, Ls.id, T.id), '灯串 hung，host = 树');
  ok(st(r, T.id).includes('strung') && r.propStates[T.id].partner.string === Ls.id, '树 strung，partner.string = 灯串');
  eq(r.propStates[Ls.id].attrs, [], '灯串没有属性');
  ok(!r.derived.some((v) => v), '不化雪');
  ok(!st(r, T.id).includes('lit') && !st(r, Ly.id).includes('lit') && !r.reactions.some((x) => x.rid === 'N5'), '不点亮树、也不点亮旁边的铃兰');
  ok(st(r, T.id).includes('frost'), '树照旧挂霜（灯串不是暖源）');
  // 没有树：不挂；铃兰 / 小灯同坐标也不挂（只缠小松）
  ok(!R(box(makeGrid(), [Ls])).propStates[Ls.id].states.length, '没有树：什么状态都没有（地上一小圈）');
  ok(!st(R(box(makeGrid(), [{ ...Ly, rq: 100 }, Ls])), Ls.id).includes('hung'), '铃兰不缠');
  ok(!st(R(box(makeGrid(), [P('lamp', 100, 3), Ls])), Ls.id).includes('hung'), '小灯不缠');
  // 两串同一棵树：都挂上，partner.string 取规范序第一串；和树顶的星互不影响
  const Ls2 = P('lights', 100, 3), S = P('star', 100, 3);
  const r2 = R(box(makeGrid(), [Ls2, S, T, Ls]));
  ok(hungOn(r2, Ls.id, T.id) && hungOn(r2, Ls2.id, T.id) && r2.propStates[T.id].partner.string === Math.min(Ls.id, Ls2.id), '两串都挂、string 取第一串');
  ok(isHung(r2, S.id, T.id) && st(r2, T.id).includes('strung'), '星照样挂树顶：树 crowned + strung');
  // 摘下进 diff
  const d = diff(r, R(box(g, [T, { ...Ls, rq: 60 }, Ly])));
  ok(d.states.some((x) => x.id === Ls.id && x.removed.includes('hung')) && d.states.some((x) => x.id === T.id && x.removed.includes('strung')), '摘下进 diff');
});
test('小鸟：落小松 / 小灯 / 雪人（同坐标）；同处几件取规范序第一件；在地上什么都不参加', () => {
  const B = P('bird', 120, 7);
  for (const k of ['tree', 'lamp', 'snowman']) {
    const H = P(k, 120, 7);
    const r = R(box(makeGrid(), [H, B]));
    ok(hungOn(r, B.id, H.id), `落在 ${k} 上`);
    eq(r.propStates[H.id].states, R(box(makeGrid(), [H])).propStates[H.id].states, `${k} 不因小鸟加状态`);
  }
  ok(!st(R(box(makeGrid(), [P('stone', 120, 7), B])), B.id).length, '苔石上不算落（在地上）');
  ok(!st(R(box(makeGrid(), [P('gift', 120, 7), B])), B.id).length, '礼物盒上不算落');
  // 小松和小灯同坐标：取规范序第一件（小松）
  const T = P('tree', 120, 7), L = P('lamp', 120, 7);
  eq(R(box(makeGrid(), [L, B, T])).propStates[B.id].partner.host, T.id, '小松 < 小灯');
  // 和树顶的星同一棵树：都挂上
  const S = P('star', 120, 7), r3 = R(box(makeGrid(), [T, S, B]));
  ok(isHung(r3, S.id, T.id) && hungOn(r3, B.id, T.id), '星和小鸟同一棵树');
  // 地上：台地不回声；礼物盒的邻居跳过小鸟、灯串（按脚下地面拆）
  const gT = disc(makeGrid(), PX[7 * 256 + 120], PZ[7 * 256 + 120], 1.2, 'grass', 'terrace');
  eq(R(box(gT, [B])).propStates[B.id].states, [], '台地上的小鸟不回声');
  const G = P('gift', 150, 7), r5 = R(box(makeGrid(), [B, G, P('lights', 135, 7)]));
  ok(r5.gifts[0].from.ground === 'grass', `礼物跳过小鸟、灯串：${JSON.stringify(r5.gifts[0])}`);
  eq(r5.propStates[B.id].attrs, [], '小鸟没有属性');
});
test('挪树带灯串和小鸟：一起换坐标仍挂上；只挪树 = 摘下（灯串留在原处成地上一圈、小鸟落地）', () => {
  const T = P('tree', 100, 3), Ls = P('lights', 100, 3), B = P('bird', 100, 3);
  const moved = R(box(makeGrid(), [{ ...T, step: 20, rq: 140 }, { ...Ls, step: 20, rq: 140 }, { ...B, step: 20, rq: 140 }]));
  ok(hungOn(moved, Ls.id, T.id) && hungOn(moved, B.id, T.id), '一起挪：仍挂上');
  const left = R(box(makeGrid(), [{ ...T, step: 20, rq: 140 }, Ls, B]));
  ok(!st(left, Ls.id).length && !st(left, B.id).length && !st(left, T.id).includes('strung'), '只挪树：都摘下');
});
test('缠了灯串的树照样成节日树 / 平安夜，奇观和不缠时逐字相同（灯串交给奇观的灯串接管）', () => {
  const g = eveGrid();
  const base = [{ id: 1, kind: 'tree', step: 0, rq: 100 }, { id: 2, kind: 'lamp', step: 0, rq: 50 }, { id: 3, kind: 'gift', step: 0, rq: 130 }, { id: 4, kind: 'star', step: 0, rq: 100 }];
  const extra = [{ id: 5, kind: 'lights', step: 0, rq: 100 }, { id: 6, kind: 'bird', step: 0, rq: 100 }];
  for (const [name, ps] of [['节日树', base.slice(0, 2)], ['平安夜', base]]) {
    const a = R(box(g, ps)), b = R(box(g, [...ps, ...extra]));
    eq(b.wonders, a.wonders, `${name}：奇观相同`);
    eq(b.reactions, a.reactions, `${name}：反应相同`);
    eq(b.near, a.near, `${name}：差一点相同`);
    ok(st(b, 1).includes('festive') && st(b, 1).includes('strung'), `${name}：树 festive + strung`);
  }
  eq(R(box(g, [...base, ...extra])).top, 'eve');
});

// ———————————————————————— 5 确定性：顺序无关 ————————————————————————
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const KINDS6 = ['none', 'grass', 'snow', 'water', 'flower', 'path', 'snowgrass'];
function randomBox(seed, nProps) {
  const rnd = rng(seed), g = makeGrid(rnd() < 0.5 ? 'grass' : 'snow');
  const nd = 4 + ((rnd() * 10) | 0);
  const spots = [];
  for (let k = 0; k < nd; k++) {
    const s = (rnd() * 32) | 0, q = (rnd() * 220) | 0, x = PX[s * 256 + q], z = PZ[s * 256 + q];
    spots.push([s, q]);
    const lv = rnd() < 0.15 ? 'terrace' : rnd() < 0.15 ? 'dig' : 'flat';
    disc(g, x, z, 0.3 + rnd() * 2.2, KINDS6[1 + ((rnd() * 6) | 0)], lv);
  }
  const n = nProps ?? ((rnd() * (MAX_PROPS + 1)) | 0);
  const props = [], used = new Set();
  for (let k = 0; k < n; k++) {
    let id; do id = 1 + ((rnd() * 500) | 0); while (used.has(id)); used.add(id);
    // 一半落在地块附近（制造反应），一半随便放
    let s, q;
    if (rnd() < 0.6) { const [s0, q0] = spots[(rnd() * spots.length) | 0]; s = (s0 + ((rnd() * 5) | 0) + 30) % 32; q = Math.max(0, Math.min(235, q0 + ((rnd() * 80) | 0) - 40)); }
    else { s = (rnd() * 32) | 0; q = (rnd() * 236) | 0; }
    props.push({ id, kind: PROP_KINDS[(rnd() * PROP_KINDS.length) | 0], step: s, rq: q, yaw: rnd() * 6 });
  }
  return box(g, props);
}
function shuffle(a, rnd) { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [b[i], b[j]] = [b[j], b[i]]; } return b; }
const stats = { reactions: {}, wonders: {}, near: {} };
test('1000 个随机盒 × 打乱顺序：JSON 逐字相同；不变量全过', () => {
  const rnd = rng(99);
  let compared = 0;
  for (let s = 1; s <= 1000; s++) {
    const b = randomBox(s);
    const r0 = evaluate(b), j0 = JSON.stringify(r0);
    const errs = checkResult(b, r0);
    if (errs.length) throw new Error(`盒 ${s}: ${errs[0]}`);
    for (let k = 0; k < 2; k++) {
      const j1 = JSON.stringify(evaluate({ grid: b.grid, props: shuffle(b.props, rnd) }));
      if (j1 !== j0) throw new Error(`盒 ${s} 打乱后结果不同`);
      compared++;
    }
    for (const x of r0.reactions) stats.reactions[x.rid] = (stats.reactions[x.rid] || 0) + 1;
    for (const x of r0.wonders) stats.wonders[`${x.wid}/${x.variant}`] = (stats.wonders[`${x.wid}/${x.variant}`] || 0) + 1;
    for (const x of r0.near) { const k2 = `${x.rid || x.wid}/${x.kind}`; stats.near[k2] = (stats.near[k2] || 0) + 1; }
  }
  note(`${compared} 次打乱比较全部相同`);
  note(`反应出现次数 ${JSON.stringify(stats.reactions)}`);
  note(`奇观 ${JSON.stringify(stats.wonders)}；差一点 ${JSON.stringify(stats.near)}`);
});
test('结冰蔓延 · 300 个水多、雪人多的随机盒 × 打乱顺序：JSON 逐字相同；冰都在暖区外、一格一个主人、每片 ≤ 预算', () => {
  const rnd = rng(1201);
  let snowmen = 0, iceTotal = 0, multi = 0;
  for (let s = 1; s <= 300; s++) {
    const g = makeGrid(rnd() < 0.5 ? 'water' : 'grass');
    for (let k = 0; k < 6; k++) { const st0 = (rnd() * 32) | 0, q = (rnd() * 200) | 0; disc(g, PX[st0 * 256 + q], PZ[st0 * 256 + q], 0.4 + rnd() * 2, rnd() < 0.6 ? 'water' : rnd() < 0.5 ? 'snow' : 'grass', rnd() < 0.2 ? 'dig' : 'flat'); }
    const props = [], used = new Set();
    const n = 4 + ((rnd() * 20) | 0);
    for (let k = 0; k < n; k++) {
      let id; do id = 1 + ((rnd() * 900) | 0); while (used.has(id)); used.add(id);
      const kind = rnd() < 0.55 ? 'snowman' : ['lamp', 'star', 'tree', 'lily'][(rnd() * 4) | 0];
      props.push({ id, kind, step: (rnd() * 32) | 0, rq: (rnd() * 220) | 0, yaw: 0 });
    }
    const b = box(g, props), r0 = evaluate(b), j0 = JSON.stringify(r0);
    const errs = checkResult(b, r0); if (errs.length) throw new Error(`盒 ${s}: ${errs[0]}`);
    for (let k = 0; k < 2; k++) if (JSON.stringify(evaluate({ grid: g, props: shuffle(props, rnd) })) !== j0) throw new Error(`盒 ${s} 打乱后结果不同`);
    const owner = new Map();
    for (const x of r0.reactions) if (x.rid === 'N2') for (const c of x.cells) { if (owner.has(c)) throw new Error(`盒 ${s}: 格 ${c} 两个主人`); owner.set(c, x.anchor); }
    let ice = 0; for (let c = 0; c < CELLS; c++) if (r0.derived[c] === DERIVED.ICE) { ice++; if (!owner.has(c)) throw new Error(`盒 ${s}: 冰格 ${c} 没有主人`); }
    const men = props.filter((p) => p.kind === 'snowman').length;
    if (ice > men * FREEZE_CAP) throw new Error(`盒 ${s}: 冰 ${ice} 超过 ${men} × 上限`);
    snowmen += r0.reactions.filter((x) => x.rid === 'N2').length; iceTotal += ice;
    if (r0.ice.comps.some((c) => new Set(c.cells.map((q) => owner.get(q))).size > 1)) multi++;
  }
  note(`600 次打乱比较全部相同；${snowmen} 条 N2、共 ${iceTotal} 格冰；${multi} 个盒子里有多个雪人合冻的一片`);
});
test('求值不改 base', () => {
  const b = randomBox(7, 30);
  const g0 = Buffer.from(b.grid).toString('hex'), p0 = JSON.stringify(b.props);
  evaluate(b);
  ok(Buffer.from(b.grid).toString('hex') === g0 && JSON.stringify(b.props) === p0);
});

// ———————————————————————— 6 编码不受反应影响（假地形） ————————————————————————
test('放灯 → 编码 → 拿走灯 → 编码：字节完全一致（底层 / 显示层两层的假地形）', () => {
  // 假地形：L0 = 底层（笔刷写），L = 显示层 = L0 合成派生层（融水显示成水，冰显示成雪色的水）。quantize 读 L0 ?? L（B 线改的那一行）
  const fake = (grid) => ({ L0: grid.slice(), L: grid.slice(), setDerived(d) { this.L = this.L0.slice(); for (let n = 0; n < CELLS; n++) if (d[n]) this.L[n] = sym(KI.water, 0); } });
  const quantize = (t) => (t.L0 ?? t.L).slice();
  const quantizeOld = (t) => t.L.slice();
  const g = disc(disc(makeGrid(), 3, 0, 2, 'snow'), 5, 0, 1, 'water');
  const t = fake(g);
  const S = { kind: 'snowman', step: 0, rq: 167, r: 167 * 0.03, yaw: 0 };
  const enc = (props, q = quantize) => encodeBox3({ grid: q(t), props, speed: 1 });
  const before = enc([S]);
  const lamp = { kind: 'lamp', step: 0, rq: 100, r: 3, yaw: 0 };
  const toBase = (ps) => ({ grid: quantize(t), props: ps.map((p, i) => ({ id: i + 1, kind: p.kind, step: p.step, rq: p.rq })) });
  let res = evaluate(toBase([S, lamp])); t.setDerived(res.derived);
  ok(res.derived.some((v) => v === DERIVED.MELT) && res.derived.some((v) => v === DERIVED.ICE), '灯化了雪、雪人冻了水');
  const withLamp = enc([S, lamp]);
  eq(Array.from(decodeBox3(withLamp).box.grid), Array.from(g), '灯放在雪上，再编码：网格和放灯前一致');
  res = evaluate(toBase([S])); t.setDerived(res.derived);
  const after = enc([S]);
  ok(before === after, '拿走灯后字节一致');
  // 反证：如果 quantize 还读显示层，放灯后网格就变了（证明这条自测抓得住 P0-1）
  t.setDerived(evaluate(toBase([S, lamp])).derived);
  ok(enc([S, lamp], quantizeOld) !== withLamp, '读显示层会把反应写进链接（反证）');
});

// ———————————————————————— 7 链接扩展字节 ————————————————————————
const fixtures = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures/boxes.json'), 'utf8'));
const fixtureCodes = [['demo', fixtures.demo], ...Object.entries(fixtures.random)];
function patchBits(code, fn) {   // 改字节后重算 CRC
  const b = Array.from(base64urlToBytes(code));
  fn(b);
  const body = b.length - 2, c = crc16(b, body);
  b[body] = c >> 8; b[body + 1] = c & 0xff;
  return bytesToBase64url(Uint8Array.from(b));
}
test('默认外观、没有信：链接逐字节和 M1 编码器一样（示范 + 8 种随机刷法）', () => {
  for (const [name, code] of fixtureCodes) {
    const d = decodeBox3(code);
    ok(d.ok && d.warn === null, name);
    eq(d.box.look, { style: 0, handle: 0, bg: 0 }); ok(d.box.letter === null);
    ok(encodeBox3({ ...d.box }) === code, `${name} 重编码不一致`);
    ok(encodeBox3({ ...d.box, look: { style: 0, handle: 0, bg: 0 }, letter: { to: '', text: '', from: '' } }) === code, `${name} 显式默认值也不写扩展`);
  }
  note(`${fixtureCodes.length} 个真盒子（含示范 ${fixtures.demo.length} 字符）`);
});
test('每种外观往返；只改外观多约 2 个字符', () => {
  const d = decodeBox3(fixtures.demo).box;
  let extra = 0;
  for (let s = 0; s < LOOK_STYLES.length; s++) for (let h = 0; h < LOOK_HANDLES.length; h++) for (let g = 0; g < LOOK_BGS.length; g++) {
    const code = encodeBox3({ ...d, look: { style: s, handle: h, bg: g } });
    const e = decodeBox3(code);
    ok(e.ok && e.warn === null, `${s}${h}${g}`);
    eq(e.box.look, { style: s, handle: h, bg: g });
    eq(Array.from(e.box.grid), Array.from(d.grid)); eq(e.box.props, d.props);
    if (s || h || g) extra = Math.max(extra, code.length - fixtures.demo.length);
  }
  ok(extra <= 3, `外观多 ${extra} 字符`);
  note(`外观最多多 ${extra} 个字符`);
});
test('未知标志位 / 未知掩码位 / 掩码为 0 / 未知种类号', () => {
  const code = fixtures.demo;
  // 头部：字节 1 = speed 2 | 立件数高 6；字节 2 = 立件数… 实际位置：位流从字节 1 开始，flags 在第 8–11 位 = 字节 2 的高 4 位
  for (const bit of [0b0010, 0b0001]) {   // [resize·r12] 0b0100 已用作「有立件大小」（HDR_FLAG_SIZE），其测试在 tests/codec3-size.test.js
    const bad = patchBits(code, (b) => { b[2] |= bit << 4; });
    eq(decodeBox3(bad).error?.code, 'UNKNOWN_VERSION', `标志位 ${bit}`);
  }
  const d = decodeBox3(code).box;
  const withLook = encodeBox3({ ...d, look: { style: 1, handle: 0, bg: 0 } });
  // 掩码紧跟立件位：12 位头 + 每件 22 位
  const maskPos = 8 + 12 + 22 * d.props.length;
  const setBits = (b, pos, bits, v) => { for (let k = 0; k < bits; k++) { const p = pos + k, bit = (v >> (bits - 1 - k)) & 1; b[p >> 3] = (b[p >> 3] & ~(1 << (7 - (p & 7)))) | (bit << (7 - (p & 7))); } };
  const getBits = (b, pos, bits) => { let v = 0; for (let k = 0; k < bits; k++) { const p = pos + k; v = (v << 1) | ((b[p >> 3] >> (7 - (p & 7))) & 1); } return v; };
  eq(getBits(base64urlToBytes(withLook), maskPos, 4), 0b1000, '掩码位置');
  // [melody] 12-02 最低位 = SONG：掩码四位都已认识，「未知掩码位」改由 SONG 字段的续位兜（见下一条自测）
  eq(decodeBox3(patchBits(withLook, (b) => setBits(b, maskPos, 4, 0))).error?.code, 'INVALID_BOX', '掩码 0');
  // 未知外观值：照常解码 + 提示
  const unk = decodeBox3(patchBits(withLook, (b) => setBits(b, maskPos + 4, 3, 6)));
  ok(unk.ok && unk.warn === 'LOOK_UNKNOWN', '未知款');
  eq(unk.box.look, { style: 0, handle: 0, bg: 0 }, '按默认外观');
  // 种类号 ≥ PROP_KINDS.length（12-02 xA 起是 10：8 = 灯串、9 = 小鸟照常解码）
  const kindPos = 8 + 12;
  for (const ki of [PROP_KINDS.length, 15]) eq(decodeBox3(patchBits(code, (b) => setBits(b, kindPos, 4, ki))).error?.code, 'UNKNOWN_VERSION', `种类号 ${ki}`);
  ok(decodeBox3(patchBits(code, (b) => setBits(b, kindPos, 4, 9))).ok, '种类号 9（小鸟）照常解码');
  // M2 的新种类照常往返
  const props = ['gift', 'star', 'lily', 'guest', 'lights', 'bird'].map((k, i) => ({ kind: k, step: i * 3, rq: 60 + i * 20, r: 0, yaw: 0 }));
  const e = decodeBox3(encodeBox3({ ...d, props }));
  eq(e.box.props.map((p) => [p.kind, p.step, p.rq]), props.map((p) => [p.kind, p.step, p.rq]));
});
test('[melody] 歌号：往返 / 不写时逐字节不变 / 坏值（歌号 0、版本 0、续位、不认识的歌）', () => {
  const d = decodeBox3(fixtures.demo).box;
  eq(d.song, null, '老链接没有歌号 → null'); eq(d.songV, null);
  ok(encodeBox3({ ...d, song: null }) === fixtures.demo, 'song = null 不写，逐字节不变');
  for (const [name, code] of fixtureCodes) ok(encodeBox3({ ...decodeBox3(code).box, song: null }) === code, `${name} song = null 逐字节不变`);
  const letter = { to: '小满', text: '圣诞快乐', from: '阿岚' };
  let extra = 0;
  for (let id = 1; id <= SONG_KNOWN; id++) for (const more of [{}, { look: { style: 2, handle: 1, bg: 1 } }, { letter }, { look: { style: 1, handle: 0, bg: 0 }, letter, persona: { v: 1, index: 5 } }]) {
    const code = encodeBox3({ ...d, ...more, song: id });
    const e = decodeBox3(code);
    ok(e.ok, `歌 ${id}`); eq(e.box.song, id); eq(e.box.songV, SONG_ARR_V);
    eq(Array.from(e.box.grid), Array.from(d.grid)); eq(e.box.props, d.props);
    if (more.letter) eq(e.box.letter, letter);
    if (more.persona) eq(e.box.persona, more.persona);
    ok(encodeBox3({ ...e.box }) === code, `歌 ${id} 重编码逐字节相同`);
    if (!Object.keys(more).length) extra = Math.max(extra, code.length - fixtures.demo.length);
  }
  ok(extra <= 3, `只加歌号多 ${extra} 字符`);
  ok(decodeBox3(encodeBox3({ ...d, song: 3, songV: 5 })).box.songV === 5, '编曲规则版本原样往返');
  for (const bad of [0, 7, -1, 1.5, '2']) ok(encodeBox3({ ...d, song: bad }) === fixtures.demo, `不合法的 song ${bad} 不写`);
  // 位级：歌号字段紧跟掩码（只有歌号时）
  const code = encodeBox3({ ...d, song: 2 });
  const maskPos = 8 + 12 + 22 * d.props.length, fpos = maskPos + 4;
  const setBits = (b, pos, bits, v) => { for (let k = 0; k < bits; k++) { const p = pos + k, bit = (v >> (bits - 1 - k)) & 1; b[p >> 3] = (b[p >> 3] & ~(1 << (7 - (p & 7)))) | (bit << (7 - (p & 7))); } };
  const getBits = (b, pos, bits) => { let v = 0; for (let k = 0; k < bits; k++) { const p = pos + k; v = (v << 1) | ((b[p >> 3] >> (7 - (p & 7))) & 1); } return v; };
  const B = base64urlToBytes(code);
  eq(getBits(B, maskPos, 4), 0b0001, '掩码 = SONG'); eq(getBits(B, fpos, 4), 2, '歌号'); eq(getBits(B, fpos + 4, 3), 1, '版本'); eq(getBits(B, fpos + 7, 1), 0, '续位');
  eq(decodeBox3(patchBits(code, (b) => setBits(b, fpos, 4, 0))).error?.code, 'INVALID_BOX', '歌号 0');
  for (const id of [7, 15]) eq(decodeBox3(patchBits(code, (b) => setBits(b, fpos, 4, id))).error?.code, 'UNKNOWN_VERSION', `歌号 ${id}`);
  eq(decodeBox3(patchBits(code, (b) => setBits(b, fpos + 4, 3, 0))).error?.code, 'INVALID_BOX', '编曲规则版本 0');
  eq(decodeBox3(patchBits(code, (b) => setBits(b, fpos + 7, 1, 1))).error?.code, 'UNKNOWN_VERSION', '续位非 0');
  note(`只加歌号多 ${extra} 个字符`);
});
test('信：UTF-8 往返、按字符边界截断、和外观同时存在', () => {
  const d = decodeBox3(fixtures.demo).box;
  const letter = { to: '亲爱的小满 🎄', text: '圣诞快乐！\n这个盒子里有一棵会亮的雪松，拧三圈就能看到极光。—— é ñ 😀', from: '阿岚' };
  for (const look of [undefined, { style: 2, handle: 1, bg: 1 }]) {
    const e = decodeBox3(encodeBox3({ ...d, look, letter }));
    ok(e.ok); eq(e.box.letter, letter); eq(e.box.look, look || { style: 0, handle: 0, bg: 0 });
    eq(Array.from(e.box.grid), Array.from(d.grid));
  }
  // 截断：超过字节上限的在字符边界切掉，不出半个字
  const long = { to: '称'.repeat(60), text: '😀'.repeat(200), from: 'a'.repeat(200) };
  const e2 = decodeBox3(encodeBox3({ ...d, letter: long }));
  ok(e2.ok, '截断后能解');
  eq(e2.box.letter, clampLetter(long));
  eq(e2.box.letter.to, '称'.repeat(42), '称呼 127 字节 → 42 个汉字');
  eq(e2.box.letter.text, '😀'.repeat(127), '信 511 字节 → 127 个表情');
  eq(e2.box.letter.from.length, LETTER_MAX.from);
  eq(utf8Truncate('ab称', 4).length, 2, '不切半个汉字');
  // 只有信、没有外观
  const e3 = decodeBox3(encodeBox3({ ...d, letter: { to: '', text: 'hi', from: '' } }));
  eq(e3.box.letter, { to: '', text: 'hi', from: '' });
  // 坏的 UTF-8 → INVALID_BOX
  const code = encodeBox3({ ...d, letter: { to: 'é', text: '', from: '' } });
  const pos = 8 + 12 + 22 * d.props.length + 4 + 23;   // 掩码 4 + 三个长度 23 位之后是正文
  const bad = patchBits(code, (b) => { const p = pos; for (let k = 0; k < 8; k++) { const q = p + k, bit = (0xff >> (7 - k)) & 1; b[q >> 3] = (b[q >> 3] & ~(1 << (7 - (q & 7)))) | (bit << (7 - (q & 7))); } });
  eq(decodeBox3(bad).error?.code, 'INVALID_BOX', '坏 UTF-8');
});

// ———————————————————————— 8 diff ————————————————————————
test('diff：首演 / 退回 / 长缩 / 变体 / 礼物 / top', () => {
  const g = disc(disc(makeGrid(), 3, 0, 2, 'snow'), 3.7, 0, 0.25, 'water');
  const T = { id: 1, kind: 'tree', step: 0, rq: 100 }, L = { id: 2, kind: 'lamp', step: 0, rq: 52 };
  const r0 = evaluate(box(g, [T]));
  const d0 = diff(null, r0);
  ok(d0.initial && d0.props.added.length === 1 && d0.reactions.added.length === r0.reactions.length);
  const r1 = evaluate(box(g, [T, L]));
  const d1 = diff(r0, r1);
  ok(!d1.initial); eq(d1.props.added, [2]);
  ok(d1.reactions.added.some((x) => x.key === 'N1:2') && d1.cells.melt.added.length > 0 && d1.cells.warm.added.length > 0, '放灯：N1 新增、融水新增');
  ok(d1.wonders.added.some((w) => w.key === 'festive:p1' && w.variant === 'cedar'), '雪松新增');
  eq(d1.wonders.top, { from: null, to: 'festive' });
  ok(d1.light.some((x) => x.id === 1 && x.from === null && x.to === 'warm'));
  // 灯挪近：化的格变多 → grew；雪松变成 lamp（变体变了，算删 + 增）
  const r2 = evaluate(box(g, [T, { ...L, rq: 75 }]));
  const d2 = diff(r1, r2);
  ok(d2.reactions.kept.includes('N1:2') && d2.reactions.grew.some((x) => x.key === 'N1:2'), 'grew');
  ok(d2.wonders.removed.some((w) => w.variant === 'cedar') && d2.wonders.added.some((w) => w.variant === 'lamp'), '变体换了');
  ok(d2.states.some((x) => x.id === 1 && x.removed.includes('frost')), '霜被暖退回');
  ok(d2.near.added.some((n) => n.key === 'N4:1:blocked'), '新的被挡');
  // 拿走灯：退回
  const d3 = diff(r2, r0);
  eq(d3.props.removed, [2]);
  ok(d3.reactions.removed.some((x) => x.key === 'N1:2') && d3.cells.melt.removed.length > 0 && d3.wonders.removed.length === 1);
  eq(d3.wonders.top, { from: 'festive', to: null });
  ok(isEmptyDiff(diff(r1, evaluate(box(g, [L, T])))), '同一个盒子换顺序 → 空 diff');
  // 礼物：邻居换了
  const G = { id: 5, kind: 'gift', step: 8, rq: 100 }, A = { id: 6, kind: 'tree', step: 8, rq: 140 };
  const gA = evaluate(box(makeGrid(), [G, A])), gB = evaluate(box(makeGrid(), [G, { ...A, kind: 'snowman' }]));
  eq(diff(gA, gB).gifts, [{ id: 5, from: 'sprout', to: 'snowman' }]);
});

// ———————————————————————— 9 命名场景快照 ————————————————————————
const summary = (b, opts) => {
  const r = evaluate(b, opts);
  return {
    reactions: r.reactions.map((x) => `${x.key}${x.cells.length ? `[${x.cells.length}]` : ''}${x.cause.length ? `<${x.cause.join(',')}` : ''}`),
    wonders: r.wonders.map((w) => `${w.key}/${w.variant}${w.top ? '*' : ''}`),
    near: r.near.map((n) => `${n.key}${n.gap ? `@${n.gap}` : ''}${n.blocker !== null ? `!${n.blocker}` : ''}${n.missing ? `?${n.missing}` : ''}${n.need ? `>${n.need}` : ''}`),
    gifts: r.gifts.map((g) => `${g.id}:${g.content}`),
    ice: r.ice.comps.map((c) => `${c.idx}:${c.size}${c.lit ? '*' : ''}`),
    ...(r.bridges?.length ? { bridges: r.bridges.map((b) => `${b.key}/${b.kind}/${b.span}${b.frozen ? '*' : ''}`) } : {}),
    light: Object.entries(r.propStates).filter(([, p]) => p.litHop > 0).map(([id, p]) => `${id}:${p.light}${p.litHop}`),
    top: r.top,
  };
};
const fromCode = (code) => { const d = decodeBox3(code).box; return box(d.grid, d.props.map((p, i) => ({ id: i + 1, kind: p.kind, step: p.step, rq: p.rq }))); };
const SCENES = {
  '示范盒': () => fromCode(fixtures.demo),
  '极光·星星': () => box(bigPond(), [{ id: 1, kind: 'snowman', step: 0, rq: 85 }, { id: 2, kind: 'snowman', step: 0, rq: 115 }, { id: 3, kind: 'star', step: 0, rq: 170 }]),
  '极光·接力': () => box(bigPond(), [{ id: 1, kind: 'snowman', step: 0, rq: 85 }, { id: 2, kind: 'snowman', step: 0, rq: 115 }, { id: 3, kind: 'tree', step: 0, rq: 160 }, { id: 4, kind: 'lamp', step: 0, rq: 200 }]),
  '节日树·灯': () => box(disc(makeGrid(), 3.7, 0, 0.25, 'water'), [{ id: 1, kind: 'tree', step: 0, rq: 100 }, { id: 2, kind: 'lamp', step: 0, rq: 50 }]),
  '节日树·星': () => box(disc(makeGrid(), 3.7, 0, 0.25, 'water'), [{ id: 1, kind: 'tree', step: 0, rq: 100 }, { id: 2, kind: 'star', step: 0, rq: 50 }]),
  // 12-01 H8：只靠灯的融水不再算，雪松这一景旁边刷一小块水（原景见下面「节日树·只有融水（缺水）」）
  '节日树·雪松': () => box(disc(disc(makeGrid(), 2.5, 0, 2, 'snow'), 3.6, 0.55, 0.25, 'water'), [{ id: 1, kind: 'tree', step: 0, rq: 100 }, { id: 2, kind: 'lamp', step: 0, rq: 52 }]),
  '差一点·远': () => box(disc(makeGrid(), 4.2, 0, 0.25, 'water'), [{ id: 1, kind: 'tree', step: 0, rq: 100 }, { id: 2, kind: 'lamp', step: 0, rq: 30 }, { id: 3, kind: 'snowman', step: 8, rq: 100 }]),
  '差一点·被挡': () => box(disc(makeGrid(), 3, 0, 1, 'snow'), [{ id: 1, kind: 'tree', step: 0, rq: 100 }, { id: 2, kind: 'lamp', step: 0, rq: 80 }]),
  '暖区挡结冰': () => box(disc(disc(makeGrid(), 2, 0, 1.5, 'snow'), 4.5, 0, 1.5, 'water'), [{ id: 1, kind: 'lamp', step: 0, rq: 80 }, { id: 2, kind: 'snowman', step: 0, rq: 130 }]),
  // 12-01 H2 / H8 新增
  'Fable 池子·4 雪人 + 星': () => box(Uint8Array.from(fableBox.grid), fableBox.props),
  'Fable 池子·1 雪人 + 星': () => box(Uint8Array.from(fableBox.grid), [fableBox.props[0], fableBox.props.find((p) => p.kind === 'star')]),
  '节日树·只有融水（缺水）': () => box(disc(makeGrid(), 2.5, 0, 2, 'snow'), [{ id: 1, kind: 'tree', step: 0, rq: 100 }, { id: 2, kind: 'lamp', step: 0, rq: 52 }]),
  // 12-02 R6/R7：挂上与平安夜
  '平安夜·成立': () => box(disc(makeGrid(), 3.7, 0, 0.25, 'water'), [{ id: 1, kind: 'tree', step: 0, rq: 100 }, { id: 2, kind: 'lamp', step: 0, rq: 50 }, { id: 3, kind: 'gift', step: 0, rq: 130 }, { id: 4, kind: 'star', step: 0, rq: 100 }]),
  '平安夜·星只挨着': () => box(disc(makeGrid(), 3.7, 0, 0.25, 'water'), [{ id: 1, kind: 'tree', step: 0, rq: 100 }, { id: 2, kind: 'lamp', step: 0, rq: 50 }, { id: 3, kind: 'gift', step: 0, rq: 130 }, { id: 4, kind: 'star', step: 0, rq: 150 }]),
};
test('命名场景快照', () => {
  const file = path.join(HERE, 'fixtures/snapshots-xb.json');   // 12-02 xB：带 N19–N21 / 小桥的快照；老快照 snapshots.json 留作「旧链接不变」的基准（见下面 xB 一条）
  const now = Object.fromEntries(Object.entries(SCENES).map(([k, f]) => [k, summary(f())]));
  if (UPDATE || !fs.existsSync(file)) { fs.writeFileSync(file, JSON.stringify(now, null, 1) + '\n'); note(`快照已写入 ${Object.keys(now).length} 个场景`); return; }
  const old = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const k of Object.keys(now)) eq(now[k], old[k], `场景「${k}」变了（确认是有意的就 --update）`);
  note(`${Object.keys(now).length} 个场景与快照一致`);
});

// ———————————————————————— 8b 扩展线 xB（12-02 R9）：小桥跨溪、雪人对望、小住客靠灯睡 / 看雪人 ————————————————————————
/** 线段带：格心到线段 (x0,z0)–(x1,z1) 的距离 ≤ hw 的格刷成 kind */
function seg(g, x0, z0, x1, z1, hw, kind, level = 'flat') {
  const vx = x1 - x0, vz = z1 - z0, L2 = vx * vx + vz * vz;
  for (let n = 0; n < CELLS; n++) {
    if (g[n] === OUT) continue;
    const [x, z] = cxz(n), t = Math.max(0, Math.min(1, ((x - x0) * vx + (z - z0) * vz) / L2)), dx = x - x0 - vx * t, dz = z - z0 - vz * t;
    if (dx * dx + dz * dz <= hw * hw) g[n] = sym(KI[kind], LV[level]);
  }
  return g;
}
// 竖直的溪（x = sx 处，半宽 sw，贯穿全岛）+ 横穿它的路（z = pz，半宽 pw，x 从 −4 到 5.5）。
// 先刷路、后刷水：粗网格里水盖过路（grid.js quantize 的可见优先级 水 > 路），路在水面上自然断开
const creek = (sw = 0.3, pw = 0.3, sx = 2, pz = 0, opts = {}) => {
  const g = makeGrid();
  if (opts.path !== false) seg(g, opts.x0 ?? -4, pz, opts.x1 ?? 5.5, pz, pw, 'path');
  return seg(g, sx, -6.9, sx, 6.9, sw, 'water');
};
const BR = (r) => r.bridges;
test('xB 小桥：路横穿溪 → 一座桥；拿掉路 → 桥没了（diff 增 / 删）；链接字节不变', () => {
  const g = creek(), r = R(box(g, []));
  eq(BR(r).length, 1, '一座桥');
  const b = BR(r)[0];
  eq(b.kind, 'bridge'); eq(b.span, 2, '溪宽 2 格'); ok(!b.frozen);
  ok(b.ax < 2 && b.bx > 2 && Math.abs(b.az) < 0.2 && Math.abs(b.bz) < 0.2, `两头在两岸：${b.ax},${b.az} → ${b.bx},${b.bz}`);
  ok(b.cells.every((n) => r.ground[n] === 3), '桥下全是水'); eq(b.step, 0, '桥中点在第 0 拍');
  const r0 = R(box(creek(0.3, 0.3, 2, 0, { path: false }), []));
  eq(BR(r0).length, 0, '没有路就没有桥');
  const d1 = diff(r0, r), d2 = diff(r, r0);
  eq(d1.bridges.added.map((x) => x.key), [b.key]); eq(d2.bridges.removed.map((x) => x.key), [b.key]);
  ok(!isEmptyDiff(d1) && !isEmptyDiff(d2) && isEmptyDiff(diff(r, R(box(creek(), [])))), '空 diff 也认桥');
  // 链接只存底层：evaluate 不改 base.grid；编码往返逐字节
  const before = Array.from(g);
  evaluate(box(g, [])); eq(Array.from(g), before, 'evaluate 不改底层');
  const code = encodeBox3({ grid: g, props: [], speed: 1 });
  const back = decodeBox3(code);
  ok(back.ok, '能解'); eq(encodeBox3({ grid: back.box.grid, props: [], speed: 1 }), code, '往返逐字节');
});
test('xB 小桥：路刷宽一点仍是同一座（kept，不重新首演）；斜着过河架斜桥', () => {
  const a = R(box(creek(0.3, 0.3), [])), b = R(box(creek(0.3, 0.45), []));
  eq(BR(b).length, 1);
  const d = diff(a, b);
  eq(d.bridges.added.length, 0, '没有新增'); eq(d.bridges.removed.length, 0, '没有删除'); eq(d.bridges.kept.length, 1);
  // 斜路（45°）横穿竖溪
  const g = seg(seg(makeGrid(), 0, -2, 4, 2, 0.35, 'path'), 2, -6.9, 2, 6.9, 0.3, 'water');
  const r = R(box(g, []));
  eq(BR(r).length, 1, '斜桥一座');
  const s = BR(r)[0], dx = s.bx - s.ax, dz = s.bz - s.az;
  ok(Math.abs(Math.abs(dx) - Math.abs(dz)) < 0.05 * s.len, `斜 45°：d = (${dx.toFixed(3)}, ${dz.toFixed(3)})`);
  eq(s.kind, 'bridge');
  note(`直桥 len ${a.bridges[0].len}、跨 ${a.bridges[0].span} 格；斜桥 len ${s.len}、跨 ${s.span} 格`);
});
test('xB 小桥：太宽 → 踏石 → 不架；结冰桥还在（frozen）；不算过河的几种不架', () => {
  eq(BR(R(box(creek(0.9), [])))[0]?.kind, 'stones', '6 格宽：踏石');
  eq(BR(R(box(creek(1.35), []))).length, 0, '9 格宽：不架');
  // 结冰：雪人站在路上、挨着溪（x = 2.85 = 第 0 拍 rq 95）
  const g = creek(), r = R(box(g, [{ id: 1, kind: 'snowman', step: 0, rq: 95 }]));
  ok(st(r, 1).includes('freezing'), '雪人冻了溪');
  eq(BR(r).length, 1, '冻了桥还在'); ok(BR(r)[0].frozen, 'frozen');
  const d = diff(R(box(g, [])), r);
  ok(d.bridges.kept.length === 1 && d.bridges.kept[0].changed && !d.bridges.added.length, '冻上 = 同一座桥变了');
  // 沿岸两条平行的路（不过河）
  const par = seg(seg(creek(0.3, 0.3, 2, 0, { path: false }), 1.55, -5, 1.55, 5, 0.15, 'path'), 2.45, -5, 2.45, 5, 0.15, 'path');
  eq(BR(R(box(par, []))).length, 0, '平行路不架');
  // 路绕池一圈（环路），池里没有流出去的水
  const ring = disc(disc(makeGrid(), -3, -2, 1.3, 'path'), -3, -2, 0.7, 'water');
  eq(BR(R(box(ring, []))).length, 0, '环路不架');
  // 路走到溪边就断了（只有一岸）
  eq(BR(R(box(creek(0.3, 0.3, 2, 0, { x1: 1.6 }), []))).length, 0, '只有一岸不架');
  // 溪头伸进一片路里（路绕过溪头）
  const notch = seg(disc(makeGrid(), 2, 0, 1.4, 'path'), 2, 0.2, 2, 6.9, 0.3, 'water');
  eq(BR(R(box(notch, []))).length, 0, '溪头咬进路面不架');
  // 两岸一高一低（东岸的路在台地上）
  const hl = creek();
  for (let n = 0; n < CELLS; n++) if (hl[n] !== OUT && cxz(n)[0] > 2.3 && hl[n] === sym(KI.path, LV.flat)) hl[n] = sym(KI.path, LV.terrace);
  eq(BR(R(box(hl, []))).length, 0, '台地对平地不架');
  const both = creek();
  for (let n = 0; n < CELLS; n++) if (both[n] === sym(KI.path, LV.flat)) both[n] = sym(KI.path, LV.terrace);
  ok(BR(R(box(both, [])))[0]?.terrace, '两岸都在台地：架，terrace = true');
});
test('xB 小桥：确定性（打乱立件顺序、带路和溪的随机盒）', () => {
  const rnd = rng(99);
  let nb = 0;
  for (let k = 0; k < 200; k++) {
    const g = seg(makeGrid(), -5 + rnd() * 10, -5 + rnd() * 10, -5 + rnd() * 10, -5 + rnd() * 10, 0.2 + rnd() * 0.4, 'path');
    seg(seg(g, -4 + rnd() * 8, -5 + rnd() * 10, -4 + rnd() * 8, -5 + rnd() * 10, 0.3, 'path'), -3 + rnd() * 6, -6.9, -3 + rnd() * 6, 6.9, 0.15 + rnd() * 1.1, 'water');
    const props = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, kind: PROP_KINDS[(rnd() * 8) | 0], step: (rnd() * 32) | 0, rq: 30 + ((rnd() * 190) | 0) }));
    const A = R(box(g, props)), a = JSON.stringify(A.bridges), b = JSON.stringify(R(box(Uint8Array.from(g), shuffle(props, rnd))).bridges);
    eq(a, b, `第 ${k} 盒`);
    nb += A.bridges.length;
  }
  note(`200 盒共 ${nb} 座桥 / 踏石，打乱顺序逐字相同`);
});
test('xB 雪人对望 N19：挨着的两个配一对；三个取最近的一对；炉边的不对望', () => {
  const S = (id, rq, step = 8) => ({ id, kind: 'snowman', step, rq });
  const r = R(box(makeGrid(), [S(1, 100), S(2, 140)]));
  ok(has(r, 'N19:1') && st(r, 1).includes('gaze') && st(r, 2).includes('gaze'), '对望');
  eq([r.propStates[1].partner.gaze, r.propStates[2].partner.gaze], [2, 1], '互指');
  eq(rx(r, 'N19:1').cause, [2]);
  ok(!has(R(box(makeGrid(), [S(1, 100), S(2, 165)])), 'N19:1'), '1.95 远：不对望');
  const r3 = R(box(makeGrid(), [S(1, 100), S(2, 140), S(3, 175)]));
  ok(has(r3, 'N19:2') && !st(r3, 1).includes('gaze') && r3.propStates[2].partner.gaze === 3, '三个：2–3 更近，1 落单');
  const rh = R(box(makeGrid(), [S(1, 100), S(2, 140), { id: 3, kind: 'lamp', step: 8, rq: 60 }]));
  ok(st(rh, 1).includes('hearth') && !st(rh, 1).includes('gaze') && !st(rh, 2).includes('gaze'), '1 在炉边看灯：不对望');
  eq(JSON.stringify(R(box(makeGrid(), [S(2, 140), S(1, 100)]))), JSON.stringify(r), '输入顺序无关');
});
test('xB 小住客 N20 / N21：挨着灯就睡（优先）；没灯挨着雪人就看；都没有就什么都不做', () => {
  const F = { id: 1, kind: 'guest', step: 16, rq: 100 }, L = { id: 2, kind: 'lamp', step: 16, rq: 140 }, S = { id: 3, kind: 'snowman', step: 16, rq: 70 };
  const a = R(box(makeGrid(), [F, L, S]));
  ok(has(a, 'N20:1') && !has(a, 'N21:1') && st(a, 1).includes('doze') && a.propStates[1].partner.doze === 2, '灯 + 雪人：睡');
  eq(rx(a, 'N20:1').cause, [2]);
  const b = R(box(makeGrid(), [F, S]));
  ok(has(b, 'N21:1') && st(b, 1).includes('watch') && b.propStates[1].partner.watch === 3, '只有雪人：看');
  eq(st(R(box(makeGrid(), [F])), 1), [], '一个人：没有状态');
  ok(!st(a, 2).includes('doze') && !st(b, 3).includes('watch'), '灯、雪人自己不带');
  // 小住客照旧不参加别的反应（台地不回声、不当礼物邻居）
  const d = R(box(disc(makeGrid(), -3, 0, 1, 'snow', 'terrace'), [F, { id: 4, kind: 'gift', step: 16, rq: 120 }]));
  ok(!has(d, 'N18:1') && d.gifts[0].from.prop !== 1, '小住客不回声、不当礼物邻居');
});
test('xB：老快照除了新增的 N19–N21 一字不差（旧链接的反应不变）', () => {
  const old = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures/snapshots.json'), 'utf8'));
  const XR = /^N(19|20|21):/;
  let added = 0;
  for (const [k, f] of Object.entries(SCENES)) {
    const now = summary(f());
    added += now.reactions.filter((x) => XR.test(x)).length;
    now.reactions = now.reactions.filter((x) => !XR.test(x));
    delete now.bridges;
    eq(now, old[k], `场景「${k}」`);
  }
  note(`${Object.keys(SCENES).length} 个场景与老快照一致；新增 xB 反应 ${added} 条（另：与 f874705 求值器逐字对比的脚本见 X-B.md）`);
});

// ———————————————————————— 10 sampleGround ————————————————————————
test('sampleGround：融水报 water + melt，冰是 ice', () => {
  const g = disc(disc(makeGrid(), 3, 0, 2, 'snow'), -3, 0, 2, 'water', 'terrace');
  const r = evaluate(box(g, [{ id: 1, kind: 'lamp', step: 0, rq: 100 }, { id: 2, kind: 'snowman', step: 16, rq: 100 }]));
  const s = sampleGround(r);
  eq(s(3, 0), { type: 'water', terrace: false, melt: true });
  eq(s(-3, 0), { type: 'ice', terrace: true, melt: false });
  eq(s(3, 1.9).type, 'snow'); eq(s(20, 0).type, 'none');
});

// ———————————————————————— 10b 扩展线 A：不改别的规则、链接往返 ————————————————————————
test('灯串 / 小鸟不改任何别的结果：300 个随机盒随手加挂件，派生层、反应、奇观、差一点、礼物、原有立件的状态逐字相同', () => {
  const rnd = rng(1202);
  let hung = 0, strung = 0;
  const strip = (r) => {
    const ps = {};
    for (const [id, p] of Object.entries(r.propStates)) {
      if (p.kind === 'lights' || p.kind === 'bird') continue;
      const partner = { ...p.partner }; delete partner.string;
      ps[id] = { ...p, states: p.states.filter((s) => s !== 'strung'), partner };
    }
    return JSON.stringify([Array.from(r.derived), Array.from(r.warm), r.reactions, r.wonders, r.top, r.near, r.gifts, r.bridges || null, ps]);
  };
  for (let s = 1; s <= 300; s++) {
    const b0 = randomBox(s + 5000);
    const props = b0.props.filter((p) => p.kind !== 'lights' && p.kind !== 'bird');
    const used = new Set(props.map((p) => p.id));
    const extra = [];
    for (let k = 0; k < 6 && props.length + extra.length < MAX_PROPS; k++) {
      let id; do id = 600 + ((rnd() * 400) | 0); while (used.has(id)); used.add(id);
      const host = props.length && rnd() < 0.7 ? props[(rnd() * props.length) | 0] : null;   // 七成落在某件立件的坐标上
      extra.push({ id, kind: rnd() < 0.5 ? 'lights' : 'bird', step: host ? host.step : (rnd() * 32) | 0, rq: host ? host.rq : (rnd() * 230) | 0, yaw: 0 });
    }
    const a = R(box(b0.grid, props)), b = R(box(b0.grid, [...props, ...extra]));
    if (strip(a) !== strip(b)) throw new Error(`盒 ${s}: 加了灯串 / 小鸟后别的结果变了`);
    hung += extra.filter((p) => b.propStates[p.id].states.includes('hung')).length;
    strung += Object.values(b.propStates).filter((p) => p.states.includes('strung')).length;
  }
  note(`300 盒全部不变；其中挂上 ${hung} 件、缠了灯串的树 ${strung} 棵`);
});
test('链接：旧盒子逐字节不变；灯串（种类号 8）、小鸟（9）往返，挂上保持', () => {
  for (const [name, c] of fixtureCodes) {
    const d = decodeBox3(c);
    ok(d.ok, name);
    eq(encodeBox3({ grid: d.box.grid, props: d.box.props, speed: d.box.speed, ...(d.box.look ? { look: d.box.look } : {}), ...(d.box.letter ? { letter: d.box.letter } : {}) }), c, `${name} 再编码逐字节相同`);
  }
  eq([PROP_KINDS.indexOf('lights'), PROP_KINDS.indexOf('bird')], [8, 9], '种类号');
  const g = eveGrid();
  const props = [['tree', 5, 100], ['lights', 5, 100], ['bird', 5, 100], ['lamp', 12, 80], ['bird', 12, 80], ['snowman', 20, 120], ['bird', 20, 120], ['lights', 26, 60]]
    .map(([kind, step, rq]) => ({ kind, step, rq, r: rq * 0.03, yaw: 1.2 }));
  const code = encodeBox3({ grid: g, props, speed: 1 });
  const d = decodeBox3(code);
  ok(d.ok, '能解');
  eq(d.box.props.map((p) => [p.kind, p.step, p.rq]), props.map((p) => [p.kind, p.step, p.rq]), '种类、拍、半径往返');
  eq(encodeBox3({ grid: d.box.grid, props: d.box.props, speed: d.box.speed }), code, '再编码逐字节相同');
  const r = R(box(d.box.grid, d.box.props.map((p, i) => ({ id: i + 1, kind: p.kind, step: p.step, rq: p.rq }))));
  ok(hungOn(r, 2, 1) && hungOn(r, 3, 1) && hungOn(r, 5, 4) && hungOn(r, 7, 6) && !st(r, 8).length, '解出来：灯串缠松、小鸟落松 / 灯 / 雪人；没树的灯串在地上');
  ok(st(r, 1).includes('strung'), '树 strung');
  note(`${fixtureCodes.length} 个旧盒子逐字节相同；新盒子 ${code.length} 字符`);
});

// ———————————————————————— 11 性能 ————————————————————————
test(`性能：36 件一次求值（目标 < 2 ms；约定上限 ${BUDGET.evaluateMs} ms）`, () => {
  const demo = fromCode(fixtures.demo).grid;
  const mixes = {
    '混摆': randomBox(4242, 36),
    '36 盏灯在雪上': box(makeGrid('snow'), Array.from({ length: 36 }, (_, i) => ({ id: i + 1, kind: 'lamp', step: i % 32, rq: 40 + ((i * 37) % 180) }))),
    '36 个雪人在水上': box(makeGrid('water'), Array.from({ length: 36 }, (_, i) => ({ id: i + 1, kind: 'snowman', step: i % 32, rq: 40 + ((i * 37) % 180) }))),
    '36 件光链（灯+松）': box(makeGrid(), Array.from({ length: 36 }, (_, i) => ({ id: i + 1, kind: i % 6 ? 'tree' : 'lamp', step: (i * 2) % 32, rq: 60 + (i % 3) * 40 }))),
    '示范地面 + 36 件随机': box(demo, randomBox(77, 36).props),
  };
  const out = [];
  for (const [name, b] of Object.entries(mixes)) {
    for (let k = 0; k < 50; k++) evaluate(b);   // 预热
    const ts = [];
    for (let k = 0; k < 400; k++) { const t0 = performance.now(); evaluate(b); ts.push(performance.now() - t0); }
    ts.sort((a, c) => a - c);
    const med = ts[200], p99 = ts[396];
    out.push(`${name} 中位 ${med.toFixed(3)} ms / p99 ${p99.toFixed(3)} ms`);
    ok(med < 2, `${name} 中位 ${med.toFixed(3)} ms`);
  }
  for (const s of out) note(s);
  const b = randomBox(4242, 36), r = evaluate(b);
  const t0 = performance.now(); for (let k = 0; k < 100; k++) diff(r, r); note(`diff 一次 ${((performance.now() - t0) / 100).toFixed(3)} ms`);
});

// ———————————————————————— 输出 ————————————————————————
let fail = 0;
for (const r of results) {
  if (!r.ok) fail++;
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`);
  for (const n of r.notes) console.log(`      ${n}`);
}
console.log(`\n${results.length - fail}/${results.length} 通过`);
process.exit(fail ? 1 : 0);
