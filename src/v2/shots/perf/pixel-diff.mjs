// [perf] 逐像素对比：同一份代码，A = ?perf=off（原做法），B = 默认（性能线全开）。做法同 src/v2/shots/p2-load/pixel-diff.mjs：
// 时间冻结（performance.now / Date.now 只随手动推帧走，每帧 1/60 秒）、Math.random 同种子、rAF 排队手推；就绪前不推帧。
// 取图：gl.readPixels 读画布原始 RGBA（?capture=1 开着 preserveDrawingBuffer），不过 PNG。A 渲两遍量噪声底。
//   node src/v2/shots/perf/pixel-diff.mjs [--b "perf=-rest"] [--only 名字] [--out dir]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import zlib from 'node:zlib';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('out', 'src/v2/shots/perf/pixdiff'), only = opt('only', null), BQ = opt('b', ''), AQ = opt('a', 'perf=off');
fs.mkdirSync(OUT, { recursive: true });

const FREEZE = () => {
  try { localStorage.clear(); localStorage.setItem('musicbox.v2.onboard', JSON.stringify({ done: true, howto: true, invite: 9 })); } catch (e) { /* */ }
  window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
  let s = 0x2f6b3a1d;
  // three 给每个对象 / 材质 / 贴图起 UUID 时也调 Math.random（一次 4 个）：两条后期链建的对象个数不同，会把后面所有随机数错开（粒子、闪点就不一样了）。
  // 所以 UUID 用的随机数不走种子序列（按调用栈认）。
  const native = Math.random.bind(Math);
  const seeded = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  Math.random = () => (/generateUUID/.test(new Error().stack) ? native() : seeded());
  let T = 1000;
  performance.now = () => T;
  const D0 = 1767225600000; Date.now = () => D0 + T;
  const q = [];
  window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
  window.cancelAnimationFrame = () => {};
  window.__step = (n = 1) => { for (let i = 0; i < n; i++) { T += 1000 / 60; const cbs = q.splice(0); for (const cb of cbs) { try { cb(T); } catch (e) { console.error(e); } } } return T; };
};
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function encodePNG(w, h, rgba, flip = true) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { const sy = flip ? h - 1 - y : y; raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const i = (sy * w + x) * 4, o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = rgba[i]; raw[o + 1] = rgba[i + 1]; raw[o + 2] = rgba[i + 2]; } }
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const step = (page, n) => page.evaluate((n) => window.__step(n), n);
const grab = async (page) => {
  const r = await page.evaluate(() => { const v = window.__v2, gl = v.ctx.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight; const px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); let s = ''; const CH = 0x8000; for (let i = 0; i < px.length; i += CH) s += String.fromCharCode.apply(null, px.subarray(i, i + CH)); return { w, h, b64: btoa(s) }; });
  return { w: r.w, h: r.h, px: Buffer.from(r.b64, 'base64') };
};
const SCENES = [
  { name: 'demo', query: '', run: async (page, snap) => {
    await step(page, 90); await snap('default');
    await page.evaluate(() => window.__v2.spinTo(7.3)); await step(page, 30); await snap('spin7');
    await page.evaluate(() => { const v = window.__v2; v.camGoal.dist = 13; v.camGoal.pol = 1.25; }); await step(page, 150); await snap('close_low');
    await page.evaluate(() => { const v = window.__v2; v.tapDome(); }); await step(page, 40); await snap('snow_puff');
  } },
  { name: 'random', query: '', run: async (page, snap) => {
    const kinds = await page.evaluate(() => window.__v2.RANDOM_KINDS);
    for (const k of kinds.slice(0, 3)) { await page.evaluate((k) => window.__v2.paintRandom(k, 7), k); await step(page, 240); await snap('random_' + k); }
    for (const [i, l] of [[1, { style: 1, handle: 1, bg: 1 }], [2, { style: 2, handle: 2, bg: 2 }], [3, { style: 3, handle: 3, bg: 3 }]]) { await page.evaluate((l) => window.__v2.setLook(l, false), l); await new Promise((r) => setTimeout(r, 1500)); await step(page, 120); await snap('look' + i); }
  } },
  { name: 'luxeOff', query: '&ff=-luxeEnv,-luxeBase,-luxeGlass,-luxeFoot', run: async (page, snap) => { await step(page, 90); await snap('default'); } },
  { name: 'phone', phone: true, query: '', run: async (page, snap) => { await step(page, 90); await snap('default'); await page.evaluate(() => window.__v2.spinTo(19)); await step(page, 30); await snap('spin19'); } },
  { name: 'hidpi', dsf: 1.5, query: '', run: async (page, snap) => { await step(page, 90); await snap('default'); } },
];
async function render(q, sc) {
  const W = sc.phone ? 390 : 1280, H = sc.phone ? 844 : 800;
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbpx-')),
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`], protocolTimeout: 600000 });
  const shots = {}, errs = [];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: sc.dsf || (sc.phone ? 2 : 1), isMobile: !!sc.phone, hasTouch: !!sc.phone });
    page.on('pageerror', (e) => errs.push(e.message));
    await page.evaluateOnNewDocument(FREEZE);
    await page.goto(`http://127.0.0.1:5210/v2.html?capture=1${q ? '&' + q : ''}${sc.query}`, { waitUntil: 'load' });
    // 就绪：编译走真实时间，不推帧；boot.reveal() 被调用（marks.reveal）后正好推 2 帧（它等两次 rAF），加载屏退场走真实时间 → 就绪前推的帧数固定
    for (let i = 0; i < 2400; i++) { if (await page.evaluate(() => !!(window.__boot && window.__boot.marks && window.__boot.marks.reveal))) break; await new Promise((r) => setTimeout(r, 100)); }
    await new Promise((r) => setTimeout(r, 200));
    await step(page, 2);
    for (let i = 0; i < 600; i++) { if (await page.evaluate(() => !!(window.__v2 && window.__v2.ready))) break; await new Promise((r) => setTimeout(r, 100)); if (i === 599) errs.push('没等到就绪'); }
    await step(page, 5);
    let last = -1;
    for (let i = 0; i < 80; i++) { await new Promise((r) => setTimeout(r, 250)); const n = await page.evaluate(() => window.__v2.ctx.renderer.info.programs.length); if (n === last && i > 8) break; last = n; }
    shots.__perf = await page.evaluate(() => ({ flags: window.__v2.perf ? window.__v2.perf.flags : null, passes: window.__v2.composer.passes.map((p) => p.constructor.name) }));
    await sc.run(page, async (tag) => { shots[tag] = await grab(page); });
  } finally { await browser.close(); }
  return { shots, errs };
}
function diff(a, b) {
  const n = a.w * a.h; let max = 0, cnt = 0, cnt1 = 0, sum = 0;
  const vis = Buffer.alloc(n * 4);
  for (let i = 0; i < n * 4; i += 4) {
    const d = Math.max(Math.abs(a.px[i] - b.px[i]), Math.abs(a.px[i + 1] - b.px[i + 1]), Math.abs(a.px[i + 2] - b.px[i + 2]));
    if (d) { cnt++; sum += d; if (d > 1) cnt1++; if (d > max) max = d; }
    const v = Math.min(255, d * 64); vis[i] = v; vis[i + 1] = d > 1 ? 0 : v; vis[i + 2] = d > 1 ? 0 : v; vis[i + 3] = 255;
  }
  return { max, differing: cnt, over1: cnt1, pct: +(cnt / n * 100).toFixed(3), pctOver1: +(cnt1 / n * 100).toFixed(4), mean: +(sum / n).toFixed(5), vis };
}
const report = { a: AQ, b: BQ || '(默认)', scenes: {} };
for (const sc of SCENES) {
  if (only && sc.name !== only) continue;
  const A1 = await render(AQ, sc), A2 = await render(AQ, sc), B = await render(BQ, sc);
  const R = report.scenes[sc.name] = { perfA: A1.shots.__perf, perfB: B.shots.__perf, errs: [...A1.errs, ...A2.errs, ...B.errs], frames: {} };
  for (const tag of Object.keys(A1.shots)) {
    if (tag === '__perf') continue;
    const a = A1.shots[tag], a2 = A2.shots[tag], b = B.shots[tag];
    const noise = diff(a, a2), d = diff(a, b);
    R.frames[tag] = { size: [a.w, a.h], noise: { max: noise.max, pct: noise.pct }, ab: { max: d.max, pct: d.pct, pctOver1: d.pctOver1, mean: d.mean } };
    fs.writeFileSync(path.join(OUT, `${sc.name}_${tag}_A.png`), encodePNG(a.w, a.h, a.px));
    fs.writeFileSync(path.join(OUT, `${sc.name}_${tag}_B.png`), encodePNG(b.w, b.h, b.px));
    if (d.max > 0) fs.writeFileSync(path.join(OUT, `${sc.name}_${tag}_diff.png`), encodePNG(a.w, a.h, d.vis));
    console.log(`${sc.name}/${tag}  ${a.w}x${a.h}  噪声底 max ${noise.max} (${noise.pct}%)  A↔B max ${d.max}  不同 ${d.pct}%  >1 的 ${d.pctOver1}%  均值 ${d.mean}`);
  }
  if (R.errs.length) console.log('  errs', R.errs.slice(0, 4));
  fs.writeFileSync(path.join(OUT, 'pixel-diff.json'), JSON.stringify(report, null, 1));
}
