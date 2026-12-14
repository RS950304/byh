// 门控（贴花层）实测：打开一个没有任何反应的盒子（全岛积雪、没有立件）→ 贴花层首帧不编、后台编；
// 揭开后立刻放一盏灯（融雪反应要用贴花层），记：贴花层门控放开的时刻、这段时间每帧最长多少、有没有现编程序。
//   node src/v2/shots/p2-load/gate-probe.mjs   需要 dev 服务在 127.0.0.1:5210
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbgate-')),
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', '--window-size=1920,1080'], protocolTimeout: 300000 });
const page = await browser.newPage(); await page.setViewport({ width: 1920, height: 1080 });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
// 先在任意页面里算出「全岛雪、没立件」的编码
await page.goto('http://127.0.0.1:5210/v2.html?capture=1', { waitUntil: 'domcontentloaded' });
const code = await page.evaluate(async () => {
  const C = await import('/src/v2/data/codec3.js');
  const KI = Object.fromEntries(C.KINDS.map((k, i) => [k, i]));
  const g = new Uint8Array(C.GRID * C.GRID).fill(C.OUT);
  for (let j = 0; j < C.GRID; j++) for (let i = 0; i < C.GRID; i++) { const [x, z] = C.cellCenter(i, j); if (Math.hypot(x, z) < C.GRID_R) g[j * C.GRID + i] = C.sym(KI.snow, 0); }
  return C.encodeBox3({ grid: g, props: [], speed: 1 });
});
await page.evaluateOnNewDocument(() => {
  try { localStorage.clear(); localStorage.setItem('musicbox.v2.onboard', JSON.stringify({ done: true, howto: true, invite: 9 })); } catch (e) {}
  const F = window.__g = { frames: [] }; const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => { const t0 = performance.now(); cb(ts); F.frames.push([t0, performance.now() - t0]); });
});
await page.goto('http://127.0.0.1:5210/v2.html?capture=1&edit#' + code, { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 280000, polling: 20 });
const s0 = await page.evaluate(() => ({ t: performance.now(), warm: window.__v2.warmup.stats().filter((j) => j.gate), programs: window.__v2.ctx.renderer.info.programs.length, decal: window.__v2.scene.getObjectByName('fx-decal').layers.mask }));
// 立刻放一盏灯
await page.evaluate(() => window.__v2.selectTool('lamp'));
await page.mouse.move(960, 600, { steps: 3 }); await page.mouse.down(); await sleep(40); await page.mouse.up();
const tPlace = await page.evaluate(() => performance.now());
let rel = null;
for (let i = 0; i < 400; i++) { const st = await page.evaluate(() => { const d = window.__v2.scene.getObjectByName('fx-decal'); return { mask: d.layers.mask, vis: d.visible, t: performance.now() }; }); if (st.mask === 1) { rel = st; break; } await sleep(25); }
await sleep(3000);
const res = await page.evaluate((t0) => { const f = window.__g.frames.filter((x) => x[0] >= t0); return { max: Math.max(...f.map((x) => x[1])).toFixed(1), n: f.length, programs: window.__v2.ctx.renderer.info.programs.length, decal: window.__v2.ctx.fx.stats ? window.__v2.ctx.fx.stats().decal : null, warm: window.__v2.warmup.stats().filter((j) => j.gate) }; }, s0.t);
const report = { atReady: s0, lampPlacedAfterReadyMs: Math.round(tPlace - s0.t), gateReleasedAfterReadyMs: rel ? Math.round(rel.t - s0.t) : null, decalVisibleAtRelease: rel && rel.vis, after: res, errors: errs };
console.log(JSON.stringify(report, null, 1));
fs.writeFileSync('src/v2/shots/p2-load/gate-probe.json', JSON.stringify(report, null, 1));
await browser.close();
