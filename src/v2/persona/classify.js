// 八音盒人格（「这只盒子像你」）v2：特征抽取 + 16 型判定 + 离线解读。设计见 docs/人格16型设计.html（取代 docs/八音盒人格设计.html 的 32 型）。
//
// 纯函数，不依赖 three / DOM / 网络 / 模型；node 和浏览器结果逐字相同。
//   - 输入只有「链接里的盒子」（粗网格 + 立件）和求值器的结果；参照盒 = 玩家起步的那只（现成盒 / 空景，壳记在本机，不进链接）。
//   - 不读立件 id、不读信、不读外观和速度；不用 Math.random / Date / 三角函数（位置查 react/geom.js 的表）。
//   - 分数都先取整再和门槛比，比较只发生在整数上。
//   - 四条轴：温度 T（暖 W / 冷 C）、聚散 G（聚 G / 散 D）、章法 O（序 O / 兴 I）、步履 X（寻 X / 守 K）。疏密降为形容词（满 / 简），不进代号。
//   - 门槛是冻结值（PERSONA_VERSION = 2，lab/review/round13-人格16型/calibrate16.mjs 定的）。重新校准 = 改版本号。
//   - 人格只给做盒子的人看，不进链接（12-05 用户），所以改版本号不影响任何已经送出的礼物。
//
//   const { features, cls } = personaOf(box, ref);   // ref = 起步盒（decodeBox3 的 box），不给 = 示范盒
//   const type = typeOf(types, cls.code);            // types = types.json 的 types 数组
//   const text = fallbackReading(type, features, cls);
import { CELLS, OUT, GT, PROP_KINDS, STEPS, R2 } from '../contract.js';
import { PX, PZ, BAND, RQ_N } from '../react/geom.js';
import { evaluate } from '../react/index.js';
import { decodeBox3 } from '../data/codec3.js';
import { DETAILS, detailText, countWord, KIND_ZH } from './details.js';

export const PERSONA_VERSION = 2;

/**
 * 默认参照盒 = 示范盒（2026-12-02 从真页面 paintDemo() 取的链接）。只用来量「离起点多远」。
 * v2：壳知道玩家从哪只现成盒 / 空景起步时，传那只进来（personaOf 的第二个参数）；不知道（老存盘）才用这只。
 */
export const DEMO_REF_CODE = 'A04CAuCQVyMiRQjNFFFNyMVRSiaiFF64QIuZxnRBOsUQOLjD9FEH7m2XYi6aZxJ7M2o6nHU_SHlKiJSsa0fsLeqMWSElD2qJGPE1AFQ-tpWKy6heDkDGvEFJdyoYRGCh7lWivijYQrMVa63YhAUv5pl6v4WS1Dfj95hyZRTEK_E8L7C41SbwmjUGUoN1aj8enjDJUdae46YxTdnwNl2mpBHFUtdMxKF-4_eP1JtwbYNO6qZTJFbYvO-FneaygW9msxFAEYaoNgEVPULahazuI4vkpgOcQ5o1Y2ddHGgzITFRjz2C50tn8c4rZw';

/**
 * 四条轴。每条一个整数分 score，「score ≥ 门槛」取第一极（a），否则第二极（b）；正好等于门槛算第一极。
 * span = 分数离门槛多远算「明显偏」（给转发服务的 lean 用）。
 * 聚散的门槛按件数分档（Clark–Evans 在有边界的小岛上有边缘效应：点越多指数越偏高），见 gAt()。
 */
export const DIMS = Object.freeze([
  Object.freeze({ id: 'temp',  name: '温度', score: 'T', at: 8, span: 35,  a: { key: 'W', zh: '暖', word: '炉火' }, b: { key: 'C', zh: '冷', word: '清雪' } }),
  Object.freeze({ id: 'near',  name: '聚散', score: 'G', at: null, span: 25, a: { key: 'G', zh: '聚', word: '相依' }, b: { key: 'D', zh: '散', word: '各自' } }),
  Object.freeze({ id: 'order', name: '章法', score: 'O', at: 24, span: 13, a: { key: 'O', zh: '序', word: '工整' }, b: { key: 'I', zh: '兴', word: '随兴' } }),
  Object.freeze({ id: 'seek',  name: '步履', score: 'X', at: 58, span: 27, a: { key: 'X', zh: '寻', word: '远行' }, b: { key: 'K', zh: '守', word: '守候' } }),
]);
/** 聚散门槛：件数 0–8 / 9–14 / 15–20 / 21–36 → G ≥ 15 / 7 / −1 / −6 为聚 */
const G_BK = [[8, 15], [14, 7], [20, -1], [Infinity, -6]];
export const gAt = (n) => G_BK.find(([hi]) => n <= hi)[1];
/** 疏密后缀：独立立件 ≥ 17 件 → 满（F），否则 简（S）。只当形容词，不进代号 */
export const SUFFIX = Object.freeze({ at: 17, F: { key: 'F', zh: '满', word: '满满当当' }, S: { key: 'S', zh: '简', word: '清清爽爽' } });
/** 独立立件少于这么多件，不出卡（证据太少不下结论：12-06 定，提示「再摆两三样东西」） */
export const MIN_SOLO = 3;

/** 少于这么多改动，不出人格卡（起步盒原样、空盒：每个人都一样，谈不上「像你」） */
export const MIN_CHANGE = 60;        // 千分数：离起步盒的距离 ≥ 6%（大约 = 动了两件立件，或重刷了一成多的地面）
export const ISLAND_AREA = 136.85;   // π × 6.6²，聚散指数里的岛面积（常数，只影响刻度）
const PAIR_RQ = 24;                  // 「差不多同一圈」：半径差 ≤ 24 档（0.72，约一个音高带）
const REPEAT_LAGS = [2, 4, 8, 16];
const BASE_LAGS = [3, 5, 7, 11, 13];
/** GAP_CV[m]：32 拍里随手占 m 拍时，拍距的变异系数（标准差 ÷ 平均）。P(拍距 = g) = C(31 − g, m − 2) / C(31, m − 1) */
const GAP_CV = (() => {
  const C = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return Math.round(r); };
  const t = [0, 0];
  for (let m = 2; m <= STEPS; m++) {
    const all = C(STEPS - 1, m - 1), mu = STEPS / m;
    let e2 = 0;
    for (let g = 1; g <= STEPS - m + 1; g++) e2 += (g * g * C(STEPS - 1 - g, m - 2)) / all;
    t.push(Math.sqrt(Math.max(0, e2 - mu * mu)) / mu);
  }
  return t;
})();

const KI = Object.fromEntries(PROP_KINDS.filter((k) => k !== 'squirrel' && k !== 'cottage' && k !== 'plum')   // [scene·r2] 主题大件同小松鼠
  .map((k, i) => [k, i]));   // [fb·12-06] 小松鼠不进人格（baseOf 按 KI 滤掉）
const iround = (v) => Math.round(v);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

let REF = null;
/** 参照盒（懒解码一次）：{ grid, props:[{kind,step,rq}] } */
export function demoRef() {
  if (!REF) {
    const d = decodeBox3(DEMO_REF_CODE);
    if (!d.ok) throw new Error('persona: 参照盒解码失败');
    REF = { grid: d.box.grid, props: d.box.props.map((p) => ({ kind: p.kind, step: p.step, rq: p.rq })) };
  }
  return REF;
}

/** 盒子（decodeBox3 的 box，或 { grid, props:[{kind,step,rq|r}] }）→ 求值器要的 base。id 按规范序重排，与原 id 无关 */
export function baseOf(box) {
  const props = (box.props || []).map((p) => ({
    kind: p.kind,
    step: ((iround(p.step) % STEPS) + STEPS) % STEPS,
    rq: clamp(Number.isInteger(p.rq) ? p.rq : iround((p.r || 0) / 0.03), 0, RQ_N - 1),
  })).filter((p) => KI[p.kind] !== undefined);
  props.sort((a, b) => a.step - b.step || a.rq - b.rq || KI[a.kind] - KI[b.kind]);
  return { grid: box.grid, props: props.map((p, i) => ({ id: i + 1, kind: p.kind, step: p.step, rq: p.rq, yaw: 0 })) };
}

/**
 * 特征：全部是整数 / 字符串 / 布尔，可以直接 JSON.stringify（同一只盒子逐字相同）。
 * @param base   { grid, props:[{id,kind,step,rq}] }
 * @param result evaluate(base)
 * @param ref    参照盒，默认示范盒
 */
export function extractFeatures(base, result, ref = demoRef()) {
  const grid = base.grid;
  // —— 地面（有效地面：融水、冰算进去）+ 高度级（底层） ——
  const ground = Object.fromEntries(GT.map((g) => [g, 0]));
  let inside = 0, terrace = 0, dig = 0, gridDiff = 0;
  for (let n = 0; n < CELLS; n++) {
    const s = grid[n];
    if (s === OUT) continue;
    inside++;
    ground[GT[result.ground[n]]]++;
    const lv = s % 3;
    if (lv === 1) terrace++; else if (lv === 2) dig++;
    if (ref.grid[n] !== s) gridDiff++;
  }
  const pm = (v) => (inside ? iround((v * 1000) / inside) : 0);   // 千分数
  const share = { grass: pm(ground.grass), flower: pm(ground.flower), snow: pm(ground.snow), water: pm(ground.water + ground.melt), ice: pm(ground.ice),
    path: pm(ground.path), none: pm(ground.none), melt: pm(ground.melt), terrace: pm(terrace), dig: pm(dig) };

  // —— 立件（规范序，不看 id） ——
  const P = base.props.map((p) => {
    const ps = result.propStates[p.id] || {};
    const st = ps.states || [];
    return { kind: p.kind, k: KI[p.kind] ?? 99, step: p.step, rq: p.rq, band: BAND[p.rq], x: PX[p.step * RQ_N + p.rq], z: PZ[p.step * RQ_N + p.rq],
      st, light: ps.light || null, hung: st.includes('hung') };
  }).sort((a, b) => a.step - b.step || a.rq - b.rq || a.k - b.k);
  const count = Object.fromEntries(PROP_KINDS.filter((k) => KI[k] !== undefined).map((k) => [k, 0]));   // [fb·12-06] 不带小松鼠（人格的输入和以前逐字一样，转发服务、缓存都不受影响）
  for (const p of P) if (count[p.kind] !== undefined) count[p.kind]++;
  const n = P.length;
  const kinds = PROP_KINDS.filter((k) => count[k] > 0).length;
  const hasSt = (p, s) => p.st.includes(s);
  const cnt = (f) => P.reduce((a, p) => a + (f(p) ? 1 : 0), 0);
  const reactive = cnt((p) => p.st.length > 0);   // 身上带着至少一种状态的立件（和别的东西、和地面发生了点什么）
  const states = {
    hung: cnt((p) => p.hung), hungStar: cnt((p) => p.hung && p.kind === 'star'), strung: cnt((p) => p.hung && p.kind === 'lights'), perched: cnt((p) => p.hung && p.kind === 'bird'),
    gaze: cnt((p) => hasSt(p, 'gaze')), doze: cnt((p) => hasSt(p, 'doze')), watch: cnt((p) => hasSt(p, 'watch')), litWarm: cnt((p) => hasSt(p, 'lit') && p.light === 'warm'), litCold: cnt((p) => hasSt(p, 'lit') && p.light === 'cold'),
    frost: cnt((p) => hasSt(p, 'frost')), grown: cnt((p) => hasSt(p, 'grown')), hearth: cnt((p) => hasSt(p, 'hearth')),
    echo: cnt((p) => hasSt(p, 'echo')), reflect: cnt((p) => hasSt(p, 'reflect')), warmth: cnt((p) => hasSt(p, 'warmth')),
  };

  // —— 独立的立件：挂在别的东西上的（树顶的星、灯串、落在枝头的小鸟）并进宿主，不单算。疏密、拍距、旋律、图案都按它算 ——
  const S = P.filter((p) => !p.hung);
  const solo = S.length;
  const stepSet = [...new Set(S.map((p) => p.step))].sort((a, b) => a - b);
  const gaps = stepSet.map((s, i) => (stepSet[(i + 1) % stepSet.length] - s + STEPS) % STEPS || STEPS);
  const longestRest = stepSet.length ? Math.max(...gaps) - 1 : STEPS;     // 最长的一段空拍
  // 拍距匀整 0..1000：拍距的离散程度（标准差 ÷ 平均）和「同样多的拍随手撒在 32 拍上」比，匀出多少。0 = 和随手撒一样或更挤，1000 = 完全等距
  let even = 0;
  if (stepSet.length >= 3 && GAP_CV[stepSet.length] > 0) {
    const mean = STEPS / gaps.length;
    const sd = Math.sqrt(gaps.reduce((a, g) => a + (g - mean) * (g - mean), 0) / gaps.length);
    even = iround(1000 * clamp(1 - sd / mean / GAP_CV[stepSet.length], 0, 1));
  }
  let smooth = 0;                                                          // 旋律走得顺 0..1000（相邻两件音高带差得少）
  if (solo >= 3) {
    let leap = 0;
    for (let i = 0; i < solo; i++) leap += Math.abs(S[i].band - S[(i + 1) % solo].band);
    smooth = iround(1000 * clamp(1 - leap / solo / 4, 0, 1));
  }
  // 图案：同种、差不多同一圈的东西，隔固定拍数再来一次（2 / 4 / 8 / 16 拍），或者隔着某条轴成对
  let pattern = 0;
  if (solo >= 3) {
    const twin = (p, step) => S.some((q) => q !== p && q.kind === p.kind && q.step === step && Math.abs(q.rq - p.rq) <= PAIR_RQ);
    // 重复：隔 2 / 4 / 8 / 16 拍有个「孪生」的比例，取最好的一种，减去隔 3 / 5 / 7 / 11 / 13 拍时的平均（碰巧的底数）
    const lagShare = (L) => { let m = 0; for (const p of S) if (twin(p, (p.step + L) % STEPS)) m++; return m / solo; };
    let rep = 0, base = 0;
    for (const L of REPEAT_LAGS) rep = Math.max(rep, lagShare(L));
    for (const L of BASE_LAGS) base += lagShare(L) / BASE_LAGS.length;
    // 对称：隔着 32 条轴里最好的一条成对的比例，减去 32 条轴的平均
    let mir = 0, mirMean = 0;
    for (let a = 0; a < STEPS; a++) {
      let m = 0;
      for (const p of S) { const t = (a - p.step + STEPS) % STEPS; if (t !== p.step && twin(p, t)) m++; }
      mir = Math.max(mir, m / solo); mirMean += m / solo / STEPS;
    }
    pattern = iround(1000 * clamp(Math.max(rep - base, mir - mirMean), 0, 1));
  }
  const bandSum = S.reduce((a, p) => a + p.band, 0);
  const register = solo ? iround((bandSum * 10) / solo) : 35;      // 平均音高带 ×10（0 = 最外最低 … 70 = 最里最高）

  // —— 聚散：最近邻指数（Clark–Evans）。挂在树顶的星并进树，同一处的只算一处 ——
  const sites = [];
  for (const p of P) { if (p.hung) continue; if (!sites.some((q) => q.step === p.step && q.rq === p.rq)) sites.push(p); }
  let nnIndex = 200, pairs = 0;                                           // 少于 3 处：按「散」算
  if (sites.length >= 3) {
    let sum = 0;
    for (const p of sites) {
      let bd = Infinity;
      for (const q of sites) { if (q === p) continue; const dx = p.x - q.x, dz = p.z - q.z, d = dx * dx + dz * dz; if (d < bd) bd = d; }
      sum += Math.sqrt(bd);
    }
    nnIndex = iround((100 * (sum / sites.length)) / (0.5 * Math.sqrt(ISLAND_AREA / sites.length)));
  }
  for (let i = 0; i < sites.length; i++) for (let j = i + 1; j < sites.length; j++) {
    const dx = sites[i].x - sites[j].x, dz = sites[i].z - sites[j].z;
    if (dx * dx + dz * dz <= R2.ADJ) pairs++;
  }

  // —— 反应、奇观 ——
  const rids = [...new Set(result.reactions.map((r) => r.rid))].sort();
  const wids = [...new Set(result.wonders.map((w) => w.wid))].sort();
  const festiveVariants = [...new Set(result.wonders.filter((w) => w.wid !== 'aurora' && w.variant).map((w) => w.variant))].sort();
  const bridges = (result.bridges || []).length;   // 小路跨过水面自己长出来的桥、踏石
  const giftContents = [...new Set((result.gifts || []).map((g) => g.content))].sort();
  const nearKeys = [...new Set(result.near.filter((x) => x.wid).map((x) => x.wid))].sort();   // 差一点的奇观

  // —— 离示范盒多远 ——
  const key = (p) => `${p.kind}:${p.step}:${p.rq}`;
  const bag = new Map();
  for (const p of ref.props) bag.set(key(p), (bag.get(key(p)) || 0) + 1);
  let kept = 0;
  for (const p of P) { const k = key(p), c = bag.get(k) || 0; if (c > 0) { kept++; bag.set(k, c - 1); } }
  const propChange = Math.max(n, ref.props.length) ? iround(1000 * (1 - kept / Math.max(n, ref.props.length))) : 0;
  const gridChange = pm(gridDiff);
  const change = iround((gridChange + propChange) / 2);

  return {
    v: PERSONA_VERSION, n, solo, kinds, count, share, states, reactive,
    steps: stepSet.length, longestRest, even, smooth, pattern, register,
    sites: sites.length, nnIndex, pairs,
    rids, wids, festiveVariants, giftContents, nearKeys, bridges, iceCells: ground.ice, meltCells: ground.melt,
    keptFromDemo: kept, gridChange, propChange, change,
  };
}

/** 五个整数分（公式即判定条件，文档 §2 逐条照抄） */
export function scoresOf(f) {
  // 温度 T：地面的暖冷（草花对雪冰）占六成，立件的暖冷（小灯、灯串、被暖光点亮的植物 对 雪人、星星、被冷光点亮或挂霜的植物）占四成
  const wg = f.share.grass + f.share.flower, cg = f.share.snow + f.share.ice;
  const gT = wg + cg >= 50 ? (100 * (wg - cg)) / (wg + cg) : 0;
  const wp = f.count.lamp + (f.count.lights || 0) + f.states.litWarm, cp = f.count.snowman + f.count.star + f.states.litCold + f.states.frost;
  const pT = (100 * (wp - cp)) / (wp + cp + 2);
  const T = iround(0.6 * gT + 0.4 * pT);
  // 疏密 D：独立立件的件数（挂在别的东西上的不单算）
  const D = f.solo;
  // 聚散 G：100 − 最近邻指数（越大越聚）。指数 100 = 和随手撒开一样；< 100 更挨着，> 100 更匀开
  const G = 100 - f.nnIndex;
  // 章法 O：拍距匀整 40% + 旋律走得顺 25% + 重复 / 对称的图案 35%
  const O = iround((0.4 * f.even + 0.25 * f.smooth + 0.35 * f.pattern) / 10);
  // 步履 X：带着反应状态的立件占比 ×60 + 奇观种类 ×15 + 地面离示范盒的距离 ×20
  const X = iround((f.n ? (60 * f.reactive) / f.n : 0) + 15 * f.wids.length + (20 * f.gridChange) / 1000);
  return { T, D, G, O, X };
}

/** 四个家族 = 温度 × 步履（代号第 1、4 个字母） */
export const FAMILIES = Object.freeze({
  WK: Object.freeze({ id: 'hearth', name: '炉火系', zh: '暖·守', color: '#E09A3A' }),
  WX: Object.freeze({ id: 'fire',   name: '烟火系', zh: '暖·寻', color: '#C8456A' }),
  CK: Object.freeze({ id: 'cedar',  name: '雪松系', zh: '冷·守', color: '#2E7F8A' }),
  CX: Object.freeze({ id: 'aurora', name: '极光系', zh: '冷·寻', color: '#7457C4' }),
});
export const familyOf = (code) => FAMILIES[code[0] + code[3]];
/** 最合拍：聚散、步履相同，温度、章法相反（8 对，彼此互为最合拍） */
export const matchOf = (code) => (code[0] === 'W' ? 'C' : 'W') + code[1] + (code[2] === 'O' ? 'I' : 'O') + code[3];

/**
 * 判定。返回 { v, code（四个字母）, zh（四个字）, index（0..15，第 k 条轴取第二极则该位为 1，温度是最高位）, bits（四轴 + 疏密后缀，共 5 位）,
 *   suffix（'F' 满 / 'S' 简）, scores, at（四条轴实际用的门槛）, eligible, why（不够格的原因：'still' 没怎么动 / 'few' 独立立件太少 / null） }
 */
export function classify(f) {
  const scores = scoresOf(f);
  const at = DIMS.map((d) => (d.at === null ? gAt(f.n) : d.at));
  const bits = [];
  let code = '', zh = '', index = 0;
  DIMS.forEach((d, k) => {
    const first = scores[d.score] >= at[k];
    bits.push(first ? 0 : 1);
    index = index * 2 + (first ? 0 : 1);
    code += first ? d.a.key : d.b.key;
    zh += first ? d.a.zh : d.b.zh;
  });
  const suffix = f.solo >= SUFFIX.at ? 'F' : 'S';
  bits.push(suffix === 'F' ? 0 : 1);
  const moved = f.change >= MIN_CHANGE && (f.n > 0 || f.share.none < 1000);
  const few = f.solo < MIN_SOLO;
  return { v: PERSONA_VERSION, code, zh, index, bits, suffix, scores, at, eligible: moved && !few, why: !moved ? 'still' : few ? 'few' : null };
}

/** decodeBox3 的 box → 参照盒形状 { grid, props:[{kind,step,rq}] }；没有 = 示范盒 */
export function refOf(box) {
  if (!box || !box.grid) return demoRef();
  return { grid: box.grid, props: baseOf(box).props.map((p) => ({ kind: p.kind, step: p.step, rq: p.rq })) };
}

/** 一步到位：盒子 →（相对起步盒 ref）{ base, result, features, cls } */
export function personaOf(box, ref = null) {
  const base = baseOf(box);
  const result = evaluate(base);   // id 按规范序重排过，所以结果一律按这份 base 现算（36 件 < 1 ms）
  const features = extractFeatures(base, result, ref ? refOf(ref) : demoRef());
  return { base, result, features, cls: classify(features) };
}

/** 签名物彩蛋：玩家盒子里正好也有这个角色的签名物 → 卡上插画右下角一枚小标；没有 → null */
const ECHO = {
  WGOK: (f) => f.count.lights > 0 && '你也挂了灯串',
  WGIK: (f) => f.count.guest > 0 && '你也请来了小狐狸',
  WDOK: (f) => f.count.lamp > 0 && '你也点了小灯',
  WDIK: (f) => f.count.lily > 0 && '你也种了铃兰',
  WGOX: (f) => f.wids.includes('festive') && '你也做出了节日树',
  WGIX: (f) => f.count.bird > 0 && '你也请来了小鸟',
  WDOX: (f) => f.count.gift > 0 && '你也放了礼物盒',
  WDIX: (f) => f.meltCells > 0 && '你也化开了雪',
  CGOK: () => false,
  CGIK: (f) => f.count.snowman >= 2 && '你也堆了雪人',
  CDOK: (f) => f.states.frost > 0 && '你的小松也挂了霜',
  CDIK: (f) => f.count.stone > 0 && '你也放了苔石',
  CGOX: (f) => f.bridges > 0 && '你也架起了小桥',
  CGIX: (f) => f.iceCells > 0 && '你也冻出了冰面',
  CDOX: (f) => f.states.hungStar > 0 && '你也把星星挂上了树顶',
  CDIX: (f) => f.wids.includes('aurora') && '你也升起了极光',
};
export const echoOf = (code, f) => (ECHO[code] && ECHO[code](f)) || null;

export const typeOf = (types, code) => types.find((t) => t.code === code) || null;

// ———————————————————————————————— 细节（给离线解读和模型用的「你实际做了什么」） ————————————————————————————————
// 句子、维度、分量都在 details.js（转发服务共用同一张表）；这里只管「什么时候触发」。
export { countWord };
const WONDER_NAME = { eve: '平安夜', aurora: '极光', festive: '节日树' };

/**
 * 细节表：每条 { id, dim（它说的是哪个维度，null = 通用）, pole（0 第一极 / 1 第二极）, w（分量）, text }。
 * 只给「和这只盒子的型不矛盾」的细节；按 w 降序、id 升序排，取前几条。全部由特征确定，不含任何用户输入的文字。
 */
export function detailsOf(f, cls) {
  const out = [];
  const p = { n: f.n, count: f.count, longestRest: f.longestRest, variants: f.festiveVariants };
  const add = (id) => { const d = DETAILS[id]; if (d.dim === null || cls.bits[d.dim] === d.pole) out.push({ ...d, text: detailText(id, p) }); };
  const c = f.count;
  // 奇观、挂星（最「是你做的」）
  if (f.wids.includes('eve')) add('eve');
  else if (f.wids.includes('festive')) add('festive');
  if (f.wids.includes('aurora')) add('aurora');
  if (f.states.hungStar > 0 && !f.wids.includes('eve')) add('hung');
  if (f.states.strung > 0) add('strung');
  if (f.states.perched > 0) add('perched');
  if (f.bridges > 0) add('bridge');
  if (f.states.gaze > 0) add('gaze');
  if (f.states.doze > 0) add('doze');
  // 温度
  if (c.lamp >= 3) add('lamps');
  if (f.states.hearth > 0) add('hearth');
  if (f.meltCells >= 12) add('melt');
  if (f.share.flower >= 40) add('flower');
  if (f.share.snow + f.share.ice >= 500) add('snowland');
  if (c.snowman >= 3) add('snowmen');
  if (f.iceCells >= 12 && !f.wids.includes('aurora')) add('ice');
  if (f.states.frost > 0) add('frost');
  if (c.star >= 3) add('stars');
  // 疏密
  if (f.solo >= 22 && f.steps >= 18) add('many');
  if (f.kinds >= 7) add('variety');
  if (f.longestRest >= 8) add('rest');
  if (f.n > 0 && f.n <= 6) add('few');
  if (f.share.none >= 300) add('bare');
  // 聚散
  if (f.pairs >= 6 && f.sites) add('pairs');
  if (c.guest > 0 && f.pairs >= 1) add('guest');
  if (f.steps >= 12 && f.nnIndex >= 115) add('spread');
  if (f.states.echo > 0) add('echo');
  // 章法
  if (f.pattern >= 400) add('pattern');
  if (f.even >= 650) add('even');
  if (f.smooth >= 650) add('smooth');
  if (f.solo >= 5 && f.even <= 350) add('uneven');
  if (f.solo >= 5 && f.smooth <= 300) add('leap');
  // 步履
  if (f.rids.length >= 7) add('reactions');
  if (f.n >= 4 && f.reactive * 3 >= f.n * 2) add('alive');
  if (f.n >= 4 && f.reactive * 3 <= f.n) add('still');
  if (f.propChange >= 800 && f.gridChange >= 500) add('rebuilt');
  if (f.share.terrace >= 150) add('terrace');
  if (f.keptFromDemo >= 8) add('kept');
  if (f.gridChange <= 80 && f.change >= MIN_CHANGE) add('gentle');
  // 通用（音乐事实）
  if (f.solo >= 3 && f.register >= 45) add('high');
  if (f.solo >= 3 && f.register <= 25) add('low');
  const sn = f.share.snow, gr = f.share.grass + f.share.flower;
  if (sn - gr > 60) add('minor');
  if (gr - sn > 60) add('major');
  // 保底：任何盒子至少有一条
  const top = PROP_KINDS.filter((k) => c[k] > 0).sort((a, b) => c[b] - c[a] || KI[a] - KI[b])[0];
  if (top) add('favorite');
  else add('ground');
  out.sort((a, b) => b.w - a.w || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}

const han = (t) => (t.match(/\p{Script=Han}/gu) || []).length;
/** 卡上「你的盒子露馅了」那一句最多这么多个汉字 */
export const LINE_MAX = 60;

/**
 * 离线解读（没有模型、模型超时或输出不合格时用）：1–2 条这只盒子的细节（合计 ≤ 60 字）+ 角色口吻的默认祝福。同一只盒子逐字相同。
 * 两条细节尽量来自不同维度。
 */
export function fallbackReading(type, f, cls) {
  const ds = detailsOf(f, cls);
  const a = ds[0];
  const b = ds.find((d) => d !== a && d.dim !== a.dim && d.w >= 30 && han(a.text) + han(d.text) <= LINE_MAX) || null;   // 第二条：另一个维度、不是保底句、放得下
  return { line: b ? `${a.text}；${b.text}。` : `${a.text}。`, blessing: type.blessing, details: [a.id, ...(b ? [b.id] : [])] };
}

/**
 * 发给转发服务的结构化输入：只有枚举和整数，没有任何自由文字、没有信、没有称呼。
 * 服务端按同一张细节表把 detail id 还原成句子再交给模型（模型永远看不到客户端传来的文字）。
 */
export function modelInput(f, cls) {
  const lean = DIMS.map((d, k) => { const a = (100 * Math.abs(cls.scores[d.score] - cls.at[k])) / d.span; return a >= 60 ? 2 : a >= 20 ? 1 : 0; });   // 0 居中 / 1 略偏 / 2 明显
  return {
    v: PERSONA_VERSION,
    code: cls.code,
    suffix: cls.suffix,
    lean,
    details: detailsOf(f, cls).slice(0, 6).map((d) => d.id),
    n: f.n, count: { ...f.count }, longestRest: f.longestRest,
    wonders: f.wids, variants: f.festiveVariants, near: f.nearKeys,
    mode: f.share.snow - (f.share.grass + f.share.flower) > 60 ? 'minor' : f.share.grass + f.share.flower - f.share.snow > 60 ? 'major' : 'either',
    register: f.solo < 3 ? 'mid' : f.register >= 45 ? 'high' : f.register <= 25 ? 'low' : 'mid',
  };
}
export { WONDER_NAME, KIND_ZH };

// v2 起人格不进链接（12-05 用户：只给做盒子的人看）。codec3 仍认得老链接里的 PERSONA 扩展位，读到就跳过不用。
