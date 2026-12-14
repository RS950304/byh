// [p21·加载] 首开分段实测：生产构建 + 节流（手机 = Fast 4G + 4× CPU；电脑 = 不节流），冷缓存（每次全新用户目录）。
//   node src/v2/shots/p21-load/load-probe.mjs --base http://127.0.0.1:5321/musicbox/dist-p21/v2.html [--phone] [--recv] [--runs N] [--shots dir] [--tag name] [--out file.json]
//   --phone  390×844 DPR3 触屏 + Fast 4G（1.01 MB/s、往返 165 ms，DevTools 预设）+ CPU 4× 降速
//   --recv   收礼链接（src/v2/shots/p21-load/link.txt；没有就先跑 make-link.mjs）
//   --shots  另外录一遍屏（CDP screencast，不截图不打断），取 0.5/1/2/3/5/8/10/15/20/25/30 秒最近的一帧存 jpg
// 时间都从导航开始（performance.now()）算。画面上的「第一次看到 X」靠页面里的 MutationObserver / rAF 轮询记，不靠截图。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer, { PredefinedNetworkConditions } from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const phone = args.includes('--phone'), recv = args.includes('--recv');
const runs = +opt('runs', 1);
const base = opt('base', 'http://127.0.0.1:5321/musicbox/dist-p21/v2.html');
const shotsDir = opt('shots', null), tag = opt('tag', (phone ? 'phone' : 'desk') + (recv ? '_recv' : '_make'));
const W = phone ? 390 : 1920, H = phone ? 844 : 1080;
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
const link = recv ? fs.readFileSync(path.join(here, 'link.txt'), 'utf8').trim() : '';
const url = `${base}?capture=1${recv ? '#' + link : ''}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOT_T = [0.5, 1, 2, 3, 5, 8, 10, 15, 20, 25, 30, 35, 40];

const HOOK = () => {
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) { /* */ }
  try { performance.setResourceTimingBufferSize(2000); } catch (e) { /* */ }
  window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
  const P = window.__probe = { t: {}, nLinks: 0, longtasks: [], seen: {} };
  const now = () => Math.round(performance.now());
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, o) { if (/webgl/.test(type) && P.t.ctx == null && this.id === 'c') P.t.ctx = now(); return gc.call(this, type, o); };
  const proto = WebGL2RenderingContext.prototype, lp = proto.linkProgram, cs = proto.compileShader;
  proto.compileShader = function (s) { if (P.t.firstShader == null) P.t.firstShader = now(); return cs.call(this, s); };
  proto.linkProgram = function (p) { P.nLinks++; if (P.t.firstLink == null) P.t.firstLink = now(); P.t.lastLink = now(); return lp.call(this, p); };
  let v2;
  Object.defineProperty(window, '__v2', { configurable: true, get() { return v2; }, set(v) { v2 = v; if (P.t.ready == null) P.t.ready = now(); } });
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) P.longtasks.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch (e) { /* */ }
  // 画面上第一次出现：加载屏、信封（收礼）、信封提示字、静帧、画布有内容（加载屏开始退）
  const vis = (el) => { if (!el || !el.isConnected) return false; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return false; let e = el; while (e && e !== document.documentElement) { if (+getComputedStyle(e).opacity < 0.5) return false; e = e.parentElement; } const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const watch = { boot: '#boot .bt-card', earlyEnv: '#boot .bt-env.on', envelope: '.rt-cap', letter: '#letter.on' };   // earlyEnv = [p21] 加载屏上先出的信封；envelope = 桌上信封的说明字（可以点了）
  const poll = () => {
    for (const k in watch) if (P.seen[k] == null) { const e = document.querySelector(watch[k]); if (e && vis(e)) P.seen[k] = now(); }
    const b = document.getElementById('boot');
    if (P.seen.bootGone == null && P.seen.boot != null && (!b || !b.isConnected || b.classList.contains('out'))) P.seen.bootGone = now();
    if (P.seen.ready == null || P.seen.envelope == null || P.seen.letter == null) requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);
};

async function launch() {
  return puppeteer.launch({
    executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
    userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbp21-')),
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
    protocolTimeout: 300000,
  });
}

async function one(withShots) {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 3 : 1, isMobile: phone, hasTouch: phone });
    if (phone) { await page.emulateNetworkConditions(PredefinedNetworkConditions['Fast 4G']); await page.emulateCPUThrottling(4); }
    const errs = [];
    page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
    page.on('requestfailed', (q) => errs.push('requestfailed ' + q.url().split('/').slice(-2).join('/') + ' ' + ((q.failure() || {}).errorText || '')));
    await page.evaluateOnNewDocument(HOOK);
    let frames = [], cdp = null, navWall = 0;
    if (withShots) {
      cdp = await page.createCDPSession();
      cdp.on('Page.screencastFrame', (f) => { frames.push({ wall: f.metadata.timestamp * 1000, data: f.data }); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: phone ? 390 : 960, maxHeight: phone ? 844 : 540, everyNthFrame: 1 });
    }
    navWall = Date.now();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 300000 });
    await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 290000, polling: 100 });
    if (recv) await page.waitForFunction('window.__probe.seen.envelope != null', { timeout: 30000, polling: 100 }).catch(() => {});
    await sleep(withShots ? Math.max(0, (SHOT_T[SHOT_T.length - 1] + 1) * 1000 - (Date.now() - navWall)) : 1500);
    const r = await page.evaluate(() => {
      const P = window.__probe, m = (window.__boot && window.__boot.marks) || {};
      const nav = performance.getEntriesByType('navigation')[0];
      const res = performance.getEntriesByType('resource');
      const kind = (n) => (/\.js(\?|$)/.test(n) ? 'js' : /\.css/.test(n) ? 'css' : /\.(webp|png|jpe?g)/.test(n) ? 'img' : /\.bin/.test(n) ? 'bin' : 'other');
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      const R = window.__v2.ctx && window.__v2.ctx.renderer;
      const list = res.map((e) => ({ f: decodeURIComponent(e.name.split('/').pop().split('?')[0]).slice(0, 40), k: kind(e.name), s: Math.round(e.startTime), e: Math.round(e.responseEnd), kb: Math.round((e.encodedBodySize || e.transferSize) / 1024) }));
      const js = list.filter((x) => x.k === 'js');
      return {
        html: Math.round(nav.responseEnd), fcp: fcp ? Math.round(fcp.startTime) : null, dcl: Math.round(nav.domContentLoadedEventEnd),
        jsEnd: Math.max(0, ...js.map((x) => x.e)), jsKB: js.reduce((a, x) => a + x.kb, 0), nJs: js.length,
        marks: m, t: P.t, seen: P.seen, nLinks: P.nLinks, programs: R ? R.info.programs.length : null, firstFramePrograms: window.__v2.firstFramePrograms,
        longtasks: P.longtasks.filter((l) => l[1] >= 200),
        res: list.filter((x) => x.k !== 'js' || x.kb > 20).sort((a, b) => a.s - b.s),
        beforeReveal: { n: list.filter((x) => x.e <= (m.reveal || 1e9)).length, kb: list.filter((x) => x.e <= (m.reveal || 1e9)).reduce((a, x) => a + x.kb, 0) },
      };
    });
    r.errors = errs;
    if (withShots) {
      await cdp.send('Page.stopScreencast').catch(() => {});
      fs.mkdirSync(shotsDir, { recursive: true });
      // screencast 时间戳是墙钟；用导航那一刻对齐（误差约几十毫秒）
      const t0 = navWall;
      const saved = [];
      for (const T of SHOT_T) {
        const cand = frames.filter((f) => f.wall - t0 <= T * 1000);
        const f = cand[cand.length - 1];
        if (!f) continue;
        const name = `${tag}_${String(T).replace('.', '_')}s.jpg`;
        fs.writeFileSync(path.join(shotsDir, name), Buffer.from(f.data, 'base64'));
        saved.push(name);
      }
      r.shots = saved;
    }
    return r;
  } finally { await browser.close(); }
}

const out = { url: url.slice(0, 160), phone, recv, runs: [] };
for (let i = 0; i < runs; i++) {
  const r = await one(false);
  out.runs.push(r);
  const m = r.marks, s = r.seen;
  console.log(`[${tag}] run ${i}: html=${r.html} fcp=${r.fcp} jsEnd=${r.jsEnd}(${r.jsKB}KB/${r.nJs}) modules=${m.modules} tex=${m.textures} sceneBuilt=${m.sceneBuilt} compiled=${m.compiled} frame1=${m.frame1Done} revealed=${m.revealed} ready=${r.t.ready} earlyEnv=${s.earlyEnv ?? '-'} env=${s.envelope ?? '-'} progs=${r.firstFramePrograms}/${r.programs} links=${r.nLinks} fsh=${r.t.firstShader} glEarly=${m.glEarly ?? "-"} errs=${r.errors.length}`);
}
if (shotsDir) { const r = await one(true); out.shotRun = { marks: r.marks, seen: r.seen, shots: r.shots }; console.log(`[${tag}] shots: ${r.shots.join(' ')}`); }
const file = opt('out', null);
if (file) fs.writeFileSync(file, JSON.stringify(out, null, 1));
