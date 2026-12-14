// 第七轮 · 精装器物交付图与测量：node src/v2/shots/m2-luxe/shoot.mjs [compare|styles|strip|phone|perf|all]
// 输出在本目录。依赖 5210 上的 vite。精装靠 ?ff=luxe（子开关 luxeEnv / luxeBase / luxeGlass / luxeFoot）。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
const DIR = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1');
const only = process.argv[2] || 'all';
const out = (n) => path.join(DIR, n);
const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(ff = '', { phone = false } = {}) {
  const W = phone ? 390 : 1920, H = phone ? 844 : 1080;
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`, '--autoplay-policy=no-user-gesture-required'], protocolTimeout: 600000 });
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(`[${m.type()}] ${m.text().slice(0, 200)}`); });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(`http://127.0.0.1:5210/v2.html?capture=1${phone ? '' : '&q=high'}${ff ? '&ff=' + ff : ''}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 180000 });
  await page.addStyleTag({ content: '#ui,#hint,#toast{display:none!important}' });
  const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  await frames(20);
  return { browser, page, errs, frames };
}
async function grab(page, file) {
  const url = await page.evaluate(() => window.__v2.grab(0.93));
  fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
  log('shot', path.basename(file));
}
/** 机位（盒子坐标）：wide 自动适配；key 钥匙特写；rim 罩子右缘（石圈过玻璃轮廓处） */
const shot = (pg, name) => pg.evaluate((name) => {
  const V = window.__v2;
  if (name === 'wide') { V.setShot('wide'); return; }
  const kw = new V.key.position.constructor(); V.key.getWorldPosition(kw); V.caseRig.worldToLocal(kw);
  const C = name === 'key' ? { az: 0.42, pol: 1.32, dist: 14, target: [kw.x * 0.95, kw.y + 0.7, kw.z * 0.95] }
    : { az: 0.32, pol: 1.43, dist: 12, target: [6.45, 0.7, -2.0] };          // 低机位看罩子右缘：石圈正好从玻璃轮廓后面经过
  for (const k of [V.cam, V.camGoal]) { k.az = C.az; k.pol = C.pol; k.dist = C.dist; k.target.set(...C.target); }
}, name);
const setLook = (pg, l) => pg.evaluate((l) => window.__v2.ctx.look && window.__v2.ctx.look.set(l), l);
const compose = (...a) => execFileSync('python', [path.join(DIR, 'compose.py'), ...a], { stdio: 'inherit', cwd: DIR });
const report = fs.existsSync(out('report.json')) ? JSON.parse(fs.readFileSync(out('report.json'), 'utf8')) : {};
const save = () => fs.writeFileSync(out('report.json'), JSON.stringify(report, null, 1));

if (only === 'all' || only === 'compare') {
  report.errors = report.errors || {};
  for (const [ff, tag] of [['', 'cur'], ['luxe', 'luxe']]) {
    const { browser, page: pg, errs, frames } = await open(ff);
    for (const s of ['wide', 'key', 'rim']) { await shot(pg, s); await frames(18); await grab(pg, out(`${tag}_${s}.jpg`)); }
    report.errors[`compare_${tag}`] = errs;
    await browser.close();
  }
  save();
  compose('compare');
}

if (only === 'all' || only === 'styles') {
  const names = ['walnut', 'ebony', 'peacock'], hs = ['doubleRing', 'heart'];
  const { browser, page: pg, errs, frames } = await open('luxe');
  await shot(pg, 'wide');
  for (let s = 0; s < 3; s++) { await setLook(pg, { style: s, handle: 0, bg: 0 }); await frames(12); await grab(pg, out(`luxe_style${s}_${names[s]}_wide.jpg`)); }
  await shot(pg, 'key');
  for (let s = 0; s < 3; s++) for (let h = 0; h < 2; h++) { await setLook(pg, { style: s, handle: h, bg: 0 }); await frames(12); await grab(pg, out(`luxe_style${s}${h}_${names[s]}_${hs[h]}_key.jpg`)); }
  await shot(pg, 'wide'); await setLook(pg, { style: 0, handle: 0, bg: 1 }); await frames(12); await grab(pg, out('luxe_bg_deepBlue_wide.jpg'));
  (report.errors ||= {}).styles = errs;
  await browser.close();
  save();
  compose('styles');
}

if (only === 'all' || only === 'strip') {
  const steps = [['', '0_cur'], ['luxeEnv', '1_env'], ['luxeEnv,luxeBase', '2_base'], ['luxeEnv,luxeBase,luxeGlass', '3_glass'], ['luxe', '4_foot']];
  for (const [ff, tag] of steps) {
    const { browser, page: pg, errs, frames } = await open(ff);
    for (const s of ['wide', 'rim']) { await shot(pg, s); await frames(18); await grab(pg, out(`strip_${tag}_${s}.jpg`)); }
    (report.errors ||= {})[`strip_${tag}`] = errs;
    await browser.close();
  }
  save();
  compose('strip');
}

const fpsOver = (pg, ms) => pg.evaluate((ms) => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(+(n * 1000 / (performance.now() - t0)).toFixed(1)); }; requestAnimationFrame(f); }), ms);
/** 同步计时：连画 n 帧整条后期链，每帧读 1 像素逼 GPU 做完（= CPU + GPU 的真实帧耗时，不受 60 Hz 封顶）；有计时扩展时另给 GPU 时间 */
const syncMs = (pg, n = 60) => pg.evaluate((n) => {
  const V = window.__v2, r = V.ctx.renderer, gl = r.getContext(), px = new Uint8Array(4);
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  for (let i = 0; i < 5; i++) { V.composer.render(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
  const t0 = performance.now();
  for (let i = 0; i < n; i++) { V.composer.render(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
  const ms = (performance.now() - t0) / n;
  return { syncFrameMs: +ms.toFixed(2), timerQuery: !!ext };
}, n);
const gpuMs = (pg, n = 40) => pg.evaluate(async (n) => {
  const V = window.__v2, gl = V.ctx.renderer.getContext();
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return null;
  const qs = [];
  for (let i = 0; i < n; i++) { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); V.composer.render(0.016); gl.endQuery(ext.TIME_ELAPSED_EXT); qs.push(q); await new Promise((r) => requestAnimationFrame(r)); }
  await new Promise((r) => setTimeout(r, 300));
  const v = [];
  for (const q of qs) { if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(ext.GPU_DISJOINT_EXT)) v.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); }
  v.sort((a, b) => a - b);
  return v.length ? { gpuMsMedian: +v[v.length >> 1].toFixed(3), samples: v.length } : null;
}, n);
async function measure(ff, phone = false) {
  const { browser, page: pg, errs, frames } = await open(ff, { phone });
  await shot(pg, 'wide'); await frames(30);
  const r = { ff: ff || '(off)' };
  r.idleFps = await fpsOver(pg, 3000);
  r.idleStats = await pg.evaluate(() => window.__v2.stats());
  Object.assign(r, await syncMs(pg));
  r.gpu = await gpuMs(pg);
  if (phone) await grab(pg, out(`phone_${ff === '' ? 'cur' : ff === 'luxe' ? 'luxe' : 'luxe_noGlass'}.jpg`));
  const k = await pg.evaluate(() => window.__v2.keyScreen());
  if (phone) await pg.touchscreen.tap(k.x, k.y); else await pg.mouse.click(k.x, k.y);
  await sleep(4000);
  r.playState = await pg.evaluate(() => window.__v2.music && window.__v2.music.state);
  r.playFps = await fpsOver(pg, 4000);
  r.playStats = await pg.evaluate(() => window.__v2.stats());
  r.errors = errs;
  await browser.close();
  return r;
}
if (only === 'all' || only === 'perf') {
  report.perf = [];
  for (const ff of ['', 'luxe', 'luxe,-luxeGlass']) { const r = await measure(ff); log(JSON.stringify(r)); report.perf.push(r); save(); }
}
if (only === 'all' || only === 'phone') {
  // 可只测一部分：node shoot.mjs phone luxe（按 ff 合并进 report.phone）
  const list = process.argv[3] ? process.argv[3].split('|') : ['', 'luxe', 'luxe,-luxeGlass'];
  report.phone = (report.phone || []).filter((r) => !list.includes(r.ff === '(off)' ? '' : r.ff));
  for (const ff of list) { const r = await measure(ff, true); log(JSON.stringify(r)); report.phone.push(r); save(); }
  compose('phone');
}
log('done');
