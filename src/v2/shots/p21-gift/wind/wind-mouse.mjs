// [gift·wind] 钥匙手拧走查：真鼠标 / 真触摸拖钥匙，数咔、看几圈、听没听到、松手到第一声多久
//   node src/v2/shots/p21-gift/wind/wind-mouse.mjs            （电脑 1440×900，鼠标）
//   node src/v2/shots/p21-gift/wind/wind-mouse.mjs --phone    （手机 390×844，CDP Input.dispatchTouchEvent 触摸）
// 只读页面：在页面里挂监听（bus / stage.windTick 包一层计数 / pointer 监听），不改源码；输入一律走真实指针事件。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from '../../p3-ritual/_lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, DEV = phone ? 'phone' : 'desk';
const only = (process.argv.find((a) => a.startsWith('--cases=')) || '').slice(8).split(',').filter(Boolean);
const shotP = (n) => path.join(HERE, `${DEV}_${n}.jpg`);

const browser = await launch(W, H);
// 同 p3-ritual/_lib.mjs 的 open()，多挂一个「听音」探头：凡是连到 destination 的节点，旁路一份进 AnalyserNode，每 20 ms 记一次 RMS（只读，不改出声）
async function openTapped() {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 300)); });
  page.on('dialog', (d) => d.dismiss());
  page.on('response', (r) => { if (r.status() >= 400) errs.push(`http ${r.status()} ${r.url().slice(0, 200)}`); });
  await page.evaluateOnNewDocument(() => {
    try { localStorage.clear(); } catch (e) { /* */ }
    window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
    window.__LVL = [];
    const oc = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (dest, ...rest) {
      const r = oc.call(this, dest, ...rest);
      try {
        if (dest instanceof AudioDestinationNode) {
          const ctx = dest.context;
          if (!ctx.__tap) {
            const an = ctx.createAnalyser(); an.fftSize = 1024; ctx.__tap = an; window.__tapCtx = ctx;
            const buf = new Float32Array(an.fftSize);
            setInterval(() => { if (ctx.state !== 'running') return; an.getFloatTimeDomainData(buf); let s = 0, pk = 0; for (const v of buf) { s += v * v; const a = Math.abs(v); if (a > pk) pk = a; } window.__LVL.push([+ctx.currentTime.toFixed(3), +Math.sqrt(s / buf.length).toFixed(5), +pk.toFixed(4)]); if (window.__LVL.length > 30000) window.__LVL.splice(0, 10000); }, 20);
          }
          oc.call(this, ctx.__tap);
        }
      } catch (e) { /* */ }
      return r;
    };
  });
  await page.goto('http://127.0.0.1:5210/v2.html', { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 });
  return { page, errs };
}
const { page, errs } = await openTapped();
const cdp = await page.createCDPSession();
const ev = (fn, ...a) => page.evaluate(fn, ...a);

// —— 输入：电脑 = page.mouse；手机 = CDP 触摸 ——
const input = {
  async down(x, y) { if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] }); else { await page.mouse.move(x, y); await page.mouse.down(); } },
  async move(x, y) { if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] }); else await page.mouse.move(x, y); },
  async up(x, y) { if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); else { await page.mouse.move(x, y); await page.mouse.up(); } },
  async tap(x, y) { await this.down(x, y); await sleep(70); await this.up(x, y); },
};
const frames = (n) => ev((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

// —— 关欢迎卡：真点「就用这个」 ——
await sleep(2500);
const btn = await ev(() => { const b = [...document.querySelectorAll('button, a, [role=button]')].find((e) => e.offsetParent && /就用这个/.test(e.textContent)); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
if (btn) await input.tap(btn.x, btn.y);
await sleep(3000);

// —— 页面内挂监听 ——
await ev(() => {
  const v = window.__v2, T = (window.__T = { log: [], key: [], vib: [], ptr: [] });
  const now = () => performance.now(), an = () => v.audio.now();
  const L = (type, d = {}) => T.log.push({ type, t: +now().toFixed(1), a: +an().toFixed(3), ...d });
  const wt = v.stage.windTick.bind(v.stage); v.stage.windTick = (i, n) => { L('windTick', { i, n }); return wt(i, n); };
  const wd = v.stage.windDone.bind(v.stage); v.stage.windDone = () => { L('windDone'); return wd(); };
  v.bus.on('song:start', (e) => L('songStart', { laps: e.laps }));
  v.bus.on('song:lap', (e) => L('lap', { lap: e.lap, laps: e.laps, stage: e.stage, when: +(+e.when).toFixed(3) }));
  v.bus.on('song:end', (e) => L('songEnd', { when: +(+e.when).toFixed(3) }));
  v.bus.on('song:over', (e) => L('songOver', { why: e.why }));
  v.bus.on('app:state', (e) => L('appState', { state: e.state, prev: e.prev }));
  T.cnt = {};
  v.bus.on('music:event', (e) => {
    T.cnt[e.type] = (T.cnt[e.type] || 0) + 1;
    if (e.type === 'wind') L('mWind', { i: e.i, n: e.n, when: +(+e.when).toFixed(3) });
    else if (e.type === 'prop') { if (!T.firstNote || T.firstNote.used) { /* 每个 case 重置 */ } L('note', { id: e.id, kind: e.kind, silent: !!e.silent, when: +(+e.when).toFixed(3) }); }
    else if (e.type === 'seg' || e.type === 'end' || e.type === 'lap') L('m_' + e.type, { when: +(+e.when).toFixed(3), phase: e.phase, lap: e.lap });
  });
  const cv = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
  for (const ty of ['pointerdown', 'pointerup', 'pointercancel']) cv.addEventListener(ty, (e) => L(ty, { pt: e.pointerType, x: Math.round(e.clientX), y: Math.round(e.clientY) }), true);
  const toastEl = document.getElementById('toast');
  if (toastEl) new MutationObserver(() => { if (toastEl.classList.contains('on')) L('toast', { text: toastEl.textContent }); }).observe(toastEl, { attributes: true, childList: true, characterData: true, subtree: true });
  try { const ov = navigator.vibrate ? navigator.vibrate.bind(navigator) : null; navigator.vibrate = (p) => { L('vibrate', { p }); return ov ? ov(p) : true; }; } catch (e) { /* */ }
  setInterval(() => { T.key.push([+now().toFixed(0), +v.key.rotation.x.toFixed(4)]); if (T.key.length > 20000) T.key.splice(0, 5000); }, 50);
});

const cases = [];
const logSince = (t0) => ev((t0) => window.__T.log.filter((e) => e.t >= t0), t0);
const pnow = () => ev(() => performance.now());
async function state() {
  return ev(() => { const v = window.__v2, m = v.music; return { appState: v.appState, music: m ? m.state : null, song: m ? m.song : null, ctx: v.audio.context ? v.audio.context.state : null, playingUi: document.getElementById('ui').classList.contains('is-playing'), keyRot: +v.key.rotation.x.toFixed(4) }; });
}
async function waitFor(fn, ms, arg) { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(fn, arg)) return true; await sleep(250); } return false; }
async function keyPoint() { return ev(() => { const v = window.__v2, k = v.keyScreen(); const el = document.elementFromPoint(k.x, k.y); return { x: k.x, y: k.y, hit: v.hitTest(k.x, k.y).key, el: el ? el.tagName + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '') : null }; }); }
const clicksSince = (t0) => ev((t0) => window.__T.log.filter((e) => e.t >= t0 && e.type === 'windTick').length, t0);

/**
 * 手拧：按在钥匙中心，往外拉到半径 R，然后绕钥匙中心画圈（每步 STEP°），每步等一帧数 stage.windTick（= 一咔），到 N 咔就停手；
 * 停住 holdMs（人听到第 N 咔的反应时间）再松手。N = 0：按下即松（点一下）。fast：到 N 咔那一步不等帧、立刻松手（同一帧内松）。
 */
async function windBy(N, { R = phone ? 56 : 70, STEP = 8, holdMs = 180, fast = false, tiny = false } = {}) {
  const k = await keyPoint();
  const t0 = await pnow();
  const seq = [{ op: 'down', x: +k.x.toFixed(1), y: +k.y.toFixed(1) }];
  await input.down(k.x, k.y);
  await frames(2);
  let x = k.x, y = k.y, ang = 0, swept = 0;
  if (tiny) {                                           // 拖一点点（< 1 咔）
    for (let i = 1; i <= 3; i++) { x = k.x + i * 6; await input.move(x, y); await frames(1); }
    seq.push({ op: 'move', to: [+x.toFixed(1), +y.toFixed(1)], steps: 3, note: '向右 18px' });
  } else if (N > 0) {
    for (let i = 1; i <= 4; i++) { x = k.x + (R * i) / 4; await input.move(x, y); await frames(1); }
    seq.push({ op: 'move', to: [+x.toFixed(1), +y.toFixed(1)], steps: 4, note: `向右拉出半径 ${R}px` });
    let n = await clicksSince(t0), steps = 0;
    const NN = fast ? N - 1 : N;                       // fast：先正常拧到 N−1 咔，最后一咔和松手放在同一帧里
    while (n < NN && steps < 600) {
      ang += STEP; swept += STEP; steps++;
      x = k.x + R * Math.cos((ang * Math.PI) / 180); y = k.y + R * Math.sin((ang * Math.PI) / 180);
      await input.move(x, y);
      await frames(1);
      n = await clicksSince(t0);
    }
    if (fast) {                                         // 估算 turned：径向段里半径 ≤26px 的两步按距离/240 算，其余按角度
      const radial = (2 * R / 4) / 240;
      const need = (N / 3 + 0.02 - radial) * 360;       // 跨过第 N 咔门槛一点点
      const d = Math.max(STEP, need - swept);
      ang += d; swept += d; steps++;
      x = k.x + R * Math.cos((ang * Math.PI) / 180); y = k.y + R * Math.sin((ang * Math.PI) / 180);
      await input.move(x, y);                           // 紧接着松手，不等帧
    }
    seq.push({ op: 'circle', center: [+k.x.toFixed(1), +k.y.toFixed(1)], R, stepDeg: STEP, sweptDeg: +swept.toFixed(1), steps, ...(fast ? { note: '最后一步跨过第 N 咔门槛后立即松手（同一帧内）' } : {}) });
  }
  const before = await clicksSince(t0);
  if (!fast && holdMs) { await sleep(holdMs); seq.push({ op: 'hold', ms: holdMs }); }
  const tUp = await pnow();
  await input.up(x, y);
  seq.push({ op: 'up', x: +x.toFixed(1), y: +y.toFixed(1) });
  return { k, t0, tUp, seq, clicksAtRelease: before };
}

/** 放歌中按住钥匙 holdMs 停（R15） */
async function holdStop(holdMs = 800) {
  const k = await keyPoint();
  const t0 = await pnow();
  await input.down(k.x, k.y); await sleep(holdMs); await input.up(k.x, k.y);
  await sleep(1200);
  const L = await logSince(t0);
  return { k, holdMs, over: L.filter((e) => e.type === 'songOver').map((e) => e.why), after: await state() };
}

async function frameSeries(name, n, gapMs, cx, cy, half = phone ? 110 : 150) {
  const files = [];
  for (let i = 0; i < n; i++) {
    const clip = { x: Math.max(0, cx - half), y: Math.max(0, cy - half), width: Math.min(half * 2, W - Math.max(0, cx - half)), height: Math.min(half * 2, H - Math.max(0, cy - half)) };
    const f = shotP(`${name}_${String(i).padStart(2, '0')}`); await page.screenshot({ path: f, type: 'jpeg', quality: 85, clip }); files.push(path.basename(f));
    if (gapMs) await sleep(gapMs);
  }
  return files;
}

function summarize(name, r, L, extra = {}) {
  const ticks = L.filter((e) => e.type === 'windTick'), mw = L.filter((e) => e.type === 'mWind');
  const up = L.find((e) => e.type === 'pointerup' || e.type === 'pointercancel');
  const down = L.find((e) => e.type === 'pointerdown');
  const ss = L.find((e) => e.type === 'songStart');
  const laps = L.filter((e) => e.type === 'lap');
  const notes = L.filter((e) => e.type === 'note');
  const audible = notes.filter((e) => !e.silent);
  const firstSeg = L.find((e) => e.type === 'm_seg');
  const endE = L.find((e) => e.type === 'songEnd');
  const over = L.filter((e) => e.type === 'songOver');
  const ticksAfterUp = up ? ticks.filter((e) => e.t > up.t) : [];
  return {
    case: name, input: r.seq, keyAtPress: r.k,
    clicksBeforeRelease: up ? ticks.filter((e) => e.t <= up.t).length : ticks.length,
    clicksAutoAfterRelease: ticksAfterUp.length, totalClicks: ticks.length, musicWindEvents: mw.length,
    songStartLaps: ss ? ss.laps : null,
    releaseToSongStartMs: up && ss ? +(ss.t - up.t).toFixed(0) : null,
    autoContinueMs: up && ticksAfterUp.length ? +(ss ? ss.t - up.t : 0).toFixed(0) : 0,
    lapEvents: laps.map((e) => e.lap), lapLapsField: [...new Set(laps.map((e) => e.laps))],
    songEndScheduled: !!endE, songOver: over.map((e) => e.why),
    songDurSec: ss && endE ? +(endE.when - ss.a).toFixed(2) : null,
    notesAudible: audible.length, notesSilent: notes.length - audible.length,
    releaseToFirstSoundSec: up && firstSeg ? +(firstSeg.when - up.a).toFixed(3) : null,
    releaseToFirstPropNoteSec: up && audible[0] ? +(audible[0].when - up.a).toFixed(3) : null,
    pressToRelease: down && up ? +(up.t - down.t).toFixed(0) : null,
    toasts: L.filter((e) => e.type === 'toast').map((e) => e.text),
    vibrate: L.filter((e) => e.type === 'vibrate').map((e) => e.p),
    appStates: L.filter((e) => e.type === 'appState').map((e) => `${e.prev}->${e.state}`),
    tickTimesRelUpMs: up ? ticks.map((e) => +(e.t - up.t).toFixed(0)) : null,
    ...extra,
  };
}

async function keyRotAt(t) { return ev((t) => { const k = window.__T.key; let best = null; for (const s of k) { if (s[0] <= t) best = s; else break; } return best ? best[1] : null; }, t); }

async function runCase(name, N, opts = {}, { waitEnd = true, stop = false, series = false } = {}) {
  if (only.length && !only.includes(name)) return;
  await waitFor(() => { const m = window.__v2.music; return !m || m.state === 'idle'; }, 20000);
  await sleep(800);
  const pre = await state();
  const r = await windBy(N, opts);
  let seriesFiles = null;
  if (series) seriesFiles = await frameSeries(`${name}_after-release`, 8, 40, r.k.x, r.k.y);
  const started = await waitFor((t0) => window.__T.log.some((e) => e.t >= t0 && e.type === 'songStart'), 6000, r.t0);
  await sleep(1500);
  const mid = await state();
  await page.screenshot({ path: shotP(`${name}_playing`), type: 'jpeg', quality: 80 });
  let stopRes = null, ended = null;
  if (stop && started) stopRes = await holdStop();
  else if (waitEnd && started) {
    ended = await waitFor((t0) => window.__T.log.some((e) => e.t >= t0 && e.type === 'songOver'), 220000, r.t0);
    await sleep(1500);
    await page.screenshot({ path: shotP(`${name}_end`), type: 'jpeg', quality: 80 });
  }
  const post = await state();
  const L = await logSince(r.t0);
  const ss = L.find((e) => e.type === 'songStart'), over = L.find((e) => e.type === 'songOver');
  const keyRot = { atPress: await keyRotAt(r.t0), atRelease: await keyRotAt(r.tUp + 20), atSongStart: ss ? await keyRotAt(ss.t + 60) : null, atOver: over ? await keyRotAt(over.t) : null, post: post.keyRot };
  const turnsWound = keyRot.atSongStart != null && keyRot.atPress != null ? +((keyRot.atSongStart - keyRot.atPress) / (2 * Math.PI)).toFixed(3) : null;
  const turnsAtRelease = keyRot.atRelease != null && keyRot.atPress != null ? +((keyRot.atRelease - keyRot.atPress) / (2 * Math.PI)).toFixed(3) : null;
  const unwoundBack = keyRot.atOver != null && keyRot.atPress != null ? +((keyRot.atOver - keyRot.atPress) / (2 * Math.PI)).toFixed(3) : null;
  const upE = L.find((e) => e.type === 'pointerup' || e.type === 'pointercancel');
  const keyTrace = upE ? await ev((a) => window.__T.key.filter((k) => k[0] >= a - 600 && k[0] <= a + 2500).map((k) => [k[0] - Math.round(a), +(k[1] / (2 * Math.PI)).toFixed(3)]), upE.t) : null;   // [ms 相对松手, 钥匙转角（圈）]
  // 声音：松手前 0.5 s 到松手后 8 s，每 0.25 s 一格取最大 RMS（dBFS）；整首期间的最大 / 平均
  const audioEnv = upE ? await ev(([a0, aEnd]) => { const out = []; for (let b = -0.5; b < 8; b += 0.25) { let m = 0; for (const [t, r] of window.__LVL) if (t >= a0 + b && t < a0 + b + 0.25 && r > m) m = r; out.push([+b.toFixed(2), m > 0 ? +(20 * Math.log10(m)).toFixed(1) : -120]); } let mx = 0, sum = 0, n = 0, quiet = 0; for (const [t, r] of window.__LVL) if (t >= a0 && t <= aEnd) { if (r > mx) mx = r; sum += r; n++; if (r < 1e-4) quiet++; } return { binsDb: out, songMaxDb: mx > 0 ? +(20 * Math.log10(mx)).toFixed(1) : -120, songMeanRms: n ? +(sum / n).toFixed(5) : 0, samples: n, nearSilentFrac: n ? +(quiet / n).toFixed(3) : null }; }, [upE.a, over ? over.a : upE.a + 30]) : null;
  const s = summarize(name, r, L, { started, ended, stopRes, pre, mid, post, keyRot, turnsAtRelease, turnsWound, residualTurnsAtEnd: unwoundBack, seriesFiles, keyTrace, audioEnv });
  cases.push(s);
  console.log(JSON.stringify({ case: name, clicks: s.clicksBeforeRelease, auto: s.clicksAutoAfterRelease, laps: s.songStartLaps, lapEv: s.lapEvents, over: s.songOver, notes: s.notesAudible, rel2snd: s.releaseToFirstSoundSec, rel2note: s.releaseToFirstPropNoteSec, dur: s.songDurSec, turnsRel: turnsAtRelease, turns: turnsWound, resid: unwoundBack, toasts: s.toasts, post: { a: post.appState, m: post.music } }));
}

const keyInfo = await keyPoint();
console.log('key', keyInfo);
await page.screenshot({ path: shotP('0_ready'), type: 'jpeg', quality: 80 });

await runCase('tap', 0, {}, { waitEnd: true });
await runCase('c7', 7, {}, { waitEnd: true, series: true });
await runCase('c2', 2, {}, { waitEnd: true });
await runCase('c1', 1, {}, { stop: true });
await runCase('c3', 3, {}, { waitEnd: true });
await runCase('c4', 4, {}, { stop: true });
await runCase('c6', 6, {}, { stop: true });
await runCase('tiny', 0, { tiny: true }, { stop: true });
await runCase('c7fast', 7, { fast: true }, { stop: true });
await runCase('c7again', 7, {}, { stop: true });
await runCase('c8', 8, {}, { stop: true });

const out = { device: DEV, viewport: [W, H], inputMethod: phone ? 'CDP Input.dispatchTouchEvent（touchStart/touchMove/touchEnd，pointerType=touch）' : 'page.mouse.move/down/up（pointerType=mouse）', welcomeDismissed: !!btn, keyInfo, cases, errs, cnt: await ev(() => window.__T.cnt) };
fs.writeFileSync(path.join(HERE, `report_${DEV}${only.length ? '_' + only.join('-') : ''}.json`), JSON.stringify(out, null, 2));
console.log('errs', JSON.stringify(errs));
await browser.close();
