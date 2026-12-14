// 声音测试页：试听十一种音色、各修饰、效果音、试听曲、循环调度，以及离线自检（window.__runAudioCheck）
import { createAudio, createEngine, noteFreq, mtof, VOICE_NAMES, FX_NAMES } from '../audio/index.js';

const audio = createAudio();
window.__audio = audio;

// 东西表里的八度（src/core/items.js 的 octave 字段由核心层算进 freq，这里模拟一下）
const VOICE_OCT = { marimba: -1, glock: 1, thump: -1 };
const VOICE_CN = {
  bell: '八音盒钟音', marimba: '木琴', kalimba: '拇指琴', block: '木鱼', celesta: '钢片琴',
  brush: '刷音', drop: '水滴', flute: '气声笛', glock: '钟琴', thump: '低音咚', glass: '玻璃',
};
const FX_CN = { place: '放下「嗒」', react: '反应琶音', wonder: '奇观展开', ratchet: '棘轮一下', lid: '开盖', treeChime: '节日树和弦', glissUp: '流星滑音' };
const PENT = ['C4', 'D4', 'E4', 'G4', 'A4', 'C5', 'D5', 'E5', 'G5', 'A5', 'C6'].map(noteFreq);
// 五声音阶里「上方三度」= 上方隔一个音
const pentThird = (f) => {
  let best = 0;
  for (let i = 0; i < PENT.length; i++) if (Math.abs(Math.log(PENT[i] / f)) < Math.abs(Math.log(PENT[best] / f))) best = i;
  return PENT[Math.min(best + 2, PENT.length - 1)] * (f / PENT[best]);
};
const oct = (v) => 2 ** (VOICE_OCT[v] || 0);

// ---------------- 页面 ----------------
const css = `
html,body{overflow:auto!important;height:auto!important}
body{background:#151a24;color:#e9e4d8;font:15px/1.6 "Microsoft YaHei",system-ui,sans-serif;margin:0}
main{max-width:980px;margin:0 auto;padding:16px 16px 60px}
h1{font-size:22px;margin:8px 0 4px}
h2{font-size:16px;margin:22px 0 8px;color:#f0c58a;border-top:1px solid #2b3344;padding-top:14px}
button{background:#263044;color:#f3eee2;border:1px solid #3a4660;border-radius:6px;padding:8px 12px;margin:3px;font:inherit;cursor:pointer;touch-action:manipulation}
button:hover{background:#2f3b55}
button.big{background:#b9442e;border-color:#d0604a;font-size:17px;padding:12px 20px}
button.on{background:#3d6b4f;border-color:#5a9;}
label{display:inline-block;margin:3px 10px 3px 0;user-select:none}
.row{display:flex;flex-wrap:wrap;align-items:center}
.muted{color:#8f97a8;font-size:13px}
#stat{position:sticky;top:0;background:#151a24ee;padding:6px 0;z-index:2;font-variant-numeric:tabular-nums}
table{border-collapse:collapse;font-size:12.5px;margin:8px 0;width:100%;font-variant-numeric:tabular-nums}
th,td{border:1px solid #2f384a;padding:3px 6px;text-align:left;white-space:nowrap}
th{background:#202838}
.ok{color:#7fd19b}.bad{color:#ff8a7a;font-weight:bold}
.scroll{overflow-x:auto}
select,input[type=range]{vertical-align:middle}
`;
document.head.insertAdjacentHTML('beforeend', `<style>${css}</style>`);
document.body.insertAdjacentHTML('beforeend', `<main>
<h1>八音盒 · 声音测试</h1>
<div class="muted">全部为 Web Audio 实时合成，无采样。先点下面的按钮开启声音。</div>
<div id="stat">未开启</div>
<div class="row"><button class="big" id="unlock">点我开启声音</button>
<label>总音量 <input type="range" id="vol" min="0" max="1" step="0.01" value="0.8"></label>
<label><input type="checkbox" id="warm"> 温暖混响（温泉）</label></div>

<h2>音色（各播 C4 E4 G4 C5，按东西表的八度）</h2><div class="row" id="voices"></div>

<h2>修饰（勾上后再点上面的音色）</h2><div class="row" id="mods">
<label><input type="checkbox" data-m="third"> 三度</label>
<label><input type="checkbox" data-m="fifth"> 五度</label>
<label><input type="checkbox" data-m="octaveUp"> 高八度（余音变短）</label>
<label><input type="checkbox" data-m="octaveDown"> 低八度影子</label>
<label><input type="checkbox" data-m="sustain"> 延音一拍</label>
<label><input type="checkbox" data-m="echo"> 回声（两次）</label>
<label><input type="checkbox" data-m="drone"> 持续音（4 拍）</label>
<label><input type="checkbox" data-m="ornament"> 半拍后装饰音</label>
<label>换音色 <select id="timbre"><option value="">不换</option></select></label>
</div>

<h2>效果音</h2><div class="row" id="fx"></div>
<div class="row"><button id="wind">按住拧发条</button><label>转速 <input type="range" id="windRate" min="4" max="30" value="12"> <span id="windRateV">12</span> 下/秒</label></div>

<h2>试听</h2><div class="row">
<button id="songPent">五声音阶上行下行</button>
<button id="songJingle">铃儿响叮当（前四小节）</button>
<button id="songStress">16 个音同时触发</button></div>

<h2>循环 32 拍（scheduleLoop）</h2><div class="row">
<button id="loopStart">开始循环</button><button id="loopStop">停止</button>
<label>一圈 <select id="loopRev"><option>16</option><option selected>12</option><option>9</option></select> 秒</label>
<span id="loopPos" class="muted"></span></div>

<h2>自检（离线渲染，量化指标）</h2>
<div class="row"><button id="check">运行自检</button><span class="muted" id="checkMsg"></span></div>
<div id="checkOut" class="scroll"></div>
</main>`);

const $ = (id) => document.getElementById(id);
const voicesEl = $('voices');
for (const v of VOICE_NAMES) {
  const b = document.createElement('button');
  b.textContent = `${VOICE_CN[v]} ${v}`;
  b.onclick = () => playArp(v);
  voicesEl.appendChild(b);
  $('timbre').insertAdjacentHTML('beforeend', `<option value="${v}">${VOICE_CN[v]}</option>`);
}
const fxEl = $('fx');
for (const n of FX_NAMES) {
  const b = document.createElement('button');
  b.textContent = FX_CN[n] || n;
  b.onclick = () => audio.fx(n, n === 'glissUp' ? { freqs: ['C5', 'E5', 'G5', 'C6'].map(noteFreq) } : {});
  fxEl.appendChild(b);
}

$('unlock').onclick = async () => {
  const ok = await audio.unlock();
  $('unlock').textContent = ok ? '声音已开启' : '开启失败，再点一次';
  $('unlock').classList.toggle('on', ok);
};
$('vol').oninput = (e) => audio.setMasterVolume(+e.target.value);
$('warm').onchange = (e) => audio.setWarmReverb(e.target.checked);

function currentMods(f) {
  const on = (k) => document.querySelector(`[data-m="${k}"]`).checked;
  const beat = 0.375;
  const m = [];
  if (on('third')) m.push({ type: 'third', freq: pentThird(f) });
  if (on('fifth')) m.push('fifth');
  if (on('octaveUp')) m.push('octaveUp');
  if (on('octaveDown')) m.push('octaveDown');
  if (on('sustain')) m.push({ type: 'sustain', seconds: beat });
  if (on('echo')) m.push({ type: 'echo', count: 2, intervalSeconds: beat * 2 });
  if (on('drone')) m.push({ type: 'drone', seconds: beat * 4 });
  if (on('ornament')) m.push({ type: 'ornament', delaySeconds: beat / 2, voice: 'bell', freq: f * 2 });
  const tb = $('timbre').value;
  if (tb) m.push({ type: 'timbre', voice: tb });
  return m;
}
function playArp(v) {
  if (!audio.unlocked) return;
  const t = audio.now() + 0.05;
  ['C4', 'E4', 'G4', 'C5'].forEach((n, i) => {
    const f = noteFreq(n) * oct(v);
    audio.trigger({ voice: v, freq: f, mods: currentMods(f), velocity: 0.8, when: t + i * 0.22, pan: (i - 1.5) * 0.15 });
  });
}

// 拧发条：按住时按转速连续触发棘轮
let windTimer = null;
const windStart = (e) => {
  e.preventDefault();
  if (windTimer || !audio.unlocked) return;
  const rate = +$('windRate').value;
  windTimer = setInterval(() => audio.fx('ratchet', { velocity: 0.7 + Math.random() * 0.2 }), 1000 / rate);
};
const windEnd = () => { clearInterval(windTimer); windTimer = null; };
$('wind').addEventListener('pointerdown', windStart);
$('wind').addEventListener('pointerup', windEnd);
$('wind').addEventListener('pointerleave', windEnd);
$('windRate').oninput = (e) => { $('windRateV').textContent = e.target.value; };

// ---------------- 试听曲 ----------------
$('songPent').onclick = () => {
  if (!audio.unlocked) return;
  const t = audio.now() + 0.05;
  const seq = PENT.slice(0, 8).concat(PENT.slice(0, 7).reverse());
  seq.forEach((f, i) => audio.trigger({ voice: 'bell', freq: f, velocity: 0.75, when: t + i * 0.24 }));
};
$('songJingle').onclick = () => {
  if (!audio.unlocked) return;
  const q = 0.36; // 一拍
  const t = audio.now() + 0.05;
  // E E E- | E E E- | E G C. D | E---
  const notes = [['E4', 1], ['E4', 1], ['E4', 2], ['E4', 1], ['E4', 1], ['E4', 2], ['E4', 1], ['G4', 1], ['C4', 1.5], ['D4', 0.5], ['E4', 4]];
  let x = 0;
  for (const [n, d] of notes) { audio.trigger({ voice: 'bell', freq: noteFreq(n), velocity: 0.8, when: t + x * q }); x += d; }
};
const STRESS16 = () => {
  const vs = ['bell', 'marimba', 'kalimba', 'block', 'celesta', 'brush', 'drop', 'flute', 'glock', 'thump', 'glass', 'bell', 'celesta', 'bell', 'kalimba', 'glock'];
  return vs.map((v, i) => {
    const f = PENT[i % 8] * oct(v) * (i >= 8 ? 2 : 1);
    return { voice: v, freq: f, velocity: 1, mods: [{ type: 'third', freq: pentThird(f) }, 'fifth', 'octaveUp'], pan: ((i % 5) - 2) * 0.3 };
  });
};
$('songStress').onclick = () => {
  if (!audio.unlocked) return;
  const t = audio.now() + 0.05;
  for (const ev of STRESS16()) audio.trigger({ ...ev, when: t });
};

// ---------------- 循环 32 拍 ----------------
function loopTable(dense = false) {
  const melody = [0, 2, 4, 5, 4, 2, 3, 1, 0, 2, 4, 7, 5, 4, 2, 0];
  const tb = Array.from({ length: 32 }, () => []);
  for (let i = 0; i < 32; i += 2) tb[i].push({ voice: 'bell', freq: PENT[melody[i / 2]], velocity: 0.75, mods: i % 8 === 0 ? [{ type: 'third', freq: pentThird(PENT[melody[i / 2]]) }] : [] });
  for (const i of [0, 8, 16, 24]) tb[i].push({ voice: 'marimba', freq: noteFreq('C4') / 2 * (i === 16 ? 1.5 : 1), velocity: 0.7, mods: ['fifth'] });
  for (const i of [4, 12, 20, 28]) tb[i].push({ voice: 'block', freq: noteFreq('G4'), velocity: 0.5, pan: -0.3 });
  for (let i = 2; i < 32; i += 4) tb[i].push({ voice: 'brush', freq: noteFreq('C5'), velocity: 0.4, pan: 0.4 });
  for (const i of [7, 23]) tb[i].push({ voice: 'glock', freq: noteFreq('E5'), velocity: 0.6, mods: [{ type: 'echo', count: 2 }] });
  for (const i of [14, 30]) tb[i].push({ voice: 'drop', freq: noteFreq('A4'), velocity: 0.6, mods: ['octaveDown'] });
  for (const i of [11, 27]) tb[i].push({ voice: 'celesta', freq: noteFreq('D5'), velocity: 0.55, mods: ['sustain'] });
  tb[0].push({ voice: 'thump', freq: noteFreq('C3'), velocity: 0.8, mods: [{ type: 'ornament', voice: 'kalimba', freq: noteFreq('G5') }] });
  tb[19].push({ voice: 'flute', freq: noteFreq('G4'), velocity: 0.5 });
  tb[31].push({ voice: 'glass', freq: noteFreq('E5'), velocity: 0.55, mods: [{ type: 'drone' }] });
  if (dense) { // 压力版：每拍再加三声带回声的钟音，必然顶到 32 个发声上限
    for (let i = 0; i < 32; i++) for (let k = 0; k < 3; k++) tb[i].push({ voice: 'bell', freq: PENT[(i + k * 3) % 11], velocity: 0.6, mods: ['octaveUp', { type: 'echo', count: 2 }], pan: (k - 1) * 0.5 });
  }
  return tb;
}
let loopHandle = null;
$('loopStart').onclick = () => {
  if (!audio.unlocked) return;
  if (loopHandle) loopHandle.stop();
  const step = +$('loopRev').value / 32;
  loopHandle = audio.scheduleLoop(loopTable(), step, audio.now() + 0.1);
  loopHandle.onStep = (i) => { $('loopPos').textContent = `第 ${i + 1} / 32 拍`; };
};
$('loopStop').onclick = () => { if (loopHandle) loopHandle.stop(); loopHandle = null; $('loopPos').textContent = ''; };
$('loopRev').onchange = () => { if (loopHandle) loopHandle.setStepSeconds(+$('loopRev').value / 32); };

(function statLoop() {
  const s = audio.stats();
  $('stat').textContent = s
    ? `状态：${audio.context.state} · 活跃发声数 ${s.active} / 32 · 池中 ${s.pool} · 持续音 ${s.drones} / 2 · 已偷音 ${s.stolen} · 采样率 ${audio.context.sampleRate}`
    : '未开启';
  requestAnimationFrame(statLoop);
})();

// ================= 自检 =================
const SR = 48000;
const db = (x) => 20 * Math.log10(Math.max(x, 1e-12));
const r1 = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : x);
const r3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : x);

async function render(dur, setup, { raw = false } = {}) {
  const ctx = new OfflineAudioContext(2, Math.ceil(dur * SR), SR);
  const eng = createEngine(ctx, { raw, manual: true, volume: 1 });
  setup(eng, ctx);
  const t = performance.now();
  const buf = await ctx.startRendering();
  (window.__renderLog ||= []).push([dur, raw, Math.round(performance.now() - t)]);
  return { L: buf.getChannelData(0), R: buf.getChannelData(1), eng };
}
function levels(L, R, t0 = 0, t1 = Infinity) {
  let nan = 0, peak = 0, ss = 0, n = 0;
  const a = Math.floor(t0 * SR), b = Math.min(L.length, Math.floor(t1 * SR));
  for (let i = 0; i < L.length; i++) {
    const x = L[i], y = R[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) { nan++; continue; }
    const m = Math.max(Math.abs(x), Math.abs(y));
    if (m > peak) peak = m;
    if (i >= a && i < b) { ss += x * x + y * y; n += 2; }
  }
  return { nan, peak, peakDb: db(peak), rmsDb: db(Math.sqrt(ss / Math.max(1, n))) };
}
function envelope(ch, ms = 1) {
  const w = Math.round((SR * ms) / 1000), n = Math.floor(ch.length / w), e = new Float32Array(n);
  for (let k = 0; k < n; k++) { let m = 0; for (let i = k * w; i < (k + 1) * w; i++) { const a = Math.abs(ch[i]); if (a > m) m = a; } e[k] = m; }
  return e;
}
function timing(ch, t0) {
  const e = envelope(ch, 1);
  let pk = 0, pi = 0;
  for (let k = 0; k < e.length; k++) if (e[k] > pk) { pk = e[k]; pi = k; }
  let a90 = pi;
  for (let k = Math.floor(t0 * 1000); k <= pi; k++) if (e[k] >= pk * 0.9) { a90 = k; break; }
  let last = pi;
  for (let k = e.length - 1; k > pi; k--) if (e[k] >= pk * 0.001) { last = k; break; }
  const tooLong = last >= e.length - 30;
  return { attack: (a90 + 1) / 1000 - t0, decay60: tooLong ? Infinity : (last - pi) / 1000, env: e, peak: pk };
}
const envMaxDb = (e, a, b) => { let m = 0; for (let k = Math.floor(a * 1000); k < Math.min(e.length, Math.floor(b * 1000)); k++) m = Math.max(m, e[k]); return db(m); };
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang), h = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < h; k++) {
        const a = i + k, b = a + h;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
function spectrum(ch, start, N = 8192) {
  const re = new Float64Array(N), im = new Float64Array(N), s = Math.floor(start * SR);
  for (let i = 0; i < N; i++) re[i] = (ch[s + i] || 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  fft(re, im);
  const mag = new Float64Array(N / 2);
  for (let k = 0; k < N / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
  return { mag, N };
}
function peakFreq({ mag, N }, fmin = 40, fmax = 12000) {
  const k0 = Math.ceil((fmin * N) / SR), k1 = Math.floor((fmax * N) / SR);
  let bk = k0;
  for (let k = k0; k <= k1; k++) if (mag[k] > mag[bk]) bk = k;
  const a = Math.log(mag[bk - 1] + 1e-12), b = Math.log(mag[bk] + 1e-12), c = Math.log(mag[bk + 1] + 1e-12);
  const d = (a - c) / (2 * (a - 2 * b + c) || 1);
  return ((bk + (Number.isFinite(d) ? d : 0)) * SR) / N;
}
function bandDb({ mag, N }, f, cents = 40) {
  const lo = Math.floor((f * 2 ** (-cents / 1200) * N) / SR), hi = Math.ceil((f * 2 ** (cents / 1200) * N) / SR);
  let m = 0;
  for (let k = lo; k <= hi; k++) m = Math.max(m, mag[k] || 0);
  return db(m);
}
const cents = (f, g) => 1200 * Math.log2(f / g);

// 每种音色的设计目标（起音上限秒、-60dB 衰减区间秒、频谱窗口起点与长度）
const SPEC = {
  bell: { atk: 0.01, dec: [1.5, 2.5], fft: [0.1, 8192] },
  marimba: { atk: 0.01, dec: [0.5, 1.5], fft: [0.08, 8192] },
  kalimba: { atk: 0.01, dec: [0.8, 1.8], fft: [0.1, 8192] },
  block: { atk: 0.005, dec: [0.08, 0.4], fft: [0.004, 4096] },
  celesta: { atk: 0.012, dec: [1.0, 2.0], fft: [0.1, 8192] },
  brush: { atk: 0.04, dec: [0.1, 0.5], fft: null },
  drop: { atk: 0.01, dec: [0.3, 0.9], fft: [0.12, 4096] },
  flute: { atk: 0.15, atkMin: 0.03, dec: [0.6, 1.6], fft: [0.2, 8192] },
  glock: { atk: 0.005, dec: [0.4, 1.2], fft: [0.03, 4096] },
  thump: { atk: 0.012, dec: [0.2, 0.8], fft: [0.06, 4096] },
  glass: { atk: 0.005, dec: [0.4, 1.0], fft: [0.04, 4096] },
};
const T0 = 0.05;
const C4 = noteFreq('C4');
const baseFreq = (v) => C4 * oct(v);

async function measureOne(label, trig, { dur = 3, expectF = null, fftAt = [0.1, 8192] } = {}) {
  const full = await render(dur, (e) => trig(e));
  const raw = await render(dur, (e) => trig(e), { raw: true });
  const lv = levels(full.L, full.R, T0, T0 + 1);
  const rawLv = levels(raw.L, raw.R);
  const tm = timing(raw.L, T0);
  const row = { label, nan: lv.nan + rawLv.nan, peakDb: r1(lv.peakDb), rmsDb: r1(lv.rmsDb), attackMs: r1(tm.attack * 1000), decay60: r3(tm.decay60) };
  let sp = null;
  if (fftAt) {
    sp = spectrum(raw.L, T0 + fftAt[0], fftAt[1]);
    if (expectF) { row.f0 = r1(peakFreq(sp)); row.expectF = r1(expectF); row.cents = r1(cents(row.f0, expectF)); }
  }
  return { row, raw, full, tm, sp };
}

async function runAudioCheck() {
  const t0 = performance.now();
  const voices = [];
  const plain = {};
  // 1. 十一种音色
  for (const v of VOICE_NAMES) {
    const s = SPEC[v];
    const f = baseFreq(v);
    const m = await measureOne(v, (e) => e.trigger({ voice: v, freq: f, velocity: 0.8, when: T0 }), { expectF: s.fft ? f : null, fftAt: s.fft });
    const r = m.row;
    const fails = [];
    if (r.nan) fails.push('NaN');
    if (r.peakDb >= 0) fails.push('削波');
    if (r.attackMs / 1000 > s.atk) fails.push('起音太慢');
    if (s.atkMin && r.attackMs / 1000 < s.atkMin) fails.push('起音太快');
    if (!(r.decay60 >= s.dec[0] && r.decay60 <= s.dec[1])) fails.push(`衰减不在 ${s.dec[0]}–${s.dec[1]}s`);
    if (s.fft && Math.abs(r.cents) > 50) fails.push('基频不对');
    r.target = `起音≤${s.atk * 1000}ms 衰减${s.dec[0]}–${s.dec[1]}s${s.fft ? '' : ' 无音高'}`;
    r.pass = fails.length === 0;
    r.note = fails.join('，');
    voices.push(r);
    plain[v] = m;
  }

  // 2. 修饰（新的固定开关）
  const mods = [];
  const bellF = C4;
  const sp0 = (m) => spectrum(m.raw.L, T0 + 0.1, 8192);
  const plainBellSp = sp0(plain.bell);
  const bellEnv = plain.bell.tm.env;
  async function modRow(label, trig, check, opts) {
    const m = await measureOne(label, trig, opts);
    const r = m.row;
    const [ok, evidence] = check(m);
    const fails = [];
    if (r.nan) fails.push('NaN');
    if (r.peakDb >= 0) fails.push('削波');
    if (!ok) fails.push('修饰效果未达标');
    r.evidence = evidence;
    r.pass = fails.length === 0;
    r.note = fails.join('，');
    mods.push(r);
    return m;
  }
  const E4 = noteFreq('E4'), G4 = bellF * 2 ** (7 / 12);
  await modRow('bell + third(E4)', (e) => e.trigger({ voice: 'bell', freq: bellF, velocity: 0.8, when: T0, mods: [{ type: 'third', freq: E4 }] }), (m) => {
    const s = sp0(m); const up = bandDb(s, E4) - bandDb(plainBellSp, E4); const rel = bandDb(s, E4) - bandDb(s, bellF);
    return [up > 10 && rel < -3 && rel > -10, `E4 处 +${r1(up)} dB；三度比原音 ${r1(rel)} dB`];
  });
  await modRow('bell + fifth', (e) => e.trigger({ voice: 'bell', freq: bellF, velocity: 0.8, when: T0, mods: ['fifth'] }), (m) => {
    const s = sp0(m); const up = bandDb(s, G4) - bandDb(plainBellSp, G4); const rel = bandDb(s, G4) - bandDb(s, bellF);
    return [up > 10 && rel < -3 && rel > -10, `G4 处 +${r1(up)} dB；五度比原音 ${r1(rel)} dB`];
  });
  await modRow('bell + octaveUp', (e) => e.trigger({ voice: 'bell', freq: bellF, velocity: 0.8, when: T0, mods: ['octaveUp'] }), (m) => {
    const s = sp0(m); const up = bandDb(s, bellF * 2) - bandDb(plainBellSp, bellF * 2); const ratio = m.row.decay60 / plain.bell.row.decay60;
    return [up > 6 && ratio < 0.8, `C5 处 +${r1(up)} dB；衰减为原来的 ${r3(ratio)}`];
  });
  await modRow('bell + octaveDown', (e) => e.trigger({ voice: 'bell', freq: bellF, velocity: 0.8, when: T0, mods: ['octaveDown'] }), (m) => {
    const s = sp0(m); const up = bandDb(s, bellF / 2) - bandDb(plainBellSp, bellF / 2);
    return [up > 10, `C3 处 +${r1(up)} dB`];
  });
  await modRow('bell + sustain(0.5s)', (e) => e.trigger({ voice: 'bell', freq: bellF, velocity: 0.8, when: T0, mods: [{ type: 'sustain', seconds: 0.5 }] }), (m) => {
    const d = envMaxDb(m.tm.env, T0 + 0.5, T0 + 0.52) - envMaxDb(bellEnv, T0 + 0.5, T0 + 0.52);
    return [d > 4, `第 0.5 秒电平比原来高 ${r1(d)} dB`];
  });
  await modRow('block + sustain(0.5s)', (e) => e.trigger({ voice: 'block', freq: C4, velocity: 0.8, when: T0, mods: [{ type: 'sustain', seconds: 0.5 }] }), (m) => {
    return [m.row.decay60 > plain.block.row.decay60 + 0.3, `衰减 ${plain.block.row.decay60}s → ${m.row.decay60}s`];
  }, { fftAt: null });
  await modRow('bell + echo(2次,0.5s)', (e) => e.trigger({ voice: 'bell', freq: bellF, velocity: 0.8, when: T0, mods: [{ type: 'echo', count: 2, intervalSeconds: 0.5 }] }), (m) => {
    const d1 = envMaxDb(m.tm.env, T0 + 0.5, T0 + 0.56) - envMaxDb(bellEnv, T0 + 0.5, T0 + 0.56);
    const d2 = envMaxDb(m.tm.env, T0 + 1.0, T0 + 1.06) - envMaxDb(bellEnv, T0 + 1.0, T0 + 1.06);
    const lvl1 = envMaxDb(m.tm.env, T0 + 0.5, T0 + 0.56) - db(m.tm.peak);
    return [d1 > 5 && d2 > 3, `第1次回声处 +${r1(d1)} dB（距主音峰 ${r1(lvl1)} dB），第2次 +${r1(d2)} dB`];
  }, { dur: 3 });
  await modRow('brush + timbre→drop', (e) => e.trigger({ voice: 'brush', freq: C4, velocity: 0.8, when: T0, mods: [{ type: 'timbre', voice: 'drop' }] }), (m) => {
    return [Math.abs(m.row.cents) < 50, `原为无音高噪声，现基频 ${m.row.f0} Hz`];
  }, { expectF: C4, fftAt: SPEC.drop.fft });
  await modRow('drop + timbre→glass', (e) => e.trigger({ voice: 'drop', freq: C4, velocity: 0.8, when: T0, mods: [{ type: 'timbre', voice: 'glass' }] }), (m) => {
    return [Math.abs(m.row.cents) < 50 && m.row.decay60 <= 1.0, `基频 ${m.row.f0} Hz，衰减 ${m.row.decay60}s`];
  }, { expectF: C4, fftAt: SPEC.glass.fft });
  await modRow('glass + drone(2s)', (e) => e.trigger({ voice: 'glass', freq: noteFreq('E5'), velocity: 0.8, when: T0, mods: [{ type: 'drone', seconds: 2 }] }), (m) => {
    const d = envMaxDb(m.tm.env, T0 + 2.0, T0 + 2.1) - envMaxDb(plain.glass.tm.env, T0 + 2.0, T0 + 2.1);
    const lvl = envMaxDb(m.tm.env, T0 + 2.0, T0 + 2.1) - db(m.tm.peak);
    return [d > 10, `第 2 秒仍有 ${r1(lvl)} dB（相对主音峰），比无持续音高 ${r1(d)} dB`];
  }, { fftAt: null });
  await modRow('thump + ornament(0.25s,bell)', (e) => e.trigger({ voice: 'thump', freq: noteFreq('C3'), velocity: 0.8, when: T0, mods: [{ type: 'ornament', delaySeconds: 0.25, voice: 'bell', freq: noteFreq('G5') }] }), (m) => {
    const d = envMaxDb(m.tm.env, T0 + 0.25, T0 + 0.4) - envMaxDb(plain.thump.tm.env, T0 + 0.25, T0 + 0.4);
    const pre = envMaxDb(m.tm.env, T0 + 0.2, T0 + 0.245) - envMaxDb(plain.thump.tm.env, T0 + 0.2, T0 + 0.245);
    return [d > 6 && Math.abs(pre) < 1, `0.25 秒前无变化（${r1(pre)} dB），之后 +${r1(d)} dB`];
  }, { fftAt: null });
  // 混合写法：三度 + 五度 + 高八度（水 + 光 + 冷 = 三和弦加高八度）
  await modRow('bell + third+fifth+octaveUp', (e) => e.trigger({ voice: 'bell', freq: bellF, velocity: 0.8, when: T0, mods: [{ type: 'third', freq: E4 }, 'fifth', 'octaveUp'] }), (m) => {
    const s = sp0(m); const a = [E4, G4, bellF * 2].map((f) => r1(bandDb(s, f) - bandDb(s, bellF)));
    return [a.every((x) => x > -12 && x < -2), `E4/G4/C5 相对根音 ${a.join(' / ')} dB`];
  });
  // 温暖混响：用一声 0.15 秒的木鱼，比较总线输出在 0.4–1.4 秒（音本身已经没了）的混响尾巴
  {
    const t1 = 1.0; // 打开后过 1 秒再敲（开关本身有 0.15 秒的渐入）
    const trig = (warm) => (e) => { if (warm) e.setWarmReverb(true); e.trigger({ voice: 'block', freq: C4, velocity: 0.8, when: t1 }); };
    const off = await render(3.5, trig(false));
    const on = await render(3.5, trig(true));
    const lOff = levels(off.L, off.R, t1 + 0.35, t1 + 1.35), lOn = levels(on.L, on.R, t1 + 0.35, t1 + 1.35);
    const lAll = levels(on.L, on.R, t1, t1 + 1);
    const d = lOn.rmsDb - lOff.rmsDb;
    mods.push({ label: 'setWarmReverb(true)（木鱼）', nan: lAll.nan, peakDb: r1(lAll.peakDb), rmsDb: r1(lAll.rmsDb), attackMs: '', decay60: '', evidence: `音停后 0.35–1.35 秒的混响尾巴 RMS ${r1(lOff.rmsDb)} → ${r1(lOn.rmsDb)} dB（+${r1(d)}）`, pass: d > 6 && lAll.peakDb < 0 && !lAll.nan, note: '' });
  }
  // 持续音全局上限：0.05 / 0.35 / 0.65 秒依次起三个 4 秒持续音
  {
    let cnt = null;
    const r = await render(3, (e) => {
      ['C5', 'E5', 'G5'].forEach((n, i) => e.trigger({ voice: 'glass', freq: noteFreq(n), velocity: 0.8, when: T0 + i * 0.3, mods: [{ type: 'drone', seconds: 4 }] }));
      cnt = [0.2, 0.5, 1.2].map((t) => e.activeDronesAt(t));
    });
    const lv = levels(r.L, r.R, T0, T0 + 1);
    mods.push({ label: '持续音上限（起 3 个）', nan: lv.nan, peakDb: r1(lv.peakDb), rmsDb: r1(lv.rmsDb), attackMs: '', decay60: '', evidence: `0.2/0.5/1.2 秒时同时在响的持续音：${cnt.join(' / ')}`, pass: cnt[2] === 2 && cnt[1] === 2 && !lv.nan && lv.peakDb < 0, note: '' });
  }

  // 3. 效果音
  const fxRows = [];
  for (const n of FX_NAMES) {
    const m = await measureOne('fx:' + n, (e) => e.fx(n, { when: T0, ...(n === 'glissUp' ? { freqs: ['C5', 'E5', 'G5', 'C6'].map(noteFreq) } : {}) }), { dur: n === 'wonder' ? 5 : 3, fftAt: null });
    const r = m.row;
    r.pass = !r.nan && r.peakDb < 0;
    r.note = r.pass ? '' : (r.nan ? 'NaN' : '削波');
    fxRows.push(r);
  }

  // 4. 压力：16 个音同时触发（力度 1，每个都叠三度 + 五度 + 高八度），以及 32 个钟音 + 回声
  const stress = [];
  {
    const evs = STRESS16();
    const full = await render(3, (e) => { for (const ev of evs) e.trigger({ ...ev, when: T0 }); });
    const raw = await render(3, (e) => { for (const ev of evs) e.trigger({ ...ev, when: T0 }); }, { raw: true });
    const lv = levels(full.L, full.R, T0, T0 + 1), lr = levels(raw.L, raw.R);
    stress.push({ label: '16 音同时（力度1，各叠3层）', nan: lv.nan, peakDb: r1(lv.peakDb), rmsDb: r1(lv.rmsDb), prePeakDb: r1(lr.peakDb), pass: !lv.nan && lv.peakDb < 0 });
    const full32 = await render(3, (e) => { for (let i = 0; i < 32; i++) e.trigger({ voice: 'bell', freq: PENT[i % 11], velocity: 1, when: T0, mods: ['octaveUp', 'fifth', { type: 'echo', count: 2, intervalSeconds: 0.4 }] }); });
    const raw32 = await render(3, (e) => { for (let i = 0; i < 32; i++) e.trigger({ voice: 'bell', freq: PENT[i % 11], velocity: 1, when: T0, mods: ['octaveUp', 'fifth', { type: 'echo', count: 2, intervalSeconds: 0.4 }] }); }, { raw: true });
    const l3 = levels(full32.L, full32.R, T0, T0 + 1), r3_ = levels(raw32.L, raw32.R);
    stress.push({ label: '32 钟音同时 + 五度 + 高八度 + 2 次回声', nan: l3.nan, peakDb: r1(l3.peakDb), rmsDb: r1(l3.rmsDb), prePeakDb: r1(r3_.peakDb), stolen: full32.eng.stats().stolen, pass: !l3.nan && l3.peakDb < 0 });
  }

  // 5. 循环调度 60 秒（离线渲染 + 每 0.1 秒手动推一次调度器，和实时版同一套代码）
  const loop = await loopTest(60, 9 / 32, true);

  // 6. 十二平均律
  const et = { A4: mtof(69), C4: r3(noteFreq('C4')), A5: noteFreq('A5'), 'F#3': r3(noteFreq('F#3')) };
  et.pass = et.A4 === 440 && Math.abs(et.C4 - 261.626) < 0.001 && et.A5 === 880;

  const all = [...voices, ...mods, ...fxRows, ...stress];
  const result = {
    sampleRate: SR, voices, mods, fx: fxRows, stress, loop, et,
    pass: all.every((r) => r.pass) && loop.pass && et.pass,
    failed: all.filter((r) => !r.pass).map((r) => r.label).concat(loop.pass ? [] : ['loop60']).concat(et.pass ? [] : ['ET']),
    ms: Math.round(performance.now() - t0),
  };
  window.__audioCheck = result;
  return result;
}

async function loopTest(dur, step, dense) {
  const ctx = new OfflineAudioContext(2, Math.ceil(dur * SR), SR);
  const eng = createEngine(ctx, { manual: true, volume: 1 });
  const rec = [];
  let tNext = 0.1;
  const errors = [];
  const hook = () => {
    try {
      eng.tick();
      const s = eng.stats();
      rec.push({ t: ctx.currentTime, active: s.active, pool: s.pool, drones: s.drones });
    } catch (e) {
      if (errors.length < 5) errors.push(String(e && e.stack || e));
    }
    tNext += 0.1;
    if (tNext < dur - 0.05) ctx.suspend(tNext).then(hook);
    window.__loopProgress = ctx.currentTime;
    ctx.resume();
  };
  ctx.suspend(tNext).then(hook);
  eng.scheduleLoop(loopTable(dense), step, 0.05);
  const buf = await ctx.startRendering();
  const lv = levels(buf.getChannelData(0), buf.getChannelData(1));
  const windows = [];
  for (let w = 0; w < dur; w += 10) {
    const xs = rec.filter((r) => r.t >= w && r.t < w + 10);
    if (!xs.length) continue;
    windows.push({
      from: w, to: w + 10,
      maxActive: Math.max(...xs.map((r) => r.active)),
      meanActive: r1(xs.reduce((s, r) => s + r.active, 0) / xs.length),
      maxPool: Math.max(...xs.map((r) => r.pool)),
      maxDrones: Math.max(...xs.map((r) => r.drones)),
    });
  }
  const st = eng.stats();
  const w1 = windows[1] || windows[0], wl = windows[windows.length - 1];
  const maxActive = Math.max(...windows.map((w) => w.maxActive));
  const maxDrones = Math.max(...windows.map((w) => w.maxDrones));
  const pass = !errors.length && !lv.nan && lv.peakDb < 0 && maxActive <= 32 && maxDrones <= 2 && wl.meanActive <= w1.meanActive + 1.5 && wl.maxPool <= w1.maxPool + 4;
  if (errors.length) console.error('loop errors', errors.join(' || '));
  return { errors, seconds: dur, stepSeconds: r3(step), dense, peakDb: r1(lv.peakDb), nan: lv.nan, windows, created: st.created, stolen: st.stolen, finalPool: st.pool, maxActive, maxDrones, pass };
}
window.__runAudioCheck = runAudioCheck;
window.__loopTest = (d = 10, s = 9 / 32, dense = true) => loopTest(d, s, dense);

// ---------------- 自检结果表 ----------------
function table(rows, cols) {
  const head = cols.map((c) => `<th>${c[1]}</th>`).join('');
  const body = rows.map((r) => `<tr>${cols.map(([k]) => {
    let v = r[k];
    if (k === 'pass') return `<td class="${v ? 'ok' : 'bad'}">${v ? '通过' : '不通过'}</td>`;
    if (v === Infinity) v = '>3s';
    return `<td>${v ?? ''}</td>`;
  }).join('')}</tr>`).join('');
  return `<table><tr>${head}</tr>${body}</table>`;
}
$('check').onclick = async () => {
  $('checkMsg').textContent = '渲染中…';
  const r = await runAudioCheck();
  $('checkMsg').innerHTML = `${r.pass ? '<span class="ok">全部通过</span>' : `<span class="bad">不通过：${r.failed.join('、')}</span>`} · 用时 ${r.ms} ms · 结果在 window.__audioCheck`;
  const base = [['label', '项目'], ['nan', 'NaN'], ['peakDb', '峰值 dBFS'], ['rmsDb', 'RMS 前1秒 dBFS']];
  $('checkOut').innerHTML =
    '<h2>音色</h2>' + table(r.voices, [...base, ['attackMs', '起音 ms'], ['decay60', '衰减到-60dB 秒'], ['f0', '实测基频'], ['expectF', '目标'], ['cents', '偏差 音分'], ['target', '设计目标'], ['pass', '结果'], ['note', '说明']]) +
    '<h2>修饰</h2>' + table(r.mods, [...base, ['attackMs', '起音 ms'], ['decay60', '衰减 秒'], ['evidence', '证据'], ['pass', '结果'], ['note', '说明']]) +
    '<h2>效果音</h2>' + table(r.fx, [...base, ['attackMs', '起音 ms'], ['decay60', '衰减 秒'], ['pass', '结果']]) +
    '<h2>压力</h2>' + table(r.stress, [...base, ['prePeakDb', '压限前峰值'], ['stolen', '偷音次数'], ['pass', '结果']]) +
    `<h2>循环 60 秒（每拍 ${r.loop.stepSeconds}s，压力版事件表）</h2>` + table(r.loop.windows, [['from', '起'], ['to', '止'], ['maxActive', '最大活跃'], ['meanActive', '平均活跃'], ['maxPool', '池最大'], ['maxDrones', '持续音最大']]) +
    `<div>峰值 ${r.loop.peakDb} dBFS · NaN ${r.loop.nan} · 共发声 ${r.loop.created} · 偷音 ${r.loop.stolen} · 结束时池中 ${r.loop.finalPool} · <span class="${r.loop.pass ? 'ok' : 'bad'}">${r.loop.pass ? '通过' : '不通过'}</span></div>` +
    `<h2>十二平均律</h2><div>A4 = ${r.et.A4} Hz · C4 = ${r.et.C4} Hz · A5 = ${r.et.A5} Hz · F#3 = ${r.et['F#3']} Hz · <span class="${r.et.pass ? 'ok' : 'bad'}">${r.et.pass ? '通过' : '不通过'}</span></div>`;
};
