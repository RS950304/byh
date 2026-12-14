// 声音引擎：主总线（压限、短混响、可选温暖混响、总音量）、发声池（上限 + 偷最老的音 + 结束即断开）、
// 持续音池（全局最多两个）、前瞻调度器。同一套代码跑在 AudioContext（实时）和 OfflineAudioContext（自检）上。
import { VoiceBuild, BUILDERS, VOICE_ALIAS, FIFTH, semis, buildDrone, buildFx } from './voices.js';

export const A4 = 440;
export const mtof = (m) => A4 * 2 ** ((m - 69) / 12);
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// 'C4' 'F#3' 'Bb5' → 频率（十二平均律，A4 = 440）
export function noteFreq(name) {
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error('音名格式不对：' + name);
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return mtof((+m[3] + 1) * 12 + NOTE[m[1].toUpperCase()] + acc);
}

const VOICE_GAIN = 0.42; // 单个音的整体电平，配合压限器的自动补偿增益
const LAYER = 0.5; // 三度 / 五度 / 八度叠层比原音低约 6 dB
const MAX_DRONES = 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const warned = new Set();
const warnOnce = (k) => { if (!warned.has(k)) { warned.add(k); console.warn('[audio] 不认识的修饰或音色：' + k); } };

function makeNoise(ctx) {
  const n = Math.floor(ctx.sampleRate * 2);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let s = 12345;
  for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) >>> 0; d[i] = (s / 4294967296) * 2 - 1; }
  return buf;
}

// 单极点低通：直流增益 1、单调，放在反馈环里不会发散
function onePole(ctx, fc) {
  if (ctx.createIIRFilter) {
    const p = Math.exp((-2 * Math.PI * fc) / ctx.sampleRate);
    return ctx.createIIRFilter([1 - p], [1, -p]);
  }
  const b = ctx.createBiquadFilter();
  b.type = 'lowpass'; b.frequency.value = fc; b.Q.value = -3;
  return b;
}

// 8 线反馈延迟网络（Householder 矩阵：每线回送 = 自己 − 2/N × 总和）。短、省电，不用卷积
function makeReverb(ctx, { rt60 = 1.5, damp = 4200, scale = 1, lowcut = 220, highcut = 5000 } = {}) {
  const input = ctx.createGain();
  const pre = ctx.createDelay(0.2); pre.delayTime.value = 0.014 * scale;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = lowcut;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = highcut; lp.Q.value = -3;
  input.connect(pre); pre.connect(hp); hp.connect(lp);
  const merger = ctx.createChannelMerger(2);
  const outL = ctx.createGain(); outL.gain.value = 0.5;
  const outR = ctx.createGain(); outR.gain.value = 0.5;
  outL.connect(merger, 0, 0); outR.connect(merger, 0, 1);
  const ms = [31.7, 37.3, 41.9, 47.1, 53.3, 59.9, 67.1, 73.7];
  const N = ms.length;
  const sum = ctx.createGain(); sum.gain.value = -2 / N;
  const nodes = [input, pre, hp, lp, merger, outL, outR, sum];
  for (let i = 0; i < N; i++) {
    const d = (ms[i] * scale) / 1000;
    const lineIn = ctx.createGain(); lineIn.gain.value = 10 ** ((-3 * d) / rt60);
    const dl = ctx.createDelay(0.2); dl.delayTime.value = d;
    const dp = onePole(ctx, damp);
    lineIn.connect(dl); dl.connect(dp);
    dp.connect(lineIn); dp.connect(sum); sum.connect(lineIn);
    dp.connect(i % 2 ? outR : outL);
    lp.connect(lineIn);
    nodes.push(lineIn, dl, dp);
  }
  return {
    input, output: merger, nodes,
    dispose() { for (const n of nodes) { try { n.disconnect(); } catch (e) { /* */ } } },
  };
}

// 软削波曲线：|s| < 0.7 原样通过，之上平滑逼近 0.95（-0.45 dBFS），保证输出永远不过 0 dBFS
function clipCurve() {
  const n = 4097, c = new Float32Array(n), a = 0.7, top = 0.95;
  for (let i = 0; i < n; i++) {
    const s = ((i / (n - 1)) * 2 - 1) * 2; // 前级 ×0.5，曲线覆盖 ±2
    const m = Math.abs(s);
    c[i] = Math.sign(s) * (m <= a ? m : a + (top - a) * Math.tanh((m - a) / (top - a)));
  }
  return c;
}

function makeBus(ctx, { wet = 0.26, volume = 0.8, raw = false } = {}) {
  const input = ctx.createGain();
  const master = ctx.createGain(); master.gain.value = volume;
  if (raw) { // 自检用：不经过混响和压限，直接量音色本身
    input.connect(master); master.connect(ctx.destination);
    return { input, master, comp: null, tone: null };
  }
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 40; hp.Q.value = -3;
  const shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 6000; shelf.gain.value = -4;
  input.connect(hp); hp.connect(shelf);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 12;
  comp.attack.value = 0.002; comp.release.value = 0.2;
  shelf.connect(comp);
  const send = ctx.createGain(); send.gain.value = wet;
  shelf.connect(send);
  const rv = makeReverb(ctx);
  send.connect(rv.input); rv.output.connect(comp);
  const pre = ctx.createGain(); pre.gain.value = 0.5;
  const shaper = ctx.createWaveShaper(); shaper.curve = clipCurve(); shaper.oversample = 'none';
  comp.connect(pre); pre.connect(shaper); shaper.connect(master); master.connect(ctx.destination);
  return { input, master, comp, tone: shelf };
}

// 把 mods（字符串简写或 {type, ...} 对象，可混用）整理成一个开关表
function parseMods(list, beat) {
  const M = { third: null, fifth: false, octaveUp: false, octaveDown: false, sustain: 0, echo: null, timbre: null, drone: 0, ornament: null };
  for (const m of list || []) {
    const o = typeof m === 'string' ? { type: m } : m || {};
    switch (o.type) {
      case 'third': M.third = { freq: o.freq || null }; break;
      case 'fifth': M.fifth = true; break;
      case 'octaveUp': case 'octave': M.octaveUp = true; break;
      case 'octaveDown': M.octaveDown = true; break;
      case 'sustain': M.sustain = o.seconds ?? o.beatSeconds ?? beat; break;
      case 'echo': M.echo = { count: clamp(Math.round(o.count ?? 1), 1, 4), interval: o.intervalSeconds ?? beat * 2 }; break;
      case 'timbre': M.timbre = o.voice || null; break;
      case 'ice': M.timbre = 'glass'; break; // 旧简写
      case 'water': M.timbre = 'drop'; break; // 旧简写
      case 'drone': M.drone = o.seconds ?? beat * 4; break;
      case 'ornament': M.ornament = { delay: o.delaySeconds ?? beat / 2, voice: o.voice || null, freq: o.freq || null }; break;
      default: warnOnce('mod:' + o.type);
    }
  }
  return M;
}
const resolveVoice = (name) => {
  const n = VOICE_ALIAS[name] || name;
  if (BUILDERS[n]) return n;
  warnOnce('voice:' + name);
  return 'bell';
};

export function createEngine(ctx, opt = {}) {
  const maxVoices = opt.maxVoices ?? 32;
  const manual = !!opt.manual; // 离线自检时由外部调用 tick()
  const lookahead = opt.lookahead ?? 0.25;
  const bus = makeBus(ctx, opt);
  const noiseBuf = makeNoise(ctx);
  const pool = [];
  const drones = [];
  const loops = new Set();
  let timer = null, sweepTimer = null, warm = null;
  let created = 0, stolen = 0, lastRatchet = -1;

  const eng = { ctx, bus, beat: 0.5, maxVoices, now: () => ctx.currentTime };

  function sweep(now = ctx.currentTime) {
    for (let i = pool.length - 1; i >= 0; i--) {
      if (pool[i].end < now - 0.05) { pool[i].dispose(); pool.splice(i, 1); }
    }
    for (let i = drones.length - 1; i >= 0; i--) if (drones[i].disposed) drones.splice(i, 1);
    if (!manual && !pool.length && sweepTimer) { clearInterval(sweepTimer); sweepTimer = null; }
  }
  // 某时刻是否在响。被偷的音从 stolenAt 起只剩 25ms 淡出，不再算活跃
  const isActive = (v, t) => v.start <= t + 1e-4 && (v.stolenAt ?? v.end) > t;
  function activeAt(t) { let n = 0; for (const v of pool) if (isActive(v, t)) n++; return n; }
  function alloc(t, pan, dest = null) {
    sweep();
    created++;
    return new VoiceBuild(ctx, noiseBuf, t, dest || bus.input, pan);   // dest：可选，接到别的节点（v2 音乐的共用音箱），默认总线入口
  }
  // 新音建好（知道了起止时间）后再检查上限：在它的起点、以及它响的期间每个别的音的起点，
  // 同时在响的数目都不能超过 maxVoices；超了就在那一刻偷最老的。
  // 这样排在将来的回声也被算进去，而互不重叠的音不会被误偷。
  function enforceCap(nv) {
    const pts = [nv.start];
    for (const v of pool) if (v.start > nv.start && v.start < nv.end) pts.push(v.start);
    for (const tau of pts) {
      const act = pool.filter((v) => isActive(v, tau));
      const over = act.length + 1 - maxVoices;
      if (over <= 0) continue;
      act.sort((x, y) => x.start - y.start);
      for (let k = 0; k < over; k++) { if (act[k].stolenAt == null) stolen++; act[k].steal(tau); act[k].stolenAt = tau; }
    }
  }
  function commit(v) {
    enforceCap(v);
    pool.push(v);
    if (!manual && !sweepTimer) sweepTimer = setInterval(sweep, 250);
  }
  function startAt(when) {
    const now = ctx.currentTime;
    return when == null ? now + 0.01 : Math.max(when, now);
  }

  // ev: { voice, freq, mods, velocity 0..1, when, pan }。返回本次发声的容器（调试用）
  eng.trigger = function trigger(ev) {
    const M = parseMods(ev.mods, eng.beat);
    const voice = resolveVoice(M.timbre || ev.voice || 'bell');
    const t = startAt(ev.when);
    const vel = clamp(ev.velocity ?? 0.8, 0, 1);
    const pan = clamp(ev.pan ?? 0, -1, 1);
    const a = vel ** 1.3 * VOICE_GAIN * (ev._amp ?? 1);
    const f = ev.freq || 261.63;
    // octaveUp「像冰做的铃」：整体余音变短
    const o = { sus: M.octaveUp ? 0.6 : 1, layer: false, bright: 0.55 + 0.45 * vel };
    const lo = { ...o, layer: true };
    const v = alloc(t, pan, ev.dest);
    if (M.sustain > 0) v.hold = M.sustain;
    const build = BUILDERS[voice];
    build(v, t, f, a, o);
    if (M.third) build(v, t, M.third.freq || f * semis(4), a * LAYER, lo);
    if (M.fifth) build(v, t, f * FIFTH, a * LAYER, lo);
    if (M.octaveUp) build(v, t, f * 2, a * LAYER, lo);
    if (M.octaveDown) build(v, t, f / 2, a * LAYER, lo);
    commit(v);
    if (M.drone > 0 && !ev._echo) startDrone(t, f, a, M.drone);
    if (M.ornament && !ev._echo) {
      // 礼物盒的切分：正拍原音，delay 秒后一个上行装饰音（三个快速上行的音）
      const ov = resolveVoice(M.ornament.voice || voice);
      const of = M.ornament.freq || f;
      const tv = alloc(t + M.ornament.delay, pan);
      [0, 4, 7].forEach((s, i) => BUILDERS[ov](tv, t + M.ornament.delay + i * 0.045, of * semis(s), a * (0.35 + i * 0.1), lo));
      commit(tv);
    }
    if (M.echo && !ev._echo) {
      // 回声：每次间隔 interval 秒，音量依次减半，声像左右摆一点
      const rest = (ev.mods || []).filter((m) => { const k = typeof m === 'string' ? m : m && m.type; return k !== 'echo' && k !== 'drone' && k !== 'ornament'; });
      for (let k = 1; k <= M.echo.count; k++) {
        eng.trigger({ ...ev, mods: rest, when: t + k * M.echo.interval, pan: clamp((pan || 0.2) * (k % 2 ? -0.7 : 0.7), -1, 1), _amp: 0.5 ** k * (ev._amp ?? 1), _echo: true });
      }
    }
    return v;
  };

  // 持续音：全局最多 MAX_DRONES 个，再来一个就把最老的在 0.4 秒内淡掉
  function startDrone(t, f, a, seconds) {
    sweep();
    const live = drones.filter((d) => !d.disposed && (d.stolenAt ?? d.end) > t).sort((x, y) => x.start - y.start);
    for (let k = 0; k <= live.length - MAX_DRONES; k++) { live[k].steal(t, 0.4); live[k].stolenAt = t; }
    const d = alloc(t, 0);
    buildDrone(d, t, f, a, seconds);
    d.isDrone = true;
    commit(d);
    drones.push(d);
  }

  eng.fx = function fx(name, o = {}) {
    const t = startAt(o.when);
    if (name === 'ratchet') {
      if (t - lastRatchet < 0.02) return null; // 节流：转得再快也不会糊成噪声
      lastRatchet = t;
    }
    const v = alloc(t, o.pan || 0);
    buildFx(v, name, t, VOICE_GAIN * clamp(o.velocity ?? 0.8, 0, 1), o);
    commit(v);
    return v;
  };

  eng.setMasterVolume = function (x) {
    const p = bus.master.gain;
    const t = ctx.currentTime;
    p.cancelScheduledValues(t);
    p.setTargetAtTime(clamp(x, 0, 1), t, 0.03);
  };

  // 温暖混响（温泉奇观）：第二个更长、更暗的延迟网络，打开时才建，关掉 3 秒后拆掉以省电
  eng.setWarmReverb = function (on) {
    if (!bus.tone) return;
    const t = ctx.currentTime;
    if (on) {
      if (!warm) {
        const rv = makeReverb(ctx, { rt60: 2.6, damp: 2200, scale: 1.45, lowcut: 120, highcut: 3200 });
        const send = ctx.createGain(); send.gain.value = 0;
        bus.tone.connect(send); send.connect(rv.input); rv.output.connect(bus.comp);
        warm = { rv, send, timer: null };
      }
      if (warm.timer) { clearTimeout(warm.timer); warm.timer = null; }
      warm.send.gain.cancelScheduledValues(t);
      warm.send.gain.setTargetAtTime(0.32, t, 0.15);
    } else if (warm) {
      warm.send.gain.cancelScheduledValues(t);
      warm.send.gain.setTargetAtTime(0, t, 0.3);
      if (!manual) {
        const w = warm;
        w.timer = setTimeout(() => { if (warm === w) { w.send.disconnect(); w.rv.dispose(); warm = null; } }, 3000);
      }
    }
  };
  eng.warmReverbOn = () => !!warm && warm.send.gain.value > 0.01;

  // 循环调度：table 是长度为 N 的数组（每项是一拍的事件数组），或 (step) => 事件数组
  eng.scheduleLoop = function scheduleLoop(table, stepSeconds, startAtTime, o = {}) {
    const L = {
      table, stepSec: stepSeconds, next: startAtTime ?? ctx.currentTime + 0.05, step: 0,
      steps: Array.isArray(table) ? table.length : (o.steps ?? 32),
      onStep: o.onStep || null,
    };
    eng.beat = stepSeconds;
    L.pump = (until, now) => {
      if (L.next < now - 0.1) { // 定时器被卡住（切后台等）：跳过错过的拍，不补发一大堆
        const skip = Math.ceil((now - L.next) / L.stepSec);
        L.step += skip; L.next += skip * L.stepSec;
      }
      while (L.next < until) {
        const i = L.step % L.steps;
        const evs = typeof L.table === 'function' ? L.table(i) : L.table[i];
        if (evs) for (const ev of evs) eng.trigger({ ...ev, when: L.next + (ev.offset || 0) });
        if (L.onStep) L.onStep(i, L.next);
        L.step++; L.next += L.stepSec;
      }
    };
    loops.add(L);
    ensureTimer();
    tick();
    return {
      stop() { loops.delete(L); if (!loops.size && timer) { clearInterval(timer); timer = null; } },
      setEvents(tb) { L.table = tb; if (Array.isArray(tb)) L.steps = tb.length; },
      setStepSeconds(s) { L.stepSec = s; eng.beat = s; },
      get step() { return L.step % L.steps; },
      get nextTime() { return L.next; },
      set onStep(fn) { L.onStep = fn; },
      get onStep() { return L.onStep; },
    };
  };

  function tick() {
    const now = ctx.currentTime;
    sweep(now);
    for (const L of loops) L.pump(now + lookahead, now);
  }
  function ensureTimer() {
    if (!manual && !timer && loops.size) timer = setInterval(tick, 25);
  }
  eng.tick = tick;
  eng.sweep = sweep;
  eng.activeVoices = () => activeAt(ctx.currentTime);
  eng.activeDronesAt = (t) => drones.filter((d) => !d.disposed && isActive(d, t)).length;
  eng.stats = () => ({ active: activeAt(ctx.currentTime), pool: pool.length, drones: eng.activeDronesAt(ctx.currentTime), created, stolen, loops: loops.size });
  eng.dispose = () => {
    if (timer) clearInterval(timer);
    if (sweepTimer) clearInterval(sweepTimer);
    timer = sweepTimer = null;
    loops.clear();
    for (const v of pool) v.dispose();
    pool.length = 0;
    drones.length = 0;
    if (warm) { warm.rv.dispose(); warm = null; }
  };
  return eng;
}
