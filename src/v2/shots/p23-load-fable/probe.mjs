// [p23·加载·Fable] 首开复测：分段时刻 + 网络瀑布 + 每个着色器程序的编译时长 + （可选）主线程 CPU 采样。
//   node src/v2/shots/p23-load-fable/probe.mjs --base http://127.0.0.1:5347/v2.html [--phone] [--recv] [--runs 3]
//        [--cpu 4] [--warm] [--profile --saveprof x.cpuprofile] [--out file.json] [--tag name]
//   --phone    390×844 DPR3 触屏 + Fast 4G + CPU 降速（默认 4×，--cpu 改）
//   --net      手机档的网络预设："Fast 4G"（默认，约 9 Mbps / 往返 165 ms）、"Slow 4G"（约 1.6 Mbps）、"Fast 3G"、"Slow 3G"
//   --recv     收礼链接（本目录 link.txt；先跑 make-link.mjs）
//   --warm     同一个浏览器里先开一遍、关掉，再开第二遍，只记第二遍（HTTP 缓存、V8 代码缓存、显卡着色器磁盘缓存都是热的 = 回访）
//   --nopar    假装没有 KHR_parallel_shader_compile：模拟不支持并行编译的浏览器，顺便量出每个程序同步编译的时长（progs[].sync）
//   --gpuwarm  先在别的页建过一个 WebGL2 上下文再测（去掉无头浏览器显卡进程冷启动那一两秒）
//   --shaders  记每个程序「发出→就绪」的时间线（每 40 毫秒轮询，有开销，别和正式计时混用）；用 shaders.mjs 看
//   --profile  开 V8 采样（500 微秒），原始结果存 --saveprof；再用 analyze.mjs 出表。配合不压缩 + sourcemap 的包能归到源文件 / 函数。
//              采样本身有开销，只看排名和占比，不当绝对耗时。
// 冷缓存：每次全新用户目录。时间都从导航开始算（performance.now()，毫秒）。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer, { PredefinedNetworkConditions } from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const has = (k) => args.includes('--' + k);
const phone = has('phone'), recv = has('recv'), warm = has('warm'), profile = has('profile'), nopar = has('nopar'), gpuwarm = has('gpuwarm');
const runs = +opt('runs', 1), cpuRate = +opt('cpu', 4);
const base = opt('base', 'http://127.0.0.1:5347/v2.html');
const tag = opt('tag', (phone ? 'phone' : 'desk') + (recv ? '_recv' : '_make') + (warm ? '_warm' : '') + (nopar ? '_nopar' : '') + (gpuwarm ? '_gpuwarm' : ''));
const W = phone ? 390 : 1920, H = phone ? 844 : 1080;
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
const link = recv ? fs.readFileSync(path.join(here, 'link.txt'), 'utf8').trim() : '';
const url = `${base}?capture=1${recv ? '#' + link : ''}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HOOK = (withMarks, noPar, pollShaders) => {
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) { /* */ }
  try { performance.setResourceTimingBufferSize(2000); } catch (e) { /* */ }
  window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
  const P = window.__probe = { t: {}, nLinks: 0, longtasks: [], seen: {}, progs: [], glSync: { link: 0, tex: 0, buf: 0, read: 0 }, ext: null };
  const now = () => performance.now();
  if (withMarks) {   // 采样对齐：每打一个点跑一个名叫 MARK_<名字> 的函数空转 1.2 毫秒，采样里看得到
    const spin = (name) => new Function(`return function ${name.replace(/\W/g, '_')}() { const t = performance.now(); while (performance.now() - t < 1.2); }`)();
    window.__boot = { marks: new Proxy({}, { set(t, k, v) { t[k] = v; spin('MARK_' + String(k))(); return true; } }) };
  }
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, o) {
    const first = /webgl/.test(type) && P.t.ctx == null && this.id === 'c';
    const t0 = now(); const r = gc.call(this, type, o);
    if (first) { P.t.ctx = Math.round(now()); P.t.ctxMs = Math.round(now() - t0); try { P.ext = { parallel: !!r.getExtension('KHR_parallel_shader_compile'), n: r.getSupportedExtensions().length, maxTex: r.getParameter(r.MAX_TEXTURE_SIZE) }; const d = r.getExtension('WEBGL_debug_renderer_info'); if (d) P.ext.gpu = r.getParameter(d.UNMASKED_RENDERER_WEBGL); } catch (e) { /* */ } }
    return r;
  };
  const proto = WebGL2RenderingContext.prototype;
  if (noPar) {   // 假装没有 KHR_parallel_shader_compile（模拟不支持并行编译的浏览器；同时能量出每个程序同步编要多久）
    const ge = proto.getExtension, gs = proto.getSupportedExtensions;
    proto.getExtension = function (n) { return n === 'KHR_parallel_shader_compile' ? null : ge.call(this, n); };
    proto.getSupportedExtensions = function () { return (gs.call(this) || []).filter((n) => n !== 'KHR_parallel_shader_compile'); };
  }
  const lp = proto.linkProgram, cs = proto.compileShader, ss = proto.shaderSource, as = proto.attachShader, gp = proto.getProgramParameter;
  const names = new WeakMap(), pinfo = new WeakMap(), pend = new Set();
  // 编译时间线：每 40 毫秒问一遍还没好的程序（COMPLETION_STATUS_KHR 不阻塞）。主线程被长任务占着时问不了，done 只会偏晚不会偏早（lag = 距上次问隔了多久）
  let lastPoll = 0;
  if (pollShaders && !noPar) setInterval(() => { const t = now(), lag = Math.round(t - lastPoll); lastPoll = t; for (const e of pend) { const [g, p, rec] = e; if (rec.done != null) { pend.delete(e); continue; } let ok = false; try { ok = gp.call(g, p, 0x91B1); } catch (err) { ok = true; } if (ok) { rec.done = Math.round(t); rec.lag = lag; pend.delete(e); } } }, 40);
  // 认程序：SHADER_NAME（多数材质没起名）+ 片元着色器里头几个自定义 uniform（uXxx）当特征
  proto.shaderSource = function (s, src) { const m = /#define SHADER_NAME (\S+)/.exec(src); const us = []; const re = /uniform\s+\w+\s+(u[A-Z]\w*)/g; let q; while ((q = re.exec(src)) && us.length < 5) us.push(q[1]); names.set(s, { name: m ? m[1] : '', len: src.length, sig: us.join(','), frag: !/gl_Position\s*=/.test(src) }); return ss.call(this, s, src); };
  proto.attachShader = function (p, s) { const n = names.get(s); const i = pinfo.get(p) || { name: '', len: 0 }; if (n) { i.name = n.name || i.name; i.len += n.len; if (n.frag || !i.sig) i.sig = n.sig; } pinfo.set(p, i); return as.call(this, p, s); };
  proto.compileShader = function (s) { if (P.t.firstShader == null) P.t.firstShader = Math.round(now()); return cs.call(this, s); };
  proto.linkProgram = function (p) {
    P.nLinks++; if (P.t.firstLink == null) P.t.firstLink = Math.round(now()); P.t.lastLink = Math.round(now());
    const i = pinfo.get(p) || { name: '?', len: 0 }; i.t0 = now(); i.rec = { name: i.name, sig: i.sig || '', len: i.len, t0: Math.round(i.t0), done: null, sync: 0 }; P.progs.push(i.rec); pinfo.set(p, i); pend.add([this, p, i.rec]);
    const t = now(); const r = lp.call(this, p); P.glSync.link += now() - t; return r;
  };
  proto.getProgramParameter = function (p, pname) {
    const t = now(); const r = gp.call(this, p, pname); const dt = now() - t;
    const i = pinfo.get(p);
    if (i && i.rec && i.rec.done == null) {
      if (pname === 0x91B1 && r) i.rec.done = Math.round(now());                       // COMPLETION_STATUS_KHR：并行编完
      else if (pname === 0x8B82) { i.rec.done = Math.round(now()); i.rec.sync = Math.round(dt); }   // LINK_STATUS：同步等它编完，dt = 主线程被卡多久
    }
    return r;
  };
  for (const [k, fns] of Object.entries({ tex: ['texImage2D', 'texSubImage2D', 'texStorage2D', 'texImage3D', 'generateMipmap'], buf: ['bufferData', 'bufferSubData'], read: ['readPixels'] })) {
    for (const f of fns) { const o = proto[f]; proto[f] = function (...a) { const t = now(); const r = o.apply(this, a); P.glSync[k] += now() - t; return r; }; }
  }
  let v2;
  Object.defineProperty(window, '__v2', { configurable: true, get() { return v2; }, set(v) { v2 = v; if (P.t.ready == null) P.t.ready = Math.round(now()); } });
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) P.longtasks.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch (e) { /* */ }
  const vis = (el) => { if (!el || !el.isConnected) return false; const cs2 = getComputedStyle(el); if (cs2.display === 'none' || cs2.visibility === 'hidden') return false; let e = el; while (e && e !== document.documentElement) { if (+getComputedStyle(e).opacity < 0.5) return false; e = e.parentElement; } const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const watch = { boot: '#boot .bt-card', earlyEnv: '#boot .bt-env.on', envelope: '.rt-cap', letter: '#letter.on' };
  const poll = () => {
    for (const k in watch) if (P.seen[k] == null) { const e = document.querySelector(watch[k]); if (e && vis(e)) P.seen[k] = Math.round(now()); }
    const b = document.getElementById('boot');
    if (P.seen.bootGone == null && P.seen.boot != null && (!b || !b.isConnected || b.classList.contains('out'))) P.seen.bootGone = Math.round(now());
    if (P.seen.bootGone == null || P.seen.envelope == null) setTimeout(poll, 150);   // 每 150 毫秒查一次（getComputedStyle 会强制算样式，别每帧查）
  };
  setTimeout(poll, 0);
};

async function launch(dir) {
  return puppeteer.launch({
    executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: dir,
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
    protocolTimeout: 300000,
  });
}

async function visit(browser, prof) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 3 : 1, isMobile: phone, hasTouch: phone });
  if (phone) { await page.emulateNetworkConditions(PredefinedNetworkConditions[opt('net', 'Fast 4G')]); await page.emulateCPUThrottling(cpuRate); }
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  page.on('requestfailed', (q) => errs.push('requestfailed ' + q.url().split('/').slice(-2).join('/') + ' ' + ((q.failure() || {}).errorText || '')));
  await page.evaluateOnNewDocument(HOOK, !!prof, nopar, has('shaders'));
  let cdp = null;
  if (prof) { cdp = await page.createCDPSession(); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 300000 });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true && window.__boot.marks.revealed != null', { timeout: 290000, polling: 100 });
  if (recv) await page.waitForFunction('window.__probe.seen.envelope != null', { timeout: 30000, polling: 100 }).catch(() => {});
  let cpu = null;
  if (prof) cpu = (await cdp.send('Profiler.stop')).profile;
  await sleep(prof ? 200 : 4000);   // 不采样时多等 4 秒：看揭开后后台还在编什么
  const r = await page.evaluate(() => {
    const P = window.__probe, m = { ...((window.__boot && window.__boot.marks) || {}) };
    const nav = performance.getEntriesByType('navigation')[0];
    const res = performance.getEntriesByType('resource');
    const kind = (n) => (/\.js(\?|$)/.test(n) ? 'js' : /\.css/.test(n) ? 'css' : /\.(webp|png|jpe?g)/.test(n) ? 'img' : /\.(bin|mp3|ogg|wav)/.test(n) ? 'bin' : 'other');
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    const R = window.__v2.ctx && window.__v2.ctx.renderer;
    const list = res.map((e) => ({ f: decodeURIComponent(e.name.split('/').pop().split('?')[0]).slice(0, 44), k: kind(e.name), s: Math.round(e.startTime), e: Math.round(e.responseEnd), kb: +(e.transferSize / 1024).toFixed(1), raw: +(e.decodedBodySize / 1024).toFixed(1) }));
    const upTo = (t) => { const a = list.filter((x) => x.e <= t); return { n: a.length, kb: Math.round(a.reduce((s, x) => s + x.kb, 0)) }; };
    const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
    const I = R ? R.info : null;
    return {
      html: Math.round(nav.responseEnd), htmlKB: +(nav.transferSize / 1024).toFixed(1), fcp: fcp ? Math.round(fcp.startTime) : null, dcl: Math.round(nav.domContentLoadedEventEnd),
      marks: m, t: P.t, seen: P.seen, nLinks: P.nLinks, ext: P.ext, glSync: Object.fromEntries(Object.entries(P.glSync).map(([k, v]) => [k, Math.round(v)])),
      programs: I ? I.programs.length : null, firstFramePrograms: window.__v2.firstFramePrograms, geometries: I ? I.memory.geometries : null, textures: I ? I.memory.textures : null,
      calls: I ? I.render.calls : null, tris: I ? I.render.triangles : null, heapMB: mem,
      longtasks: P.longtasks.filter((l) => l[1] >= 100), progs: P.progs,
      res: list.sort((a, b) => a.s - b.s), byKind: ['js', 'css', 'img', 'bin', 'other'].map((k) => { const a = list.filter((x) => x.k === k); return { k, n: a.length, kb: Math.round(a.reduce((s, x) => s + x.kb, 0)), raw: Math.round(a.reduce((s, x) => s + x.raw, 0)), end: Math.max(0, ...a.map((x) => x.e)) }; }),
      beforeModules: upTo(m.modules || 0), beforeReveal: upTo(m.reveal || 1e9), all: upTo(1e12),
    };
  });
  r.errors = errs;
  await page.close();
  return { r, cpu };
}

const out = { url: url.slice(0, 120), phone, recv, warm, nopar, gpuwarm, cpuRate: phone ? cpuRate : 1, runs: [] };
for (let i = 0; i < runs; i++) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbp23-'));
  const browser = await launch(dir);
  try {
    if (gpuwarm) {   // 先在另一页建一个 WebGL2 上下文、编一个小程序并画一下：显卡进程和 D3D 设备已经热了（真实用户的浏览器一般早就开着）
      const pg = await browser.newPage();
      await pg.goto('about:blank');
      await pg.evaluate(() => { const c = document.createElement('canvas'); document.body.appendChild(c); const g = c.getContext('webgl2'); const mk = (t, s) => { const sh = g.createShader(t); g.shaderSource(sh, s); g.compileShader(sh); return sh; }; const p = g.createProgram(); g.attachShader(p, mk(g.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(0.,0.,0.,1.);gl_PointSize=1.;}')); g.attachShader(p, mk(g.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float;out vec4 o;void main(){o=vec4(1.);}')); g.linkProgram(p); g.useProgram(p); g.drawArrays(g.POINTS, 0, 1); g.finish(); window.__keep = g; return g.getProgramParameter(p, g.LINK_STATUS); });
      await sleep(500);
    }
    if (warm) { await visit(browser, false); await sleep(1500); }
    const { r, cpu } = await visit(browser, profile);
    if (cpu) fs.writeFileSync(opt('saveprof', path.join(os.tmpdir(), `mbp23_${tag}.cpuprofile`)), JSON.stringify(cpu));   // 原始采样（可拖进 DevTools Performance 面板看火焰图）；用 analyze.mjs 出表
    out.runs.push(r);
    const m = r.marks, s = r.seen, js = r.byKind[0];
    const done = r.progs.filter((p) => p.done != null), dur = done.map((p) => p.done - p.t0).sort((a, b) => b - a);
    console.log(`[${tag}] run ${i}: html=${r.html} fcp=${r.fcp} jsEnd=${js.end}(${js.kb}KB/${js.n}) modules=${m.modules} ctx=${r.t.ctx} tex=${m.textures} layers=${m.layers} case=${m.case} mounted=${m.mounted} box=${m.box} built=${m.sceneBuilt} compiled=${m.compiled} frame1=${m.frame1}-${m.frame1Done} revealed=${m.revealed} earlyEnv=${s.earlyEnv ?? '-'} env=${s.envelope ?? '-'} progs=${r.firstFramePrograms}/${r.programs} links=${r.nLinks} par=${r.ext && r.ext.parallel} slowest=${dur.slice(0, 4).join('/')} longMax=${Math.max(0, ...r.longtasks.map((l) => l[1]))} errs=${r.errors.length}`);
  } finally { await browser.close(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 浏览器还没放手就算了 */ } }
}
const file = opt('out', null);
if (file) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(out, null, 1)); }
