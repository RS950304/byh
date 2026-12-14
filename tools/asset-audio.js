// 设计说明素材：在 OfflineAudioContext 里用产品真实的发声路径离线渲染。
// 音色 / 修饰 / 效果音：直接调引擎（src/audio/engine.js 的 createEngine，与 createAudio 同一套总线、音量 0.8）。
// 盒子：core evaluate → schedule → app/player.js（真实播放头，假时钟逐步推进）→ app/sound-adapter.js → 引擎。
// 由 tools/render-assets.mjs 在无头 Chrome 里调用：window.__assetAudio.jobs()、render(name)。
// 不改 src 下任何代码；这里只是把真实模块接到离线上下文上。
import { createEngine, noteFreq, VOICE_NAMES, MOD_NAMES, FX_NAMES } from '../src/audio/index.js';
import { evaluate } from '../src/core/reactions.js';
import { schedule, degreeMidi, midiToFreq } from '../src/core/sequencer.js';
import { createBox } from '../src/core/state.js';
import { READY_BOXES, SONGS, readyBox, songBox } from '../src/core/presets.js';
import { cellToLocal } from '../src/core/grid.js';
import { clockAngle, LIGHT } from '../src/world/shared.js';
import { createPlayer } from '../src/app/player.js';

const SR = 48000;
const VOLUME = 0.8;               // createAudio() 的默认总音量
const MID_BEAT = 12 / 32;         // 中速一拍
const T0 = 0.1;
const LANTERN = clockAngle(LIGHT.clock);

const VOICE_CN = { bell: '铃兰', marimba: '小松', kalimba: '蘑菇', block: '苔石', celesta: '小灯', brush: '雪堆', drop: '水洼', flute: '风车', glock: '星星', thump: '礼物盒', glass: '冰面' };
const MOD_CN = {
  none: '不加修饰（对照）', third: '叠音阶内上方三度（水带来的）', fifth: '叠纯五度（光带来的）', octaveUp: '叠高八度、余音缩短（冷带来的）',
  octaveDown: '叠低八度影子音', sustain: '延音一拍（萤火）', echo: '回声一次、间隔两拍（风车）', timbre: '换音色为冰面',
  drone: '起四拍持续音（映光冰）', ornament: '半拍后上行装饰音（礼物盒切分）', warmreverb: '温暖混响打开（温泉奇观）',
};
const FX_CN = {
  place: '放下东西的「嗒」', react: '反应发生的上行小琶音', wonder: '奇观出现：钟音上行展开加和弦长音', ratchet: '拧发条棘轮，连续 8 下',
  lid: '盖子打开', treeChime: '节日树每圈开头的上行主和弦琶音', glissUp: '流星雨：和弦向上扫成竖琴式滑音',
};

// ———————— 工具 ————————
function newCtx(seconds) { return new OfflineAudioContext(2, Math.ceil(seconds * SR), SR); }
function engineOn(ctx) { return createEngine(ctx, { manual: true, volume: VOLUME }); }

/** 按「结尾留 1 秒余音」裁：自然衰减到 -45 dBFS 的位置，夹在 [内容结束 +1 秒, +4 秒]，最后 0.4 秒线性淡出；峰值高于 -1.5 dBFS 时整体降到 -1.5 */
function finish(buf, contentEnd) {
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const blk = Math.round(SR * 0.01), th = 10 ** (-45 / 20);
  let lastAbove = 0;
  for (let i = 0; i < L.length; i += blk) {
    let m = 0;
    for (let j = i; j < Math.min(L.length, i + blk); j++) m = Math.max(m, Math.abs(L[j]), Math.abs(R[j]));
    if (m > th) lastAbove = (i + blk) / SR;
  }
  const cut = Math.min(L.length / SR, Math.max(contentEnd + 1, Math.min(lastAbove, contentEnd + 4)));
  const n = Math.round(cut * SR), fade = Math.round(0.4 * SR);
  const l = L.slice(0, n), r = R.slice(0, n);
  for (let i = 0; i < fade; i++) { const k = i / fade; l[n - 1 - i] *= k; r[n - 1 - i] *= k; }
  let peak = 0, nan = 0;
  for (let i = 0; i < n; i++) { if (!Number.isFinite(l[i]) || !Number.isFinite(r[i])) { nan++; l[i] = r[i] = 0; } peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i])); }
  const target = 10 ** (-1.5 / 20);
  let gain = 1;
  if (peak > target) { gain = target / peak; for (let i = 0; i < n; i++) { l[i] *= gain; r[i] *= gain; } }
  return { l, r, seconds: n / SR, rawPeakDb: 20 * Math.log10(peak || 1e-9), gainDb: 20 * Math.log10(gain), nan };
}

/** 16 位 PCM WAV（TPDF 抖动）→ base64 */
function wavBase64(l, r) {
  const n = l.length, data = new DataView(new ArrayBuffer(44 + n * 4));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) data.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); data.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt ');
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 2, true);
  data.setUint32(24, SR, true); data.setUint32(28, SR * 4, true); data.setUint16(32, 4, true); data.setUint16(34, 16, true);
  w(36, 'data'); data.setUint32(40, n * 4, true);
  let s = 22222;
  const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; };
  const q = (x) => Math.max(-32768, Math.min(32767, Math.round(x * 32767 + (rnd() - rnd()))));
  for (let i = 0; i < n; i++) { data.setInt16(44 + i * 4, q(l[i]), true); data.setInt16(46 + i * 4, q(r[i]), true); }
  const u8 = new Uint8Array(data.buffer);
  let bin = '';
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(bin);
}

// ———————— 盒子：真实播放头 + 适配层 ————————
/**
 * 用 app/player.js 播 laps 圈。时钟是假的（手动推进，每 25ms pump 一次，和 index.js 的定时器同频），
 * 声音的 when = 应用时间 + T0。声像按 index.js 的 panOf：提灯 −0.35；线与自鸣按东西此刻的世界 x / 9。
 */
async function renderBox(box, laps) {
  const derived = evaluate(box);
  const plan = schedule(box, derived);
  const beatSec = plan.beatSeconds;
  const contentEnd = T0 + laps * 32 * beatSec;
  const ctx = newCtx(contentEnd + 6);
  const eng = engineOn(ctx);
  let T = 0;
  const clock = { now: () => T, toAudio: (t) => t + T0 };
  const audio = { unlocked: true, trigger: (ev) => eng.trigger(ev), fx: (n, o) => eng.fx(n, o), setBeat: (s) => { eng.beat = s; } };
  let player = null;
  const panOf = (e) => {
    if (e.source === 'lamp') return -0.35;
    const p = cellToLocal(e.ring, e.step);
    const th = player.spin(T) + LANTERN;
    const x = p.x * Math.cos(th) + p.z * Math.sin(th);
    return Math.max(-0.8, Math.min(0.8, x / 9));
  };
  player = createPlayer({ clock, audio, onVisual: () => {}, onBeat: () => {}, panOf });
  player.setPlan(plan);
  eng.beat = player.beatSec;                         // index.js 解锁时 audio.setBeat(player.beatSec)
  if (derived.reverb) eng.setWarmReverb(true);       // applyBox：audio.setWarmReverb(!!derived.reverb)
  player.restart();
  const tMax = laps * 32 * beatSec - 0.3 - 1e-3;      // 最后一次 pump 正好排到第 laps×32−1 拍
  for (; T < tMax; T += 0.025) player.pump();
  T = tMax; player.pump();
  const buf = await ctx.startRendering();
  const f = finish(buf, contentEnd);
  const st = eng.stats();
  return { ...f, info: { events: plan.events.length, drones: plan.drones.length, specials: plan.specials.length, reverb: !!derived.reverb, wonders: derived.wonderIds, reactions: [...derived.fired].filter((x) => x[0] === 'N'), voicesCreated: st.created, stolen: st.stolen, lapSeconds: plan.lapSeconds } };
}

async function renderDirect(seconds, contentEnd, play) {
  const ctx = newCtx(seconds);
  const eng = engineOn(ctx);
  eng.beat = MID_BEAT;
  play(eng);
  const buf = await ctx.startRendering();
  return finish(buf, contentEnd);
}

// ———————— 任务表 ————————
const JOBS = {};
const C4 = noteFreq('C4'), E4 = noteFreq('E4'), G4 = noteFreq('G4'), C5 = noteFreq('C5');

for (const v of VOICE_NAMES) {
  JOBS['voice-' + v] = {
    desc: `${VOICE_CN[v] || v}的音色（${v}）：C4 E4 G4 C5 琶音，再一个 C 大三和弦`,
    run: () => renderDirect(8, T0 + 2.0, (e) => {
      [C4, E4, G4, C5].forEach((f, i) => e.trigger({ voice: v, freq: f, velocity: 0.8, when: T0 + i * 0.4 }));
      for (const f of [C4, E4, G4]) e.trigger({ voice: v, freq: f, velocity: 0.8, when: T0 + 2.0 });
    }),
  };
}

// 修饰：铃兰 C4 E4 G4 E4，每音隔四个中速拍（1.5 秒），参数取 core 里的真实值
const MEL = [60, 64, 67, 64];
const thirdOf = (m) => midiToFreq(degreeMidi('hepta', { 60: 0, 64: 2, 67: 4 }[m] + 2));   // 七声音阶内上方三度
const MOD_ARGS = {
  none: () => [],
  third: (m) => [{ type: 'third', freq: thirdOf(m) }],
  fifth: () => ['fifth'],
  octaveUp: () => ['octaveUp'],
  octaveDown: () => ['octaveDown'],
  sustain: () => [{ type: 'sustain', seconds: 1 * MID_BEAT }],                       // core hold: 1（萤火）
  echo: () => [{ type: 'echo', count: 1, intervalSeconds: 2 * MID_BEAT }],          // N9 风车：每个风源 1 次，间隔 2 拍
  timbre: () => [{ type: 'timbre', voice: 'glass' }],
  drone: () => [{ type: 'drone', seconds: 4 * MID_BEAT }],                          // N8 映光冰：4 拍
  ornament: () => [{ type: 'ornament', delaySeconds: 0.5 * MID_BEAT }],              // 礼物盒：半拍后
};
const STEP = 4 * MID_BEAT;
for (const name of ['none', ...MOD_NAMES]) {
  JOBS['mod-' + name] = {
    desc: `铃兰 C4 E4 G4 E4：${MOD_CN[name]}`,
    run: () => renderDirect(12, T0 + 3 * STEP, (e) => {
      MEL.forEach((m, i) => e.trigger({ voice: 'bell', freq: midiToFreq(m), velocity: 0.8, when: T0 + i * STEP, mods: MOD_ARGS[name](m) }));
    }),
  };
}
JOBS['mod-warmreverb'] = {
  desc: `铃兰 C4 E4 G4 E4：${MOD_CN.warmreverb}`,
  run: () => renderDirect(12, T0 + 3 * STEP, (e) => {
    e.setWarmReverb(true);
    MEL.forEach((m, i) => e.trigger({ voice: 'bell', freq: midiToFreq(m), velocity: 0.8, when: T0 + 0.3 + i * STEP }));
  }),
};

// 效果音：力度取应用里实际调用的值
const FX_PLAY = {
  place: (e) => e.fx('place', { when: T0, velocity: 0.6 }),                          // index.js 放下
  react: (e) => e.fx('react', { when: T0, velocity: 0.55 }),                         // index.js 新反应
  wonder: (e) => e.fx('wonder', { when: T0, velocity: 0.55 }),                       // index.js 新奇观
  ratchet: (e) => { for (let n = 0; n < 8; n++) e.fx('ratchet', { when: T0 + n * 0.11, intensity: 0.35 + 0.65 * (n / 12), velocity: 0.8 }); },  // gift/index.js 拧发条
  lid: (e) => e.fx('lid', { when: T0, velocity: 0.8 }),                              // gift/index.js 开盖
  treeChime: (e) => e.fx('treeChime', { when: T0 }),                                 // player：每圈第 0 拍
  glissUp: (e) => e.fx('glissUp', { when: T0, freqs: [C5, noteFreq('E5'), noteFreq('G5'), noteFreq('C6')] }),
};
for (const n of FX_NAMES) {
  JOBS['fx-' + n] = { desc: FX_CN[n] || n, run: () => renderDirect(n === 'wonder' ? 9 : 7, n === 'ratchet' ? T0 + 0.77 : T0, FX_PLAY[n]) };
}

// 盒子：全部现成盒子与曲子，中速（档 1，一圈 12 秒）两圈
const mid = (b) => ({ ...b, speed: 1 });
for (const r of READY_BOXES) {
  JOBS['box-' + r.id] = {
    desc: `现成盒子「${r.name}」，中速两圈（原设定速度档 ${r.box.speed}）`,
    run: () => renderBox(mid(readyBox(r.id)), 2),
  };
}
for (const s of SONGS) {
  JOBS['box-' + s.id] = {
    desc: `现成曲子「${s.name}」，中速两圈（原设定速度档 ${s.speed}）`,
    run: () => renderBox(mid(songBox(s.id, createBox())), 2),
  };
}

// 连锁甲：去掉小灯前后各一圈（盒子数据由 render-assets.mjs 从 review/boxes/chain-jia.json 传进来）
export function chainJobs(jia) {
  const base = { ...createBox(), ...jia, items: jia.items.map((x) => ({ ...x })), wires: (jia.wires || []).map((w) => ({ ...w })) };
  const noLamp = { ...base, items: base.items.filter((x) => x.kind !== 'lamp'), wires: [] };
  JOBS['chain-jia-before'] = { desc: '连锁甲原样一圈：小灯 → 两块苔石传热 → 化雪 → 铃兰带三度', run: () => renderBox(base, 1) };
  JOBS['chain-jia-after'] = { desc: '连锁甲去掉小灯后一圈：苔石不再暖、雪不化、铃兰回到原音', run: () => renderBox(noLamp, 1) };
}

window.__assetAudio = {
  ready: true,
  setChainJia: (b) => chainJobs(b),
  jobs: () => Object.keys(JOBS),
  desc: (k) => JOBS[k].desc,
  async render(name) {
    const r = await JOBS[name].run();
    return { name, desc: JOBS[name].desc, seconds: r.seconds, rawPeakDb: r.rawPeakDb, gainDb: r.gainDb, nan: r.nan, info: r.info || null, wav: wavBase64(r.l, r.r) };
  },
};
