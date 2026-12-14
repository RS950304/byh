// 第一次用到某个功能时有没有现编着色器（卡一下）：每一步记新增的程序（缓存键尾巴）和这一步里最长的一帧。
//   node src/v2/shots/p2-load/firstuse-probe.mjs [--out file.json] [--phone] [--wait ms]   需要 dev 服务在 127.0.0.1:5210
//   --wait：揭开后等多少毫秒再开始（给后台编译留时间；默认 4000）。
// 步骤：各立件的放置虚影 → 刷子光圈 → 平安夜场景（链接）→ 星星指到小松（挂上虚影）→ 挂上 → 礼物放树下（平安夜揭晓）→ 拧钥匙放一首（经线、奇观）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const phone = args.includes('--phone');
const W = phone ? 390 : 1920, H = phone ? 844 : 1080;
const WAIT = +opt('wait', 4000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbfu-')),
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
  protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await page.evaluateOnNewDocument(() => {
  try { localStorage.clear(); localStorage.setItem('musicbox.v2.onboard', JSON.stringify({ done: true, howto: true, invite: 9 })); } catch (e) { /* */ }
  window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
  const F = window.__fu = { frames: [] };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => { const t0 = performance.now(); cb(ts); F.frames.push([t0, performance.now() - t0]); if (F.frames.length > 6000) F.frames.splice(0, 3000); });
});
await page.goto('http://127.0.0.1:5210/v2.html?capture=1', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 280000, polling: 50 });
await page.addStyleTag({ content: '#hint,#toast,.howto,#howto{display:none!important}' });
await sleep(WAIT);
const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const keys = () => page.evaluate(() => window.__v2.ctx.renderer.info.programs.map((p) => String(p.cacheKey)));
const mark = () => page.evaluate(() => performance.now());
const maxFrame = (t0) => page.evaluate((t0) => { const f = window.__fu.frames.filter((x) => x[0] >= t0); return f.length ? +Math.max(...f.map((x) => x[1])).toFixed(1) : null; }, t0);
const warmStats = () => page.evaluate(() => (window.__v2.warmup ? window.__v2.warmup.stats() : null));
const report = { phone, wait: WAIT, steps: [], errors: errs };
let K = await keys();
report.programsAtStart = K.length;
report.warmAtStart = await warmStats();
async function step(name, fn) {
  const t0 = await mark();
  const before = new Set(K);
  await fn();
  await frames(12);
  K = await keys();
  const added = K.filter((k) => !before.has(k)).map((k) => k.slice(-80).replace(/\s+/g, ' '));
  const mf = await maxFrame(t0);
  report.steps.push({ name, added: added.length, maxFrameMs: mf, keys: added });
  console.log(name.padEnd(26), 'new programs', added.length, 'maxFrame', mf);
}
const bare = (x, y) => page.evaluate(([x, y]) => {
  const v = window.__v2;
  for (let d = 0; d < 300; d += 6) for (const [dx, dy] of [[d, 0], [0, d], [-d, 0], [0, -d], [d, d], [-d, d]]) { const h = v.hitTest(x + dx, y + dy); if (h.ground && h.prop == null && !h.key) return { x: x + dx, y: y + dy }; }
  return { x, y };
}, [x, y]);
// —— 1 各立件的放置虚影 ——
const kinds = await page.evaluate(() => window.__v2.modules.pickable);
for (const k of kinds) {
  await step(`ghost:${k}`, async () => {
    await page.evaluate((k) => window.__v2.selectTool(k), k);
    const p = await bare(W * 0.45, H * 0.55);
    await page.mouse.move(p.x - 20, p.y - 10); await page.mouse.move(p.x, p.y, { steps: 4 });
  });
}
await step('brush:snow', async () => {
  await page.evaluate(() => window.__v2.selectTool('snow'));
  const p = await bare(W * 0.5, H * 0.6);
  await page.mouse.move(p.x - 20, p.y); await page.mouse.move(p.x, p.y, { steps: 4 });
});
await step('place:lamp(reaction)', async () => {
  await page.evaluate(() => window.__v2.selectTool('lamp'));
  const p = await bare(W * 0.52, H * 0.62);
  await page.mouse.move(p.x, p.y, { steps: 3 }); await page.mouse.down(); await sleep(50); await page.mouse.up();
  await sleep(2500);
});
await page.mouse.move(10, 10);
await page.evaluate(() => window.__v2.selectTool('look'));
// —— 2 平安夜场景（同 fx/wonder/shoot-eve.mjs）——
await step('eve:scene', async () => {
  await page.evaluate(async () => {
    const C = await import('/src/v2/data/codec3.js');
    const KI = Object.fromEntries(C.KINDS.map((k, i) => [k, i]));
    const g = new Uint8Array(C.GRID * C.GRID).fill(C.OUT);
    const disk = (cx, cz, rad, kind, lv) => { for (let j = 0; j < C.GRID; j++) for (let i = 0; i < C.GRID; i++) { const n = j * C.GRID + i; const [x, z] = C.cellCenter(i, j); if (kind === null) { if (Math.hypot(x, z) < C.GRID_R) g[n] = C.sym(KI.snowgrass, 0); } else if (g[n] !== C.OUT && Math.hypot(x - cx, z - cz) <= rad) g[n] = C.sym(KI[kind], lv); } };
    disk(0, 0, 0, null); disk(1.0, 2.2, 2.0, 'grass', 0); disk(3.35, 3.35, 1.1, 'water', 2); disk(-3.2, 2.4, 1.0, 'water', 2);
    const P = (kind, step, r) => ({ kind, step, r: Math.round(r / 0.03) * 0.03, rq: Math.round(r / 0.03), yaw: 0 });
    const props = [P('tree', 4, 3.0), P('lamp', 6, 3.6), P('stone', 8, 2.2), P('tree', 20, 3.4), P('tree', 12, 3.6), P('lamp', 13, 4.4), P('gift', 11, 3.0), P('star', 12, 1.95)];
    window.__v2.applyCode(C.encodeBox3({ grid: g, props, speed: 1 }));
  });
  await frames(40); await page.evaluate(() => window.__v2.settle()); await sleep(1500);
});
const treeId = await page.evaluate(() => window.__v2.props.find((p) => p.type === 'tree' && p.step === 4).id);
await step('hang:aim(star ghost on tree)', async () => {
  await page.evaluate(() => window.__v2.selectTool('star'));
  await frames(5);
  const c = await page.evaluate((id) => { const p = window.__v2.props.find((q) => q.id === id); const h = p.g.userData.height * p.g.scale.y; return window.__v2.worldScreen(p.x, p.g.position.y + h * 0.62, p.z); }, treeId);
  await page.mouse.move(c.x - 30, c.y + 20); await page.mouse.move(c.x, c.y, { steps: 6 }); await frames(20);
});
await step('hang:place', async () => { await page.mouse.down(); await sleep(60); await page.mouse.up(); await sleep(1500); });
await step('eve:gift under tree', async () => {
  const pt = await page.evaluate((id) => { const v = window.__v2, p = v.props.find((q) => q.id === id); for (const d of [1.2, 1.4, 1.6]) for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2, x = p.x + d * Math.cos(a), z = p.z + d * Math.sin(a); const sp = v.worldScreen(x, v.terrain.height(x, z), z); const h = v.hitTest(sp.x, sp.y); const s = v.yieldPlace('gift', h.gx ?? x, h.gz ?? z); if (h.ground && h.prop == null && !h.key && s && Math.hypot(s.x - p.x, s.z - p.z) < 1.75 && sp.y < innerHeight - 150) return sp; } return null; }, treeId);
  await page.evaluate(() => window.__v2.selectTool('gift'));
  if (pt) { await page.mouse.move(pt.x, pt.y, { steps: 5 }); await frames(5); await page.mouse.down(); await sleep(60); await page.mouse.up(); }
  await page.mouse.move(10, 10);
  await sleep(6000);
});
await page.evaluate(() => window.__v2.selectTool('look'));
await step('wind:play 8s', async () => { await page.evaluate(() => window.__v2.autoWind()); await sleep(8000); });
await step('play:to end', async () => { for (let i = 0; i < 60; i++) { const s = await page.evaluate(() => window.__v2.music && window.__v2.music.state); if (s === 'idle') break; await sleep(1000); } await sleep(2000); });
report.programsAtEnd = K.length;
report.warmAtEnd = await warmStats();
const file = opt('out', null);
if (file) fs.writeFileSync(file, JSON.stringify(report, null, 1));
console.log('programs', report.programsAtStart, '→', report.programsAtEnd, 'errors', errs.length);
await browser.close();
