// 旋律版编曲器（E 线，docs/m2-contract-changes/E-melody-spec.md）。纯函数，不碰音频。
// 熟悉的圣诞旋律当主旋律（梳齿弹，永远在最上面、四圈一个音都不改），盒子只改「怎么编」（§4 对照表）。
// 参考实现 lab/review/round10-旋律/arrange.js 搬过来，输入换成真的 plan（buildPlan 的结果）+ score.react，
// 领唱集合用指挥层 conductLeads 的结果（plan.leadSets），补上 §5.9 的反应与扩展立件、§5.10 融合、§5.8 奇观。
// 输出 = 一首歌的事件表，时间用「拍位」（一圈 32，相对第 1 圈第 1 拍 B0，前奏为负），index.js 的 genBeat 按拍推进队列。
//
// 接口：
//   prepareMelody(score, plan, { keyShift? }) → M | null      score.song = 1..6 才有；M 是这首歌在这只盒子上的「谱面参数」
//   arrangeSong(M, plan, { laps, speed, react }) → A           整首（前奏 + laps 圈 + 收尾）的事件表，按 (laps, speed) 缓存在 M 上
//   arrangeLap(song, plan, j, opts) → A.laps[j]                 规格里点名的按圈接口（song = 歌号或 M）
//   boxFeatures(score, plan) → { snow, grass, …, n, k, top, terr, dug, keyShift }   选歌推荐 / 移调用
//   tuneOf(M) → music.tune 的内容；previewBarNotes / previewSongNotes → 试听用的音（秒）
import { STEPS, CONDUCTOR, GIFT_VOICE, conductWindows } from './score.js';
import { WONDER_LAP_LEVEL, GT, GRID, FOLLOW_PRIORITY, PLANTS } from '../contract.js';
import { parseSong, songById, suggestSong, SONG_IDS } from './songs.js';

const mod = (a, n) => ((a % n) + n) % n;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const EPS = 1e-6;
const cmpId = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);

// —— 声音重做（2026-12-08，docs/声音重做方案.html 第四、五节，候选 C）——
// 一把梳子：所有带音高的音都是 v2comb（G3–E7），各种立件靠「音区 + 花样 + 余音长短 + 力度」区分；管风琴垫底不要了（梳子拉不了长音）。
// 四圈不再是「同一个模板一圈圈加厚」：每首歌每圈一种织体（都是同一把梳子上别的齿在动），各圈电平差控制在 3 dB 以内。
// 圈计划的列：
//   mel 旋律力度；prop 立件系数；ground / gpat 地面伴奏的力度和疏密（地面定花样的规则照旧）；bass / bpat 低音齿（1 = 每小节一下，2 = 加末拍，'alt' = 每拍根 / 五交替的制音短齿）
//   duet 下方三度 / 六度的第二声部（duet6 = 优先六度；duetBars = [起, 止) 小节）；oct8 旋律上方八度的齿（oct8Bars = [[起, 止), …]）；answer 长音里高八度的回声
//   rich 小松多一个音；trem 长音用同音双齿快速轮拨（曼陀林）；pah 制音短齿的「恰」（pahAt = 'off' 每拍反拍 / 'beats' 每小节第 2、3 拍）
//   arp / arpPat 流动的分解和弦（每个 sub 一个音，arpPat = 从下往上取第几个和弦音）；orn 旋律上方八分音符的分解和弦装饰线
//   restEcho 乐句后的休止里放上一句末音的高八度回声；chromGrace 半音下行处的下方倚音
//   钟声颂专用：restBars 开头几小节只有固定音型；third / thirdFrom 从第几小节起叠上方三度；osti / ostiSec 固定音型低八度一直走；pedal 属和弦小节的属音连拨；bassUntil 低音走到第几小节为止
// 歌级：ritBars 拧满时最后几小节渐慢（默认 max(2 小节, 4 主拍)）；pick 拧 2 / 3 圈时从四圈里挑哪几圈的织体（tex）和哪几段旋律（form）；
//   trimDb 整首的电平微调（梳子总线输入，index.js），让 6 首都落在 −15 LUFS 一带。
const CV = 'v2comb';
const COMB_LO = 55, COMB_HI = 100;
const DEFAULT_ARR = Object.freeze({
  laps: [
    { name: '独白', mel: 0.50, prop: 0.72, ground: 0.7, gpat: 1, bass: 0.30, bpat: 1 },
    { name: '摇篮', mel: 0.52, prop: 0.84, ground: 1.0, gpat: 2, bass: 0.30, bpat: 2 },
    { name: '二重唱', mel: 0.55, prop: 0.84, ground: 0.7, gpat: 1, bass: 0.32, bpat: 2, duet: 0.36, answer: true, rich: true },
    { name: '远去', mel: 0.47, prop: 0.64, ground: 0, gpat: 1, bass: 0.26, bpat: 1, oct8: 0.28 },
  ],
  pick: { tex: { 2: [0, 2], 3: [0, 2, 3] }, form: { 2: [0, 3], 3: [0, 1, 3] } },
});
export const SONG_ARR = Object.freeze({
  silent: DEFAULT_ARR,
  jingle: {   // C 大调 2/4：副歌（蹦恰）→ 主歌（流动的分解和弦）→ 副歌（曼陀林轮拨 + 高八度）→ 副歌（力度不减，最后 4 小节渐慢）
    laps: [
      { name: '副歌·蹦恰', mel: 0.50, prop: 0.72, ground: 0.6, gpat: 1, bass: 0.30, bpat: 1, pah: 0.20, pahAt: 'off' },
      { name: '主歌·流动', mel: 0.52, prop: 0.82, ground: 0.6, gpat: 1, bass: 0.30, bpat: 1, arp: 0.17, arpPat: [0, 1, 2, 1] },
      { name: '副歌·曼陀林', mel: 0.52, prop: 0.80, ground: 0.6, gpat: 1, bass: 0.30, bpat: 1, trem: 0.30, oct8: 0.22, rich: true },
      { name: '副歌·尽', mel: 0.52, prop: 0.80, ground: 0.8, gpat: 2, bass: 0.30, bpat: 2, pah: 0.18, pahAt: 'off' },
    ],
    ritBars: 4,
    pick: { tex: { 2: [0, 2], 3: [0, 1, 2] }, form: { 2: [0, 2], 3: [0, 1, 2] } },
  },
  wewish: {   // D 大调 3/4：华尔兹低音 → 加第 2、3 拍的制音短和弦音 → 前 8 小节高八度、「Good tidings」8 小节下方三度 → 上方八分音符装饰线
    laps: [
      { name: '华尔兹', mel: 0.50, prop: 0.72, ground: 0.7, gpat: 1, bass: 0.30, bpat: 1 },
      { name: '蹦恰恰', mel: 0.52, prop: 0.82, ground: 0.6, gpat: 1, bass: 0.30, bpat: 1, pah: 0.19, pahAt: 'beats' },
      { name: '祝福', mel: 0.54, prop: 0.82, ground: 0.7, gpat: 1, bass: 0.31, bpat: 1, oct8: 0.24, oct8Bars: [[0, 8]], duet: 0.34, duetBars: [8, 16], rich: true },
      { name: '装饰', mel: 0.50, prop: 0.72, ground: 0.4, gpat: 1, bass: 0.29, bpat: 1, orn: 0.19 },
    ],
    pick: { tex: { 2: [0, 2], 3: [0, 2, 3] }, form: { 2: [0, 3], 3: [0, 1, 3] } },
    trimDb: -1.0,   // 四分音符一路走、织体密：整首比别的歌响约 1 dB，压回 −15 LUFS 一带
  },
  sugar: {   // e 小调（原和声）：A 制音短齿拨弦 → B 下行模进每句后高八度回声 → A 上方高八度 + 半音下行的倚音 → B 只剩正拍
    laps: [
      { name: 'A·拨弦', mel: 0.53, prop: 0.76, ground: 0.7, gpat: 1, bass: 0.30, bpat: 'alt' },
      { name: 'B·回声', mel: 0.52, prop: 0.82, ground: 0.8, gpat: 2, bass: 0.30, bpat: 1, restEcho: 0.26 },
      { name: 'A·高八度', mel: 0.52, prop: 0.80, ground: 0.6, gpat: 1, bass: 0.28, bpat: 'alt', oct8: 0.20, chromGrace: 0.2 },
      { name: 'B·正拍', mel: 0.55, prop: 0.76, ground: 0.75, gpat: 1, bass: 0.32, bpat: 1 },
    ],
    pick: { tex: { 2: [0, 1], 3: [0, 1, 2] }, form: { 2: [0, 1], 3: [0, 1, 2] } },
  },
  carol: {   // c 小调 3/4：钟声起 → 叠上三度 → 众钟齐鸣 → 只剩钟声
    laps: [
      { name: '钟声起', mel: 0.50, prop: 0.70, ground: 0.7, gpat: 1, bass: 0.30, bpat: 1, restBars: 4 },
      { name: '叠上三度', mel: 0.50, prop: 0.82, ground: 1.0, gpat: 2, bass: 0.30, bpat: 1, third: 0.30, thirdFrom: 8 },
      { name: '众钟齐鸣', mel: 0.54, prop: 0.84, ground: 0.7, gpat: 1, bass: 0.32, bpat: 1, osti: 0.28, ostiSec: 'A', pedal: 0.22, rich: true },
      { name: '只剩钟声', mel: 0.50, prop: 0.62, ground: 0, gpat: 1, bass: 0.28, bpat: 1, bassUntil: 12 },
    ],
    pick: { tex: { 2: [0, 1], 3: [0, 2, 3] }, form: { 2: [0, 1], 3: [0, 2, 3] } },
  },
  green: {   // a 小调 6/8：A 琉特琴式分解和弦 → B 最高两句加高八度 → A 下方六度第二声部 → B 只剩低音
    laps: [
      { name: 'A·琉特', mel: 0.50, prop: 0.72, ground: 0.5, gpat: 1, bass: 0.30, bpat: 1, arp: 0.17, arpPat: [0, 1, 2] },
      { name: 'B·高八度', mel: 0.52, prop: 0.82, ground: 0.8, gpat: 2, bass: 0.30, bpat: 2, oct8: 0.26, oct8Bars: [[0, 2], [4, 6]] },
      { name: 'A·六度', mel: 0.52, prop: 0.80, ground: 0.6, gpat: 1, bass: 0.30, bpat: 2, duet: 0.30, duet6: true, rich: true },
      { name: 'B·只剩低音', mel: 0.54, prop: 0.70, ground: 0, gpat: 1, bass: 0.32, bpat: 2 },
    ],
    pick: { tex: { 2: [0, 1], 3: [0, 1, 2] }, form: { 2: [0, 1], 3: [0, 1, 2] } },
  },
});
/** 这首歌的编配表（没写的歌用通用表） */
export const arrOf = (M) => SONG_ARR[SONG_IDS[M.id]] || DEFAULT_ARR;
/** 平安夜那张四圈表（通用表），给自测 / 文档用 */
export const MEL_LAP = Object.freeze(DEFAULT_ARR.laps.map((x) => Object.freeze({ ...x })));
/** 拧 laps 圈时用四圈里的哪几圈（tex = 织体，form = 旋律段）。4 圈 = 全部；1 圈 = 排练编配（第 1 段旋律） */
export function lapPick(M, laps, what = 'tex') {
  if (laps >= 4) return [0, 1, 2, 3];
  if (laps <= 1) return [0];
  return arrOf(M).pick[what][laps];
}
/** 拧满时最后渐慢的长度（unit）：歌里写了 ritBars 就按它，否则 max(2 小节, 4 主拍) */
export function ritUnits(S, id) { const A = SONG_ARR[SONG_IDS[id]]; return A && A.ritBars ? A.ritBars * S.bar : Math.max(2 * S.bar, 4 * S.beat); }
/** 轻拧一圈的排练编配（§3.2）：立件放到台前，伴奏完整 */
export const LAP_REHEARSAL = Object.freeze({ name: '排练', mel: 0.50, prop: 1.0, ground: 1.0, gpat: 2, bass: 0.28, bpat: 2 });
export const MEL_DRIVE = 1.0;        // 旋律版进压限器前的增益（只管不走梳子的那几样：小鸟、小桥、教堂钟、棘轮）；件多时的 levelGain 也接到梳子总线上（index.js）
/** 已取消（第 3 圈跟唱拿掉了，位置给了第二声部）；留着空函数，旧的试听脚本还会调 */
export function __setSingVel() {}
export const BACK_VEL = 0.6, BACK_SUS = 0.45;   // 伴唱：只弹第 1 个音，力度 ×0.6，余音 0.45
export const DECOR_MAX_VEL = 0.30;   // 装饰席位 / 高过旋律的音，力度一律夹到 ≤ 0.30
const EVE_BELL_VEL = 0.46, SLEIGH_VEL = 0.12;
const SIG_VOICE = { tree: CV, lamp: CV, snowman: CV, gift: CV, star: CV, lily: CV, stone: CV };
const FIG_VOICE = SIG_VOICE;
const DECOR_KINDS = new Set(['star', 'lily', 'snowman']);   // 装饰席位的立件（§6.1）
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
/** 旋律那一族（不算伴奏预算、不受「高过旋律就压到 0.30」管）：旋律、八度、倚音、前奏 / 收尾，以及新加的第二声部 / 上方三度 / 固定音型 / 曼陀林轮拨 / 休止里的回声 / 发条走完的尾巴 */
export const MEL_FAMILY = new Set(['mel', 'mel8', 'grace', 'intro', 'coda', 'duet', 'counter', 'osti', 'trem', 'echo8', 'rundown']);
/** 旋律之外的「线」：不一定是和弦音（经过音），但不许和当时的旋律差小二度（自测按这个查） */
export const LINE_ROLES = new Set(['duet', 'counter', 'osti', 'mel8', 'echo8']);

/** 和弦名移调：'Gm/F' + 5 → 'Cm/Bb' */
function chordName(sym, T) {
  const m = /^([A-G][#b]?)(m7|maj7|m|7|dim)?(?:\/([A-G][#b]?))?$/.exec(sym);
  const pc = (s) => mod({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[s[0]] + (s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0) + T, 12);
  return NAMES[pc(m[1])] + (m[2] || '') + (m[3] ? '/' + NAMES[pc(m[3])] : '');
}

// —— 盒子的特征（§8.1 推荐、§4 移调）——
/**
 * snow / grass / water / path / ice / flower = 各自占「刷过的格子」的比例（花算进 grass，flower 另给；融水算水）；
 * terr = 台地格占比、dug = 挖低的水格占比（都相对刷过的格子）；keyShift = clamp(round(6·terr) − round(4·dug), −2, +3)。
 * 有 score.react 时按求值结果的有效地面数格子；dug 要 score.grid（codec3 粗网格，符号 = 种类 × 3 + 高度级），没有就当 0。
 * 没有 react 时（旧测试谱）沿 32 条线 × 24 个半径采样 score.ground.sample。
 */
export function boxFeatures(score, plan) {
  const R = score && score.react && score.react.ground && score.react.ground.length === GRID * GRID ? score.react : null;
  const c = { grass: 0, flower: 0, snow: 0, water: 0, path: 0, ice: 0 };
  let painted = 0, terr = 0, dug = 0;
  if (R) {
    const G = score.grid && score.grid.length === GRID * GRID ? score.grid : null;
    for (let n = 0; n < GRID * GRID; n++) {
      const name = GT[R.ground[n]];
      if (!name || name === 'none') continue;
      painted++;
      if (name === 'flower') { c.flower++; c.grass++; } else c[name === 'melt' ? 'water' : name]++;
      if (R.terrace && R.terrace[n] === 1) terr++;
      if (G && G[n] !== 255 && G[n] % 3 === 2 && (name === 'water' || name === 'melt' || name === 'ice')) dug++;
    }
  } else if (score && score.ground && typeof score.ground.sample === 'function') {
    for (let k = 0; k < STEPS; k++) for (let i = 0; i < 24; i++) {
      const r = 0.25 + ((i + 0.5) * 6.7) / 24, th = (k * 2 * Math.PI) / STEPS;
      let s = null;
      try { s = score.ground.sample(r, th); } catch (e) { s = null; }
      const t = s && s.type;
      if (!t || t === 'none' || !(t in c)) continue;
      painted++;
      if (t === 'flower') { c.flower++; c.grass++; } else c[t]++;
      if (s.terrace) terr++;
    }
  }
  const P = Math.max(1, painted), f = {};
  for (const k of Object.keys(c)) f[k] = painted ? c[k] / P : 0;
  const props = (plan && plan.props) || [];
  const k = {};
  for (const p of props) k[p.kind] = (k[p.kind] || 0) + 1;
  if (R && Array.isArray(R.bridges)) k.bridge = R.bridges.length;
  f.n = props.filter((p) => !p.silent).length;
  f.k = k;
  f.top = (plan && plan.top) || null;
  f.terr = painted ? terr / P : 0;
  f.dug = painted ? dug / P : 0;
  f.keyShift = clamp(Math.round(6 * f.terr) - Math.round(4 * f.dug), -2, 3);
  return f;
}

/** 歌在这只盒子上的谱面参数。score.song 不是 1..6 → null（走老的生成式） */
export function prepareMelody(score, plan, o = {}) {
  const id = score && score.song != null ? Math.round(+score.song) : 0;
  const raw = songById(id);
  if (!raw) return null;
  const S = parseSong(raw);
  const features = boxFeatures(score, plan);
  const keyShift = o.keyShift ?? features.keyShift;
  // [声音重做] 和声固定用原曲的：大调曲用 warm（原和声），小调曲（钟声颂 / 糖梅仙子 / 绿袖子）用 cold（原和声）。
  //   雪多的盒子不再把大调曲配成关系小调、暖盒也不再把小调曲配成关系大调；盒子的冷暖改由伴奏的音区和疏密表达（地面花样）
  const mode = S.home === 'minor' ? 'cold' : 'warm';
  const M = { id, S, name: raw.name, keyShift, T: S.transpose + keyShift, mode, features, suggest: suggestSong(features), react: (score && score.react) || null, cache: new Map() };
  const last = lapTables(M, 4).lapCh[3];
  const fin = last[last.length - 1];
  M.tonicPc = fin.root;
  M.keyMinor = S.home === 'minor' ? mode === 'cold' : fin.minor;
  M.key = NAMES[M.tonicPc] + (M.keyMinor ? 'm' : '');
  return M;
}

/** 每圈的旋律与和声（最后一圈换结尾；laps = 1 时那一圈就是最后一圈）。laps = 1–4：按 lapPick 挑 form 里的哪几段 */
function lapTables(M, laps) {
  const S = M.S, form = lapPick(M, laps, 'form').map((k) => S.form[k]), T = M.T, md = M.mode;
  const lapMel = [], lapCh = [];
  for (let j = 0; j < laps; j++) {
    const sec = S.sec[form[j]];
    let mel = sec.mel, ch = sec[md];
    if (j === laps - 1 && S.end) {
      mel = mel.filter((n) => n.u < S.end.from - EPS).concat(S.end.mel);
      ch = ch.filter((c) => c.u < S.end.from - EPS).map((c) => (c.u + c.d > S.end.from ? { ...c, d: S.end.from - c.u } : c)).concat(S.end[md]);
    }
    lapMel.push(mel.map((n) => ({ ...n, midi: n.midi + T })));
    lapCh.push(ch.map((c) => ({ ...c, name: chordName(c.sym, T), root: mod(c.root + T, 12), bass: mod(c.bass + T, 12),
      tri: c.iv.slice(0, 3).map((x) => mod(c.root + T + x, 12)), all: c.iv.map((x) => mod(c.root + T + x, 12)) })));
  }
  return { form, lapMel, lapCh };
}

/** music.tune（§9）：小节线 / 乐句的拍位等 */
export function tuneOf(M) {
  if (!M) return null;
  const S = M.S, L = S.lapUnits, bars = Math.round(L / S.bar), st = (u) => +((u * STEPS) / L).toFixed(6);
  const introU = S.intro.type === 'quote' ? S.intro.to - S.intro.from : S.intro.bars * S.bar;
  return {
    id: M.id, name: M.name, bars, barSteps: Array.from({ length: bars }, (_, i) => st(i * S.bar)),
    phraseSteps: Array.from({ length: Math.ceil(bars / 4) }, (_, i) => st(i * 4 * S.bar)),
    lapSeconds: [...S.lapSeconds], key: M.key, mode: M.mode, keyShift: M.keyShift, introSteps: st(introU),
  };
}

/**
 * 编一整首。o = { laps: 1..4, speed: 0..2, react }。返回
 *   { L, I（前奏拍位数）, events（按 x 排序；x = 相对 B0 的拍位）, ritFrom（渐慢起点，相对 B0）, ritTo（渐慢的终点速度倍数：拧满 0.45，没拧满 0.3）,
 *     runDown（没拧满 = 发条走完：唱完这几圈后走进下一句、停在乐句中间）, lastMelX（最后一个旋律音）, endX（终点：拧满 = laps × 32；没拧满再加尾巴，整数拍位）,
 *     stages（每圈用的是四圈里的哪一圈的织体，0..3）,
 *     laps: [每圈的事件], leadSets, dropped, count, melK }
 * 事件：{ x, kind: 'note', cls, n, dtSec?, ans?, lapTok? } / { x, kind: 'bar', bar, lap } / { x, kind: 'giftLid', id, lapTok }（声音重做后不再有垫底 padT、极光长音 aur）
 */
export function arrangeSong(M, plan, o = {}) {
  const laps = clamp(Math.round(o.laps ?? 4) || 4, 1, 4), speed = clamp(o.speed ?? 1, 0, 2);
  const key = laps + ':' + speed;
  if (M.cache.has(key)) return M.cache.get(key);
  const A = arrange(M, plan, { laps, speed, react: o.react ?? M.react });
  M.cache.set(key, A);
  return A;
}
/** 规格 §10 点名的按圈接口：第 j 圈的事件表（拍位相对第 1 圈第 1 拍） */
export function arrangeLap(song, plan, j, opts = {}) {
  const M = song && song.S ? song : prepareMelody({ ...(opts.score || {}), song: typeof song === 'number' ? song : song.id }, plan, opts);
  if (!M) return [];
  return arrangeSong(M, plan, opts).laps[j] || [];
}

/** 编曲器的共用工具（整首和试听都用） */
function context(M, plan, laps, speed) {
  const S = M.S, L = S.lapUnits, bar = S.bar, beat = S.beat, sub = S.sub, pulse = S.pulse;
  const { lapMel, lapCh } = lapTables(M, laps);
  const chordAt = (j, u) => { const C = lapCh[j]; let r = C[0]; for (const c of C) { if (c.u <= u + EPS) r = c; else break; } return r; };
  /** u 时刻正在响的旋律音（休止就取半个主拍内马上要起的）；都没有 = null */
  const melNoteAt = (j, u, near = beat / 2) => {
    let cur = null;
    for (const n of lapMel[j] || []) { if (n.u <= u + EPS && u < n.u + n.d - EPS) cur = n; else if (!cur && n.u > u && n.u - u <= near) { cur = n; break; } }
    return cur;
  };
  const melAt = (j, u) => { const n = melNoteAt(j, u); return n ? n.midi : null; };
  const melRate = Math.max(...lapMel.map((m) => m.length)) / S.lapSeconds[speed];
  const melK = clamp((2.6 / melRate) ** 0.3, 0.72, 1);
  const tones = (ch, lo, hi) => { const r = []; for (let m = lo; m <= hi; m++) if (ch.tri.includes(mod(m, 12))) r.push(m); return r; };
  const clash = (m, mel) => mel != null && [1, 11].includes(mod(m - mel, 12));
  /** §6.2 取音：[lo, hi] 里的三和弦音，不撞旋律小二度，below 时 ≤ 旋律 − 3；没有就下限放低一个八度再找；取离 target 最近的 */
  function pick(ch, target, lo, hi, mel, below = true) {
    const ok = (m) => !clash(m, mel) && (!below || mel == null || m <= mel - 3);
    let c = tones(ch, lo, hi).filter(ok);
    if (!c.length) c = tones(ch, lo - 12, hi).filter(ok);
    if (!c.length) return null;
    return c.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
  }
  const nextUp = (ch, m, cap) => { for (let x = m + 1; x <= cap; x++) if (ch.tri.includes(mod(x, 12))) return x; return null; };
  const nextDown = (ch, m, lo) => { for (let x = m - 1; x >= lo; x--) if (ch.tri.includes(mod(x, 12))) return x; return null; };
  const uOf = (step) => { const q = Math.round(((step / STEPS) * L) / pulse) * pulse; return q >= L - EPS ? L - pulse : q; };
  const snap = (u) => Math.round(u / pulse) * pulse;
  const sectors = (plan && plan.sectors) || [];
  const sectorAt = (u) => sectors[clamp(Math.floor((mod(u, L) / L) * 8), 0, 7)] || { type: 'none' };
  const groundOf = (sec) => (!sec || sec.type === 'none' ? 'none' : sec.display === 'flower' ? 'flower' : sec.type);

  /**
   * 一件立件的花样（§5.5 → 声音重做第六节）。都是同一把梳子：靠「音区 + 花样 + 余音长短 + 力度」区分。
   * 返回 [{ du, voice, midi, v, hold（unit）, sus? }]（基础力度，未乘圈系数 / 伴唱系数）。lead = 领唱（弹全部）。
   * p = { kind, band, st?: Set }；j = 第几圈；u = 吸附后的位置；P = 圈计划（rich = 小松多一个音）
   */
  function figure(p, j, u, lead, P) {
    const ch = chordAt(j, u), mel = melAt(j, u), out = [];
    const add = (du, midi, v, sus = undefined) => { if (midi != null && u + du < L - EPS) out.push({ du, voice: CV, midi: midi < COMB_LO ? midi + 12 : midi, v, hold: 0, sus }); };
    const lowT = (x) => COMB_LO + mod(x - COMB_LO, 12);   // 低音齿 G3–F♯4
    const grown = !!(p.st && p.st.has('grown'));
    switch (p.kind) {
      case 'tree': {   // 小松：中音区 G3–G5 的上行分解和弦，往上 2 个（rich 的那一圈 3 个；滋长再多 1 个），每隔 sub，不超过旋律 − 3
        let m = pick(ch, 57 + p.band * 2.2, 55, 72, mel);
        add(0, m, 0.44);
        if (lead) for (let i = 1; i <= (P.rich ? 3 : 2) + (grown ? 1 : 0) && m != null; i++) {
          const c2 = chordAt(j, u + i * sub), me2 = melAt(j, u + i * sub);
          m = nextUp(c2, m, Math.min(79, (me2 ?? 80) - 3));
          if (m != null && !clash(m, me2)) add(i * sub, m, 0.36);
        }
        break;
      }
      case 'lamp': {   // 小灯：旋律下方的和弦音（靠里三度，靠外六度到八度），自然余音；领唱 1 主拍后再一个
        const m = pick(ch, (mel ?? 76) - 3 - (7 - p.band), 57, 84, mel);
        add(0, m, 0.40);
        if (lead) { const u2 = u + beat, me2 = melAt(j, u2); add(beat, pick(chordAt(j, u2), (me2 ?? 76) - 3 - (7 - p.band), 57, 84, me2), 0.32); }
        break;
      }
      case 'snowman': {   // 雪人：旋律上方 +3…+14 的和弦音（≤ A6），取离 +7 最近的；够不着取下方 −5 附近。领唱 2 主拍后往下一个。高音齿本来就短，轻
        let m = pick(ch, (mel ?? 76) + 7, (mel ?? 76) + 3, Math.min((mel ?? 76) + 14, 93), mel, false);
        if (m == null) m = pick(ch, (mel ?? 76) - 5, 60, 84, mel);
        add(0, m, 0.28);
        if (lead && m != null) { const u2 = u + beat * 2, c2 = chordAt(j, u2), me2 = melAt(j, u2); const m2 = nextDown(c2, m + 1, 60); if (m2 != null && !clash(m2, me2)) add(beat * 2, m2, 0.22); }
        break;
      }
      case 'gift': {   // 礼物「咚」= 制音的低音齿（G3–F♯4，余音压到 0.28）+ 领唱 sub 后一个中音区和弦音
        add(0, lowT(ch.bass), 0.46, 0.28);
        if (lead) add(sub, pick(chordAt(j, u + sub), 64 + p.band, 57, 76, melAt(j, u + sub)), 0.38);
        break;
      }
      case 'star': {   // 星星：C6 以上最高的几根齿，旋律上方 ≥ +5；领唱 sub/2 后再高一个（倚音式的两连），很轻
        const m = pick(ch, 88 + p.band, Math.max(84, (mel ?? 76) + 5), COMB_HI, mel, false);
        add(0, m, 0.26);
        if (lead && m != null) { const u2 = u + sub / 2, c2 = chordAt(j, u2), me2 = melAt(j, u2), m2 = nextUp(c2, m, COMB_HI); if (m2 != null && !clash(m2, me2)) add(sub / 2, m2, 0.2); }
        break;
      }
      case 'lily': {   // 铃兰：G5–C7 的和弦音，领唱三连音往下两个（滋长再多一个），很轻
        let m = pick(ch, 86 + p.band, Math.max(79, (mel ?? 76) + 3), 96, mel, false);
        add(0, m, 0.26);
        if (lead) for (let i = 1; i <= 2 + (grown ? 1 : 0) && m != null; i++) {
          const u2 = u + (i * beat) / 3, c2 = chordAt(j, u2), me2 = melAt(j, u2);
          m = nextDown(c2, m, Math.max(72, (me2 ?? 60) + 2));
          if (m != null && !clash(m, me2)) add((i * beat) / 3, m, 0.2);
        }
        break;
      }
      case 'stone': {   // 石头：E4–C6 的和弦音，同一个音连拨两下，余音压到 0.25（最干的「嗒嗒」）
        const m = pick(ch, 70 + p.band, 64, 84, mel, false);
        add(0, m, 0.32, 0.25);
        if (lead && m != null) {   // 第二下同一个音；那时和弦变了 / 撞旋律就挪到最近的和弦音
          const c2 = chordAt(j, u + sub), me2 = melAt(j, u + sub);
          add(sub, c2.tri.includes(mod(m, 12)) && !clash(m, me2) ? m : pick(c2, m, 64, 84, me2, false), 0.2, 0.25);
        }
        break;
      }
      default:
    }
    // N4 挂霜：余音再乘 0.7（更干、更脆）
    if (p.st && p.st.has('frost')) out.forEach((x) => { x.sus = (x.sus ?? 1) * 0.7; });
    // N1 融雪：小灯的第 2 个音换成「滴水」= 很短的高一个八度的齿
    if (p.kind === 'lamp' && p.st && p.st.has('melting') && out[1]) { const x = out[1]; x.melt = true; x.sus = 0.3; if (x.midi + 12 <= COMB_HI) x.midi += 12; }
    return out;
  }
  return { S, L, bar, beat, sub, pulse, lapMel, lapCh, chordAt, melNoteAt, melAt, melK, tones, clash, pick, nextUp, nextDown, uOf, snap, sectorAt, groundOf, figure };
}

function arrange(M, plan, { laps, speed, react }) {
  const X = context(M, plan, laps, speed);
  const { S, L, bar, beat, sub, pulse, lapMel, lapCh, chordAt, melNoteAt, melAt, melK, tones, clash, pick, nextUp, nextDown, uOf, snap, sectorAt, groundOf, figure } = X;
  // [声音重做] 拧几圈唱几圈：texPick[j] = 第 j 圈用四圈里哪一圈的织体（也决定领唱席位、奇观强度、对外的 stage）
  const texPick = lapPick(M, laps, 'tex'), ARR = arrOf(M);
  const bpb = Math.round(bar / beat), plans = laps === 1 ? [LAP_REHEARSAL] : texPick.map((k) => ARR.laps[k]);
  const F = (plan && plan.fusion) || {};
  const R = react || null;
  const top = (plan && plan.top) || null;
  const wonder = top === 'eve' || top === 'festive' || top === 'aurora' ? top : null;
  const props = (plan && plan.props) || [];
  const byId = new Map(props.map((p) => [p.id, p]));
  const sounding = props.filter((p) => !p.silent);   // 指挥层的那一批（挂上的星、灯串、小鸟、小住客不在里面）
  const leadSets = plan && plan.leadSets ? plan.leadSets.map((s) => new Set(s)) : null;
  const cjOf = (j) => (laps === 1 ? 1 : texPick[j]);
  const isLead = (p, j) => !leadSets || leadSets[cjOf(j)].has(p.id);
  const { SAME_WIN } = conductWindows(sounding.length, CONDUCTOR);
  const sdist = (a, b) => { const d = Math.abs(a - b) % STEPS; return Math.min(d, STEPS - d); };
  const painted = (plan && plan.anyGround) || false;
  const ev = [];
  const push = (e) => { ev.push({ dt: 0, pan: 0, hold: 0, pri: 1, ...e }); return ev[ev.length - 1]; };
  const melVoices = new Set();
  for (const m of lapMel.flat()) melVoices.add(m.midi);
  const lastLap = laps - 1, runDown = laps < 4;
  const isLastBar = (j, u) => j === lastLap && laps > 1 && u >= L - bar - EPS;
  const step = (u) => (u * STEPS) / L;
  const lvlOf = (j) => WONDER_LAP_LEVEL[laps === 1 ? 1 : texPick[j]] ?? 0.5;
  const stageOf = (j) => (laps === 1 ? 0 : texPick[j]);
  const inBars = (ranges, u) => !ranges || ranges.some(([a, b]) => { const bn = Math.floor(u / bar + EPS); return bn >= a && bn < b; });
  const lit = (u) => sectorAt(u).type !== 'none';   // 刷过的段（留白段只有旋律）
  const scale = (M.keyMinor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map((x) => mod(M.tonicPc + x, 12));
  const stepIn = (m0, n) => { let x = m0, k = 0; const d = Math.sign(n); while (k < Math.abs(n)) { x += d; if (scale.includes(mod(x, 12))) k++; } return x; };   // 沿音阶走 n 级
  const fit = (m0, ch) => (ch.all.includes(mod(m0, 12)) || !ch.all.some((q) => [1, 11].includes(mod(m0 - q, 12))) ? m0 : ch.all.includes(mod(m0 + 1, 12)) ? m0 + 1 : m0 - 1);   // 离和弦音只差半音：让到和弦音上
  // 小鸟：它后面第一个不短于 sub 的旋律音前 70 ms 加一个倚音
  const graceAt = new Set();

  // —— 逐圈生成 ——
  for (let j = 0; j < laps; j++) {
    const P = plans[j], base = j * L, mel = lapMel[j], last = j === lastLap && laps > 1, lvl = lvlOf(j);
    const fade = stageOf(j) === 3;   // 「远去」那一圈（第 4 圈的织体）：跟随音不响、装饰减半
    for (let b = 0; b < Math.round(L / bar); b++) push({ U: base + b * bar, kind: 'bar', bar: b, lap: j });
    for (const p of props) if (p.kind === 'bird') {
      const H = p.hung ? byId.get(p.partner && p.partner.host) : null;
      const u = H ? uOf(H.step) + sub : uOf(p.step);
      const nx = mel.find((m) => m.u >= u - EPS && m.d >= sub - EPS);
      if (nx) graceAt.add(j + ':' + nx.u);
    }
    // 旋律：梳齿，永远放行（留白段也在）；上方八度的齿（oct8，超出 E7 就不加）、曼陀林轮拨、休止里的回声、半音下行的倚音只在刷过的段
    mel.forEach((m, i) => {
      push({ U: base + m.u, voice: CV, midi: m.midi, vel: P.mel * melK, role: 'mel', cls: 'mel', pri: 9, lap: j });
      const on = lit(m.u);
      if (P.oct8 && on && inBars(P.oct8Bars, m.u) && m.midi + 12 <= COMB_HI) push({ U: base + m.u, voice: CV, midi: m.midi + 12, vel: P.oct8 * melK, role: 'mel8', cls: 'fig', pri: 9, lap: j });
      if (P.trem && on && m.d >= beat - EPS) {
        // 曼陀林：长音用同音双齿快速轮拨（每 sub/2 一下，越来越轻），最后留半个 sub
        for (let q = 1; q * (sub / 2) < m.d - sub / 2 + EPS; q++) push({ U: base + m.u + q * (sub / 2), voice: CV, midi: m.midi, vel: P.trem * melK * Math.max(0.6, 1 - 0.05 * q), role: 'trem', cls: 'fig', pri: 8.6, lap: j, sus: 0.6 });
      }
      if (P.chromGrace && on && i > 0 && mel[i - 1].midi - m.midi === 1 && m.d >= sub / 2 - EPS) push({ U: base + m.u, dt: -0.06, voice: CV, midi: m.midi - 1, vel: P.chromGrace * melK, role: 'grace', cls: 'fig', pri: 8.6, lap: j, sus: 0.4 });
      if (P.restEcho && on) {
        // 乐句后面的休止里：这一句的末音（撞下一句的头就换成这一句的头音）高八度回一声
        const nxt = mel[i + 1], endU = m.u + m.d, rest = (nxt ? nxt.u : L) - endU;
        if (rest >= sub - EPS && endU < L - EPS) {
          let i0 = i; while (i0 > 0 && Math.abs(mel[i0 - 1].u + mel[i0 - 1].d - mel[i0].u) < EPS) i0--;
          const me2 = melAt(j, endU), e8 = [m.midi + 12, mel[i0].midi + 12].find((x) => x <= COMB_HI && !clash(x, me2));
          if (e8 != null) push({ U: base + endU, voice: CV, midi: e8, vel: P.restEcho * melK, role: 'echo8', cls: 'fig', pri: 8.5, lap: j, sus: 0.7 });
        }
      }
      if (graceAt.has(j + ':' + m.u) && !fade) {
        // 小鸟的倚音：上方的邻音（这首歌自己旋律里有的那个：大二度优先，其次小二度）
        const g = melVoices.has(m.midi + 2) ? m.midi + 2 : melVoices.has(m.midi + 1) ? m.midi + 1 : m.midi + 2;
        push({ U: base + m.u, dt: -0.07, voice: CV, midi: g, vel: P.mel * 0.45, role: 'grace', cls: 'fig', pri: 9, lap: j });
      }
    });
    // —— 第二声部 / 上方三度 / 固定音型：同一把梳子上的别的齿，留白段不进 ——
    if (P.duet) for (const m of mel) {
      if (!lit(m.u) || (P.duetBars && !inBars([P.duetBars], m.u))) continue;
      const ch = chordAt(j, m.u), inCh = (x) => ch.all.includes(mod(x, 12));
      let h = fit(stepIn(m.midi, -2), ch);                                    // 下方三度
      const h6 = fit(stepIn(m.midi, -5), ch);                                 // 下方六度
      if (P.duet6 ? h6 >= COMB_LO && !clash(h6, m.midi) : !inCh(h) && inCh(m.midi) && inCh(h6)) h = h6;   // 绿袖子优先六度；别的歌三度不在和弦里而六度在就换六度
      if (h < COMB_LO + 2 || clash(h, m.midi)) continue;
      push({ U: base + m.u, voice: CV, midi: h, vel: P.duet * melK * (m.d < sub - EPS ? 0.8 : 1), role: 'duet', cls: 'fig', pri: 8.5, lap: j, sus: 0.8 });
    }
    if (P.third) for (const m of mel) {
      if (Math.floor(m.u / bar + EPS) < (P.thirdFrom || 0) || !lit(m.u)) continue;
      const h = stepIn(m.midi, 2);
      if (h <= COMB_HI) push({ U: base + m.u, voice: CV, midi: h, vel: P.third * melK, role: 'counter', cls: 'fig', pri: 8.5, lap: j, sus: 0.8 });
    }
    if (P.osti && S.sec[P.ostiSec]) {
      const motif = S.sec[P.ostiSec].mel.filter((n) => n.u < bar - EPS), dom = mod(M.tonicPc + 7, 12);
      for (let b = 0; b < Math.round(L / bar); b++) {
        const ch = chordAt(j, b * bar);
        if (!lit(b * bar) || (!ch.minor && ch.root === dom)) continue;   // 属和弦的小节让给属音连拨
        for (const n of motif) {
          let mm = n.midi + M.T - 12;
          while (mm < COMB_LO) mm += 12;
          if (clash(mm, melAt(j, b * bar + n.u))) continue;
          push({ U: base + b * bar + n.u, voice: CV, midi: mm, vel: P.osti * melK, role: 'osti', cls: 'fig', pri: 8.5, lap: j, sus: 0.7 });
        }
      }
    }
    // 低音齿（G3–F♯4）+ 织体层（恰、流动的分解和弦、装饰线）+ 地面伴奏（§5.4，花样照旧、都换成梳齿）：每个主拍
    const snowOn = [];   // 这一圈雪人起音（冰段避开）
    for (const p of sounding) if (p.kind === 'snowman') snowOn.push(uOf(p.step));
    const lowB = (x) => COMB_LO + mod(x - COMB_LO, 12);
    for (let u = 0; u < L - EPS; u += beat) {
      const ch = chordAt(j, u), sec = sectorAt(u), g = groundOf(sec), blank = g === 'none';
      const onBar = Math.abs(mod(u, bar)) < EPS || Math.abs(mod(u, bar) - bar) < EPS, bi = Math.round(mod(u, bar) / beat) % bpb, chStart = lapCh[j].some((c) => Math.abs(c.u - u) < EPS);
      if (blank) continue;
      const lastBar = last && u >= L - bar - EPS;
      const barNo0 = Math.floor(u / bar + EPS);
      if (P.restBars && barNo0 < P.restBars) continue;   // 钟声颂第 1 圈：开头几小节只有固定音型（旋律）
      const bassOn = !(P.bassUntil != null && barNo0 >= P.bassUntil);
      const me = melAt(j, u);
      if (!bassOn) { /* 低音已经收掉 */ }
      else if (P.bpat === 'alt') {   // 每拍一下制音的短齿：根音、五音交替
        const m = lowB(bi % 2 ? ch.tri[2] : ch.bass);
        if (!clash(m, me)) push({ U: base + u, voice: CV, midi: m, vel: P.bass * (bi ? 0.8 : 1), role: 'bass', cls: 'bass', pri: 8, lap: j, sus: 0.3, pan: -0.05 });
      } else if (onBar || chStart) { if (P.bpat > 1 || onBar) push({ U: base + u, voice: CV, midi: lowB(ch.bass), vel: P.bass, role: 'bass', cls: 'bass', pri: 8, lap: j, sus: CONDUCTOR.BASS_SUS, pan: -0.05 }); }
      else if (!lastBar && ((P.bpat === 2 && bi === bpb - 1) || P.bpat === 3)) push({ U: base + u, voice: CV, midi: lowB(ch.tri[bi === bpb - 1 ? 2 : 1]), vel: P.bass * 0.8, role: 'bass', cls: 'bass', pri: 8, lap: j, sus: CONDUCTOR.BASS_SUS, pan: -0.05 });
      if (P.pedal && bassOn && onBar && !ch.minor && ch.root === mod(M.tonicPc + 7, 12)) for (const du of [1, 2]) if (du * sub < bar - EPS) push({ U: base + u + du * sub, voice: CV, midi: lowB(ch.root), vel: P.pedal, role: 'bass', cls: 'bass', pri: 8, lap: j, sus: 0.3, pan: -0.05 });
      const tex = (du, midi, vel, role, sus, cls = 'bed') => { if (midi != null) push({ U: base + u + du, voice: CV, midi, vel, role, cls, pri: 1.5, lap: j, pan: -0.1, sus }); };
      // 恰：制音的短和弦音（G3–C5，旋律下方）。'off' = 每拍反拍（铃儿响叮当的蹦恰），'beats' = 每小节第 2、3 拍（华尔兹的恰恰）
      if (P.pah && !lastBar) {
        const at = P.pahAt === 'beats' ? (bi > 0 ? [0] : []) : [sub];
        for (const du of at) { const uu = u + du, c2 = chordAt(j, uu), me2 = melAt(j, uu); tex(du, pick(c2, 62, 55, 72, me2), P.pah, 'pah', 0.3); }
      }
      // 流动的分解和弦：每个 sub 一个和弦音，从下往上按 arpPat 取（G3 起，不超过旋律 − 3）
      if (P.arp) for (let s2 = 0; s2 < Math.round(beat / sub); s2++) {
        const uu = u + s2 * sub, c2 = chordAt(j, uu), me2 = melAt(j, uu), T3 = tones(c2, 55, Math.min(76, (me2 ?? 80) - 3));
        const q = bi * Math.round(beat / sub) + s2, idx = P.arpPat[q % P.arpPat.length];
        const m = T3[Math.min(idx, T3.length - 1)];
        if (m != null && !clash(m, me2)) tex(s2 * sub, m, P.arp * (s2 ? 0.85 : 1), 'arp', 0.8);
      }
      // 装饰线：旋律上方的八分音符分解和弦（G5–C7），一上一下，很轻
      if (P.orn && !lastBar) for (let s2 = 0; s2 < Math.round((2 * beat) / sub); s2++) {
        const uu = u + (s2 * sub) / 2;
        if (uu >= u + beat - EPS) break;
        const c2 = chordAt(j, uu), me2 = melAt(j, uu), T3 = tones(c2, Math.max(79, (me2 ?? 72) + 3), 96);
        if (!T3.length) continue;
        const q = (barNo0 * bpb + bi) * 2 + s2, idx = [0, 1, 2, 1][q % 4];
        const m = T3[Math.min(idx, T3.length - 1)];
        if (!clash(m, me2)) tex((s2 * sub) / 2, m, P.orn * (s2 ? 0.8 : 1), 'orn', 0.6, 'fig');
      }
      if (P.ground <= 0) continue;
      const barNo = Math.floor(u / bar), two = P.gpat === 2;
      const G = P.ground * (0.6 + 0.4 * Math.sqrt(clamp(sec.cov ?? 1, 0, 1)));
      // 段内台地 ≥ 40%：升一个八度（不超过旋律下方小三度，超了就不升）
      const up = (m, me2) => (sec.terrace && m != null && (me2 == null || m + 12 <= me2 - 3) && !clash(m + 12, me2) ? m + 12 : m);
      const gp = (du, midi, vel, sus = undefined) => { if (midi != null) push({ U: base + u + du, voice: CV, midi, vel: vel * G, role: 'ground', cls: 'bed', pri: 1, lap: j, pan: -0.15, body: true, sus }); };
      if (g === 'grass' || g === 'flower') {   // 草：分解和弦
        if (two || bi === 0) {
          const T3 = tones(ch, 55, Math.min(74, (me ?? 80) - 3));
          const idx = two ? [0, 1, 2, 1][(barNo * bpb + bi) % 4] : [0, 2, 1, 2][barNo % 4];
          const m = T3[clamp(T3.length - 3 + idx, 0, T3.length - 1)];
          if (m != null && !clash(m, me)) gp(0, up(m, me), 0.208);
        }
      } else if (g === 'snow') {   // 雪：稀疏的高音
        if (bi === 0 && (two || barNo % 2 === 0)) gp(0, up(pick(ch, 70, 62, 79, me), me), 0.18);
      } else if (g === 'water') {   // 水：流动的琶音
        const steps = two ? Math.round(beat / sub) : 1;
        for (let s2 = 0; s2 < steps; s2++) {
          const uu = u + s2 * sub, c2 = chordAt(j, uu), me2 = melAt(j, uu), T3 = tones(c2, 55, Math.min(76, (me2 ?? 80) - 3));
          const q = (barNo * bpb + bi) * steps + s2, seq = [0, 1, 2, 3, 2, 1];
          const m = T3[clamp(seq[q % 6] + 1, 0, T3.length - 1)];
          if (m != null && !clash(m, me2)) gp(s2 * sub, up(m, me2), 0.17);
        }
      } else if (g === 'path') {   // 路：制音的短低音
        if (two || bi === 0) { const m = 57 + mod((bi === 0 ? ch.bass : ch.tri[2]) - 57, 12); if (!clash(m, me)) gp(0, m, 0.22, 0.3); }
      } else if (g === 'ice') {   // N2 冰：每小节第 1 拍一个很高的轻音（G5–G6，装饰席位），避开雪人起音前后各半个主拍
        if (bi === 0 && !snowOn.some((q) => Math.abs(q - u) < beat / 2 - EPS)) gp(0, pick(ch, 84, 79, 91, me, false), 0.14);
      }
    }
    // —— 立件（每件每圈照样在它的拍位出声、照样发 prop 事件；领唱弹全部花样，伴唱只弹第 1 个音）——
    for (const p of props) {
      if (p.hung || p.kind === 'bird' || p.kind === 'lights') continue;   // 挂上的星 / 灯串 / 小鸟：装饰层，见下
      const u = uOf(p.step);
      if (isLastBar(j, u)) continue;   // 第 4 圈最后一小节留给收尾：不响、不发 prop
      const meta = { id: p.id, kind: p.kind, band: p.band, step: p.step };
      if (p.silent) { push({ U: base + u, role: 'prop', cls: 'mel', lap: j, n: { ...meta, primary: true, silent: true } }); continue; }
      const lead = isLead(p, j), k = P.prop;
      // 第 3 圈的「跟唱」取消了（同一个音色下它只是八度重复，位置给了第二声部）
      const fig = figure(p, j, u, lead, P);
      const notes = lead ? fig : fig.slice(0, 1);
      if (!notes.length) { push({ U: base + u, role: 'prop', cls: 'mel', lap: j, n: { ...meta, primary: true, quiet: true, back: !lead } }); continue; }
      notes.forEach((x, i) => {
        const vel = x.v * k * (lead ? 1 : BACK_VEL);
        const e = push({ U: base + u + x.du, voice: x.voice, midi: x.midi, vel: DECOR_KINDS.has(p.kind) ? Math.min(vel, DECOR_MAX_VEL) : vel, hold: x.hold, role: 'fig', cls: i === 0 ? 'mel' : 'fig', pri: lead ? 3 : 2, lap: j, id: p.id, kind: p.kind,
          pan: (p.band - 3.5) * 0.08, back: !lead, sus: lead ? x.sus : Math.min(x.sus ?? 1, BACK_SUS), body: true,
          n: i === 0 ? { primary: true } : { giftGrace: p.kind === 'gift' || undefined } });
        if (i === 0) e.first = true;
      });
      if (p.kind === 'gift') push({ U: base + u + sub, kind: 'giftLid', id: p.id, lap: j });
      // N18 山谷回声：第 1 个音在 3 个拍位后回一次，音高按那时的和弦重取（第 4 圈再减半）
      if (p.st && p.st.has('echo') && notes[0]) {
        const u3 = snap(u + (3 * L) / STEPS);
        if (u3 < L - EPS && !isLastBar(j, u3)) {
          const x = notes[0], m3 = p.kind === 'gift' ? COMB_LO + mod(chordAt(j, u3).bass - COMB_LO, 12) : pick(chordAt(j, u3), x.midi, Math.max(COMB_LO, x.midi - 7), x.midi + 7, melAt(j, u3), x.midi < (melAt(j, u) ?? 200));
          if (m3 != null) push({ U: base + u3, voice: CV, midi: m3, vel: x.v * k * 0.5 * (fade ? 0.5 : 1), role: 'echo', cls: 'fig', pri: 2, lap: j, id: p.id, kind: p.kind, pan: -(p.band - 3.5) * 0.08, body: true, sus: x.sus });
        }
      }
    }
    // —— 扩展立件与挂件（装饰池；第 4 圈：灯串、小鸟只发事件，其余减半）——
    const k4 = fade ? 0.5 : 1;
    for (const Lp of props) {   // 灯串：挂在小松上的，宿主起音后 +sub、+2 sub 两颗钢片琴往上（C6–C7）；地上的只发 silent 的 prop
      if (Lp.kind !== 'lights') continue;
      const T = Lp.hung ? byId.get(Lp.partner && Lp.partner.host) : null;
      if (!T || T.kind !== 'tree') { const u = uOf(Lp.step); if (!isLastBar(j, u)) push({ U: base + u, role: 'prop', cls: 'mel', lap: j, n: { id: Lp.id, kind: 'lights', band: Lp.band, step: Lp.step, primary: true, silent: true } }); continue; }
      const hu = uOf(T.step);
      if (isLastBar(j, hu + sub)) continue;
      const leadStr = T.partner && (T.partner.string === Lp.id || T.partner.string == null);
      let m = pick(chordAt(j, hu + sub), 86, 84, 96, melAt(j, hu + sub), false);
      const evp = { type: 'prop', id: Lp.id, kind: 'lights', band: Lp.band, step: Lp.step, silent: true, string: true, host: T.id };
      for (let i = 1; i <= 2; i++) {
        const uu = hu + i * sub;
        if (uu >= L - EPS) break;
        if (i === 2 && m != null) { const c2 = chordAt(j, uu), me2 = melAt(j, uu); m = nextUp(c2, m, 98); while (m != null && clash(m, me2)) m = nextUp(c2, m, 98); }
        push({ U: base + uu, voice: CV, midi: m ?? 84, vel: 0.22 * P.prop, role: 'decor', cls: 'decor', pri: 2, lap: j, id: Lp.id, kind: 'lights', sus: 0.5, body: true,
          n: { mute: !leadStr || fade || m == null, ev: i === 1 ? evp : undefined } });
      }
    }
    for (const T of props) {   // 挂上的星（E-p2 R6）：宿主小松花样之后 1.5 个主拍一声「叮」，同时是星的 prop 事件
      if (T.kind !== 'tree' || !T.partner || T.partner.crown == null) continue;
      const star = byId.get(T.partner.crown);
      if (!star || !star.hung) continue;
      const uu = snap(uOf(T.step) + 1.5 * beat);
      if (uu >= L - EPS || isLastBar(j, uu)) continue;
      const m = pick(chordAt(j, uu), 88 + star.band, Math.max(84, (melAt(j, uu) ?? 76) + 5), 100, melAt(j, uu), false);
      push({ U: base + uu, voice: CV, midi: m ?? 88, vel: 0.32 * k4, role: 'decor', cls: 'decor', pri: 2, lap: j, id: T.id, sus: 0.4, pan: (star.band - 3.5) * 0.08,
        n: { mute: m == null, finial: { id: star.id, band: star.band, step: star.step, host: T.id } } });
    }
    const birdAt = new Set();
    for (const B of props.filter((q) => q.kind === 'bird').sort((a, b) => cmpId(a.id, b.id))) {   // 小鸟：C7 两声（隔 sub/2）；挂着 = 宿主起音后 sub
      const H = B.hung ? byId.get(B.partner && B.partner.host) : null;
      const u = H ? uOf(H.step) + sub : uOf(B.step);
      if (u >= L - EPS || isLastBar(j, u)) continue;
      const mute = birdAt.has(u) || fade;
      birdAt.add(u);
      const evp = { type: 'prop', id: B.id, kind: 'bird', band: B.band, step: B.step, ...(H ? { host: H.id } : {}) };
      push({ U: base + u, voice: 'v2x_chirp', midi: 96, vel: 0.18, role: 'decor', cls: 'decor', pri: 2, lap: j, id: B.id, kind: 'bird', pan: (B.band - 3.5) * 0.1, n: { mute, ev: evp } });
      push({ U: base + u + sub / 2, voice: 'v2x_chirp', midi: 96, vel: 0.16, role: 'decor', cls: 'decor', pri: 2, lap: j, id: B.id, kind: 'bird', pan: (B.band - 3.5) * 0.1, n: { mute } });
    }
    for (const b of R && Array.isArray(R.bridges) ? R.bridges : []) {   // 小桥 / 踏石：它那一拍一声木（无音高）；那一拍有立件就让位
      const st = mod(Math.round(b.step), STEPS), u = uOf(st);
      if (sounding.some((q) => q.step === st) || isLastBar(j, u)) continue;
      const evp = { type: 'bridge', key: b.key, kind: b.kind, frozen: !!b.frozen };
      if (b.kind === 'stones') {
        push({ U: base + u, voice: 'v2x_click', midi: 79, vel: 0.22 * k4, role: 'decor', cls: 'decor', pri: 2, lap: j, body: true, n: { ev: evp } });
        if (!fade) push({ U: base + u + sub, voice: 'v2x_click', midi: 76, vel: 0.18, role: 'decor', cls: 'decor', pri: 2, lap: j, body: true });
      } else push({ U: base + u, voice: b.frozen ? 'v2x_knockf' : 'v2x_knock', midi: 67, vel: 0.34 * k4, role: 'decor', cls: 'decor', pri: 2, lap: j, body: true, n: { ev: evp } });
    }
    const gazeAsk = new Set((R && R.reactions ? R.reactions : []).filter((r) => r.rid === 'N19').map((r) => r.anchor));
    for (const Sm of sounding) {   // N19 雪人对望：对面那个在后半拍答一个玻璃高音（C6–E6 的三和弦音），答「问」的低一个
      if (Sm.kind !== 'snowman' || !Sm.st.has('gaze')) continue;
      const O = byId.get(Sm.partner && Sm.partner.gaze);
      if (!O || O.silent) continue;
      const uu = uOf(Sm.step) + beat / 2;
      if (uu >= L - EPS || isLastBar(j, uu)) continue;
      const c2 = chordAt(j, uu), me2 = melAt(j, uu);
      let m = pick(c2, 88, 84, 88, me2, false);
      if (m != null && gazeAsk.has(Sm.id)) { const lo = nextDown(c2, m, 84); if (lo != null && !clash(lo, me2)) m = lo; }
      push({ U: base + uu, voice: CV, midi: m ?? 84, vel: 0.21 * k4, role: 'decor', cls: 'decor', pri: 2, lap: j, id: O.id, kind: 'snowman', body: true, pan: (O.band - 3.5) * 0.08,
        n: { mute: m == null, ev: { type: 'gaze', id: Sm.id, other: O.id } } });
    }
    const dripAt = new Set();
    for (const p of sounding) {   // N1 融雪：融了雪的小灯，下一段开头两声下行滴水（C5–D6 最高的两个和弦音）
      if (p.kind !== 'lamp' || !p.st.has('melting')) continue;
      const s2 = (Math.floor(p.step / 4) + 1) % 8, uu = snap((s2 * L) / 8);
      if (dripAt.has(s2) || isLastBar(j, uu)) continue;
      dripAt.add(s2);
      const c2 = chordAt(j, uu), t = tones(c2, 72, 86).filter((m) => !clash(m, melAt(j, uu)));
      if (t.length < 2) continue;
      push({ U: base + uu, voice: CV, midi: t[t.length - 1], vel: 0.3 * k4, role: 'decor', cls: 'decor', pri: 2, lap: j, id: p.id, pan: 0.2, sus: 0.35 });
      if (!fade) push({ U: base + uu + sub, voice: CV, midi: t[t.length - 2], vel: 0.24, role: 'decor', cls: 'decor', pri: 2, lap: j, id: p.id, pan: 0.28, sus: 0.35 });
    }
    if (top !== 'aurora' && !fade) {   // 映光（还没成极光时）：光源后半拍一下很高、很轻的齿（梳子拉不了长音），全盒最多 2 处
      let gl = 0;
      for (const p of [...sounding].sort((a, b) => a.step - b.step)) {
        if (!p.st.has('glint') || gl >= 2) continue;
        const uu = uOf(p.step) + beat / 2;
        if (uu >= L - EPS) continue;
        const m = pick(chordAt(j, uu), 84 + p.band, 81, 93, melAt(j, uu), false);
        if (m == null) continue;
        push({ U: base + uu, voice: CV, midi: m, vel: 0.24, role: 'decor', cls: 'decor', pri: 2, lap: j, id: p.id, pan: -0.3 });
        gl++;
      }
    }
    // —— 跟随音（N17 炉边 / N5 点亮 / N12 倒影 / N6 暖意，每件最多一个，按优先级）：立件之后 2 个主拍；第 4 圈不响 ——
    if (!fade) for (const p of [...sounding].sort((a, b) => a.step - b.step)) {
      let rid = null, src = null;
      for (const r of FOLLOW_PRIORITY) {
        if (r === 'N17' && p.kind === 'snowman' && p.st.has('hearth')) { src = byId.get(p.partner.hearth) || null; rid = r; break; }
        if (r === 'N5' && PLANTS.includes(p.kind) && p.st.has('lit')) { src = byId.get(p.litBy) || null; rid = r; break; }
        if (r === 'N12' && (p.kind === 'lamp' || p.kind === 'star') && p.st.has('reflect')) { src = p; rid = r; break; }
        if (r === 'N6' && PLANTS.includes(p.kind) && p.st.has('warmth')) { rid = r; break; }
      }
      if (!rid) continue;
      const u0 = uOf(p.step), u2 = snap(u0 + 2 * beat);
      if (u2 >= L - EPS) continue;
      const list = [];
      const voiceOfSrc = CV;   // 都是梳子：跟随音靠音区和力度（光源是星 = 高一个八度区）
      if (rid === 'N17' || rid === 'N5') {
        const tgt = src ? (src.kind === 'star' ? 84 : 72) + src.band : 72 + p.band;
        const a = pick(chordAt(j, u2), tgt, 60, 93, melAt(j, u2));
        if (a == null) continue;
        list.push({ u: u2, midi: a, vel: rid === 'N17' ? 0.4 : 0.36, voice: voiceOfSrc });
        const u3 = u2 + beat;
        if (u3 < L - EPS) { const c3 = chordAt(j, u3), me3 = melAt(j, u3), b2 = nextDown(c3, a, 55); if (b2 != null && !clash(b2, me3)) list.push({ u: u3, midi: b2, vel: rid === 'N17' ? 0.34 : 0.3, voice: voiceOfSrc }); }
      } else if (rid === 'N12') {
        // 倒影：它的花样低八度、拨得更轻（亮度跟力度走 = 自然做暗），2 个主拍后，音高按那时的和弦重取
        const fig = figure(p, j, u0, true, P);
        for (const x of fig) {
          const uu = u2 + x.du;
          if (uu >= L - EPS) break;
          const q = pick(chordAt(j, uu), x.midi - 12, COMB_LO, 84, melAt(j, uu));
          if (q != null) list.push({ u: uu, midi: q, vel: (0.3 * x.v) / fig[0].v, voice: CV, sus: 0.6 });
        }
      } else {
        // 暖意：2 个主拍后一个很高的轻音（装饰席位）
        const q = pick(chordAt(j, u2), 84 + ((p.step * 7 + p.band) % 10), 84, 93, melAt(j, u2), false);
        if (q != null) list.push({ u: u2, midi: q, vel: 0.18, voice: CV });
      }
      list.forEach((x, i) => push({ U: base + x.u, voice: x.voice, midi: x.midi, vel: x.vel * P.prop, role: 'follow', cls: 'follow', pri: 2.5, lap: j, id: p.id, kind: p.kind, pan: -(p.band - 3.5) * 0.08, sus: x.sus,
        n: { rid, src: src ? src.id : null, first: i === 0 } }));
    }
    // —— 对答（§5.7 → 声音重做）：长音里，前面两三个音的高八度回声（很轻）。奇观在场时照样是梳齿，只是不让位（cls lap3）——
    if (P.answer && wonder !== 'aurora') {
      const cls = wonder ? 'lap3' : 'answer';
      mel.forEach((m, i) => {
        if (m.d < beat * 2 - EPS || i < 2) return;
        if (!lit(m.u + beat)) return;   // 留白段只有旋律
        const motif = mel.slice(Math.max(0, i - 3), i).filter((x) => m.u - x.u <= bar * 1.5 + EPS);
        const room = m.d - beat, st = Math.min(sub, room / Math.max(1, motif.length));
        let firstA = true;
        motif.forEach((x, q) => {
          const uu = m.u + beat + q * st, c = chordAt(j, uu);
          const y = x.midi + 12 <= COMB_HI ? x.midi + 12 : x.midi;
          if (!c.all.includes(mod(y, 12)) && clash(y, m.midi)) return;
          push({ U: base + uu, voice: CV, midi: y, vel: wonder ? 0.28 : 0.24, role: 'answer', cls, pri: 4, lap: j, ans: firstA, pan: 0.25, sus: 0.7 });
          firstA = false;
        });
      });
    }
    // —— 奇观（§5.8）：只上色，不改旋律。教堂钟、雪橇铃是「盒子外面的声音」照旧；管钟、极光长音换成梳子的高音齿 ——
    const stg = stageOf(j);
    if (wonder === 'eve') {
      const c0 = chordAt(j, 0), r = 48 + mod(c0.root - 48, 12);
      if (stg === 0 || (stg === 2 && laps > 1)) {
        push({ U: base, voice: 'v2eve_bell', midi: r, vel: EVE_BELL_VEL * lvl, role: 'wonder', cls: 'lap3', pri: 6, lap: j, pan: -0.05 });
        push({ U: base, dt: 0.03, voice: 'v2eve_bell', midi: r + 7, vel: EVE_BELL_VEL * 0.62 * lvl, role: 'wonder', cls: 'lap3', pri: 6, lap: j, pan: 0.08 });
      }
      if (stg === 1 || laps === 1) for (let u = beat / 2; u < L - EPS; u += beat) {
        if (!lit(u)) continue;
        const m = pick(chordAt(j, u), 96, 91, 102, null, false);
        if (m != null) push({ U: base + u, voice: 'v2eve_sleigh', midi: m, vel: SLEIGH_VEL, role: 'wonder', cls: 'decor', pri: 6, lap: j, pan: 0.27 });
      }
    } else if (wonder === 'festive') {
      // 节日树：每圈开头一串五声下行（原来是管钟）→ C5–C6 的齿；「远去」那圈只剩一声
      const tonic = 84 + mod(M.tonicPc - 84, 12), run = M.keyMinor ? [12, 10, 7, 3, 0] : [12, 9, 7, 4, 0];
      if (lit(0)) (fade ? [12] : run).forEach((iv, i) => { const mm = tonic + iv - 12; if (!clash(mm, melAt(j, i * sub))) push({ U: base + i * sub, voice: CV, midi: mm, vel: (0.3 - 0.02 * i) * lvl, role: 'wonder', cls: 'lap3', pri: 6, lap: j, pan: 0.18 - 0.09 * i, sus: 0.8 }); });
    } else if (wonder === 'aurora') {
      // 极光：每个和弦（不短于一小节或落在小节线上的）两下很轻的高音齿（三音、五音，C6–B6），留白段不响；对答那圈再在长音上叠高八度
      const marks = new Set(lapCh[j].filter((c, i) => !(c.d < bar - EPS && Math.abs(mod(c.u, bar)) > EPS) && (i === 0 || c.sym !== lapCh[j][i - 1].sym)).map((c) => c.u));   // 只在换和弦的地方
      for (const u of [...marks].sort((a, b) => a - b)) {
        if (!lit(u)) continue;
        const c = chordAt(j, u), me2 = melAt(j, u);
        const a = 84 + mod(c.tri[1] - 84, 12), b = 84 + mod(c.tri[2] - 84, 12);
        if (!clash(a, me2)) push({ U: base + u, voice: CV, midi: a, vel: 0.2 * lvl, role: 'wonder', cls: 'lap3', pri: 6, lap: j, pan: -0.3, sus: 0.9 });
        if (!clash(b, me2)) push({ U: base + u, dt: 0.12, voice: CV, midi: b, vel: 0.16 * lvl, role: 'wonder', cls: 'lap3', pri: 6, lap: j, pan: 0.3, sus: 0.9 });
      }
      if (P.answer) for (const m of mel) if (m.d >= beat * 2 - EPS && lit(m.u) && m.midi + 12 <= COMB_HI) push({ U: base + m.u + beat, voice: CV, midi: m.midi + 12, vel: 0.2 * lvl, role: 'answer', cls: 'lap3', pri: 4, lap: j, ans: true, pan: 0.2, sus: 0.8 });
    }
  }

  // —— 前奏（最后一句的引用，或制音短齿的 vamp）：立件、地面伴奏都不响 ——
  let introU;
  const firstProp = [...sounding].sort((a, b) => a.step - b.step || cmpId(a.id, b.id))[0];
  const sig = (firstProp && SIG_VOICE[firstProp.kind]) || CV;
  const c1 = lapCh[0][0];
  if (S.intro.type === 'quote') {
    introU = S.intro.to - S.intro.from;
    const src = S.sec[S.intro.sec];
    const iq = src.mel.filter((m) => m.u >= S.intro.from - EPS && m.u < S.intro.to - EPS);
    for (const m of iq) push({ U: m.u - S.intro.to, voice: sig, midi: m.midi + M.T, vel: 0.5, role: 'intro', cls: 'mel', pri: 9, lap: -1 });
    // 前奏的最后一个长音（≥ 2 主拍或 ≥ 1.2 秒，通常是末音；绿袖子是末音前的那个）：它的后半截补 2–3 个上行的分解和弦弱起，接到下一个旋律音（原来这里空着 1–1.7 秒）
    let li = -1;
    const spu0 = S.lapSeconds[speed] / L;
    for (let i = iq.length - 1; i >= Math.max(0, iq.length - 2); i--) if (iq[i].d >= 2 * beat - EPS || (iq[i].d * spu0 >= 1.2 && iq[i].d >= beat + sub - EPS)) { li = i; break; }
    const nextMel = li >= 0 ? (iq[li + 1] ? iq[li + 1].midi + M.T : lapMel[0].length ? lapMel[0][0].midi : null) : null;
    if (li >= 0 && nextMel != null) {
      const lastI = iq[li], endU = lastI.u + lastI.d - S.intro.to;   // 这个长音结束的位置（相对 B0，≤ 0）
      const ich = src[M.mode].filter((c) => c.u <= lastI.u + EPS).pop() || src[M.mode][0];
      const chI = { tri: ich.iv.slice(0, 3).map((x) => mod(ich.root + M.T + x, 12)) };
      const T3 = tones(chI, 57, nextMel - 2);
      const k = Math.min(3, T3.length, Math.floor((lastI.d - beat) / sub + EPS));
      for (let i = 0; i < k; i++) push({ U: endU - (k - i) * sub, voice: CV, midi: T3[T3.length - k + i], vel: 0.26 + 0.04 * i, role: 'intro', cls: 'mel', pri: 8, lap: -1, sus: 0.8 });
    }
    if (painted) {   // 空盒子的前奏只有旋律；有地面时开头一个低音齿
      const ic = src[M.mode].filter((c) => c.u + c.d > S.intro.from + EPS && c.u < S.intro.to - EPS);
      push({ U: -introU, voice: CV, midi: COMB_LO + mod(ic[0].bass + M.T - COMB_LO, 12), vel: 0.26, role: 'bass', cls: 'bass', pri: 8, lap: -1, pan: -0.05 });
    }
  } else {
    introU = S.intro.bars * bar;
    for (let u = 0; u < introU - EPS; u += beat) push({ U: u - introU, voice: CV, midi: 57 + mod((Math.round(u / beat) % 2 ? c1.tri[2] : c1.bass) - 57, 12), vel: 0.3, role: 'intro', cls: 'mel', pri: 8, lap: -1, sus: 0.3 });
    // 第 1 圈第一个旋律音前面是休止（糖梅仙子）：反拍再补一下五音，接进来不留空
    if (lapMel[0].length && lapMel[0][0].u >= sub - EPS) push({ U: -sub, voice: CV, midi: 57 + mod(c1.tri[2] - 57, 12) + (57 + mod(c1.tri[2] - 57, 12) < 62 ? 12 : 0), vel: 0.24, role: 'intro', cls: 'mel', pri: 8, lap: -1, sus: 0.3 });
  }

  // —— 收尾 ——
  //   拧满：最后一个旋律音先自己响；约 1 秒后一串慢琶音（每音 170 ms，很轻）从低音齿往上，落在主音的高八度；之后只有齿自己的余音，没有垫音。平安夜之后一声教堂钟。
  //   没拧满（1–3 圈）= 发条走完：最后一圈的旋律正常落到主音（没有慢琶音），滚筒接着带进下一句——只剩旋律和头一个低音齿，一个比一个轻，
  //     越走越慢（index.js 从 ritFrom 一路放慢到 0.3 倍），停在乐句中间。走多远：一小节不到 1.2 秒的歌走 2.5 小节，否则 1.5 小节（取整到拍位）
  const lastMel = lapMel[lastLap][lapMel[lastLap].length - 1], cEnd = chordAt(lastLap, lastMel.u), UE = lastLap * L + lastMel.u;
  if (!runDown) {
    const r = COMB_LO + mod(cEnd.root - COMB_LO, 12), third = mod(cEnd.tri[1] - cEnd.root, 12);
    [r, r + 7, r + 12 + third, r + 24].forEach((m, i) => push({ U: UE, dt: 0.95 + i * 0.17, voice: CV, midi: Math.min(COMB_HI, m), vel: [0.30, 0.26, 0.26, 0.30][i], role: 'coda', cls: 'mel', pri: 9, lap: lastLap }));
    if (wonder === 'eve') push({ U: UE, dt: 3.2, voice: 'v2eve_bell', midi: 48 + mod(cEnd.root - 48, 12), vel: 0.36, role: 'wonder', cls: 'lap3', pri: 6, lap: lastLap });
  }
  let tailU = 0;
  if (runDown) {
    const secN = S.sec[S.form[0]], barSec = (S.lapSeconds[speed] / L) * bar;
    const want = Math.min(L / 2, (barSec < 1.2 ? 2.5 : 1.5) * bar);
    tailU = (Math.max(1, Math.round((want * STEPS) / L)) * L) / STEPS;
    const tn = secN.mel.filter((m) => m.u < tailU - EPS), c0 = (secN[M.mode] || [])[0];
    if (painted && lit(0) && c0) push({ U: laps * L, voice: CV, midi: COMB_LO + mod(c0.bass + M.T - COMB_LO, 12), vel: 0.22, role: 'bass', cls: 'bass', pri: 8, lap: lastLap, sus: 0.6, pan: -0.05 });
    tn.forEach((m, i) => push({ U: laps * L + m.u, voice: CV, midi: m.midi + M.T, vel: (0.44 - 0.16 * (i / Math.max(1, tn.length - 1))) * melK, role: 'rundown', cls: 'mel', pri: 9, lap: lastLap }));
  } else {
    // 末音单独响：最后一个旋律音那一刻起，除了它和收尾琶音（和平安夜的钟），别的齿都不再拨
    for (const e of ev) if (e.lap === lastLap && e.voice && e.U >= UE - EPS && !['mel', 'coda', 'wonder'].includes(e.role) && !(e.n && (e.n.primary || e.n.ev || e.n.finial))) e.dead = true;
  }

  // —— §6.3 预算：每个 sub/2 格子里，旋律、低音之外最多 3 个起音（领唱 / 跟唱 > 伴唱 > 地面）；旋律在跑的那一拍，地面只留正拍 ——
  let dropped = 0;
  const kill = new Set();
  const slot = new Map();
  const counts = (e) => e.voice && !e.dead && !MEL_FAMILY.has(e.role) && e.role !== 'bass' && !(e.n && (e.n.mute || e.n.quiet || e.n.silent));
  for (const e of ev) {
    if (!counts(e) || e.lap < 0) continue;
    const k = Math.round(e.U / (sub / 2) + 1e-9);
    if (!slot.has(k)) slot.set(k, []);
    slot.get(k).push(e);
  }
  for (const g of slot.values()) {
    if (g.length <= 3) continue;
    g.sort((a, b) => b.pri - a.pri || (b.first ? 1 : 0) - (a.first ? 1 : 0));
    let keep = 0;
    for (const e of g) {
      if (keep < 3) { keep++; continue; }
      if (e.n && (e.n.primary || e.n.ev || e.n.finial)) { e.n = { ...e.n, quiet: e.n.primary || undefined, mute: !e.n.primary }; dropped++; continue; }   // 带事件的音：不响，事件照发
      kill.add(e); dropped++;
    }
  }
  for (const e of ev) {
    if (e.role !== 'ground' || e.lap < 0 || kill.has(e)) continue;
    const u = e.U - e.lap * L, b0 = Math.floor(u / beat + EPS) * beat;
    if (Math.abs(u - b0) > EPS && lapMel[e.lap].filter((m) => m.u >= b0 - EPS && m.u < b0 + beat - EPS).length >= 3) { kill.add(e); dropped++; }
  }
  // 旋律之外，力度 > 0.30 的音不得高于当时的旋律音（旋律那一族除外）
  for (const e of ev) {
    if (!e.voice || MEL_FAMILY.has(e.role) || e.lap < 0) continue;
    const me = melAt(e.lap, e.U - e.lap * L);
    if (me != null && e.midi > me && e.vel > DECOR_MAX_VEL) e.vel = DECOR_MAX_VEL;
  }

  // —— 融合（§5.10）：② 借色、③ 交接 / 共振；只改伴唱的那一下 ——
  const exempt = (kind) => (F.EXEMPT_KINDS || []).includes(kind);
  const handLog = [0, 0, 0, 0], symLog = [0, 0, 0, 0];
  if (F.BORROW || F.HAND || F.SYM) for (let j = 0; j < laps; j++) {
    const backs = ev.filter((e) => e.lap === j && e.role === 'fig' && e.back && e.first && !kill.has(e) && !exempt(e.kind) && e.kind !== 'gift');
    const symTaken = [];
    for (const e of backs) {
      const p = byId.get(e.id), u = e.U - j * L;
      // ③ 交接：旋律长音（≥ 2 主拍）起音后 1 个主拍处正好有一件伴唱（±½ 拍位）→ 它那一下改弹这个旋律音低八度
      if (F.HAND) {
        const tol = (0.5 * L) / STEPS;
        const lm = lapMel[j].find((m) => m.d >= 2 * beat - EPS && Math.abs(m.u + beat - u) <= tol + EPS);
        if (lm) { e.midi = lm.midi - 12; e.vel = 0.5 * plans[j].prop * (F.HAND_VEL ?? 0.9); e.sus = F.HAND_SUS ?? 0.45; e.role = 'hand'; e.n = { ...e.n, hand: 'mel' }; handLog[j]++; continue; }
      }
      // ② 借色：窗口里最近的领唱的音色；窗口里没有领唱就借梳齿（旋律的音色）
      if (F.BORROW) {
        let bl = null;
        for (const q of sounding) {
          if (!isLead(q, j) || exempt(q.kind)) continue;
          const d = sdist(p.step, q.step);
          if (d <= SAME_WIN && (!bl || d < bl.d)) bl = { q, d };
        }
        const lv = bl ? FIG_VOICE[bl.q.kind] : CV;
        if (lv && lv !== e.voice) e.borrow = lv;
      }
      // ③ 同音共振：伴唱第 1 个音的音名 = 正在响的旋律长音 → 自己的音色做暗轻轻跟一下
      if (F.SYM && (F.SYM_KINDS || []).includes(e.kind) && symTaken.length < (F.SYM_MAX_LAP ?? 8)) {
        const lm = melNoteAt(j, u, 0);
        if (lm && lm.d >= 2 * beat - EPS && mod(lm.midi - e.midi, 12) === 0 && !symTaken.some((s) => sdist(s, p.step) < (F.SYM_GAP ?? 2))) {
          symTaken.push(p.step); symLog[j]++;
          push({ U: e.U, voice: e.voice.replace(/^v2c_/, ''), midi: e.midi, vel: (F.SYM_VEL ?? 0.14) * ((F.SYM_LAP || [])[j] ?? 1), role: 'sym', cls: 'sym', pri: 0, lap: j, id: p.id, kind: p.kind, sus: F.SYM_SUS ?? 0.6, n: { src: 'mel' } });
        }
      }
    }
  }

  // —— 换成拍位事件 ——
  const toX = (U) => (U * STEPS) / L;
  const out = [];
  for (const e of ev) {
    if (kill.has(e) || e.dead) continue;
    const x = toX(e.U);
    if (e.kind === 'bar') { out.push({ x, kind: 'bar', bar: e.bar, lap: e.lap }); continue; }
    if (e.kind === 'padT') { out.push({ x, kind: 'padT', tones: e.tones, gain: e.gain, lap: e.lap, dtSec: e.dt || 0, amen: e.amen || undefined }); continue; }
    if (e.kind === 'aur') { out.push({ x, kind: 'aur', lines: e.lines, lap: e.lap, ans: e.ans || undefined }); continue; }
    if (e.kind === 'giftLid') { out.push({ x, kind: 'giftLid', id: e.id, lap: e.lap }); continue; }
    const n = { voice: e.voice, midi: e.midi, vel: clamp(e.vel ?? 0, 0, 1), pan: e.pan || 0, role: e.role, noComb: true, ...(e.n || {}) };
    if (e.id != null) n.id = e.id;
    if (e.kind) n.kind = e.kind;
    const p = e.id != null ? byId.get(e.id) : null;
    if (p && (n.primary || n.quiet || n.silent)) { n.band = p.band; n.step = p.step; }
    if (e.back) n.back = true;
    if (e.sus != null) n.sus = e.sus;
    if (e.borrow) n.borrow = e.borrow;
    if (e.body) n.bodyOk = true;
    n.hold = 0;   // 梳子拉不了长音
    if (!e.voice) { n.vel = 0; }
    out.push({ x, kind: 'note', cls: e.cls || 'bed', n, dtSec: e.dt || 0, lap: e.lap, ans: e.ans || undefined });
  }
  out.sort((a, b) => a.x - b.x || (a.dtSec || 0) - (b.dtSec || 0));
  const lapsArr = Array.from({ length: laps }, () => []);
  for (const e of out) if (e.lap >= 0) lapsArr[e.lap].push(e);
  const ritU = ritUnits(S, M.id);
  const count = {};
  for (const e of out) if (e.kind === 'note' && !(e.n.mute || e.n.quiet || e.n.silent)) { const k = e.n.role + (e.lap >= 0 ? e.lap + 1 : 0); count[k] = (count[k] || 0) + 1; }
  return { L, I: toX(introU), introU, events: out, laps: lapsArr, nLaps: laps,
    ritFrom: runDown ? toX(laps * L - beat) : toX(laps * L - ritU), ritTo: runDown ? 0.3 : 0.45, runDown, tailX: toX(tailU),
    lastMelX: toX(UE), endX: Math.round(toX(laps * L + tailU)), stages: texPick.map((k, j) => stageOf(j)), lapNames: plans.map((x) => x.name), leadSets: leadSets ? leadSets.map((s) => [...s]) : null,
    dropped, count, melK, handLog, symLog, sig, wonder, chords: lapCh.map((C) => C.map((c) => ({ x: toX(c.u), name: c.name }))) };
}

/**
 * 试听（§7.1）：停着时放下 / 挪动立件 = 它所在那一小节的旋律（梳齿 0.5）+ 它的完整花样（领唱、×1.0），最长 1.6 秒。
 * step 省略 = 只响花样（放在第 1 小节的和弦上）。返回 [{ t（秒，相对开始）, voice, midi, vel, hold（秒）}]
 */
export function previewBarNotes(M, plan, kind, band, step, speed = 1) {
  const X = context(M, plan, 4, clamp(speed, 0, 2));
  const spu = M.S.lapSeconds[clamp(speed, 0, 2)] / X.L;
  const b = clamp(Math.round(band) || 0, 0, 7);
  const withMel = step != null;
  const u = withMel ? X.uOf(mod(Math.round(step), STEPS)) : 0;
  const fake = { kind, band: b, st: new Set(), id: -1 };
  const out = [];
  let from = withMel ? Math.floor(u / X.bar + EPS) * X.bar : u;
  if ((u - from) * spu > 0.5) from = u - 0.5 / spu;   // 小节很长时：窗口往后挪，让它的花样一定在 1.6 秒里
  if (withMel) for (const m of X.lapMel[0]) if (m.u >= from - EPS && m.u < from + 1.6 / spu - EPS) out.push({ t: (m.u - from) * spu, voice: CV, midi: m.midi, vel: 0.5, hold: 0 });
  if (kind === 'bird') { out.push({ t: (u - from) * spu, voice: 'v2x_chirp', midi: 96, vel: 0.3, hold: 0 }, { t: (u - from + X.sub / 2) * spu, voice: 'v2x_chirp', midi: 96, vel: 0.26, hold: 0 }); }
  else if (kind === 'lights') { let m = X.pick(X.chordAt(0, u), 86, 84, 96, X.melAt(0, u), false); for (let i = 1; i <= 2 && m != null; i++) { out.push({ t: (u - from + i * X.sub) * spu, voice: CV, midi: m, vel: 0.3, hold: 0, sus: 0.5 }); m = X.nextUp(X.chordAt(0, u), m, 98); } }
  else for (const x of X.figure(fake, 0, u, true, LAP_REHEARSAL)) out.push({ t: (u - from + x.du) * spu, voice: x.voice, midi: x.midi, vel: Math.min(1, x.v), hold: 0, sus: x.sus });
  return out.filter((x) => x.t < 1.6 - 1e-3).sort((a, b2) => a.t - b2.t);
}
/** 选歌试听 previewSong（§8.2）：前奏那一句 + 第 1、2 小节，梳齿，约 5 秒（vamp 前奏 = 两小节拨弦低音） */
export function previewSongNotes(id, speed = 1, mode = null) {
  const raw = songById(id);
  if (!raw) return [];
  const S = parseSong(raw), sp = clamp(speed, 0, 2), spu = S.lapSeconds[sp] / S.lapUnits, T = S.transpose, md = S.home === 'major' ? 'warm' : 'cold';   // 和声固定用原曲的（mode 参数不再起作用）
  const out = [];
  let u0 = 0;
  if (S.intro.type === 'quote') {
    u0 = S.intro.to - S.intro.from;
    for (const m of S.sec[S.intro.sec].mel) if (m.u >= S.intro.from - EPS && m.u < S.intro.to - EPS) out.push({ t: (m.u - S.intro.from) * spu, voice: CV, midi: m.midi + T, vel: 0.5, hold: 0 });
  } else {
    u0 = S.intro.bars * S.bar;
    const c = S.sec[S.form[0]][md][0];
    for (let u = 0; u < u0 - EPS; u += S.beat) out.push({ t: u * spu, voice: CV, midi: 57 + mod((Math.round(u / S.beat) % 2 ? c.root + c.iv[2] : c.bass) + T - 57, 12), vel: 0.36, hold: 0, sus: 0.3 });
  }
  const gap = 0.35;
  for (const m of S.sec[S.form[0]].mel) if (m.u < 2 * S.bar - EPS) out.push({ t: u0 * spu + gap + m.u * spu, voice: CV, midi: m.midi + T, vel: 0.5, hold: 0 });
  return out.filter((x) => x.t < 5.6).sort((a, b) => a.t - b.t);
}
