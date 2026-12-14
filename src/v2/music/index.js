// v2 音乐：一圈 32 拍的实时调度。地面定和弦 + 单声部伴奏 + 长音垫底；立件按种类带小乐句。
// 时间：createClock() 给出 pos(t)（拍，连续），所有发声都按 clock.timeAt(拍位置) 排进 Web Audio 时钟；
// 改速度、暂停、恢复只改「已排程时刻之后」的时间轴，所以 pos 与实际发声严格一致。
// 一首歌 = 4 圈变奏（M1.5）：同一个摆法，第 1 圈原样；第 2 圈立件升八度、伴奏改分解和弦；第 3 圈加手摇铃对答、
// 垫底走下行低音；第 4 圈只剩垫底 + 立件，最后一拍回主音。圈数从 start()（idle 之后）算起，暂停 / 恢复接着数。
// 第六轮：拧一次 = 一首歌。start() 排好整首：前奏（签名，4 拍）→ 4 圈（LAP_PLAN 的力度 / 编配）→ 第 4 圈最后 8 拍渐慢，
// 尾声再放一次签名、经五音落到主音，滑停一拍后停住（state 回到 idle，发 'end' 事件）。暂停 / 恢复 / 换速度之后重新排渐慢。
// M2（反应与奇观，docs/m2-contract.md §6）：setScore 收 score.react（求值器结果）→ 乐句按状态改写、跟随音、装饰发声池（同时 ≤ 3）、
// 排第一的奇观接第 3 圈（节日树 = 管钟、极光 = 第三条长音），调式按圈锁存；另有 reveal()（先旧音后新音）和 brushFeel()（刷地手感声）。
// 发声管理：所有音经 music 自己的准入 / 让位（sound()），立件主音永远不被偷——发声数到顶时先让装饰、手感、伴奏、对答、跟随音，
// 再不够才收掉响了 1 秒以上的立件尾巴（那时已衰减 ≥ 28 dB），引擎自己的「偷最老的」不再触发。
// 声音重做（2026-12-08，docs/声音重做方案.html，候选 C）：旋律版里所有带音高的音都是同一把梳子（voices.js 的 v2comb），走梳子自己的总线
// （音板 EQ、卷积混响约 2.3 秒、调速风扇底噪、限幅 + 软削波，真峰值 ≤ −1 dBTP）；垫底长音、极光长音不要了。拧几圈唱几圈：start({ laps: 1..4 })，
// 没拧满时是「发条走完」的收尾（唱完这几圈，走进下一句，越走越慢，停在乐句中间）。生成式（没选歌，?song=0）的声音没动。
// 接口见 README.md。
import { createEngine } from '../../audio/engine.js';
import { BUILDERS } from '../../audio/voices.js';
import { WONDER_LAP_LEVEL, DECOR_MAX } from '../contract.js';
import { createClock } from './clock.js';
import { buildPlan, phraseOf, STEPS, SEG_BEATS, LAP_SECONDS, CH, GROUND_SOUND, PAT2_VEL, FLOWER_VOICE, KIND_SOUND, ECHO_BEATS, degMidi, mtof,
  LAP_PLAN, INTRO_BEATS, CODA_BEATS, RIT_BEATS, RIT_TO, BOOKEND_VOICE, AIR_VOICE, BASS_VOICE,
  allowedPcs, nearestIn, belowIn, dongMidi, GIFT_VOICE, ICE_SPARK_VEL, pc, CONDUCTOR, FUSION, fusionOf } from './score.js';
import { registerVoices, registerEveVoices, registerXVoices, makePad, makeOrgan, makeAurora, susVoice, borrowVoice, symVoice, knockVoice, makeBody, BODY_STYLES,
  registerComb, makeCombBus, COMB_VOICE, COMB_MOBILE_SUS, combMidi } from './voices.js';
import { prepareMelody, arrangeSong, tuneOf, boxFeatures, previewBarNotes, previewSongNotes, MEL_DRIVE, arrOf } from './melody.js';
import { suggestSong, SONGS, SONG_ORDER } from './songs.js';

const LOOK = 0.15;          // 提前排程（秒）：事件回调比发声早约 0.12–0.15 s
const TICK_MS = 25;
const LATE = 0.03;          // 定时器卡住时，晚于这么多的音直接丢掉，不补发
const BED_CAP = 6;          // 伴奏同时最多 6 个音
const WIND_GAP = 0.12;      // 上弦每一下的间隔
const START_BEATS = 8, START_SLOW = 1.9;   // 起步：约 8 拍从 1.9 倍拍长收到正常
const STOP_BEATS = 2, RESUME_BEATS = 2, SPEED_BEATS = 2;
const STEAL_FADE = 0.3;
export const VARIATIONS = 4;  // 一首歌 = 4 圈变奏
// 电平（第六轮）：按最响的第 3 圈对齐——第 3 圈峰值约 −3.5 dBFS，压限器在第 3 圈的增益衰减 ≤ 约 2 dB。
//   DRIVE = 进压限器之前的增益；MASTER = 引擎总音量（原 0.7）。压限器带自动补偿增益，输出有上限，
//   所以就算谱极密也到不了 0 dBFS（selftest 有一条压力渲染）。
export const DRIVE = 1.6;
export const MASTER = 1.3;
/** 件多时的电平补偿接到梳子总线上时打的折（levelGain 的幂）：见 applyPending */
export const COMB_LEVEL_K = 0.5;
const NEUTRAL = Object.freeze({ prop: 1, bed: 1, pad: 1, padFull: true, bass: 0, bassPat: 'root', air: 0, answer: 0 }); // 空盒子（整圈没地面）：不变奏
const MEL_ROLES = new Set(['prop', 'echo', 'hearth', 'follow', 'motif', 'final', 'reveal']);
// 让位的先后（小的先让）。立件主音（mel，响了不到 TAIL_AGE 秒）永远不让
const CLASS_RANK = { sym: 0, decor: 0, feel: 1, fx: 2, air: 3, sparkle: 3, bed: 4, answer: 5, follow: 6, melTail: 6.5, bass: 7, fig: 7.5, lap3: 8 };   // fig：旋律版的旋律八度 / 跟唱 / 花样后续音 / 回声
const TAIL_AGE = 1.0;
const ENGINE_SLACK = 6;
const FEEL_MAX = 2, FEEL_GAP = 0.07;      // 刷地手感声：同时 ≤ 2 个，两下之间 ≥ 70 ms
// 奇观（§4）：常驻声音和第 3 圈只给 result.top。平安夜（eve）的声音先留口子、关着（12/24 前、节日树经用户看过之后再开）
export const EVE_SOUND = true;   // E-p2（12-02，S-p1 §三 B）：平安夜的声音做完、打开
// 平安夜各层的电平：教堂钟（×圈强度）、雪橇铃（第 2 圈反拍）、第 3 圈对答的管风琴长音（×LAP_PLAN.answer）、管风琴垫底（×平常垫底的电平）
const EVE_BELL_VEL = 0.46, SLEIGH_VEL = 0.12, EVE_ANSWER_VEL = 0.9, EVE_ANSWER_HOLD = 0.9, ORGAN_GAIN = 0.9;
const WONDER_SOUND = new Set(['festive', 'aurora']);
const AUR_GAIN = 0.0045, AUR_GAIN3 = 0.004;   // 极光长音每条线的电平（×圈强度）
const REVEAL_BEAT = 0.3;                       // 停着时揭晓音按每拍 0.3 秒放
// 引擎总线上的压限器（DynamicsCompressorNode）自带固定的预读延迟（Chrome 实测 6 ms）。
// 所有发声提前这么多排程，让「真正出声的时刻」= 事件的 when = pos 到达整拍的时刻。启动时离线实测一次。
const DEFAULT_LATENCY = 0.006;
async function measureLatency(sr) {
  const OAC = typeof OfflineAudioContext !== 'undefined' ? OfflineAudioContext : null;
  if (!OAC) return DEFAULT_LATENCY;
  const oc = new OAC(1, Math.round(sr * 0.05), sr);
  const comp = oc.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 12; comp.attack.value = 0.002; comp.release.value = 0.2;
  const b = oc.createBuffer(1, 64, sr); b.getChannelData(0)[0] = 0.25;
  const src = oc.createBufferSource(); src.buffer = b; src.connect(comp); comp.connect(oc.destination); src.start(0);
  const out = (await oc.startRendering()).getChannelData(0);
  for (let i = 0; i < out.length; i++) if (Math.abs(out[i]) > 1e-6) return i / sr;
  return DEFAULT_LATENCY;
}

export { LAP_SECONDS, STEPS, CONDUCTOR, FUSION, BODY_STYLES };
// 音色融合 ①：哪些音经过共用音箱——机芯自己弹的（立件乐句 / 伴唱 / 回声 / 跟随音 / 签名 / 空气层 / 地面伴奏 / 花丛闪光 / 揭晓 / 试听 / 共振）。
//   不经过：铃类（手摇铃、钟琴、管钟）、拇指琴对答、奇观层（含平安夜的钟 / 雪橇铃 / 管风琴）、装饰（滴水、玻璃琴长音、树顶「叮」）、
//   低音、垫底、手感声、棘轮；铃兰整件不经过（E-fusion-spec §1.1）
const BODY_ROLES = new Set(['prop', 'echo', 'hearth', 'follow', 'motif', 'final', 'reveal', 'air', 'bed', 'sparkle', 'sym']);
const BODY_SKIP = /handbell|glock|tubular|harmonica|kalimba|drop|v2bass|v2eve_/;
const SYM_MAX = 2;

/**
 * @param audio  src/audio/index.js 的 createAudio() 实例（已 unlock），或任何带 .context 的对象
 * @param opts   { mobile?, volume?, destination?, manual?, fusion? }  manual：测试用，由外部调用 _setNow()/_tick() 推进；
 *               fusion：音色融合开关（'0' / '1' / '12' / '123' 或覆盖 FUSION 的对象，默认全关，见 score.js FUSION）
 */
/** 总输出的安全软削波：|x| ≤ 0.74 原样，之上平滑逼近 0.86（约 −1.3 dBFS） */
function safetyCurve(knee = 0.74, top = 0.86) {
  const n = 4097, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const s = (i / (n - 1)) * 2 - 1, m = Math.abs(s); c[i] = Math.sign(s) * (m <= knee ? m : knee + (top - knee) * Math.tanh((m - knee) / (top - knee))); }
  return c;
}
export function createMusic(audio, opts = {}) {
  const ctx = audio && audio.context;
  if (!ctx) throw new Error('[music] createMusic 需要已解锁的 audio（audio.context 为空）');
  registerVoices();
  registerEveVoices();
  registerXVoices();
  registerComb();
  const manual = !!opts.manual;
  let manualNow = 0;
  const now = () => (manual ? manualNow : ctx.currentTime);
  const mobile = opts.mobile ?? (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
  const maxVoices = mobile ? 20 : 32;

  // 自己的一台引擎（压限 + 混响 + 发声池），主输出改接到 out，便于整体音量；不影响 shell 用的 audio.engine
  // 引擎的上限放宽 ENGINE_SLACK 个：真正的上限（maxVoices）由 music 自己按让位次序管（sound / admit / makeRoom）。
  // 引擎「偷最老的」不分立件还是装饰，只留作安全网——提前排程窗口（0.15 s）里先后排进去的音偶尔会多出一两个，不该轮到它去偷立件音
  const eng = createEngine(ctx, { manual: true, maxVoices: maxVoices + ENGINE_SLACK, volume: opts.volume ?? MASTER });
  const drive0 = opts.drive ?? DRIVE;
  let curDrive = drive0;   // 指挥层电平补偿后的 DRIVE（见 applyPending）
  let curComb = 1;         // 梳子总线输入（件多时的电平补偿）
  eng.bus.input.gain.value = drive0;
  if (eng.bus.tone) eng.bus.tone.gain.value = -2;   // 引擎总线 6 kHz 高架原 −4 dB：放回一点空气（只改音乐自己这台引擎）
  const out = ctx.createGain();
  eng.bus.master.disconnect();
  eng.bus.master.connect(out);
  // [声音重做] 最后一道软削波：梳子总线自己已经不过约 −1.3 dBFS，但不走梳子的那几样（拆礼物的盖子、教堂钟、小鸟、棘轮）是从引擎总线叠上来的，
  //   正好撞在梳子的峰上时会过 −1 dBTP。这里 −2.6 dBFS 以下原样通过（生成式的峰值本来就 < −2 dBFS，基本碰不到），之上平滑压到 −1.3 dBFS 以内
  const safety = ctx.createWaveShaper(); safety.curve = safetyCurve(); safety.oversample = 'none';   // 不过采样：过采样会带进几毫秒的延迟，起音就对不上事件的 when 了
  out.connect(safety); safety.connect(opts.destination || ctx.destination);
  const pad = makePad(ctx, eng.bus.input);
  // 一把梳子的总线（旋律版的带音高的音都走它）：直接接到 out（setVolume 照样管），不经过引擎总线的压限 / 混响
  const comb = makeCombBus(ctx, out);
  // 音色融合：开关（每台 music 自己的一份）；① 共用音箱只在 BODY 开时建，关着时一个节点都不多
  const FU = fusionOf(opts.fusion);
  let bodyStyle = FU.BODY_STYLE, bodyAmount = FU.BODY_AMOUNT;
  const body = FU.BODY ? makeBody(ctx, eng.bus.input) : null;
  if (body) body.set(bodyStyle, bodyAmount, 0, 0.1, FU.BODY_RES * bodyAmount);
  // n.bodyOk：机芯弹的装饰音（灯串的钢片琴、雪人对望的玻璃答音、小桥木声 / 踏石）也过音箱；小鸟「啾」、铃类照旧不过
  const inBody = (role, voice, n) => !!body && (BODY_ROLES.has(role) || !!(n && n.bodyOk)) && !BODY_SKIP.test(String(voice)) && !(n && FU.EXEMPT_KINDS.includes(n.kind));
  // 旋律版（E-melody）：score.song = 1..6 时 plan 多 mel（谱面参数）/ song / tune / suggest / features / lapArr；省略或 0 = 老的生成式，plan 一字不变
  const introSpin = opts.introSpin ?? true;
  const planOf = (score, o = {}) => {
    const p = buildPlan(score, { ...o, fusion: FU });
    const M = score && score.song ? prepareMelody(score, p, { keyShift: o.keyShift }) : null;
    if (M) {
      p.mel = M; p.song = M.id; p.tune = tuneOf(M); p.suggest = M.suggest; p.features = M.features;
      Object.defineProperty(p, 'lapArr', { get: () => arrangeSong(M, p, { laps: 4, speed }).laps, enumerable: false });
    }
    return p;
  };
  let organ = null;          // 平安夜的管风琴垫底（makeOrgan），用到才建
  const organLog = [];       // 自测：管风琴每次换和弦 { at, chord }

  let latency = DEFAULT_LATENCY;
  const ready = measureLatency(ctx.sampleRate).then((v) => { if (v >= 0 && v < 0.05) latency = v; return latency; }).catch(() => latency);
  const clock = createClock();
  const listeners = new Set();
  let plan = planOf(null), pending = null;
  let speed = 1, bedLevel = 1;
  let mode = 'idle', stopFinal = 'idle', tStop = null, stealDone = true;
  let nextBeat = 0, committedUntil = 0, lastPreview = -1, curSeg = -1;
  // 一首歌（start() 从 idle 起步时建）：S0 起步拍；B0 第 1 圈第 1 拍（前奏 = [B0−4, B0)）；E 终点（= B0 + 128，停在这一拍上）
  let song = null, lastSong = null, lap3Layer = null, lastPad = null;
  function phaseOf(b) {
    const S = song || lastSong;
    if (!S) return { kind: 'lap', j: 0 };
    const IB = S.mel ? S.B0 - Math.floor(S.S0 + 1e-9) : INTRO_BEATS;   // 旋律版：前奏 = [S0, B0)，S0 可以不在整拍上
    if (b < S.B0 - IB) return { kind: 'pre', j: 0 };
    if (b < S.B0) return { kind: 'intro', j: 0, k: b - (S.B0 - IB) };
    if (b >= S.E) return { kind: b === S.E ? 'end' : 'post', j: VARIATIONS - 1 };
    const j = Math.min((S.laps || VARIATIONS) - 1, Math.floor((b - S.B0) / STEPS));
    if (b >= S.E - CODA_BEATS) return { kind: 'coda', j, k: b - (S.E - CODA_BEATS) };
    return { kind: 'lap', j, first: (b - S.B0) % STEPS === 0 };
  }
  const variationAt = (b) => phaseOf(b).j;
  let queue = [], combPluck = opts.combPluck ?? true, padMute = false;
  const voices = []; // { v, cls, bed（算进伴奏的 6 个名额） }
  // 调试 / 压力统计：发出的立件音 / 伴奏音，伴奏因上限让位的次数；M2 加装饰、手感、跟随音的丢弃数，让位收掉的各类音，
  // 立件尾巴被收的次数和最小「年龄」，以及「到顶时连尾巴都没有可收」的次数（= 立件头被引擎偷的风险，应为 0）
  const stats = { prop: 0, bed: 0, bedYield: 0, decor: 0, decorDrop: 0, feel: 0, feelDrop: 0, follow: 0, followDrop: 0, evicted: {}, melTailTrim: 0, melTailMinAge: Infinity, propHeadAtRisk: 0, maxActive: 0, maxDecor: 0, borrow: 0, borrowSkip: 0, symDrop: 0 };
  const opened = new Map();   // 本次打开后已经拆开的礼物：id → 拆开那次过线的拍号（页面刷新才清）
  let aurora = null, latched = null, pendingMode = null, lastScore = null, lastFeel = -1, feelN = 0, revealQ = [];
  // 一圈秒数：旋律版按歌（song.lapSeconds），生成式按 LAP_SECONDS
  const lapSecs = () => (song && song.mel ? song.M.S.lapSeconds : plan.mel ? plan.mel.S.lapSeconds : LAP_SECONDS);
  const rate = (i) => STEPS / lapSecs()[i];
  let rw = null;              // 旋律版拧发条：{ target（起唱线）, clicks, pos }，拧的过程中把位置带回起唱线（§3.3）
  const WIND_CLICKS = 8;
  let pvVoices = [];          // 旋律版试听的发声（下一次试听打断）
  let arrPrev = null;         // 旋律版 arr 事件：上一次的 { id, mode, keyShift, suggest }
  /** 起唱线：离 p 最近的「32 的倍数 − I」（introSpin = false 时就是 32 的倍数） */
  const lineNear = (p, M) => { const I = introSpin ? tuneOf(M).introSteps : 0; return Math.round((p + I) / STEPS) * STEPS - I; };
  const changeTime = () => Math.max(now() + 0.005, committedUntil);

  function emit(ev) {
    for (const fn of listeners) { try { fn(ev); } catch (e) { console.error('[music] onEvent 回调出错', e); } }
  }
  function track(v, cls, bed) { if (v) voices.push({ v, cls, bed: !!bed }); }
  const live = (x, t) => x.v.start <= t + 1e-4 && (x.v.stolenAt ?? x.v.end) > t;
  function activeAt(t, pred) {
    let n = 0;
    for (const x of voices) if ((!pred || pred(x)) && live(x, t)) n++;
    return n;
  }
  /** 立件音要响而发声数到顶：按 CLASS_RANK 先让别的（同类先让最老的），自己的引擎就不会去偷立件主音 */
  function makeRoom(at) {
    let total = activeAt(at);
    while (total >= maxVoices) {
      let best = null;
      for (const x of voices) {
        if (!live(x, at)) continue;
        const r = x.cls === 'mel' ? (at - x.v.start >= TAIL_AGE ? CLASS_RANK.melTail : Infinity) : CLASS_RANK[x.cls] ?? CLASS_RANK.bed;
        if (r === Infinity) continue;
        if (!best || r < best.r || (r === best.r && x.v.start < best.x.v.start)) best = { x, r };
      }
      if (!best) { stats.propHeadAtRisk++; break; }
      const v = best.x.v;
      v.steal(Math.max(now(), at), 0.05); v.stolenAt = at;
      const c = best.x.cls === 'mel' ? 'melTail' : best.x.cls;
      stats.evicted[c] = (stats.evicted[c] || 0) + 1;
      if (c === 'melTail') { stats.melTailTrim++; stats.melTailMinAge = Math.min(stats.melTailMinAge, at - v.start); }
      total--;
    }
  }
  /** 一个音的准入：返回 false = 让位（丢掉）。cls 见 CLASS_RANK；mel 一律放行（先 makeRoom） */
  function admit(cls, at) {
    const total = activeAt(at);
    switch (cls) {
      case 'mel': makeRoom(at); return true;
      case 'fx': makeRoom(at); return true;   // 棘轮、细溪滑奏、空盒滴答：和以前一样一定响（收尾那一声棘轮必须在），到顶时先让别的
      case 'sym': if (activeAt(at, (x) => x.cls === 'sym') >= (mobile ? 1 : SYM_MAX) || total >= maxVoices - (mobile ? 8 : 5)) { stats.symDrop++; return false; } return true;   // 融合 ③ 共振：最先让位
      case 'decor': {
        const d = activeAt(at, (x) => x.cls === 'decor');
        if (d >= DECOR_MAX || total >= maxVoices - (mobile ? 8 : 5)) { stats.decorDrop++; return false; }
        if (d + 1 > stats.maxDecor) stats.maxDecor = d + 1;
        return true;
      }
      case 'feel': if (activeAt(at, (x) => x.cls === 'feel') >= FEEL_MAX || total >= maxVoices - 6) { stats.feelDrop++; return false; } return true;
      case 'follow': if (total >= maxVoices - 2) { stats.followDrop++; return false; } return true;
      case 'bass': case 'lap3': if (total >= maxVoices - 2) { stats.bedYield++; return false; } return true;
      case 'fig': if (total >= maxVoices - 1) { stats.bedYield++; return false; } return true;   // 旋律版：头以外的立件音、旋律八度、跟唱（到顶时先让，不去挤立件头和旋律）
      case 'air': if (total >= maxVoices - 4) { stats.bedYield++; return false; } return true;
      default: if (activeAt(at, (x) => x.bed) >= BED_CAP || total >= maxVoices - 4) { stats.bedYield++; return false; } return true;   // 伴奏 / 闪光 / 对答
    }
  }
  // —— 一把梳子（旋律版）——
  /** 现在放的 / 摆着的是不是旋律版（选了歌）。生成式（?song=0）的声音照旧 */
  const melMode = () => (song ? !!song.mel : !!(pending || plan).mel);
  // 不走梳子的：无音高的机械声（小桥、踏石、手感声）、小鸟、教堂钟、雪橇铃（「盒子外面的声音」）
  const COMB_KEEP = /^(v2x_|v2eve_bell|v2eve_sleigh|v2rustle|v2crunch|v2burble|v2scrape|brush$)/;
  /** 一个音色名在梳子上的余音倍数；null = 这个音不换成梳子。揭晓音、试听、礼物里的东西这些还带着旧音色名的，在这里统一换 */
  function combSusOf(voice) {
    let s = String(voice || ''), k = 1;
    for (;;) { const m = /^v2s(\d+)_(.*)$/.exec(s); if (!m) break; k *= +m[1] / 100; s = m[2]; }
    if (s === COMB_VOICE) return k;
    s = s.replace(/^v2b\d+k\d+_/, '').replace(/__.*$/, '').replace(/^v2k\d+_/, '').replace(/^v2sym_/, '').replace(/^v2c_/, '');
    if (/^v2frostg?_/.test(s)) { k *= 0.7; s = s.replace(/^v2frostg?_/, ''); }
    s = s.replace(/^v2dark_/, '');
    if (!s || COMB_KEEP.test(s)) return null;
    if (/block|thump|v2pizz|marimba|drop/.test(s)) k *= 0.3;   // 原来的短音 = 制音的短齿
    return k;
  }
  /** 梳子上拨一下：选齿 / 制音 / 声像由总线的 strike 管；余音 = 自己的 × 密度 ×（手机档再短一截）；音高夹进 G3–E7 */
  function combEvent(n, at, cls, role, ck) {
    let k = (n.sus ?? 1) * ck * (plan.densSus ?? 1);
    if (mobile) k *= cls === 'mel' ? COMB_MOBILE_SUS.mel : COMB_MOBILE_SUS.other;
    k = Math.max(0.15, k);
    return { k, ev: { voice: susVoice(COMB_VOICE, k), freq: mtof(combMidi(n.midi)), velocity: n.vel, pan: n.pan || 0, mods: [], when: at, role, kind: n.kind, bodyOk: !!n.bodyOk } };
  }
  const strikeComb = (ev, k) => comb.strike((e) => eng.trigger(e), ev, k);   // 每次现取 eng.trigger（自测 / 渲染脚本会换掉它来记音）
  /** 真正发声（经准入）。返回发声容器或 null */
  function sound(n, at, cls, bedCounted, when) {
    if (!admit(cls, at)) return null;
    const ck = melMode() ? combSusOf(n.voice) : null;
    if (ck != null) {
      const { k, ev } = combEvent(n, at, cls, n.role || (cls === 'mel' ? 'prop' : 'bed'), ck);
      const v = strikeComb(ev, k);
      track(v, cls, bedCounted);
      if (cls === 'mel') stats.prop++; else if (cls === 'decor') stats.decor++; else if (cls === 'feel') stats.feel++; else if (cls === 'follow') stats.follow++; else stats.bed++;
      const act = activeAt(at); if (act > stats.maxActive) stats.maxActive = act;
      return v;
    }
    const mods = [];
    const holdSec = n.holdSec ?? (n.hold > 0 ? n.hold / Math.max(0.5, clock.rateAt(when ?? at)) : 0);
    if (holdSec > 0) mods.push({ type: 'sustain', seconds: holdSec });
    const role = n.role || (cls === 'mel' ? 'prop' : 'bed');
    // 主奏（立件乐句、回声、跟随音、签名）统一加梳齿起音层：音色本体不变，同一个发声。没有 v2c_ 变体的音色（咚、滴水、做暗的倒影）不加
    let voice = n.voice;
    if (MEL_ROLES.has(role) && combPluck && !n.noComb && (!n.back || n.hand != null) && !String(voice).startsWith('v2c_') && voice !== BASS_VOICE && BUILDERS['v2c_' + voice]) voice = 'v2c_' + voice;
    // 音色融合：①b 箱体敲击（默认 0）；② 借色（发声紧张 ≥ 上限 × 0.6 时不借）；③ 共振音做暗慢起
    if (FU.KNOCK > 0 && String(voice).startsWith('v2c_')) voice = knockVoice(voice, FU.KNOCK);
    if (n.borrow && FU.BORROW) {
      if (activeAt(at) < maxVoices * 0.6) { voice = borrowVoice(voice, n.borrow, FU.BORROW_MIX, FU.BORROW_SUS); stats.borrow++; } else stats.borrowSkip++;
    }
    if (role === 'sym') voice = symVoice(voice);
    // 指挥层：伴唱 / 低音自己的余音倍数（n.sus）× 按密度的余音倍数（plan.densSus）。只缩余音，音色本体不变（susVoice 包一层）
    voice = susVoice(voice, (n.sus ?? 1) * (String(n.voice).startsWith('v2eve_') ? 1 : plan.densSus ?? 1));   // 平安夜的钟 / 铃 / 管风琴是奇观层，不跟着密度缩余音
    const ev = { voice, freq: mtof(n.midi), velocity: n.vel, pan: n.pan || 0, mods, when: at, role, kind: n.kind, bodyOk: !!n.bodyOk };   // kind / bodyOk：引擎不用，自测按它们查路由
    if (inBody(role, n.voice, n)) ev.dest = body.input;   // 融合 ①：经过共用音箱再进总线
    const v = eng.trigger(ev);
    if (v) v.inBody = !!ev.dest;
    track(v, cls, bedCounted);
    if (cls === 'mel') stats.prop++; else if (cls === 'decor') stats.decor++; else if (cls === 'feel') stats.feel++; else if (cls === 'follow') stats.follow++; else stats.bed++;
    const act = activeAt(at); if (act > stats.maxActive) stats.maxActive = act;
    return v;
  }

  // —— 生成：第 b 拍（绝对拍号）该发生的事，放进按拍位置排序的队列 ——
  function push(p, e) { queue.push({ p, ...e }); }
  // —— 旋律版（E-melody §3）：一首歌的事件表（melody.js 整首编好），genBeat 只把 [b, b+1) 里的推进队列 ——
  function melArr(S) {
    const M = plan.mel && plan.mel.id === S.id ? plan.mel : S.M;
    const P = plan.mel && plan.mel.id === S.id ? plan : S.plan;
    const A = arrangeSong(M, P, { laps: S.laps, speed: S.speed0 });
    if (!A.byBeat) {
      A.byBeat = new Map();
      for (const e of A.events) { const k = Math.floor(e.x + 1e-9); if (!A.byBeat.has(k)) A.byBeat.set(k, []); A.byBeat.get(k).push(e); }
    }
    return A;
  }
  function chordNameAt(A, j, x) { const C = A.chords[Math.max(0, Math.min(A.chords.length - 1, j))]; let r = C[0]; for (const c of C) { if (c.x <= x + 1e-6) r = c; else break; } return r ? r.name : null; }
  function genMelBeat(b, S) {
    if (b >= S.E) {
      if (b !== S.E) return;
      push(b, { kind: 'fx', name: 'ratchet', o: { intensity: 0.22, velocity: 0.35 } });
      push(b, { kind: 'padFade', fade: 1.1, afterAmen: true });
      if (aurora) push(b, { kind: 'aur', lines: [[0, null], [1, null], [2, null]] });
      push(b, { kind: 'end' });
      return;
    }
    const A = melArr(S), rel = b - S.B0;
    const j = Math.max(0, Math.min(S.laps - 1, Math.floor(rel / STEPS)));
    const tail = rel >= S.laps * STEPS;   // 发条走完的尾巴（没拧满）：不发 lap（画面不会收到第 N+1 圈）
    // stage = 这一圈用的是四圈里哪一圈的织体（拧满 = lap；拧 2 圈 = 0、2 …；轻拧 = 0），画面按它对光照 / 奇观强度
    if (rel >= 0 && rel % STEPS === 0 && !tail) push(b, { kind: 'lap', lap: rel / STEPS, stage: A.stages ? A.stages[rel / STEPS] : rel / STEPS });
    if (rel % SEG_BEATS === 0 && b >= S.S0 - 1e-9) {
      const s = (((rel / SEG_BEATS) % 8) + 8) % 8, sec = plan.sectors[s];
      const xr = rel - j * STEPS;
      const coda = S.runDown ? tail : rel >= S.E - S.B0 - SEG_BEATS;
      push(b, { kind: 'seg', seg: s, sec, variation: rel < 0 ? 0 : j, phase: rel < 0 ? 'intro' : coda ? 'coda' : 'lap', chord: rel < 0 ? chordNameAt(A, 0, 0) : tail ? chordNameAt(A, 0, rel - S.laps * STEPS) : chordNameAt(A, j, xr) });
    }
    const tok = S.B0 + ':' + j;
    for (const e of A.byBeat.get(rel) || []) {
      const p = S.B0 + e.x;
      if (e.kind === 'note') {
        let n = e.n;
        if (e.ans && n.role === 'answer' && lap3Layer) {
          if (lap3Layer.muteAnswers) continue;
          n = { ...n, voice: lap3Layer.answerVoice || n.voice, vel: n.vel * (lap3Layer.answerVel || 1) };
        }
        const bed = e.cls === 'bed';
        push(p, { kind: 'note', bed, cls: bed || e.cls === 'mel' ? undefined : e.cls, n, dtSec: e.dtSec || 0, id: n.id, b0: n.kind === 'gift' ? tok : b, ans: e.ans, lap: e.lap });
      } else if (e.kind === 'giftLid') push(p, { kind: 'giftLid', id: e.id, b0: tok });
      else { const { x, ...rest } = e; push(p, rest); }
    }
    // 第 3 圈外部上色口子（setLap3Layer.notes）照旧：每拍给一次，chord = 歌的和弦名
    if (lap3Layer && typeof lap3Layer.notes === 'function' && j === 2 && rel >= 64 && rel < 96 && S.laps === 4) {
      let extra = [];
      const s = (rel >> 2) & 7, sec = plan.sectors[s];
      try { extra = lap3Layer.notes({ beat: rel - 64, seg: s, chord: chordNameAt(A, 2, rel - 64), ground: sec.type, mode: plan.mode, plan }) || []; } catch (er) { console.error('[music] lap3Layer 出错', er); }
      for (const x of extra) push(b + (x.dt || 0), { kind: 'note', bed: true, cls: 'lap3', n: { pan: 0, ...x, role: 'lap3' } });
    }
  }
  function genBeat(b) {
    if (song && song.mel) { genMelBeat(b, song); return; }
    const i = ((b % STEPS) + STEPS) % STEPS, lap = Math.floor(b / STEPS);
    const s = i >> 2, k = i & 3, sec = plan.sectors[s];
    const ph = phaseOf(b);
    if (ph.kind === 'pre' || ph.kind === 'post') return;
    if (ph.kind === 'end') {
      // 发条走完：停在这一拍上。轻轻一声棘轮（机芯卡住），垫底慢慢淡出
      push(b, { kind: 'fx', name: 'ratchet', o: { intensity: 0.22, velocity: 0.35 } });
      push(b, { kind: 'padFade', fade: 1.1 });
      if (aurora) push(b, { kind: 'aur', lines: [[0, null], [1, null], [2, null]] });
      push(b, { kind: 'end' });
      return;
    }
    const variation = ph.j;
    if (ph.first) push(b, { kind: 'lap', lap: ph.j });
    if (k === 0) push(b, { kind: 'seg', seg: s, sec, variation, phase: ph.kind });
    if (!plan.anyGround && i % 2 === 0) push(b, { kind: 'fx', name: 'ratchet', o: { intensity: i % 8 === 0 ? 0.45 : 0.25, velocity: 0.5 }, evt: { type: 'tick' } });
    if (ph.kind === 'intro' || ph.kind === 'coda') { genBookend(b, ph); return; }
    const v = plan.anyGround ? variation : 0; // 空盒子不变奏
    const LP = plan.anyGround ? LAP_PLAN[v] : NEUTRAL;
    if (!plan.anyGround) {
      if (i === 0) push(b, { kind: 'note', bed: true, n: { voice: 'bell', midi: plan.tonic, vel: 0.45, pan: 0, role: 'bed' } });
    } else if (sec.type !== 'none') {
      const G = GROUND_SOUND[sec.type];
      const useBorrow = sec.borrow && (v === 0 || v === 2);   // 小下属：第 1、3 圈
      const borrowed = useBorrow && k >= 2;
      const chord = borrowed ? 'ivb' : sec.chord;
      const amt = 0.6 + 0.4 * Math.sqrt(sec.cov);
      const bass = v === 2 && !borrowed ? sec.bass3 : null;  // 第 3 圈：下行低音
      if (k === 0 || (useBorrow && k === 2)) push(b, { kind: 'pad', chord, bass, full: LP.padFull, gain: G.pad * amt * 0.8 * bedLevel * LP.pad });
      // 低音声部（第六轮）：每段第 1 拍根音（第 3 圈 = 下行低音）；第 2、3 圈第 3 拍再弹一下（五音，第 3 圈低音是三音时改弹根音）
      if (LP.bass > 0) {
        const bassSus = CONDUCTOR.ON ? CONDUCTOR.BASS_SUS : 1;   // 指挥层 B：低音不再拖进下一个和弦
        const root = bass != null ? bass : CH[chord][0];
        if (k === 0) push(b, { kind: 'note', bed: true, cls: 'bass', n: { voice: BASS_VOICE, midi: root, vel: LP.bass * bedLevel, pan: -0.05, role: 'bass', sus: bassSus } });
        if (k === 2 && LP.bassPat !== 'root') {
          const r0 = CH[chord][0], f5 = CH[chord][1];
          const m = LP.bassPat === 'line' && bass != null && (bass % 12) !== (r0 % 12) ? r0 + (r0 < bass - 7 ? 12 : 0) : f5 - (f5 > 52 ? 12 : 0);
          push(b, { kind: 'note', bed: true, cls: 'bass', n: { voice: BASS_VOICE, midi: m, vel: LP.bass * 0.72 * bedLevel, pan: -0.05, role: 'bass', sus: bassSus } });
        }
      }
      if (LP.bed > 0) { // 第 4 圈：只剩垫底 + 低音 + 立件
        const step = (v === 1 ? G.pat2 : G.pat)[s & 1][k];
        const vel = G.vel * amt * bedLevel * LP.bed * (v === 1 ? PAT2_VEL : 1);
        // N2 冰段：避开雪人起音前后各半拍（起因不被自己的玻璃音色盖住）
        const iceSkip = sec.type === 'ice' && plan.snowOn && plan.snowOn.some((q) => Math.abs(((q - i + 1.5 * STEPS) % STEPS) - 0.5 * STEPS) < 0.5);
        // 指挥层 C：第 2 圈分解和弦段末一拍不放「和下一段根音差半音」的音（换和弦处的小撞音）
        const nx = k === 3 && v === 1 && CONDUCTOR.ON && CONDUCTOR.PAT2_EDGE ? plan.sectors[(s + 1) % plan.sectors.length] : null;
        const nRoot = nx && nx.chord && nx.chord !== chord ? pc(CH[nx.chord][0]) : null;
        if (step && (sec.cov >= 0.4 || k === 0) && !iceSkip) {
          for (const j of step) {
            const m = j === 0 && bass != null ? bass : CH[chord][j] + (sec.terrace && j >= 2 ? 12 : 0) + (G.up || 0);
            if (nRoot != null && [1, 11].includes(Math.abs(pc(m) - nRoot))) continue;
            push(b, { kind: 'note', bed: true, n: { voice: G.voice, midi: m, vel, pan: -0.15, role: 'bed' } });
          }
        } else if (borrowed && k === 2) {
          push(b, { kind: 'note', bed: true, n: { voice: G.voice, midi: CH.ivb[2], vel: vel * 0.9, pan: -0.15, role: 'bed' } }); // 让降 A 被听见
        }
        // N2 冰段段末：一声高两个八度的玻璃泛音（装饰层）
        if (sec.type === 'ice' && k === 3) {
          const m = nearestIn(allowedPcs(chord, plan.mode), CH[chord][3] + 24, 84, 96);
          if (m != null) push(b + 0.5, { kind: 'note', bed: true, cls: 'decor', n: { voice: 'glass', midi: m, vel: ICE_SPARK_VEL, pan: 0.25, role: 'decor' } });
        }
        // 经过音只在第 1 圈：第 2 圈分解和弦本身在走，第 3 圈低音自己在下行
        if (k === 3 && sec.pass != null && v === 0) push(b + 0.5, { kind: 'note', bed: true, n: { voice: 'v2pizz', midi: sec.pass, vel: 0.3 * bedLevel, pan: -0.2, role: 'bed' } });
        if (sec.flower > 0.05) {
          const r = hash(lap * 131 + i * 17 + 5);
          if (r < 0.35 * Math.min(1, sec.flower * 2.5)) push(b, { kind: 'note', bed: true, n: { voice: FLOWER_VOICE, midi: CH[chord][1 + (Math.floor(r * 8) % 3)] + 24, vel: 0.22 * bedLevel * Math.min(1, LP.bed), pan: 0.3, role: 'sparkle' } });
        }
      }
    } else if (k === 0) {
      push(b, { kind: 'pad', chord: null }); // 留白
    }
    const ctxChord = sec.chord || sec.ctxChord;
    if (plan.streams[i] != null) push(b, { kind: 'fx', name: 'glissUp', o: { freqs: CH[ctxChord].slice(1, 4).map((m) => mtof(m + 12)), velocity: 0.32 }, evt: { type: 'stream', band: plan.streams[i] } });
    if (plan.steps[i] && LP.bed > 0) for (const d of [0, 0.5]) push(b + d, { kind: 'note', bed: true, n: { voice: 'block', midi: 72, vel: 0.18, pan: 0.1, role: 'bed' } });
    // 立件：第 2 圈用升八度的那一套；力度按 LAP_PLAN
    const painted = sec.type !== 'none' && plan.anyGround;
    // M2：反应附加的音在第 4 圈减半（N3 多出来的那个音、N18 回声）；跟随音、映光第 4 圈不响；第 2 圈跟随音 / 装饰音不升八度
    const lap4 = v === 3;
    const inLap = (q) => phaseOf(Math.floor(q + 1e-6)).kind === 'lap';
    // 指挥层：按圈取这圈的领唱 / 伴唱（plan.notesAtLap，空盒子不变奏时用第 1 圈那套）
    for (const n of (plan.notesAtLap ? plan.notesAtLap[v] : v === 1 ? plan.notesAtHi : plan.notesAt)[i]) {
      const k4 = lap4 && n.extra ? 0.5 : 1;
      const nn = LP.prop === 1 && k4 === 1 ? n : { ...n, vel: Math.min(1, n.vel * LP.prop * k4) };
      push(b + n.dt, { kind: 'note', bed: false, n: nn, dtSec: n.dtSec, id: n.id, b0: b });
      if (n.primary && n.kind === 'gift') push(b + 0.5, { kind: 'giftLid', id: n.id, b0: b });
      for (let j = 1; j <= n.echo; j++) {
        push(b + n.dt + ECHO_BEATS * j, { kind: 'note', bed: false, id: n.id, n: { ...nn, primary: false, hold: 0, echo: 0, role: 'echo', giftGrace: undefined, vel: nn.vel * 0.5 ** j * (lap4 ? 0.5 : 1), pan: (n.pan || 0.2) * (j % 2 ? -0.7 : 0.7) } });
      }
      // 空气层：主音高两个八度，梳齿音色，很轻（伴奏类，先让位；留白段不响）
      if (LP.air > 0 && n.primary && painted && n.midi + 24 <= 100) push(b + n.dt, { kind: 'note', bed: true, cls: 'air', n: { voice: AIR_VOICE, midi: n.midi + 24, vel: LP.air, pan: -(n.pan || 0) - 0.1, role: 'air' } });
    }
    if (plan.anyGround && !lap4) {
      for (const n of plan.follows[i] || []) {
        if (!inLap(b + n.dt) || variationAt(Math.floor(b + n.dt + 1e-6)) === 3) continue;   // 落进第 4 圈的也不响
        push(b + n.dt, { kind: 'note', bed: false, cls: 'follow', id: n.id, n: { ...n, vel: Math.min(1, n.vel * LP.prop) } });
      }
    }
    if (plan.symAtLap && plan.anyGround) for (const n of plan.symAtLap[v][i]) push(b + n.dt, { kind: 'note', bed: true, cls: 'sym', id: n.id, n });   // 融合 ③ 共振
    for (const n of plan.decor[i] || []) {
      if (!inLap(b + n.dt) || (lap4 && (n.second || n.rid === 'glint'))) continue;
      // 第 4 圈：装饰减半；lap4 = 'drop' 的（灯串、小鸟）不响，只发它的事件
      push(b + n.dt, { kind: 'note', bed: true, cls: 'decor', id: n.id, n: lap4 ? { ...n, vel: n.vel * 0.5, mute: n.mute || n.lap4 === 'drop' } : n });
    }
    wonderBeat(b, i, k, s, sec, v, ph);
    // 第 3 圈：对答（算伴奏，发声紧张时先让位）；不跨进第 4 圈。有奇观时只换声音、时值不变，而且不让位
    if (v === 2) {
      const L3 = lap3Layer || wonderLap3();
      const W = L3 && L3.wid;
      if (!(L3 && L3.muteAnswers)) for (const n of plan.answers[i]) {
        if (variationAt(Math.floor(b + n.dt + 1e-6)) !== 2 || phaseOf(Math.floor(b + n.dt + 1e-6)).kind !== 'lap') continue;
        push(b + n.dt, { kind: 'note', bed: true, cls: W ? 'lap3' : undefined, ans: true, lap: v, n: { ...n, voice: (L3 && L3.answerVoice) || n.voice, vel: n.vel * LP.answer * (L3 && L3.answerVel || 1), hold: (L3 && L3.answerHold) || n.hold, role: W ? 'lap3' : n.role } });
      }
      if (L3 && L3.answerLine) for (const n of plan.answers[i]) {
        if (variationAt(Math.floor(b + n.dt + 1e-6)) !== 2 || phaseOf(Math.floor(b + n.dt + 1e-6)).kind !== 'lap') continue;
        push(b + n.dt, { kind: 'aur', ans: true, lap: v, lines: [[2, n.midi + 24, AUR_GAIN3 * WONDER_LAP_LEVEL[2]]] });
      }
      // 给以后的奇观留的口子：第 3 圈的额外一层（不让位给伴奏上限，只在离总上限 2 个发声时让位）
      if (L3 && typeof L3.notes === 'function') {
        let extra = [];
        try { extra = L3.notes({ beat: i, seg: s, chord: sec.chord, ground: sec.type, mode: plan.mode, plan }) || []; } catch (e) { console.error('[music] lap3Layer 出错', e); }
        for (const x of extra) push(b + (x.dt || 0), { kind: 'note', bed: true, cls: 'lap3', n: { pan: 0, ...x, role: 'lap3' } });
      }
    }
  }
  // 前奏 / 尾声：签名乐句（盒子第一件立件的乐句，梳齿音色，高八度区）。这 4 拍里普通的立件、伴奏都不响。
  //   前奏：垫底主和弦（根五），低音主音；签名 → 落五音（问）。
  //   尾声：垫底属和弦（大调 V，小调 VII），低音属音；签名 → 五音 → 最后一拍落主音（答）：主音低音 + 竖琴主和弦琶音 + 梳齿主音。
  function genBookend(b, ph) {
    const BK = (song || lastSong).bookend, mode = plan.mode, R = plan.resolve, k = ph.k;
    const intro = ph.kind === 'intro';
    const g = plan.anyGround;
    const padG = GROUND_SOUND.grass.pad * 0.8 * bedLevel;
    if (k === 0 && aurora) push(b, { kind: 'aur', lines: [[0, null], [1, null], [2, null]] });
    // 平安夜：尾声的属和弦换成下属（阿门终止 IV → I）：IV 两拍，第 3 拍起 I 一直到停（管风琴垫底，padSet）
    const amen = !intro && g && topWonder() === 'eve';
    if (amen && k === 2) push(b, { kind: 'pad', chord: R.chord, bass: null, full: true, gain: padG * 0.55 });
    if (k === 0) {
      const ch = intro ? R.chord : amen ? (mode === 'major' ? 'IV' : 'iv') : R.dominant;
      if (g) {
        push(b, { kind: 'pad', chord: ch, bass: null, full: !intro, gain: padG * (intro ? 0.5 : 0.45) });
        push(b, { kind: 'note', bed: true, cls: 'bass', n: { voice: BASS_VOICE, midi: CH[ch][0], vel: 0.21 * bedLevel, pan: -0.05, role: 'bass' } });
      }
      const pv = intro ? 1 : 0.85;
      for (const x of BK.notes) push(b + x.dt, { kind: 'note', bed: false, n: { voice: BOOKEND_VOICE, midi: degMidi(mode, x.deg), vel: Math.min(1, 0.8 * x.v * pv), pan: 0.12, role: 'motif', hold: 0 } });
      push(b + BK.dtSol, { kind: 'note', bed: false, n: { voice: BOOKEND_VOICE, midi: degMidi(mode, BK.sol), vel: 0.5 * pv, pan: 0.12, role: 'motif', hold: intro ? 1.2 : 0.6 } });
      if (intro) push(b + BK.dtSol, { kind: 'note', bed: false, n: { voice: 'celesta', midi: degMidi(mode, BK.sol - 5), vel: 0.28, pan: -0.15, role: 'motif', hold: 0 } });
    }
    if (!intro && k === CODA_BEATS - 1) {
      // 最后一拍：落主音
      const T = degMidi(mode, BK.tonic);
      if (g) {
        push(b, { kind: 'pad', chord: R.chord, bass: null, full: true, gain: padG * 0.6 });
        push(b, { kind: 'note', bed: false, n: { voice: BASS_VOICE, midi: CH[R.chord][0], vel: 0.26 * bedLevel, pan: -0.05, role: 'final' } });
      }
      push(b, { kind: 'note', bed: false, n: { voice: BOOKEND_VOICE, midi: T, vel: 0.5, pan: 0.1, role: 'final', hold: 0.8 } });
      const tri = CH[R.chord].slice(0, 3).map((m) => m + 12).sort((x, y) => x - y);
      tri.forEach((m, j) => push(b, { kind: 'note', bed: false, dtSec: 0.035 * j, n: { voice: 'v2harp', midi: m, vel: 0.26 - 0.03 * j, pan: -0.2 + 0.2 * j, role: 'final', hold: 0 } }));
    }
  }
  function hash(x) { x = (x ^ 0x9e3779b9) >>> 0; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 100000) / 100000; }

  // —— 奇观（§4）：只给 result.top。第 1、2、3、4 圈强度 WONDER_LAP_LEVEL = 0.5 / 0.8 / 1 / 0.5 ——
  function topWonder() {
    const w = plan.top;
    if (w === 'eve') return EVE_SOUND ? 'eve' : 'festive';   // 平安夜声音未开时，退回节日树的声音（平安夜一定建立在节日树之上），不能整盒失声
    return WONDER_SOUND.has(w) ? w : null;
  }
  /** 奇观接管第 3 圈：节日树 = 对答换管钟（不让位）；极光 = 对答连成第三条长音（拇指琴不响）。外部 setLap3Layer 优先 */
  function wonderLap3() {
    const w = topWonder();
    if (w === 'festive') return { wid: w, answerVoice: 'v2tubular', answerVel: 0.85 };
    if (w === 'aurora') return { wid: w, muteAnswers: true, answerLine: true };
    if (w === 'eve') return { wid: w, answerVoice: 'v2eve_organ', answerVel: EVE_ANSWER_VEL, answerHold: EVE_ANSWER_HOLD };   // 平安夜：对答线换管风琴长音（位置、时值不变，不让位）
    return null;
  }
  function wonderBeat(b, i, k, s, sec, v, ph) {
    const w = topWonder();
    if (!w || !plan.anyGround) return;
    const lvl = WONDER_LAP_LEVEL[v] ?? 0.5;
    const ch = sec.chord || sec.ctxChord;
    if (w === 'festive' && ph.first) {
      // 每圈开头的管钟五声下行（和弦∩五声，C5–D6）；第 3 圈由对答线接管，第 4 圈只剩一声
      const set = allowedPcs(ch, plan.mode);
      const run = [];
      let m = nearestIn(set, 86, 72, 86);
      while (m != null && run.length < (v === 3 ? 1 : 5)) { run.push(m); m = belowIn(set, m, 70); }
      if (v !== 2) run.forEach((x, j) => push(b + j * 0.5, { kind: 'note', bed: true, cls: 'lap3', n: { voice: 'v2tubular', midi: x, vel: (0.36 - 0.03 * j) * lvl, pan: 0.18 - 0.09 * j, role: 'lap3' } }));
    }
    if (w === 'eve') { eveBeat(b, i, k, ch, v, ph, lvl, sec); return; }
    if (w === 'aurora' && k === 0) {
      // 两条很高的玻璃琴长音：按段吸附到和弦的三音 / 色彩音（和弦∩五声），声部就近进行；留白段淡出；第 3 圈结束时第三条线收掉
      const lines = [];
      if (sec.type === 'none') lines.push([0, null], [1, null]);
      else {
        const set = allowedPcs(ch, plan.mode), want = [pc(CH[ch][2]), pc(CH[ch][3])];
        const pick = (prev, lo, hi, pref) => {
          let best = null, bc = Infinity;
          for (let m = lo; m <= hi; m++) {
            if (!set.has(pc(m))) continue;
            const c = (prev == null ? Math.abs(m - (lo + hi) / 2) * 0.3 : Math.abs(m - prev)) + (pc(m) === pref ? 0 : 1.5);
            if (c < bc) { bc = c; best = m; }
          }
          return best;
        };
        const a0 = pick(auroraPrev[0], 79, 91, want[0]);
        const a1 = pick(auroraPrev[1], Math.max(84, (a0 ?? 79) + 3), 96, want[1]);
        auroraPrev = [a0, a1];
        lines.push([0, a0, AUR_GAIN * lvl], [1, a1, AUR_GAIN * lvl * 0.8]);
      }
      if (v === 3 && ph.first) lines.push([2, null]);
      push(b, { kind: 'aur', lines });
    }
  }
  // 平安夜（S-p1 §三 B）：第 1、3 圈圈首教堂钟（当段和弦的根音 + 五音，C3–B3，五音晚 30 ms，一下）；第 2 圈每拍反拍雪橇铃（很轻，装饰池）；
  //   垫底整首换管风琴（commit 的 padSet），第 3 圈对答换管风琴长音（wonderLap3），第 4 圈尾声「阿门终止」IV → I（genBookend）。
  //   钟只在第 1、3 圈首、雪橇铃只在第 2 圈（第六轮设计「会腻」）
  function eveBeat(b, i, k, ch, v, ph, lvl, sec) {
    if (ph.first && (v === 0 || v === 2)) {
      const r = bellRoot(ch);
      push(b, { kind: 'note', bed: true, cls: 'lap3', n: { voice: 'v2eve_bell', midi: r, vel: EVE_BELL_VEL * lvl, pan: -0.05, role: 'lap3' } });
      push(b, { kind: 'note', bed: true, cls: 'lap3', dtSec: 0.03, n: { voice: 'v2eve_bell', midi: r + 7, vel: EVE_BELL_VEL * 0.62 * lvl, pan: 0.08, role: 'lap3' } });
    }
    if (v === 1 && sec.type !== 'none') {
      const m = nearestIn(allowedPcs(ch, plan.mode), 96, 91, 102);
      if (m != null) push(b + 0.5, { kind: 'note', bed: true, cls: 'decor', n: { voice: 'v2eve_sleigh', midi: m, vel: SLEIGH_VEL, pan: i % 2 ? 0.32 : 0.22, role: 'decor', rid: 'sleigh' } });
    }
  }
  /** 教堂钟的音高：和弦根音放进 C3–B3 */
  function bellRoot(ch) { const r = pc(CH[ch][0]); return 48 + r; }
  /** 垫底：平安夜时走管风琴（平常的长笛音栓淡出），否则走平常的垫底（管风琴淡出）。电平沿用 LAP_PLAN.pad 的那条（× ORGAN_GAIN） */
  function padSet(chord, gain, at, bass, full, fade = 0.3) {
    if (chord && topWonder() === 'eve') {
      if (!organ) organ = makeOrgan(ctx, eng.bus.input);
      if (organ.chord !== chord) { organLog.push({ at, chord }); if (organLog.length > 400) organLog.shift(); }
      organ.set(chord, padMute ? 0 : gain * ORGAN_GAIN, at, bass, full);
      pad.set(null, 0, at, null, false, 0.15);
    } else {
      pad.set(chord, padMute ? 0 : gain, at, bass, full, fade);
      if (organ && organ.chord) { organLog.push({ at, chord: null }); organ.set(null, 0, at, null, false, chord ? 0.3 : fade); }
    }
  }
  /** 旋律版垫底：按 MIDI 音组（setTones），平安夜走管风琴，配方不变 */
  function padSetT(tones, gain, at, fade = 0.3) {
    if (tones && topWonder() === 'eve') {
      if (!organ) organ = makeOrgan(ctx, eng.bus.input);
      const key = 'T:' + tones.join(',');
      if (organ.chord !== key) { organLog.push({ at, chord: key }); if (organLog.length > 400) organLog.shift(); }
      organ.setTones(tones, padMute ? 0 : gain * ORGAN_GAIN, at);
      pad.set(null, 0, at, null, false, 0.15);
    } else {
      pad.setTones(tones, padMute ? 0 : gain, at, fade);
      if (organ && organ.chord) { organLog.push({ at, chord: null }); organ.set(null, 0, at, null, false, tones ? 0.3 : fade); }
    }
  }
  let auroraPrev = [null, null];
  // —— 揭晓音的内容：旧 = 这件立件不带任何状态的乐句；新 = 它现在（带状态）在谱里的样子（乐句改写 + 跟随音 + 装饰 + 一次性的声音）——
  const NEED = { N1: 'melting', N2: 'freezing', N3: 'grown', N4: 'frost', N5: 'lit', N6: 'warmth', N12: 'reflect', N17: 'hearth', N18: 'echo', festive: 'festive', eve: 'crowned' };
  function revealNotes(item) {
    // 小桥 / 踏石首演（X-B）：一声木 + 半拍后一声更轻的木（「搭好了」），无音高
    if (item && item.bid === 'bridge') {
      const st = item.kind === 'stones', vo = st ? 'v2x_click' : item.frozen ? 'v2x_knockf' : 'v2x_knock';
      return { old: [], neu: [{ dt: 0, voice: vo, midi: 67, vel: st ? 0.32 : 0.42, hold: 0, pan: 0, role: 'decor', bodyOk: true }, { dt: 0.5, voice: vo, midi: 64, vel: st ? 0.2 : 0.24, hold: 0, pan: 0, role: 'decor', bodyOk: true }] };
    }
    if (!item || (!item.rid && !item.wid)) return null;
    const P = pending || plan;
    const key = item.rid || item.wid;
    let aid = item.anchor != null && typeof item.anchor !== 'object' ? item.anchor : item.anchor && item.anchor.prop != null ? item.anchor.prop : null;
    if (aid == null && Array.isArray(item.members) && item.members.length) aid = item.members[0];
    const p = aid != null ? P.props.find((q) => q.id === aid) : null;
    if (!p) return 'wait';
    if (NEED[key] && !p.st.has(NEED[key])) return 'wait';
    if (p.silent) return null;
    const K = KIND_SOUND[p.kind], mode = P.mode;
    const chordAt = (q) => { const x = P.sectors[(((Math.floor(q) % STEPS) + STEPS) % STEPS) >> 2]; return x.chord || x.ctxChord; };
    const old = phraseOf(p.kind, p.abs).map((x) => ({ dt: x.dt, voice: x.dong ? 'thump' : K.voice, midi: x.dong ? dongMidi(chordAt(p.step), mode, degMidi(mode, p.abs) - 12) : degMidi(mode, x.deg), vel: 0.8 * x.v, hold: x.hold, pan: 0 }));
    const mine = (arr) => (arr || []).filter((n) => n.id === p.id && !n.silent);
    const neu = [];
    for (const n of mine(P.notesAt[p.step])) {
      let voice = n.voice;
      if (n.giftGrace && p.content && GIFT_VOICE[p.content]) voice = GIFT_VOICE[p.content];
      neu.push({ dt: n.dt, voice, midi: n.midi, vel: n.vel, hold: n.hold, pan: n.pan });
      if (n.echo) neu.push({ dt: n.dt + ECHO_BEATS, voice, midi: n.midi, vel: n.vel * 0.5, hold: 0, pan: -(n.pan || 0.2) * 0.7, role: 'echo' });
    }
    for (const n of mine(P.follows[p.step])) neu.push({ dt: n.dt, voice: n.voice, midi: n.midi, vel: n.vel, hold: n.hold, pan: n.pan, role: n.role });
    for (let i = 0; i < STEPS; i++) for (const n of mine(P.decor[i])) neu.push({ dt: ((i - p.step + STEPS) % STEPS) + n.dt, voice: n.voice, midi: n.midi, vel: n.vel, hold: n.hold, pan: n.pan, role: 'decor' });
    if (key === 'N10') neu.push({ dt: 0.5, fx: 'lid' });
    if (key === 'N2') {
      // 冰：旧 = 水段竖琴伴奏一小句，新 = 玻璃高八度 + 段末泛音
      const ch = chordAt(p.step), set = allowedPcs(ch, mode);
      old.length = 0;
      old.push({ dt: 0, voice: 'v2harp', midi: CH[ch][2], vel: 0.3, hold: 0 }, { dt: 1, voice: 'v2harp', midi: CH[ch][3], vel: 0.28, hold: 0 });
      neu.length = 0;
      neu.push({ dt: 0, voice: 'glass', midi: CH[ch][2] + 12, vel: 0.3, hold: 0 }, { dt: 2, voice: 'glass', midi: CH[ch][3] + 12, vel: 0.28, hold: 0 });
      const m = nearestIn(set, CH[ch][3] + 24, 84, 96);
      if (m != null) neu.push({ dt: 3.5, voice: 'glass', midi: m, vel: ICE_SPARK_VEL * 1.5, hold: 0, role: 'decor' });
    }
    if (key === 'festive') {
      // 节日树揭晓：上行琶音约 2 秒（灯点亮 = 钢片琴，星星点亮 = 梳齿，雪松 = 玻璃），顶上一声管钟
      const set = allowedPcs(chordAt(p.step), mode), vv = { lamp: 'celesta', star: 'bell', cedar: 'glass' }[item.variant] || 'celesta';
      let m = nearestIn(set, 72, 67, 76);
      for (let j = 0; j < 6 && m != null; j++) { neu.push({ dt: 2 + j * 1.1, voice: vv, midi: m, vel: 0.36 + 0.03 * j, hold: 0, pan: -0.25 + 0.1 * j }); m = nearestIn(set, m + 3, m + 1, m + 7); }
      const topM = neu[neu.length - 1] ? neu[neu.length - 1].midi : 84;
      neu.push({ dt: 2 + 6 * 1.1, voice: 'v2tubular', midi: nearestIn(set, topM, topM - 4, topM + 4) ?? topM, vel: 0.4, hold: 0, role: 'decor' });
    }
    if (key === 'eve') {
      // 平安夜揭晓（S-p1 §三 B）：先旧音 = 节日树那串上行琶音（压快，4 个音），再新音 = 一声教堂钟（根音 + 五音）+ 星的高八度「叮」。
      //   停着时钟在揭晓开始后约 0.6 秒（画面银转金那一下，揭晓进度约 0.3）
      const ch = chordAt(p.step), set = allowedPcs(ch, mode), vv = { lamp: 'celesta', star: 'bell', cedar: 'glass' }[item.variant] || 'celesta';
      old.length = 0; neu.length = 0;
      let m = nearestIn(set, 72, 67, 76);
      for (let j = 0; j < 4 && m != null; j++) { old.push({ dt: j * 0.3, voice: vv, midi: m, vel: 0.34 + 0.03 * j, hold: 0, pan: -0.2 + 0.12 * j }); m = nearestIn(set, m + 3, m + 1, m + 7); }
      const r = bellRoot(ch);
      neu.push({ dt: 0, voice: 'v2eve_bell', midi: r, vel: 0.5, hold: 0, pan: -0.05, role: 'decor' }, { dt: 0.08, voice: 'v2eve_bell', midi: r + 7, vel: 0.31, hold: 0, pan: 0.08, role: 'decor' });
      neu.push({ dt: 0.5, voice: 'v2c_bell', midi: degMidi(mode, p.abs) + 12, vel: 0.4, hold: 0, pan: 0.15, role: 'decor', sus: 0.4 });
    }
    if (key === 'aurora') {
      // 极光揭晓：两条很高的玻璃琴长音先后进来（和弦三音 / 色彩音，过五声筛选）
      const ch = chordAt(p.step), set = allowedPcs(ch, mode);
      const a = nearestIn(set, CH[ch][2] + 24, 79, 91), b = a != null ? nearestIn(set, CH[ch][3] + 24, a + 3, 96) : null;
      old.length = 0;
      if (a != null) neu.push({ dt: 0, voice: 'v2harmonica', midi: a, vel: 0.5, hold: 5, pan: -0.3, role: 'decor' });
      if (b != null) neu.push({ dt: 1.5, voice: 'v2harmonica', midi: b, vel: 0.42, hold: 4, pan: 0.3, role: 'decor' });
    }
    neu.sort((x, y) => x.dt - y.dt);
    return { old, neu };
  }
  function syncAurora() {
    const want = topWonder() === 'aurora' && !!song && !song.mel;   // 旋律版：极光长音不要了（换成梳子的高音齿，melody.js）
    if (want && (!aurora || aurora.dead)) { aurora = makeAurora(ctx, eng.bus.input); auroraPrev = [null, null]; }
    else if (!want && aurora) { aurora.release(now()); aurora = null; }
  }

  // —— 提交：排进音频时钟，同时回调画面 ——
  function commit(e, when, t) {
    if (when < t - LATE) return;
    const at = Math.max(t, when - latency); // 排程时刻（提前压限器的延迟）；when 是真正出声的时刻
    if (e.kind === 'seg') {
      curSeg = e.seg;
      emit({ type: 'seg', seg: e.seg, ground: e.sec.display, chord: e.chord !== undefined ? e.chord : e.sec.chord, terrace: e.sec.terrace, variation: e.variation, phase: e.phase, mode: plan.mode, when });
    } else if (e.kind === 'bar') {
      emit({ type: 'bar', bar: e.bar, lap: e.lap, when });
    } else if (e.kind === 'padT') {
      lastPad = e.tones ? e : null;
      padSetT(e.tones, e.gain, at);
      if (e.amen) { const S = song || lastSong; if (S) S.amenUntil = at + 1.8; }
    } else if (e.kind === 'lap') {
      emit({ type: 'lap', lap: e.lap, laps: (song || lastSong) ? (song || lastSong).laps : VARIATIONS, stage: e.stage ?? e.lap, when });
    } else if (e.kind === 'aur') {
      if (aurora) for (const [li, m, g] of e.lines) aurora.set(li, m, g ?? 0, at);
      if (e.ans) emit({ type: 'answer', when, lap: e.lap, wid: 'aurora' });
    } else if (e.kind === 'giftLid') {
      // 拆礼物（N10）：正拍一声闷响（咚本身），半拍后揭晓——盖子的木声 + 一口气；只在这件礼物「本次打开后第一次过线」那一下
      if (opened.get(e.id) === e.b0 && admit('decor', at)) track(eng.fx('lid', { when: at, velocity: 0.5 }), 'decor', false);
    } else if (e.kind === 'pad') {
      lastPad = e.chord ? e : null;
      padSet(e.chord, e.gain, at, e.bass, e.full);
    } else if (e.kind === 'padFade') {
      lastPad = null;
      const S = song || lastSong;
      padSet(null, 0, e.afterAmen && S && S.amenUntil ? Math.max(at, S.amenUntil) : at, null, false, e.fade);   // 平安夜：阿门响完再淡出
    } else if (e.kind === 'end') {
      comb.governor(false, at, 0.35);
      emit({ type: 'end', when });
    } else if (e.kind === 'fx') {
      if (admit('fx', at)) track(eng.fx(e.name, { ...e.o, when: at }), 'fx', true);
      if (e.evt) emit({ ...e.evt, when });
    } else if (e.kind === 'note') {
      const n = e.n;
      if (n.silent) { if (n.primary) emit({ type: 'prop', id: n.id, kind: n.kind, band: n.band, step: n.step, silent: true, when }); return; }
      // 旋律版：这一下不出声（取不到音 / 预算让掉 / 跟唱那一圈），prop 事件照发
      if (n.quiet) { if (n.primary) { const q = { type: 'prop', id: n.id, kind: n.kind, band: n.band, step: n.step, when, lead: !n.back }; if (n.sing) q.sing = true; emit(q); } return; }
      // 挂上的星（S-p1 R6）：不单独起音，它的 prop 事件跟着树顶那声「叮」发（装饰池让位没响也照发，画面照闪）
      if (n.finial) emit({ type: 'prop', id: n.finial.id, kind: 'star', band: n.finial.band, step: n.finial.step, silent: true, finial: true, host: n.finial.host, when });
      // 扩展（X-A / X-B）：灯串、小鸟的 prop 事件，小桥的 bridge 事件，雪人对望的 gaze 事件，都跟着它们自己那个装饰音发（让位、不响也照发）
      if (n.ev) emit({ ...n.ev, when });
      if (n.mute) return;
      // 礼物盒：本次打开后第一次过线 = 拆开（prop 事件带 open: true），装饰音从这一下起换成里面那样东西的音色
      let nn = n, open = false;
      if (n.kind === 'gift' && n.primary && song && !opened.has(n.id)) { opened.set(n.id, e.b0); open = true; }
      if (n.giftGrace && opened.has(n.id)) { const c = plan.giftContent && plan.giftContent.get(n.id); if (c && GIFT_VOICE[c]) nn = { ...n, voice: GIFT_VOICE[c] }; }
      // 分类：伴奏类（e.bed，没有 cls）照旧算进伴奏的 6 个名额；低音 / 奇观层 / 空气层 / 装饰 / 跟随音各有门槛（见 admit）
      const cls = e.cls || (e.bed ? (n.role === 'answer' ? 'answer' : n.role === 'sparkle' ? 'sparkle' : 'bed') : 'mel');
      const v = sound(nn, at, cls, e.bed && !e.cls, when);
      if (n.primary) {
        // lead：这圈它唱整句（true）还是只点一个伴唱音（false，指挥层）。画面照样闪，想区分轻重可以看它
        const ev = { type: 'prop', id: n.id, kind: n.kind, band: n.band, step: n.step, when, lead: !n.back };
        if (n.sing) ev.sing = true;                   // 旋律版第 3 圈跟唱
        if (n.hand != null) ev.handFrom = n.hand;     // 融合 ③ 交接：B 接了 L 的尾音
        if (n.handTo != null) ev.handTo = n.handTo;   // L 把尾音交给了 B
        if (open) { ev.open = true; ev.content = (plan.giftContent && plan.giftContent.get(n.id)) || null; }
        emit(ev);
      }
      if (v && e.cls === 'sym') emit({ type: 'sym', id: n.id, src: n.src, when });   // 融合 ③ 共振（新事件，可以不理）
      if (v && e.cls === 'follow' && n.first) emit({ type: 'follow', id: n.id, src: n.src, rid: n.rid, when });
      // 第 3 圈每个答句的起音（拇指琴，或奇观接管后的声音）：F 的回光、C2 的「每答一句灯串亮一层」对着它
      if (v && e.ans) emit({ type: 'answer', when, lap: e.lap, wid: topWonder() });
    }
  }

  // 停住那一刻：所有还在响的音 0.3 秒内淡掉，垫底淡出
  function silenceAt(ts) {
    for (const x of voices) {
      const v = x.v;
      const tt = ts - latency;
      if (!v.disposed && (v.stolenAt ?? v.end) > tt) { v.steal(Math.max(now(), tt), STEAL_FADE); v.stolenAt = tt; }
    }
    padSet(null, 0, Math.max(now(), ts - latency - 0.1));
    comb.governor(false, Math.max(now(), ts - latency - 0.1), 0.2);
    if (aurora) for (let li = 0; li < 3; li++) aurora.set(li, null, 0, Math.max(now(), ts - latency - 0.1));
  }

  function tick() {
    const t = now(), horizon = t + LOOK;
    // 生成：拍点进入提前窗口才生成（新谱在 4 拍边界上换）
    for (let guard = 0; guard < 64; guard++) {
      if (rw) break;   // 旋律版正在拧发条、把位置带回起唱线：不生成（这段时钟可能往回走）
      const tb = clock.timeAt(nextBeat);
      if (!(tb <= horizon)) break;
      if (nextBeat % SEG_BEATS === 0 && pending) applyPending();
      if (pendingMode && song && nextBeat >= song.B0 && (nextBeat - song.B0) % STEPS === 0) applyMode();
      genBeat(nextBeat);
      nextBeat++;
    }
    // 提交：队列按拍位置排序，时间随拍位置单调
    if (queue.length) {
      queue.sort((a, b) => a.p - b.p);
      let k = 0;
      for (; k < queue.length; k++) {
        const e = queue[k], te = clock.timeAt(e.p);
        if (!(te <= horizon)) break;
        commit(e, te + (e.dtSec || 0), t);
      }
      if (k) queue = queue.slice(k);
    }
    committedUntil = Math.max(committedUntil, horizon);
    if (tStop != null && !stealDone && tStop <= horizon) { silenceAt(tStop); stealDone = true; }
    if ((mode === 'pausing' || mode === 'stopping') && t >= tStop) {
      mode = stopFinal;
      if (mode === 'idle') { queue = []; if (song) lastSong = song; song = null; if (aurora) { aurora.release(t); aurora = null; } }
    }
    // 发条走完：停在终点，回到 idle（最后的和弦自己响完，不掐）
    if (mode === 'playing' && song && song.tEnd != null && t >= song.tEnd) { mode = 'idle'; queue = []; lastSong = song; song = null; if (aurora) { aurora.release(t + 1.5); aurora = null; } }
    // 回收
    for (let i = voices.length - 1; i >= 0; i--) if (voices[i].v.disposed || voices[i].v.end < t - 0.1) voices.splice(i, 1);
    eng.sweep();
    clock.prune(t - 2);
  }

  function applyPending() {
    const ids = new Set(pending.props.map((p) => p.id));
    queue = queue.filter((e) => e.id == null || ids.has(e.id)); // 删掉的立件不再回声
    plan = pending;
    pending = null;
    syncAurora();
    // 指挥层的电平补偿（plan.levelGain，件多伴唱多时补回约 4 dB）：换谱时 0.4 秒平滑过去，压限器照样在后面兜峰值
    const g = (plan.mel ? opts.driveMel ?? MEL_DRIVE : drive0) * (plan.levelGain ?? 1);
    // 声音重做：旋律版的带音高的音都走梳子总线，件多时的电平补偿也接到它的输入上（补偿量按 COMB_LEVEL_K 打折：旋律一直在最上面，伴唱多了整体掉得没以前多）
    const gc = plan.mel ? (plan.levelGain ?? 1) ** COMB_LEVEL_K * 10 ** ((arrOf(plan.mel).trimDb || 0) / 20) : 1;   // × 每首歌的电平微调
    if (gc !== curComb) {
      const Pc = comb.input.gain, tq = Math.max(now(), changeTime() - latency);
      Pc.cancelScheduledValues(tq);
      if (mode === 'playing' || mode === 'pausing' || mode === 'stopping') { Pc.setValueAtTime(curComb, tq); Pc.setTargetAtTime(gc, tq, 0.13); }
      else Pc.setValueAtTime(gc, tq);
      curComb = gc;
    }   // 旋律版 DRIVE 1.0（旋律一直在响），件多的电平补偿照旧
    if (g !== curDrive) {
      const P = eng.bus.input.gain, t = Math.max(now(), changeTime() - latency);
      P.cancelScheduledValues(t);
      if (mode === 'playing' || mode === 'pausing' || mode === 'stopping') { P.setValueAtTime(curDrive, t); P.setTargetAtTime(g, t, 0.13); }
      else P.setValueAtTime(g, t);
      curDrive = g;
    }
  }
  /** 调式按圈锁存：圈界（或起步）才换成 pendingMode，用最近一次的谱重算 */
  function applyMode() {
    if (!pendingMode || !lastScore) { pendingMode = null; return; }
    latched = pendingMode; pendingMode = null;
    pending = planOf(lastScore, { mode: latched, prevMode: latched });
    applyPending();
  }

  // 渐慢 + 滑停：从 E−8 到 E−1 速度降到 RIT_TO 倍，再用 1 拍滑停到 E。任何改时间轴的操作（起步、恢复、换速度）之后都重排
  function planEnding() {
    if (!song || song.aborted) return;
    const tc = changeTime(), E = song.E, r = rate(speed);
    const p = clock.posAt(tc);
    if (p < E - 1) {
      const pr = song.mel ? song.ritFrom : E - RIT_BEATS;   // 旋律版：拧满 = 最后 max(2 小节, 4 个主拍)（铃儿响叮当 4 小节）渐慢；没拧满 = 最后一拍起一路慢进尾巴
      const rt = song.ritTo ?? RIT_TO;                       // 拧满 0.45 倍；发条走完 0.3 倍
      if (p < pr) { const tr = clock.timeAt(pr); if (Number.isFinite(tr)) clock.ramp(tr, r * rt, E - 1 - pr); }
      else clock.ramp(tc, r * rt, E - 1 - p);
      const t1 = clock.timeAt(E - 1);
      if (Number.isFinite(t1)) clock.ramp(t1, 0, E - clock.posAt(t1));
    } else if (p < E) clock.ramp(tc, 0, E - p);
    song.tEnd = clock.timeAt(E);
  }
  function decel(final) {
    const tc = changeTime();
    if (song && !song.aborted && final === 'paused' && clock.posAt(tc) + STOP_BEATS >= song.E - 1) return; // 已经在最后两拍：不暂停，让它自己走完、停在终点
    const { tEnd } = clock.ramp(tc, 0, STOP_BEATS);
    comb.governor(false, tEnd, 0.3);
    mode = final === 'idle' ? 'stopping' : 'pausing';
    stopFinal = final; tStop = tEnd; stealDone = false;
  }
  function resumePad(tc) {
    if (lastPad && lastPad.tones) { padSetT(lastPad.tones, lastPad.gain, tc); return; }
    if (lastPad && plan.anyGround) padSet(lastPad.chord, lastPad.gain, tc, lastPad.bass, lastPad.full);
  }

  let timer = null;
  if (!manual) timer = setInterval(tick, TICK_MS);

  /**
   * 旋律版起步（§3.2 §3.3）：位置还没到起唱线就先 0.25 秒补齐；B0 ≡ 0 (mod 32)，前奏 = [B0 − I, B0)，拍长从 1.7 倍收到 1 倍；
   * 4 圈（或轻拧 1 圈的排练编配）；最后 max(2 小节, 4 主拍) 渐慢，停在 E = B0 + laps × 32。
   * introSpin = false：前奏期间对外的位置停在 B0（pos() / rate() 报 B0 / 0），内部时钟照样走前奏
   */
  function startMelody(opts) {
    const M = plan.mel, laps = Math.max(1, Math.min(VARIATIONS, Math.round(opts.laps ?? VARIATIONS) || VARIATIONS));   // 拧几圈唱几圈：1–4
    const A = arrangeSong(M, plan, { laps, speed });
    let tc = changeTime();
    const p = clock.posAt(tc), I = A.I;
    const target = rw ? rw.target : lineNear(p, M);
    const B0 = Math.round((target + (introSpin ? I : 0)) / STEPS) * STEPS, S0 = B0 - I, vis = introSpin ? S0 : B0;
    if (Math.abs(vis - p) > 1e-6) { clock.glide(tc, vis, 0.25); tc += 0.25; }
    if (!introSpin) clock.glide(tc, S0, 0);
    rw = null;
    const r = rate(speed);
    song = { S0, B0, E: B0 + A.endX, laps, mel: true, id: M.id, M, plan, speed0: speed, ritFrom: B0 + A.ritFrom, ritTo: A.ritTo, runDown: !!A.runDown, amenUntil: null, bookend: plan.bookend, tEnd: null, aborted: false, tStart: tc };   // [gift] tStart：起步补齐（0.25 秒滑到起唱线）走完的时刻
    clock.ramp(tc, rate(speed), I, r / 1.7);
    syncAurora();
    queue = [];
    // 起点可以不在整拍上：timeAt(floor(S0)) 在往回带过的时钟上不可靠，第一拍直接生成（只推 x ≥ −I 的事件）
    const b0 = Math.floor(S0 + 1e-9);
    genBeat(b0); nextBeat = b0 + 1;
    mode = 'playing'; tStop = null; stealDone = true;
    comb.governor(true, tc, 0.4);   // 调速风扇：只在唱的时候有
    planEnding();
  }
  /** 旋律版试听：打断上一次 */
  function playPreview(list, kind) {
    const t = now();
    for (const v of pvVoices) { try { if (!v.disposed && (v.stolenAt ?? v.end) > t) { v.steal(t, 0.05); v.stolenAt = t; } } catch (e) { /* */ } }
    pvVoices = [];
    for (const x of list) {
      const ck = combSusOf(x.voice);
      let v;
      if (ck != null) { const { k, ev } = combEvent({ ...x, pan: 0 }, t + 0.01 + x.t, 'mel', 'preview', ck); v = strikeComb(ev, k); }   // 试听也是同一把梳子
      else {
        const pv = { voice: x.voice, freq: mtof(x.midi), velocity: x.vel, when: t + 0.01 + x.t, mods: x.hold > 0 ? [{ type: 'sustain', seconds: x.hold }] : [] };
        if (inBody('prop', x.voice, { kind, bodyOk: true })) pv.dest = body.input;
        v = eng.trigger(pv);
      }
      track(v, 'mel', false);
      if (v) pvVoices.push(v);
    }
    // 最长 1.6 秒（选歌试听约 5 秒）：到点收掉
    const span = list.length ? Math.max(...list.map((x) => x.t)) + 0.9 : 0;
    for (const v of pvVoices) if ((v.end ?? Infinity) > t + 0.01 + span) { try { v.steal(t + 0.01 + span, 0.25); v.stolenAt = t + 0.01 + span; } catch (e) { /* */ } }
  }
  /** 揭晓音在旋律版里移到歌的调：老的五声谱按主音差平移（最近的方向） */
  function revealShift() {
    const M = (pending || plan).mel;
    if (!M) return 0;
    const old = (pending || plan).mode === 'minor' ? 57 : 60;
    let d = (((M.tonicPc - (old % 12)) % 12) + 12) % 12;
    if (d > 6) d -= 12;
    return d;
  }

  const music = {
    setScore(score) {
      lastScore = score;
      // 旋律版：放歌时（在转、暂停）歌号和移调锁住，停着才换（§4「只在停着时换」）
      const inSong0 = !!song && !song.aborted && mode !== 'idle';
      const melLock = inSong0 && song.mel ? { keyShift: song.M.keyShift } : {};
      if (inSong0 && score) score = { ...score, song: song.mel ? song.id : 0 };
      const prevMelId = (pending || plan).mel ? (pending || plan).mel.id : null;
      let p = planOf(score, { prevMode: latched, ...melLock });
      if (p.speed != null && p.speed !== speed) music.setSpeed(p.speed);
      // 调式按圈锁存（M2）：一首歌还没放完（在转、暂停）时，新调式等到下一个圈界才换；这之前按原调式算
      const inSong = !!song && !song.aborted && mode !== 'idle';
      if (EVE_SOUND && p.top === 'eve' && p.mode === 'minor') p = planOf(score, { mode: 'major', prevMode: latched, ...melLock });   // W9：平安夜成立 → 整盒转大调（同样等圈界）
      if (inSong && latched && p.mode !== latched) { pendingMode = p.mode; p = planOf(score, { mode: latched, prevMode: latched, ...melLock }); }
      else { pendingMode = null; latched = p.mode; }
      // 停着（没有在响）时立即换；在转时从下一段（4 拍边界）生效
      pending = p;
      if (mode === 'idle' || mode === 'paused' || mode === 'winding') applyPending();
      if (p.mel && !inSong) {
        // 停着时全盒的编曲参数变了：发 arr（冷暖 / 移调 / 推荐）
        const cur = { id: p.mel.id, mode: p.mel.mode, keyShift: p.mel.keyShift, suggest: p.mel.suggest };
        if (arrPrev) {
          if (arrPrev.id === cur.id && arrPrev.mode !== cur.mode) emit({ type: 'arr', what: 'mode', from: arrPrev.mode, to: cur.mode, when: now() });
          if (arrPrev.id === cur.id && arrPrev.keyShift !== cur.keyShift) emit({ type: 'arr', what: 'key', from: arrPrev.keyShift, to: cur.keyShift, when: now() });
          if (arrPrev.suggest !== cur.suggest) emit({ type: 'arr', what: 'suggest', from: arrPrev.suggest, to: cur.suggest, when: now() });
        }
        arrPrev = cur;
        // 换歌时如果停着：位置带到新歌的起唱线（0.5 秒）
        if (mode === 'idle' && prevMelId != null && prevMelId !== cur.id) {
          const t = changeTime(), target = lineNear(clock.posAt(t), p.mel);
          clock.glide(t, target, 0.5);
          if (rw) rw = { target, clicks: rw.clicks, pos: target };
        }
      }
      // 求值结果先到、谱后到时排着的揭晓音，现在放
      if (revealQ.length) { const q = revealQ; revealQ = []; for (const r of q) if (now() - r.t < 1) music.reveal(r.item); }
      return p;
    },
    windUp(nClicks = 8, onClick = null, opts = {}) {   // [gift] opts.accent：这几咔重一点（7 咔松手替你补满的最后一咔，不被前奏盖住）
      const n = Math.max(1, Math.round(nClicks));
      const t0 = now() + 0.03;
      // 旋律版（§3.3）：拧的过程中把位置带到起唱线（最近的 32 的倍数 − I），分摊在棘轮上：每一咔走掉剩余距离的 1 / 剩余下数（一共 8 咔）
      const melWind = !!(pending || plan).mel && (mode === 'idle' || mode === 'paused' || mode === 'winding');
      if (melWind && mode === 'paused' && song) { song.aborted = true; lastSong = song; song = null; queue = []; if (aurora) { aurora.release(now()); aurora = null; } }
      if (melWind && !rw) { const p0 = clock.posAt(Math.max(now(), changeTime())); rw = { target: lineNear(p0, (pending || plan).mel), clicks: 0, pos: p0 }; }
      if (mode === 'idle' || mode === 'paused') mode = 'winding';
      for (let i = 0; i < n; i++) {
        const when = t0 + i * WIND_GAP;
        if (melWind && rw) {
          const left = Math.max(1, WIND_CLICKS - rw.clicks), np = rw.pos + (rw.target - rw.pos) / left;
          clock.glide(when, np, 0.08);
          rw.pos = np; rw.clicks++;
        }
        track(eng.fx('ratchet', { when: when - latency, intensity: (0.7 + 0.3 * (i / n)) * (opts.accent || 1), velocity: opts.accent ? 1 : 0.8 }), 'fx', true);
        emit({ type: 'wind', i, n, when });
        if (onClick) { try { onClick(i, when); } catch (e) { console.error(e); } }
      }
      const ms = (0.03 + n * WIND_GAP + 0.08) * 1000;
      return new Promise((res) => setTimeout(() => { if (mode === 'winding') mode = clock.rateAt(now()) > 0 ? 'playing' : 'idle'; res(); }, ms));
    },
    /** 起步。opts.laps：4 = 拧满，整首（默认）；1 = 轻拧一下，只放一圈（同样有前奏签名和发条走完的收尾） */
    start(opts = {}) {
      if (mode === 'playing') return;
      if (mode === 'pausing' || mode === 'paused') { music.resume(); return; }
      if (pendingMode) applyMode();
      if (pending && (pending.mel || plan.mel)) applyPending();
      if (plan.mel) { startMelody(opts); return; }
      const tc = changeTime();
      const r = rate(speed);
      clock.ramp(tc, r, START_BEATS, r / START_SLOW);
      const p = clock.posAt(tc);
      // 一首歌：起步拍 S0；前奏占 4 拍，第 1 圈从下一个段界开始（停在半路再拧时前面会空转 0–3 拍）
      const S0 = Math.ceil(p - 1e-9);
      const B0 = Math.ceil((S0 + INTRO_BEATS) / SEG_BEATS) * SEG_BEATS;
      const nLaps = opts.laps === 1 ? 1 : VARIATIONS;
      song = { S0, B0, E: B0 + nLaps * STEPS, laps: nLaps, bookend: plan.bookend, tEnd: null, aborted: false };
      syncAurora();   // 极光的长音振荡器只在放歌时开着（停住时拆掉，手机上不空转）
      queue = []; nextBeat = S0;
      mode = 'playing'; tStop = null; stealDone = true;
      planEnding();
    },
    pause() { if (mode === 'playing') decel('paused'); },
    resume() {
      if (mode !== 'pausing' && mode !== 'paused') return;
      const tc = changeTime();
      const wasSilenced = stealDone;
      clock.ramp(tc, rate(speed), RESUME_BEATS);
      mode = 'playing'; tStop = null; stealDone = true;
      if (wasSilenced) resumePad(tc);
      if (song && song.mel) comb.governor(true, tc, 0.4);
      planEnding();
    },
    stop() {
      if (song) song.aborted = true;   // 中途停：这首歌不再收尾
      if (mode === 'playing' || mode === 'pausing') decel('idle');
      else if (mode === 'paused' || mode === 'winding') { mode = 'idle'; queue = []; if (song) lastSong = song; song = null; if (aurora) { aurora.release(now()); aurora = null; } }
    },
    /**
     * [fb·12-06] 滑停途中（stop() 之后约 2 拍，慢速时两三秒）又要拧：不等滑停走完，马上收成 idle。
     * 已经排出去的那一点（LOOK 窗口内）照常响，还在响的音 STEAL_FADE 内淡掉；位置停在当下。
     * 以前这段时间里播放键、钥匙都被挡掉，界面已经回到布置、却点了没反应。
     */
    settle() {
      if (mode !== 'stopping' || stopFinal !== 'idle') return;
      const tc = changeTime();
      clock.ramp(tc, 0, 0);
      silenceAt(tc + latency); stealDone = true;
      mode = 'idle'; tStop = null; queue = [];
      if (song) lastSong = song; song = null;
      if (aurora) { aurora.release(now()); aurora = null; }
    },
    setSpeed(i) {
      speed = Math.min(2, Math.max(0, Math.round(i)));
      if (mode === 'playing') { clock.ramp(changeTime(), rate(speed), SPEED_BEATS); planEnding(); }
    },
    /** 当前这首歌：{ from: 起步拍, lapStart: 第 1 圈第 1 拍, end: 终点拍, endTime, aborted } 或 null（idle 时） */
    get song() { return song ? { from: song.S0, lapStart: song.B0, end: song.E, laps: song.laps, endTime: song.tEnd, aborted: song.aborted, ritFrom: song.mel ? song.ritFrom : song.E - RIT_BEATS, ...(song.mel ? { id: song.id } : {}), gliding: song.tStart != null && now() < song.tStart } : null; },   // [gift] gliding：还在起步补齐里（位置在往起唱线滑，不算唱过的进度；壳的钥匙倒转从它结束起算）   // [cam·F3] ritFrom：渐慢起点（收礼运镜从这里拉回全景）
    /** 上一首（已结束 / 已停）的同样信息，调试用 */
    get lastSong() { return lastSong ? { from: lastSong.S0, lapStart: lastSong.B0, end: lastSong.E, laps: lastSong.laps, endTime: lastSong.tEnd, aborted: lastSong.aborted } : null; },
    /** 第 3 圈的上色口子（以后的奇观用）：{ notes?(ctx) => [{dt, voice, midi, vel, pan}], answerVoice?, muteAnswers? } 或 null */
    setLap3Layer(layer) { lap3Layer = layer || null; },
    /** 梳齿起音层开关（试听对比用，默认开） */
    setCombPluck(on) { combPluck = !!on; },
    /** 垫底静音（只给渲染分轨用） */
    setPadMute(on) { padMute = !!on; },
    /** 融合 ① 音箱款式（walnut / ebony / peacock，未知 = walnut）和用量 0..1.6；约 0.3 秒平滑过渡。音箱没开（FUSION.BODY 关）时只记下 */
    setBody(style, amount = FU.BODY_AMOUNT) {
      bodyStyle = BODY_STYLES[style] ? style : 'walnut'; bodyAmount = Math.min(1.6, Math.max(0, +amount || 0));
      if (body) body.set(bodyStyle, bodyAmount, Math.max(now(), changeTime() - latency), 0.1, FU.BODY_RES * bodyAmount);
    },
    /** { on, style, amount } */
    get body() { return { on: !!body, style: bodyStyle, amount: bodyAmount }; },
    /** 这台 music 实际用的融合开关 */
    get fusion() { return { ...FU }; },
    get speed() { return speed; },
    pos(audioTime) {
      const p = clock.posAt(audioTime ?? now());
      return !introSpin && song && song.mel && p < song.B0 && p >= song.S0 - 1e-9 ? song.B0 : p;   // introSpin = false：前奏里岛不动
    },
    // —— 旋律版（E-melody §9）——
    /** 只读：{ id, name, bars, barSteps, phraseSteps, lapSeconds, key, mode, keyShift, introSteps }；生成式 = null */
    get tune() { const P = pending || plan; return P.mel ? tuneOf(P.mel) : null; },
    /** 只读：起唱线的拍位（拧发条时岛倒回到这里）；生成式 = null */
    get startLine() { const P = pending || plan; if (!P.mel) return null; return rw ? rw.target : lineNear(clock.posAt(now()), P.mel); },
    /** 选歌推荐（§8.1 的纯函数）：features → 歌号 1..6 */
    suggest(features) { return suggestSong(features); },
    /** 从谱（默认最近一次 setScore 的谱）算推荐的歌号；不改当前的谱 */
    suggestFor(score = lastScore) { return suggestSong(music.features(score)); },
    /** 谱 → 推荐要的特征（{ snow, grass, water, path, ice, flower, n, k, top, terr, dug, keyShift }） */
    features(score = lastScore) { return boxFeatures(score, buildPlan(score, { fusion: FU })); },
    /** 6 首：[{ id, name, orig }] */
    get songs() { return SONG_ORDER.map((k) => ({ id: SONGS[k].id, name: SONGS[k].name, orig: SONGS[k].orig })); },
    /** 选歌试听：前奏那一句 + 第 1、2 小节，梳齿，约 5 秒（打断上一次试听） */
    previewSong(id) { const P = pending || plan; playPreview(previewSongNotes(id, speed, P.mel && P.mel.id === id ? P.mel.mode : null), null); },
    /** 压限器延迟（秒）；ready 在实测完成后 resolve */
    get latency() { return latency; },
    ready,
    rate(audioTime) {
      const t = audioTime ?? now();
      if (!introSpin && song && song.mel) { const p = clock.posAt(t); if (p < song.B0 && p >= song.S0 - 1e-9) return 0; }
      return clock.rateAt(t);
    },
    get state() {
      if ((mode === 'pausing' || mode === 'stopping') && tStop != null && now() >= tStop) return stopFinal;
      return mode;
    },
    onEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /**
     * 试听。旋律版（plan.mel）：step 给了且停着 = 它所在那一小节的旋律（梳齿 0.5）+ 它的完整花样，最长 1.6 秒，被下一次打断；
     * 不给 step（或在放歌）= 只响花样。生成式照旧
     */
    preview(kind, band, step) {
      const PL = pending || plan;
      if (PL.mel) {
        const K0 = KIND_SOUND[kind];
        if (!K0 || (K0.silent && kind !== 'lights' && kind !== 'bird')) return;
        // 拖动中（不带 step）照旧 0.12 秒节流；松手那一下（带 step）不节流，并打断正在响的试听
        const tn = now();
        if (step == null && tn - lastPreview < 0.12) return;
        lastPreview = tn;
        playPreview(previewBarNotes(PL.mel, PL, kind, band, mode === 'playing' ? null : step, speed), kind);
        return;
      }
      const K = KIND_SOUND[kind];
      const t = now();
      if (K && (kind === 'lights' || kind === 'bird') && t - lastPreview >= 0.12) {
        // 灯串：那两下钢片琴（band = 它要缠的那棵树的音高带）；小鸟：一声「啾」
        lastPreview = t;
        const b = Math.min(7, Math.max(0, Math.round(band) || 0)), set = allowedPcs(plan.resolve.chord, plan.mode);
        let list;
        if (kind === 'lights') { let m = degMidi(plan.mode, b - 5); while (m < 84) m += 12; list = []; for (let x = m + 1; x <= 96 && list.length < 2; x++) if (set.has(pc(x))) list.push(x); list = list.map((x, j) => ({ voice: 'celesta', midi: x, vel: 0.3, dt: j * 0.08, sus: 0.5 })); }
        else list = [{ voice: 'v2x_chirp', midi: nearestIn(set, 96, 91, 100) ?? 96, vel: 0.3, dt: 0 }];
        for (const x of list) {
          const pv = { voice: susVoice(x.voice, x.sus ?? 1), freq: mtof(x.midi), velocity: x.vel, when: t + 0.01 + x.dt };
          if (kind === 'lights' && inBody('decor', x.voice, { bodyOk: true })) pv.dest = body.input;
          track(eng.trigger(pv), 'mel', false);
        }
        return;
      }
      if (!K || K.silent || t - lastPreview < 0.12) return;
      lastPreview = t;
      const b = Math.min(7, Math.max(0, Math.round(band) || 0));
      // 试听整句（不衔接），压短：每拍 0.16 秒，长音不保持。礼物盒的咚按主和弦吸附
      for (const x of phraseOf(kind, b + 5 * K.oct)) {
        const midi = x.dong ? dongMidi(plan.resolve.chord, plan.mode, degMidi(plan.mode, b) - 12) : degMidi(plan.mode, x.deg);
        const vn = x.dong ? 'thump' : K.voice;
        const pv = { voice: combPluck && BUILDERS['v2c_' + vn] ? 'v2c_' + vn : vn, freq: mtof(midi), velocity: 0.6 * x.v, when: t + 0.01 + x.dt * 0.16 };
        if (inBody('prop', vn, { kind })) pv.dest = body.input;   // 试听和歌里同一个音箱
        const v = eng.trigger(pv);
        track(v, 'mel', false);
      }
    },
    /**
     * 揭晓音（首演开始时 C1 调）：先旧音、后新音。停着时走试听通道立刻响（每拍 0.3 秒）；播放中对齐到下一拍。
     * item = 反应实例 { rid, anchor, ... } 或奇观实例 { wid, anchor, variant, ... }。返回 { dur（秒）, when（第一个音的音频时刻） }。
     * 谱里还没有这件立件（G 先发了 react:result、后 setScore）时先排着，下一次 setScore 后 1 秒内补放。
     */
    reveal(item) {
      const R = revealNotes(item);
      if (R === 'wait') { revealQ.push({ item, t: now() }); return { dur: 1.2, when: null, queued: true }; }
      if (!R) return { dur: 0, when: null };
      const playing = mode === 'playing';
      let t0, beat;
      if (playing) {
        const p = clock.posAt(changeTime()), nb = Math.ceil(p - 1e-9);
        t0 = clock.timeAt(nb); beat = 1 / Math.max(0.5, clock.rateAt(t0));
        if (!Number.isFinite(t0)) { t0 = now() + 0.02; beat = REVEAL_BEAT; }
      } else { t0 = now() + 0.02; beat = REVEAL_BEAT; }
      const span = (list) => list.reduce((a, x) => Math.max(a, x.dt + Math.max(0.5, x.hold || 0)), 0);
      const gap = R.old.length ? span(R.old) + 0.6 : 0;
      const g = playing ? 0.7 : 1;   // 播放中叠在曲子上，轻一点
      const sh = revealShift();      // 旋律版：移到歌的调（生成式 = 0）
      for (const [list, off] of [[R.old, 0], [R.neu, gap]]) for (const x0 of list) {
        const x = sh && x0.midi != null && !String(x0.voice).startsWith('v2x_') ? { ...x0, midi: x0.midi + sh } : x0;
        const at = t0 + (off + x.dt) * beat - latency;
        if (x.fx) { if (admit('decor', at)) track(eng.fx(x.fx, { when: at, velocity: 0.5 * g }), 'decor', false); continue; }
        sound({ ...x, vel: x.vel * g, role: x.role || 'reveal', hold: 0, holdSec: (x.hold || 0) * beat }, at, playing ? 'decor' : 'mel', false, at);
      }
      return { dur: +((gap + span(R.neu)) * beat + 0.4).toFixed(3), when: t0 };
    },
    /**
     * 刷地的手感声（§6）：草 / 花沙沙、雪咯吱、水汩汩，路 / 台地 / 挖一下闷的土声。只做反馈，不进曲子、不改谱。
     * opts = { speed: 0..1（笔刷移动快慢，可省）}。两下之间至少 70 ms，同时 ≤ 2 个，发声紧张时最先让位。
     */
    /**
     * 放下时的落地声（X-A §5 C，玩家「松手要有一下反馈」）：不进曲子，走手感声那条（≥ 70 ms 一下、同时 ≤ 2、发声紧张时最先让位）。
     * ground = 脚下的地面（grass / flower / snow / water / path / ice / none）；kind 只用来让礼物盒、雪人这种重的更闷一点。返回是否响了
     */
    placeFeel(kind, ground) {
      const t = now();
      if (t - lastFeel < FEEL_GAP) return false;
      const P = { snow: ['v2x_puff', 600, 0.26], water: ['drop', mtof(86), 0.2], path: ['v2x_knock', 660, 0.2], grass: ['v2rustle', 3000, 0.16], flower: ['v2rustle', 3800, 0.16],
        ice: ['glass', mtof(96), 0.14], none: ['v2x_knock', 660, 0.14] }[ground] || ['v2rustle', 3000, 0.14];
      const at = t + 0.005;
      if (!admit('feel', at)) return false;
      lastFeel = t;
      const heavy = kind === 'gift' || kind === 'snowman' ? 0.85 : 1;
      const v = eng.trigger({ voice: ground === 'ice' ? susVoice('glass', 0.3) : P[0], freq: P[1] * (ground === 'path' || ground === 'none' ? heavy : 1), velocity: P[2] * heavy, pan: 0, when: at, role: 'feel' });
      track(v, 'feel', false);
      stats.feel++;
      return true;
    },
    brushFeel(tool, opts = {}) {
      const t = now();
      if (t - lastFeel < FEEL_GAP) return false;
      const sp = Math.min(1, Math.max(0, opts.speed ?? 0.5));
      const h = hash(++feelN * 977 + 13);
      const T = { grass: ['v2rustle', 3200], flower: ['v2rustle', 4200], snow: ['v2crunch', 2600], water: ['v2burble', 420], path: ['v2scrape', 900],
        raise: ['v2scrape', 600], dig: ['v2scrape', 450], erase: ['v2rustle', 2400] }[tool];
      if (!T) return false;
      const at = t + 0.005;
      if (!admit('feel', at)) return false;
      lastFeel = t;
      const f = T[1] * (0.85 + 0.3 * h) * (tool === 'water' ? 1 + 0.5 * hash(feelN * 31) : 1);
      const v = eng.trigger({ voice: T[0], freq: f, velocity: 0.22 + 0.2 * sp, pan: (h - 0.5) * 0.4, when: at, role: 'feel' });
      track(v, 'feel', false);
      stats.feel++;
      return true;
    },
    setBedLevel(x) { bedLevel = Math.min(1.5, Math.max(0, x)); },
    setVolume(x) { out.gain.setTargetAtTime(Math.min(1, Math.max(0, x)), ctx.currentTime, 0.03); },
    get plan() { return pending || plan; },
    /** 当前（最近排进时钟的那一圈）的变奏号 0..3 */
    get variation() { return variationAt(Math.max(0, nextBeat - 1)); },
    get engine() { return eng; },
    get stats() { return { ...stats, comb: { ...comb.log }, evicted: { ...stats.evicted }, melTailMinAge: Number.isFinite(stats.melTailMinAge) ? +stats.melTailMinAge.toFixed(3) : null, engineStolen: eng.stats ? eng.stats().stolen : undefined, maxVoices, mobile }; },
    /** 奇观的声音：{ top（接上声音的那个奇观，或 null）, aurora（极光长音在不在） } */
    get wonderSound() { return { top: topWonder(), aurora: !!aurora && !aurora.dead, organ: !!(organ && organ.chord) }; },
    /** 自测：管风琴垫底每次换和弦的 { at（音频时刻）, chord }（null = 收掉） */
    get organTrace() { return organLog.map((x) => ({ ...x })); },
    /** 已拆开的礼物 id（本次打开后） */
    get opened() { return [...opened.keys()]; },
    /** 当前锁住的调式；pendingMode = 等圈界才换的调式（没有则 null） */
    get modeLatch() { return { mode: latched, pending: pendingMode }; },
    get output() { return out; },
    dispose() { if (timer) clearInterval(timer); timer = null; listeners.clear(); try { out.disconnect(); safety.disconnect(); } catch (e) { /* */ } if (body) body.dispose(); comb.dispose(); eng.dispose(); },
    // —— 测试用（opts.manual）——
    _setNow(t) { manualNow = t; },
    _tick: tick,
  };
  return music;
}
