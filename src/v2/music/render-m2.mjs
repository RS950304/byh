// M2 试听渲染：把 test/m2boxes.js 里的盒子交给 A 线的求值器（src/v2/react），结果作为 score.react 喂给 music，离线渲染一整首成 WAV，
// 并按圈报 RMS / 峰值 / 压限器增益衰减、各角色的音数、发声管理的统计（立件尾巴被收几次、最小年龄、装饰丢了几个、引擎偷音）。
//   node src/v2/music/render-m2.mjs [输出目录] [任务名,…]
// 不依赖 v2.html（只开 src/v2/music/test.html，不建 WebGL），所以别的线在改画面时也能跑。需要 dev 服务在 127.0.0.1:5210。
// 任务（JOBS）：demo（示范盒 + 两盏灯：融雪 + 点亮 + 炉边）、demo_before（同一个盒子，把反应全部拿掉）、festive、aurora、
//   meltflip（小调盒，第 2 圈中途放上五盏灯，化雪 → 第 3 圈开头转大调）、stress（手机 20 发声、36 件、所有层都开：反应、跟随音、装饰、
//   节日树之上硬塞极光作第一（常驻长音 + 第 3 圈第三条线）、播放中每 0.1 s 一下刷地手感声）、demo_plain（示范盒原样 + 反应，即 G 接上求值器后默认听到的）、
//   demo_mobile（示范 + 反应，手机档）。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const outDir = args[0] && !args[0].includes(',') && !/^[a-z_]+$/.test(args[0]) ? args[0] : 'lab/review/round6-反应与奇观/music-m2';
const only = (args.find((a) => /^[a-z_,]+$/.test(a)) || '').split(',').filter(Boolean);

export const JOBS = {
  demo: { box: 'demo', file: '1_示范盒_有反应' },
  demo_before: { box: 'demo', strip: true, file: '4a_示范盒_反应前' },
  festive: { box: 'festive', file: '2_节日树盒' },
  aurora: { box: 'aurora', file: '3_极光盒' },
  meltflip: { box: 'meltflipA', swap: { box: 'meltflipB', atLap: 1, atBeat: 16 }, file: '5_融雪转大调' },
  stress: { box: 'stress', mobile: true, feel: true, top: 'aurora', file: '_压力_36件_手机20发声' },
  demo_plain: { box: 'demoPlain', file: '1b_示范盒原样_有反应' },
  demo_mobile: { box: 'demo', mobile: true, file: '_示范盒_有反应_手机档' },
};

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 900000,
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/src/v2/music/test.html', { waitUntil: 'networkidle0' });

async function render(job) {
  return page.evaluate(async (job) => {
    const { createMusic } = await import('/src/v2/music/index.js');
    const { evaluate, BAND } = await import('/src/v2/react/index.js');
    const { decodeBox3 } = await import('/src/v2/data/codec3.js');
    const B = await import('/src/v2/music/test/m2boxes.js');
    const fixtures = await (await fetch('/src/v2/react/fixtures/boxes.json')).json();
    const boxOf = (name) => ({ demo: () => B.demoBox(decodeBox3, fixtures.demo), demoPlain: () => B.demoBox(decodeBox3, fixtures.demo, []), festive: B.festiveBox, aurora: B.auroraBox,
      meltflipA: () => B.meltFlipBox(false), meltflipB: () => B.meltFlipBox(true), stress: B.stressBox })[name]();
    // 拿掉全部反应：有效地面 = 底层（没有融水、冰），状态、奇观、礼物内容全空
    const strip = (R, grid) => {
      const g = new Uint8Array(grid.length), t = new Uint8Array(grid.length);
      for (let n = 0; n < grid.length; n++) {
        const s = grid[n];
        if (s === 255) continue;
        const k = (s / 3) | 0, lv = s % 3;
        g[n] = lv === 2 ? 3 : k === 6 ? 2 : k;
        t[n] = lv === 1 ? 1 : 0;
      }
      const ps = {};
      for (const [id, p] of Object.entries(R.propStates)) ps[id] = { ...p, states: [], light: null, litBy: null, partner: {} };
      return { ...R, ground: g, terrace: t, derived: new Uint8Array(grid.length), propStates: ps, reactions: [], wonders: [], top: null, gifts: [] };
    };
    const scoreFor = (name) => {
      const box = boxOf(name);
      let R = evaluate({ grid: box.grid, props: box.props });
      if (job.strip) R = strip(R, box.grid);
      // 压力：在节日树之上再硬塞一个极光（排第一）→ 极光的常驻长音 + 第 3 圈第三条线也一起开着
      if (job.top) { R = { ...R, top: job.top, wonders: [{ wid: job.top, key: job.top + ':c0', rank: 1, anchor: { comp: 0 }, variant: null, members: [], top: true }, ...R.wonders.map((w) => ({ ...w, top: false }))] }; }
      return { score: B.scoreOf(box, BAND, R), R, box };
    };
    const A = scoreFor(job.box);
    const sr = 44100, dur = 80;
    const oc = new OfflineAudioContext(2, Math.round(sr * dur), sr);
    const m = createMusic({ context: oc }, { manual: true, mobile: !!job.mobile });
    await m.ready;
    const notes = [];
    const trig = m.engine.trigger;
    const vlog = [];   // 每个发声容器（含 fx）：事后按真实起止 / 被收时刻算同时发声数
    m.engine.trigger = (ev) => { const w = ev.when + m.latency; notes.push({ when: w, pos: m.pos(w), voice: ev.voice, freq: ev.freq, vel: ev.velocity, role: ev.role || null }); const v = trig(ev); if (v) vlog.push({ v, role: ev.role || null }); return v; };
    const fx0 = m.engine.fx;
    m.engine.fx = (name, o) => { const v = fx0(name, o); if (v) vlog.push({ v, role: 'fx:' + name }); return v; };
    const evs = [];
    m.onEvent((e) => evs.push({ type: e.type, id: e.id, kind: e.kind, lap: e.lap, mode: e.mode, phase: e.phase, variation: e.variation, open: e.open, content: e.content, silent: e.silent, rid: e.rid, when: e.when, pos: +m.pos(e.when).toFixed(3) }));
    const plan0 = m.setScore(A.score);
    let started = false, tEnd = null, song = null, swapped = null;
    const marks = [];
    for (let t = 0; t < dur - 1; t += 0.025) {
      m._setNow(t);
      if (!started && t >= 0.2) { m.start({ laps: 4 }); started = true; song = m.song; }
      const p = m.pos(t);
      if (song) { const want = [song.from, song.lapStart - 4, ...Array.from({ length: song.laps }, (_, j) => song.lapStart + 32 * j), song.end]; while (marks.length < want.length && p >= want[marks.length] - 1e-9) marks.push(t); }
      if (job.feel && song && m.state === 'playing' && Math.round(t * 40) % 4 === 0) m.brushFeel(['grass', 'snow', 'water'][Math.round(t * 10) % 3], { speed: 0.7 });
      if (job.swap && !swapped && song && p >= song.lapStart + 32 * job.swap.atLap + job.swap.atBeat) { const S2 = scoreFor(job.swap.box); m.setScore(S2.score); swapped = { t, pos: p, latch: m.modeLatch }; }
      if (started && m.state === 'idle') { tEnd = t; break; }
      m._tick();
    }
    const comp = m.engine.bus.comp, grLog = [];
    const total = Math.min(dur, tEnd + 4);
    if (comp) for (let t = 0.02; t < total; t += 0.02) oc.suspend(+t.toFixed(4)).then(() => { grLog.push([t, comp.reduction]); oc.resume(); });
    const buf = await oc.startRendering();
    const cut = Math.min(buf.length, Math.round(total * sr));
    const L = buf.getChannelData(0), Rr = buf.getChannelData(1);
    let peak = 0;
    for (let i = 0; i < cut; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(Rr[i]));
    const pw = (a, b) => { const i0 = Math.floor(a * sr), i1 = Math.min(cut, Math.floor(b * sr)); let s = 0; for (let i = i0; i < i1; i++) s += 0.5 * (L[i] * L[i] + Rr[i] * Rr[i]); return s / Math.max(1, i1 - i0); };
    const pk = (a, b) => { const i0 = Math.floor(a * sr), i1 = Math.min(cut, Math.floor(b * sr)); let s = 0; for (let i = i0; i < i1; i++) s = Math.max(s, Math.abs(L[i]), Math.abs(Rr[i])); return s; };
    const bounds = [...marks.slice(1), total];
    const segs = [];
    for (let k = 0; k + 1 < bounds.length; k++) {
      const a = bounds[k], b = bounds[k + 1];
      const gr = grLog.filter(([t]) => t >= a && t < b).map(([, g]) => g);
      segs.push({ a, b, pow: pw(a, b), peak: pk(a, b), grMax: gr.length ? Math.min(...gr) : 0, grMean: gr.length ? gr.reduce((x, y) => x + y, 0) / gr.length : 0 });
    }
    const fadeN = Math.round(0.4 * sr);
    const pcm = new Int16Array(cut * 2);
    for (let i = 0; i < cut; i++) {
      const g = i > cut - fadeN ? (cut - i) / fadeN : 1;
      pcm[2 * i] = Math.max(-32768, Math.min(32767, Math.round(L[i] * g * 32767)));
      pcm[2 * i + 1] = Math.max(-32768, Math.min(32767, Math.round(Rr[i] * g * 32767)));
    }
    const bytes = new Uint8Array(pcm.buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    // 真实同时发声数（引擎层面，含被提前收掉的时刻）：在每个起点上数
    const ends = vlog.map(({ v }) => ({ s: v.start, e: v.stolenAt ?? v.end }));
    let maxConc = 0, overCap = 0;
    for (const a of ends) { let c = 0; for (const b of ends) if (b.s <= a.s + 1e-4 && b.e > a.s) c++; if (c > maxConc) maxConc = c; if (c > (job.mobile ? 20 : 32)) overCap++; }
    // 立件音（prop / echo / hearth / follow / motif / final）被收掉的：收的时刻离起音多久
    const MELR = new Set(['prop', 'echo', 'hearth', 'follow', 'motif', 'final']);
    const melCut = vlog.filter(({ v, role }) => MELR.has(role) && v.stolenAt != null).map(({ v }) => +(v.stolenAt - v.start).toFixed(3));
    const voiceUse = { maxConcurrent: maxConc, startsOverCap: overCap, melCut: melCut.length, melCutMinAgeSec: melCut.length ? Math.min(...melCut) : null, melCutUnder1s: melCut.filter((x) => x < 1).length };
    const states = Object.entries(A.R.propStates).map(([id, s]) => `${id}:${s.kind}@${s.step}${s.states.length ? '[' + s.states.join('+') + ']' : ''}`).join(' ');
    return {
      b64: btoa(bin), sr, frames: cut, peak, totalPow: pw(0, cut / sr), song, marks, bounds, segs, tEnd, notes, events: evs,
      plan: { mode: plan0.mode, cover: plan0.cover, chords: plan0.sectors.map((s) => (s.type === 'ice' ? '冰' : '') + (s.chord || '·')).join('-'), top: plan0.top, wonder: plan0.wonder && plan0.wonder.key + '/' + plan0.wonder.variant,
        follows: plan0.follows.flat().map((x) => `${x.rid}:${x.id}@${x.step + x.dt}`).join(' '), decor: plan0.decor.flat().map((x) => `${x.rid}:${x.id}`).join(' '), droppedPerLap: plan0.droppedPerLap, props: plan0.props.length },
      reactions: A.R.reactions.map((r) => r.key).join(' '), states, swapped, stats: m.stats, opened: m.opened, voiceUse,
    };
  }, job);
}

const db = (x) => +(10 * Math.log10(Math.max(x, 1e-18))).toFixed(1);
const dbA = (x) => +(20 * Math.log10(Math.max(x, 1e-9))).toFixed(1);
fs.mkdirSync(outDir, { recursive: true });
const summary = {};
for (const [name, job] of Object.entries(JOBS)) {
  if (only.length && !only.includes(name)) continue;
  const t0 = Date.now();
  const res = await render(job);
  const pcm = Buffer.from(res.b64, 'base64');
  const hdr = Buffer.alloc(44);
  hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write('WAVE', 8); hdr.write('fmt ', 12);
  hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(2, 22); hdr.writeUInt32LE(res.sr, 24);
  hdr.writeUInt32LE(res.sr * 4, 28); hdr.writeUInt16LE(4, 32); hdr.writeUInt16LE(16, 34); hdr.write('data', 36); hdr.writeUInt32LE(pcm.length, 40);
  const wav = path.join(outDir, job.file + '.wav');
  fs.writeFileSync(wav, Buffer.concat([hdr, pcm]));
  const S = res.song;
  const lapOf = (p) => Math.floor((p - S.lapStart) / 32 + 1e-6);
  const laps = [];
  for (let L = 0; L < S.laps; L++) {
    const ns = res.notes.filter((n) => lapOf(n.pos) === L);
    const roles = {}; for (const n of ns) roles[n.role] = (roles[n.role] || 0) + 1;
    const sg = res.segs[L + 1];
    const modes = [...new Set(res.events.filter((e) => e.type === 'seg' && e.phase === 'lap' && lapOf(e.pos) === L).map((e) => e.mode))];
    laps.push({ lap: L + 1, rmsDb: db(sg.pow), peakDbfs: dbA(sg.peak), limiterGrMaxDb: +sg.grMax.toFixed(2), limiterGrMeanDb: +sg.grMean.toFixed(2), seconds: +(sg.b - sg.a).toFixed(2), mode: modes.join('/'), notes: ns.length, roles });
  }
  const rep = {
    file: wav, seconds: +(res.frames / res.sr).toFixed(2), peakDbfs: dbA(res.peak), rmsDb: db(res.totalPow),
    introRmsDb: db(res.segs[0].pow), plan: res.plan, reactions: res.reactions, states: res.states, laps,
    giftOpen: res.events.filter((e) => e.type === 'prop' && e.open).map((e) => `${e.id}:${e.content}@${e.pos}`),
    followEvents: res.events.filter((e) => e.type === 'follow').length,
    lapEvents: res.events.filter((e) => e.type === 'lap').map((e) => `${e.lap}@${e.pos}`).join(' '),
    silentProps: res.events.filter((e) => e.type === 'prop' && e.silent).length,
    swapped: res.swapped, musicStats: res.stats, voiceUse: res.voiceUse, renderMs: Date.now() - t0, errors: errs.splice(0),
  };
  summary[name] = rep;
  fs.writeFileSync(wav.replace(/\.wav$/, '.json'), JSON.stringify(rep, null, 1));
  console.log(`== ${name} → ${wav}`);
  console.log(JSON.stringify({ peak: rep.peakDbfs, mode: rep.plan.mode, chords: rep.plan.chords, top: rep.plan.top, laps: laps.map((l) => [l.rmsDb, l.peakDbfs, l.limiterGrMaxDb, l.mode]), stats: rep.musicStats, voiceUse: rep.voiceUse, errors: rep.errors }));
}
if (!only.length || only.length > 1) fs.writeFileSync(path.join(outDir, '_summary.json'), JSON.stringify(summary, null, 1));
await browser.close();
