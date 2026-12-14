// core 排程事件 → 声音引擎 trigger 参数的适配层。两边接口都不改，只在这里对形状。
//
// core（src/core/sequencer.js）给的：主音 voice/freq、layers [{type, freq}]、mods { staccato, hold(拍), echo{count, interval(拍), gain},
//   sustain(拍), grace{afterBeats, voice, midi, fromMidi}, strum, self }。
// 引擎（docs/audio-api.md）要的：{ voice, freq, mods: [...], velocity, when, pan }，mods 用结构化对象，时间一律是秒。
//
// 对照：
//   layers.third      → { type:'third', freq }        （三度由 core 按音阶算好，原样传）
//   layers.fifth      → 'fifth'                       （引擎按 7 个半音自己叠，与 core 的 midi+7 一致）
//   layers.octaveUp   → 'octaveUp'                    （引擎的 octaveUp 自带余音变短 0.6 倍）
//   layers.octaveDown → 'octaveDown'
//   mods.hold（拍）   → { type:'sustain', seconds }   延音：拖到下一拍
//   mods.sustain（拍）→ { type:'drone', seconds }     持续音（N8 映光冰的四拍长音）
//   mods.echo         → { type:'echo', count, intervalSeconds }（引擎每次减半，与 core 的 gain 0.5 一致）
//   mods.grace        → { type:'ornament', delaySeconds, voice, freq }（礼物盒切分：半拍后上行装饰音）
//   mods.staccato     → 引擎没有单独开关；core 里只有 N4 给它，且 N4 同时给 octaveUp，所以由 octaveUp 代办。
//                       若出现「有 staccato 没 octaveUp」会记进 adapterStats.staccatoOnly。
//   mods.strum='up'   → 不在单个音上，按拍汇总成 fx('glissUp', { freqs })（见 beatExtras）
//   voice             → 见 VOICE_MAP。引擎认 core 的大部分名字（musicbox 等别名），但不认 warmBass / auroraPad。

import { midiToFreq } from '../core/sequencer.js';

/** core 音色名 → 引擎音色名（引擎 VOICE_NAMES：bell marimba kalimba block celesta brush drop flute glock thump glass） */
export const VOICE_MAP = {
  musicbox: 'bell', xylophone: 'marimba', kalimba: 'kalimba', woodblock: 'block', celesta: 'celesta',
  brush: 'brush', drip: 'drop', breathFlute: 'flute', glockenspiel: 'glock', thump: 'thump', glass: 'glass',
  // 引擎没有这两种：暖石「低八度、有音高的圆润低音」用马林巴代（core 已把八度降好）；极光和弦走 drone
  warmBass: 'marimba',
  auroraPad: 'glass',
};

export const adapterStats = { events: 0, staccatoOnly: 0, unknownVoice: new Set() };

export function mapVoice(v) {
  const m = VOICE_MAP[v];
  if (!m) { adapterStats.unknownVoice.add(v); return 'bell'; }
  return m;
}

const VEL = { lamp: 0.8, wire: 0.72, self: 0.5 };

/**
 * 单个 core 事件 → 引擎 trigger 参数（不含 when）。
 * @param {object} e  sequencer 的 Event
 * @param {number} beatSec 一拍秒数
 * @param {object} [o] { velocity, pan, noEcho, noDrone }
 */
export function toTrigger(e, beatSec, o = {}) {
  adapterStats.events++;
  const mods = [];
  let hasOctUp = false;
  for (const L of e.layers || []) {
    if (L.type === 'third') mods.push({ type: 'third', freq: L.freq });
    else if (L.type === 'fifth') mods.push('fifth');
    else if (L.type === 'octaveUp') { mods.push('octaveUp'); hasOctUp = true; }
    else if (L.type === 'octaveDown') mods.push('octaveDown');
  }
  const m = e.mods || {};
  if (m.staccato && !hasOctUp) adapterStats.staccatoOnly++;
  if (m.hold > 0) mods.push({ type: 'sustain', seconds: m.hold * beatSec });
  if (m.sustain > 0 && !o.noDrone) mods.push({ type: 'drone', seconds: m.sustain * beatSec });
  if (m.echo && m.echo.count > 0 && !o.noEcho) mods.push({ type: 'echo', count: m.echo.count, intervalSeconds: m.echo.interval * beatSec });
  if (m.grace) {
    mods.push({ type: 'ornament', delaySeconds: m.grace.afterBeats * beatSec, voice: mapVoice(m.grace.voice), freq: midiToFreq(m.grace.midi) });
  }
  return {
    voice: mapVoice(e.voice),
    freq: e.freq,
    mods,
    velocity: o.velocity ?? VEL[e.source] ?? 0.8,
    pan: o.pan ?? 0,
  };
}

/**
 * 一拍上「不属于单个音」的东西：流星雨的上扫、节日树开场琶音、极光和弦。
 * 返回 [{ kind:'fx', name, opts } | { kind:'trigger', ev }]
 */
export function beatExtras(plan, beat, beatSec) {
  const out = [];
  const strum = plan.byBeat[beat].filter((e) => e.mods.strum === 'up');
  if (strum.length) out.push({ kind: 'fx', name: 'glissUp', opts: { freqs: strum.map((e) => e.freq) } });
  for (const sp of plan.specials) if (sp.type === 'arpeggio' && sp.beat === beat) out.push({ kind: 'fx', name: 'treeChime', opts: {} });
  if (beat === 0) {
    // 极光：一直铺着。引擎全局最多 2 个 drone，所以和弦只取最低和最高两个音；每圈开头续一次，长度一圈
    for (const dr of plan.drones) {
      const fs = dr.freqs.length > 2 ? [dr.freqs[0], dr.freqs[dr.freqs.length - 1]] : dr.freqs;
      for (const f of fs) {
        out.push({ kind: 'trigger', ev: { voice: mapVoice(dr.voice), freq: f, velocity: 0.3, pan: 0, mods: [{ type: 'drone', seconds: plan.lapSeconds }] } });
      }
    }
  }
  return out;
}
