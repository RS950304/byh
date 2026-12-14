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
import { STEPS, CONDUCTOR, GIFT_VOICE, conductWindows } from '../score.js';
import { WONDER_LAP_LEVEL, GT, GRID, FOLLOW_PRIORITY, PLANTS } from '../../contract.js';
import { parseSong, songById, suggestSong, SONG_IDS } from '../songs.js';

const mod = (a, n) => ((a % n) + n) % n;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const EPS = 1e-6;
const cmpId = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);

// —— 4 圈计划（LAP_PLAN 的力度曲线照用；多出来的列是旋律版新加的，§5.1）——
// 【试验】四圈不再是「同一个模板一圈圈加厚」：每圈换一种织体（都是同一把梳子的别的齿），各圈电平差控制在 3 dB 以内。
//   mel 旋律力度；prop 立件系数；ground / gpat 地面伴奏的力度和疏密；bass / bpat 低音齿；
//   duet 下方三度 / 六度的第二声部；oct8 旋律上方八度的高音齿；answer 长音里高八度的回声；rich 小松多一个音
//   carol 专用：restBars 开头几小节只有固定音型；third / thirdFrom 从第几小节起叠上方三度；osti 固定音型低八度一直走；pedal 属和弦小节的属音连拨；bassUntil 低音走到第几小节为止
const LAB_DEFAULT = [
  { name: '独白', mel: 0.50, prop: 0.72, ground: 0.7, gpat: 1, bass: 0.30, bpat: 1 },
  { name: '摇篮', mel: 0.52, prop: 0.84, ground: 1.0, gpat: 2, bass: 0.30, bpat: 2 },
  { name: '二重唱', mel: 0.55, prop: 0.84, ground: 0.7, gpat: 1, bass: 0.32, bpat: 2, duet: 0.36, answer: true, rich: true },
  { name: '远去', mel: 0.47, prop: 0.64, ground: 0, gpat: 1, bass: 0.26, bpat: 1, oct8: 0.28 },
];
const LAB_LAPS = {
  carol: [
    { name: '钟声起', mel: 0.48, prop: 0.70, ground: 0.7, gpat: 1, bass: 0.30, bpat: 1, restBars: 4 },
    { name: '叠上三度', mel: 0.50, prop: 0.82, ground: 1.0, gpat: 2, bass: 0.30, bpat: 1, third: 0.30, thirdFrom: 8 },
    { name: '众钟齐鸣', mel: 0.54, prop: 0.84, ground: 0.7, gpat: 1, bass: 0.32, bpat: 1, osti: 0.28, ostiSec: 'A', pedal: 0.22, rich: true },
    { name: '只剩钟声', mel: 0.48, prop: 0.62, ground: 0, gpat: 1, bass: 0.26, bpat: 1, bassUntil: 12 },
  ],
};
export const MEL_LAP = Object.freeze(LAB_DEFAULT);
const lapPlansOf = (M) => LAB_LAPS[SONG_IDS[M.id]] || LAB_DEFAULT;
// 【试验 · 拧几圈唱几圈】laps = 1–4。不是把 4 圈版截断：每种圈数从 4 圈里挑哪几圈的「织体」（tex）和哪几段（form），都保证「起 → …… → 收」。
//   4 圈：全部；3 圈：起、高潮、收；2 圈：起、展开；1 圈：排练编配（立件放到台前）。
//   没拧满（1–3 圈）时的收尾 = 发条走完：唱完这几圈，机芯还带着走进下一句，越走越慢，停在乐句中间（见 arrange 末尾 runDown）。
const LAP_PICK = {
  default: { tex: { 2: [0, 2], 3: [0, 2, 3] }, form: { 2: [0, 3], 3: [0, 1, 3] } },
  silent: { tex: { 2: [0, 2], 3: [0, 2, 3] }, form: { 2: [0, 3], 3: [0, 1, 3] } },
  carol: { tex: { 2: [0, 1], 3: [0, 2, 3] }, form: { 2: [0, 1], 3: [0, 2, 3] } },
  sugar: { tex: { 2: [0, 2], 3: [0, 2, 3] }, form: { 2: [0, 1], 3: [0, 1, 2] } },
  green: { tex: { 2: [0, 2], 3: [0, 2, 3] }, form: { 2: [0, 1], 3: [0, 1, 2] } },
};
const pickOf = (M, laps, what) => { const K = LAP_PICK[SONG_IDS[M.id]] || LAP_PICK.default; return laps >= 4 ? [0, 1, 2, 3] : laps === 1 ? [0] : K[what][laps]; };

/** 轻拧一圈的排练编配（§3.2）：立件放到台前 */
export const LAP_REHEARSAL = Object.freeze({ mel: 0.50, prop: 1.0, leads: 2, ground: 1.0, gpat: 2, pad: 0.6, full: true, bass: 0.2, bpat: 2 });
export const MEL_DRIVE = 1.0;        // 旋律版进压限器前的增益（生成式 1.6），件多时的 levelGain 照旧乘在上面
export const PAD_GAIN = 0.03;        // 垫底电平（× 圈系数）
export const SING_VEL = 0.38;        // 第 3 圈跟唱力度（× 圈系数 × melK）
let singVel = SING_VEL;
/** 试参数用（渲染脚本 --sing）：改第 3 圈跟唱力度 */
export function __setSingVel(v) { singVel = v; }
export const BACK_VEL = 0.6, BACK_SUS = 0.45;   // 伴唱：只弹第 1 个音，力度 ×0.6，余音 0.45
export const DECOR_MAX_VEL = 0.30;   // 装饰席位 / 高过旋律的音，力度一律夹到 ≤ 0.30
export const AUR_GAIN = 0.0045, AUR_GAIN3 = 0.004;   // 极光长音每条线（与 index.js 同值）
const EVE_BELL_VEL = 0.46, SLEIGH_VEL = 0.12;
const SING = { tree: ['lab_comb', -12], lamp: ['lab_comb', -12], snowman: ['lab_comb', 0], gift: ['lab_comb', -12], lily: ['lab_comb', 0], stone: ['lab_comb', -12], star: ['lab_comb', 12] };
const SIG_VOICE = { tree: 'lab_comb', lamp: 'lab_comb', snowman: 'lab_comb', gift: 'lab_comb', star: 'lab_comb', lily: 'lab_comb', stone: 'lab_comb' };
const FIG_VOICE = { tree: 'lab_comb', lamp: 'lab_comb', snowman: 'lab_comb', gift: 'lab_comb', star: 'lab_comb', lily: 'lab_comb', stone: 'lab_comb' };
const FROST = ['lab_comb', 'lab_comb', 'lab_comb', 'lab_comb', 'lab_comb'];
const HOLD_VOICES = /(^|_)(glass|celesta|v2harmonica|v2eve_organ)$/;
const DECOR_KINDS = new Set(['star', 'lily', 'snowman']);   // 装饰席位的立件（§6.1）
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
/** 倒影的做暗音色：有 v2dark_ 变体的用它，没有的（滴水）用原音色 */
const darkOf = (v) => v;
const MEL_FAMILY = new Set(['mel', 'mel8', 'grace', 'intro', 'coda', 'duet', 'osti', 'counter', 'rundown']);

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
  const mode = S.home === 'minor' ? 'cold' : plan && plan.mode === 'minor' ? 'cold' : 'warm';   // 【试验】小调曲（钟声颂 / 糖梅仙子 / 绿袖子）一律用原来的小调和声，暖盒不再改成关系大调
  const M = { id, S, name: raw.name, keyShift, T: S.transpose + keyShift, mode, features, suggest: suggestSong(features), react: (score && score.react) || null, cache: new Map() };
  const last = lapTables(M, 4).lapCh[3];
  const fin = last[last.length - 1];
  M.tonicPc = fin.root;
  M.keyMinor = S.home === 'minor' ? mode === 'cold' : fin.minor;
  M.key = NAMES[M.tonicPc] + (M.keyMinor ? 'm' : '');
  return M;
}

/** 每圈的旋律与和声（最后一圈换结尾；laps = 1 时那一圈就是最后一圈） */
function lapTables(M, laps) {
  const S = M.S, form = pickOf(M, laps, 'form').map((k) => S.form[k]), T = M.T, md = M.mode;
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
 * 编一整首。o = { laps: 4 | 1, speed: 0..2, react }。返回
 *   { L, I（前奏拍位数）, events（按 x 排序；x = 相对 B0 的拍位）, ritFrom（渐慢起点，相对 B0）, lastMelX（最后一个旋律音）, endX = laps × 32,
 *     laps: [每圈的事件], leadSets, dropped, count, melK }
 * 事件：{ x, kind: 'note', cls, n, dtSec?, ans?, lapTok? } / { x, kind: 'padT', tones|null, gain, amen? } / { x, kind: 'aur', lines, ans? } / { x, kind: 'bar', bar, lap } / { x, kind: 'giftLid', id, lapTok }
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
   * 一件立件的花样（§5.5）。返回 [{ du, voice, midi, v, hold（unit）}]（基础力度，未乘圈系数 / 伴唱系数）。lead = 领唱（弹全部）。
   * p = { kind, band, st?: Set }；j = 第几圈；u = 吸附后的位置；P = 圈计划（oct = 第 3 圈）
   */
  function figure(p, j, u, lead, P) {
    const ch = chordAt(j, u), mel = melAt(j, u), out = [];
    const add = (du, voice, midi, v, hold = 0, sus = undefined) => { if (midi != null && u + du < L - EPS) out.push({ du, voice, midi: midi < 55 ? midi + 12 : midi, v, hold, sus }); };
    const grown = !!(p.st && p.st.has('grown'));
    const lowT = (x) => 55 + mod(x - 55, 12);   // 低音齿 G3–F♯4
    // 【试验】都是同一把梳子：各种立件靠「音区 + 花样 + 余音长短 + 力度」区分
    switch (p.kind) {
      case 'tree': {   // 中音区上行分解和弦：往上 2 个（rich 的那一圈 3 个；滋长再多 1 个），每隔 sub，不超过旋律 − 3
        let m = pick(ch, 57 + p.band * 2.2, 55, 72, mel);
        add(0, 'lab_comb', m, 0.44);
        if (lead) for (let i = 1; i <= (P.rich ? 3 : 2) + (grown ? 1 : 0) && m != null; i++) {
          const c2 = chordAt(j, u + i * sub), me2 = melAt(j, u + i * sub);
          m = nextUp(c2, m, Math.min(79, (me2 ?? 80) - 3));
          if (m != null && !clash(m, me2)) add(i * sub, 'lab_comb', m, 0.36);
        }
        break;
      }
      case 'lamp': {   // 旋律下方的和弦音（靠里三度，靠外六度到八度），自然余音；领唱 1 主拍后再一个
        const m = pick(ch, (mel ?? 76) - 3 - (7 - p.band), 57, 84, mel);
        add(0, 'lab_comb', m, 0.40);
        if (lead) { const u2 = u + beat, me2 = melAt(j, u2); add(beat, 'lab_comb', pick(chordAt(j, u2), (me2 ?? 76) - 3 - (7 - p.band), 57, 84, me2), 0.32); }
        break;
      }
      case 'snowman': {   // 高音齿：旋律上方 +3…+14 的和弦音（≤ A6），取离 +7 最近的；领唱 2 主拍后往下一个
        let m = pick(ch, (mel ?? 76) + 7, (mel ?? 76) + 3, Math.min((mel ?? 76) + 14, 93), mel, false);
        if (m == null) m = pick(ch, (mel ?? 76) - 5, 60, 84, mel);
        add(0, 'lab_comb', m, 0.28);
        if (lead && m != null) { const u2 = u + beat * 2, c2 = chordAt(j, u2), me2 = melAt(j, u2); const m2 = nextDown(c2, m + 1, 60); if (m2 != null && !clash(m2, me2)) add(beat * 2, 'lab_comb', m2, 0.22); }
        break;
      }
      case 'gift': {   // 「咚」= 制音的低音齿（短）+ 领唱 sub 后一个中音区和弦音
        add(0, 'lab_comb', lowT(ch.bass), 0.46, 0, 0.28);
        if (lead) add(sub, 'lab_comb', pick(chordAt(j, u + sub), 64 + p.band, 57, 76, melAt(j, u + sub)), 0.38);
        break;
      }
      case 'star': {   // 最高的几根齿：旋律上方 ≥ +5、C6 以上的和弦音；领唱 sub/2 后再高一个（倚音式的两连）
        const m = pick(ch, 88 + p.band, Math.max(84, (mel ?? 76) + 5), 100, mel, false);
        add(0, 'lab_comb', m, 0.26);
        if (lead && m != null) { const u2 = u + sub / 2, c2 = chordAt(j, u2), me2 = melAt(j, u2), m2 = nextUp(c2, m, 103); if (m2 != null && !clash(m2, me2)) add(sub / 2, 'lab_comb', m2, 0.2); }
        break;
      }
      case 'lily': {   // 高音区三连音往下（滋长再多一个）
        let m = pick(ch, 86 + p.band, Math.max(79, (mel ?? 76) + 3), 96, mel, false);
        add(0, 'lab_comb', m, 0.26);
        if (lead) for (let i = 1; i <= 2 + (grown ? 1 : 0) && m != null; i++) {
          const u2 = u + (i * beat) / 3, c2 = chordAt(j, u2), me2 = melAt(j, u2);
          m = nextDown(c2, m, Math.max(72, (me2 ?? 60) + 2));
          if (m != null && !clash(m, me2)) add((i * beat) / 3, 'lab_comb', m, 0.2);
        }
        break;
      }
      case 'stone': {   // 制音的短齿连拨两下（和弦音，不撞旋律）
        const m = pick(ch, 70 + p.band, 64, 84, mel, false);
        add(0, 'lab_comb', m, 0.32, 0, 0.25);
        if (lead) add(sub, 'lab_comb', m, 0.2, 0, 0.25);
        break;
      }
      default:
    }
    // 挂霜：余音缩到 0.7（更干、更脆）
    if (p.st && p.st.has('frost')) out.forEach((x) => { x.sus = (x.sus ?? 1) * 0.7; });
    return out;
  }
  return { S, L, bar, beat, sub, pulse, lapMel, lapCh, chordAt, melNoteAt, melAt, melK, tones, clash, pick, nextUp, nextDown, uOf, snap, sectorAt, groundOf, figure };
}

function arrange(M, plan, { laps, speed, react }) {
  const X = context(M, plan, laps, speed);
  const { S, L, bar, beat, sub, pulse, lapMel, lapCh, chordAt, melNoteAt, melAt, melK, tones, clash, pick, nextUp, nextDown, uOf, snap, sectorAt, groundOf, figure } = X;
  const bpb = Math.round(bar / beat), texPick = pickOf(M, laps, 'tex'), plans = laps === 1 ? [LAP_REHEARSAL] : texPick.map((k) => lapPlansOf(M)[k]);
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
  const lastLap = laps - 1;
  const isLastBar = (j, u) => j === lastLap && laps > 1 && u >= L - bar - EPS;
  const step = (u) => (u * STEPS) / L;
  const lvlOf = (j) => WONDER_LAP_LEVEL[laps === 1 ? 1 : texPick[j]] ?? 0.5;
  // 小鸟：它后面第一个不短于 sub 的旋律音前 70 ms 加一个倚音
  const graceAt = new Set();

  // —— 逐圈生成 ——
  for (let j = 0; j < laps; j++) {
    const P = plans[j], base = j * L, mel = lapMel[j], last = j === lastLap && laps > 1, lvl = lvlOf(j);
    for (let b = 0; b < Math.round(L / bar); b++) push({ U: base + b * bar, kind: 'bar', bar: b, lap: j });
    // 旋律：梳齿，永远放行；第 3 圈加八度（超过 D7 改低八度）
    for (const p of props) if (p.kind === 'bird') {
      const H = p.hung ? byId.get(p.partner && p.partner.host) : null;
      const u = H ? uOf(H.step) + sub : uOf(p.step);
      const nx = mel.find((m) => m.u >= u - EPS && m.d >= sub - EPS);
      if (nx) graceAt.add(j + ':' + nx.u);
    }
    for (const m of mel) {
      push({ U: base + m.u, voice: 'lab_comb', midi: m.midi, vel: P.mel * melK, role: 'mel', cls: 'mel', pri: 9, lap: j });
      if (P.oct8) push({ U: base + m.u, voice: 'lab_comb', midi: m.midi + 12 <= 98 ? m.midi + 12 : m.midi - 12, vel: P.oct8 * melK, role: 'mel8', cls: 'fig', pri: 9, lap: j });
      if (graceAt.has(j + ':' + m.u) && !last) {
        // 倚音：上方的邻音（这首歌自己旋律里有的那个：大二度优先，其次小二度）
        const g = melVoices.has(m.midi + 2) ? m.midi + 2 : melVoices.has(m.midi + 1) ? m.midi + 1 : m.midi + 2;
        push({ U: base + m.u, dt: -0.07, voice: 'lab_comb', midi: g, vel: P.mel * 0.45, role: 'grace', cls: 'fig', pri: 9, lap: j });
      }
    }
    // —— 【试验】第二声部 / 上方三度 / 固定音型：同一把梳子上的别的齿，留白段不进 ——
    const scale = (M.keyMinor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map((x) => mod(M.tonicPc + x, 12));
    const stepIn = (m0, n) => { let x = m0, k = 0; const d = Math.sign(n); while (k < Math.abs(n)) { x += d; if (scale.includes(mod(x, 12))) k++; } return x; };   // 沿音阶走 n 级
    const fit = (m0, ch) => (ch.all.includes(mod(m0, 12)) || !ch.all.some((q) => [1, 11].includes(mod(m0 - q, 12))) ? m0 : ch.all.includes(mod(m0 + 1, 12)) ? m0 + 1 : m0 - 1);   // 离和弦音只差半音：让到和弦音上
    if (P.duet) for (const m of mel) {
      if (sectorAt(m.u).type === 'none') continue;
      const ch = chordAt(j, m.u), inCh = (x) => ch.all.includes(mod(x, 12));
      let h = fit(stepIn(m.midi, -2), ch);                                    // 下方三度
      if (!inCh(h) && inCh(m.midi)) { const h6 = fit(stepIn(m.midi, -5), ch); if (inCh(h6)) h = h6; }   // 旋律在和弦音上而三度不在：换下方六度
      if (h < 57 || clash(h, m.midi)) continue;
      push({ U: base + m.u, voice: 'lab_comb', midi: h, vel: P.duet * melK * (m.d < sub - EPS ? 0.8 : 1), role: 'duet', cls: 'fig', pri: 8.5, lap: j, sus: 0.8 });
    }
    if (P.third) for (const m of mel) {
      if (Math.floor(m.u / bar + EPS) < (P.thirdFrom || 0) || sectorAt(m.u).type === 'none') continue;
      const h = stepIn(m.midi, 2);
      if (h <= 100) push({ U: base + m.u, voice: 'lab_comb', midi: h, vel: P.third * melK, role: 'counter', cls: 'fig', pri: 8.5, lap: j, sus: 0.8 });
    }
    if (P.osti && S.sec[P.ostiSec]) {
      const motif = S.sec[P.ostiSec].mel.filter((n) => n.u < bar - EPS), dom = mod(M.tonicPc + 7, 12);
      for (let b = 0; b < Math.round(L / bar); b++) {
        const ch = chordAt(j, b * bar);
        if (sectorAt(b * bar).type === 'none' || (!ch.minor && ch.root === dom)) continue;   // 属和弦的小节让给属音连拨
        for (const n of motif) {
          let mm = n.midi + M.T - 12;
          if (mm < 55) mm += 12;
          if (clash(mm, melAt(j, b * bar + n.u))) continue;
          push({ U: base + b * bar + n.u, voice: 'lab_comb', midi: mm, vel: P.osti * melK, role: 'osti', cls: 'fig', pri: 8.5, lap: j, sus: 0.7 });
        }
      }
    }
    // 垫底 + 低音（§5.3）+ 地面伴奏（§5.4）：每个主拍
    let padKey = null;
    const snowOn = [];   // 这一圈雪人起音（冰段避开）
    for (const p of sounding) if (p.kind === 'snowman') snowOn.push(uOf(p.step));
    for (let u = 0; u < L - EPS; u += beat) {
      const ch = chordAt(j, u), sec = sectorAt(u), g = groundOf(sec), blank = g === 'none';
      const onBar = Math.abs(mod(u, bar)) < EPS || Math.abs(mod(u, bar) - bar) < EPS, bi = Math.round(mod(u, bar) / beat) % bpb, chStart = lapCh[j].some((c) => Math.abs(c.u - u) < EPS);
      const pk = blank ? 'off' : ch.sym + (P.full ? 'f' : '');
      if (pk !== padKey && (onBar || chStart || blank !== (padKey === 'off'))) {
        padKey = pk;
        if (blank) push({ U: base + u, kind: 'padT', tones: null, lap: j });
        else {
          const r = 45 + mod(ch.bass - 45, 12), fifth = r + (mod(ch.tri[2] - ch.bass, 12) || 7);
          const t = [r, fifth];
          if (P.full) t.push(57 + mod(ch.tri[1] - 57, 12));
          push({ U: base + u, kind: 'padT', tones: t, gain: PAD_GAIN * P.pad, lap: j });
        }
      }
      if (blank) continue;
      const barNo0 = Math.floor(u / bar + EPS);
      if (P.restBars && barNo0 < P.restBars) continue;   // 【试验】开头几小节只有旋律
      const bassOn = !(P.bassUntil != null && barNo0 >= P.bassUntil);
      const lastBar = last && u >= L - bar - EPS;
      if (!bassOn) { /* 低音已经收掉 */ } else if (onBar || chStart) { if (P.bpat > 1 || onBar) push({ U: base + u, voice: 'lab_comb', midi: 55 + mod(ch.bass - 55, 12), vel: P.bass, role: 'bass', cls: 'bass', pri: 8, lap: j, sus: CONDUCTOR.BASS_SUS, pan: -0.05 }); }
      else if (!lastBar && ((P.bpat === 2 && bi === bpb - 1) || P.bpat === 3)) push({ U: base + u, voice: 'lab_comb', midi: 55 + mod(ch.tri[bi === bpb - 1 ? 2 : 1] - 55, 12), vel: P.bass * 0.8, role: 'bass', cls: 'bass', pri: 8, lap: j, sus: CONDUCTOR.BASS_SUS, pan: -0.05 });
      if (P.pedal && bassOn && onBar && !ch.minor && ch.root === mod(M.tonicPc + 7, 12)) for (const du of [1, 2]) if (du * sub < bar - EPS) push({ U: base + u + du * sub, voice: 'lab_comb', midi: 55 + mod(ch.root - 55, 12), vel: P.pedal, role: 'bass', cls: 'bass', pri: 8, lap: j, sus: 0.3, pan: -0.05 });
      if (P.ground <= 0) continue;
      const barNo = Math.floor(u / bar), me = melAt(j, u), two = P.gpat === 2;
      const G = P.ground * (0.6 + 0.4 * Math.sqrt(clamp(sec.cov ?? 1, 0, 1)));
      // 段内台地 ≥ 40%：升一个八度（不超过旋律下方小三度，超了就不升）
      const up = (m, me2) => (sec.terrace && m != null && (me2 == null || m + 12 <= me2 - 3) && !clash(m + 12, me2) ? m + 12 : m);
      const gp = (du, voice, midi, vel, cls = 'bed', sus = undefined) => { if (midi != null) push({ U: base + u + du, voice, midi, vel: vel * G, role: 'ground', cls, pri: 1, lap: j, pan: -0.15, body: true, sus }); };
      if (g === 'grass' || g === 'flower') {
        if (two || bi === 0) {
          const T3 = tones(ch, 55, Math.min(74, (me ?? 80) - 3));
          const idx = two ? [0, 1, 2, 1][(barNo * bpb + bi) % 4] : [0, 2, 1, 2][barNo % 4];
          const m = T3[clamp(T3.length - 3 + idx, 0, T3.length - 1)];
          if (m != null && !clash(m, me)) gp(0, g === 'flower' ? 'lab_comb' : 'lab_comb', up(m, me), 0.208);
        }
      } else if (g === 'snow') {
        if (bi === 0 && (two || barNo % 2 === 0)) gp(0, 'lab_comb', up(pick(ch, 70, 62, 79, me), me), 0.18);
      } else if (g === 'water') {
        const steps = two ? Math.round(beat / sub) : 1;
        for (let s = 0; s < steps; s++) {
          const uu = u + s * sub, c2 = chordAt(j, uu), me2 = melAt(j, uu), T3 = tones(c2, 55, Math.min(76, (me2 ?? 80) - 3));
          const q = (barNo * bpb + bi) * steps + s, seq = [0, 1, 2, 3, 2, 1];
          const m = T3[clamp(seq[q % 6] + 1, 0, T3.length - 1)];
          if (m != null && !clash(m, me2)) gp(s * sub, 'lab_comb', up(m, me2), 0.17);
        }
      } else if (g === 'path') {
        if (two || bi === 0) { const m = 57 + mod((bi === 0 ? ch.bass : ch.tri[2]) - 57, 12); if (!clash(m, me)) gp(0, 'lab_comb', m, 0.22, 'bed', 0.3); }
      } else if (g === 'ice') {
        // N2 结冰：每小节第 1 拍一个玻璃高音（G5–G6，装饰席位），避开雪人起音前后各半个主拍
        if (bi === 0 && !snowOn.some((q) => Math.abs(q - u) < beat / 2 - EPS)) gp(0, 'lab_comb', pick(ch, 84, 79, 91, me, false), 0.14);
      }
    }
    // —— 立件 ——
    const singBars = new Set();
    for (const p of props) {
      if (p.hung || p.kind === 'bird' || p.kind === 'lights') continue;   // 挂上的星 / 灯串 / 小鸟：装饰层，见下
      const u = uOf(p.step);
      if (isLastBar(j, u)) continue;   // 第 4 圈最后一小节留给收尾：不响、不发 prop
      const meta = { id: p.id, kind: p.kind, band: p.band, step: p.step };
      if (p.silent) { push({ U: base + u, role: 'prop', cls: 'mel', lap: j, n: { ...meta, primary: true, silent: true } }); continue; }
      const lead = isLead(p, j), k = P.prop;
      let sing = false;
      if (P.sing && lead && SING[p.kind] && !singBars.has(Math.floor(u / bar))) {
        // 第 3 圈：领唱跟着旋律唱它那一小节（每小节只让一件唱）
        singBars.add(Math.floor(u / bar)); sing = true;
        const [voice, oc] = SING[p.kind];
        for (const m of mel) if (m.u >= u - EPS && m.u < u + bar - EPS) push({ U: base + m.u, voice, midi: m.midi + oc > 98 ? m.midi : m.midi + oc, vel: singVel * k * melK, role: 'sing', cls: 'fig', pri: 3, lap: j, id: p.id, kind: p.kind, body: true });
      }
      const fig = sing && p.kind !== 'tree' && p.kind !== 'gift' ? [] : figure(p, j, u, lead, P);
      const notes = lead ? fig : fig.slice(0, 1);
      if (!notes.length) { push({ U: base + u, role: 'prop', cls: 'mel', lap: j, n: { ...meta, primary: true, quiet: true, back: !lead, sing: sing || undefined } }); continue; }
      notes.forEach((x, i) => {
        const vel = x.v * k * (lead ? 1 : BACK_VEL);
        const e = push({ U: base + u + x.du, voice: x.voice, midi: x.midi, vel: DECOR_KINDS.has(p.kind) ? Math.min(vel, DECOR_MAX_VEL) : vel, hold: x.hold, role: 'fig', cls: i === 0 ? 'mel' : 'fig', pri: lead ? 3 : 2, lap: j, id: p.id, kind: p.kind,
          pan: (p.band - 3.5) * 0.08, back: !lead, sus: x.sus != null ? x.sus : lead ? undefined : BACK_SUS, body: true,
          n: i === 0 ? { primary: true, sing: sing || undefined } : { giftGrace: p.kind === 'gift' || undefined } });
        if (i === 0) e.first = true;
      });
      if (p.kind === 'gift') push({ U: base + u + sub, kind: 'giftLid', id: p.id, lap: j });
      // N18 山谷回声：第 1 个音在 3 个拍位后回一次，音高按那时的和弦重取（第 4 圈再减半）
      if (p.st && p.st.has('echo') && notes[0]) {
        const u3 = snap(u + (3 * L) / STEPS);
        if (u3 < L - EPS && !isLastBar(j, u3)) {
          const x = notes[0], m3 = p.kind === 'gift' ? 55 + mod(chordAt(j, u3).bass - 55, 12) : pick(chordAt(j, u3), x.midi, x.midi - 7, x.midi + 7, melAt(j, u3), x.midi < (melAt(j, u) ?? 200));
          if (m3 != null) push({ U: base + u3, voice: x.voice, midi: m3, vel: x.v * k * 0.5 * (last ? 0.5 : 1), role: 'echo', cls: 'fig', pri: 2, lap: j, id: p.id, kind: p.kind, pan: -(p.band - 3.5) * 0.08, body: true });
        }
      }
    }
    // —— 扩展立件与挂件（装饰池；第 4 圈：灯串、小鸟只发事件，其余减半）——
    const k4 = last ? 0.5 : 1;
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
        push({ U: base + uu, voice: 'lab_comb', midi: m ?? 84, vel: 0.22 * P.prop, role: 'decor', cls: 'decor', pri: 2, lap: j, id: Lp.id, kind: 'lights', sus: 0.5, body: true,
          n: { mute: !leadStr || last || m == null, ev: i === 1 ? evp : undefined } });
      }
    }
    for (const T of props) {   // 挂上的星（E-p2 R6）：宿主小松花样之后 1.5 个主拍一声「叮」，同时是星的 prop 事件
      if (T.kind !== 'tree' || !T.partner || T.partner.crown == null) continue;
      const star = byId.get(T.partner.crown);
      if (!star || !star.hung) continue;
      const uu = snap(uOf(T.step) + 1.5 * beat);
      if (uu >= L - EPS || isLastBar(j, uu)) continue;
      const m = pick(chordAt(j, uu), 88 + star.band, Math.max(84, (melAt(j, uu) ?? 76) + 5), 100, melAt(j, uu), false);
      push({ U: base + uu, voice: 'lab_comb', midi: m ?? 88, vel: 0.32 * k4, role: 'decor', cls: 'decor', pri: 2, lap: j, id: T.id, sus: 0.4, pan: (star.band - 3.5) * 0.08,
        n: { mute: m == null, finial: { id: star.id, band: star.band, step: star.step, host: T.id } } });
    }
    const birdAt = new Set();
    for (const B of props.filter((q) => q.kind === 'bird').sort((a, b) => cmpId(a.id, b.id))) {   // 小鸟：C7 两声（隔 sub/2）；挂着 = 宿主起音后 sub
      const H = B.hung ? byId.get(B.partner && B.partner.host) : null;
      const u = H ? uOf(H.step) + sub : uOf(B.step);
      if (u >= L - EPS || isLastBar(j, u)) continue;
      const mute = birdAt.has(u) || last;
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
        if (!last) push({ U: base + u + sub, voice: 'v2x_click', midi: 76, vel: 0.18, role: 'decor', cls: 'decor', pri: 2, lap: j, body: true });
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
      push({ U: base + uu, voice: 'lab_comb', midi: m ?? 84, vel: 0.21 * k4, role: 'decor', cls: 'decor', pri: 2, lap: j, id: O.id, kind: 'snowman', body: true, pan: (O.band - 3.5) * 0.08,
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
      push({ U: base + uu, voice: 'lab_comb', midi: t[t.length - 1], vel: 0.3 * k4, role: 'decor', cls: 'decor', pri: 2, lap: j, id: p.id, pan: 0.2 });
      if (!last) push({ U: base + uu + sub, voice: 'lab_comb', midi: t[t.length - 2], vel: 0.24, role: 'decor', cls: 'decor', pri: 2, lap: j, id: p.id, pan: 0.28 });
    }
    if (top !== 'aurora' && !last) {   // 映光（还没成极光时）：光源后半拍一条很高的玻璃琴长音，全盒最多 2 条
      let gl = 0;
      for (const p of [...sounding].sort((a, b) => a.step - b.step)) {
        if (!p.st.has('glint') || gl >= 2) continue;
        const uu = uOf(p.step) + beat / 2;
        if (uu >= L - EPS) continue;
        const m = pick(chordAt(j, uu), 84 + p.band, 81, 93, melAt(j, uu), false);
        if (m == null) continue;
        push({ U: base + uu, voice: 'lab_comb', midi: m, vel: 0.3, hold: 2.5 * beat, role: 'decor', cls: 'decor', pri: 2, lap: j, id: p.id, pan: -0.3 });
        gl++;
      }
    }
    // —— 跟随音（N17 炉边 / N5 点亮 / N12 倒影 / N6 暖意，每件最多一个，按优先级）：立件之后 2 个主拍；第 4 圈不响 ——
    if (!last) for (const p of [...sounding].sort((a, b) => a.step - b.step)) {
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
      const voiceOfSrc = rid === 'N17' ? 'lab_comb' : src && src.kind === 'star' ? 'lab_comb' : src && src.kind === 'lamp' ? 'lab_comb' : p.light === 'cold' ? 'lab_comb' : 'lab_comb';
      if (rid === 'N17' || rid === 'N5') {
        const tgt = src ? (src.kind === 'star' ? 84 : 72) + src.band : 72 + p.band;
        const a = pick(chordAt(j, u2), tgt, 60, 93, melAt(j, u2));
        if (a == null) continue;
        list.push({ u: u2, midi: a, vel: rid === 'N17' ? 0.4 : 0.36, voice: voiceOfSrc });
        const u3 = u2 + beat;
        if (u3 < L - EPS) { const c3 = chordAt(j, u3), me3 = melAt(j, u3), b2 = nextDown(c3, a, 55); if (b2 != null && !clash(b2, me3)) list.push({ u: u3, midi: b2, vel: rid === 'N17' ? 0.34 : 0.3, voice: voiceOfSrc }); }
      } else if (rid === 'N12') {
        // 倒影：它的花样低八度、做暗（v2dark_），2 个主拍后，音高按那时的和弦重取
        const fig = figure(p, j, u0, true, P);
        for (const x of fig) {
          const uu = u2 + x.du;
          if (uu >= L - EPS) break;
          const q = pick(chordAt(j, uu), x.midi - 12, 40, 84, melAt(j, uu));
          if (q != null) list.push({ u: uu, midi: q, vel: (0.35 * x.v) / fig[0].v, voice: darkOf(x.voice), hold: x.hold * 0.5 });
        }
      } else {
        // 暖意：2 个主拍后一个钟琴高音（装饰席位）
        const q = pick(chordAt(j, u2), 84 + ((p.step * 7 + p.band) % 10), 84, 93, melAt(j, u2), false);
        if (q != null) list.push({ u: u2, midi: q, vel: 0.18, voice: 'lab_comb' });
      }
      list.forEach((x, i) => push({ U: base + x.u, voice: x.voice, midi: x.midi, vel: x.vel * P.prop, hold: x.hold || 0, role: 'follow', cls: 'follow', pri: 2.5, lap: j, id: p.id, kind: p.kind, pan: -(p.band - 3.5) * 0.08,
        n: { rid, src: src ? src.id : null, first: i === 0 } }));
    }
    // —— 第 3 圈对答（§5.7）——
    if (P.answer && wonder !== 'aurora') {
      const voice = wonder === 'festive' ? 'v2tubular' : wonder === 'eve' ? 'v2eve_organ' : 'lab_comb';
      const cls = wonder ? 'lap3' : 'answer';
      mel.forEach((m, i) => {
        if (m.d < beat * 2 - EPS || i < 2) return;
        if (sectorAt(m.u + beat).type === 'none') return;   // 留白段只有旋律
        if (voice === 'v2eve_organ') { const c = chordAt(j, m.u + beat); const x = pick(c, m.midi - 8, 55, 79, m.midi); if (x != null) push({ U: base + m.u + beat, voice, midi: x, vel: 0.4, role: 'answer', cls, pri: 4, lap: j, hold: m.d - beat, ans: true }); return; }
        const motif = mel.slice(Math.max(0, i - 3), i).filter((x) => m.u - x.u <= bar * 1.5 + EPS);
        const room = m.d - beat, st = Math.min(sub, room / Math.max(1, motif.length));
        let firstA = true;
        motif.forEach((x, q) => {
          const uu = m.u + beat + q * st, c = chordAt(j, uu);
          let y = voice === 'lab_comb' ? (x.midi + 12 <= 100 ? x.midi + 12 : x.midi) : x.midi - 12;   // 【试验】长音里的回声放到高八度的齿上，很轻
          if (!c.all.includes(mod(y, 12)) && clash(y, m.midi)) return;
          if (voice === 'v2tubular') y = clamp(y, 55, 79);
          push({ U: base + uu, voice, midi: y, vel: voice === 'lab_comb' ? 0.24 : 0.3, role: 'answer', cls, pri: 4, lap: j, ans: firstA, pan: 0.25, sus: voice === 'lab_comb' ? 0.7 : undefined });
          firstA = false;
        });
      });
    }
    // —— 奇观（§5.8）：只上色，不改旋律 ——
    if (wonder === 'eve') {
      const c0 = chordAt(j, 0), r = 48 + mod(c0.root - 48, 12);
      if (j === 0 || (j === 2 && laps > 1)) {
        push({ U: base, voice: 'v2eve_bell', midi: r, vel: EVE_BELL_VEL * lvl, role: 'wonder', cls: 'lap3', pri: 6, lap: j, pan: -0.05 });
        push({ U: base, dt: 0.03, voice: 'v2eve_bell', midi: r + 7, vel: EVE_BELL_VEL * 0.62 * lvl, role: 'wonder', cls: 'lap3', pri: 6, lap: j, pan: 0.08 });
      }
      if (j === 1 || laps === 1) for (let u = beat / 2; u < L - EPS; u += beat) {
        if (sectorAt(u).type === 'none') continue;
        const m = pick(chordAt(j, u), 96, 91, 102, null, false);
        if (m != null) push({ U: base + u, voice: 'v2eve_sleigh', midi: m, vel: SLEIGH_VEL, role: 'wonder', cls: 'decor', pri: 6, lap: j, pan: 0.27 });
      }
    } else if (wonder === 'festive') {
      const tonic = 72 + mod(M.tonicPc - 72, 12), run = M.keyMinor ? [12, 10, 7, 3, 0] : [12, 9, 7, 4, 0];
      (last ? [12] : run).forEach((iv, i) => push({ U: base + i * sub, voice: 'v2tubular', midi: tonic + iv - 12, vel: 0.42 * lvl, role: 'wonder', cls: 'lap3', pri: 6, lap: j, pan: 0.18 - 0.09 * i }));
    } else if (wonder === 'aurora') {
      // 每个和弦（不短于一小节或落在小节线上的）两条长音：三音、五音，C6–B6；留白段淡出；第 3 圈第三条线贴旋律长音
      let lastBlank = null;
      const marks = new Set(lapCh[j].filter((c) => !(c.d < bar - EPS && Math.abs(mod(c.u, bar)) > EPS)).map((c) => c.u));
      for (let s = 0; s < 8; s++) marks.add(snap((s * L) / 8));
      for (const u of [...marks].sort((a, b) => a - b)) {
        const blank = sectorAt(u).type === 'none';
        if (blank) { if (lastBlank !== true) push({ U: base + u, kind: 'aur', lines: [[0, null], [1, null]], lap: j }); lastBlank = true; continue; }
        const c = chordAt(j, u);
        if (lastBlank === false && Math.abs(c.u - u) > EPS && !lapCh[j].some((x) => Math.abs(x.u - u) < EPS)) continue;   // 段界但和弦没变、也不是从留白回来
        lastBlank = false;
        const a = 84 + mod(c.tri[1] - 84, 12), b = 84 + mod(c.tri[2] - 84, 12);
        push({ U: base + u, kind: 'aur', lines: [[0, a, AUR_GAIN * lvl], [1, b, AUR_GAIN * lvl * 0.8]], lap: j });
      }
      if (P.answer) for (const m of mel) if (m.d >= beat * 2 - EPS && sectorAt(m.u).type !== 'none') {
        push({ U: base + m.u, kind: 'aur', lines: [[2, m.midi + 12, AUR_GAIN3 * lvl]], lap: j, ans: true });
        push({ U: base + m.u + m.d - sub / 2, kind: 'aur', lines: [[2, null]], lap: j });
      }
    }
  }

  // —— 前奏（最后一句的引用，或拨弦低音的 vamp）：立件、地面伴奏都不响 ——
  let introU;
  const firstProp = [...sounding].sort((a, b) => a.step - b.step || cmpId(a.id, b.id))[0];
  const sig = (firstProp && SIG_VOICE[firstProp.kind]) || 'lab_comb';
  const c1 = lapCh[0][0];
  if (S.intro.type === 'quote') {
    introU = S.intro.to - S.intro.from;
    const src = S.sec[S.intro.sec];
    for (const m of src.mel) if (m.u >= S.intro.from - EPS && m.u < S.intro.to - EPS) push({ U: m.u - S.intro.to, voice: sig, midi: m.midi + M.T, vel: 0.5, role: 'intro', cls: 'mel', pri: 9, lap: -1 });
    {   // 【试验】前奏末音是长音时：后半截补一个上行的分解和弦弱起，接到第 1 圈第一个旋律音（原来这里空着 1–1.5 秒）
      const iq = src.mel.filter((m) => m.u >= S.intro.from - EPS && m.u < S.intro.to - EPS), lastI = iq[iq.length - 1];
      if (lastI && lastI.d >= 2 * beat - EPS) {
        const T3 = tones(c1, 57, lapMel[0][0].midi - 2);
        const k = Math.min(3, T3.length, Math.floor((lastI.d - beat) / sub + EPS));
        for (let i = 0; i < k; i++) push({ U: -(k - i) * sub, voice: 'lab_comb', midi: T3[T3.length - k + i], vel: 0.26 + 0.04 * i, role: 'intro', cls: 'mel', pri: 8, lap: -1, sus: 0.8 });
      }
    }
    if (painted) {   // 空盒子的前奏也只有旋律
      const ic = src[M.mode].filter((c) => c.u + c.d > S.intro.from + EPS && c.u < S.intro.to - EPS);
      for (const c of ic) { const r = 45 + mod(c.bass + M.T - 45, 12); push({ U: Math.max(c.u, S.intro.from) - S.intro.to, kind: 'padT', tones: [r, r + 7], gain: PAD_GAIN * 0.4, lap: -1 }); }
      push({ U: -introU, voice: 'lab_comb', midi: 55 + mod(ic[0].bass + M.T - 55, 12), vel: 0.26, role: 'bass', cls: 'bass', pri: 8, lap: -1, pan: -0.05 });
    }
  } else {
    introU = S.intro.bars * bar;
    const r = 45 + mod(c1.bass - 45, 12);
    if (painted) push({ U: -introU, kind: 'padT', tones: [r, r + 7], gain: PAD_GAIN * 0.4, lap: -1 });
    for (let u = 0; u < introU - EPS; u += beat) push({ U: u - introU, voice: 'lab_comb', midi: 57 + mod((Math.round(u / beat) % 2 ? c1.tri[2] : c1.bass) - 57, 12), sus: 0.3, vel: 0.3, role: 'intro', cls: 'mel', pri: 8, lap: -1 });
  }
  // 极光：前奏里长音先收掉（第 1 圈开头再进）
  if (wonder === 'aurora') push({ U: -introU, kind: 'aur', lines: [[0, null], [1, null], [2, null]], lap: -1 });

  // —— 收尾：最后一个旋律音落下时，竖琴主和弦琶音 + 低音根音；平安夜再加阿门终止 ——
  const lastMel = lapMel[lastLap][lapMel[lastLap].length - 1], cEnd = chordAt(lastLap, lastMel.u), UE = lastLap * L + lastMel.u;
  {
    // 【试验】收尾：最后一个旋律音先自己响；约 1 秒后一串慢琶音（每音 170 ms，很轻）从低音齿往上，落在主音的高八度；之后只有齿自己的余音，没有垫音
    const runDown = laps < 4;
    if (!runDown) {
      const r = 55 + mod(cEnd.root - 55, 12), third = mod(cEnd.tri[1] - cEnd.root, 12);
      [r, r + 7, r + 12 + third, r + 24].forEach((m, i) => push({ U: UE, dt: 0.95 + i * 0.17, voice: 'lab_comb', midi: m, vel: [0.30, 0.26, 0.26, 0.30][i], role: 'coda', cls: 'mel', pri: 9, lap: lastLap }));
    }
    if (wonder === 'aurora') push({ U: UE, kind: 'aur', lines: [[0, null], [1, null], [2, null]], lap: lastLap });
  }
  if (wonder === 'eve' && laps > 1) {   // 阿门：最后一个音之后 2.2 秒管风琴 IV（1.6 秒）→ I，同时一声教堂钟
    const r = 45 + mod(cEnd.root - 45, 12), iv = r + 5, third = cEnd.minor ? 15 : 16;
    push({ U: UE, dt: 2.2, kind: 'padT', tones: [iv, iv + 7, iv + third], gain: PAD_GAIN * 0.6, lap: lastLap });
    push({ U: UE, dt: 3.8, kind: 'padT', tones: [r, r + 7, r + third], gain: PAD_GAIN * 0.6, lap: lastLap, amen: true });
    push({ U: UE, dt: 3.8, voice: 'v2eve_bell', midi: 48 + mod(cEnd.root - 48, 12), vel: 0.4, role: 'wonder', cls: 'lap3', pri: 6, lap: lastLap });
  }

  // 【试验】发条走完（没拧满）：这几圈唱完后，滚筒还带着走进下一句——只剩旋律和头一个低音齿，一个比一个轻，停在乐句中间。
  //   走多远：一小节不到 1.2 秒的歌走 2.5 小节，否则 1.5 小节（都不落在乐句结束的地方）；速度由 index.js 从这里一路放慢到停
  let tailU = 0;
  if (laps < 4) {
    const secN = S.sec[S.form[0]], barSec = (S.lapSeconds[speed] / L) * bar;
    tailU = Math.min(L / 2, (barSec < 1.2 ? 2.5 : 1.5) * bar);
    const tn = secN.mel.filter((m) => m.u < tailU - EPS), c0 = lapCh[0][0];
    if (painted && sectorAt(0).type !== 'none') push({ U: laps * L, voice: 'lab_comb', midi: 55 + mod(c0.bass - 55, 12), vel: 0.22, role: 'bass', cls: 'bass', pri: 8, lap: lastLap, sus: 0.6 });
    tn.forEach((m, i) => push({ U: laps * L + m.u, voice: 'lab_comb', midi: m.midi + M.T, vel: (0.44 - 0.16 * (i / Math.max(1, tn.length - 1))) * melK, role: 'rundown', cls: 'mel', pri: 9, lap: lastLap }));
  }

  // —— §6.3 预算：每个 sub/2 格子里，旋律、低音之外最多 3 个起音（领唱 / 跟唱 > 伴唱 > 地面）；旋律在跑的那一拍，地面只留正拍 ——
  let dropped = 0;
  const kill = new Set();
  const slot = new Map();
  const counts = (e) => e.voice && !MEL_FAMILY.has(e.role) && e.role !== 'bass' && !(e.n && (e.n.mute || e.n.quiet || e.n.silent));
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
  // 旋律之外，力度 > 0.30 的音不得高于当时的旋律音（跟唱、旋律八度除外）
  for (const e of ev) {
    if (!e.voice || MEL_FAMILY.has(e.role) || e.role === 'sing' || e.lap < 0) continue;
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
        const lv = bl ? FIG_VOICE[bl.q.kind] : 'lab_comb';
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
    if (kill.has(e)) continue;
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
    n.hold = e.hold > 0 && HOLD_VOICES.test(String(e.voice)) ? toX(e.hold) : 0;
    if (!e.voice) { n.vel = 0; }
    out.push({ x, kind: 'note', cls: e.cls || 'bed', n, dtSec: e.dt || 0, lap: e.lap, ans: e.ans || undefined });
  }
  out.sort((a, b) => a.x - b.x || (a.dtSec || 0) - (b.dtSec || 0));
  const lapsArr = Array.from({ length: laps }, () => []);
  for (const e of out) if (e.lap >= 0) lapsArr[e.lap].push(e);
  const ritU = Math.max(2 * bar, 4 * beat);
  const count = {};
  for (const e of out) if (e.kind === 'note' && !(e.n.mute || e.n.quiet || e.n.silent)) { const k = e.n.role + (e.lap >= 0 ? e.lap + 1 : 0); count[k] = (count[k] || 0) + 1; }
  return { L, I: toX(introU), introU, events: out, laps: lapsArr, nLaps: laps, ritFrom: tailU ? toX(laps * L - beat) : toX(laps * L - ritU), ritTo: tailU ? 0.3 : null, runDown: tailU > 0, lastMelX: toX(UE), endX: toX(laps * L + tailU), leadSets: leadSets ? leadSets.map((s) => [...s]) : null,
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
  if (withMel) for (const m of X.lapMel[0]) if (m.u >= from - EPS && m.u < from + 1.6 / spu - EPS) out.push({ t: (m.u - from) * spu, voice: 'lab_comb', midi: m.midi, vel: 0.5, hold: 0 });
  if (kind === 'bird') { out.push({ t: (u - from) * spu, voice: 'v2x_chirp', midi: 96, vel: 0.3, hold: 0 }, { t: (u - from + X.sub / 2) * spu, voice: 'v2x_chirp', midi: 96, vel: 0.26, hold: 0 }); }
  else if (kind === 'lights') { let m = X.pick(X.chordAt(0, u), 86, 84, 96, X.melAt(0, u), false); for (let i = 1; i <= 2 && m != null; i++) { out.push({ t: (u - from + i * X.sub) * spu, voice: 'lab_comb', midi: m, vel: 0.3, hold: 0 }); m = X.nextUp(X.chordAt(0, u), m, 98); } }
  else for (const x of X.figure(fake, 0, u, true, LAP_REHEARSAL)) out.push({ t: (u - from + x.du) * spu, voice: x.voice, midi: x.midi, vel: Math.min(1, x.v), hold: HOLD_VOICES.test(x.voice) ? x.hold * spu : 0 });
  return out.filter((x) => x.t < 1.6 - 1e-3).sort((a, b2) => a.t - b2.t);
}
/** 选歌试听 previewSong（§8.2）：前奏那一句 + 第 1、2 小节，梳齿，约 5 秒（vamp 前奏 = 两小节拨弦低音） */
export function previewSongNotes(id, speed = 1, mode = null) {
  const raw = songById(id);
  if (!raw) return [];
  const S = parseSong(raw), sp = clamp(speed, 0, 2), spu = S.lapSeconds[sp] / S.lapUnits, T = S.transpose, md = mode || (S.home === 'major' ? 'warm' : 'cold');
  const out = [];
  let u0 = 0;
  if (S.intro.type === 'quote') {
    u0 = S.intro.to - S.intro.from;
    for (const m of S.sec[S.intro.sec].mel) if (m.u >= S.intro.from - EPS && m.u < S.intro.to - EPS) out.push({ t: (m.u - S.intro.from) * spu, voice: 'lab_comb', midi: m.midi + T, vel: 0.5, hold: 0 });
  } else {
    u0 = S.intro.bars * S.bar;
    const c = S.sec[S.form[0]][md][0];
    for (let u = 0; u < u0 - EPS; u += S.beat) out.push({ t: u * spu, voice: 'lab_comb', midi: 45 + mod((Math.round(u / S.beat) % 2 ? c.root + c.iv[2] : c.bass) + T - 45, 12), vel: 0.36, hold: 0 });
  }
  const gap = 0.35;
  for (const m of S.sec[S.form[0]].mel) if (m.u < 2 * S.bar - EPS) out.push({ t: u0 * spu + gap + m.u * spu, voice: 'lab_comb', midi: m.midi + T, vel: 0.5, hold: 0 });
  return out.filter((x) => x.t < 5.6).sort((a, b) => a.t - b.t);
}
