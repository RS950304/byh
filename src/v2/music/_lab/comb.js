// 【试验】声音重做 · 一把梳子的音色 + 它自己的总线（音板 EQ、空间、底噪、限幅）。只给 _lab 用，正式代码不引用。
// 三个候选共用同一套编曲（_lab/melody.js），只在这里的参数上不同：A 偏真实梳齿 / B 偏空灵 / C 折中。
//
// 音色（lab_comb）：一根钢齿 = 悬臂梁
//   基频（每个音高有两根齿，各偏 ±detune 音分；同音重复时轮流拨，两根都在响就有很慢的拍）
//   第二振型 6.27 倍、第三振型 17.55 倍（非谐，衰减快：「叮」的金属屑）
//   一点 2 倍（音板给的八度；低音齿多留一些，手机上靠它听出音高）
//   拨片：1–2 ms 的 3–6 kHz 噪声 + 更短的一下「嗒」
//   余音：高音齿短、低音齿长（T60 = T0 × (C5 / f)^Texp）
//   制音簧：同一根齿还在响又被拨 → 先 12 ms 按住，再带一下很轻的「吱」
import { BUILDERS } from '../../../audio/voices.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const C5 = 523.25;

export const PROFILES = {
  // 偏真实：干、近、亮。小房间短混响，几乎单点声源，拨片和制音簧都听得见，有调速风扇底噪
  A: {
    key: 'A', name: '偏真实梳齿',
    T0: 1.9, Texp: 0.62, Tmin: 0.75, Tmax: 3.4,
    detune: 1.6, twin: 0, halo: 0,
    h2: 0.055, h2low: 0.10, h3low: 0.03,
    m2: 0.50, m2T: 0.36, m3: 0.11, m3T: 0.07,
    pluck: 0.30, tick: 0.16, zizz: 0.07,
    width: 0.12,
    eq: { hp: 170, low: [240, -3], peaks: [[520, 1.4, 1.0], [1500, 1.0, 3.0], [3400, 1.0, 5.0]], high: [7000, 3.0] },
    rt60: 1.0, pre: 0.008, wet: 0.10, revHp: 350, revLp: 7500, revDamp: 0.45,
    noise: 0.0019, out: 2.6,
  },
  // 偏空灵：远、长、宽。长而亮的混响，齿按音高左右排开，双齿共鸣 + 高八度光晕，拨片收得很轻，没有机械声
  B: {
    key: 'B', name: '偏空灵',
    T0: 2.9, Texp: 0.55, Tmin: 1.1, Tmax: 4.6,
    detune: 2.6, twin: 0.30, halo: 0.07,
    h2: 0.075, h2low: 0.09, h3low: 0.02,
    m2: 0.27, m2T: 0.45, m3: 0.04, m3T: 0.09,
    pluck: 0.10, tick: 0.04, zizz: 0,
    width: 0.50,
    eq: { hp: 150, low: [240, -2], peaks: [[480, 1.2, 0.5], [1700, 0.9, 2.5], [3800, 0.8, 4.0]], high: [8000, 3.5] },
    rt60: 3.4, pre: 0.028, wet: 0.42, revHp: 420, revLp: 9500, revDamp: 0.30,
    noise: 0, out: 2.3,
  },
  // 折中：齿的质感留着（第二振型、拨片、制音簧都在，但轻一档），余音和空间往空灵靠
  C: {
    key: 'C', name: '折中',
    T0: 2.4, Texp: 0.58, Tmin: 0.9, Tmax: 4.0,
    detune: 2.0, twin: 0.16, halo: 0.025,
    h2: 0.065, h2low: 0.10, h3low: 0.025,
    m2: 0.38, m2T: 0.40, m3: 0.07, m3T: 0.08,
    pluck: 0.19, tick: 0.09, zizz: 0.04,
    width: 0.30,
    eq: { hp: 160, low: [240, -2.5], peaks: [[500, 1.3, 0.8], [1600, 1.0, 2.8], [3600, 0.9, 4.5]], high: [7500, 3.2] },
    rt60: 2.3, pre: 0.018, wet: 0.24, revHp: 380, revLp: 8500, revDamp: 0.36,
    noise: 0.0009, out: 2.45,
  },
};
let P = PROFILES.C;
export function setProfile(k) { if (PROFILES[k]) P = PROFILES[k]; return P; }
export const profile = () => P;

// 拨的是这个音高的哪一根齿（0 / 1）、是不是「还在响又被拨」——由总线的 strike() 在调 builder 之前写好（builder 是同步执行的）
let curTooth = 0, curZizz = false;

/** 一个音的余音（秒，-60 dB） */
export const combT60 = (f, sus = 1) => clamp(P.T0 * (C5 / f) ** P.Texp, P.Tmin, P.Tmax) * sus;

export function registerCombVoice() {
  BUILDERS.lab_comb = (v, t, f, a, o) => {
    const T = combT60(f, o.sus);
    const cents = (curTooth ? 1 : -1) * P.detune;
    const fd = f * 2 ** (cents / 1200), ft = f * 2 ** (-cents / 1200);
    const low = clamp((C5 - f) / 330, 0, 1);       // 低音齿（底下焊铅块）：1 = G3 以下，0 = C5 以上
    const b = o.bright;                             // 0.55 … 1：拨得轻，金属泛音就少
    const short = clamp(o.sus, 0.3, 1);             // 制音的短音：泛音也跟着短
    v.tone(fd, 0.34 * a, t, 0.0012, T, { body: true, noTilt: true });
    if (P.twin > 0 && !o.layer) v.tone(ft, 0.34 * a * P.twin, t, 0.05, T * 0.9, { noTilt: true });      // 另一根同音齿被带着响（慢起）
    v.tone(fd * 2, a * (P.h2 + P.h2low * low), t, 0.0015, T * 0.42, { noTilt: true });
    if (low > 0.3) v.tone(fd * 3, a * P.h3low * low, t, 0.0015, T * 0.28, { noTilt: true });
    v.tone(fd * 6.27, a * P.m2 * b * (1 - 0.4 * low), t, 0.0008, clamp(P.m2T * (C5 / f) ** 0.4, 0.07, 0.6) * short, { noTilt: true });
    v.tone(fd * 17.55, a * P.m3 * b, t, 0.0006, P.m3T * short, { noTilt: true });
    if (P.halo > 0 && f > 380 && !o.layer) v.tone(f * 2.002, a * P.halo, t, 0.09, T * 1.15, { noTilt: true });   // 高八度光晕：慢起、比基频留得久一点
    if (!o.layer) {
      v.burst(t, P.pluck * a, 0.0004, 0.006, [['bandpass', 4300, 0.9]]);
      v.burst(t, P.tick * a, 0.0003, 0.0022, [['highpass', 6200, 0.7]]);
      if (curZizz && P.zizz > 0) v.burst(t, P.zizz * a, 0.001, 0.014, [['bandpass', clamp(f * 4, 1800, 5200), 7]]);
    }
  };
}

// —— 确定性噪声（渲染可复现）——
function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2147483648 - 1; }; }

/** 合成的混响脉冲响应：立体声不相关的噪声 × 指数衰减，高频衰减更快（低通截止随时间往下走），前 6 ms 渐入；每声道能量归一 */
function makeIR(ctx, { rt60, lp, hp, damp }) {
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

function clipCurve(top = 0.89, knee = 0.6) {
  const n = 4097, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = ((i / (n - 1)) * 2 - 1) * 2, m = Math.abs(s);   // 前级 ×0.5，曲线覆盖 ±2
    c[i] = Math.sign(s) * (m <= knee ? m : knee + (top - knee) * Math.tanh((m - knee) / (top - knee)));
  }
  return c;
}

/**
 * 梳子的总线：input →（高通 + 低架 + 3 个音板峰 + 高架）→ 干声 + 混响 → 限幅 → 软削波（不过 -1 dBFS）→ dest。
 * strike(trigger, ev)：选齿、制音、按音高排声像，再调引擎发声。governor(on, t)：调速风扇的底噪。
 */
export function makeCombBus(ctx, dest) {
  const input = ctx.createGain(); input.gain.value = 1;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = P.eq.hp; hp.Q.value = 0.7;
  const ls = ctx.createBiquadFilter(); ls.type = 'lowshelf'; ls.frequency.value = P.eq.low[0]; ls.gain.value = P.eq.low[1];
  const pk = P.eq.peaks.map(([f, Q, g]) => { const b = ctx.createBiquadFilter(); b.type = 'peaking'; b.frequency.value = f; b.Q.value = Q; b.gain.value = g; return b; });
  const hs = ctx.createBiquadFilter(); hs.type = 'highshelf'; hs.frequency.value = P.eq.high[0]; hs.gain.value = P.eq.high[1];
  input.connect(hp); hp.connect(ls); ls.connect(pk[0]); pk[0].connect(pk[1]); pk[1].connect(pk[2]); pk[2].connect(hs);
  const sum = ctx.createGain(); sum.gain.value = 1;
  hs.connect(sum);
  const send = ctx.createGain(); send.gain.value = P.wet;
  const pre = ctx.createDelay(0.1); pre.delayTime.value = P.pre;
  const conv = ctx.createConvolver(); conv.normalize = false; conv.buffer = makeIR(ctx, { rt60: P.rt60, lp: P.revLp, hp: P.revHp, damp: P.revDamp });
  hs.connect(send); send.connect(pre); pre.connect(conv); conv.connect(sum);
  // 限幅：阈值高、只兜峰值（平时增益衰减约 0）；自动补偿增益后再用 outGain 校到目标响度
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -9; comp.knee.value = 5; comp.ratio.value = 10; comp.attack.value = 0.002; comp.release.value = 0.18;
  const outGain = ctx.createGain(); outGain.gain.value = P.out;
  const half = ctx.createGain(); half.gain.value = 0.5;
  const shaper = ctx.createWaveShaper(); shaper.curve = clipCurve(); shaper.oversample = 'none';
  sum.connect(comp); comp.connect(outGain); outGain.connect(half); half.connect(shaper); shaper.connect(dest);

  // 调速风扇：很轻的带通噪声，23 Hz 的一点起伏；只在唱的时候有
  let gov = null;
  if (P.noise > 0) {
    const n = Math.round(ctx.sampleRate * 2), nb = ctx.createBuffer(1, n, ctx.sampleRate), d = nb.getChannelData(0), rnd = lcg(0x1234567);
    for (let i = 0; i < n; i++) d[i] = rnd();
    const src = ctx.createBufferSource(); src.buffer = nb; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2100; bp.Q.value = 0.6;
    const h2 = ctx.createBiquadFilter(); h2.type = 'highpass'; h2.frequency.value = 700;
    const am = ctx.createGain(); am.gain.value = 0.8;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 23; const ld = ctx.createGain(); ld.gain.value = 0.2;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(bp); bp.connect(h2); h2.connect(am); lfo.connect(ld); ld.connect(am.gain); am.connect(g); g.connect(sum);
    src.start(0); lfo.start(0);
    gov = g;
  }

  const teeth = new Map();   // midi → [{ t, ring, v }, { t, ring, v }]
  const log = { strikes: 0, alt: 0, damped: 0, lo: 127, hi: 0 };
  return {
    input, comp, log,
    governor(on, t, tau = 0.25) { if (gov) gov.gain.setTargetAtTime(on ? P.noise : 0, Math.max(t, ctx.currentTime), tau); },
    /** ev = 引擎的发声事件（voice 已经是 lab_comb 或它的余音变体）；sus = 这个音的余音倍数（估它还在不在响） */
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
      curTooth = k; curZizz = zizz;
      // 齿从低到高一字排开：低音在左、高音在右
      const pan = clamp(((midi - 74) / 26) * P.width + (ev.pan || 0) * 0.25, -0.9, 0.9);
      const v = trigger({ ...ev, pan, dest: input });
      curZizz = false;
      pair[k] = { t, ring: combT60(ev.freq, sus) * 0.55, v };
      log.strikes++; if (midi < log.lo) log.lo = midi; if (midi > log.hi) log.hi = midi;
      return v;
    },
  };
}
