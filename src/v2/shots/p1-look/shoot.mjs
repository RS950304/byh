// 第 1 阶段 · 外观线（F）交付图与测量：node src/v2/shots/p1-look/shoot.mjs <tag> [--ff <开关>] [--phone] [--perf] [--views a,b]
//   tag 用在文件名上（before / after / before_luxe …）。只读运行时，不改源码。依赖 5210 上的 vite。
//   views：wide 默认全景 | back 全景转到方位 +2.4（背面岛缘，「鱼缸」最明显）| rimR 低机位右罩边 | rimL 左罩边近景 | top 罩顶经线 | base 底座 + 钥匙特写
//   每张图另出钥匙区域的亮度统计（hot = R≥250 且 G≥200 的像素占比，white = 三通道 ≥235；岛内灯池作对照）
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const tag = args[0] || 'probe';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const ff = opt('ff', '');
const phone = args.includes('--phone');
const views = opt('views', phone ? 'wide' : 'wide,back,rimR,rimL,top,base').split(',');
const OUT = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1');
const W = phone ? 390 : 1920, H = phone ? 844 : 1080;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
  protocolTimeout: 300000,
});
const rep = { tag, ff, phone };
const errs = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(`http://127.0.0.1:5210/v2.html?capture=1${phone ? '' : '&q=high'}${ff ? '&ff=' + ff : ''}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 180000 });
  await page.addStyleTag({ content: '#ui,#hint,#toast{display:none!important}' });
  const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  await frames(30);
  rep.luxe = await page.evaluate(() => window.__v2.luxe);
  rep.low = await page.evaluate(() => window.__v2.LOW);
  const setCam = (name) => page.evaluate((name) => {
    const V = window.__v2;
    V.setShot('wide');
    if (name === 'wide') return;
    const set = (C) => { for (const k of [V.cam, V.camGoal]) { if (C.az != null) k.az = C.az; if (C.pol != null) k.pol = C.pol; if (C.dist != null) k.dist = C.dist; if (C.target) k.target.set(...C.target); } };
    if (name === 'back') { set({ az: V.camGoal.az + 2.4 }); return; }
    const kw = new V.key.position.constructor(); V.key.getWorldPosition(kw); V.caseRig.worldToLocal(kw);
    if (name === 'base') set({ az: 0.42, pol: 1.32, dist: 14, target: [kw.x * 0.95, kw.y + 0.7, kw.z * 0.95] });
    if (name === 'rimR') set({ az: 0.32, pol: 1.43, dist: 12, target: [6.45, 0.7, -2.0] });       // 低机位看罩子右缘：石圈正好从玻璃轮廓后面经过
    if (name === 'rimL') set({ az: 0.32, pol: 1.25, dist: 11, target: [-5.6, 1.2, 2.6] });       // 左罩边：岛缘 + 底座过玻璃轮廓
    if (name === 'top') set({ az: 0.32, pol: 0.95, dist: 11, target: [1.0, 6.0, 0.5] });         // 罩顶经线 + 铜铃
  }, name);
  const stat = (buf) => page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/jpeg;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data; let white = 0, n = 0, sum = 0, hot = 0, mx = 0;
    for (let i = 0; i < d.length; i += 4) { n++; const mn = Math.min(d[i], d[i + 1], d[i + 2]); if (mn >= 235) white++; if (d[i] >= 250 && d[i + 1] >= 200) hot++; const l = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += l; if (l > mx) mx = l; }
    return { whitePct: +(white / n * 100).toFixed(2), hotPct: +(hot / n * 100).toFixed(2), mean: +(sum / n).toFixed(1), max: Math.round(mx) };
  }, buf.toString('base64'));
  rep.views = {};
  for (const v of views) {
    await setCam(v);
    await frames(40);
    const file = path.join(OUT, `${tag}_${v}.jpg`);
    const buf = await page.screenshot({ type: 'jpeg', quality: 92 });
    fs.writeFileSync(file, buf);
    const r = {};
    if (v === 'wide' || v === 'base') {
      const ks = await page.evaluate(() => window.__v2.keyScreen());
      const s = v === 'base' ? 2.4 : 1;
      const hw = Math.round((phone ? 50 : 110) * s), hh = Math.round((phone ? 45 : 100) * s);
      const clip = { x: Math.max(0, Math.round(ks.x - hw)), y: Math.max(0, Math.round(ks.y - hh)), width: hw * 2, height: hh * 2 };
      clip.width = Math.min(clip.width, W - clip.x); clip.height = Math.min(clip.height, H - clip.y);
      const kb = await page.screenshot({ type: 'jpeg', quality: 95, clip });
      fs.writeFileSync(path.join(OUT, `${tag}_${v}_keycrop.jpg`), kb);
      r.key = await stat(kb);
    }
    r.frame = await stat(buf);
    rep.views[v] = r;
    console.log(v, JSON.stringify(r));
  }
  if (args.includes('--perf')) {
    await setCam('wide'); await frames(30);
    rep.fps = await page.evaluate((ms) => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(+(n * 1000 / (performance.now() - t0)).toFixed(1)); }; requestAnimationFrame(f); }), 3000);
    rep.stats = await page.evaluate(() => window.__v2.stats());
    rep.sync = await page.evaluate((n) => {
      const V = window.__v2, r = V.ctx.renderer, gl = r.getContext(), px = new Uint8Array(4);
      for (let i = 0; i < 5; i++) { V.composer.render(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
      const t0 = performance.now();
      for (let i = 0; i < n; i++) { V.composer.render(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
      return +((performance.now() - t0) / n).toFixed(2);
    }, 80);
    rep.gpu = await page.evaluate(async (n) => {
      const V = window.__v2, gl = V.ctx.renderer.getContext();
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if (!ext) return null;
      const qs = [];
      for (let i = 0; i < n; i++) { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); V.composer.render(0.016); gl.endQuery(ext.TIME_ELAPSED_EXT); qs.push(q); await new Promise((r) => requestAnimationFrame(r)); }
      await new Promise((r) => setTimeout(r, 300));
      const v = [];
      for (const q of qs) { if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(ext.GPU_DISJOINT_EXT)) v.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); }
      v.sort((a, b) => a - b);
      return v.length ? { median: +v[v.length >> 1].toFixed(3), p90: +v[Math.floor(v.length * 0.9)].toFixed(3), n: v.length } : null;
    }, 60);
    rep.programs = await page.evaluate(() => window.__v2.ctx.renderer.info.programs.length);
    console.log('perf', JSON.stringify({ fps: rep.fps, sync: rep.sync, gpu: rep.gpu, calls: rep.stats.calls, tris: rep.stats.triangles, programs: rep.programs }));
  }
} finally {
  await browser.close();
}
rep.errors = errs;
fs.writeFileSync(path.join(OUT, `report_${tag}.json`), JSON.stringify(rep, null, 1));
if (errs.length) console.log('errors', errs);
