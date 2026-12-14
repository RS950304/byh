// [perf] 性能线共用：开页面、挂钩（音频节点计数 / rAF 计时）、同步量一帧、取样。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import puppeteer from 'puppeteer-core';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const args = process.argv.slice(2);
export const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
export const has = (k) => args.includes('--' + k);

export const HOOK = () => {
  try { if (!window.__noClear) localStorage.clear(); } catch (e) { /* */ }
  window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };   // 不要 vite 热更新打断
  const P = window.__perf = { audio: { created: 0, finalized: 0, byType: {}, liveByType: {}, started: 0, ended: 0, ctx: 0, offline: 0, connects: 0, disconnects: 0 }, raf: { n: 0, ms: 0, max: 0 }, timers: { interval: 0 }, readbacks: 0, canvases: 0 };
  // —— 音频节点：构造计数 + FinalizationRegistry 计回收 ——
  const reg = new FinalizationRegistry((t) => { P.audio.finalized++; P.audio.liveByType[t]--; });
  const note = (n, t) => { P.audio.created++; P.audio.byType[t] = (P.audio.byType[t] || 0) + 1; P.audio.liveByType[t] = (P.audio.liveByType[t] || 0) + 1; reg.register(n, t); return n; };
  const BAC = window.BaseAudioContext && BaseAudioContext.prototype;
  if (BAC) {
    for (const k of Object.getOwnPropertyNames(BAC)) {
      if (!/^create[A-Z]/.test(k) || k === 'createBuffer' || k === 'createPeriodicWave') continue;
      const f = BAC[k];
      BAC[k] = function (...a) { return note(f.apply(this, a), k.slice(6)); };
    }
    for (const name of ['GainNode', 'OscillatorNode', 'AudioBufferSourceNode', 'BiquadFilterNode', 'ConvolverNode', 'DelayNode', 'DynamicsCompressorNode', 'StereoPannerNode', 'WaveShaperNode', 'ConstantSourceNode', 'AnalyserNode', 'PannerNode', 'IIRFilterNode', 'ChannelMergerNode', 'ChannelSplitterNode', 'AudioWorkletNode']) {
      const C = window[name]; if (!C) continue;
      window[name] = new Proxy(C, { construct(T, a, N) { return note(Reflect.construct(T, a, N), name.replace(/Node$/, '').replace(/^AudioBufferSource$/, 'BufferSource')); } });
    }
    const st = AudioScheduledSourceNode.prototype.start;
    AudioScheduledSourceNode.prototype.start = function (...a) { P.audio.started++; this.addEventListener('ended', () => { P.audio.ended++; }, { once: true }); return st.apply(this, a); };
    const cn = AudioNode.prototype.connect, dc = AudioNode.prototype.disconnect;
    AudioNode.prototype.connect = function (...a) { P.audio.connects++; return cn.apply(this, a); };
    AudioNode.prototype.disconnect = function (...a) { P.audio.disconnects++; return dc.apply(this, a); };
    for (const [name, key] of [['AudioContext', 'ctx'], ['OfflineAudioContext', 'offline']]) {
      const C = window[name]; if (!C) continue;
      window[name] = new Proxy(C, { construct(T, a, N) { P.audio[key]++; return Reflect.construct(T, a, N); } });
    }
  }
  // —— rAF：次数、回调里的主线程时间 ——
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => { const t0 = performance.now(); cb(ts); const d = performance.now() - t0; P.raf.n++; P.raf.ms += d; if (d > P.raf.max) P.raf.max = d; });
  const si = window.setInterval; window.setInterval = (...a) => { P.timers.interval++; return si(...a); };
  // —— 回读 / 临时画布 ——
  const tdu = HTMLCanvasElement.prototype.toDataURL; HTMLCanvasElement.prototype.toDataURL = function (...a) { P.readbacks++; return tdu.apply(this, a); };
  const tb = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function (...a) { P.readbacks++; return tb.apply(this, a); };
  const ce = document.createElement.bind(document); document.createElement = (t, ...a) => { if (String(t).toLowerCase() === 'canvas') P.canvases++; return ce(t, ...a); };
};

export async function launch({ w = 1920, h = 1080, dsf = 1.5, phone = false, headless = 'new', extraArgs = [] } = {}) {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless,
    userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbperf-')),
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', '--js-flags=--expose-gc', '--enable-precise-memory-info', `--window-size=${w},${h}`, ...extraArgs],
    protocolTimeout: 600000,
  });
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: dsf, isMobile: phone, hasTouch: phone });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await page.evaluateOnNewDocument(HOOK);
  const cdp = await page.createCDPSession();
  await cdp.send('Performance.enable');
  return { browser, page, cdp, errs };
}

export async function open(page, url) {
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 280000, polling: 100 });
}

/** 同步量 n 帧：composer.render + 读 1 个像素强制 GPU 做完，取墙钟（CPU 提交 + GPU 执行）；有计时查询扩展时再取纯 GPU 时间 */
export const syncFrame = (page, n = 12) => page.evaluate(async (n) => {
  const v = window.__v2, R = v.ctx.renderer, gl = R.getContext();
  const px = new Uint8Array(4), wall = [], cpu = [];
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const qs = [];
  for (let i = 0; i < n; i++) {
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);          // 清掉之前排队的活
    let q = null; if (ext) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
    const t0 = performance.now();
    v.composer.render(1 / 60);
    const t1 = performance.now();
    if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); qs.push(q); }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    wall.push(performance.now() - t0); cpu.push(t1 - t0);
  }
  let gpu = null;
  if (ext && qs.length) {
    for (let k = 0; k < 30; k++) { await new Promise((r) => setTimeout(r, 30)); if (gl.getQueryParameter(qs[qs.length - 1], gl.QUERY_RESULT_AVAILABLE)) break; }
    const ms = qs.filter((q) => gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)).map((q) => gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
    qs.forEach((q) => gl.deleteQuery(q));
    if (ms.length && !gl.getParameter(ext.GPU_DISJOINT_EXT)) { ms.sort((a, b) => a - b); gpu = +ms[ms.length >> 1].toFixed(2); }
  }
  const med = (a) => { a = [...a].sort((x, y) => x - y); return +a[a.length >> 1].toFixed(2); };
  return { wallMs: med(wall), submitMs: med(cpu), gpuMs: gpu };
}, n);

/** 页面内的计数 */
export const pageCounters = (page) => page.evaluate(() => {
  const v = window.__v2, R = v.ctx.renderer, P = window.__perf, I = R.info;
  let objs = 0, meshes = 0; v.scene.traverse((o) => { objs++; if (o.isMesh || o.isPoints || o.isLine) meshes++; });
  const st = (o) => { try { return o && o.stats ? o.stats() : null; } catch (e) { return null; } };
  return {
    geo: I.memory.geometries, tex: I.memory.textures, prog: I.programs.length, calls: I.render.calls, tris: I.render.triangles,
    objs, meshes, props: v.props.length, appState: v.appState, music: v.music ? v.music.state : null,
    audio: { created: P.audio.created, live: P.audio.created - P.audio.finalized, liveByType: { ...P.audio.liveByType }, active: P.audio.started - P.audio.ended, ctx: P.audio.ctx, offline: P.audio.offline, connects: P.audio.connects, disconnects: P.audio.disconnects, ctxState: v.audio && v.audio.ctx ? v.audio.ctx.state : null },
    raf: { n: P.raf.n, ms: +P.raf.ms.toFixed(1), max: +P.raf.max.toFixed(1) }, readbacks: P.readbacks, canvases: P.canvases, intervals: P.timers.interval,
    heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e5) / 10 : null, dom: document.getElementsByTagName('*').length,
    perf: v.perf ? (({ resting, scale, hz, div, frames, skipped, gpuMs, drops }) => ({ resting, scale, hz, div, frames, skipped, gpuMs: gpuMs && +gpuMs.toFixed(2), drops }))(v.perf.pacer.state) : null,
    fx: st(v.ctx.fx), wonders: st(v.ctx.wonders), eventLog: v.eventLog ? v.eventLog.length : null, hidden: document.hidden,
  };
});

export async function cdpMetrics(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
  return { heapMB: +(m.JSHeapUsedSize / 1e6).toFixed(1), nodes: m.Nodes, listeners: m.JSEventListeners, task: m.TaskDuration, script: m.ScriptDuration, layout: m.LayoutDuration + m.RecalcStyleDuration, ts: m.Timestamp };
}

/** 显卡遥测：nvidia-smi 连采 n 次取均值（整机数字，别的进程也算在里面，只能当相对量） */
export function gpuTelemetry(n = 4, gapMs = 500) {
  return new Promise((res) => {
    const out = []; let k = 0;
    const one = () => execFile('nvidia-smi', ['--query-gpu=utilization.gpu,power.draw,memory.used,temperature.gpu', '--format=csv,noheader,nounits'], (e, so) => {
      if (!e) out.push(so.trim().split(',').map(Number));
      if (++k < n) setTimeout(one, gapMs); else { const avg = (i) => +(out.reduce((s, r) => s + r[i], 0) / Math.max(1, out.length)).toFixed(1); res({ util: avg(0), watt: avg(1), memMB: avg(2), temp: avg(3) }); }
    });
    one();
  });
}

/** 各进程累计 CPU 秒（浏览器 / 渲染 / GPU 进程） */
export async function procCpu(browser) {
  try {
    const s = await browser.target().createCDPSession();
    const { processInfo } = await s.send('SystemInfo.getProcessInfo');
    await s.detach();
    const o = {}; for (const p of processInfo) o[p.type] = +((o[p.type] || 0) + p.cpuTime).toFixed(2);
    return o;
  } catch (e) { return null; }
}
