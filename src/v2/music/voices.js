// v2 新增音色（music3）：手摇铃、竖琴、弦乐拨奏，以及管风琴长笛音栓的长音垫底。
// 第六轮：低音 v2bass；给立件主奏加同一层「梳齿起音」（v2c_ 前缀 = 原音色一个不改 + 起音层，同一个发声，不多占发声数）；
// 垫底不再抬八度（根音 + 五音，满时加三音）。
// 做法：运行时往 src/audio/voices.js 的 BUILDERS 表里「加」三个以 v2 开头的名字，不改那个文件；v1 不会用到这些名字。
import { BUILDERS } from '../../audio/voices.js';
import { CH, mtof } from './score.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
let _sat = null;
// 低音的软饱和：tanh，小信号几乎线性，大信号补一点奇次谐波
function satCurve() {
  if (_sat) return _sat;
  const n = 1025; _sat = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; _sat[i] = Math.tanh(1.35 * x); }
  return _sat;
}

export function registerVoices() {
  if (BUILDERS.v2handbell) return;
  // 手摇铃：基频 + 很强的十二度（3 倍）+ 弱 2 倍，长余音
  BUILDERS.v2handbell = (v, t, f, a, o) => {
    const T = clamp(2.6 * (523 / f) ** 0.2, 1.6, 3.2) * o.sus;
    v.tone(f, 0.30 * a, t, 0.002, T, { body: true });
    v.tone(f, 0.06 * a, t, 0.002, T * 0.9, { detune: 5 });
    v.tone(f * 3, 0.10 * a * o.bright, t, 0.002, T * 0.45);
    v.tone(f * 2, 0.03 * a, t, 0.002, T * 0.3);
    v.tone(f * 4.2, 0.03 * a * o.bright, t, 0.001, T * 0.12);
    if (!o.layer) v.burst(t, 0.05 * a, 0.0005, 0.006, [['bandpass', 3500, 1]]);
  };
  // 竖琴：谐波 1..6，高次衰减快
  BUILDERS.v2harp = (v, t, f, a, o) => {
    const T = clamp(2.2 * (220 / f) ** 0.35, 0.8, 3) * o.sus;
    for (let n = 1; n <= 6; n++) v.tone(f * n, ((a * 0.3) / n ** 1.6) * (n === 1 ? 1 : o.bright + 0.3), t, 0.0015, T / n ** 0.6, { body: n === 1 });
    if (!o.layer) v.burst(t, 0.06 * a, 0.0005, 0.01, [['bandpass', Math.min(f * 4, 6000), 1.5]]);
  };
  // 低音（第六轮）：拨弦式的圆低音，基频在 F2–C3（87–131 Hz）。手机外放 300 Hz 以下放不出来，
  // 所以 3、4、5 次谐波留得比较足、衰减慢一些（「听得出低音在走」靠它们），再用一点 tanh 软饱和把谐波补密。
  BUILDERS.v2bass = (v, t, f, a, o) => {
    const T = clamp(2.4 * (110 / f) ** 0.3, 1.5, 3.0) * o.sus;
    const sat = v.ctx.createWaveShaper(); sat.curve = satCurve(); sat.oversample = 'none';
    const pre = v.gain(1.6), post = v.gain(1 / 1.35);
    v.track(sat); pre.connect(sat); sat.connect(post); post.connect(v.sum);
    v.tone(f, 0.28 * a, t, 0.006, T, { body: true, dest: pre });
    v.tone(f * 2, 0.20 * a, t, 0.005, T * 0.7, { dest: pre });
    v.tone(f * 3, 0.12 * a, t, 0.004, T * 0.5);
    v.tone(f * 4, 0.075 * a * (o.bright + 0.3), t, 0.004, T * 0.38);
    v.tone(f * 5, 0.04 * a * (o.bright + 0.3), t, 0.003, T * 0.25);
    if (!o.layer) v.burst(t, 0.05 * a, 0.001, 0.02, [['lowpass', 700, -3]]);
  };
  // 梳齿起音层：八音盒钢齿被拨片拨开的那一下。只在起音 40–110 ms 里有，落在 2.5–8 kHz；
  // 几根分音取音高的整数倍里落进 2.6–7 kHz 的那几根（所以和音高同调，不是噪声），再加一下很短的带通拨片声。
  const combPluck = (v, t, f, a, o) => {
    let k = 0;
    for (const m of [6, 8, 11, 15, 20, 27, 36]) {
      const fm = f * m;
      if (fm < 2600 || fm > 7000) continue;
      v.tone(fm, (0.10 / (1 + k * 0.5)) * a * (0.6 + 0.6 * o.bright), t, 0.0006, 0.2 / (1 + k * 0.4));
      if (++k >= 3) break;
    }
    v.burst(t, 0.09 * a, 0.0004, 0.012, [['bandpass', 4800, 1.1]]);
  };
  // —— M2（反应改写音色）——
  // 挂霜 N4：余音缩短到 0.7 倍（v2frost_）；主音另叠一层高八度的轻玻璃（v2frostg_，0.2）。同一个发声，不多占名额
  const ruleBase = ['v2harp', 'block', 'celesta', 'glass', 'bell'];
  for (const name of ruleBase) {
    const base = BUILDERS[name];
    if (!base) continue;
    BUILDERS['v2frost_' + name] = (v, t, f, a, o) => base(v, t, f, a, { ...o, sus: o.sus * 0.7 });
    BUILDERS['v2frostg_' + name] = (v, t, f, a, o) => {
      base(v, t, f, a, { ...o, sus: o.sus * 0.7 });
      BUILDERS.glass(v, t, f * 2, a * 0.2, { ...o, layer: true, sus: o.sus * 0.7 });
    };
    // 倒影 N12：同一音色「做暗」（高次分音压到 0.2，余音 0.9 倍）——引擎没有每音的低通，用亮度近似
    BUILDERS['v2dark_' + name] = (v, t, f, a, o) => base(v, t, f, a, { ...o, bright: o.bright * 0.2, sus: o.sus * 0.9, layer: true });
  }
  // 管钟（节日树）：自由梁的模态比 9:25:49:81:121:169，听到的音高 ≈ 81/2 那一档；
  // 所以分音落在音高的 0.62、1.21、2.0、2.99、4.17 倍，各自衰减，余音长（3–5 秒），起音带一点金属击声
  BUILDERS.v2tubular = (v, t, f, a, o) => {
    const T = clamp(4.2 * (523 / f) ** 0.25, 2.8, 5.5) * o.sus;
    v.tone(f * 2.0, 0.20 * a, t, 0.002, T, { body: true });
    v.tone(f * 2.003, 0.05 * a, t, 0.002, T * 0.9, { body: true });
    v.tone(f * 2.99, 0.13 * a * (0.5 + o.bright), t, 0.0015, T * 0.6);
    v.tone(f * 4.17, 0.07 * a * o.bright, t, 0.001, T * 0.35);
    v.tone(f * 1.21, 0.06 * a, t, 0.003, T * 0.5);
    v.tone(f * 0.617, 0.035 * a, t, 0.004, T * 0.7);
    if (!o.layer) v.burst(t, 0.07 * a, 0.0004, 0.01, [['bandpass', Math.min(f * 6, 7000), 2]]);
  };
  // 玻璃琴长音（极光、映光）：两根差 ±3 音分的正弦，慢起音（0.35 s），保持 v.hold，1.2 s 收；带 0.17 / 0.23 Hz 的慢起伏
  BUILDERS.v2harmonica = (v, t, f, a, o) => {
    const hold = Math.max(0.6, v.hold || 1.5 * o.sus), at = 0.35, rel = 1.2;
    const end = t + at + hold + rel + 0.05;
    const env = v.gain(0), p = env.gain;
    p.setValueAtTime(0, t); p.linearRampToValueAtTime(1, t + at);
    p.setValueAtTime(1, t + at + hold); p.exponentialRampToValueAtTime(0.002, t + at + hold + rel); p.linearRampToValueAtTime(0, end - 0.02);
    env.connect(v.sum);
    const trem = v.gain(0.75); trem.connect(env);
    const lfo = v.osc('sine', Math.round(f) % 2 ? 0.17 : 0.23, t, end), ld = v.gain(0.25); lfo.connect(ld); ld.connect(trem.gain);
    for (const [d, w] of [[-3, 0.5], [3, 0.5]]) {
      if (f >= v.fmax) continue;
      const os = v.osc('sine', f, t, end); os.detune.value = d;
      const g = v.gain(0.16 * a * w); os.connect(g); g.connect(trem);
    }
    if (f * 2 < v.fmax) { const o2 = v.osc('sine', f * 2, t, end), g2 = v.gain(0.012 * a); o2.connect(g2); g2.connect(trem); }
  };
  // —— 刷地手感声（只做反馈，不进曲子）——
  // 草：带通噪声的两三下沙沙；雪：几粒很短的低通「咯吱」；水：两个上滑的小气泡；路 / 台地 / 挖：一下闷的土声
  BUILDERS.v2rustle = (v, t, f, a, o) => {
    for (let k = 0; k < 3; k++) v.burst(t + k * 0.028, a * (0.5 - k * 0.12), 0.006, 0.05, [['bandpass', f * (1 + k * 0.18), 1.4], ['highpass', 1500, -3]]);
  };
  BUILDERS.v2crunch = (v, t, f, a, o) => {
    for (let k = 0; k < 4; k++) v.burst(t + k * 0.017 + (k & 1) * 0.006, a * (0.6 - k * 0.1), 0.0008, 0.012, [['lowpass', f * (1.1 - k * 0.12), 2], ['highpass', 350, -3]]);
  };
  BUILDERS.v2burble = (v, t, f, a, o) => {
    for (let k = 0; k < 2; k++) v.tone(f * (1 + k * 0.33), 0.22 * a, t + k * 0.05, 0.004, 0.09, { body: true, contour: [[0.7, 0], [1.25, 0.06]] });
  };
  BUILDERS.v2scrape = (v, t, f, a, o) => {
    v.burst(t, a * 0.5, 0.004, 0.06, [['lowpass', f, 1], ['highpass', 120, -3]]);
  };
  const combNames = ['v2harp', 'block', 'celesta', 'glass', 'bell', 'v2handbell', 'kalimba',
    ...ruleBase.flatMap((n) => ['v2frost_' + n, 'v2frostg_' + n])];
  for (const name of combNames) {
    const base = BUILDERS[name] || BUILDERS[name.replace(/^v2/, '')];
    if (!base || BUILDERS['v2c_' + name]) continue;
    BUILDERS['v2c_' + name] = (v, t, f, a, o) => { base(v, t, f, a, o); if (!o.layer) combPluck(v, t, f, a, o); };
  }
  // 弦乐拨奏：短
  BUILDERS.v2pizz = (v, t, f, a, o) => {
    const T = 0.32 * o.sus;
    for (let n = 1; n <= 4; n++) v.tone(f * n, (a * 0.34) / n ** 1.4, t, 0.003, T / n ** 0.5, { body: n === 1, contour: [[1.01, 0], [1, 0.02]] });
    if (!o.layer) v.burst(t, 0.12 * a, 0.001, 0.015, [['lowpass', 900, -3]]);
  };
}

/**
 * 指挥层（第八轮 B）：同一音色、余音乘 k 倍的变体（v2s<k×100>_<音色>），第一次用到时注册。音色本体一行不改（W13），
 * 只把 builder 的 o.sus 乘上 k——和挂霜 v2frost_ 同一个做法。k 按 0.01 取整；k ≥ 0.995 或音色不存在时原样返回。
 */
export function susVoice(voice, k) {
  const q = Math.round(k * 100);
  if (!voice || q >= 100 || q <= 0) return voice;
  const name = 'v2s' + q + '_' + voice;
  if (BUILDERS[name]) return name;
  const base = BUILDERS[voice];
  if (!base) return voice;
  BUILDERS[name] = (v, t, f, a, o) => base(v, t, f, a, { ...o, sus: o.sus * (q / 100) });
  return name;
}

/**
 * 长音垫底：管风琴长笛音栓（8' + 4' + 2⅔'，正弦），每个和弦一组振荡器，换和弦时交叉淡变。
 * 常驻、开销固定（4 音 × 3 根 = 12 个振荡器，换和弦的 1.4 秒内最多两组），不占声音引擎的发声数。
 */
export function makePad(ctx, dest) {
  let cur = null;
  const PARTS = [[1, 1, 2], [2, 0.45, -2], [3, 0.12, 0]];
  function bank(chord, t, bass, full, given = null) {
    const out = ctx.createGain(); out.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200; lp.Q.value = 0.3;
    lp.connect(out); out.connect(dest);
    const tones = CH[chord];
    // 第六轮：不再抬八度，垫底整个在旋律下面。根音（或第 3 圈的下行低音，成转位）+ 五音；full 再加三音（CH 第 3 个音，C4 上下）。
    // 归一化按 4 个音算（和以前一样），所以只有根五时整体轻一些。given = 旋律版直接给的 MIDI 音组（setTones）
    const set = given ? given.slice() : [bass != null ? bass : tones[0], tones[1]];
    if (!given && full) set.push(tones[2]);
    const norm = 2.2 / (4 * PARTS.reduce((s, p) => s + p[1], 0));
    const nodes = [out, lp], oscs = [];
    for (const m of set) for (const [h, amp, det] of PARTS) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(m) * h; o.detune.value = det;
      const g = ctx.createGain(); g.gain.value = amp * norm;
      o.connect(g); g.connect(lp); o.start(t);
      oscs.push(o); nodes.push(o, g);
    }
    oscs[0].onended = () => { for (const n of nodes) { try { n.disconnect(); } catch (e) { /* */ } } };
    return { chord, key: chord + ':' + (bass ?? '') + ':' + (full ? 1 : 0), out, oscs };
  }
  function release(b, t, tau, life) {
    b.out.gain.cancelScheduledValues(t);
    b.out.gain.setTargetAtTime(0, t, tau);
    for (const o of b.oscs) { try { o.stop(t + life); } catch (e) { /* 已停 */ } }
  }
  return {
    /** 在音频时刻 t 换到 chord（null = 按 fade 时间常数淡出），gain 为目标电平；bass（可省）= 最低音换成这个 MIDI 音，成转位；full = 加三音 */
    set(chord, gain, t, bass = null, full = false, fade = 0.3) {
      if (!chord) { if (cur) { release(cur, t, fade, Math.max(2.4, fade * 8)); cur = null; } return; }
      const key = chord + ':' + (bass ?? '') + ':' + (full ? 1 : 0);
      if (cur && cur.key === key) { cur.out.gain.setTargetAtTime(gain, t, 0.25); return; }
      if (cur) release(cur, t, 0.2, 1.4);
      cur = bank(chord, t, bass, full);
      cur.out.gain.setValueAtTime(0, t);
      cur.out.gain.setTargetAtTime(gain, t, 0.3);
    },
    /** 旋律版（E-melody §5.3）：按 MIDI 音组换垫底（配方不变）；tones = null 淡出 */
    setTones(tones, gain, t, fade = 0.3) {
      if (!tones || !tones.length) { if (cur) { release(cur, t, fade, Math.max(2.4, fade * 8)); cur = null; } return; }
      const key = 'T:' + tones.join(',');
      if (cur && cur.key === key) { cur.out.gain.setTargetAtTime(gain, t, 0.25); return; }
      if (cur) release(cur, t, 0.2, 1.4);
      cur = bank(key, t, null, false, tones);
      cur.key = key;
      cur.out.gain.setValueAtTime(0, t);
      cur.out.gain.setTargetAtTime(gain, t, 0.3);
    },
    get chord() { return cur ? cur.chord : null; },
  };
}

/**
 * 极光的常驻长音（第六轮 M2，§4）：3 条「玻璃琴」线，每条两根差 ±3 音分的正弦 + 一根很轻的二倍音，各带一个慢起伏（0.17 / 0.23 / 0.2 Hz）。
 * 第 1、2 条按段吸附到和弦∩五声（index.js 给音高）；第 3 条只在第 3 圈出现，音高跟着对答线一个一个走（「答音连成第三条长音」）。
 * 常驻振荡器（像垫底一样），不占发声数：3 × 3 + 3 = 12 个振荡器。只在 result.top = 极光时建，不是时拆掉。
 */
export function makeAurora(ctx, dest) {
  const out = ctx.createGain(); out.gain.value = 1;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200; lp.Q.value = 0.3;
  lp.connect(out); out.connect(dest);
  const nodes = [out, lp], oscs = [];
  const lines = [0.17, 0.23, 0.2].map((rate, li) => {
    const g = ctx.createGain(); g.gain.value = 0;
    const trem = ctx.createGain(); trem.gain.value = 0.8;
    const lfo = ctx.createOscillator(); lfo.frequency.value = rate;
    const ld = ctx.createGain(); ld.gain.value = 0.2;
    lfo.connect(ld); ld.connect(trem.gain); trem.connect(g); g.connect(lp);
    const os = [-3, 3, 0].map((d, k) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 880 * (k === 2 ? 2 : 1); o.detune.value = d;
      const og = ctx.createGain(); og.gain.value = k === 2 ? 0.06 : 0.5;
      o.connect(og); og.connect(trem); nodes.push(o, og); oscs.push(o);
      return { o, k };
    });
    nodes.push(g, trem, lfo, ld); oscs.push(lfo);
    return { g, os, midi: null };
  });
  const t0 = ctx.currentTime;
  for (const o of oscs) o.start(t0);
  let dead = false;
  return {
    /** 第 i 条线在 t 时刻换到 midi（null = 淡出），电平 gain；glide = 滑音时间常数（秒） */
    set(i, midi, gain, t, glide = 0.06) {
      if (dead) return;
      const L = lines[i];
      if (midi == null) { L.g.gain.setTargetAtTime(0, t, 0.4); return; }
      const f = 440 * 2 ** ((midi - 69) / 12);
      for (const { o, k } of L.os) o.frequency.setTargetAtTime(f * (k === 2 ? 2 : 1), t, L.midi == null ? 0.001 : glide);
      L.midi = midi;
      L.g.gain.setTargetAtTime(gain, t, 0.35);
    },
    /** 全部淡出并在 life 秒后停掉、断开 */
    release(t, tau = 0.5, life = 4) {
      if (dead) return; dead = true;
      out.gain.setTargetAtTime(0, t, tau);
      for (const o of oscs) { try { o.stop(t + life); } catch (e) { /* */ } }
      oscs[0].onended = () => { for (const n of nodes) { try { n.disconnect(); } catch (e) { /* */ } } };
    },
    get dead() { return dead; },
  };
}

// —— 平安夜（S-p1 §三 B，E-p2）：教堂钟、雪橇铃、管风琴。全合成，独立的 v2eve_ 音色（奇观层，不并进以后的音色融合）——
/** 注册平安夜的三个音色（registerVoices 之后调；重复调无害） */
export function registerEveVoices() {
  if (BUILDERS.v2eve_bell) return;
  // 教堂钟：圆钟的分音（hum 0.5、prime 1、tierce 1.2、quint 1.5、nominal 2、2.5、3、4.2 倍），各自衰减，hum 最长（约 4 秒）；
  // 起音一下 2.4 kHz 的金属击声。f = prime（听到的音高）
  BUILDERS.v2eve_bell = (v, t, f, a, o) => {
    const T = clamp(4.2 * (130 / f) ** 0.15, 3.2, 5) * o.sus;
    const P = [[0.5, 0.20, 1.15], [1, 0.26, 1.0], [1.2, 0.10, 0.7], [1.5, 0.07, 0.55], [2, 0.16, 0.6], [2.5, 0.05, 0.35], [3, 0.05, 0.28], [4.2, 0.03 * (0.4 + o.bright), 0.16]];
    for (const [r, w, d] of P) v.tone(f * r, w * a, t, 0.002, T * d, { body: r === 1, detune: r === 2 ? 2 : 0 });
    v.tone(f * 1.003, 0.06 * a, t, 0.003, T * 0.9);   // 和 prime 慢拍，钟声的「嗡」
    if (!o.layer) v.burst(t, 0.06 * a, 0.0004, 0.03, [['bandpass', 2400, 1.4]]);
  };
  // 雪橇铃：一下 = 2–3 片小铃错开 8–15 ms；每片 = 6–9 kHz 带通噪声短脉冲 + 三根不协和金属分音（1、2.76、5.4 倍，0.12–0.3 秒）。
  // 顺带给全曲补一点 2.5 kHz 以上的「空气」（第八轮：高频只有约 1%），力度本来就很轻
  BUILDERS.v2eve_sleigh = (v, t, f, a, o) => {
    const seed = (Math.round(f * 7) % 97) / 97;
    const n = seed < 0.5 ? 2 : 3;
    for (let k = 0; k < n; k++) {
      const tk = t + k * (0.008 + 0.0035 * ((seed * 5 + k) % 2)), fk = f * (1 + 0.013 * (k - 1)), ak = a * (1 - 0.18 * k);
      v.tone(fk, 0.10 * ak, tk, 0.0006, 0.22 * o.sus);
      v.tone(fk * 2.76, 0.26 * ak, tk, 0.0005, 0.16 * o.sus, { noTilt: true });
      v.tone(fk * 5.4, 0.18 * ak, tk, 0.0004, 0.10 * o.sus, { noTilt: true });
      v.burst(tk, 0.9 * ak, 0.0004, 0.06 * o.sus, [['bandpass', 7500, 1.6], ['highpass', 5800, 0.7]]);
    }
  };
  // 管风琴长音（第 3 圈对答线）：8' / 4' / 2⅔' 三根正弦，8' 带一根 +6 音分的合唱；起音 0.12 秒，保持 v.hold，0.45 秒收
  BUILDERS.v2eve_organ = (v, t, f, a, o) => {
    const hold = Math.max(0.35, v.hold || 0.6 * o.sus), at = 0.12, rel = 0.45;
    const end = t + at + hold + rel + 0.05;
    const env = v.gain(0), p = env.gain;
    p.setValueAtTime(0, t); p.linearRampToValueAtTime(1, t + at);
    p.setValueAtTime(1, t + at + hold); p.exponentialRampToValueAtTime(0.002, t + at + hold + rel); p.linearRampToValueAtTime(0, end - 0.02);
    env.connect(v.sum);
    for (const [h, w, d] of [[1, 0.2, 0], [1, 0.1, 6], [2, 0.11, -2], [3, 0.05, 0]]) {
      if (f * h >= v.fmax) continue;
      const os = v.osc('sine', f * h, t, end); os.detune.value = d;
      const g = v.gain(w * a); os.connect(g); g.connect(env);
    }
  };
}

/**
 * 平安夜的管风琴垫底（代替 makePad，接口相同）：8' / 4' / 2⅔'，8' 每音再加一根 +7 音分的合唱；起音约 0.15 秒（时间常数 0.05），
 * 换和弦 0.25 秒交叉。比平常的长笛音栓亮（4' 更足、低通 3.2 kHz），听起来是「换了管风琴」。常驻振荡器，不占发声数：4 音 × 4 = 16 个。
 */
export function makeOrgan(ctx, dest) {
  let cur = null;
  const PARTS = [[1, 1, 0], [1, 0.45, 7], [2, 0.7, -2], [3, 0.28, 0]];
  function bank(chord, t, bass, full, given = null) {
    const out = ctx.createGain(); out.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200; lp.Q.value = 0.3;
    lp.connect(out); out.connect(dest);
    const tones = CH[chord];
    const set = given ? given.slice() : [bass != null ? bass : tones[0], tones[1]];
    if (!given && full) set.push(tones[2]);
    const norm = 2.2 / (4 * PARTS.reduce((s, p) => s + p[1], 0));
    const nodes = [out, lp], oscs = [];
    for (const m of set) for (const [h, amp, det] of PARTS) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(m) * h; o.detune.value = det;
      const g = ctx.createGain(); g.gain.value = amp * norm;
      o.connect(g); g.connect(lp); o.start(t);
      oscs.push(o); nodes.push(o, g);
    }
    oscs[0].onended = () => { for (const n of nodes) { try { n.disconnect(); } catch (e) { /* */ } } };
    return { chord, key: chord + ':' + (bass ?? '') + ':' + (full ? 1 : 0), out, oscs };
  }
  function release(b, t, tau, life) {
    b.out.gain.cancelScheduledValues(t);
    b.out.gain.setTargetAtTime(0, t, tau);
    for (const o of b.oscs) { try { o.stop(t + life); } catch (e) { /* 已停 */ } }
  }
  return {
    set(chord, gain, t, bass = null, full = false, fade = 0.3) {
      if (!chord) { if (cur) { release(cur, t, fade, Math.max(2.4, fade * 8)); cur = null; } return; }
      const key = chord + ':' + (bass ?? '') + ':' + (full ? 1 : 0);
      if (cur && cur.key === key) { cur.out.gain.setTargetAtTime(gain, t, 0.25); return; }
      if (cur) release(cur, t, 0.12, 1.2);
      cur = bank(chord, t, bass, full);
      cur.out.gain.setValueAtTime(0, t);
      cur.out.gain.setTargetAtTime(gain, t, 0.05);
    },
    /** 旋律版：按 MIDI 音组换管风琴垫底（配方不变）；tones = null 淡出 */
    setTones(tones, gain, t, fade = 0.3) {
      if (!tones || !tones.length) { if (cur) { release(cur, t, fade, Math.max(2.4, fade * 8)); cur = null; } return; }
      const key = 'T:' + tones.join(',');
      if (cur && cur.key === key) { cur.out.gain.setTargetAtTime(gain, t, 0.25); return; }
      if (cur) release(cur, t, 0.12, 1.2);
      cur = bank(key, t, null, false, tones);
      cur.key = key;
      cur.out.gain.setValueAtTime(0, t);
      cur.out.gain.setTargetAtTime(gain, t, 0.05);
    },
    get chord() { return cur ? cur.chord : null; },
  };
}

// —— 音色融合（E-fusion-spec，Fable 方案；FUSION 四个开关默认全关）——
/** ② 借色：自己的音色 (1−m) + 领唱的音色 m（同一个音高、同一个发声；领唱那层不出噪声起音，余音再乘 ks）。第一次用到时注册 */
export function borrowVoice(own, lead, m, ks) {
  if (!own || !lead || own === lead || !BUILDERS[own] || !BUILDERS[lead]) return own;
  const q = Math.round(m * 100), k = Math.round(ks * 100);
  const name = 'v2b' + q + 'k' + k + '_' + own + '__' + lead;
  if (BUILDERS[name]) return name;
  const A = BUILDERS[own], B = BUILDERS[lead];
  BUILDERS[name] = (v, t, f, a, o) => { A(v, t, f, a * (1 - q / 100), o); B(v, t, f, a * (q / 100), { ...o, layer: true, sus: o.sus * (k / 100) }); };
  return name;
}
/** ③ 同音共振：同一音色做暗（高次分音 0.2）、不出噪声起音、0.12 秒慢起（像被带着响起来，不是又拨了一下） */
export function symVoice(voice) {
  const base = BUILDERS[voice];
  if (!base) return voice;
  const name = 'v2sym_' + voice;
  if (BUILDERS[name]) return name;
  BUILDERS[name] = (v, t, f, a, o) => {
    const g = v.gain(0);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.12);
    g.connect(v.out);
    const keep = v.sum; v.sum = g;
    base(v, t, f, a, { ...o, layer: true, bright: o.bright * 0.2 });
    v.sum = keep;
  };
  return name;
}
/** ①b 箱体敲击（可选）：起音时一下很短的低通噪声，去激箱体的共鸣峰。同一个发声 */
export function knockVoice(voice, k) {
  const base = BUILDERS[voice];
  const q = Math.round(k * 100);
  if (!base || q <= 0) return voice;
  const name = 'v2k' + q + '_' + voice;
  if (BUILDERS[name]) return name;
  BUILDERS[name] = (v, t, f, a, o) => { base(v, t, f, a, o); if (!o.layer) v.burst(t, 0.3 * (q / 100) * a, 0.0006, 0.018, [['lowpass', 1400, -3], ['highpass', 250, -3]]); };
  return name;
}
/**
 * ① 共用音箱：一串 peaking 滤波器（= 几个箱体共鸣峰）+ 一个低架，立体声，常驻，开销固定。
 * 进：经它的那些发声；出：接到引擎总线入口。set(style, amount) 0.3 秒平滑换款。
 */
export const BODY_STYLES = {
  //         低架 [Hz, dB]      共鸣峰 [Hz, Q, dB] ×3                                        补偿 dB
  walnut:  { shelf: [180, -3.2], peaks: [[392, 3.5, 4.0], [880, 4.5, 3.2], [2349, 3.0, 4.0]], trim: -2.2, res: [[392, 14], [587, 16], [880, 18]] },
  ebony:   { shelf: [200, -3.9], peaks: [[440, 5.0, 3.2], [1047, 6.0, 4.0], [2794, 4.0, 4.5]], trim: -1.6, res: [[440, 18], [659, 20], [1047, 22]] },
  peacock: { shelf: [160, -2.6], peaks: [[330, 3.0, 3.2], [784, 4.0, 3.2], [3136, 2.5, 5.2]], trim: -1.8, res: [[330, 11], [523, 13], [784, 15]] },
};
export function makeBody(ctx, dest) {
  const input = ctx.createGain(), out = ctx.createGain();
  const shelf = ctx.createBiquadFilter(); shelf.type = 'lowshelf';
  const pk = [0, 1, 2].map(() => { const b = ctx.createBiquadFilter(); b.type = 'peaking'; return b; });
  input.connect(shelf); shelf.connect(pk[0]); pk[0].connect(pk[1]); pk[1].connect(pk[2]); pk[2].connect(out); out.connect(dest);
  // 并联的箱体共鸣（带通，Q 高一些 → 起音后 40–80 ms 的一小段木头余振）；频率取五声音阶里的音，响起来不撞
  const resIn = ctx.createGain(); resIn.gain.value = 0; input.connect(resIn);
  const rs = [0, 1, 2].map(() => { const b = ctx.createBiquadFilter(); b.type = 'bandpass'; resIn.connect(b); b.connect(out); return b; });
  let cur = null;
  const api = {
    input,
    set(style, amount = 1, t = 0, tau = 0.1, res = 0) {
      const S = BODY_STYLES[style] || BODY_STYLES.walnut;
      const first = cur == null;
      const put = (p, v) => { if (first) p.value = v; else p.setTargetAtTime(v, t, tau); };
      put(shelf.frequency, S.shelf[0]); put(shelf.gain, S.shelf[1] * amount);
      S.peaks.forEach(([f, Q, g], i) => { put(pk[i].frequency, f); put(pk[i].Q, Q); put(pk[i].gain, g * amount); });
      put(out.gain, 10 ** ((S.trim * amount) / 20));
      S.res.forEach(([f, Q], i) => { put(rs[i].frequency, f); put(rs[i].Q, Q); });
      put(resIn.gain, res);
      cur = { style, amount };
    },
    get state() { return cur; },
    dispose() { for (const n of [input, shelf, ...pk, out, resIn, ...rs]) { try { n.disconnect(); } catch (e) { /* */ } } },
  };
  return api;
}

// —— 上线前扩展（X-A §5 / X-B §四，E-p3）：小桥木声、踏石、小鸟「啾」、放下时的落地声。只进 C6 以上或无音高 ——
/** 注册扩展的几个音色（registerVoices 之后调；重复调无害） */
export function registerXVoices() {
  if (BUILDERS.v2x_knock) return;
  // 小桥：一声干的空心木（无音高，约 60 ms）：两个共振带通的噪声短脉冲（620 / 1350 Hz）+ 一下 230 Hz 往下掉的闷头。f 不用（只当种子）
  BUILDERS.v2x_knock = (v, t, f, a, o) => {
    v.burst(t, 0.55 * a, 0.0006, 0.045 * o.sus, [['bandpass', 620, 6]]);
    v.burst(t, 0.32 * a, 0.0005, 0.03 * o.sus, [['bandpass', 1350, 7]]);
    v.tone(230, 0.22 * a, t, 0.001, 0.05 * o.sus, { contour: [[1.15, 0], [1, 0.015]] });
  };
  // 冻上的桥：同一下更闷、更短（共振往下、低通），外加一丝很轻的雪沙沙
  BUILDERS.v2x_knockf = (v, t, f, a, o) => {
    v.burst(t, 0.5 * a, 0.0008, 0.03 * o.sus, [['bandpass', 480, 5], ['lowpass', 900, 0.7]]);
    v.burst(t, 0.2 * a, 0.0006, 0.02 * o.sus, [['bandpass', 950, 6]]);
    v.tone(190, 0.2 * a, t, 0.001, 0.035 * o.sus, { contour: [[1.1, 0], [1, 0.012]] });
    v.burst(t + 0.004, 0.06 * a, 0.002, 0.04 * o.sus, [['highpass', 3500, 0.7]]);
  };
  // 踏石：很轻的石块「嗒」（2.8 kHz 一带的短脉冲 + 一下很短的正弦），f 只微调亮度
  BUILDERS.v2x_click = (v, t, f, a, o) => {
    v.burst(t, 0.5 * a, 0.0003, 0.014 * o.sus, [['bandpass', 2600 + (f % 7) * 40, 3]]);
    v.tone(1900, 0.12 * a, t, 0.0005, 0.02 * o.sus, { noTilt: true });
  };
  // 小鸟「啾」：C7 附近（2–4 kHz）一个 50–70 ms 的短滑音，起音处从低约 3 个半音往上滑，带一点点噪声
  BUILDERS.v2x_chirp = (v, t, f, a, o) => {
    v.tone(f, 0.34 * a, t, 0.003, 0.065 * o.sus, { noTilt: true, contour: [[0.84, 0], [1.03, 0.022], [1, 0.05]] });
    v.tone(f * 2, 0.05 * a, t, 0.003, 0.03 * o.sus, { noTilt: true, contour: [[0.84, 0], [1.03, 0.022], [1, 0.05]] });
    v.burst(t, 0.05 * a, 0.0005, 0.012, [['bandpass', f * 1.5, 4]]);
  };
  // 放下时的落地声（placeFeel，不进曲子）：雪「噗」= 低通噪声 40 ms
  BUILDERS.v2x_puff = (v, t, f, a, o) => {
    v.burst(t, 0.5 * a, 0.004, 0.04, [['lowpass', 700, 0.7], ['highpass', 90, -3]]);
  };
}

// —— 声音重做（2026-12-08，docs/声音重做方案.html，用户选定候选 C「折中」）：一把钢梳 ——
// 旋律版里所有带音高的音都是同一把梳子上的齿（v2comb），走梳子自己的总线（音板 EQ、合成脉冲响应的卷积混响、调速风扇底噪、限幅 + 软削波）。
// 一根齿 = 悬臂梁：
//   基频（每个音高两根齿，各偏 ±DETUNE 音分；同音重复时轮流拨，两根都在响时有很慢的拍）；
//   第二振型 6.27 倍、第三振型 17.55 倍（非谐、衰减快：「叮」的金属屑；拨得轻就少）；一点 2 倍（音板给的八度，低音齿多留，手机上靠它听出音高）；
//   拨片：约 6 ms 的 4.3 kHz 带通噪声 + 2 ms 的 6 kHz 以上「嗒」；余音 T60 = T0 ×（C5 ÷ f）^Texp，高音短、低音长；
//   制音簧：同一根齿还在响又被拨 → 先 12 ms 按住，再带一下很轻的窄带「吱」（总线的 strike() 负责）。
// 无音高的机械声（小桥、踏石、棘轮）、小鸟、教堂钟、雪橇铃不走梳子；管风琴垫底、极光长音在旋律版里不再用。
export const COMB_VOICE = 'v2comb';
export const COMB_LO = 55, COMB_HI = 100;   // 整把梳子 G3–E7（MIDI）
export const COMB = Object.freeze({
  T0: 2.4, Texp: 0.58, Tmin: 0.9, Tmax: 4.0,
  detune: 2.0, twin: 0.16, halo: 0.025,
  h2: 0.065, h2low: 0.10, h3low: 0.025,
  m2: 0.38, m2T: 0.40, m3: 0.07, m3T: 0.08,
  pluck: 0.19, tick: 0.09, zizz: 0.04,
  width: 0.30,
  eq: { hp: 160, low: [240, -2.5], peaks: [[500, 1.3, 0.8], [1600, 1.0, 2.8], [3600, 0.9, 4.5]], high: [7500, 3.2] },
  rt60: 2.3, pre: 0.018, wet: 0.24, revHp: 380, revLp: 8500, revDamp: 0.36,
  noise: 0.0009, out: 2.45,
});
/** 手机档（同时 ≤ 20 个发声）：伴奏 / 伴唱 / 装饰的齿余音再短一截，旋律稍短；混响不变（尾巴交给空间，不交给齿） */
export const COMB_MOBILE_SUS = Object.freeze({ mel: 0.8, other: 0.5 });
const C5F = 523.25;
// 这一下拨的是哪一根齿、是不是「还在响又被拨」：strike() 在调引擎之前写好（builder 同步执行）
let combTooth = 0, combZizz = false;
/** 一个音的余音（秒，−60 dB） */
export const combT60 = (f, sus = 1) => clamp(COMB.T0 * (C5F / f) ** COMB.Texp, COMB.Tmin, COMB.Tmax) * sus;
/** MIDI 夹进梳子的音域（G3–E7），按八度挪 */
export function combMidi(m) { let x = Math.round(m); while (x < COMB_LO) x += 12; while (x > COMB_HI) x -= 12; return x; }

export function registerComb() {
  if (BUILDERS[COMB_VOICE]) return;
  const P = COMB;
  BUILDERS[COMB_VOICE] = (v, t, f, a, o) => {
    const T = combT60(f, o.sus);
    const cents = (combTooth ? 1 : -1) * P.detune;
    const fd = f * 2 ** (cents / 1200), ft = f * 2 ** (-cents / 1200);
    const low = clamp((C5F - f) / 330, 0, 1);       // 低音齿（底下焊铅块）：1 = G3 一带，0 = C5 以上
    const b = o.bright;                              // 0.55 … 1：拨得轻，金属泛音就少
    const short = clamp(o.sus, 0.3, 1);              // 制音的短音：泛音也跟着短
    v.tone(fd, 0.34 * a, t, 0.0012, T, { body: true, noTilt: true });
    if (P.twin > 0 && !o.layer) v.tone(ft, 0.34 * a * P.twin, t, 0.05, T * 0.9, { noTilt: true });   // 另一根同音齿被带着响（慢起）
    v.tone(fd * 2, a * (P.h2 + P.h2low * low), t, 0.0015, T * 0.42, { noTilt: true });
    if (low > 0.3) v.tone(fd * 3, a * P.h3low * low, t, 0.0015, T * 0.28, { noTilt: true });
    v.tone(fd * 6.27, a * P.m2 * b * (1 - 0.4 * low), t, 0.0008, clamp(P.m2T * (C5F / f) ** 0.4, 0.07, 0.6) * short, { noTilt: true });
    v.tone(fd * 17.55, a * P.m3 * b, t, 0.0006, P.m3T * short, { noTilt: true });
    if (P.halo > 0 && f > 380 && !o.layer) v.tone(f * 2.002, a * P.halo, t, 0.09, T * 1.15, { noTilt: true });   // 高八度光晕：慢起、比基频留得久一点
    if (!o.layer) {
      v.burst(t, P.pluck * a, 0.0004, 0.006, [['bandpass', 4300, 0.9]]);
      v.burst(t, P.tick * a, 0.0003, 0.0022, [['highpass', 6200, 0.7]]);
      if (combZizz && P.zizz > 0) v.burst(t, P.zizz * a, 0.001, 0.014, [['bandpass', clamp(f * 4, 1800, 5200), 7]]);
    }
  };
}

// 确定性噪声（渲染可复现）
function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2147483648 - 1; }; }
/** 合成的混响脉冲响应：立体声不相关噪声 × 指数衰减，高频衰减更快（低通截止随时间往下走），前 6 ms 渐入，400 Hz 以下不进；每声道能量归一 */
function combIR(ctx, { rt60, lp, hp, damp }) {
  const sr = ctx.sampleRate, n = Math.round(sr * Math.min(6, rt60 * 1.25 + 0.1));
  const buf = ctx.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c), rnd = lcg(c ? 0x51ed270b : 0x2545f491);
    let y = 0, h = 0, e = 0;
    const ah = 1 - Math.exp((-2 * Math.PI * hp) / sr);
    for (let i = 0; i < n; i++) {
      const tt = i / sr;
      const fc = lp * (damp + (1 - damp) * Math.exp(-tt / (rt60 * 0.35)));
      const al = 1 - Math.exp((-2 * Math.PI * fc) / sr);
      const x = rnd() * Math.exp((-6.908 * tt) / rt60) * Math.min(1, tt / 0.006);
      y += al * (x - y);
      h += ah * (y - h);
      d[i] = y - h;
      e += d[i] * d[i];
    }
    const k = 1 / Math.sqrt(e || 1);
    for (let i = 0; i < n; i++) d[i] *= k;
  }
  return buf;
}
function combClip(top = 0.86, knee = 0.6) {
  const n = 4097, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = ((i / (n - 1)) * 2 - 1) * 2, m = Math.abs(s);   // 前级 ×0.5，曲线覆盖 ±2；输出不过 0.86（约 −1.3 dBFS，给不走梳子的那几样和样点间峰值留余量）
    c[i] = Math.sign(s) * (m <= knee ? m : knee + (top - knee) * Math.tanh((m - knee) / (top - knee)));
  }
  return c;
}

/**
 * 梳子的总线：input →（高通 + 低架 + 3 个音板峰 + 高架）→ 干声 + 卷积混响 → 限幅 → 软削波（不过约 −1 dBFS）→ dest。
 *   input.gain = 件多时的电平补偿（index.js applyPending）；
 *   strike(trigger, ev, sus)：选齿（同音两根轮流）、制音簧、按音高排声像（低音在左、高音在右），再调引擎发声（ev.dest = 总线入口）；
 *   governor(on, t)：调速风扇的底噪（约 −62 dBFS，只在唱的时候有）。
 */
export function makeCombBus(ctx, dest) {
  const P = COMB;
  const nodes = [];
  const mk = (n) => { nodes.push(n); return n; };
  const input = mk(ctx.createGain()); input.gain.value = 1;
  const hp = mk(ctx.createBiquadFilter()); hp.type = 'highpass'; hp.frequency.value = P.eq.hp; hp.Q.value = 0.7;
  const ls = mk(ctx.createBiquadFilter()); ls.type = 'lowshelf'; ls.frequency.value = P.eq.low[0]; ls.gain.value = P.eq.low[1];
  const pk = P.eq.peaks.map(([f, Q, g]) => { const b = mk(ctx.createBiquadFilter()); b.type = 'peaking'; b.frequency.value = f; b.Q.value = Q; b.gain.value = g; return b; });
  const hs = mk(ctx.createBiquadFilter()); hs.type = 'highshelf'; hs.frequency.value = P.eq.high[0]; hs.gain.value = P.eq.high[1];
  input.connect(hp); hp.connect(ls); ls.connect(pk[0]); pk[0].connect(pk[1]); pk[1].connect(pk[2]); pk[2].connect(hs);
  const sum = mk(ctx.createGain()); sum.gain.value = 1;
  hs.connect(sum);
  const send = mk(ctx.createGain()); send.gain.value = P.wet;
  const pre = mk(ctx.createDelay(0.1)); pre.delayTime.value = P.pre;
  const conv = mk(ctx.createConvolver()); conv.normalize = false; conv.buffer = combIR(ctx, { rt60: P.rt60, lp: P.revLp, hp: P.revHp, damp: P.revDamp });
  hs.connect(send); send.connect(pre); pre.connect(conv); conv.connect(sum);
  // 限幅：阈值高、只兜峰值；之后 outGain 校到目标响度（约 −15 LUFS），软削波保证真峰值不过约 −1 dBTP
  const comp = mk(ctx.createDynamicsCompressor());
  comp.threshold.value = -9; comp.knee.value = 5; comp.ratio.value = 10; comp.attack.value = 0.002; comp.release.value = 0.18;
  const outGain = mk(ctx.createGain()); outGain.gain.value = P.out;
  const half = mk(ctx.createGain()); half.gain.value = 0.5;
  const shaper = mk(ctx.createWaveShaper()); shaper.curve = combClip(); shaper.oversample = 'none';
  sum.connect(comp); comp.connect(outGain); outGain.connect(half); half.connect(shaper); shaper.connect(dest);

  // 调速风扇：很轻的带通噪声，23 Hz 的一点起伏；只在唱的时候有（源一直在转，增益 0 = 不出声）
  let gov = null, govSrc = null, govLfo = null;
  if (P.noise > 0) {
    const n = Math.round(ctx.sampleRate * 2), nb = ctx.createBuffer(1, n, ctx.sampleRate), d = nb.getChannelData(0), rnd = lcg(0x1234567);
    for (let i = 0; i < n; i++) d[i] = rnd();
    govSrc = mk(ctx.createBufferSource()); govSrc.buffer = nb; govSrc.loop = true;
    const bp = mk(ctx.createBiquadFilter()); bp.type = 'bandpass'; bp.frequency.value = 2100; bp.Q.value = 0.6;
    const h2 = mk(ctx.createBiquadFilter()); h2.type = 'highpass'; h2.frequency.value = 700;
    const am = mk(ctx.createGain()); am.gain.value = 0.8;
    govLfo = mk(ctx.createOscillator()); govLfo.frequency.value = 23; const ld = mk(ctx.createGain()); ld.gain.value = 0.2;
    const g = mk(ctx.createGain()); g.gain.value = 0;
    govSrc.connect(bp); bp.connect(h2); h2.connect(am); govLfo.connect(ld); ld.connect(am.gain); am.connect(g); g.connect(sum);
    govSrc.start(0); govLfo.start(0);
    gov = g;
  }

  const teeth = new Map();   // midi → [{ t, ring, v }, { t, ring, v }]
  const log = { strikes: 0, alt: 0, damped: 0, lo: 127, hi: 0 };
  return {
    input, comp, log,
    governor(on, t, tau = 0.25) { if (gov) gov.gain.setTargetAtTime(on ? P.noise : 0, Math.max(t, ctx.currentTime), tau); },
    /** ev = 引擎的发声事件（voice = v2comb 或它的余音变体）；sus = 这个音的余音倍数（估它还在不在响） */
    strike(trigger, ev, sus = 1) {
      const midi = Math.round(69 + 12 * Math.log2(ev.freq / 440));
      let pair = teeth.get(midi);
      if (!pair) { pair = [{ t: -1e9, ring: 0, v: null }, { t: -1e9, ring: 0, v: null }]; teeth.set(midi, pair); }
      const t = ev.when;
      const k = pair[0].t <= pair[1].t ? 0 : 1, prev = pair[k];
      let zizz = false;
      const age = t - prev.t;
      if (prev.v && age > 0.03 && age < prev.ring) {
        // 这根齿还在响：制音簧先按住（12 ms），再拨
        try { if (!prev.v.disposed && (prev.v.stolenAt ?? prev.v.end) > t) { prev.v.steal(Math.max(ctx.currentTime, t - 0.004), 0.012); prev.v.stolenAt = t; } } catch (e) { /* */ }
        zizz = age < prev.ring * 0.5;
        log.damped++;
      }
      if (pair[1 - k].t > -1e8 && t - pair[1 - k].t < pair[1 - k].ring) log.alt++;
      combTooth = k; combZizz = zizz;
      const pan = clamp(((midi - 74) / 26) * P.width + (ev.pan || 0) * 0.25, -0.9, 0.9);
      let v = null;
      try { v = trigger({ ...ev, pan, dest: input }); } finally { combZizz = false; }
      pair[k] = { t, ring: combT60(ev.freq, sus) * 0.55, v };
      log.strikes++; if (midi < log.lo) log.lo = midi; if (midi > log.hi) log.hi = midi;
      return v;
    },
    dispose() { try { govSrc && govSrc.stop(); govLfo && govLfo.stop(); } catch (e) { /* */ } for (const n of nodes) { try { n.disconnect(); } catch (e) { /* */ } } },
  };
}
