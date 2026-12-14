// 每一拍该触发谁：提灯、线（延迟接力）、自鸣（泉眼/温泉）。方案 §4；评审 2.3、2.5、§3。
// 输出全是结构化数据，声音引擎直接照着排程，画面引擎照着亮灯。

import { STEPS, cellDistance } from './grid.js';
import { evaluate, CAPS } from './reactions.js';
import { ITEMS } from './items.js';

// —— 时间 ——

/** 速度档 → 一圈秒数 */
export const LAP_SECONDS = Object.freeze([16, 12, 9]);

export function lapSeconds(speed) {
  return LAP_SECONDS[speed];
}
export function beatSeconds(speed) {
  return LAP_SECONDS[speed] / STEPS;
}
export function beatToSeconds(beat, speed) {
  return beat * beatSeconds(speed);
}
export function secondsToBeat(seconds, speed) {
  return seconds / beatSeconds(speed);
}
/** 转盘 rotation.y（弧度）。t=0 时 step 0 在灯下，之后顺时针转（见 grid.js 约定）。 */
export function turntableAngle(seconds, speed) {
  return (-2 * Math.PI * seconds) / LAP_SECONDS[speed];
}

// —— 音高 ——

/** 音阶（相对 C4 的半音），按八度重复。ring 0（最外圈）= 第 0 级。 */
export const SCALES = Object.freeze({
  penta: Object.freeze([0, 2, 4, 7, 9]), // C4 D4 E4 G4 A4 C5 D5 E5
  hepta: Object.freeze([0, 2, 4, 5, 7, 9, 11]), // C4 D4 E4 F4 G4 A4 B4 C5
});
export const BASE_MIDI = 60; // C4

/** 第 k 级（可为负、可超出 7）的 MIDI 音符号 */
export function degreeMidi(scale, k) {
  const p = SCALES[scale];
  const n = p.length;
  const oct = Math.floor(k / n);
  return BASE_MIDI + p[((k % n) + n) % n] + 12 * oct;
}

/** 圈 → MIDI（不含东西的八度偏移） */
export function ringMidi(scale, ring) {
  return degreeMidi(scale, ring);
}

export function midiToFreq(m) {
  return 440 * 2 ** ((m - 69) / 12);
}

// —— 线 ——

export const WIRE_UNITS_PER_BEAT = 1.7;
export const WIRE_MIN_BEATS = 1;
export const WIRE_MAX_BEATS = 8;

/** 线的延迟拍数 = clamp(round(两端距离 / 1.7), 1, 8)。转盘直径 13.4 正好约 8 拍。 */
export function wireDelayBetween(a, b) {
  const d = cellDistance(a, b);
  return Math.min(WIRE_MAX_BEATS, Math.max(WIRE_MIN_BEATS, Math.round(d / WIRE_UNITS_PER_BEAT)));
}

export function wireDelay(box, wire) {
  return wireDelayBetween(box.items[wire.from], box.items[wire.to]);
}

// —— 排程 ——

const SOURCE_RANK = { lamp: 0, wire: 1, self: 2 };

/**
 * 输出一圈 32 拍的稳态排程：
 * {
 *   scale, speed, lapSeconds, beatSeconds, steps: 32,
 *   events: [Event],            // 按 beat、来源、格位排序
 *   byBeat: [[Event] × 32],
 *   drones: [{ id:'W2', voice, midis, freqs, members }],   // 极光：一直铺着的和弦
 *   specials: [{ type:'arpeggio', beat:0, voice, midis, items }],  // 节日树：每圈开头的上行主和弦琶音
 *   reverb: boolean,            // 温泉：全局混响
 *   wires: [{ from, to, delay }],
 * }
 * Event = {
 *   beat,          // 0..31，这一圈里第几拍响
 *   lapCarry,      // 0 = 本圈触发；k = 由 k 圈之前的触发经线延迟过来（第一次播放时前 k 圈没有它）
 *   source,        // 'lamp' 提灯 | 'wire' 线 | 'self' 自鸣
 *   item, kind, form, ring, step,
 *   voice, midi, freq,          // 主音
 *   layers: [{ type: 'third'|'fifth'|'octaveUp'|'octaveDown', midi, freq }],  // 叠音（音量低于主音）
 *   mods: {
 *     voiceChanged,             // 换音色（与该东西的原始音色不同）
 *     staccato,                 // 余音变短
 *     hold,                     // 延音拍数
 *     echo,                     // { count, interval, gain } 回声：interval 拍后响一次，共 count 次，第 n 次音量 gain^n
 *     sustain,                  // 持续音拍数（已按「同时最多两个、留最新」截断）
 *     grace,                    // { afterBeats, voice, midi, fromMidi } 半拍后从下方一级上行到 midi 的装饰音
 *     strum,                    // 'up'：流星雨，这个和弦向上扫
 *     self,                     // 自鸣事件才有：{ period, pattern, role: 'root'|'fifth'|'same' }
 *   },
 *   wire, from,    // 线触发：哪根线（下标）、上一跳是谁
 *   origin, hops, delay,        // 这条接力从谁开始、经过几根线、离起点几拍
 * }
 */
export function schedule(box, derived = evaluate(box), { caps = CAPS } = {}) {
  const { items } = box;
  const scale = box.scale;
  const D = derived.items;
  const cellOrder = (a, b) => items[a].ring - items[b].ring || items[a].step - items[b].step;

  const out = (wires) => wires.map((w) => ({ from: w.from, to: w.to, delay: wireDelay(box, w) }));
  const wires = out(box.wires);
  const outgoing = items.map((_, i) => wires.map((w, k) => ({ ...w, index: k })).filter((w) => w.from === i));

  // 1. 起始触发：提灯 + 自鸣
  const roots = [];
  items.forEach((it, i) => {
    roots.push({ item: i, abs: it.step, source: 'lamp', self: null });
    const s = D[i].sound.self;
    if (s) {
      const n = Math.floor(STEPS / s.period);
      for (let k = 0; k < n; k++) {
        const role = s.pattern === 'rootFifthLow' ? (k % 2 === 0 ? 'root' : 'fifth') : 'same';
        // 自鸣是盒子自己的时钟，每圈都有，lapCarry 记 0
        roots.push({ item: i, abs: (it.step + k * s.period) % STEPS, source: 'self', self: { period: s.period, pattern: s.pattern, role } });
      }
    }
  });

  // 2. 沿线接力（线不成环，所以一定会停）。线触发等同提灯触发：终点照常带上它的全部反应效果。
  const triggers = [];
  const walk = (t) => {
    triggers.push(t);
    for (const w of outgoing[t.item]) {
      walk({ item: w.to, abs: t.abs + w.delay, source: 'wire', self: null, wire: w.index, from: t.item,
        origin: t.origin, hops: t.hops + 1, originAbs: t.originAbs });
    }
  };
  for (const r of roots) walk({ ...r, wire: null, from: null, origin: r.item, hops: 0, originAbs: r.abs });

  // 3. 生成事件
  const mk = (t) => {
    const it = items[t.item];
    const d = D[t.item];
    const snd = d.sound;
    let midi = ringMidi(scale, it.ring) + 12 * d.octave;
    const layers = [];
    const isBass = t.self && t.self.pattern === 'rootFifthLow';
    if (isBass) {
      midi = midi - 12 + (t.self.role === 'fifth' ? 7 : 0);
    } else {
      const L = (type, m) => layers.push({ type, midi: m, freq: midiToFreq(m) });
      if (snd.third) L('third', degreeMidi(scale, it.ring + 2) + 12 * d.octave);
      if (snd.fifth) L('fifth', midi + 7);
      if (snd.octaveUp) L('octaveUp', midi + 12);
      if (snd.octaveDown) L('octaveDown', midi - 12);
    }
    const mods = {
      voiceChanged: d.voice !== ITEMS[it.kind].voice,
      staccato: isBass ? false : snd.staccato,
      hold: isBass ? 0 : snd.hold,
      echo: snd.echo && snd.echo.count > 0 ? { ...snd.echo } : null,
      sustain: isBass ? 0 : snd.sustain,
      grace: !isBass && snd.grace
        ? { afterBeats: snd.grace.afterBeats, voice: snd.grace.voice, midi: ringMidi(scale, it.ring), fromMidi: degreeMidi(scale, it.ring - 1) }
        : null,
      strum: t.source === 'lamp' ? snd.strum : null,
      self: t.self,
    };
    return {
      beat: ((t.abs % STEPS) + STEPS) % STEPS,
      lapCarry: Math.floor(t.abs / STEPS),
      source: t.source,
      item: t.item, kind: it.kind, form: d.form, ring: it.ring, step: it.step,
      voice: d.voice, midi, freq: midiToFreq(midi),
      layers, mods,
      wire: t.wire, from: t.from, origin: t.origin, hops: t.hops, delay: t.abs - t.originAbs,
    };
  };
  let events = triggers.map(mk);

  // 4. 去重：同一样东西同一拍同一个音只响一次（提灯 > 线 > 自鸣；再取 lapCarry 小、hops 少的）
  const best = new Map();
  for (const e of events) {
    const k = `${e.item}|${e.beat}|${e.midi}`;
    const b = best.get(k);
    const better = !b || SOURCE_RANK[e.source] - SOURCE_RANK[b.source] || e.lapCarry - b.lapCarry || e.hops - b.hops;
    if (!b || better < 0) best.set(k, e);
  }
  events = [...best.values()];

  // 5. 极光（W2）：成员冰的持续音并进极光和弦，不再各自持续
  const drones = derived.wonders
    .filter((w) => w.id === 'W2')
    .map((w) => {
      const midis = w.rings.map((r) => ringMidi(scale, r));
      return { id: 'W2', voice: 'auroraPad', midis, freqs: midis.map(midiToFreq), members: w.members };
    });
  const inAurora = new Set(drones.flatMap((dr) => dr.members));
  for (const e of events) if (inAurora.has(e.item)) e.mods.sustain = 0;
  const keptDrones = drones.slice(0, caps.sustains);

  // 6. 持续音上限：同时最多 caps.sustains 个（极光占位），新的来了截掉最早开始的。
  //    模拟三圈取中间一圈，得到循环播放时的稳态长度。
  const slots = Math.max(0, caps.sustains - keptDrones.length);
  const sus = events.filter((e) => e.mods.sustain > 0);
  if (sus.length) {
    const inst = [];
    for (let lap = 0; lap < 3; lap++) for (const e of sus) inst.push({ e, lap, start: e.beat + STEPS * lap, end: e.beat + STEPS * lap + e.mods.sustain });
    inst.sort((a, b) => a.start - b.start || cellOrder(a.e.item, b.e.item) || a.e.midi - b.e.midi);
    const active = [];
    for (const x of inst) {
      for (let k = active.length - 1; k >= 0; k--) if (active[k].end <= x.start) active.splice(k, 1);
      if (slots === 0) { x.end = x.start; continue; }
      while (active.length >= slots) { const old = active.shift(); old.end = x.start; }
      active.push(x);
    }
    for (const x of inst) if (x.lap === 1) x.e.mods.sustain = x.end - x.start;
  }

  // 7. 节日树（W1）：每圈开头一串上行主和弦琶音（多棵树也只奏一串）
  const trees = derived.wonders.filter((w) => w.id === 'W1').map((w) => w.members[0]);
  const specials = [];
  if (trees.length) {
    const root = BASE_MIDI + 12 * D[trees[0]].octave;
    specials.push({ type: 'arpeggio', beat: 0, voice: D[trees[0]].voice, midis: [0, 4, 7, 12].map((x) => root + x), items: trees });
  }

  events.sort((a, b) => a.beat - b.beat || SOURCE_RANK[a.source] - SOURCE_RANK[b.source] || cellOrder(a.item, b.item) || a.midi - b.midi);
  const byBeat = Array.from({ length: STEPS }, () => []);
  for (const e of events) byBeat[e.beat].push(e);

  return {
    scale, speed: box.speed, lapSeconds: lapSeconds(box.speed), beatSeconds: beatSeconds(box.speed), steps: STEPS,
    events, byBeat, drones: keptDrones, specials, reverb: derived.reverb, wires,
  };
}
