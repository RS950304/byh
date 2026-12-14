// 十一种音色、修饰层、一次性效果音。全部 Web Audio 程序合成，不用采样。
// 每个音色是一个「构建函数」：往 VoiceBuild 容器里加振荡器/噪声/包络，容器负责记账和回收。

export const VOICE_NAMES = ['bell', 'marimba', 'kalimba', 'block', 'celesta', 'brush', 'drop', 'flute', 'glock', 'thump', 'glass'];
// src/core/items.js 用的名字 → 本模块的名字
export const VOICE_ALIAS = {
  musicbox: 'bell', xylophone: 'marimba', woodblock: 'block', drip: 'drop',
  breathFlute: 'flute', glockenspiel: 'glock',
};
export const MOD_NAMES = ['third', 'fifth', 'octaveUp', 'octaveDown', 'sustain', 'echo', 'timbre', 'drone', 'ornament'];
export const FX_NAMES = ['place', 'react', 'wonder', 'ratchet', 'lid', 'treeChime', 'glissUp'];

export const semis = (n) => 2 ** (n / 12);
export const FIFTH = semis(7);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// 高频按频率温和衰减，避免刺耳
const tilt = (f) => 1 / (1 + (f / 6500) ** 2);

// 包络：线性起音 → （可选）保持段缓降到 55% → 指数衰减 t60 秒到 -60 dB → 20ms 归零。返回结束时间
function envExp(p, t, amp, attack, t60, hold = 0) {
  attack = Math.max(attack, 0.0005);
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(amp, t + attack);
  let t1 = t + attack, a1 = amp;
  if (hold > 0) { t1 += hold; a1 = amp * 0.55; p.exponentialRampToValueAtTime(a1, t1); t60 *= 0.8; }
  p.exponentialRampToValueAtTime(amp * 0.001, t1 + t60);
  p.linearRampToValueAtTime(0, t1 + t60 + 0.02);
  return t1 + t60 + 0.03;
}

// 一个发声的节点容器
export class VoiceBuild {
  constructor(ctx, noiseBuf, t0, dest, pan) {
    this.ctx = ctx;
    this.noiseBuf = noiseBuf;
    this.start = t0;
    this.end = t0 + 0.05;
    this.nodes = [];
    this.srcs = []; // [node, stopTime]
    this.hold = 0; // 延音：主体分音保持的秒数
    this.fmax = Math.min(12000, ctx.sampleRate * 0.42);
    this.out = ctx.createGain();
    this.nodes.push(this.out);
    this.sum = this.out;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      this.out.connect(p);
      p.connect(dest);
      this.nodes.push(p);
    } else {
      this.out.connect(dest);
    }
    this.disposed = false;
  }
  track(n) { this.nodes.push(n); return n; }
  gain(v = 0) { const g = this.ctx.createGain(); g.gain.value = v; return this.track(g); }
  filter(type, f, Q) {
    const b = this.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = clamp(f, 20, this.ctx.sampleRate * 0.45);
    if (Q !== undefined) b.Q.value = Q;
    return this.track(b);
  }
  _src(node, t, stop) {
    node.start(t);
    node.stop(stop);
    this.srcs.push([node, stop]);
    if (stop > this.end) this.end = stop;
    return this.track(node);
  }
  osc(type, f, t, stop) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    return this._src(o, t, stop);
  }
  noise(t, dur) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const span = Math.max(0, this.noiseBuf.duration - dur - 0.01);
    s.start(t, span * rng(), dur);
    const stop = t + dur;
    this.srcs.push([s, stop]);
    if (stop > this.end) this.end = stop;
    return this.track(s);
  }
  // 一个分音，带包络。contour：[[频率倍数, 相对时间], ...] 做音高滑动。
  // body：主体分音，会吃到延音（this.hold）；泛音和噪声不吃
  tone(f, amp, t, attack, t60, { type = 'sine', contour = null, detune = 0, dest = null, noTilt = false, body = false } = {}) {
    if (!(amp > 1e-6)) return null;
    const fTop = f * (contour ? Math.max(...contour.map((c) => c[0])) : 1);
    if (fTop > this.fmax || f < 15) return null;
    if (!noTilt) amp *= tilt(f);
    const hold = body ? this.hold : 0;
    const g = this.gain(0);
    const end = envExp(g.gain, t, amp, attack, t60, hold);
    const o = this.osc(type, f, t, end);
    if (detune) o.detune.value = detune;
    if (contour) {
      o.frequency.setValueAtTime(f * contour[0][0], t);
      for (let i = 1; i < contour.length; i++) o.frequency.exponentialRampToValueAtTime(f * contour[i][0], t + contour[i][1]);
    }
    o.connect(g);
    g.connect(dest || this.sum);
    return o;
  }
  // 滤波噪声短脉冲。filters：[[类型, 频率, Q, 扫到的频率?], ...]
  burst(t, amp, attack, t60, filters, dest = null) {
    if (!(amp > 1e-6)) return null;
    const dur = Math.max(attack, 0.0005) + t60 + 0.03;
    let node = this.noise(t, dur);
    const ny = this.ctx.sampleRate * 0.45;
    for (const [type, f, Q, f2] of filters) {
      const b = this.filter(type, f, Q);
      if (f2) {
        b.frequency.setValueAtTime(clamp(f, 20, ny), t);
        b.frequency.exponentialRampToValueAtTime(clamp(f2, 20, ny), t + dur);
      }
      node.connect(b);
      node = b;
    }
    const g = this.gain(0);
    envExp(g.gain, t, amp, attack, t60);
    node.connect(g);
    g.connect(dest || this.sum);
    return g;
  }
  // 被偷音 / 持续音被挤掉：fade 秒淡出后停掉所有源
  steal(t, fade = 0.025) {
    const g = this.out.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(1, t);
    g.linearRampToValueAtTime(0, t + fade);
    const stop = t + fade + 0.005;
    for (const s of this.srcs) {
      if (s[1] > stop) { try { s[0].stop(stop); } catch (e) { /* 已停 */ } s[1] = stop; }
    }
    this.end = Math.min(this.end, stop + 0.005);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const [s] of this.srcs) { try { s.stop(); } catch (e) { /* 已停 */ } }
    for (const n of this.nodes) { try { n.disconnect(); } catch (e) { /* 无连接 */ } }
    this.nodes.length = 0;
    this.srcs.length = 0;
  }
}

// 噪声起点用的确定性随机数（自检可复现）
let rngState = 0x9e3779b9;
function rng() {
  rngState ^= rngState << 13; rngState ^= rngState >>> 17; rngState ^= rngState << 5;
  return ((rngState >>> 0) % 100000) / 100000;
}

// ---------------- 十一种音色 ----------------
// 参数：v 容器，t 开始时间，f 基频（调用方已算好八度），a 振幅（已含力度），
// o 选项 {sus 余音倍数, layer 是叠加层（不出噪声起音）, bright 0..1 亮度}
export const BUILDERS = {
  // 八音盒梳齿：基频 + 微失谐副本（慢拍频）+ 非谐波泛音（梳齿模态，衰减很快）+ 拨片噪声
  bell(v, t, f, a, o) {
    const T = clamp(2.1 * (261.6 / f) ** 0.2, 1.5, 2.5) * o.sus;
    const at = 0.0015;
    v.tone(f, 0.30 * a, t, at, T, { body: true });
    v.tone(f, 0.05 * a, t, at, T * 0.9, { body: true, detune: 4 });
    v.tone(f * 2.0, 0.03 * a * o.bright, t, at, T * 0.4);
    v.tone(f * 5.4, 0.11 * a * o.bright, t, at, T * 0.15);
    v.tone(f * 8.93, 0.05 * a * o.bright, t, at, T * 0.07);
    v.tone(f * 13.3, 0.025 * a * o.bright, t, at, T * 0.035);
    if (!o.layer) v.burst(t, 0.12 * a, 0.0005, 0.012, [['bandpass', 5200, 0.8]]);
  },
  // 木琴：基频 + 4 倍（木琴音条调到 1:4）+ 10 倍，加低通的槌头声
  marimba(v, t, f, a, o) {
    const T = clamp(1.1 * (130 / f) ** 0.3, 0.5, 1.4) * o.sus;
    const at = 0.003;
    v.tone(f, 0.36 * a, t, at, T, { body: true });
    v.tone(f * 3.99, 0.10 * a * o.bright, t, at, T * 0.22);
    v.tone(f * 9.9, 0.03 * a * o.bright, t, at, T * 0.07);
    if (!o.layer) v.burst(t, 0.25 * a, 0.001, 0.02, [['lowpass', 1400, -3]]);
  },
  // 拇指琴：音高略低再贴上（拨弦感）+ 三角波过「打开后合上」的低通 + 一个非谐波泛音
  kalimba(v, t, f, a, o) {
    const T = clamp(1.3 * (261.6 / f) ** 0.25, 0.85, 1.7) * o.sus;
    const at = 0.002;
    const bend = [[0.985, 0], [1, 0.03]];
    v.tone(f, 0.28 * a, t, at, T, { body: true, contour: bend });
    const lp = v.filter('lowpass', f * 7, -3);
    lp.frequency.setValueAtTime(Math.min(f * 7, v.fmax), t);
    lp.frequency.exponentialRampToValueAtTime(Math.min(f * 1.6, v.fmax), t + 0.18);
    lp.connect(v.sum);
    v.tone(f, 0.16 * a * o.bright, t, at, T * 0.45, { body: true, type: 'triangle', contour: bend, dest: lp, noTilt: true });
    v.tone(f * 5.9, 0.04 * a * o.bright, t, at, T * 0.1);
    if (!o.layer) v.burst(t, 0.18 * a, 0.0008, 0.015, [['lowpass', 2600, -3]]);
  },
  // 木鱼：带音高的短击，起音处音高略高再落下，加一个空腔泛音
  block(v, t, f, a, o) {
    const T = 0.15 * o.sus;
    v.tone(f, 0.34 * a, t, 0.0008, T, { body: true, contour: [[1.12, 0], [1, 0.012]] });
    v.tone(f * 2.72, 0.11 * a * o.bright, t, 0.0008, T * 0.35);
    if (!o.layer) v.burst(t, 0.3 * a, 0.0005, 0.012, [['bandpass', f * 3, 3]]);
  },
  // 钢片琴：两根微失谐的基频（轻微合唱）+ 近谐波泛音（2、3、4 倍）+ 毛毡槌声
  celesta(v, t, f, a, o) {
    const T = clamp(1.5 * (261.6 / f) ** 0.2, 1.0, 1.9) * o.sus;
    const at = 0.004;
    v.tone(f, 0.17 * a, t, at, T, { body: true, detune: -2.5 });
    v.tone(f, 0.17 * a, t, at, T, { body: true, detune: 2.5 });
    v.tone(f * 2, 0.04 * a * o.bright, t, at, T * 0.5);
    v.tone(f * 3, 0.02 * a * o.bright, t, at, T * 0.3);
    v.tone(f * 4, 0.06 * a * o.bright, t, at, T * 0.16);
    if (!o.layer) v.burst(t, 0.08 * a, 0.0008, 0.008, [['lowpass', 3000, -3]]);
  },
  // 刷音：带通噪声，中心频率随音高并向下扫，短
  brush(v, t, f, a, o) {
    const T = 0.28 * o.sus;
    const fc = clamp(f * 5, 900, 6500);
    v.burst(t, 1.4 * a, 0.012, T, [['bandpass', fc, 0.9, fc * 0.6], ['highpass', 500, -3]]);
  },
  // 水滴：音高快速下滑再回弹到目标音，短促
  drop(v, t, f, a, o) {
    const T = 0.55 * o.sus;
    const c = [[1.6, 0], [0.82, 0.035], [1, 0.11]];
    v.tone(f, 0.32 * a, t, 0.002, T, { body: true, contour: c });
    v.tone(f * 2, 0.05 * a * o.bright, t, 0.002, T * 0.4, { contour: c });
    if (!o.layer) v.burst(t, 0.05 * a, 0.0005, 0.004, [['highpass', 3000, -3]]);
  },
  // 气声笛：慢起音的基频 + 弱谐波 + 带通气噪；自带很浅的颤音
  flute(v, t, f, a, o) {
    const at = 0.06;
    const hold = Math.max(0.5 * o.sus, v.hold);
    const rel = 0.4 * o.sus;
    const end = t + at + hold + rel + 0.03;
    const env = v.gain(0);
    const p = env.gain;
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(1, t + at);
    p.setTargetAtTime(0.8, t + at, 0.15);
    p.setValueAtTime(0.8, t + at + hold);
    p.exponentialRampToValueAtTime(0.001, t + at + hold + rel);
    p.linearRampToValueAtTime(0, t + at + hold + rel + 0.02);
    env.connect(v.sum);
    const pitched = [];
    if (f < v.fmax) {
      const o1 = v.osc('sine', f, t, end);
      const g1 = v.gain(0.22 * a * tilt(f)); o1.connect(g1); g1.connect(env); pitched.push(o1);
    }
    if (f * 2 < v.fmax) {
      const o2 = v.osc('triangle', f * 2, t, end);
      const g2 = v.gain(0.025 * a * o.bright); o2.connect(g2); g2.connect(env); pitched.push(o2);
    }
    if (!o.layer) {
      // 气噪：起音时多，之后留一点
      const n = v.noise(t, end - t);
      const bp = v.filter('bandpass', f * 2, 1.5);
      const ng = v.gain(0);
      ng.gain.setValueAtTime(0, t);
      ng.gain.linearRampToValueAtTime(0.9 * a, t + 0.03);
      ng.gain.setTargetAtTime(0.35 * a, t + 0.03, 0.08);
      n.connect(bp); bp.connect(ng); ng.connect(env);
    }
    // 很浅的自然颤音（±5 音分，渐入）
    const lfo = v.osc('sine', 4.8, t, end);
    const d = v.gain(0);
    d.gain.setValueAtTime(0, t);
    d.gain.linearRampToValueAtTime(5, t + 0.4);
    lfo.connect(d);
    for (const x of pitched) d.connect(x.detune);
  },
  // 钟琴：自由音条的非谐波比 1 : 2.76 : 5.40 : 8.93，硬槌，短
  glock(v, t, f, a, o) {
    const T = clamp(0.9 * (523 / f) ** 0.2, 0.5, 1.1) * o.sus;
    v.tone(f, 0.26 * a, t, 0.001, T, { body: true });
    v.tone(f * 2.76, 0.09 * a * o.bright, t, 0.001, T * 0.32);
    v.tone(f * 5.4, 0.04 * a * o.bright, t, 0.001, T * 0.14);
    v.tone(f * 8.93, 0.015 * a * o.bright, t, 0.001, T * 0.06);
    if (!o.layer) v.burst(t, 0.06 * a, 0.0005, 0.004, [['highpass', 4000, -3]]);
  },
  // 低音咚：正弦从 2.2 倍快速落到基频，加 2、3 次谐波让手机喇叭也听得见，再加低通的盒体敲击
  thump(v, t, f, a, o) {
    const T = 0.45 * o.sus;
    const c = [[2.2, 0], [1, 0.05]];
    v.tone(f, 0.42 * a, t, 0.003, T, { body: true, contour: c });
    v.tone(f * 2, 0.13 * a, t, 0.003, T * 0.5, { contour: c });
    v.tone(f * 3, 0.05 * a, t, 0.003, T * 0.3, { contour: c });
    if (!o.layer) v.burst(t, 0.3 * a, 0.002, 0.03, [['lowpass', 420, -3]]);
  },
  // 玻璃（冰面）：短促清脆。基频 + 拍频副本 + 2 倍 + 几个高的非谐波分音 + 极短的亮点击
  glass(v, t, f, a, o) {
    const T = clamp(0.8 * (261.6 / f) ** 0.15, 0.55, 0.9) * o.sus;
    v.tone(f, 0.24 * a, t, 0.0008, T, { body: true });
    v.tone(f * 1.004, 0.06 * a, t, 0.0008, T * 0.8, { body: true });
    v.tone(f * 2, 0.07 * a * o.bright, t, 0.0008, T * 0.5);
    v.tone(f * 4.16, 0.08 * a * o.bright, t, 0.0005, T * 0.18);
    v.tone(f * 6.9, 0.04 * a * o.bright, t, 0.0005, T * 0.08);
    v.tone(f * 11.2, 0.02 * a * o.bright, t, 0.0005, T * 0.04);
    if (!o.layer) v.burst(t, 0.1 * a, 0.0003, 0.003, [['highpass', 5000, -3]]);
  },
};

// 持续音（drone）：两根微失谐正弦 + 一根过低通的三角波，0.35 秒渐入，保持 seconds，0.8 秒收尾
export function buildDrone(v, t, f, a, seconds) {
  while (f > 1400) f /= 2;
  const end = t + 0.35 + seconds + 0.85;
  const g = v.gain(0);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(a * 0.16, t + 0.35);
  g.gain.setValueAtTime(a * 0.16, t + 0.35 + seconds);
  g.gain.exponentialRampToValueAtTime(a * 0.16 * 0.001, t + 0.35 + seconds + 0.8);
  g.gain.linearRampToValueAtTime(0, end - 0.01);
  g.connect(v.sum);
  for (const d of [-3, 3]) {
    const o = v.osc('sine', f, t, end);
    o.detune.value = d;
    const k = v.gain(0.5); o.connect(k); k.connect(g);
  }
  const lp = v.filter('lowpass', Math.min(f * 2.5, 5000), -3);
  const tri = v.osc('triangle', f, t, end);
  const k = v.gain(0.25); tri.connect(lp); lp.connect(k); k.connect(g);
}

// 一层很轻的长音垫底（奇观展开音里用）
function addPad(v, t, f, a, sus) {
  let fp = f / 2;
  while (fp < 100) fp *= 2;
  const dur = 3.0 * sus;
  const lp = v.filter('lowpass', 1100, -3);
  const g = v.gain(0);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.07 * a, t + 0.5);
  g.gain.setValueAtTime(0.07 * a, t + 0.5 + dur * 0.25);
  g.gain.exponentialRampToValueAtTime(0.07 * a * 0.001, t + dur);
  g.gain.linearRampToValueAtTime(0, t + dur + 0.02);
  lp.connect(g); g.connect(v.sum);
  for (const d of [-7, 7]) {
    const os = v.osc('triangle', fp, t, t + dur + 0.04);
    os.detune.value = d;
    os.connect(lp);
  }
}
function addShimmer(v, t, f, a) {
  let fs = f * 4;
  while (fs > 8000) fs /= 2;
  v.tone(fs, 0.022 * a, t, 0.05, 1.0, { noTilt: true });
  v.tone(fs + 4, 0.022 * a, t, 0.05, 1.0, { noTilt: true });
}

// ---------------- 一次性效果音 ----------------
const B = BUILDERS;
const L = (o) => ({ sus: 1, layer: true, bright: 0.7, ...o });
export function buildFx(v, name, t, a, opt = {}) {
  switch (name) {
    case 'place': { // 放下东西的「嗒」：木质短击
      v.tone(1300, 0.18 * a, t, 0.0008, 0.05, { contour: [[1.4, 0], [1, 0.012]] });
      v.tone(240, 0.2 * a, t, 0.002, 0.09, { contour: [[1.3, 0], [1, 0.02]] });
      v.burst(t, 0.35 * a, 0.0005, 0.012, [['bandpass', 2200, 2]]);
      break;
    }
    case 'react': { // 反应发生：上行小琶音 G5 C6 E6 G6
      const notes = [783.99, 1046.5, 1318.51, 1567.98];
      notes.forEach((f, i) => B.celesta(v, t + i * 0.055, f, a * (0.55 + i * 0.1), L({ sus: 0.7 })));
      addShimmer(v, t + 0.165, 1567.98 / 2, a * 0.8);
      break;
    }
    case 'wonder': { // 奇观出现：八音盒钟音上行展开 + 和弦长音 + 上扫的空气声
      const notes = [523.25, 659.26, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98];
      notes.forEach((f, i) => B.bell(v, t + i * 0.11, f, a * (0.35 + i * 0.03), L({ sus: 1.2 })));
      for (const f of [261.63, 392, 659.26]) addPad(v, t, f, a * 0.9, 1.3);
      v.burst(t, 0.12 * a, 0.6, 1.4, [['bandpass', 1200, 1.2, 6000]]);
      break;
    }
    case 'ratchet': { // 发条棘轮的一下
      const k = opt.intensity ?? 1;
      v.burst(t, 0.6 * a * k, 0.0003, 0.008, [['highpass', 2200, -3], ['bandpass', 3400, 3]]);
      v.tone(1750, 0.05 * a * k, t, 0.0003, 0.012);
      v.tone(420, 0.06 * a * k, t, 0.0005, 0.02);
      break;
    }
    case 'lid': { // 盖子打开：木头轻响 + 一口气声 + 两个很轻的钢片琴音
      v.tone(170, 0.3 * a, t, 0.004, 0.22, { contour: [[1, 0], [0.68, 0.07]] });
      v.burst(t, 0.3 * a, 0.002, 0.04, [['lowpass', 900, -3]]);
      v.burst(t + 0.02, 0.1 * a, 0.08, 0.35, [['bandpass', 1500, 0.8, 4000]]);
      B.celesta(v, t + 0.16, 1318.51, a * 0.35, L());
      B.celesta(v, t + 0.27, 1567.98, a * 0.3, L());
      break;
    }
    case 'treeChime': { // 节日树每圈开头：上行主和弦琶音，钟声开场。opt.root 默认 C5
      const r = opt.root || 523.25;
      [0, 4, 7, 12, 16].forEach((s, i) => B.bell(v, t + i * 0.09, r * semis(s), a * (0.5 - i * 0.04), L({ sus: 1.1, bright: 0.8 })));
      break;
    }
    case 'glissUp': { // 流星雨：把这一拍的和弦向上扫成一串滑音，像竖琴。opt.freqs 为和弦各音
      const base = (opt.freqs && opt.freqs.length ? opt.freqs : [523.25, 659.26, 783.99]).slice().sort((x, y) => x - y);
      const seq = [];
      for (let k = 0; k < 3; k++) for (const f of base) { const g = f * 2 ** k; if (g < 5000) seq.push(g); }
      const step = Math.min(0.045, 0.9 / Math.max(1, seq.length));
      seq.forEach((f, i) => B.kalimba(v, t + i * step, f, a * (0.45 - 0.25 * (i / seq.length)), L({ sus: 0.8, bright: 0.9 })));
      break;
    }
    default:
      break;
  }
}
