// 谱：把 shell 给的 score（地面采样器 + 立件）算成一张「一圈 32 拍」的演奏计划。纯函数，不碰音频。
// 规则来源：lab/review/round5-线与音/music.md、music2.md、music3.md（用户 11-28 听过 music3 的 C 版并认可）。
// 每次松手都会重算：采样 8 段 × 4 拍 × 24 个半径 = 768 次 sample()，加上立件，耗时远小于 1 ms（不含 sample 本身）。
// M1.5（用户试玩反馈「单调、旋律太少、很快就放完」）：
//   - 立件的小乐句从 1 个音加长到 2–4 个音（最长约 1.5 拍），相邻 / 相近拍的立件把乐句尾音朝下一件的音高走一步，连成一条线；
//   - 一首歌 = 4 圈变奏（同一个摆法，每圈编配不同），plan 里多了 notesAtHi（第 2 圈）、answers（第 3 圈）、
//     sectors[].bass3（第 3 圈下行低音）、resolve（第 4 圈最后一拍回主音）。
// 第六轮「少而深」（2026-11-29，Fable 总评审 Top 10 #1 #2）：
//   - 拧一次放一首：前奏（4 拍）+ 4 圈 + 发条走完的尾声，前奏和尾声用同一句「签名」（plan.bookend，取盒子里第一件立件的乐句）；
//   - 每个盒子都有同一条 4 圈力度 / 编配计划（LAP_PLAN）：第 1 圈轻、第 2 圈起、第 3 圈最满、第 4 圈收；
//   - 低音和垫底回到旋律下面：真低音声部（v2bass，F2–C3 的根音 / 根五 / 下行低音），垫底不再抬八度、只留根五（满时加三音）；
//   - 第 3 圈加「空气」层（八音盒梳齿高两个八度轻轻重一下立件主音），对答换成拇指琴。
// M2（第六轮「反应与奇观」，docs/m2-contract.md §6）：score.react = 求值器的 Result。有它时：
//   - 地面直接读 result.ground / terrace（有效地面：融水算水，冰是新地面 'ice'），按 contract 的格坐标和 32 项角度表采样；
//   - 立件的状态（炉边、点亮、倒影、暖意、滋长、挂霜、融雪、台地回声、拆礼物）全部读 propStates，不再自己按音高带中心量 1.8 / 取台地；
//   - 乐句按状态改写、每件最多一个跟随音（FOLLOW_PRIORITY）、装饰音单列（decor，index.js 的小发声池）；
//   - 新立件：礼物盒（低音咚 + 两下梳齿）、星星（梳齿高音叮叮）、铃兰（唯一的三连音），小住客不出声；
//   - 调式按圈锁存（index.js），这里给出带 3% 回差的「想要的调式」；新增音高一律取「当段和弦 ∩ 五声」。
//   没有 score.react 时（G 还没接求值器的过渡期、旧的测试谱）：照旧自己算炉边和台地，其余状态都没有。
import { GT, COS32, SIN32, GRID, GRID_EXT, CELL, FOLLOW_PRIORITY, FOLLOW_SHIFT_BEATS, MODE_HYSTERESIS, PLANTS, R_Q, R2 } from '../contract.js';

export const STEPS = 32;
export const SEGS = 8;
export const SEG_BEATS = 4;
export const LAP_SECONDS = Object.freeze([16, 12, 9]);
export const R_OUT = 6.6;
export const R_IN = 1.0;
export const GROUND_R = 7.0;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** 约定的音高带：0 = 最外圈最低，7 = 最里圈最高 */
export const bandOf = (r) => clamp(Math.floor(((R_OUT - r) / (R_OUT - R_IN)) * 8), 0, 7);
/** 音高带的中心半径（用来在立件脚下取台地） */
export const bandRadius = (b) => R_OUT - ((b + 0.5) * (R_OUT - R_IN)) / 8;
/** 第 k 拍在岛坐标里的方位角 atan2(z, x) */
export const stepTheta = (k) => (k * 2 * Math.PI) / STEPS;
export const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
export const pc = (m) => ((m % 12) + 12) % 12;

// —— 调式：雪多于草（花算草）时整盒转 A 小调五声。同一组五个音，只换主音与和弦组 ——
export const MODES = Object.freeze({
  major: { tonic: 60, set: [0, 2, 4, 7, 9], chords: { grass: 'I', snow: 'vi', water: 'IV', path: 'V' } },
  minor: { tonic: 57, set: [0, 3, 5, 7, 10], chords: { grass: 'iv', snow: 'i', water: 'VI', path: 'VII' } },
});
/** 音级 → MIDI（音级可越界，按八度延伸） */
export const degMidi = (mode, k) => {
  const M = MODES[mode];
  return M.tonic + M.set[((k % 5) + 5) % 5] + 12 * Math.floor(k / 5);
};
// 和弦音 [根, 五, 三, 色彩]。I 用六和弦（C E G A，全在五声里）；ivb = 借来的小下属 Fm（F C 降A C，不放降E）
export const CH = Object.freeze({
  I: [48, 55, 64, 69], vi: [45, 52, 60, 67], IV: [41, 48, 57, 64], V: [43, 50, 60, 62],
  i: [45, 52, 60, 67], iv: [50, 57, 65, 60], VI: [41, 48, 57, 64], VII: [43, 50, 57, 60],
  ivb: [41, 48, 56, 60],
});
// 地面的伴奏（11-29 用户试听后要求压低：垫底 ×0.5 即 −6 dB，伴奏力度 ×0.8 即 −2 dB）：音色（music3）、力度、长音垫底、伴奏型（两种，奇偶段交替；每段 4 拍；数组 = 同拍几个音）
// pat2 = 第 2 圈的分解和弦伴奏型（仍是单声部，每拍一个音）
export const GROUND_SOUND = Object.freeze({
  grass: { voice: 'bell',       vel: 0.208, pad: 0.015,  pat: [[[0], null, [1], null], [[2], null, [3], null]], pat2: [[[0], [1], [2], [1]], [[0], [2], [3], [2]]] },
  snow:  { voice: 'v2handbell', vel: 0.192, pad: 0.0225, pat: [[[0, 1], null, null, null], [[3], null, null, null]], pat2: [[[0], null, [2], [1]], [[3], null, [2], [1]]] },
  water: { voice: 'v2harp',     vel: 0.176, pad: 0.0175, pat: [[[0], [1], [2], [1]], [[0], [1], [3], [2]]], pat2: [[[0], [2], [1], [3]], [[0], [3], [2], [1]]] },
  path:  { voice: 'v2pizz',     vel: 0.192, pad: 0.0125, pat: [[[0], null, [2], [1]], [[0], null, [3], [1]]], pat2: [[[0], [1], [2], [3]], [[0], [2], [1], [2]]] },
  // M2 · N2 结冰：冰段伴奏换玻璃，高一个八度，每 2 拍一个音（第 1、3 拍），避开雪人起音前后各半拍；段末一声高两个八度的泛音（装饰层）。
  //   和弦仍按水（IV / VI）；第 2 圈不换分解和弦型（pat2 = pat）
  ice:   { voice: 'glass',      vel: 0.15,  pad: 0.0175, pat: [[[2], null, [3], null], [[3], null, [2], null]], pat2: [[[2], null, [3], null], [[3], null, [2], null]], up: 12 },
});
export const ICE_SPARK_VEL = 0.16;      // 冰段段末泛音的力度
export const PAT2_VEL = 1.0;  // 第六轮：第 2 圈是「起」，分解和弦不再压力度（原 0.82）
/**
 * 4 圈的力度与编配计划（第六轮，每个盒子都一样，和奇观无关；奇观以后只给第 3 圈上色，见 index.js setLap3Layer）。
 *   prop：立件力度倍数；bed：伴奏力度倍数（0 = 不响）；pad：垫底电平倍数；padFull：垫底加三音（否则只有根音 + 五音）；
 *   bass：低音力度（0 = 不响）；bassPat：'root' 每段第 1 拍根音 / 'rootFifth' 再加第 3 拍五音 / 'line' 第 3 圈下行低音 + 第 3 拍；
 *   air：空气层力度（0 = 不响，八音盒梳齿高两个八度重一下立件主音）；answer：对答力度倍数（0 = 不响）。
 */
export const LAP_PLAN = Object.freeze([
  Object.freeze({ name: '呈示', prop: 0.8,  bed: 0.75, pad: 0.5,  padFull: false, bass: 0.18, bassPat: 'root',      air: 0,    answer: 0 }),
  Object.freeze({ name: '渐起', prop: 0.95, bed: 1.1,  pad: 0.8,  padFull: true,  bass: 0.22, bassPat: 'rootFifth', air: 0.12, answer: 0 }),
  Object.freeze({ name: '高潮', prop: 1.08, bed: 1.25, pad: 1.0,  padFull: true,  bass: 0.29, bassPat: 'line',      air: 0.3,  answer: 1.6 }),
  Object.freeze({ name: '收',   prop: 0.7,  bed: 0,    pad: 0.4,  padFull: false, bass: 0.16, bassPat: 'root',      air: 0,    answer: 0 }),
]);
export const ANSWER_VOICE = 'kalimba';   // 第 3 圈对答（原手摇铃，和雪地伴奏、铃兰同音色）。拇指琴现在没有任何立件 / 地面在用，也不撞以后的暖石（木琴）
export const AIR_VOICE = 'bell';         // 空气层：盒子本身的梳齿音色，高两个八度
export const BASS_VOICE = 'v2bass';
// 前奏 / 尾声（签名）
export const INTRO_BEATS = 4;            // 前奏占 4 拍（1 段），在第 1 圈之前
export const CODA_BEATS = 4;             // 尾声占第 4 圈最后 4 拍：签名 + 落主音
export const RIT_BEATS = 8;              // 渐慢从第 4 圈最后 8 拍开始，到最后一拍时速度降到 RIT_TO，再用 1 拍滑停
export const RIT_TO = 0.45;
export const BOOKEND_VOICE = 'bell';
export const FLOWER_VOICE = 'celesta';
// 立件的小乐句（M1.5）：notes = [拍内偏移(拍), 音级偏移, 力度, 保持(拍)]。音级偏移可以是数字，或
//   'end' = 尾音（按衔接规则从 end 里挑，默认 endDef），'mid' = 小松琶音的中间音（随尾音定）。
// 最长约 1.5 拍；下一件立件在 1 拍内就到时，整句按比例压进 (间隔 − 0.5) 拍里，尾音落在下一件之前半拍。
export const KIND_SOUND = Object.freeze({
  tree:    { voice: 'v2harp',  oct: -1, notes: [[0, 0, 0.75], [0.5, 'mid', 0.55], [1, 'end', 0.5]], end: [2, 3, 4, 5], endDef: 4 },   // 上行琶音三个音
  stone:   { voice: 'block',   oct: 0,  notes: [[0, 0, 0.8], [0.75, 0, 0.32], [1, 'end', 0.55]], end: [-1, 0, 1], endDef: 0 },    // 一下 + 轻的前倚 + 回拍（两下的节奏）
  lamp:    { voice: 'celesta', oct: 0,  notes: [[0, 0, 0.75, 1.5], [1.5, 'end', 0.36]], end: [-1, 0, 1, 2], endDef: 0 },         // 长音 + 一次回声
  snowman: { voice: 'glass',   oct: 0,  notes: [[0, 0, 0.75], [0.5, 5, 0.3], [1, 'end', 0.5]], end: [-1, 0, 1, 2], endDef: 0 },  // 弹一下：本音 → 高八度 → 落回
  // —— M2 新立件（梳齿族，音色总数不增加；靠音区和节奏区分）。fixed = 0.75 拍内唱完、不被压缩（下一件最近也在 1 拍后） ——
  // 礼物盒：正拍低音「咚」（thump，吸附到当段根音或五音，见 dongMidi）+ ½、¾ 拍两下梳齿装饰（拆开后换成里面那样东西的音色）
  gift:    { voice: 'bell',    oct: 0,  fixed: true, notes: [[0, 'dong', 0.8], [0.5, 4, 0.42], [0.75, 'end', 0.36]], end: [5, 6, 7], endDef: 5 },
  // 星星：梳齿高音（高一个八度）两声「叮叮」
  star:    { voice: 'bell',    oct: 1,  fixed: true, notes: [[0, 0, 0.6], [0.25, 'end', 0.42]], end: [-1, 0, 1], endDef: 0 },
  // 铃兰：全盒唯一的三连音，往下走的一串梳齿铃（0、⅓、⅔ 拍）
  lily:    { voice: 'bell',    oct: 0,  fixed: true, notes: [[0, 0, 0.6], [1 / 3, -1, 0.48], [2 / 3, 'end', 0.42]], end: [-3, -2], endDef: -2 },
  // 小住客：不出声（只当听众），照样发 prop 事件（silent: true）
  guest:   { silent: true, oct: 0, notes: [], end: [0], endDef: 0 },
  // —— 上线前扩展（X-A §5）：灯串、小鸟不唱乐句（不进指挥层、不占同拍起音数），声音全在装饰层（下面 5c 的 lights / bird） ——
  // 灯串：挂在小松上时，树起音后 +½、+1 拍两下钢片琴（C6–C7）；地上的不出声，只发 silent 的 prop 事件
  lights:  { silent: true, deco: true, oct: 0, notes: [], end: [0], endDef: 0 },
  // 小鸟：两声高音「啾啾」（C7 附近），挂着时在宿主起音后 +½ 拍答，地上时在自己的拍上
  bird:    { silent: true, deco: true, oct: 0, notes: [], end: [0], endDef: 0 },
  // [fb·12-06] 小松鼠：只跟着跳，不出声（main.js 本来就不把它交给编曲；这里兜底）
  squirrel: { silent: true, oct: 0, notes: [], end: [0], endDef: 0 },
  // [scene·r2] 小木屋、糖梅树（主题的主角大件）：同小松鼠，main.js 不交给编曲，这里兜底
  cottage: { silent: true, oct: 0, notes: [], end: [0], endDef: 0 },
  plum:    { silent: true, oct: 0, notes: [], end: [0], endDef: 0 },
});
/** N3 滋长：乐句多一个音（小松琶音多一个顶音；铃兰多一个铃，接着往下走） */
export const GROW_NOTE = Object.freeze({ tree: [1.5, 'top', 0.42], lily: [1, 'low', 0.36] });
/** 礼物盒拆开后，两下装饰音换成里面那样东西的音色（W7）：纸船 = 滴水、嫩芽 = 拨奏、小雪人 = 玻璃、彩纸 = 钟琴 */
export const GIFT_VOICE = Object.freeze({ boat: 'drop', sprout: 'v2pizz', snowman: 'glass', confetti: 'glock' });
/** 有挂霜变体（v2frost_ / v2frostg_）的音色 */
export const FROST_VOICES = Object.freeze(['v2harp', 'block', 'celesta', 'glass', 'bell']);
const treeMid = (end) => (end <= 2 ? 1 : end <= 4 ? 2 : 3);
export const LINK_BEATS = 3;      // 下一件立件在 3 拍以内：乐句尾音朝它走一步
export const HI_TOP = 88;         // 第 2 圈升八度的上限（E6，music.md 的立件最高音）；整句有音超过它，这件就不升
/**
 * 一件立件的乐句。P = 主音的绝对音级（含种类的八度），T = 下一件的绝对音级（null = 不衔接），gap = 到下一件的拍数。
 * 返回 [{ dt, deg, v, hold }]（deg 为绝对音级）。尾音的选法：到 T 差一级最好（「走一步」进去），同音次之，其余按距离。
 */
export function phraseOf(kind, P, T = null, gap = Infinity, o = {}) {
  const K = KIND_SOUND[kind];
  if (!K || K.silent) return [];
  let end = K.endDef;
  if (T != null) {
    let best = Infinity;
    for (const e of K.end) {
      const d = Math.abs(P + e - T);
      const c = (d === 0 ? 1.25 : Math.abs(d - 1)) + Math.abs(e - K.endDef) * 0.01;
      if (c < best) { best = c; end = e; }
    }
  }
  let notes = K.notes;
  if (o.grown && GROW_NOTE[kind]) notes = [...notes, GROW_NOTE[kind]];
  // 新立件不压缩，只在同拍（下一件就落在这个音上）时截掉尾音
  if (K.fixed) notes = notes.filter(([dt], j) => j === 0 || dt < gap - 1e-9);
  const span = notes[notes.length - 1][0];
  const sc = K.fixed ? 1 : gap - 0.5 < span ? Math.max(0.25, (gap - 0.5) / span) : 1;
  const degOf = (dd) => (dd === 'end' ? end : dd === 'mid' ? (o.leapMid ? end + 1 : treeMid(end)) : dd === 'top' ? end + 1 : dd === 'low' ? end - 1 : dd === 'dong' ? 0 : dd);
  return notes.map(([dt, dd, v, hold], j) => ({ dt: dt * sc, deg: P + degOf(dd), v, hold: (hold || 0) * sc,
    dong: dd === 'dong', extra: j >= K.notes.length }));
}
/**
 * 盒子的「签名」：前奏和尾声共用的一句。取第 1 拍起顺时针第一件立件（拍号最小，同拍取最高的）的乐句，
 * 移到八音盒梳齿的音区（主音级 5–9，C5–A5 / 小调 A4–G5），后面接一个落音：前奏落在五音（问），尾声经五音落到主音（答）。
 * 没有立件时用主和弦的两个音。音高用五声音级记，放的时候按当时的调式换算（中途改成小调也对）。
 */
export function bookendOf(props, mode) {
  let first = null;
  for (const p of props) if (!p.silent && (!first || p.step < first.step || (p.step === first.step && p.abs > first.abs))) first = p;
  let notes;
  if (first) {
    const ph = phraseOf(first.kind, first.abs);
    let sh = 5 * Math.ceil((5 - ph[0].deg) / 5);
    if (ph[0].deg + sh > 9) sh -= 5;
    notes = ph.map((x) => ({ dt: Math.min(x.dt, 1.5), deg: x.deg + sh, v: x.v }));
  } else notes = [{ dt: 0, deg: 5, v: 0.75 }, { dt: 0.5, deg: mode === 'minor' ? 6 : 7, v: 0.55 }];
  const last = notes[notes.length - 1];
  const cost = (c) => Math.abs(c - last.deg) + (c > last.deg ? 1.5 : 0);   // 落音偏向往下落
  const sol = [3, 8, 13].reduce((a, c) => (cost(c) < cost(a) ? c : a));
  return { id: first ? first.id : null, kind: first ? first.kind : null, notes, sol, tonic: sol - 3, dtSol: last.dt >= 1.5 ? 2.5 : 2 };
}
export const KINDS = Object.keys(KIND_SOUND);
const DIATONIC = [0, 2, 4, 5, 7, 9, 11];
const AREA = ['grass', 'snow', 'water', 'path'];
const TYPES = new Set(['grass', 'snow', 'water', 'flower', 'path', 'none', 'ice']);
const RI2 = 49;   // 岛半径 7 的平方（grid.js groundAt 同一条边界）

/** 「当段和弦 ∩ 五声」的音级集合（pc）。IV、VI 的根音 F、小调 iv 的三音 F 被筛掉；借来的小下属只剩 C */
export function allowedPcs(chord, mode) {
  const M = MODES[mode];
  const penta = new Set(M.set.map((x) => (M.tonic + x) % 12));
  return new Set((CH[chord] || CH[M.chords.grass]).map(pc).filter((q) => penta.has(q)));
}
/** [lo, hi] 里音级在 set 中、离 target 最近的 MIDI 音（同距取低的）；没有就返回 null */
export function nearestIn(set, target, lo, hi) {
  let best = null;
  for (let m = lo; m <= hi; m++) if (set.has(pc(m)) && (best == null || Math.abs(m - target) < Math.abs(best - target))) best = m;
  return best;
}
/** 比 m 低的下一个允许音（≥ lo）；没有就 null */
export function belowIn(set, m, lo) {
  for (let x = m - 1; x >= lo; x--) if (set.has(pc(x))) return x;
  return null;
}
/** 礼物盒的低音「咚」：当段和弦的根音或五音（过五声筛选），G2–A3 里离乐句主音低八度最近的那个 */
export function dongMidi(chord, mode, target) {
  const tones = CH[chord] || CH[MODES[mode].chords.grass];
  const penta = allowedPcs(chord, mode);
  const set = new Set([pc(tones[0]), pc(tones[1])].filter((q) => penta.has(q)));
  return nearestIn(set.size ? set : penta, target, 43, 57) ?? tones[0];
}

/** 用求值结果的有效地面采样（第 k 拍那条半径上距中心 r 处）。坐标与求值器同式：x = r·COS32[k]、格号 j·48 + i */
function reactSampler(R) {
  const g = R.ground, tr = R.terrace;
  return (r, k) => {
    const x = r * COS32[k], z = r * SIN32[k];
    if (x * x + z * z > RI2) return { type: 'none', terrace: false, melt: false };
    const i = Math.floor((x + GRID_EXT) / CELL), j = Math.floor((z + GRID_EXT) / CELL);
    if (i < 0 || j < 0 || i >= GRID || j >= GRID) return { type: 'none', terrace: false, melt: false };
    const n = j * GRID + i, name = GT[g[n]] || 'none';
    return { type: name === 'melt' ? 'water' : name, terrace: !!(tr && tr[n] === 1), melt: name === 'melt' };
  };
}
export const PROP_VEL = 0.8;
/** S-p1 R6 挂星的树顶「叮」：树起音后 1.5 拍、星的梳齿音色（带起音层）、力度 0.32、余音 0.4 倍（约 0.7 秒） */
export const FINIAL_DT = 1.5, FINIAL_VOICE = 'v2c_bell', FINIAL_VEL = 0.32, FINIAL_SUS = 0.4;
/** 上线前扩展的声音（X-A §5 / X-B §四）：只进 C6 以上或无音高，正拍 / 八分，全走装饰池 */
export const LIGHTS_DT = [0.5, 1], LIGHTS_VOICE = 'celesta', LIGHTS_VEL = 0.22, LIGHTS_SUS = 0.5, LIGHTS_LO = 84, LIGHTS_HI = 96;
export const BIRD_ANSWER = 0.5, BIRD_VOICE = 'v2x_chirp', BIRD_VEL = 0.18, BIRD_MIDI = 96;
export const GAZE_DT = 0.5, GAZE_LO = 84, GAZE_HI = 88, GAZE_VEL = 0.35;
export const BRIDGE_VEL = 0.34, STONE_VEL = 0.22;
export const MAX_PROP_NOTES_PER_BEAT = 6;
/**
 * 指挥层（第八轮音乐评审 A + B + C，用户 12-02 R1 同意；原型 lab/review/round8-整体评审/music/proto/）。
 * 立件多时「同一拍几句叠成音簇」是杂的主因：每圈按席位挑领唱——任意 WIN 拍窗口里最多 LEADS[圈] 件唱整句，
 * 同一种立件 SAME_WIN 拍内只许一件领唱（同种合成一个声部）；其余是「伴唱」：只点一个音，自己的音色，
 * 音高吸附到当段「和弦 ∩ 五声」，余音 BACK_SUS 倍、力度 BACK_VEL 倍；同拍几件伴唱按低 → 高每隔 STRUM_SEC 轮拨成一个和弦。
 * 每件每圈仍然出声、仍然发 prop 事件；领唱每圈轮换（先让领唱过次数少的上）；没有冲突的立件永远领唱 → 件少的盒子不变。
 *   WIN：'auto' = 发声立件 ≤ WIN_AT[0] 件只管同一拍，≤ WIN_AT[1] 件管 2 拍，再多管 3 拍；SAME_WIN：'auto' = WIN + 1
 *   B 余音按密度：发声立件超过 DENS_FROM 件后，每多一件所有音色余音短 DENS_K，最短 DENS_MIN 倍（plan.densSus，index.js sound() 里套）；
 *     低音一律 BASS_SUS 倍（不再拖进下一个和弦）
 *   C 地面小撞音：BORROW_AVOID_G = 小下属那两拍立件里有 G 也不借、对答在借和弦的拍上避开 G；
 *     PAT2_EDGE = 第 2 圈分解和弦段末一拍不放「和下一段根音差半音」的音（index.js）
 *   电平：伴唱变轻、同时发声变少，件多时整体会轻约 4 dB（36 件随机盒）。按「变成伴唱的比例」backShare 给整台音乐引擎
 *     进压限器之前补 LEVEL_DB × backShare dB（最多 LEVEL_MAX_DB），index.js 换谱时平滑地调 DRIVE（plan.levelGain 是倍数）
 *   D 节奏格（RHYTHM_GRID，默认关）：铃兰三连音只在它领唱且前后 2 拍没有别的领唱时保留，否则改八分；压缩过的乐句吸附到 ¼ 拍格
 *   E 音区席位（REG_SEATS，默认关）：主音在 C3–B3 的领唱每 4 拍最多 1 个；小松琶音的中间音改跳进（尾音上方一级再落回）
 */
export const CONDUCTOR = {
  ON: true, WIN: 'auto', WIN_AT: [16, 28], LEADS: [1, 2, 2, 1], SAME_WIN: 'auto',
  BACK_VEL: 0.55, BACK_SUS: 0.45, STRUM_SEC: 0.025,
  DENS: true, DENS_FROM: 12, DENS_K: 0.02, DENS_MIN: 0.55, BASS_SUS: 0.6,
  BORROW_AVOID_G: true, PAT2_EDGE: true,
  LEVEL_DB: 4.5, LEVEL_MAX_DB: 4,
  RHYTHM_GRID: false, REG_SEATS: false,
  X_SOUND: true,   // 上线前扩展的声音（灯串 / 小鸟 / 雪人对望 / 小桥，E-p3）；false = 修前（只给 A/B 渲染用）
};
/**
 * 音色融合（docs/m2-contract-changes/E-fusion-spec.md，Fable 方案）：① BODY 共用音箱 ② BORROW 伴唱借领唱音色 ③ HAND 交接 + SYM 同音共振。
 * 四个开关**默认全关**（关着时音符表和发声与没有这套时逐项相同），用 createMusic(audio, { fusion: '123' | {…} }) / 网址 ?fusion=123 打开试玩；
 * 用户在硬停点 B 点头后再改默认。平安夜的钟 / 铃 / 管风琴、树顶「叮」和其它奇观层一样不参与（不过音箱、不借、不共振）
 */
export const FUSION = Object.freeze({
  // ① 共用音箱
  BODY: false, BODY_AMOUNT: 1, BODY_RES: 0.2, BODY_STYLE: 'walnut', KNOCK: 0,
  // ② 伴唱借领唱音色
  BORROW: false, BORROW_MIX: 0.5, BORROW_SUS: 0.6,
  EXEMPT_KINDS: ['lily'],                 // 不过音箱、不借也不被借、不交接
  // ③ 交接
  HAND: false, HAND_D: { tree: [1], stone: [1], snowman: [1], lamp: [1, 2] }, HAND_LAPS: [1, 1, 1, 1], HAND_VEL: 0.9, HAND_SUS: 0.45, HAND_GUARD: true,
  // ③ 同音共振
  SYM: false, SYM_KINDS: ['tree', 'lamp', 'snowman', 'star', 'lily'], SYM_VEL: 0.14, SYM_LAP: [0.6, 0.8, 1, 0.5], SYM_SUS: 0.6, SYM_MAX_LAP: 8, SYM_GAP: 2,
});
/** 融合开关的写法：null / '0' = 全关；'1' / '12' / '123' = 依次打开 ① / ②（借色）/ ③（交接 + 共振）；对象 = 覆盖 FUSION 的若干项 */
export function fusionOf(x) {
  if (x == null || x === '' || x === false) return FUSION;
  if (typeof x === 'object') return { ...FUSION, ...x };
  const t = String(x);
  return { ...FUSION, BODY: t.includes('1'), BORROW: t.includes('2'), HAND: t.includes('3'), SYM: t.includes('3') };
}
const hv = (x) => { x = (x ^ 0x2545f491) >>> 0; x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0; x ^= x >>> 12; return (x >>> 0) / 4294967296; };
const idNum = (id) => { if (typeof id === 'number') return id; let h = 0; for (const c of String(id)) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0; return h; };
const sdist = (a, b) => { const d = Math.abs(a - b) % STEPS; return Math.min(d, STEPS - d); };
/** 指挥窗口（拍）：按发声立件数 */
export function conductWindows(n, C = CONDUCTOR) {
  const WIN = C.WIN === 'auto' ? (n <= C.WIN_AT[0] ? 1 : n <= C.WIN_AT[1] ? 2 : 3) : C.WIN;
  return { WIN, SAME_WIN: C.SAME_WIN === 'auto' ? WIN + 1 : C.SAME_WIN };
}
/**
 * 每圈的领唱席位。sounding = [{ id, kind, step, low? }]（low = 主音在 C3–B3，只给 REG_SEATS 用）。
 * 返回 4 个 Set（id）。确定性：只看 id、拍号、种类；人选每圈轮换，先让领唱过次数少的上，同次数按 (id, 圈) 的哈希排。
 * 对编辑稳定：加一件只动它附近几拍的人选（12–20 件的随机盒，加一件平均改 2% 的「件 × 圈」领唱位，都在 4 拍以内）；
 * 例外是件数跨过 WIN_AT 档位时窗口整体变宽。
 */
export function conductLeads(sounding, C = CONDUCTOR) {
  const { WIN, SAME_WIN } = conductWindows(sounding.length, C);
  const led = new Map();
  const sets = [];
  const fits = (p, lead, cap) => {
    if (lead.filter((q) => q !== p && sdist(p.step, q.step) < WIN).length >= cap) return false;
    if (lead.some((q) => q !== p && q.kind === p.kind && sdist(p.step, q.step) < SAME_WIN)) return false;
    if (C.REG_SEATS && p.low && lead.some((q) => q !== p && q.low && sdist(p.step, q.step) < 4)) return false;
    return true;
  };
  // （试过「冲突多的先上」和「换下已领唱过的」两种修补：36 件扎堆覆盖率只从 73% 到 74%，加一件时别处领唱变动却翻倍，没采用。
  //   36 件扎堆的上限本来就在约 83%：每圈约 7–8 个席位 × 4 圈 ≈ 30 个，不够 36 件每人一次）
  for (let lap = 0; lap < 4; lap++) {
    const cap = C.LEADS[lap];
    const n0 = (p) => led.get(p.id) || 0;
    const h = (p) => hv(idNum(p.id) * 131 + lap * 977);
    const order = [...sounding].sort((a, b) => (n0(a) - n0(b)) || (h(a) - h(b)));
    const lead = [];
    for (const p of order) if (fits(p, lead, cap)) lead.push(p);
    for (const p of lead) led.set(p.id, n0(p) + 1);
    sets.push(new Set(lead.map((p) => p.id)));
  }
  return sets;
}
export const ECHO_BEATS = 3;
const NR = 24; // 每条线上的半径采样数
const THIN = 0.15; // 线长占比低于它：段 → 留白；单拍的水/路 → 细溪/细路

function sampleAt(sample, r, th) {
  let s = null;
  try { s = sample ? sample(r, th) : null; } catch (e) { s = null; }
  const type = s && TYPES.has(s.type) ? s.type : 'none';
  return { type, terrace: !!(s && s.terrace) };
}

/**
 * score = { ground: { sample(r, theta) -> { type, terrace } }, props: [{ id, kind, step, band }], speed, react? }
 *   react：求值器的 Result（contract.js 的 Result）。有它时地面和立件状态都读它（见文件头）。
 * opts = { mode?: 'major'|'minor'（强制用这个调式算，index.js 按圈锁存时用）, prevMode?（上一次锁住的调式，给 3% 回差用） }
 * 返回 plan（结构见 README「plan」）。plan.wantMode = 带回差的「想要的调式」，plan.mode = 实际用来算的调式
 */
export function buildPlan(score, opts = {}) {
  const R = score && score.react && score.react.ground && score.react.ground.length === GRID * GRID ? score.react : null;
  const sample = score && score.ground && typeof score.ground.sample === 'function' ? score.ground.sample.bind(score.ground) : null;
  const rs = R ? reactSampler(R) : null;
  const at = rs ? (r, k) => rs(r, k) : (r, k) => sampleAt(sample, r, stepTheta(k));
  const radii = Array.from({ length: NR }, (_, i) => 0.25 + ((i + 0.5) * (GROUND_R - 0.3)) / NR);

  // 1. 沿线采样：pos = k 时第 k 拍正对经线，所以第 k 拍听到的是 θk 这条半径上的地面
  const lines = [];
  for (let k = 0; k < STEPS; k++) {
    const c = { grass: 0, snow: 0, water: 0, flower: 0, path: 0, none: 0, ice: 0 };
    let terr = 0, melt = 0;
    const waterR = [], pathR = [];
    for (const r of radii) {
      const s = at(r, k);
      c[s.type]++;
      if (s.terrace) terr++;
      if (s.melt) melt++;
      if (s.type === 'water') waterR.push(r);
      if (s.type === 'path') pathR.push(r);
    }
    lines.push({ c, terr, melt, waterR, pathR });
  }

  // 2. 每段（4 拍）：占比最大的地面定和弦；刷过的总占比 < 15% → 留白。
  //    M2：融水算水；冰和水合起来算「水」定和弦（IV / VI），冰多于水时这段的伴奏换成冰（玻璃）
  let snowSum = 0, grassSum = 0;
  const raw = [];
  for (let s = 0; s < SEGS; s++) {
    const c = { grass: 0, snow: 0, water: 0, flower: 0, path: 0, none: 0, ice: 0 };
    let terr = 0;
    for (let j = 0; j < SEG_BEATS; j++) { const L = lines[s * SEG_BEATS + j]; for (const k in c) c[k] += L.c[k]; terr += L.terr; }
    const n = SEG_BEATS * NR;
    for (const k in c) c[k] /= n;
    snowSum += c.snow; grassSum += c.grass + c.flower;
    const area = { grass: c.grass + c.flower, snow: c.snow, water: c.water + c.ice, path: c.path };
    let type = 'none', cov = 0;
    if (1 - c.none >= THIN) for (const t of AREA) if (area[t] > cov) { cov = area[t]; type = t; }
    if (type === 'water' && c.ice > c.water) type = 'ice';
    raw.push({ seg: s, type, cov, flower: c.flower, ice: c.ice, terrace: terr / n >= 0.4,
      display: type === 'grass' && c.flower > c.grass ? 'flower' : type });
  }
  const anyGround = raw.some((x) => x.type !== 'none');
  // 调式（M2）：雪与草（含花）的覆盖率差超过 3% 才换；在回差以内沿用上一次锁住的调式。按圈锁存在 index.js
  const cover = { snow: snowSum / SEGS, grass: grassSum / SEGS };
  let wantMode = cover.snow > cover.grass ? 'minor' : 'major';
  if (opts.prevMode && Math.abs(cover.snow - cover.grass) <= MODE_HYSTERESIS) wantMode = opts.prevMode;
  const mode = opts.mode || wantMode;
  const M = MODES[mode];
  for (const x of raw) x.chord = x.type === 'none' ? null : M.chords[x.type === 'ice' ? 'water' : x.type];
  const chordAround = (s, dir) => { for (let k = 1; k <= SEGS; k++) { const c = raw[(((s + dir * k) % SEGS) + SEGS) % SEGS].chord; if (c) return c; } return null; };
  for (const x of raw) x.ctxChord = x.chord || chordAround(x.seg, -1) || M.chords.grass;

  // 3. 细溪 / 细路：所在段不是水 / 路，但这一拍的线上有一点水 / 路 → 每段最多一次过线事件
  const streams = Array(STEPS).fill(null), steps = Array(STEPS).fill(false);
  for (let s = 0; s < SEGS; s++) {
    let gotW = raw[s].type === 'water' || raw[s].type === 'ice', gotP = raw[s].type === 'path';
    for (let j = 0; j < SEG_BEATS; j++) {
      const k = s * SEG_BEATS + j, L = lines[k];
      if (!gotW && L.waterR.length && L.waterR.length / NR < THIN) { streams[k] = bandOf(L.waterR[L.waterR.length >> 1]); gotW = true; }
      if (!gotP && L.pathR.length && L.pathR.length / NR < THIN) { steps[k] = true; gotP = true; }
    }
  }

  // 4. 立件：音高 = 音高带对应的五声音级；乐句 + 衔接。状态（M2）读 react.propStates；没有 react 时照旧自己算炉边、台地
  const PS = R && R.propStates ? R.propStates : null;
  const giftContent = new Map((R && R.gifts ? R.gifts : []).map((g) => [g.id, g.content]));
  const props = [];
  for (const p of (score && score.props) || []) {
    if (!p || !KIND_SOUND[p.kind]) continue;
    const step = ((Math.round(p.step) % STEPS) + STEPS) % STEPS;
    const band = clamp(Math.round(p.band) || 0, 0, 7);
    const r = bandRadius(band), th = stepTheta(step);
    const ps = PS ? PS[p.id] : null;
    // S-p1 R6：挂在树顶的星不单独起音（不进 notesAt、不占领唱席位），只在它那棵树的乐句后面「叮」一下（下面 5c 的 finial）
    const hung = !!(ps && Array.isArray(ps.states) && ps.states.includes('hung')) && ['star', 'lights', 'bird'].includes(p.kind);
    props.push({ id: p.id, kind: p.kind, step, band, abs: band + 5 * KIND_SOUND[p.kind].oct, silent: !!KIND_SOUND[p.kind].silent || hung, hung, deco: !!KIND_SOUND[p.kind].deco,
      x: r * Math.cos(th), z: r * Math.sin(th), legacyTerrace: PS ? false : sampleAt(sample, r, th).terrace,
      st: new Set(ps && Array.isArray(ps.states) ? ps.states : []), light: ps ? ps.light : null, litBy: ps ? ps.litBy : null,
      partner: (ps && ps.partner) || {}, content: giftContent.get(p.id) ?? null,
      // 音色融合的「挨着」：和求值器同一个位置（rq × R_Q；没有 react 时退回音高带中心半径）
      fx: (ps && Number.isFinite(ps.rq) ? ps.rq * R_Q : r) * Math.cos(th), fz: (ps && Number.isFinite(ps.rq) ? ps.rq * R_Q : r) * Math.sin(th) });
  }
  const byId = new Map(props.map((p) => [p.id, p]));
  if (!PS) {
    // 过渡期（没有求值结果）：炉边 = 雪人 1.8 以内有灯（音高带中心量），台地回声 = 音高带中心处是台地。有 react 时这两条全听 propStates
    const lamps = props.filter((p) => p.kind === 'lamp');
    for (const p of props) {
      if (p.legacyTerrace) p.st.add('echo');
      if (p.kind !== 'snowman') continue;
      let best = null, bd = Infinity;
      for (const l of lamps) { const d = Math.hypot(l.x - p.x, l.z - p.z); if (d <= 1.8 && d < bd) { bd = d; best = l; } }
      if (best) { p.st.add('hearth'); p.partner = { ...p.partner, hearth: best.id }; best.st.add('hearthLamp'); }
    }
  }
  const sounding = props.filter((p) => !p.silent);
  for (const p of props) { let g = Infinity; for (const q of sounding) { const d = (q.step - p.step + STEPS) % STEPS; if (d >= 1 && d < g) g = d; } p.gap = g; }
  const chordAtBeat = (pos) => { const x = raw[(((Math.floor(pos + 1e-6) % STEPS) + STEPS) % STEPS) >> 2]; return x.chord || x.ctxChord; };
  // 第 2 圈：整句升八度后都不超过 HI_TOP 才升（跟随音、装饰音第 2 圈不升，不算进来）
  for (const p of props) {
    const K = KIND_SOUND[p.kind];
    if (p.silent) { p.up = false; continue; }
    const notes = p.st.has('grown') && GROW_NOTE[p.kind] ? [...K.notes, GROW_NOTE[p.kind]] : K.notes;
    const top = p.abs + Math.max(...notes.map(([, dd]) => (dd === 'end' ? Math.max(...K.end) : dd === 'mid' ? (CONDUCTOR.REG_SEATS ? Math.max(...K.end) + 1 : 3) : dd === 'top' ? Math.max(...K.end) + 1 : dd === 'low' ? Math.max(...K.end) - 1 : dd === 'dong' ? 0 : dd)));
    p.up = degMidi(mode, top) + 12 <= HI_TOP;
  }
  /** 一件立件某个乐句音的音色（状态改写只换音色，不加同时发声）：N4 挂霜 → v2frost_（主音 v2frostg_ 叠玻璃泛音）；N1 融雪 → 小灯的回声换滴水 */
  function voiceFor(p, x, j) {
    const K = KIND_SOUND[p.kind];
    if (x.dong) return 'thump';
    if (p.kind === 'lamp' && p.st.has('melting') && j === 1) return 'drop';
    if (p.st.has('frost') && FROST_VOICES.includes(K.voice)) return (j === 0 ? 'v2frostg_' : 'v2frost_') + K.voice;
    return K.voice;
  }
  const links = [];
  // 指挥层（CONDUCTOR）：每圈的领唱席位。小住客不出声，不占席位
  const C = CONDUCTOR;
  for (const p of sounding) p.low = degMidi(mode, p.abs) < 60;
  const leadSets = C.ON ? conductLeads(sounding, C) : null;
  // 伴唱吸附用的和弦：小下属候选那两拍（大调 IV 段接 I 段的第 3、4 拍）只取 C，借不借和弦都不撞
  const borrowCand = (k) => { const s = k >> 2, x = raw[s]; if (mode !== 'major' || x.chord !== 'IV' || (k & 3) < 2) return false; return chordAround(s, 1) === 'I'; };
  const leadersNear = (lap, p, d) => sounding.some((q) => q.id !== p.id && leadSets[lap].has(q.id) && sdist(p.step, q.step) <= d);
  // —— 音色融合（FUSION，默认全关）——
  const F = opts.fusion || FUSION;
  const fd2 = (a, b) => (a.fx - b.fx) ** 2 + (a.fz - b.fz) ** 2;
  const exempt = (p) => F.EXEMPT_KINDS.includes(p.kind);
  const fusionLog = { hand: [0, 0, 0, 0], borrow: [0, 0, 0, 0], sym: [0, 0, 0, 0] };
  /** ③ 交接：这圈的领唱 L 把乐句尾音交给「挨着（≤ 1.8）、正好在它后面 d 拍、这圈是伴唱」的 B */
  function handPairs(lap) {
    const to = new Map(), from = new Map();
    if (!F.HAND || !leadSets || !F.HAND_LAPS[lap]) return { to, from };
    const leads = leadSets[lap];
    const Ls = sounding.filter((p) => leads.has(p.id) && F.HAND_D[p.kind] && !exempt(p)).sort((a, b) => a.step - b.step || idNum(a.id) - idNum(b.id));
    for (const L of Ls) {
      let best = null;
      for (const B of sounding) {
        if (leads.has(B.id) || from.has(B.id) || exempt(B) || B.kind === 'gift') continue;
        const d = (B.step - L.step + STEPS) % STEPS;
        if (!F.HAND_D[L.kind].includes(d)) continue;
        if (d === 2 && L.gap !== 2) continue;
        const q = fd2(L, B);
        if (q > R2.ADJ) continue;
        if (!best || q < best.q || (q === best.q && idNum(B.id) < idNum(best.B.id))) best = { B, d, q };
      }
      if (best) { to.set(L.id, best); from.set(best.B.id, { L, d: best.d }); }
    }
    return { to, from };
  }
  /**
   * 一圈的立件音：hi = 第 2 圈（能升的升八度，衔接按升过的音高重算）；
   * lap = 0..3 时按这圈的领唱席位收（不领唱的件只点一个伴唱音），null = 人人唱整句（notesAt / notesAtHi，给衔接、对答、揭晓音用）
   */
  function propNotes(hi, lap = null) {
    const at = Array.from({ length: STEPS }, () => []); // 第 i 拍开始的立件音（含乐句里的后续音）
    const absOf = (q) => q.abs + (hi && q.up ? 5 : 0);
    const leads = lap == null || !leadSets ? null : leadSets[lap];
    const strum = new Map();
    const HP = leads ? handPairs(lap) : { to: new Map(), from: new Map() };
    const handTail = new Map();   // B.id → { deg, v, from }
    const phraseFor = (p) => {
      const P = absOf(p);
      let T = null;
      if (p.gap <= LINK_BEATS) for (const q of sounding) if ((q.step - p.step + STEPS) % STEPS === p.gap) { const a = absOf(q); if (T == null || a > T) T = a; }
      const h = HP.to.get(p.id);
      const ph = phraseOf(p.kind, P, T, h ? Infinity : p.gap, { grown: p.st.has('grown'), leapMid: C.REG_SEATS });
      return { P, T, ph, h };
    };
    for (const [lid, h] of HP.to) {
      const L = byId.get(lid), { ph } = phraseFor(L);
      const ei = KIND_SOUND[L.kind].notes.findIndex((x) => x[1] === 'end');
      // 撞音保护：尾音和 B 那一拍的和弦音（含小下属候选）差半音 → 这一对不交接，领唱照旧自己唱完
      const tpc = pc(degMidi(mode, ph[ei].deg));
      const tones = CH[borrowCand(h.B.step) ? 'ivb' : chordAtBeat(h.B.step)].concat(borrowCand(h.B.step) ? CH[chordAtBeat(h.B.step)] : []);
      if (F.HAND_GUARD && tones.some((m) => [1, 11].includes(Math.abs(pc(m) - tpc)))) { HP.to.delete(lid); HP.from.delete(h.B.id); continue; }
      handTail.set(h.B.id, { deg: ph[ei].deg, v: ph[ei].v, from: lid });
    }
    if (leads) fusionLog.hand[lap] = HP.to.size;
    for (const p of props) {
      const pan = (p.band - 3.5) * 0.08;
      if (p.hung || p.kind === 'bird') continue;   // 挂上的星 / 灯串、所有小鸟：prop 事件跟着它们自己的装饰音发（index.js，decor 的 ev / finial）
      if (p.silent) {   // 小住客：只发事件，不出声
        at[p.step].push({ id: p.id, kind: p.kind, band: p.band, step: p.step, primary: true, silent: true, dt: 0, dtSec: 0, role: 'prop', voice: null, midi: 0, vel: 0, pan, hold: 0, echo: 0 });
        continue;
      }
      const P = absOf(p);
      if (leads && !leads.has(p.id)) {
        // 伴唱：一个音（自己的音色，挂霜照样挂霜），吸附到当段和弦 ∩ 五声里离本音最近的；礼物盒保留它的「咚」（本来就是根音 / 五音）
        const K = KIND_SOUND[p.kind];
        const ch = chordAtBeat(p.step);
        let midi, voice;
        if (p.kind === 'gift') { midi = dongMidi(ch, mode, degMidi(mode, p.abs) - 12); voice = 'thump'; }
        else {
          const set = borrowCand(p.step) ? allowedPcs('ivb', mode) : allowedPcs(ch, mode);
          midi = nearestIn(set, degMidi(mode, P), 36, 100) ?? degMidi(mode, P);
          voice = voiceFor(p, { dong: false }, 0);
        }
        const n = { id: p.id, kind: p.kind, band: p.band, step: p.step, primary: true, dt: 0, dtSec: 0, role: 'prop', voice, midi,
          vel: PROP_VEL * K.notes[0][2] * C.BACK_VEL, pan, hold: 0, echo: 0, back: true, sus: C.BACK_SUS };
        const ht = handTail.get(p.id);
        if (ht) {
          // ③ 交接：B 在自己的拍上用自己的音色唱完领唱的尾音（音级照领唱的尾音，八度取离 B 本音最近的），不进轮拨、不借色
          const tm = degMidi(mode, ht.deg), own = degMidi(mode, P);
          n.midi = tm + 12 * Math.round((own - tm) / 12);
          n.vel = PROP_VEL * ht.v * F.HAND_VEL; n.sus = F.HAND_SUS; n.hand = ht.from;
          at[p.step].push(n);
          continue;
        }
        if (F.BORROW && !exempt(p) && p.kind !== 'gift') {
          // ② 借色：最近的领唱（拍距最小，其次空间最近，再其次 id 小）；拍距 ≤ SAME_WIN；领唱免借、同音色不借
          let bl = null;
          for (const q of sounding) {
            if (!leads.has(q.id)) continue;
            const d = sdist(p.step, q.step), d2 = fd2(p, q);
            if (!bl || d < bl.d || (d === bl.d && (d2 < bl.d2 || (d2 === bl.d2 && idNum(q.id) < idNum(bl.q.id))))) bl = { q, d, d2 };
          }
          if (bl && bl.d <= conductWindows(sounding.length, C).SAME_WIN && !exempt(bl.q) && KIND_SOUND[bl.q.kind].voice !== K.voice) {
            n.borrow = KIND_SOUND[bl.q.kind].voice; n.borrowFrom = bl.q.id; fusionLog.borrow[lap]++;
          }
        }
        if (!strum.has(p.step)) strum.set(p.step, []);
        strum.get(p.step).push(n);
        at[p.step].push(n);
        continue;
      }
      const PF = phraseFor(p);
      const T = PF.T;
      let ph = PF.ph;
      if (PF.h) {
        // ③ 交接：尾音让给 B；其余音按原拍位（不压缩），长音最多保持到 B 起音
        const ei = KIND_SOUND[p.kind].notes.findIndex((x) => x[1] === 'end');
        ph = ph.filter((x, j) => j !== ei).map((x) => ({ ...x, hold: Math.min(x.hold, PF.h.d) }));
      }
      if (!hi && lap == null) links.push({ id: p.id, kind: p.kind, step: p.step, gap: p.gap, P, E: ph[ph.length - 1].deg, T, phrase: ph.map((x) => x.deg) });
      // D 节奏格（默认关）：铃兰三连音只在前后 2 拍没有别的领唱时保留，否则改八分；压缩过的乐句吸附到 ¼ 拍格
      if (leads && C.RHYTHM_GRID) {
        if (p.kind === 'lily' && leadersNear(lap, p, 2)) ph = ph.map((x) => ({ ...x, dt: Math.round(x.dt * 3) * 0.5 })).filter((x, j) => j === 0 || x.dt < p.gap - 1e-9);
        let last = -1;
        ph = ph.map((x) => ({ ...x, dt: Math.round(x.dt * 4) / 4 })).filter((x) => { const ok = x.dt > last; if (ok) last = x.dt; return ok; });
      }
      ph.forEach((x, j) => {
        const midi = x.dong ? dongMidi(chordAtBeat(p.step), mode, degMidi(mode, p.abs) - 12) : degMidi(mode, x.deg);
        at[p.step].push({ id: p.id, kind: p.kind, band: p.band, step: p.step, primary: j === 0, dt: x.dt, dtSec: 0, role: 'prop',
          voice: voiceFor(p, x, j), midi, vel: PROP_VEL * x.v, pan, hold: x.hold, echo: j === 0 && p.st.has('echo') ? 1 : 0,
          extra: x.extra || undefined, giftGrace: p.kind === 'gift' && j > 0 ? true : undefined, handTo: PF.h && j === 0 ? PF.h.B.id : undefined });
      });
    }
    // 同拍的伴唱按低 → 高轮拨（STRUM_SEC 一个），成一个和弦而不是同时砸下去；同一个音高第二件起减半
    for (const arr of strum.values()) {
      arr.sort((a, b) => a.midi - b.midi || idNum(a.id) - idNum(b.id));
      const seen = new Set();
      arr.forEach((n, j) => { if (seen.has(n.midi)) n.vel *= 0.5; seen.add(n.midi); n.dtSec = C.STRUM_SEC * j; });
    }
    // 同一拍最多 6 个立件音：先保每件的主音，再按力度（小住客不占名额）
    const landing = Array.from({ length: STEPS }, () => []);
    for (let i = 0; i < STEPS; i++) for (const n of at[i]) if (!n.silent) landing[(i + Math.floor(n.dt)) % STEPS].push(n);
    for (const arr of landing) {
      if (arr.length <= MAX_PROP_NOTES_PER_BEAT) continue;
      arr.sort((a, b) => (b.primary - a.primary) || (b.vel - a.vel));
      for (const n of arr.slice(MAX_PROP_NOTES_PER_BEAT)) n.dropped = true;
    }
    for (let i = 0; i < STEPS; i++) at[i] = at[i].filter((n) => !n.dropped);
    return { at, landing: landing.map((arr) => arr.filter((n) => !n.dropped)), dropped: landing.reduce((a, arr) => a + arr.filter((n) => n.dropped).length, 0) };
  }
  const base = propNotes(false), hiN = propNotes(true);
  const notesAt = base.at, notesAtHi = hiN.at;
  // 指挥层：每圈各自的立件音（领唱席位每圈轮换；index.js 按圈取 notesAtLap[v]）。关掉时为 null（index.js 回到 notesAt / notesAtHi）
  const lapN = leadSets ? [propNotes(false, 0), propNotes(true, 1), propNotes(false, 2), propNotes(false, 3)] : null;
  const notesAtLap = lapN ? lapN.map((x) => x.at) : null;
  // ③ 同音共振：领唱的主音响起时，挨着它（≤ 1.8）、本音同音名的那件用自己的音色（做暗、慢起）轻轻跟着响一下。
  //   每圈最多 SYM_MAX_LAP 个，两个之间 ≥ SYM_GAP 拍；不出声的（小住客、挂上的星）不算
  const symAtLap = [0, 1, 2, 3].map(() => Array.from({ length: STEPS }, () => []));
  if (F.SYM && leadSets) for (let lap = 0; lap < 4; lap++) {
    const hi = lap === 1, absOf = (q) => q.abs + (hi && q.up ? 5 : 0);
    const cands = [];
    for (const L of sounding) {
      if (!leadSets[lap].has(L.id) || L.kind === 'gift') continue;
      const first = notesAtLap[lap][L.step].find((n) => n.id === L.id && n.primary && !n.back);
      if (!first) continue;
      let best = null;
      for (const N of sounding) {
        if (N.id === L.id || !F.SYM_KINDS.includes(N.kind) || N.step === L.step) continue;
        if (first.handTo === N.id) continue;
        const q = fd2(L, N);
        if (q > R2.ADJ || pc(degMidi(mode, absOf(N))) !== pc(first.midi)) continue;
        if (!best || q < best.q || (q === best.q && idNum(N.id) < idNum(best.N.id))) best = { N, q };
      }
      if (best) cands.push({ L, N: best.N, q: best.q });
    }
    cands.sort((a, b) => a.q - b.q || a.L.step - b.L.step || idNum(a.L.id) - idNum(b.L.id));
    const used = new Set(), taken = [];
    for (const c of cands) {
      if (taken.length >= F.SYM_MAX_LAP) break;
      if (used.has(c.N.id) || taken.some((s) => sdist(s, c.L.step) < F.SYM_GAP)) continue;
      used.add(c.N.id); taken.push(c.L.step);
      symAtLap[lap][c.L.step].push({ id: c.N.id, src: c.L.id, kind: c.N.kind, dt: 0, dtSec: 0, role: 'sym', voice: KIND_SOUND[c.N.kind].voice, midi: degMidi(mode, absOf(c.N)),
        vel: F.SYM_VEL * F.SYM_LAP[lap], pan: (c.N.band - 3.5) * 0.08, hold: 0, echo: 0, sus: F.SYM_SUS, primary: false });
    }
    fusionLog.sym[lap] = taken.length;
  }
  // B 余音按密度缩短（index.js sound() 里给所有音色套这个倍数）
  const densSus = C.ON && C.DENS ? Math.max(C.DENS_MIN, 1 - Math.max(0, sounding.length - C.DENS_FROM) * C.DENS_K) : 1;
  // 电平补偿：4 圈里「件 × 圈」变成伴唱的比例；补 LEVEL_DB × 比例（dB），index.js 乘到 DRIVE 上
  const backShare = lapN ? lapN.reduce((a, x) => a + x.at.flat().filter((n) => n.back).length, 0) / Math.max(1, 4 * sounding.length) : 0;
  const levelGain = 10 ** (Math.min(C.LEVEL_MAX_DB, C.LEVEL_DB * backShare) / 20);
  // 和声配色用的「这一拍立件有哪些音」：第 1、2 圈的并集（经过音两圈共用一个，两圈都不撞）；有指挥层时再并上每圈实际唱的音
  const propPcs = base.landing.map((arr, i) => new Set([...arr, ...hiN.landing[i], ...(lapN ? lapN.flatMap((x) => x.landing[i]) : [])].map((n) => pc(n.midi))));

  // 5. 和声配色（music3）：小下属只在「IV 段 → 下一段回到 I」的最后两拍、且这两拍立件里没有 A 时用；
  //    换和弦前最后一拍的后半拍，低音走一个经过音（同拍立件和它差半音就换另一侧，两侧都撞就不走）
  for (const x of raw) {
    x.borrow = false; x.pass = null;
    if (!x.chord) continue;
    const next = chordAround(x.seg, 1);
    if (mode === 'major' && x.chord === 'IV' && next === 'I') {
      const b = x.seg * SEG_BEATS;
      x.borrow = ![b + 2, b + 3].some((k) => propPcs[k].has(9) || (C.ON && C.BORROW_AVOID_G && propPcs[k].has(7)));
    }
    if (next && next !== x.chord) {
      const r0 = CH[x.chord][0], r1 = CH[next][0];
      const dir = r1 < r0 ? 1 : -1;
      const near = (sgn) => { for (let d = 1; d <= 2; d++) { const m = r1 + sgn * d; if (DIATONIC.includes(pc(m))) return m; } return null; };
      const pcs = propPcs[x.seg * SEG_BEATS + 3];
      const clash = (m) => [...pcs].some((q) => { const d = Math.abs(q - pc(m)) % 12; return d === 1 || d === 11; });
      for (const m of [near(dir), near(-dir)]) if (m != null && !clash(m)) { x.pass = m; break; }
    }
  }

  // 5b. 跟随音（M2，§2.5）：每件立件最多一个，按 FOLLOW_PRIORITY（炉边 > 点亮 > 倒影 > 暖意）取。
  //     默认落在立件之后 2 拍；那一拍已经有别的立件起音（含回声、已经排下的跟随音）就挪到 1.5 拍后；1.5 拍也占了就不放。
  //     音高只取落点那一段的「和弦 ∩ 五声」（小下属那两拍只剩 C）。第 2 圈不跟着升八度；第 4 圈不响（index.js）。
  const onsets = [];
  for (let i = 0; i < STEPS; i++) for (const n of notesAt[i]) {
    if (n.silent) continue;
    onsets.push(i + n.dt);
    for (let j = 1; j <= n.echo; j++) onsets.push(i + n.dt + ECHO_BEATS * j);
  }
  const wrapB = (x) => ((x % STEPS) + STEPS) % STEPS;
  const near = (list, t, tol) => list.some((q) => Math.abs(wrapB(q - t + 0.5 * STEPS) - 0.5 * STEPS) < tol);
  const setAt = (pos) => {
    const k = wrapB(Math.floor(pos + 1e-6)), x = raw[k >> 2];
    const ch = x.chord || x.ctxChord;
    const set = allowedPcs(ch, mode);
    if (x.borrow && (k & 3) >= 2) { const bset = allowedPcs('ivb', mode); for (const q of [...set]) if (!bset.has(q)) set.delete(q); }
    return set.size ? set : allowedPcs(ch, mode);
  };
  // 点亮的回声用光源的音色：小灯（暖）= 钢片琴；星星（冷）= 梳齿。接力的植物按它带的光调
  const lightVoice = (src, tone) => (src ? (src.kind === 'star' ? 'bell' : src.kind === 'lamp' ? 'celesta' : tone === 'cold' ? 'bell' : 'celesta') : tone === 'cold' ? 'bell' : 'celesta');
  const srcPitch = (src) => degMidi(mode, src.band + (src.kind === 'star' ? 5 : 0));
  const follows = Array.from({ length: STEPS }, () => []);
  const followOf = new Map();
  const placed = [];
  const fh = (x) => { x = (x ^ 0x5bd1e995) >>> 0; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 1000) / 1000; };
  for (const p of [...sounding].sort((a, b) => a.step - b.step || b.abs - a.abs)) {
    const isPlant = PLANTS.includes(p.kind);
    let rid = null, src = null;
    for (const r of FOLLOW_PRIORITY) {
      if (r === 'N17' && p.kind === 'snowman' && p.st.has('hearth')) { src = byId.get(p.partner.hearth) || null; rid = r; break; }
      if (r === 'N5' && isPlant && p.st.has('lit')) { src = byId.get(p.litBy) || null; rid = r; break; }
      if (r === 'N12' && (p.kind === 'lamp' || p.kind === 'star') && p.st.has('reflect')) { src = p; rid = r; break; }
      if (r === 'N6' && isPlant && p.st.has('warmth')) { src = null; rid = r; break; }
    }
    if (!rid) continue;
    const busy = (t) => near(onsets, t, 0.25) || near(placed, t, 0.25);
    let o = p.step + 2;
    if (busy(o)) { o = p.step + FOLLOW_SHIFT_BEATS; if (busy(o)) continue; }
    const pan = -(p.band - 3.5) * 0.08;
    const list = [];
    if (rid === 'N17' || rid === 'N5') {
      // 光源 / 灯回两声：从光源自己的音区起，往下走一步（都是和弦∩五声）
      const voice = rid === 'N17' ? 'celesta' : lightVoice(src, p.light);
      const tgt = src ? srcPitch(src) : degMidi(mode, p.band + 2);
      const a = nearestIn(setAt(o), tgt, 60, 93);
      if (a == null) continue;
      list.push({ dt: o - p.step, midi: a, vel: rid === 'N17' ? 0.4 : 0.36, voice });
      if (!busy(o + 1)) {
        const b = belowIn(setAt(o + 1), a, 55);
        if (b != null) list.push({ dt: o + 1 - p.step, midi: b, vel: rid === 'N17' ? 0.34 : 0.3, voice });
      }
    } else if (rid === 'N12') {
      // 倒影：乐句上下颠倒（绕主音镜像），用光源自己的音色做暗、低八度、轻
      const K = KIND_SOUND[p.kind];
      const ph = phraseOf(p.kind, p.abs);
      for (const x of ph) {
        const m = degMidi(mode, 2 * p.abs - x.deg) - 12;
        const q = nearestIn(setAt(o + x.dt), m, 40, 84);
        if (q != null) list.push({ dt: o - p.step + x.dt, midi: q, vel: (0.35 * x.v) / ph[0].v, voice: 'v2dark_' + K.voice, hold: x.hold * 0.5 });
      }
    } else if (rid === 'N6') {
      // 暖意：落一个钟琴高音（C6–A6），位置在后半拍
      const t = o + 0.25;
      const q = nearestIn(setAt(t), 84 + Math.floor(fh(p.step * 7 + p.band) * 10), 84, 93);
      if (q != null) list.push({ dt: t - p.step, midi: q, vel: 0.18, voice: 'glock' });
    }
    if (!list.length) continue;
    for (const x of list) {
      placed.push(p.step + x.dt);
      follows[p.step].push({ id: p.id, kind: p.kind, band: p.band, step: p.step, primary: false, dt: x.dt, dtSec: 0, rid, src: src ? src.id : null,
        role: rid === 'N17' ? 'hearth' : 'follow', voice: x.voice, midi: x.midi, vel: x.vel, pan, hold: x.hold || 0, echo: 0, first: x === list[0] });
    }
    followOf.set(p.id, rid);
  }
  // 5c. 装饰音（M2，进 index.js 的装饰发声池：同时 ≤ 3，手机上比伴奏先让位）
  //   N1 融雪：融了雪的小灯，下一段第 1 拍两声下行滴水（当段和弦∩五声里 C5–D6 最高的两个）
  //   映光（还没成极光时）：映亮冰的光源过线后半拍，一条很高的玻璃琴长音，全盒最多 2 条
  const decor = Array.from({ length: STEPS }, () => []);
  const dripSegs = new Set();
  for (const p of sounding) {
    if (!(p.kind === 'lamp' && p.st.has('melting'))) continue;
    const s2 = ((p.step >> 2) + 1) % SEGS;
    if (dripSegs.has(s2)) continue;
    dripSegs.add(s2);
    const b = s2 * SEG_BEATS, set = setAt(b);
    const a = nearestIn(set, 86, 72, 86), c = a != null ? belowIn(set, a, 72) : null;
    if (a == null || c == null) continue;
    decor[b].push({ id: p.id, rid: 'N1', dt: 0, voice: 'drop', midi: a, vel: 0.3, pan: 0.2, hold: 0, role: 'decor' });
    decor[b].push({ id: p.id, rid: 'N1', dt: 0.5, voice: 'drop', midi: c, vel: 0.24, pan: 0.28, hold: 0, role: 'decor', second: true });
  }
  // X-A 灯串：挂着灯串的小松（partner.string = 这串），树起音后 +½、+1 拍两下钢片琴，C6–C7 里从树主音往上数第 1、2 个「和弦 ∩ 五声」音
  //   （像灯一颗颗亮）；装饰池，第 2 圈不升，第 4 圈不响（只发事件）。同一棵树上的第二串只发事件
  const stringTop = new Map();   // 树 id → 灯串两下里高的那个音（树顶的星「叮」要在它上面）
  for (const L of props) {
    if (!C.X_SOUND || L.kind !== 'lights' || !L.hung) continue;
    const T = byId.get(L.partner.host);
    if (!T || T.kind !== 'tree') continue;
    const ev = { type: 'prop', id: L.id, kind: 'lights', band: L.band, step: L.step, silent: true, string: true, host: T.id };
    const lead = T.partner.string === L.id || T.partner.string == null;
    // 树主音移进 C6 那个八度，往上数两个可用音；C7 以上放不下两个就从低一个八度起数（仍在 C6–C7 里），两下一定往上走
    let base = degMidi(mode, T.abs);
    while (base < LIGHTS_LO) base += 12;
    const above = (set, from) => { for (let x = from + 1; x <= LIGHTS_HI; x++) if (set.has(pc(x))) return x; return null; };
    const sets = LIGHTS_DT.map((dt) => setAt(T.step + dt));
    let pair = null;
    for (const b0 of [base, base - 12, LIGHTS_LO - 1]) {
      const m1 = above(sets[0], b0), m2 = m1 != null ? above(sets[1], m1) : null;
      if (m1 != null && m2 != null) { pair = [m1, m2]; break; }
    }
    if (!pair) continue;
    for (const [j, dt] of LIGHTS_DT.entries()) {
      const m = pair[j];
      placed.push(T.step + dt);
      decor[T.step].push({ id: L.id, rid: 'lights', dt, voice: LIGHTS_VOICE, midi: m, vel: LIGHTS_VEL, pan: (T.band - 3.5) * 0.08 + 0.1, hold: 0, role: 'decor', kind: 'lights',
        sus: LIGHTS_SUS, bodyOk: true, lap4: 'drop', mute: !lead, ev: j === 0 ? ev : undefined });
      if (lead) stringTop.set(T.id, Math.max(stringTop.get(T.id) ?? 0, m));
    }
  }
  // S-p1 R6 树顶「叮」：每棵挂着星的小松，乐句之后加一个音——星原来的梳齿高音，树主音高八度，树起音后 1.5 拍
  //   （那一拍 ±¼ 拍内已有起音就挪到 2、2.5 拍；都占了仍放 1.5 拍，它同时是星的 prop 事件）；装饰发声池；第 2 圈不升、第 4 圈减半（index.js）
  for (const p of sounding) {
    if (p.kind !== 'tree' || p.partner.crown == null) continue;
    const star = byId.get(p.partner.crown);
    if (!star || !star.hung) continue;
    const busyAt = (t) => near(onsets, t, 0.25) || near(placed, t, 0.25);
    const dt = [FINIAL_DT, FINIAL_DT + 0.5, FINIAL_DT + 1].find((d) => !busyAt(p.step + d)) ?? FINIAL_DT;
    placed.push(p.step + dt);
    // 树也缠着灯串时，星的「叮」在灯串那两下上面（同一个音名往上提八度）：灯串、灯串、星，连成往上的一串（X-A §5）
    //   （取灯串高的那个音上面的下一个可用音，最高到 E7；放不下就退回原来的「树主音高八度」）
    let fm = degMidi(mode, p.abs) + 12;
    if (stringTop.has(p.id)) { const set = setAt(p.step + dt); for (let x = stringTop.get(p.id) + 1; x <= LIGHTS_HI + 4; x++) if (set.has(pc(x))) { fm = x; break; } }
    decor[p.step].push({ id: p.id, rid: 'finial', dt, voice: FINIAL_VOICE, midi: fm, vel: FINIAL_VEL, pan: (star.band - 3.5) * 0.08, hold: 0, role: 'decor',
      sus: FINIAL_SUS, finial: { id: star.id, band: star.band, step: star.step, host: p.id } });
  }
  // X-B 雪人对望（N19）：一个雪人唱（主音那一拍），对面那个在后八分答一个玻璃高音（C6–E6，当段和弦 ∩ 五声，力度为主音的 35%）。
  //   「问」= N19 的 anchor，「答」= 另一个：答「问」的那个音比「问」答别人时低一个可用音级，一问一答。装饰池，第 4 圈减半。
  //   排在小鸟前面：它是反应，同一个八分上和小鸟的「啾」撞了，让小鸟让
  const gazeAsk = new Set((R && R.reactions ? R.reactions : []).filter((r) => r.rid === 'N19').map((r) => r.anchor));
  for (const S of sounding) {
    if (!C.X_SOUND || S.kind !== 'snowman' || !S.st.has('gaze')) continue;
    const O = byId.get(S.partner.gaze);
    if (!O || O.silent) continue;
    const t = S.step + GAZE_DT, set = setAt(t);
    const q = nearestIn(set, GAZE_HI, GAZE_LO, GAZE_HI);
    if (q == null) continue;
    const m = gazeAsk.has(S.id) ? belowIn(set, q, GAZE_LO) ?? q : q;   // S 是「问」→ O 答得低一级
    const mute = near(placed, t, 0.25);   // 那个八分已经有跟随音 / 装饰音：只发事件（画面照样歪头），不叠音
    if (!mute) placed.push(t);
    decor[S.step].push({ id: O.id, rid: 'N19', dt: GAZE_DT, voice: 'glass', midi: m, vel: PROP_VEL * KIND_SOUND.snowman.notes[0][2] * GAZE_VEL, pan: (O.band - 3.5) * 0.08, hold: 0, role: 'decor', kind: 'snowman',
      bodyOk: true, mute, ev: { type: 'gaze', id: S.id, other: O.id } });
  }
  // X-A 小鸟：两声「啾啾」（正拍 + 后八分）。挂着 = 宿主起音后 +½ 拍答；在地上 = 自己的拍。
  //   一盒几只鸟第一声落在同一拍时只让第一只（规范序）叫，其余只发事件；那两个八分上已经有装饰音也只发事件；装饰池；第 4 圈不响（只发事件）
  const birdAt = new Set();
  for (const B of [...props].filter((q) => C.X_SOUND && q.kind === 'bird').sort((a, b) => idNum(a.id) - idNum(b.id))) {
    const H = B.hung ? byId.get(B.partner.host) : null;
    const at0 = H ? H.step + BIRD_ANSWER : B.step;
    const k = wrapB(at0);
    // 同拍规则：第一声落在同一拍的鸟只让第一只叫；那一拍 ±¼ 已经有跟随音 / 装饰音（对望的答音、灯串、树顶的星）也不叫，只发事件
    const mute = birdAt.has(k) || near(placed, at0, 0.25) || near(placed, at0 + 0.5, 0.25);
    birdAt.add(k);
    const ev = { type: 'prop', id: B.id, kind: 'bird', band: B.band, step: B.step, ...(H ? { host: H.id } : {}) };
    const s0 = H ? H.step : B.step, d0 = at0 - s0;
    const m1 = nearestIn(setAt(at0), BIRD_MIDI, BIRD_MIDI - 5, BIRD_MIDI + 4) ?? BIRD_MIDI;
    const set2 = setAt(at0 + 0.5);
    let m2 = null; for (let x = m1 + 1; x <= m1 + 5; x++) if (set2.has(pc(x))) { m2 = x; break; }
    for (const [j, [dt, m]] of [[d0, m1], [d0 + 0.5, m2 ?? m1]].entries()) {
      if (!mute) placed.push(s0 + dt);
      decor[s0].push({ id: B.id, rid: 'bird', dt, voice: BIRD_VOICE, midi: m, vel: BIRD_VEL * (j ? 0.85 : 1), pan: (B.band - 3.5) * 0.1, hold: 0, role: 'decor', kind: 'bird',
        lap4: 'drop', mute, ev: j === 0 ? ev : undefined });
    }
  }
  // X-B 小桥 / 踏石：曲子转到 bridge.step 那一拍的正拍，桥 = 一声干的空心木（无音高，冻上的更闷更短）；踏石 = 两下很轻的「嗒嗒」（正拍 + 后八分）。
  //   那一拍有立件起音（主音）就让位；装饰池；第 4 圈：桥减半，踏石只留第一下。不挂在立件上（id = null，换谱时不会被当成删掉的立件清掉）
  for (const b of (C.X_SOUND && R && Array.isArray(R.bridges) ? R.bridges : [])) {
    const k = wrapB(Math.round(b.step));
    if (sounding.some((q) => q.step === k)) continue;
    const ev = { type: 'bridge', key: b.key, kind: b.kind, frozen: !!b.frozen };
    if (b.kind === 'stones') {
      decor[k].push({ id: null, rid: 'bridge', dt: 0, voice: 'v2x_click', midi: 79, vel: STONE_VEL, pan: 0.05, hold: 0, role: 'decor', bodyOk: true, ev });
      decor[k].push({ id: null, rid: 'bridge', dt: 0.5, voice: 'v2x_click', midi: 76, vel: STONE_VEL * 0.8, pan: -0.05, hold: 0, role: 'decor', bodyOk: true, second: true });
    } else decor[k].push({ id: null, rid: 'bridge', dt: 0, voice: b.frozen ? 'v2x_knockf' : 'v2x_knock', midi: 67, vel: BRIDGE_VEL, pan: 0, hold: 0, role: 'decor', bodyOk: true, ev });
  }
  const top = R ? R.top || null : null;
  if (R && top !== 'aurora') {
    let n = 0;
    for (const p of [...sounding].sort((a, b) => a.step - b.step)) {
      if (!p.st.has('glint') || n >= 2) continue;
      const t = p.step + 0.5, m = nearestIn(setAt(t), degMidi(mode, p.band) + 24, 81, 93);
      if (m == null) continue;
      decor[p.step].push({ id: p.id, rid: 'glint', dt: 0.5, voice: 'v2harmonica', midi: m, vel: 0.32, pan: -0.3, hold: 2.5, role: 'decor' });
      n++;
    }
  }
  // N2：雪人起音（含乐句里每个音）的拍位置，冰段伴奏避开前后各半拍
  const snowOn = [];
  for (let i = 0; i < STEPS; i++) for (const n of notesAt[i]) if (n.kind === 'snowman') snowOn.push(i + n.dt);

  // 6. 第 3 圈：下行低音。每个有地面的段在 [40, 55] 里取一个和弦音（根音，或三音位 = CH 第 3 个音；V / VII 只用根音），
  //    比上一段的低音低；低到底就回到高处的根音。伴奏的根音和长音垫底的最低音都换成它
  {
    let prev = null;
    for (const x of raw) {
      x.bass3 = null;
      if (!x.chord) continue;
      const tones = CH[x.chord];
      const ok = new Set([pc(tones[0]), ...(x.chord === 'V' || x.chord === 'VII' ? [] : [pc(tones[2])])]);
      const cands = []; for (let m = 40; m <= 55; m++) if (ok.has(pc(m))) cands.push(m);
      const roots = cands.filter((m) => pc(m) === pc(tones[0]));
      const below = prev == null ? [] : cands.filter((m) => m < prev);
      x.bass3 = below.length ? below[below.length - 1] : roots[roots.length - 1];
      prev = x.bass3;
    }
  }

  // 7. 第 3 圈：对答（副旋律）。在每件立件的乐句之后、下一件之前的空档里，手摇铃轻轻答 1–2 个音：
  //    - 时值：乐句尾音后半拍起（串尾、后面空得多时隔一拍再起），每个音占一拍；下一件立件前半拍必须收住；
  //    - 音高：整圈连成一条级进的线（每个音和上一个答音差一级），方向和旋律相反（旋律往下一件走高，答句就往低走）；
  //      音区 G3–G4（音级 −2..3），到边就折回；第一个音从立件尾音折进这个音区；
  //    - 只落在有地面的段（留白的段不填），不和任何立件音（含回声、炉边）同时起音，力度比立件低；
  //    - 小下属那两拍不放 A；不跨过一圈的末尾（下一圈是第 4 圈，要干净）。
  const answers = Array.from({ length: STEPS }, () => []);
  const busy = [];
  for (let i = 0; i < STEPS; i++) for (const n of [...notesAt[i], ...follows[i]]) {
    if (n.silent) continue;
    busy.push(i + n.dt);
    for (let j = 1; j <= n.echo; j++) busy.push(i + n.dt + ECHO_BEATS * j);
  }
  const wrap = (x) => ((x % STEPS) + STEPS) % STEPS;
  const isBusy = (t) => busy.some((q) => { const d = Math.abs(wrap(q - t + 0.5 * STEPS) - 0.5 * STEPS); return d < 0.25; });
  const painted = (pos) => !!raw[wrap(Math.floor(pos + 1e-6)) >> 2].chord;
  const borrowAt = (pos) => { const k = wrap(Math.floor(pos + 1e-6)), x = raw[k >> 2]; return x.borrow && (k & 3) >= 2; };
  const A_LO = -2, A_HI = 3;
  const fold = (d) => { while (d > A_HI) d -= 5; while (d < A_LO) d += 5; return d; };
  const stepsSorted = [...new Set(sounding.map((p) => p.step))].sort((a, b) => a - b);
  const topAt = (s) => links.filter((l) => l.step === s).sort((a, b) => b.P - a.P)[0];
  if (anyGround && sounding.length) {
    let cur = null, lastDir = -1;
    for (const s of stepsSorted) {
      const L = topAt(s);
      const last = Math.max(...notesAt[s].filter((n) => n.id === L.id && n.role === 'prop').map((n) => n.dt));
      const room = Math.min(L.gap, STEPS) - 0.5;              // 下一件之前半拍收住
      const f0 = Math.ceil((last + (L.gap > LINK_BEATS ? 1 : 0.5)) * 2) / 2;
      const times = [f0, f0 + 1].filter((t) => t <= room + 1e-9); // 不跨进第 4 圈：按一首歌里的圈在 index.js 里筛
      if (!times.length) continue;
      const melDir = (L.T != null ? Math.sign(L.T - L.E) : 0) || Math.sign(L.E - L.P) || lastDir;
      let dir = -melDir;
      lastDir = melDir;
      for (const t of times) {
        if (!painted(s + t) || isBusy(s + t)) continue;
        let d = cur == null ? fold(L.E + dir) : cur + dir;
        if (d > A_HI || d < A_LO) { dir = -dir; d = cur + dir; }
        // 小下属那两拍不放 A（撞降 A）；C 项：也不放 G（G 和降 A 只差半音）
        const avoid = (q) => pc(degMidi(mode, q)) === 9 || (C.ON && C.BORROW_AVOID_G && pc(degMidi(mode, q)) === 7);
        if (borrowAt(s + t) && avoid(d)) {
          const first = d + (d - dir > A_HI || d + dir < A_LO ? -dir : dir);   // 原规则的一步
          d = [first, 2 * d - first, d + 2 * (first - d), d - 2 * (first - d)].find((q) => q >= A_LO && q <= A_HI && !avoid(q)) ?? first;
        }
        cur = d;
        answers[s].push({ id: null, dt: t, dtSec: 0, role: 'answer', voice: ANSWER_VOICE, midi: degMidi(mode, d), vel: 0.28, pan: 0.25, hold: 0, primary: false, echo: 0 });
      }
    }
  }

  // 8. 尾声（第六轮）：一首歌落在主和弦上（index.js 的 coda）；第 4 圈本身只剩垫底 + 低音 + 立件。
  //    dominant = 尾声前 3 拍的和弦（大调 V，小调 VII），tonic = 最后一拍
  const resolve = { chord: mode === 'major' ? 'I' : 'i', dominant: mode === 'major' ? 'V' : 'VII', midi: M.tonic };
  const bookend = bookendOf(props, mode);

  const wonder = R && top ? (R.wonders || []).find((w) => w.wid === top) || null : null;
  return { mode, wantMode, cover, tonic: M.tonic, anyGround, sectors: raw, streams, steps, props, notesAt, notesAtHi, notesAtLap, symAtLap: F.SYM ? symAtLap : null, fusionLog, fusion: F, answers, resolve, bookend, links,
    follows, followOf, decor, snowOn, top, wonder, react: !!R, giftContent, droppedPerLap: base.dropped,
    droppedByLap: lapN ? lapN.map((x) => x.dropped) : null, leadSets: leadSets ? leadSets.map((s) => [...s]) : null, densSus, levelGain, backShare,
    speed: score && Number.isInteger(score.speed) ? clamp(score.speed, 0, 2) : null };
}
