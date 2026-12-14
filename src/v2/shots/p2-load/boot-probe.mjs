// 启动实测（P2 启动线）：冷 / 热、各阶段耗时、逐程序编译耗时、首帧、之后的帧时。
//   node src/v2/shots/p2-load/boot-probe.mjs [--phone] [--sync] [--warm] [--runs N] [--q low|high] [--extra "&ff=luxe"] [--base http://127.0.0.1:5210/v2.html] [--hash "#..."] [--out file.json]
//   --sync   诊断模式：每次 linkProgram 后立刻查 LINK_STATUS（强制串行同步），得到每个程序自己的编译 + 链接耗时。会改变总耗时，只用来排名。
//   --warm   同一个用户目录连开两次（第二次 = 浏览器着色器磁盘缓存已热）；不加 = 每次全新用户目录（冷）。
// 不改页面代码：全部靠 evaluateOnNewDocument 挂钩（getContext / compileShader / linkProgram / rAF / window.__v2）。
// 页面若有 window.__boot（P2 加的启动打点），一并收下。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const phone = args.includes('--phone'), sync = args.includes('--sync'), warm = args.includes('--warm');
const runs = +opt('runs', warm ? 2 : 1);
const W = phone ? 390 : 1920, H = phone ? 844 : 1080;
const base = opt('base', 'http://127.0.0.1:5210/v2.html');
const url = `${base}?capture=1${opt('q', '') ? '&q=' + opt('q', '') : ''}${opt('extra', '')}${opt('hash', '')}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const udd = fs.mkdtempSync(path.join(os.tmpdir(), 'mbprobe-'));

const HOOK = (SYNC) => {
  try { localStorage.clear(); } catch (e) { /* */ }
  window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
  const P = window.__probe = { t: {}, links: [], frames: [], longtasks: [], nShaders: 0, nLinks: 0 };
  const now = () => performance.now();
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, o) { if (/webgl/.test(type) && P.t.ctx == null && this.id === 'c') P.t.ctx = now(); return gc.call(this, type, o); };
  const proto = WebGL2RenderingContext.prototype;
  const cs = proto.compileShader, lp = proto.linkProgram, ss = proto.shaderSource, at = proto.attachShader;
  const srcLen = new WeakMap(); P.fsLen = new WeakMap();
  proto.shaderSource = function (s, src) { srcLen.set(s, src.length); return ss.call(this, s, src); };
  proto.attachShader = function (p, s) { if (this.getShaderParameter(s, this.SHADER_TYPE) === this.FRAGMENT_SHADER) P.fsLen.set(p, srcLen.get(s)); return at.call(this, p, s); };
  proto.compileShader = function (s) { P.nShaders++; if (P.t.firstShader == null) P.t.firstShader = now(); return cs.call(this, s); };
  P.byProg = new WeakMap();
  proto.linkProgram = function (p) {
    const t0 = now(); lp.call(this, p); P.nLinks++;
    const rec = { t: +t0.toFixed(1), ms: null };
    if (SYNC) { this.getProgramParameter(p, this.LINK_STATUS); rec.ms = +(now() - t0).toFixed(1); }
    P.links.push(rec); P.byProg.set(p, rec);
  };
  let v2 = undefined;
  Object.defineProperty(window, '__v2', { configurable: true, get() { return v2; }, set(v) { v2 = v; if (P.t.v2 == null) P.t.v2 = now(); } });
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => { const t0 = now(); cb(ts); const t1 = now(); if (P.t.v2 != null && P.frames.length < 4000) P.frames.push([+t0.toFixed(1), +(t1 - t0).toFixed(2), P.nLinks]); });
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) P.longtasks.push([+e.startTime.toFixed(0), +e.duration.toFixed(0)]); }).observe({ type: 'longtask', buffered: true }); } catch (e) { /* */ }
};

const out = { url, phone, sync, warm, runs: [] };
for (let run = 0; run < runs; run++) {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
    userDataDir: warm ? udd : fs.mkdtempSync(path.join(os.tmpdir(), 'mbprobe-')),
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
    protocolTimeout: 300000,
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 3 : 1, isMobile: phone, hasTouch: phone });
    const errs = [];
    page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
    await page.evaluateOnNewDocument(HOOK, sync);
    const t0 = Date.now();
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 280000, polling: 50 });
    await page.evaluate(() => new Promise((r) => { let k = 0; const f = () => (++k >= 90 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
    await sleep(2500);
    const r = await page.evaluate(() => {
      const P = window.__probe, v = window.__v2, R = v.ctx.renderer;
      const gl = R.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const nav = performance.getEntriesByType('navigation')[0];
      const res = performance.getEntriesByType('resource');
      const js = res.filter((e) => /\.js|\.mjs|\/@/.test(e.name));
      const progs = R.info.programs.map((p) => {
        const rec = P.byProg.get(p.program) || {};
        const ck = String(p.cacheKey);
        const tag = (ck.match(/\|(ramp|brush):[^,|]{0,40}/) || [])[0] || (ck.match(/(prop-[\w-]+|fx-[\w-]+|bladegrass[\w-]*|flowers[\w-]*)/) || [])[0] || '';
        return { name: p.name, ms: rec.ms ?? null, t: rec.t ?? null, usedTimes: p.usedTimes, tag: tag.replace(/\s+/g, ' '), keyLen: ck.length, fsLen: P.fsLen.get(p.program) ?? null, head: ck.slice(0, 24), tail: ck.slice(-90).replace(/\s+/g, ' ') };
      });
      const firstFrame = P.frames[0] || null;
      const after = P.frames.slice(5).map((f) => f[1]);
      after.sort((a, b) => a - b);
      return {
        gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?',
        parallelExt: !!gl.getExtension('KHR_parallel_shader_compile'),
        t: { domContentLoaded: +nav.domContentLoadedEventEnd.toFixed(0), load: +nav.loadEventEnd.toFixed(0), lastJsEnd: +Math.max(0, ...js.map((e) => e.responseEnd)).toFixed(0), nJs: js.length,
          ctx: +(P.t.ctx ?? -1).toFixed(0), firstShader: +(P.t.firstShader ?? -1).toFixed(0), ready: +P.t.v2.toFixed(0), firstFrameStart: firstFrame ? firstFrame[0] : null, firstFrameMs: firstFrame ? firstFrame[1] : null,
          precompileMs: window.__v2precompileMs ?? null },
        boot: window.__boot ? window.__boot.marks : null, bootProgs: window.__boot ? [window.__boot.programsCompiled, window.__boot.programsAfterFrame1] : null,
        nPrograms: R.info.programs.length, nLinks: P.nLinks, nShaders: P.nShaders,
        linksBeforeReady: P.links.filter((l) => l.t < P.t.v2).length,
        linksInFirst5Frames: P.frames.slice(0, 5).map((f) => f[2]),
        frameMs: { p50: after[Math.floor(after.length * 0.5)], p95: after[Math.floor(after.length * 0.95)], max: after[after.length - 1], n: after.length },
        first10: P.frames.slice(0, 10).map((f) => f[1]),
        slowFrames: P.frames.filter((f) => f[1] > 25).map((f) => [Math.round(f[0] - P.t.v2), f[1], f[2]]),   // [揭开后毫秒, 帧耗时, 当时已链接的程序数]
        warm: v.warmup ? v.warmup.stats() : null,
        longtasks: P.longtasks.filter((l) => l[1] > 200),
        sumLinkMs: +P.links.reduce((s, l) => s + (l.ms || 0), 0).toFixed(0),
        programs: progs.sort((a, b) => (b.ms ?? 0) - (a.ms ?? 0)),
        keys: R.info.programs.map((p) => String(p.cacheKey)).sort(),
      };
    });
    r.wallToReadyMs = Date.now() - t0;
    r.errors = errs;
    const keysHash = (await import('node:crypto')).createHash('sha1').update(r.keys.join('\n')).digest('hex').slice(0, 12);
    r.keysHash = keysHash; r.keyTails = r.keys.map((k) => k.slice(-120).replace(/\s+/g, " ")); delete r.keys;
    out.runs.push(r);
    console.log(`run ${run}: gpu=${r.gpu.slice(0, 60)} par=${r.parallelExt} programs=${r.nPrograms} links=${r.nLinks} ctx=${r.t.ctx} ready=${r.t.ready} precompile=${r.t.precompileMs} firstFrame=${r.t.firstFrameMs} wall=${r.wallToReadyMs} keys=${keysHash} p50=${r.frameMs.p50} max=${r.frameMs.max} errs=${errs.length}`);
  } finally { await browser.close(); }
}
const file = opt('out', null);
if (file) fs.writeFileSync(file, JSON.stringify(out, null, 1));
else console.log(JSON.stringify(out.runs.map((r) => ({ t: r.t, boot: r.boot, sumLinkMs: r.sumLinkMs, top: r.programs.slice(0, 12) })), null, 1));
