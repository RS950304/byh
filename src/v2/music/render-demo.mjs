// 离线渲染 v2 当前打开的盒子（默认 = 首次打开的示范），导出 WAV 供试听，并统计每圈的立件音、各层电平、压限器增益衰减。
//   node src/v2/music/render-demo.mjs <输出.wav> [--laps 4] [--speed 1] [--layers] [--hash <链接里 # 后面的编码>]
//                                       [--music /src/v2/music/index.js] [--strip props|ground]
//                                       [--score /模块路径.js:导出函数名] [--mobile] [--solo 角色,角色] [--nopluck]
// 需要 dev 服务在 127.0.0.1:5210。做法：打开 v2.html（清空本机存盘 → 示范），在页面里用 OfflineAudioContext
// 建一台 manual 的 music，按 25 ms 手动推进时钟。
//   - 第六轮的 music（有 music.song）：拧一次放一首，渲染到发条走完停住，再留 4 秒余音，最后 0.4 秒淡出；--laps 不起作用。
//   - 旧版 music（没有 song）：和以前一样从 pos 0 播 laps 圈，收尾 2.5 s，最后 1.5 s 淡出。
// 每 20 ms 用 suspend 读一次压限器的增益衰减（DynamicsCompressorNode.reduction），按圈报最大 / 平均值。
// --layers：另外再渲染三遍「只留立件 / 只留伴奏 / 只留长音垫底」，按圈报各层 RMS（立件层扣掉垫底）。
// --hash：渲染链接里的盒子。--score：渲染一个合成的谱（模块导出的函数返回 { ground: { sample }, props }），不用 v2 的盒子。
// --music：换一份 music 模块来渲染同一个盒子。--strip props / ground：去掉立件 / 地面再渲染。
// --mobile：手机档（20 个发声）。--solo bass,final：只让这些 role 出声（不含 pad 时垫底也静音），用来出分轨。--nopluck：关掉梳齿起音层。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const out = args[0] && !args[0].startsWith('--') ? args[0] : 'demo.wav';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const laps = +opt('laps', 4), speed = +opt('speed', 1), layers = args.includes('--layers');
const hash = opt('hash', ''), musicPath = opt('music', '/src/v2/music/index.js'), strip = opt('strip', '');
const scoreRef = opt('score', ''), mobile = args.includes('--mobile'), solo = opt('solo', ''), noPluck = args.includes('--nopluck');
const windLaps = +opt('wind', 4);
const songId = opt('song', '');   // [blind·12-08] --song 1..6：指定曲子（不给 = 和以前一样不带 song 字段）   // --wind 1：轻拧（只放一圈）

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 900000,
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/v2.html?capture=1' + (hash ? '#' + hash : ''), { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });

const MEL = ['prop', 'echo', 'hearth', 'resolve', 'motif', 'final'];
async function render(mute, wantPcm) {
  return page.evaluate(async ({ laps, speed, mute, wantPcm, MEL, musicPath, strip, scoreRef, mobile, solo, noPluck, windLaps, songId }) => {
    const { createMusic } = await import(musicPath);
    const { groundAt } = await import('/src/v2/data/grid.js');
    let props, sample;
    if (scoreRef) {
      const [mod, fn] = scoreRef.split(':');
      const sc = (await import(mod))[fn || 'default']();
      props = sc.props; sample = sc.ground.sample.bind(sc.ground);
    } else {
      const grid = window.__v2.quantize();
      props = window.__v2.props.filter((p) => !p.dying).map((p) => ({ id: p.id, kind: p.type, step: p.step, band: p.band }));
      sample = (r, th) => groundAt(grid, r * Math.cos(th), r * Math.sin(th));
    }
    if (strip === 'props') props = [];
    if (strip === 'ground') sample = () => ({ type: 'none', terrace: false });
    const score = { ground: { sample }, props, speed, ...(songId ? { song: +songId } : {}) };
    const sr = 44100, lapSec = [16, 12, 9][speed];
    const dur = songId ? 160 : laps * lapSec + 18;   // [blind·12-08] 指定曲子时按最长的歌留够（平安夜一首约 100 秒）
    const oc = new OfflineAudioContext(2, Math.round(sr * dur), sr);
    const m = createMusic({ context: oc }, { manual: true, mobile, combPluck: !noPluck });
    await m.ready;
    const isSong = 'song' in m;
    const notes = [];
    const trig = m.engine.trigger;
    const soloSet = solo ? new Set(solo.split(',')) : null;
    // mute：'bed' = 去掉立件层以外的音（只留伴奏 + 对答 + 垫底）；'mel' = 只留立件层（+ 垫底）；'all' = 只留垫底
    const isMel = (r) => !r || MEL.includes(r);
    m.engine.trigger = (ev) => {
      const w = ev.when + m.latency;
      notes.push({ when: w, pos: m.pos(w), voice: ev.voice, freq: ev.freq, vel: ev.velocity, role: ev.role || null });
      if (soloSet && !soloSet.has(ev.role)) return undefined;
      if (mute === 'all' || (mute === 'mel' && !isMel(ev.role)) || (mute === 'bed' && isMel(ev.role))) return undefined;
      return trig(ev);
    };
    const evs = [];
    m.onEvent((e) => evs.push({ type: e.type, seg: e.seg, variation: e.variation, phase: e.phase, step: e.step, kind: e.kind, when: e.when, pos: +m.pos(e.when).toFixed(3) }));
    const plan = m.setScore(score);
    // 分轨：solo 不含 pad 时垫底静音
    if (soloSet && !soloSet.has('pad') && m.setPadMute) m.setPadMute(true);
    let started = false, tEnd = null, song = null, lapEndT = null;
    const marks = [];
    const lapT = [];
    for (let t = 0; t < dur - 1; t += 0.025) {
      m._setNow(t);
      if (!started && t >= 0.2) { m.start({ laps: windLaps }); started = true; if (isSong) song = m.song; }
      const p = m.pos(t);
      if (isSong) {
        if (song) { const want = [song.from, song.lapStart - 4, ...Array.from({ length: song.laps }, (_, j) => song.lapStart + 32 * j), song.end]; while (marks.length < want.length && p >= want[marks.length] - 1e-9) marks.push(t); }
        if (song && lapEndT == null && p >= song.lapStart + 32 * song.laps - 1e-9) lapEndT = t;   // [声音重做] 没拧满时 end 在尾巴后面：各圈电平只量到最后一圈结束
        if (started && m.state === 'idle') { tEnd = t; break; }
      } else {
        while (lapT.length <= laps && p >= 32 * lapT.length) lapT.push(t);
        if (started && p >= laps * 32 - 0.45) { tEnd = t; break; }
      }
      m._tick();
    }
    // 压限器增益衰减：每 20 ms 读一次
    const comp = m.engine.bus.comp, grLog = [];
    const tail = isSong ? 4 : 2.5;
    const total = Math.min(dur, tEnd + tail);
    if (comp) for (let t = 0.02; t < total; t += 0.02) oc.suspend(+t.toFixed(4)).then(() => { grLog.push([t, comp.reduction]); oc.resume(); });
    const buf = await oc.startRendering();
    const cut = Math.min(buf.length, Math.round(total * sr));
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    let peak = 0;
    for (let i = 0; i < cut; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    const pw = (a, b) => { const i0 = Math.floor(a * sr), i1 = Math.min(cut, Math.floor(b * sr)); let s = 0; for (let i = i0; i < i1; i++) s += 0.5 * (L[i] * L[i] + R[i] * R[i]); return s / Math.max(1, i1 - i0); };
    const pk = (a, b) => { const i0 = Math.floor(a * sr), i1 = Math.min(cut, Math.floor(b * sr)); let s = 0; for (let i = i0; i < i1; i++) s = Math.max(s, Math.abs(L[i]), Math.abs(R[i])); return s; };
    // 分段：song → [前奏, 圈1..圈4（圈 4 含尾声）, 余音]；旧版 → 4 圈
    let bounds;
    if (isSong) bounds = [...marks.slice(1), total];
    else { lapT[laps] = lapT[laps] ?? tEnd; bounds = lapT.slice(0, laps + 1); }
    const segs = [];
    for (let k = 0; k + 1 < bounds.length; k++) {
      const a = bounds[k], b = bounds[k + 1];
      const gr = grLog.filter(([t]) => t >= a && t < b).map(([, g]) => g);
      segs.push({ a, b, pow: pw(a, b), peak: pk(a, b), grMax: gr.length ? Math.min(...gr) : 0, grMean: gr.length ? gr.reduce((x, y) => x + y, 0) / gr.length : 0 });
    }
    let b64 = null;
    if (wantPcm) {
      const fadeN = Math.round((isSong ? 0.4 : 1.5) * sr);
      const pcm = new Int16Array(cut * 2);
      for (let i = 0; i < cut; i++) {
        const g = i > cut - fadeN ? (cut - i) / fadeN : 1;
        pcm[2 * i] = Math.max(-32768, Math.min(32767, Math.round(L[i] * g * 32767)));
        pcm[2 * i + 1] = Math.max(-32768, Math.min(32767, Math.round(R[i] * g * 32767)));
      }
      const bytes = new Uint8Array(pcm.buffer);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      b64 = btoa(bin);
    }
    return {
      b64, sr, frames: cut, peak, totalPow: pw(0, cut / sr), isSong, song, marks, bounds, segs, tEnd, lapEndT,
      lapPow: isSong ? segs.slice(1, 1 + song.laps).map((x) => x.pow) : segs.map((x) => x.pow),
      props, mode: plan.mode, chords: plan.sectors.map((s) => s.chord || '·').join('-'), bookend: plan.bookend || null,
      stats: m.stats || null,
      notes, events: evs,
      planNotes: plan.notesAt.map((a, i) => a.map((n) => ({ i, dt: n.dt, echo: n.echo || 0 }))).flat(),
    };
  }, { laps, speed, mute, wantPcm, MEL, musicPath, strip, scoreRef, mobile, solo, noPluck, windLaps, songId });
}

const res = await render(null, true);

// —— WAV ——
const pcm = Buffer.from(res.b64, 'base64');
const hdr = Buffer.alloc(44);
hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write('WAVE', 8); hdr.write('fmt ', 12);
hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(2, 22); hdr.writeUInt32LE(res.sr, 24);
hdr.writeUInt32LE(res.sr * 4, 28); hdr.writeUInt16LE(4, 32); hdr.writeUInt16LE(16, 34); hdr.write('data', 36); hdr.writeUInt32LE(pcm.length, 40);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.concat([hdr, pcm]));
fs.writeFileSync(out.replace(/\.wav$/, '.notes.csv'), 'time_s,voice,role,freq_hz,velocity\n' + res.notes.map((x) => [x.when.toFixed(3), x.voice, x.role || '', x.freq ? x.freq.toFixed(2) : '', x.vel != null ? (+x.vel).toFixed(3) : ''].join(',')).join('\n'));   // [blind·12-08] 音符表

// —— 统计 ——
const db = (x) => +(10 * Math.log10(Math.max(x, 1e-18))).toFixed(1); // x 是功率
const dbA = (x) => +(20 * Math.log10(Math.max(x, 1e-9))).toFixed(1);  // x 是幅度
const S = res.song;
const lapOf = (p) => (res.isSong ? Math.floor((p - S.lapStart) / 32 + 1e-6) : Math.floor(p / 32 + 1e-6));
const stat = [];
const sigs = [];
const nLaps = res.isSong ? S.laps : laps;
for (let L = 0; L < nLaps; L++) {
  const ns = res.notes.filter((n) => lapOf(n.pos) === L);
  const hasRole = res.notes.some((n) => n.role);
  const row = { lap: L + 1, allNotes: ns.length };
  const onsetsOf = (ps) => new Set(ps.map((p) => Math.round((((p % 32) + 32) % 32) * 4) / 4));
  if (hasRole) {
    const mel = ns.filter((n) => ['prop', 'echo', 'hearth', 'resolve'].includes(n.role));
    row.melodyNotes = mel.length;
    row.melodyOnsets = onsetsOf(mel.map((n) => n.pos)).size;
    row.melodyBeats = new Set(mel.map((n) => Math.floor(n.pos + 1e-6) % 32)).size;
    const c = {}; for (const n of ns) c[n.role] = (c[n.role] || 0) + 1; row.roles = c;
  } else {
    const pos = [];
    for (const n of res.planNotes) { pos.push(n.i + n.dt); for (let j = 1; j <= n.echo; j++) pos.push(n.i + n.dt + 3 * j); }
    row.melodyNotes = pos.length;
    row.melodyOnsets = onsetsOf(pos).size;
    row.melodyBeats = new Set(pos.map((p) => Math.floor(p) % 32)).size;
  }
  row.rmsDb = db(res.lapPow[L]);
  const sg = res.isSong ? res.segs[L + 1] : res.segs[L];
  if (sg) { row.peakDbfs = dbA(sg.peak); row.limiterGrMaxDb = +sg.grMax.toFixed(2); row.limiterGrMeanDb = +sg.grMean.toFixed(2); row.seconds = +(sg.b - sg.a).toFixed(2); }
  stat.push(row);
  sigs.push(ns.filter((n) => n.role !== 'sparkle').map((n) => `${n.voice}:${Math.round(n.freq)}:${(n.pos - 32 * L).toFixed(2)}`).sort().join('|'));
}
let layerRep = null;
if (layers) {
  const mel = await render('mel', false), bed = await render('bed', false), pad = await render('all', false);
  layerRep = stat.map((r, L) => {
    const pMel = Math.max(1e-18, mel.lapPow[L] - pad.lapPow[L]);
    return { lap: L + 1, propsDb: db(pMel), bedWithPadDb: db(bed.lapPow[L]), padDb: db(pad.lapPow[L]), propsMinusBed: +(db(pMel) - db(bed.lapPow[L])).toFixed(1) };
  });
}
const report = {
  out, seconds: +(res.frames / res.sr).toFixed(2), peakDbfs: dbA(res.peak), rmsDb: db(res.totalPow), mode: res.mode, chords: res.chords,
  props: res.props.length, propList: res.props.map((p) => `${p.kind}@${p.step}/b${p.band}`).join(' '),
  song: res.isSong ? {
    beats: S, bookend: res.bookend,
    startToStopSec: +(res.tEnd - 0.2).toFixed(2), withRingOutSec: +(res.frames / res.sr - 0.2).toFixed(2),
    introSec: +(res.segs[0].b - res.segs[0].a).toFixed(2), introPeakDbfs: dbA(res.segs[0].peak), introRmsDb: db(res.segs[0].pow),
    ringOutRmsDb: db(res.segs[res.segs.length - 1].pow),
    boundsSec: res.bounds.map((x) => +x.toFixed(3)), lapEndSec: res.lapEndT != null ? +res.lapEndT.toFixed(3) : null,
    endEvents: res.events.filter((e) => e.type === 'end').map((e) => ({ when: +e.when.toFixed(3), pos: e.pos })),
  } : null,
  laps: stat, lapsAllDiffer: new Set(sigs).size === sigs.length,
  variationSeq: res.events.filter((e) => e.type === 'seg' && e.phase !== 'coda').reduce((a, e) => { if (a[a.length - 1] !== e.variation) a.push(e.variation); return a; }, []),
  musicStats: res.stats, layers: layerRep, mobile, solo: solo || null,
  errors: errs,
};
console.log(JSON.stringify(report, null, 1));
fs.writeFileSync(out.replace(/\.wav$/i, '.json'), JSON.stringify(report, null, 1));
await browser.close();
