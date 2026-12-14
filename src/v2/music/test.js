// v2 音乐自测页的脚本。也给 selftest.mjs（puppeteer）用：window.__boot / __runRealtime / __runOffline。
import { createAudio } from '../../audio/index.js';
import { createMusic as createMusic0 } from './index.js';
// 网址 ?fusion=1 / 12 / 123：整页的 createMusic 默认带上音色融合（selftest 用 FUSION=… 把 A–F 段在融合开着时再跑一遍）
const FUSION_Q = new URLSearchParams(location.search).get('fusion');
const createMusic = (a, o = {}) => createMusic0(a, o.fusion === undefined && FUSION_Q != null ? { ...o, fusion: FUSION_Q } : o);
import { STEPS, stepTheta } from './score.js';

const TAU = Math.PI * 2;
const norm = (a) => ((a % TAU) + TAU) % TAU;

// —— 合成的谱 ——
export function scoreA() {
  return {
    speed: 1,
    ground: {
      sample(r, th) {
        const a = norm(th);
        if (a > 1.55 * Math.PI && a < 1.6 * Math.PI && r > 3 && r < 5.5) return { type: 'water', terrace: false }; // 细溪
        if (a < 0.5 * Math.PI) return { type: a < 0.2 * Math.PI && r < 3 ? 'flower' : 'grass', terrace: r < 2.2 };
        if (a < Math.PI) return { type: 'snow', terrace: false };
        if (a < 1.25 * Math.PI) return { type: r < 5 ? 'water' : 'grass', terrace: false };
        if (a > 1.8 * Math.PI) return { type: 'grass', terrace: false };
        return { type: 'none', terrace: false };
      },
    },
    props: [
      { id: 't1', kind: 'tree', step: 2, band: 1 },
      { id: 's1', kind: 'stone', step: 5, band: 3 },
      { id: 'l1', kind: 'lamp', step: 11, band: 5 },
      { id: 'm1', kind: 'snowman', step: 12, band: 5 },
      { id: 't2', kind: 'tree', step: 18, band: 2 },
      { id: 's2', kind: 'stone', step: 21, band: 0 },
      { id: 'm2', kind: 'snowman', step: 25, band: 6 },
      { id: 'l2', kind: 'lamp', step: 29, band: 7 },
    ],
  };
}
export function scoreB() {
  return { speed: 1, ground: { sample: (r, th) => ({ type: norm(th) < 1.5 * Math.PI ? 'snow' : 'none', terrace: false }) },
    props: [{ id: 'm1', kind: 'snowman', step: 0, band: 3 }, { id: 'l1', kind: 'lamp', step: 8, band: 6 }, { id: 't1', kind: 'tree', step: 16, band: 2 }, { id: 's1', kind: 'stone', step: 24, band: 4 }] };
}
export function scoreEmpty() { return { speed: 1, ground: { sample: () => ({ type: 'none', terrace: false }) }, props: [] }; }
// 自测用：空地 + 只有苔石落在奇数拍（滴答在偶数拍），方便量真实起音
export function scoreSparse() {
  return { speed: 1, ground: { sample: () => ({ type: 'none', terrace: false }) },
    props: [3, 11, 19, 27].map((s, i) => ({ id: 'x' + i, kind: 'stone', step: s, band: i * 2 })) };
}

// —— 实时 ——
let audio = null, music = null, analyser = null, peakLog = [], evLog = [], posLog = [], stateLog = [];
const logEl = document.getElementById('log'), hud = document.getElementById('hud');
const lines = [];
function print(s) { lines.push(s); if (lines.length > 400) lines.shift(); if (logEl) { logEl.textContent = lines.join('\n'); logEl.scrollTop = logEl.scrollHeight; } }

export async function boot() {
  if (music) return true;
  audio = createAudio();
  const ok = await audio.unlock();
  if (!ok) return false;
  music = createMusic(audio);
  analyser = audio.context.createAnalyser();
  analyser.fftSize = 2048;
  music.output.connect(analyser);
  music.setScore(scoreA());
  music.onEvent((e) => {
    const now = audio.now();
    const rec = { ...e, posWhen: music.pos(e.when), rateWhen: music.rate(e.when), lead: e.when - now, at: now };
    evLog.push(rec);
    const tag = e.type === 'prop' ? `prop ${e.kind} id=${e.id} step=${e.step} band=${e.band}` : e.type === 'seg' ? `seg ${e.seg} ${e.ground} ${e.chord || '—'}${e.terrace ? ' 台地' : ''}` : e.type === 'stream' ? `stream band=${e.band}` : e.type === 'wind' ? `wind ${e.i + 1}/${e.n}` : e.type;
    print(`${e.when.toFixed(3)}  pos=${rec.posWhen.toFixed(3).padStart(8)}  提前${(rec.lead * 1000).toFixed(0).padStart(4)}ms  ${tag}`);
  });
  const buf = new Float32Array(analyser.fftSize);
  setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let p = 0; for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > p) p = a; }
    const t = audio.now();
    peakLog.push({ t, peak: p });
    posLog.push({ t, pos: music.pos(t) });
    const st = music.state;
    if (!stateLog.length || stateLog[stateLog.length - 1].state !== st) stateLog.push({ t, state: st });
  }, 20);
  requestAnimationFrame(draw);
  window.__music = music; window.__audio = audio;
  return true;
}

const dial = document.getElementById('dial');
function draw() {
  requestAnimationFrame(draw);
  if (!music || !dial) return;
  const t = audio.now(), p = music.pos(t);
  hud.textContent = `state=${music.state.padEnd(8)} pos=${p.toFixed(3).padStart(8)} 拍  速率=${music.rate(t).toFixed(3)} 拍/秒  audio=${t.toFixed(2)}s`;
  const g = dial.getContext('2d'), W = dial.width, c = W / 2, R = W * 0.45;
  g.clearRect(0, 0, W, W);
  g.save(); g.translate(c, c);
  // 经线在屏幕上方；pos = k 时第 k 拍转到线上
  g.rotate(-Math.PI / 2 + (p * TAU) / STEPS);
  const plan = music.plan;
  const col = { grass: '#5d8a4a', flower: '#d78fb4', snow: '#dfe6f0', water: '#4a7fa8', path: '#b89a6a', none: '#2a3350' };
  for (const s of plan.sectors) {
    g.beginPath(); g.moveTo(0, 0);
    g.arc(0, 0, R, -stepTheta(s.seg * 4 + 4) , -stepTheta(s.seg * 4), false);
    g.fillStyle = col[s.display]; g.globalAlpha = 0.35 + 0.6 * Math.min(1, s.cov + (s.type === 'none' ? 1 : 0)); g.fill();
  }
  g.globalAlpha = 1;
  for (const pr of plan.props) {
    const r = (R * (6.6 - (pr.band + 0.5) * 0.7)) / 7, a = -stepTheta(pr.step);
    g.beginPath(); g.arc(r * Math.cos(a), r * Math.sin(a), 6, 0, TAU); g.fillStyle = '#fff'; g.fill();
  }
  g.restore();
  g.strokeStyle = '#f2c76a'; g.lineWidth = 3; g.beginPath(); g.moveTo(c, c); g.lineTo(c, c - R - 8); g.stroke();
}

async function wind() { await boot(); await music.windUp(8); music.start(); }
const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = async () => { await boot(); fn(); }; };
on('wind', wind);
on('pause', () => music.pause());
on('resume', () => music.resume());
on('stop', () => music.stop());
on('scoreA', () => music.setScore(scoreA()));
on('scoreB', () => music.setScore(scoreB()));
on('scoreE', () => music.setScore(scoreEmpty()));
on('prev', () => music.preview('lamp', 6));
document.querySelectorAll('[data-sp]').forEach((b) => { b.onclick = async () => { await boot(); music.setSpeed(+b.dataset.sp); }; });

// —— 给 puppeteer：实时跑一段脚本，返回日志 ——
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
window.__boot = boot;
window.__runRealtime = async () => {
  await boot();
  evLog = []; peakLog = []; posLog = []; stateLog = [];
  const marks = {};
  marks.wind = audio.now();
  await music.windUp(8);
  marks.start = audio.now(); music.start();
  await sleep(7000);
  marks.pause = audio.now(); music.pause();
  await sleep(3500);
  marks.setScore = audio.now(); music.setScore(scoreB()); // 停着时换谱
  await sleep(500);
  marks.resume = audio.now(); music.resume();
  await sleep(4000);
  marks.setScore2 = audio.now(); music.setScore(scoreA()); // 转着时换谱：下一段生效
  await sleep(2000);
  marks.speed = audio.now(); music.setSpeed(2);
  await sleep(4000);
  marks.stop = audio.now(); music.stop();
  await sleep(3000);
  marks.end = audio.now();
  return { marks, events: evLog, peaks: peakLog, pos: posLog, states: stateLog };
};

// —— 给 puppeteer：离线渲染（手动推进时钟），量真实起音与 when 的差、暂停窗口的电平 ——
window.__runOffline = async () => {
  const sr = 44100, dur = 30;
  const oc = new OfflineAudioContext(2, sr * dur, sr);
  const m = createMusic({ context: oc }, { manual: true, mobile: false });
  await m.ready;
  m.setScore(scoreSparse());
  const evs = [];
  m.onEvent((e) => evs.push({ ...e, posWhen: m.pos(e.when), rateWhen: m.rate(e.when) }));
  const marks = {};
  const acts = [
    [0.2, () => { marks.wind = 0.2; m.windUp(8); }],
    [1.4, () => { marks.start = 1.4; m.start(); }],
    [9.0, () => { marks.pause = 9.0; m.pause(); }],
    [13.0, () => { marks.resume = 13.0; m.resume(); }],
    [18.0, () => { marks.speed = 18.0; m.setSpeed(2); }],
    [23.0, () => { marks.dense = 23.0; m.setScore(scoreA()); }],
    [27.0, () => { marks.stop = 27.0; m.stop(); }],
  ];
  let ai = 0;
  const states = [];
  for (let t = 0; t < dur - 0.3; t += 0.025) {
    m._setNow(t);
    while (ai < acts.length && acts[ai][0] <= t) acts[ai++][1]();
    m._tick();
    const st = m.state;
    if (!states.length || states[states.length - 1].state !== st) states.push({ t, state: st });
  }
  const buf = await oc.startRendering();
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const x = new Float32Array(L.length);
  let peak = 0;
  for (let i = 0; i < L.length; i++) { x[i] = 0.5 * (L[i] + R[i]); peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
  const rms = (a, b) => { const i0 = Math.max(0, Math.floor(a * sr)), i1 = Math.min(x.length, Math.floor(b * sr)); let s = 0; for (let i = i0; i < i1; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, i1 - i0)); };
  // 起音：when 前 30–5 ms 的 RMS 作底，when −10 ms 到 +30 ms 里第一个超过 6 倍底噪（且 > 1e-3）的采样
  const onsets = [];
  for (const e of evs) {
    if (e.type !== 'prop' && e.type !== 'tick') continue;
    if (e.when > 23.0) continue; // 只量稀疏段
    const base = rms(e.when - 0.03, e.when - 0.005);
    const thr = Math.max(base * 6, 1e-3);
    let on = null;
    for (let i = Math.floor((e.when - 0.01) * sr); i < Math.floor((e.when + 0.03) * sr); i++) if (Math.abs(x[i]) > thr) { on = i / sr; break; }
    onsets.push({ type: e.type, when: e.when, onset: on, d: on == null ? null : on - e.when });
  }
  return { marks, states, events: evs, onsets, peak, latency: m.latency,
    pausedRms: (() => { const ps = states.find((s) => s.state === 'paused'); const tp = ps ? ps.t : null; return tp == null ? null : { from: tp, to: 13.0, rms: rms(tp + 1.0, 13.0), rmsFirst: rms(tp + 0.4, tp + 1.0) }; })() };
};

// —— 给 puppeteer：一首歌（第六轮）+ 变奏与乐句衔接。离线 + 手动推进时钟，最快一档（9 秒一圈）：
//    第 1 首：拧满（4 圈），第 2 圈中途暂停再恢复、第 3 圈换一次速度再换回（渐慢要重排），一直放到发条走完停住；
//    第 2 首：停住 1 秒后再拧满，放到半路 stop（中途停：不收尾）；第 3 首：轻拧（1 圈），放到停住。
//    返回每个音（engine.trigger 的 role / 时刻 / 音高）、事件、三首歌的拍号、各圈 RMS / 峰值，交给 selftest.mjs 检查。
const midiOf = (f) => Math.round(69 + 12 * Math.log2(f / 440));
// v2s<k>_ = 指挥层的余音倍数包装（伴唱 / 低音 / 按密度），v2c_ = 梳齿起音层；都不改音色本体
const baseVoice = (v) => String(v).replace(/^(v2s\d+_)+/, '').replace(/^v2c_/, '');
window.__runVariations = async () => {
  const sr = 22050, dur = 110;
  const oc = new OfflineAudioContext(2, sr * dur, sr);
  const m = createMusic({ context: oc }, { manual: true, mobile: false });
  await m.ready;
  const plan = m.setScore({ ...scoreA(), speed: 2 });
  m.setSpeed(2);
  const notes = [], evs = [];
  const trig = m.engine.trigger;
  // pos 要在排程时就算：时钟会丢掉 2 秒前的分段，事后再算就不准了
  m.engine.trigger = (ev) => { const w = ev.when + m.latency; notes.push({ when: w, pos: m.pos(w), role: ev.role || null, voice: baseVoice(ev.voice), rawVoice: ev.voice, midi: midiOf(ev.freq), vel: ev.velocity }); return trig(ev); };
  m.onEvent((e) => evs.push({ ...e, posWhen: m.pos(e.when), rateWhen: m.rate(e.when) }));
  const marks = {}, states = [], songs = [], cross = {}, posLog = [];
  let phase = 0;
  for (let t = 0; t < dur - 0.5; t += 0.025) {
    m._setNow(t);
    const p = m.pos(t);
    posLog.push([+t.toFixed(3), p]);
    const S = songs[0];
    if (S) for (const q of [S.lapStart - 4, S.lapStart, S.lapStart + 32, S.lapStart + 64, S.lapStart + 96, S.end]) if (cross[q] == null && p >= q - 1e-9 && phase <= 7) cross[q] = t;
    if (phase === 0 && t >= 0.2) { m.start(); marks.start = t; songs.push(m.song); phase = 1; }
    else if (phase === 1 && p >= S.lapStart + 40) { m.pause(); marks.pause = t; phase = 2; }
    else if (phase === 2 && m.state === 'paused' && marks.paused == null) { marks.paused = t; }
    else if (phase === 2 && marks.paused != null && t >= marks.paused + 1.5) { m.resume(); marks.resume = t; phase = 3; }
    else if (phase === 3 && p >= S.lapStart + 70) { m.setSpeed(1); marks.speed1 = t; phase = 4; }
    else if (phase === 4 && p >= S.lapStart + 78) { m.setSpeed(2); marks.speed2 = t; phase = 5; }
    else if (phase === 5 && m.state === 'idle') { marks.idle1 = t; marks.idlePos1 = p; phase = 6; }
    else if (phase === 6 && t >= marks.idle1 + 1) { m.start(); marks.start2 = t; songs.push(m.song); phase = 7; }
    else if (phase === 7 && p >= songs[1].lapStart + 20) { m.stop(); marks.stop2 = t; phase = 8; }
    else if (phase === 8 && m.state === 'idle') { marks.idle2 = t; marks.idlePos2 = p; phase = 9; }
    else if (phase === 9 && t >= marks.idle2 + 0.5) { m.start({ laps: 1 }); marks.start3 = t; songs.push(m.song); phase = 10; }
    else if (phase === 10 && m.state === 'idle') { marks.idle3 = t; marks.idlePos3 = p; phase = 11; }
    m._tick();
    const st = m.state;
    if (!states.length || states[states.length - 1].state !== st) states.push({ t, state: st });
  }
  marks.finalPos = m.pos(dur - 0.6);
  const buf = await oc.startRendering();
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  let peak = 0;
  for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const S0 = songs[0];
  const seg = (a, b) => { const i0 = Math.floor(a * sr), i1 = Math.floor(b * sr); let s = 0, pk = 0; for (let i = i0; i < i1; i++) { s += 0.5 * (L[i] * L[i] + R[i] * R[i]); pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); } return { rms: Math.sqrt(s / Math.max(1, i1 - i0)), peak: pk }; };
  const lapLevels = [0, 1, 2, 3].map((j) => seg(cross[S0.lapStart + 32 * j], j < 3 ? cross[S0.lapStart + 32 * (j + 1)] : cross[S0.end]));
  // 同一个谱排两遍（不渲染），比对确定性
  const schedOnly = () => {
    const m3 = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true, mobile: false });
    m3.setScore({ ...scoreA(), speed: 2 }); m3.setSpeed(2);
    const out = []; const trig3 = m3.engine.trigger;
    m3.engine.trigger = (ev) => { out.push(`${ev.voice}:${midiOf(ev.freq)}:${m3.pos(ev.when + m3.latency).toFixed(4)}`); return trig3(ev); };
    for (let t = 0; t < 50; t += 0.025) { m3._setNow(t); if (t >= 0.2 && t < 0.3) m3.start(); m3._tick(); }
    m3.dispose(); return out;
  };
  const detA = schedOnly(), detB = schedOnly();
  // 空盒子（只有立件、没有地面）：变奏不该改变任何东西
  const m2 = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true, mobile: false });
  m2.setScore({ ...scoreSparse(), speed: 2 }); m2.setSpeed(2);
  const notes2 = [];
  const trig2 = m2.engine.trigger;
  m2.engine.trigger = (ev) => { notes2.push({ when: ev.when, pos: m2.pos(ev.when + m2.latency), role: ev.role || null, voice: baseVoice(ev.voice), midi: midiOf(ev.freq) }); return trig2(ev); };
  const segVar2 = [];
  m2.onEvent((e) => { if (e.type === 'seg' && e.seg === 0) segVar2.push(e.variation); });
  for (let t = 0; t < 45; t += 0.025) { m2._setNow(t); if (t >= 0.2 && m2.state === 'idle') m2.start(); m2._tick(); }
  return {
    marks, states, peak, notes, events: evs, stats: m.stats, songs, cross, lapLevels, posLog,
    determinism: { a: detA, b: detB },
    plan: { mode: plan.mode, tonic: plan.tonic, sectors: plan.sectors.map((s) => ({ chord: s.chord, borrow: s.borrow })), resolve: plan.resolve, bookend: plan.bookend, links: plan.links, props: plan.props.map((p) => ({ id: p.id, step: p.step, kind: p.kind })) },
    empty: { notes: notes2, segVar: segVar2 },
  };
};

// —— 给 puppeteer：M2（反应结果 → 音乐）。只排程、不渲染（OfflineAudioContext 只当时钟用），9 秒一圈 ——
//    用 test/fakeResult.js 手写的 Result（不依赖 A 线的求值器）。返回每个音、事件、计划，交给 selftest.mjs 的 D 部分检查。
window.__runM2 = async () => {
  const { m2Box, coverBox } = await import('./test/fakeResult.js');
  const { allowedPcs, CH } = await import('./score.js');
  const sr = 22050;
  function run(score, { mobile = false, laps = 4, until = 80, actions = [] } = {}) {
    const m = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true, mobile });
    const plan = m.setScore(score); m.setSpeed(2);
    const notes = [], evs = [];
    const trig = m.engine.trigger;
    m.engine.trigger = (ev) => { const w = ev.when + m.latency; notes.push({ when: w, pos: +m.pos(w).toFixed(4), role: ev.role || null, voice: baseVoice(ev.voice), rawVoice: ev.voice, midi: midiOf(ev.freq), vel: ev.velocity }); return trig(ev); };
    m.onEvent((e) => evs.push({ ...e, pos: +m.pos(e.when).toFixed(4) }));
    let song = null, ai = 0, ws = null;
    for (let t = 0; t < until; t += 0.025) {
      m._setNow(t);
      if (!song && t >= 0.2) { m.start({ laps }); song = m.song; }
      const p = m.pos(t);
      while (song && ai < actions.length && p >= song.lapStart + actions[ai].at) { actions[ai].fn(m, t); ai++; }
      if (song && !ws && p >= song.lapStart + 70) ws = m.wonderSound;   // 第 3 圈里看一眼奇观的声音开着没有
      if (song && m.state === 'idle' && t > 1) break;
      m._tick();
    }
    const out = { notes, events: evs, song, stats: m.stats, opened: m.opened, latch: m.modeLatch, wonderSound: ws, wonderSoundAfter: m.wonderSound,
      plan: { mode: plan.mode, cover: plan.cover, sectors: plan.sectors.map((s) => ({ type: s.type, chord: s.chord || s.ctxChord, painted: !!s.chord, borrow: s.borrow })),
        follows: plan.follows.flat().map((x) => ({ id: x.id, rid: x.rid, step: x.step, dt: x.dt, midi: x.midi, voice: x.voice })),
        decor: plan.decor.map((a, i) => a.map((x) => ({ i, dt: x.dt, rid: x.rid, midi: x.midi, id: x.id }))).flat(),
        props: plan.props.map((p) => ({ id: p.id, kind: p.kind, step: p.step, band: p.band, st: [...p.st] })),
        snowOn: plan.snowOn, links: plan.links } };
    m.dispose();
    return out;
  }
  const allowed = {};
  for (const mode of ['major', 'minor']) for (const ch of Object.keys(CH)) allowed[mode + ':' + ch] = [...allowedPcs(ch, mode)];
  const base = run(m2Box().score);
  const mobile = run(m2Box().score, { mobile: true });
  const again = run(m2Box().score);
  const festive = run(m2Box({ top: 'festive' }).score);
  const aurora = run(m2Box({ top: 'aurora' }).score);
  const sproutGift = run(m2Box({ content: 'sprout' }).score, { laps: 1 });
  // 调式：小调盒（雪 18 条线、草 12 条），第 2 圈第 10 拍换成雪 12 / 草 18（草多 → 大调），应在第 3 圈开头才换；
  // 再在第 3 圈第 10 拍换成雪 15.5 / 草 15（雪多 1.6%，在 3% 回差以内）→ 保持大调
  const covers = [];
  const flip = run(coverBox(18, 12).score, { actions: [
    { at: 32 + 10, fn: (m) => { covers.push(m.setScore(coverBox(12, 18).score).cover); } },
    { at: 64 + 10, fn: (m) => { covers.push(m.setScore(coverBox(15, 15, true).score).cover); } },
  ] });
  flip.covers = covers;
  // 揭晓音：停着时立即响（先旧后新）；谱还没到时先排着，setScore 后补放
  const rv = (() => {
    const m = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true });
    const notes = [];
    const trig = m.engine.trigger;
    m.engine.trigger = (ev) => { notes.push({ when: ev.when + m.latency, role: ev.role, voice: baseVoice(ev.voice), midi: midiOf(ev.freq) }); return trig(ev); };
    m._setNow(1.0);
    const r0 = m.reveal({ rid: 'N17', key: 'N17:2', anchor: 2 });   // 还没有谱
    const n0 = notes.length;
    m.setScore(m2Box().score);
    const nQueued = notes.length - n0;
    m._setNow(3.0);
    const before = notes.length;
    const r1 = m.reveal({ rid: 'N1', key: 'N1:1', anchor: 1 });
    const melt = notes.slice(before);
    m._setNow(6.0);
    const b2 = notes.length;
    m.setScore(m2Box({ top: 'festive' }).score);
    const r2 = m.reveal({ wid: 'festive', key: 'festive:p3', anchor: { prop: 3 }, variant: 'lamp', members: [3] });
    const fest = notes.slice(b2);
    // 刷地手感声：节流 70 ms、不改谱
    const planBefore = JSON.stringify(m.plan.sectors.map((s) => s.chord));
    m._setNow(8.0);
    const f1 = m.brushFeel('grass', { speed: 0.6 });
    m._setNow(8.03);
    const f2 = m.brushFeel('snow');
    m._setNow(8.2);
    const f3 = m.brushFeel('snow'), f4 = (m._setNow(8.4), m.brushFeel('water')), f5 = (m._setNow(8.6), m.brushFeel('path'));
    const feel = notes.filter((n) => n.role === 'feel').map((n) => n.voice);
    const out = { r0, nQueued, r1, melt, r2, fest, feel, f: [f1, f2, f3, f4, f5], planSame: JSON.stringify(m.plan.sectors.map((s) => s.chord)) === planBefore };
    m.dispose();
    return out;
  })();
  return { base, mobile, again: again.notes.map((n) => `${n.voice}:${n.midi}:${n.pos}`), festive, aurora, sproutGift, flip, rv, allowed };
};

// —— E 指挥层（E-p1，第八轮 A + B + C）：只算谱 + 离线排程，不渲染 ——
window.__runConductor = async () => {
  const { buildPlan, CONDUCTOR: C, conductWindows, allowedPcs } = await import('./score.js');
  // 地面 8 段 I-vi-IV-V-I-vi-IV-I（草 / 雪 / 水 / 路），伴唱会吸附到不同和弦
  const TYPES = ['grass', 'snow', 'water', 'path', 'grass', 'snow', 'water', 'grass'];
  const segOfTh = (th) => Math.floor((((((th / (2 * Math.PI)) * 32) % 32) + 32) % 32 + 1e-6) / 4) % 8;
  const ground = { sample: (r, th) => ({ type: TYPES[segOfTh(th)], terrace: false }) };
  const KINDS = ['tree', 'stone', 'lamp', 'snowman', 'gift', 'star', 'lily'];
  const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  // 随机摆 / 同种扎堆（每 5 件一簇，同一种、落在 4 拍以内）
  const randBox = (n, seed, clus = false) => {
    const R = rng(seed * 131 + n), props = [];
    let c0 = 0, kind = 'tree';
    for (let i = 0; i < n; i++) {
      if (clus && i % 5 === 0) { c0 = Math.floor(R() * 32); kind = KINDS[Math.floor(R() * 7)]; }
      props.push(clus ? { id: i + 1, kind, step: (c0 + Math.floor(R() * 4)) % 32, band: Math.floor(R() * 8) }
        : { id: i + 1, kind: KINDS[Math.floor(R() * 7)], step: Math.floor(R() * 32), band: Math.floor(R() * 8) });
    }
    return { speed: 1, ground, props };
  };
  const sd = (a, b) => { const d = Math.abs(a - b) % 32; return Math.min(d, 32 - d); };
  // 1. 席位：每圈任意件的 WIN 拍内领唱 ≤ LEADS[圈]（第 1、4 圈 = 同一拍只有一个领唱）；同种 SAME_WIN 拍内只一个；谱里唱整句的 = 席位上的人
  let seatBad = 0, boxes = 0;
  const sameBeatMax = [0, 0, 0, 0], cover = { rand: [0, 0], clus: [0, 0] };
  for (const n of [6, 10, 14, 20, 24, 30, 36]) for (let seed = 1; seed <= 8; seed++) for (const clus of [false, true]) {
    const P = buildPlan(randBox(n, seed, clus));
    boxes++;
    const { WIN, SAME_WIN } = conductWindows(n);
    const byId = new Map(P.props.map((p) => [p.id, p]));
    P.leadSets.forEach((ids, lap) => {
      const L = ids.map((i) => byId.get(i));
      // 任意连续 WIN 拍（滑动窗口，绕圈）里领唱 ≤ LEADS[圈]
      for (let w = 0; w < 32; w++) if (L.filter((q) => ((q.step - w + 32) % 32) < WIN).length > C.LEADS[lap]) seatBad++;
      for (const p of L) if (L.some((q) => q !== p && q.kind === p.kind && sd(p.step, q.step) < SAME_WIN)) seatBad++;
      for (let i = 0; i < 32; i++) {
        const full = P.notesAtLap[lap][i].filter((x) => x.primary && !x.back && !x.silent);
        sameBeatMax[lap] = Math.max(sameBeatMax[lap], full.length);
        if (full.some((x) => !ids.includes(x.id))) seatBad++;
      }
    });
    if (n <= 20) { const led = new Set(P.leadSets.flat()); const c = cover[clus ? 'clus' : 'rand']; c[0] += P.props.filter((p) => led.has(p.id)).length; c[1] += P.props.length; }
  }
  // 2. 伴唱：每件一个音；音高 ∈ 当段和弦 ∩ 五声（小下属候选拍只取 C；礼物盒是咚）；同拍低 → 高、每隔 STRUM_SEC 轮拨
  const D = buildPlan(randBox(36, 3));
  let backN = 0, backBadPitch = 0, strumBad = 0, backPerId = 0;
  for (let lap = 0; lap < 4; lap++) for (let i = 0; i < 32; i++) {
    const back = D.notesAtLap[lap][i].filter((x) => x.back);
    backN += back.length;
    const sec = D.sectors[i >> 2];
    const ok = allowedPcs(sec.chord || sec.ctxChord, D.mode);
    for (const x of back) if (x.voice !== 'thump' && !ok.has(x.midi % 12)) backBadPitch++;
    const s = [...back].sort((a, b) => a.dtSec - b.dtSec);
    for (let j = 1; j < s.length; j++) if (s[j].midi < s[j - 1].midi || Math.abs(s[j].dtSec - s[j - 1].dtSec - C.STRUM_SEC) > 1e-9) strumBad++;
    for (const x of back) if (D.notesAtLap[lap][i].filter((y) => y.id === x.id).length !== 1) backPerId++;
  }
  // 3. 件少不变：8 件分散、种类各异 → 4 圈人人领唱，第 1 圈 = notesAt、第 2 圈 = notesAtHi
  const small = buildPlan({ speed: 1, ground, props: [0, 4, 8, 12, 16, 20, 24, 28].map((s, i) => ({ id: i + 1, kind: KINDS[i % 7], step: s, band: i % 8 })) });
  const sig = (A) => A.map((arr) => arr.map((x) => `${x.id}:${x.midi}:${x.dt}:${x.voice}:${x.vel}`).join(',')).join('|');
  const smallSame = small.leadSets.every((s) => s.length === 8) && sig(small.notesAtLap[0]) === sig(small.notesAt) && sig(small.notesAtLap[1]) === sig(small.notesAtHi) && small.densSus === 1;
  // 4. 确定性；余音按密度（12 件起每件 −2%，最短 0.55）
  const det = JSON.stringify(buildPlan(randBox(30, 5)).leadSets) === JSON.stringify(buildPlan(randBox(30, 5)).leadSets);
  const dens = [8, 12, 13, 20, 36].map((n) => +buildPlan(randBox(n, 2)).densSus.toFixed(3));
  // 5. 离线排程（36 件，9 秒一圈）：每圈每件恰好一个 prop 事件（伴唱也发，画面照闪）；伴唱真的响了；低音余音 0.6 倍
  const sr = 22050;
  const m = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true });
  const plan = m.setScore(randBox(36, 3)); m.setSpeed(2);
  const notes = [], evs = [];
  const trig = m.engine.trigger;
  m.engine.trigger = (ev) => { notes.push({ pos: +m.pos(ev.when + m.latency).toFixed(4), role: ev.role || null, raw: ev.voice, midi: midiOf(ev.freq) }); return trig(ev); };
  m.onEvent((e) => evs.push({ ...e, pos: +m.pos(e.when).toFixed(4) }));
  let song = null;
  for (let t = 0; t < 70; t += 0.025) {
    m._setNow(t);
    if (!song && t >= 0.2) { m.start(); song = m.song; }
    if (song && m.state === 'idle' && t > 1) break;
    m._tick();
  }
  const lapOf = (p) => Math.floor((p - song.lapStart) / 32 + 1e-6);
  const ids = plan.props.map((p) => p.id);
  // 第 4 圈最后 4 拍是尾声（签名），那几拍的立件本来就不唱——只数尾声之前的（一圈从 lapStart 起，不一定是第 0 拍）
  const inCoda = (step, S) => ((step - S.lapStart) % 32 + 32) % 32 >= 32 - 4;
  const want = (L) => plan.props.filter((p) => L < 3 || !inCoda(p.step, song)).map((p) => p.id);
  const evOk = [0, 1, 2, 3].map((L) => { const c = new Map(); for (const e of evs) if (e.type === 'prop' && lapOf(e.pos) === L) c.set(e.id, (c.get(e.id) || 0) + 1); const w = want(L); return w.every((i) => c.get(i) === 1) && [...c.keys()].every((i) => w.includes(i)); });
  // 伴唱 / 低音的余音变体 = 自己的倍数 × 按密度的倍数（36 件 0.55）
  const kBack = 'v2s' + Math.round(C.BACK_SUS * plan.densSus * 100) + '_', kBass = 'v2s' + Math.round(C.BASS_SUS * plan.densSus * 100) + '_';
  const backSounded = notes.filter((n) => n.role === 'prop' && n.raw.startsWith(kBack)).length;
  const bassRaw = [...new Set(notes.filter((n) => n.role === 'bass' && n.pos >= song.lapStart && n.pos < song.end - 4).map((n) => (n.raw.match(/^((v2s\d+_)+)/) || [''])[0]))];
  const stats = m.stats;
  m.dispose();
  return { seatBad, sameBeatMax, boxes, cover, backN, backBadPitch, strumBad, backPerId, smallSame, det, dens, evOk, nIds: ids.length, backSounded, bassRaw, kBack, kBass,
    stolen: stats.engineStolen, risk: stats.propHeadAtRisk, leadsPerLap: plan.leadSets.map((s) => s.length) };
};

// —— 平安夜 + 挂上的星（E-p2，S-p1 §三）：离线排程，不渲染 ——
window.__runEve = async () => {
  const { m2Box, coverBox } = await import('./test/fakeResult.js');
  const { degMidi } = await import('./score.js');
  const sr = 22050;
  function run(score, { actions = [], laps = 4 } = {}) {
    const m = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true });
    const plan = m.setScore(score); m.setSpeed(2);
    const notes = [], evs = [], organ = [];
    const trig = m.engine.trigger;
    m.engine.trigger = (ev) => { const w = ev.when + m.latency; notes.push({ when: w, pos: +m.pos(w).toFixed(4), role: ev.role || null, voice: baseVoice(ev.voice), rawVoice: ev.voice, midi: midiOf(ev.freq), vel: ev.velocity }); return trig(ev); };
    m.onEvent((e) => evs.push({ ...e, pos: +m.pos(e.when).toFixed(4) }));
    let song = null, ai = 0, seen = 0, organOn = false;
    for (let t = 0; t < 80; t += 0.025) {
      m._setNow(t);
      if (!song && t >= 0.2) { m.start({ laps }); song = m.song; }
      const p = m.pos(t);
      while (song && ai < actions.length && p >= song.lapStart + actions[ai].at) { actions[ai].fn(m); ai++; }
      const tr = m.organTrace;
      for (const x of tr.slice(seen)) organ.push({ chord: x.chord, pos: +m.pos(x.at + m.latency).toFixed(3) });
      seen = tr.length;
      if (song && p > song.lapStart + 40 && p < song.lapStart + 41) organOn = organOn || m.wonderSound.organ;
      if (song && m.state === 'idle' && t > 1) break;
      m._tick();
    }
    const out = { notes, events: evs, organ, organOn, song, mode: plan.mode, top: m.wonderSound.top, stats: m.stats,
      decor: plan.decor.flat().filter((x) => x.rid === 'finial').map((x) => ({ id: x.id, dt: x.dt, midi: x.midi, finial: x.finial })),
      treeMain: degMidi(plan.mode, plan.props.find((p) => p.id === 11)?.abs ?? 0) };
    m.dispose();
    return out;
  }
  const eve = run(m2Box({ eve: true }).score);
  const plain = run(m2Box().score);
  // W9：小调盒，第 2 圈第 10 拍平安夜成立 → 第 3 圈开头才转大调
  const flip = run(coverBox(18, 12).score, { actions: [{ at: 32 + 10, fn: (m) => m.setScore(coverBox(18, 12, false, true).score) }] });
  // 揭晓音（停着）：先节日树那串，约 0.6 秒后一声教堂钟，再一声星的「叮」
  const rv = (() => {
    const m = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true });
    const notes = [];
    const trig = m.engine.trigger;
    m.engine.trigger = (ev) => { notes.push({ when: ev.when + m.latency, voice: baseVoice(ev.voice), midi: midiOf(ev.freq) }); return trig(ev); };
    m._setNow(2.0);
    m.setScore(m2Box({ eve: true }).score);
    const r = m.reveal({ wid: 'eve', key: 'eve:p11', anchor: { prop: 11 }, variant: 'lamp', members: [4, 11, 15] });
    m.dispose();
    return { r, notes };
  })();
  return { eve, plain, flip, rv };
};

// —— G 音色融合（E-fusion-spec §7 F1–F14）：真求值器的盒子，离线排程（F3 / F4 渲染一圈） ——
window.__runFusion = async () => {
  const { buildPlan, FUSION, fusionOf, conductWindows, KIND_SOUND, CH, pc, CONDUCTOR } = await import('./score.js');
  const { R2 } = await import('../contract.js');
  const { evaluate, BAND } = await import('../react/index.js');
  const { decodeBox3 } = await import('../data/codec3.js');
  const M2 = await import('./test/m2boxes.js');
  const AV = await import('../../audio/voices.js');
  const fixtures = await (await fetch('/src/v2/react/fixtures/boxes.json')).json();
  const demo = decodeBox3(fixtures.demo).box;
  const KINDS = ['tree', 'stone', 'lamp', 'snowman', 'gift', 'star', 'lily', 'guest'];
  const FAV = ['tree', 'star', 'lily', 'lamp', 'snowman', 'gift', 'stone'];
  const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const xy = (s, r) => [r * Math.cos((s * 2 * Math.PI) / 32), r * Math.sin((s * 2 * Math.PI) / 32)];
  const far = (L, s, r, dd) => { const [x, z] = xy(s, r); return L.every(([, s2, o]) => { const [a, b] = xy(s2, o.r); return Math.hypot(a - x, b - z) >= dd; }); };
  function box(n, clus, seed) {
    if (n === 'demo') return { grid: demo.grid, props: demo.props.map((p, i) => ({ id: i + 1, kind: p.kind, step: p.step, rq: p.rq, yaw: 0 })) };
    const R = rng(seed * 7919 + n * 31 + (clus ? 17 : 0)), L = [];
    let g = 0, ci = 0;
    while (L.length < n && g++ < 20000) {
      if (!clus) { const s = Math.floor(R() * 32), r = 1.2 + R() * 5.2; if (far(L, s, r, 0.6)) L.push([KINDS[Math.floor(R() * 8)], s, { r }]); continue; }
      const kind = FAV[ci++ % FAV.length], c0 = Math.floor(R() * 32), r0 = 1.8 + R() * 4.2, size = Math.min(n - L.length, 3 + Math.floor(R() * 4));
      for (let k = 0, g2 = 0; k < size && g2 < 400; g2++) { const s = (c0 + Math.round((R() - 0.5) * 5) + 32) % 32, r = Math.max(1.1, Math.min(6.5, r0 + (R() - 0.5) * 2)); if (far(L, s, r, 0.55)) { L.push([kind, s, { r }]); k++; } }
    }
    return { grid: demo.grid, props: M2.propsOf(L) };
  }
  const scoreOf = (b) => M2.scoreOf({ ...b, speed: 2 }, BAND, evaluate({ grid: b.grid, props: b.props }));
  const sr = 22050;
  // 离线排程（不渲染）：记下每个发声（音色名、音高、力度、role、kind、去向）和事件
  function sched(score, fusion, { mobile = false, laps = 4, actions = [] } = {}) {
    const m = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true, mobile, fusion: fusion ?? null });   // 不跟网址的 ?fusion
    const plan = m.setScore(score); m.setSpeed(2);
    const notes = [], evs = [];
    const trig = m.engine.trigger;
    m.engine.trigger = (ev) => { const v = trig(ev); notes.push({ when: +(ev.when + m.latency).toFixed(6), pos: +m.pos(ev.when + m.latency).toFixed(4), voice: ev.voice, midi: midiOf(ev.freq), vel: +ev.velocity.toFixed(6), role: ev.role || null, kind: ev.kind || null, bodyOk: !!ev.bodyOk, body: !!ev.dest, start: v ? v.start : null, end: v ? (v.stolenAt ?? v.end) : null }); return v; };
    m.onEvent((e) => evs.push({ ...e, pos: +m.pos(e.when).toFixed(4) }));
    let song = null, ai = 0;
    for (let t = 0; t < 90; t += 0.025) {
      m._setNow(t);
      if (!song && t >= 0.2) { m.start({ laps }); song = m.song; }
      const p = m.pos(t);
      while (song && ai < actions.length && p >= song.lapStart + actions[ai].at) { actions[ai].fn(m, p); ai++; }
      if (song && m.state === 'idle' && t > 1) break;
      m._tick();
    }
    const out = { notes, events: evs, song, plan, stats: m.stats, body: m.body };
    m.dispose();
    return out;
  }
  const sig = (X) => X.notes.map((n) => `${n.when}|${n.voice}|${n.midi}|${n.vel}|${n.role}`).join('\n');
  const lapSig = (P) => P.notesAtLap.map((L) => L.map((a) => a.map((x) => `${x.id}:${x.midi}:${x.dt}:${x.voice}:${x.vel}`).join(',')).join('|')).join('#');
  const res = {};
  const sDemo = scoreOf(box('demo')), s36 = scoreOf(box(36, false, 1)), s36c = scoreOf(box(36, true, 1));
  // F1 全关：不传 / '0' / 显式全关 —— 发声序列、notesAtLap 逐项相同；没有音箱、没有 v2b / v2sym / v2k 名字
  {
    const a = sched(sDemo), b = sched(sDemo, '0'), c = sched(s36), d = sched(s36, { BODY: false, BORROW: false, HAND: false, SYM: false });
    res.F1 = { same: sig(a) === sig(b) && sig(c) === sig(d) && lapSig(a.plan) === lapSig(b.plan) && lapSig(c.plan) === lapSig(d.plan),
      clean: [a, c].every((X) => !X.notes.some((n) => n.body || /v2b\d|v2sym_|v2k\d/.test(n.voice)) && !X.plan.symAtLap && !X.body.on), n: a.notes.length + c.notes.length };
  }
  // F2 路由（全开：36 件 + 示范盒 + 节日树盒 + 平安夜盒）
  const on36 = sched(s36, '123'), onDemo = sched(sDemo, '123'), onFest = sched(scoreOf(M2.festiveBox()), '123'), onEve = sched(scoreOf(M2.eveBox()), '123');
  {
    const SKIP = /handbell|glock|tubular|harmonica|kalimba|drop|v2bass|v2eve_/;
    const ROLES = new Set(['prop', 'echo', 'hearth', 'follow', 'motif', 'final', 'reveal', 'air', 'bed', 'sparkle', 'sym']);
    const base = (v) => String(v).replace(/^(v2s\d+_|v2b\d+k\d+_|v2sym_|v2k\d+_)+/, '').replace(/^v2c_/, '').split('__')[0];
    let bad = 0, inN = 0, outN = 0;
    const cats = {};
    for (const X of [on36, onDemo, onFest, onEve]) for (const n of X.notes) {
      const want = (ROLES.has(n.role) || n.bodyOk) && !SKIP.test(base(n.voice)) && n.kind !== 'lily';   // bodyOk = 机芯弹的装饰音（灯串、对望答音、小桥）
      if (want !== n.body) bad++;
      if (n.body) inN++; else outN++;
      const key = (n.kind === 'lily' ? 'lily:' : '') + n.role + ':' + base(n.voice);
      cats[key] = cats[key] || [0, 0]; cats[key][n.body ? 0 : 1]++;
    }
    const neverKeys = ['bass:v2bass', 'lap3:v2tubular', 'lap3:v2eve_bell', 'decor:v2eve_sleigh', 'lap3:v2eve_organ', 'decor:drop', 'bed:v2handbell', 'answer:kalimba', 'decor:bell'];
    const never = neverKeys.filter((k) => cats[k]).every((k) => cats[k][0] === 0);
    const always = Object.keys(cats).filter((k) => /^prop:(v2harp|block|celesta|glass|bell)$/.test(k)).every((k) => cats[k][1] === 0);
    const lilyOut = Object.keys(cats).filter((k) => k.startsWith('lily:')).every((k) => cats[k][0] === 0);
    const m = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true, fusion: '1' });
    const pv = []; const t0 = m.engine.trigger; m.engine.trigger = (ev) => { pv.push(!!ev.dest); return t0(ev); };
    m._setNow(1); m.preview('tree', 3); m._setNow(2); m.preview('lily', 3);
    m.dispose();
    res.F2 = { bad, inN, outN, never, always, lilyOut, preview: pv, checked: neverKeys.filter((k) => cats[k]) };
  }
  // F3 音箱不改时间和电平：示范盒渲染一圈（轻拧），音箱开 / 关
  // 离线渲染。laps = 1：轻拧一圈（9 秒一圈，22.05 kHz，F4 用）；laps = 4：拧满一首（规格 F3 的口径：12 秒一圈、44.1 kHz，量第 1–3 圈）
  async function renderSong(score, fusion, { laps = 1, act = null } = {}) {
    const full = laps === 4, rate = full ? 44100 : sr, spd = full ? 1 : 2, dur = full ? 60 : 18;
    const oc = new OfflineAudioContext(2, rate * dur, rate);
    const m = createMusic({ context: oc }, { manual: true, fusion: fusion ?? null });
    await m.ready;
    m.setScore({ ...score, speed: spd }); m.setSpeed(spd);
    const lapT = [];
    m.onEvent((e) => { if (e.type === 'lap') lapT.push(e.when); });
    let started = false;
    for (let t = 0; t < dur - 1; t += 0.025) { m._setNow(t); if (!started && t >= 0.2) { m.start({ laps }); started = true; } if (act && t >= act.t && !act.done) { act.fn(m); act.done = true; } m._tick(); }
    const buf = await oc.startRendering();
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    const rmsOf = (a, z) => { let ss = 0, n = 0; for (let i = Math.round(a * rate); i < Math.min(L.length, Math.round(z * rate)); i++) { const x = (L[i] + R[i]) / 2; ss += x * x; n++; } return 10 * Math.log10(ss / Math.max(1, n) + 1e-20); };
    let peak = 0;
    for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    m.dispose();
    return { rms13: full && lapT.length >= 4 ? rmsOf(lapT[0], lapT[3]) : null, peak: 20 * Math.log10(peak + 1e-12), L, R, rate };
  }
  {
    // F3 按规格的口径：拧满一首，比第 1–3 圈的 RMS（12/02 第一版用的是「轻拧一圈、整段 18 秒含前奏尾声和 6 秒余音」的整段 RMS——
    //   那段里一半是签名和余音，没有垫底和低音稀释，音箱的共鸣峰被放大成 +0.4 dB 上下，而且只有 9 秒、混响环路的不可复现占比大，量的不是规格那个数）
    const a = await renderSong(sDemo, '0', { laps: 4 }), b = await renderSong(sDemo, '1', { laps: 4 });
    res.F3 = { dRms: +(b.rms13 - a.rms13).toFixed(2), peak: +b.peak.toFixed(2) };
  }
  // F4 换款：播放中 setBody('ebony')，状态立刻变；换的那一刻前后 50 ms 的峰值不比前后各 200 ms 高 3 dB；未知款名回 walnut
  {
    let st = null;
    const T = 6;
    const r = await renderSong(sDemo, '1', { act: { t: T, fn: (m) => { m.setBody('ebony'); st = m.body.style; } } });
    const pk = (a, b) => { let p = 0; for (let i = Math.max(0, Math.round(a * sr)); i < Math.round(b * sr); i++) p = Math.max(p, Math.abs(r.L[i]), Math.abs(r.R[i])); return p; };
    const around = Math.max(pk(T - 0.25, T - 0.05), pk(T + 0.05, T + 0.25)), mid = pk(T - 0.05, T + 0.05);
    const m = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true, fusion: '1' });
    m.setBody('nope'); const unk = m.body.style; m.dispose();
    res.F4 = { style: st, spikeDb: +(20 * Math.log10((mid + 1e-9) / (around + 1e-9))).toFixed(2), unknown: unk };
  }
  // F5 借色（36 件随机 / 扎堆各 3 个种子）
  {
    let n = 0;
    const bad = [];
    for (const clus of [false, true]) for (let seed = 1; seed <= 3; seed++) {
      const P = buildPlan(scoreOf(box(36, clus, seed)), { fusion: fusionOf('123') });
      const byId = new Map(P.props.map((p) => [p.id, p]));
      const { SAME_WIN } = conductWindows(P.props.filter((p) => !p.silent).length, CONDUCTOR);
      P.notesAtLap.forEach((L, lap) => L.flat().forEach((x) => {
        if (x.kind === 'lily' && x.borrow) bad.push('lily');
        if (!x.borrow) return;
        n++;
        const q = byId.get(x.borrowFrom), d = Math.min(Math.abs(q.step - x.step), 32 - Math.abs(q.step - x.step));
        if (!P.leadSets[lap].includes(q.id) || d > SAME_WIN) bad.push('lead/win');
        if (x.kind === 'gift' || q.kind === 'lily') bad.push('exempt');
        if (KIND_SOUND[q.kind].voice === KIND_SOUND[x.kind].voice) bad.push('same');
        if (x.hand != null) bad.push('hand');
        if (x.borrow !== KIND_SOUND[q.kind].voice) bad.push('voice');
      }));
    }
    const a = sched(s36, { BODY: true }), b = sched(s36, { BODY: true, BORROW: true });
    const names = b.notes.filter((x) => /v2b50k60_/.test(x.voice)).map((x) => x.voice);
    res.F5 = { n, bad: [...new Set(bad)], nBad: bad.length, sameCount: a.notes.length === b.notes.length, names: names.length, nameOk: names.every((v) => /v2b50k60_[A-Za-z0-9_]+__[A-Za-z0-9]+$/.test(v)) };
  }
  // F6 / F11 / F13 手机压力：36 件扎堆、节日树、极光各一首，全开 vs 全关；振荡器同时在响的最大值
  {
    if (!window.__oscHook) { window.__oscHook = true; window.__osc = []; const o0 = AV.VoiceBuild.prototype.osc; AV.VoiceBuild.prototype.osc = function (type, f, t, stop) { window.__osc.push([t, stop]); return o0.call(this, type, f, t, stop); }; }
    const oscMax = () => { const e = []; for (const [a, b] of window.__osc) e.push([a, 1], [b, -1]); e.sort((x, y) => x[0] - y[0] || x[1] - y[1]); let c = 0, mx = 0; for (const [, d] of e) { c += d; mx = Math.max(mx, c); } return mx; };
    const rows = [];
    for (const sc of [s36c, scoreOf(M2.festiveBox()), scoreOf(M2.auroraBox())]) {
      window.__osc.length = 0; const off = sched(sc, '0', { mobile: true }); const o0 = oscMax();
      window.__osc.length = 0; const on = sched(sc, '123', { mobile: true }); const o1 = oscMax();
      const symN = on.notes.filter((q) => q.role === 'sym');
      let conc = 0; for (const a of symN) conc = Math.max(conc, symN.filter((b) => b.start <= a.start + 1e-6 && b.end > a.start + 1e-6).length);
      rows.push({ o0, o1, risk: on.stats.propHeadAtRisk, eng: on.stats.engineStolen, skip: on.stats.borrowSkip, borrow: on.stats.borrow, symDrop: on.stats.symDrop, symConc: conc,
        tail0: off.stats.melTailTrim, tail1: on.stats.melTailTrim, act0: off.stats.maxActive, act1: on.stats.maxActive });
    }
    window.__osc.length = 0;
    res.F13 = rows;
  }
  // F7 / F8 交接（全开 vs 只开指挥层，同一批盒子）
  {
    const bad = [];
    let pairs = 0, propFewer = true, skipped = 0;
    for (const [nn, clus] of [[36, false], [36, true], [14, true], [24, false]]) for (let seed = 1; seed <= 3; seed++) {
      const sc = scoreOf(box(nn, clus, seed));
      const P = buildPlan(sc, { fusion: fusionOf('3') }), P0 = buildPlan(sc);
      const byId = new Map(P.props.map((p) => [p.id, p]));
      for (let lap = 0; lap < 4; lap++) {
        const all = P.notesAtLap[lap].flat(), all0 = P0.notesAtLap[lap].flat();
        if (all.filter((x) => x.role === 'prop' && !x.silent).length > all0.filter((x) => x.role === 'prop' && !x.silent).length) propFewer = false;
        const seenL = new Set();
        for (const x of all.filter((q) => q.hand != null)) {
          pairs++;
          const L = byId.get(x.hand), B = byId.get(x.id);
          if (seenL.has(L.id)) bad.push('L twice'); seenL.add(L.id);
          if (!P.leadSets[lap].includes(L.id) || P.leadSets[lap].includes(B.id)) bad.push('roles');
          const d = (B.step - L.step + 32) % 32;
          if (!(FUSION.HAND_D[L.kind] || []).includes(d)) bad.push('d');
          if ((L.fx - B.fx) ** 2 + (L.fz - B.fz) ** 2 > R2.ADJ + 1e-9) bad.push('dist');
          if (x.dt !== 0 || x.dtSec !== 0 || x.step !== B.step) bad.push('dt');
          if (x.borrow) bad.push('borrowed');
          if (['lily', 'gift'].includes(B.kind) || ['lily', 'gift'].includes(L.kind)) bad.push('kind');
          const ei = KIND_SOUND[L.kind].notes.findIndex((q) => q[1] === 'end');
          const own = all0.filter((q) => q.id === L.id && q.role === 'prop');
          // 只有指挥层的那份里 L 的尾音可能因「同拍最多 6 个立件音」被丢掉——那时没法对照，跳过这两条
          const full = own.length >= KIND_SOUND[L.kind].notes.length;
          if (full && pc(own[ei].midi) !== pc(x.midi)) bad.push('pc');
          if (!full) skipped++;
          const mine = all.filter((q) => q.id === L.id && q.role === 'prop');
          if (full && mine.length !== own.length - 1) bad.push('L notes');
          if (!mine.some((q) => q.handTo === B.id)) bad.push('handTo');
          const ch = P.sectors[B.step >> 2].chord || P.sectors[B.step >> 2].ctxChord;
          if (CH[ch].some((m) => [1, 11].includes(Math.abs(pc(m) - pc(x.midi))))) bad.push('clash');
        }
      }
    }
    res.F7 = { pairs, bad: [...new Set(bad)], nBad: bad.length, propFewer, skipped };
  }
  // F9 事件：全开时每件每圈恰好一个 prop 事件、落在自己的拍上；B 的 lead false + handFrom，L 的 handTo
  {
    const X = on36, S = X.song, lapOf = (p) => Math.floor((p - S.lapStart) / 32 + 1e-6);
    const inCoda = (step) => ((step - S.lapStart) % 32 + 32) % 32 >= 28;
    const ps = X.plan.props.filter((p) => !p.hung);
    const ok = [0, 1, 2, 3].map((L) => { const c = new Map(); for (const e of X.events) if (e.type === 'prop' && !e.finial && lapOf(e.pos) === L) c.set(e.id, (c.get(e.id) || 0) + 1); return ps.filter((p) => L < 3 || !inCoda(p.step)).every((p) => c.get(p.id) === 1); });
    const hf = X.events.filter((e) => e.type === 'prop' && e.handFrom != null), ht = X.events.filter((e) => e.type === 'prop' && e.handTo != null);
    res.F9 = { ok, handFrom: hf.length, handTo: ht.length, hfLead: hf.every((e) => e.lead === false), htLead: ht.every((e) => e.lead === true),
      onPos: X.events.filter((e) => e.type === 'prop' && !e.finial).every((e) => Math.abs((((e.pos % 32) + 32) % 32) - e.step) < 0.2) };
  }
  // F10 共振
  {
    const bad = [];
    let n = 0;
    for (const [nn, clus] of [[36, false], [36, true], [14, true]]) for (let seed = 1; seed <= 3; seed++) {
      const P = buildPlan(scoreOf(box(nn, clus, seed)), { fusion: fusionOf('3') });
      const byId = new Map(P.props.map((p) => [p.id, p]));
      P.symAtLap.forEach((A, lap) => {
        const steps = [];
        A.forEach((arr, i) => arr.forEach((x) => {
          n++; steps.push(i);
          const L = byId.get(x.src), N = byId.get(x.id);
          const lead = P.notesAtLap[lap][i].find((q) => q.id === L.id && q.primary && !q.back);
          if (!lead || pc(lead.midi) !== pc(x.midi)) bad.push('pc');
          if (!FUSION.SYM_KINDS.includes(N.kind) || N.step === L.step || N.silent) bad.push('kind/step');
          if ((L.fx - N.fx) ** 2 + (L.fz - N.fz) ** 2 > R2.ADJ + 1e-9) bad.push('dist');
          if (Math.abs(x.vel - FUSION.SYM_VEL * FUSION.SYM_LAP[lap]) > 1e-9) bad.push('vel');
        }));
        if (steps.length > FUSION.SYM_MAX_LAP) bad.push('max');
        for (let a = 0; a < steps.length; a++) for (let b = a + 1; b < steps.length; b++) { const d = Math.abs(steps[a] - steps[b]); if (Math.min(d, 32 - d) < FUSION.SYM_GAP) bad.push('gap'); }
      });
    }
    const X = on36, S = X.song;
    const syms = X.notes.filter((q) => q.role === 'sym');
    const inBook = syms.some((q) => q.pos < S.lapStart - 1e-6 || q.pos >= S.end - 4 - 1e-6);
    let conc = 0; for (const a of syms) conc = Math.max(conc, syms.filter((b) => b.start <= a.start + 1e-6 && b.end > a.start + 1e-6).length);
    res.F10 = { n, bad: [...new Set(bad)], nBad: bad.length, sounded: syms.length, events: X.events.filter((e) => e.type === 'sym').length, inBook, conc };
  }
  // F12 确定性；没有 react 的旧测试谱不报错
  {
    const a = buildPlan(s36c, { fusion: fusionOf('123') }), b = buildPlan(s36c, { fusion: fusionOf('123') });
    const key = (P) => JSON.stringify([P.symAtLap, P.notesAtLap.map((L) => L.flat().map((x) => [x.id, x.hand, x.borrowFrom, x.midi]))]);
    let legacyOk = true;
    try { const X = sched(scoreA(), '123', { laps: 1 }); legacyOk = X.notes.length > 20; } catch (e) { legacyOk = String(e); }
    res.F12 = { same: key(a) === key(b), legacyOk };
  }
  // F14 热换谱：第 3 圈第 4 拍删掉一件「第 3 圈的交接接手方」（没有就删共振对象）→ 下一个 4 拍边界之后它不再出声、不再有它的事件
  {
    const sc = s36c, P = buildPlan(sc, { fusion: fusionOf('123') });
    const hb = P.notesAtLap[2].flat().find((x) => x.hand != null);
    const target = hb ? hb.id : P.symAtLap[2].flat()[0].id;
    let cutPos = null;
    const X = sched(sc, '123', { actions: [{ at: 64 + 4, fn: (m, p) => { cutPos = p; m.setScore({ ...sc, props: sc.props.filter((q) => q.id !== target) }); } }] });
    const gate = Math.ceil(cutPos + 1) + 4;   // 换谱在下一个 4 拍边界生效（提前排程 0.15 秒 ≈ 0.4 拍内的音已经排下）
    const evAfter = X.events.filter((e) => (e.type === 'prop' || e.type === 'sym') && e.id === target && e.pos >= gate);
    const handAfter = X.events.filter((e) => e.type === 'prop' && e.handTo === target && e.pos >= gate);
    const evBefore = X.events.filter((e) => (e.type === 'prop' || e.type === 'sym') && e.id === target && e.pos < cutPos);
    res.F14 = { target, kind: hb ? 'hand' : 'sym', evAfter: evAfter.length, handAfter: handAfter.length, evBefore: evBefore.length };
  }
  return res;
};

// —— H 上线前扩展的声音（E-p3，X-A §5 / X-B §四）：灯串、小鸟、小桥、雪人对望、落地声 ——
window.__runX = async () => {
  const { evaluate, BAND } = await import('../react/index.js');
  const M2 = await import('./test/m2boxes.js');
  const { degMidi } = await import('./score.js');
  const sr = 22050;
  const box = M2.xBox(), R = evaluate({ grid: box.grid, props: box.props });
  const score = M2.scoreOf({ ...box, speed: 2 }, BAND, R);
  function sched(fusion) {
    const m = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true, fusion: fusion ?? null });
    const plan = m.setScore(score); m.setSpeed(2);
    const notes = [], evs = [];
    const trig = m.engine.trigger;
    m.engine.trigger = (ev) => { notes.push({ pos: +m.pos(ev.when + m.latency).toFixed(4), voice: baseVoice(ev.voice), raw: ev.voice, midi: midiOf(ev.freq), vel: ev.velocity, role: ev.role || null, body: !!ev.dest }); return trig(ev); };
    m.onEvent((e) => evs.push({ ...e, pos: +m.pos(e.when).toFixed(4) }));
    let song = null;
    for (let t = 0; t < 90; t += 0.025) { m._setNow(t); if (!song && t >= 0.2) { m.start(); song = m.song; } if (song && m.state === 'idle' && t > 1) break; m._tick(); }
    const out = { notes, events: evs, song, stats: m.stats, mode: plan.mode, treeMain: Object.fromEntries(plan.props.filter((p) => p.kind === 'tree').map((p) => [p.id, degMidi(plan.mode, p.abs)])),
      bridges: R.bridges.map((b) => ({ key: b.key, kind: b.kind, step: b.step, frozen: b.frozen })),
      states: Object.fromEntries(Object.entries(R.propStates).map(([id, s]) => [id, { kind: s.kind, step: s.step, states: s.states, partner: s.partner }])),
      gazeAsk: R.reactions.filter((r) => r.rid === 'N19').map((r) => r.anchor) };
    m.dispose();
    return out;
  }
  const X = sched(), XF = sched('1');
  // 小桥揭晓 + 落地声 + 试听
  const m = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true });
  const rn = []; const t0 = m.engine.trigger; m.engine.trigger = (ev) => { rn.push({ when: ev.when + m.latency, voice: baseVoice(ev.voice), role: ev.role, midi: midiOf(ev.freq) }); return t0(ev); };
  m._setNow(1); m.setScore(score);
  const br = m.reveal({ bid: 'bridge', key: R.bridges[0].key, kind: 'bridge', frozen: false });
  const brN = rn.splice(0);
  m._setNow(3); const brf = m.reveal({ bid: 'bridge', key: 'x', kind: 'bridge', frozen: true }); const brfN = rn.splice(0);
  const feel = [];
  for (const [t, g] of [[5, 'snow'], [5.03, 'water'], [5.2, 'water'], [5.4, 'path'], [5.6, 'grass'], [5.8, 'ice'], [6.0, 'flower']]) { m._setNow(t); feel.push([g, m.placeFeel('tree', g)]); }
  const feelN = rn.splice(0).map((n) => n.voice);
  m._setNow(7); m.preview('lights', 3); const pvL = rn.splice(0);
  m._setNow(8); m.preview('bird', 4); const pvB = rn.splice(0);
  m.dispose();
  return { X, XF: { notes: XF.notes.map((n) => ({ voice: n.voice, role: n.role, body: n.body })) }, br, brN, brf, brfN, feel, feelN, pvL, pvB };
};

// —— 给 puppeteer：旋律版（E-melody §11-C）。离线 + 手动推进时钟，只排程不渲染 ——
window.__runMelody = async () => {
  const MB = await import('./test/melboxes.js');
  const { SONGS, SONG_ORDER } = await import('./songs.js');
  const { arrangeSong } = await import('./melody.js');
  const sr = 22050;
  /** 排一首（或几首）：acts = [[条件(m, t, ctx) → bool, 动作(m, t, ctx)]]，依次触发；动作做完、回到 idle 就停 */
  function run(score, { mobile = false, until = 140, acts = [], opts = {} } = {}) {
    const m = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true, mobile, ...opts });
    const notes = [], evs = [], posLog = [];
    const trig = m.engine.trigger;
    m.engine.trigger = (ev) => { const w = ev.when + m.latency; notes.push({ when: +w.toFixed(4), pos: +m.pos(w).toFixed(4), role: ev.role || null, voice: baseVoice(ev.voice), raw: ev.voice, midi: midiOf(ev.freq), vel: +ev.velocity.toFixed(4) }); return trig(ev); };
    m.onEvent((e) => evs.push({ ...e, pos: +m.pos(e.when).toFixed(4) }));
    m._setNow(0);
    const plan = m.setScore(score);
    const ctx = { songs: [], marks: {}, plan };
    let ai = 0;
    for (let t = 0; t < until; t += 0.025) {
      m._setNow(t);
      while (ai < acts.length && acts[ai][0](m, t, ctx)) { acts[ai][1](m, t, ctx); ai++; }
      m._tick();
      posLog.push([+t.toFixed(3), +m.pos(t).toFixed(4), m.state]);
      if (ai >= acts.length && t > 0.5 && m.state === 'idle') break;
    }
    const out = { notes, events: evs, songs: ctx.songs, marks: ctx.marks, stats: m.stats, tune: m.tune, posLog, plan: { song: plan.song, mode: plan.mode, suggest: plan.suggest, mel: !!plan.mel } };
    m.dispose();
    return out;
  }
  const after = (dt) => { let t0 = null; return (m, t) => { if (t0 == null) t0 = t; return t - t0 >= dt - 1e-9; }; };
  const R = {};
  // 1. 时长：6 首 × 3 档速度，空盒子，直接 start（不拧）
  R.dur = [];
  for (const k of SONG_ORDER) for (const sp of [0, 1, 2]) {
    const X = run(MB.emptyBox({ song: SONGS[k].id, speed: sp }), { acts: [[(m, t) => t >= 0.2, (m, t, c) => { m.start(); c.songs.push(m.song); }]] });
    const S = X.songs[0];
    const intro0 = X.notes.find((n) => n.role === 'intro'), end = X.events.find((e) => e.type === 'end');
    R.dur.push({ key: k, id: SONGS[k].id, speed: sp, from: S.from, lapStart: S.lapStart, end: S.end, t0: intro0 && intro0.when, tEnd: end && end.when, endPos: end && end.pos,
      laps: X.events.filter((e) => e.type === 'lap').map((e) => e.pos), mel: X.notes.filter((n) => n.role === 'mel').length, other: X.notes.filter((n) => !['mel', 'mel8', 'grace', 'intro', 'coda'].includes(n.role)).map((n) => n.role), tune: X.tune });
  }
  // 2. 对齐：拧（8 咔）→ 放完 → 再拧 → 中途停 → 再拧（只 3 咔，start 补齐）→ 放进第 1 圈；暖满盒 + 我们祝你（前奏 8 拍）
  {
    const sc = MB.warmFull({ song: 3, speed: 2 });
    const acts = [
      [(m, t) => t >= 0.2, (m, t, c) => { c.marks.line0 = m.startLine; c.marks.pos0 = m.pos(t); m.windUp(8); c.marks.wind1 = t; }],
      [after(1.3), (m, t, c) => { c.marks.posWound1 = m.pos(t); c.marks.lineW1 = m.startLine; m.start(); c.songs.push(m.song); c.marks.start1 = t; }],
      [(m) => m.state === 'idle', (m, t, c) => { c.marks.idle1 = t; c.marks.idlePos1 = m.pos(t); c.marks.line1 = m.startLine; }],
      [after(1), (m, t, c) => { m.windUp(8); c.marks.wind2 = t; }],
      [after(1.3), (m, t, c) => { c.marks.posWound2 = m.pos(t); m.start(); c.songs.push(m.song); c.marks.start2 = t; }],
      [(m, t, c) => m.pos(t) >= c.songs[1].lapStart + 45, (m, t, c) => { m.stop(); c.marks.stop2 = t; }],
      [(m) => m.state === 'idle', (m, t, c) => { c.marks.idlePos2 = m.pos(t); c.marks.line2 = m.startLine; }],
      [after(0.5), (m, t, c) => { m.windUp(3); c.marks.wind3 = t; }],
      [after(0.6), (m, t, c) => { c.marks.posWound3 = m.pos(t); m.start(); c.songs.push(m.song); c.marks.start3 = t; }],
      [(m, t, c) => m.pos(t) >= c.songs[2].lapStart + 2, (m, t, c) => { m.stop(); c.marks.stop3 = t; }],
    ];
    const X = run(sc, { acts, until: 260 });
    R.align = { songs: X.songs, marks: X.marks, tune: X.tune, events: X.events.filter((e) => ['lap', 'end', 'wind'].includes(e.type)).map((e) => ({ type: e.type, pos: e.pos, when: e.when, lap: e.lap })),
      notes: X.notes.map((n) => ({ when: n.when, pos: n.pos, role: n.role })).filter((n) => n.role !== 'fx' && n.role !== 'feel'),
      posLog: X.posLog };
  }
  // 3. 轻拧一圈（排练编配）
  {
    const X = run(MB.warmFull({ song: 2, speed: 2 }), { acts: [[(m, t) => t >= 0.2, (m, t, c) => { m.start({ laps: 1 }); c.songs.push(m.song); }]] });
    R.light = { songs: X.songs, events: X.events.filter((e) => ['lap', 'end', 'prop'].includes(e.type)).map((e) => ({ type: e.type, pos: e.pos, id: e.id, lap: e.lap, stage: e.stage })), roles: X.notes.reduce((a, n) => { a[n.role] = (a[n.role] || 0) + 1; return a; }, {}) };
  }
  // 3b. [声音重做] 拧几圈唱几圈：平安夜、钟声颂拧 2 / 3 圈（暖满盒）：lap 事件 = 圈数、stage 按挑的织体、发条走完的尾巴不发 lap、到终点发 end
  R.multi = [];
  for (const id of [1, 5]) for (const laps of [2, 3]) {
    const X = run(MB.warmFull({ song: id, speed: 2 }), { acts: [[(m, t) => t >= 0.2, (m, t, c) => { m.start({ laps }); c.songs.push(m.song); }]] });
    const S = X.songs[0], ends = X.events.filter((e) => e.type === 'end');
    R.multi.push({ id, laps, song: S, lapEv: X.events.filter((e) => e.type === 'lap').map((e) => ({ lap: e.lap, laps: e.laps, stage: e.stage, pos: e.pos })), endPos: ends.map((e) => e.pos),
      roles: X.notes.reduce((a, n) => { a[n.role] = (a[n.role] || 0) + 1; return a; }, {}), tailNotes: X.notes.filter((n) => n.pos >= S.lapStart + 32 * laps - 1e-6 && n.role !== 'fx').map((n) => n.role),
      lastPos: Math.max(...X.notes.map((n) => n.pos)), idle: X.posLog[X.posLog.length - 1][2] });
  }
  // 4. 6 首 × 2 盒子 + 手机 20 发声档 36 件：排程（旋律一个不少、prop 事件、立件头没被偷）
  R.boxes = [];
  const dense36 = () => {
    const kinds = ['lamp', 'tree', 'snowman', 'star', 'lily', 'stone', 'gift', 'tree', 'snowman', 'lamp', 'guest', 'lily'];
    const props = []; for (let i = 0; i < 36; i++) props.push({ id: i + 1, kind: kinds[i % kinds.length], step: (i * 7 + (i >> 3)) % 32, band: (i * 3) % 8 });
    return MB.makeScore({ sectors: ['grass', 'flower', 'snow', 'water', 'grass', 'path', 'snow', 'water'], props, speed: 2 });
  };
  for (const k of SONG_ORDER) for (const [bn, mk, mobile] of [['warm', MB.warmFull, false], ['snow', MB.snowSparse, false], ['dense36m', dense36, true]]) {
    const sc = { ...mk(), song: SONGS[k].id };
    const X = run(sc, { mobile, acts: [[(m, t) => t >= 0.2, (m, t, c) => { m.start(); c.songs.push(m.song); }]] });
    const m0 = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true, mobile });
    const plan = m0.setScore(sc);
    const A = arrangeSong(plan.mel, plan, { laps: 4, speed: plan.speed ?? 1 });
    const melWant = A.events.filter((e) => e.kind === 'note' && e.n.role === 'mel').length;
    const sounding = plan.props.filter((p) => !p.silent || ['lights', 'bird', 'guest'].includes(p.kind)).map((p) => p.id);
    m0.dispose();
    R.boxes.push({ key: k, box: bn, mobile, melGot: X.notes.filter((n) => n.role === 'mel').length, melWant, stats: X.stats, songs: X.songs,
      props: X.events.filter((e) => e.type === 'prop').map((e) => ({ id: e.id, pos: e.pos, step: e.step, silent: !!e.silent, sing: !!e.sing })), sounding,
      segs: X.events.filter((e) => e.type === 'seg').map((e) => ({ pos: e.pos, chord: e.chord, phase: e.phase })), bars: X.events.filter((e) => e.type === 'bar').length,
      tune: X.tune, answers: X.events.filter((e) => e.type === 'answer').length, top: plan.top, mode: plan.mode, bodyN: X.notes.length });
  }
  // 5. 停着时的接口：arr 事件、tune、startLine、推荐、试听
  {
    const m = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true });
    const evs = [], pv = [];
    m.onEvent((e) => evs.push(e));
    const trig = m.engine.trigger;
    m.engine.trigger = (ev) => { pv.push({ when: ev.when, voice: baseVoice(ev.voice), midi: midiOf(ev.freq), vel: ev.velocity }); return trig(ev); };
    m._setNow(0.5);
    m.setScore(MB.warmFull({ song: 1 }));
    const tune1 = m.tune, line1 = m.startLine;
    m.setScore(MB.makeScore({ sectors: Array(8).fill('snow'), props: [], song: 1 }));   // 雪盖过草：声音重做后和声不再跟着变冷（不发 arr mode），推荐照样变
    const arr = evs.filter((e) => e.type === 'arr');
    const sug = { warm: m.suggestFor(MB.warmFull()), snow: m.suggestFor(MB.snowSparse()), empty: m.suggestFor(MB.emptyBox()), eve: m.suggest({ top: 'eve' }) };
    m._setNow(2); m.setScore(MB.warmFull({ song: 1 })); pv.length = 0; m.preview('tree', 3, 5); const pvBar = pv.splice(0);
    m._setNow(4); m.preview('tree', 3); const pvFig = pv.splice(0);
    m._setNow(6); m.previewSong(2); const pvSong = pv.splice(0);
    R.idle = { arr, tune1, line1, sug, pvBar: pvBar.map((x) => ({ ...x, when: +(x.when - 2).toFixed(3) })), pvFig: pvFig.map((x) => ({ ...x, when: +(x.when - 4).toFixed(3) })), pvSong: pvSong.map((x) => ({ ...x, when: +(x.when - 6).toFixed(3) })),
      lapArr: m.plan.lapArr.length, songs: m.songs };
    m.dispose();
  }
  // 6. 老的生成式（song 省略）不受影响：同一个谱带 song: 0 和不带，排程逐个相同
  {
    const sched = (song) => {
      const m = createMusic({ context: new OfflineAudioContext(2, sr, sr) }, { manual: true });
      const sc = { ...scoreA(), speed: 2 }; if (song != null) sc.song = song;
      m.setScore(sc); m.setSpeed(2);
      const out = []; const t3 = m.engine.trigger;
      m.engine.trigger = (ev) => { out.push(`${ev.voice}:${midiOf(ev.freq)}:${m.pos(ev.when + m.latency).toFixed(4)}`); return t3(ev); };
      let started = false;
      for (let t = 0; t < 30; t += 0.025) { m._setNow(t); if (t >= 0.2 && t < 0.225) m.windUp(2); if (!started && t >= 0.6) { m.start(); started = true; } m._tick(); }
      const tl = m.tune, sl = m.startLine;
      m.dispose(); return { out, tl, sl };
    };
    const a = sched(null), b = sched(0);
    R.legacy = { n: a.out.length, same: a.out.join('|') === b.out.join('|'), tune: a.tl, line: a.sl };
  }
  // 7. 退路 introSpin = false：起唱线 = 32 的倍数，前奏里对外的位置停在 B0、速率 0
  {
    const acts = [[(m, t) => t >= 0.2, (m, t, c) => { c.marks.line = m.startLine; m.windUp(8); }], [after(1.3), (m, t, c) => { c.marks.wound = m.pos(t); m.start(); c.songs.push(m.song); c.marks.start = t; }],
      [(m, t, c) => t >= c.marks.start + 1.5, (m, t, c) => { c.marks.introPos = m.pos(t); c.marks.introRate = m.rate(t); }], [(m, t, c) => m.pos(t) >= c.songs[0].lapStart + 3, (m) => m.stop()]];
    const X = run(MB.warmFull({ song: 3, speed: 2 }), { acts, opts: { introSpin: false } });
    R.noSpin = { marks: X.marks, song: X.songs[0], laps: X.events.filter((e) => e.type === 'lap').map((e) => e.pos), intro: X.notes.filter((n) => n.role === 'intro').length };
  }
  return R;
};

// —— 给 puppeteer：旋律版离线渲染一首，量各圈电平 / 峰值（§11-D 的引擎侧抽查）——
window.__renderMelody = async (o = {}) => {
  const MB = await import('./test/melboxes.js');
  const sr = o.sr || 22050;
  const sc = { ...MB[o.box || 'warmFull'](), song: o.song || 2 };
  const dur = o.dur || 90;
  const oc = new OfflineAudioContext(2, sr * dur, sr);
  const m = createMusic({ context: oc }, { manual: true, mobile: !!o.mobile });
  await m.ready;
  m.setScore(sc);
  const evs = []; m.onEvent((e) => evs.push({ type: e.type, when: e.when, lap: e.lap }));
  let lapEnd = null, song = null;
  for (let t = 0; t < dur - 0.3; t += 0.025) { m._setNow(t); if (t >= 0.2 && t < 0.225) { m.start({ laps: o.laps || 4 }); song = m.song; } if (song && lapEnd == null && m.pos(t) >= song.lapStart + 32 * song.laps) lapEnd = t; m._tick(); }
  const buf = await oc.startRendering();
  const L = buf.getChannelData(0), Rr = buf.getChannelData(1);
  const laps = evs.filter((e) => e.type === 'lap').map((e) => e.when), end = evs.find((e) => e.type === 'end');
  const seg = (a, b) => { const i0 = Math.floor(a * sr), i1 = Math.min(L.length, Math.floor(b * sr)); let s = 0, pk = 0; for (let i = i0; i < i1; i++) { s += 0.5 * (L[i] * L[i] + Rr[i] * Rr[i]); pk = Math.max(pk, Math.abs(L[i]), Math.abs(Rr[i])); } return { rms: +(20 * Math.log10(Math.sqrt(s / Math.max(1, i1 - i0)) + 1e-12)).toFixed(1), peak: +(20 * Math.log10(pk + 1e-12)).toFixed(1) }; };
  const bounds = [...laps, lapEnd ?? (end ? end.when : dur - 1)];   // 最后一圈量到这一圈结束（不含发条走完的尾巴）
  const lapLv = laps.map((t, j) => seg(t, bounds[j + 1]));
  let peak = 0; for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(Rr[i]));
  return { lapLv, peak: +(20 * Math.log10(peak)).toFixed(1), stats: m.stats, laps, end: end && end.when };
};
