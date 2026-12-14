// [p24·加载] 「画面不变」的逐像素证明：同一组确定性画面（时间冻结、随机数同种子、帧手动推进），在改前 / 改后两份生产包上各渲一遍，逐像素比。
//   由 p2-load/pixel-diff.mjs 改来：场景换成这一轮要证的（做礼物默认画面、手机默认画面、示范两课、收礼首屏 / 拆信读完、精装关）。
//   node src/v2/shots/p24-load/pixel-diff.mjs <A url> <B url> [输出目录] [--only 名字]
//   先 A 对 A 跑一遍量噪声底（应为 0）。收礼场景用本目录的 link.txt（没有就用 p23-load-fable/link.txt）。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const LINK = fs.readFileSync(fs.existsSync(path.join(HERE, 'link.txt')) ? path.join(HERE, 'link.txt') : path.join(HERE, '../p23-load-fable/link.txt'), 'utf8').trim();
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const [UA, UB] = args;
const out = args[2] && !args[2].startsWith('--') ? args[2] : 'src/v2/shots/p24-load/pixdiff';
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
fs.mkdirSync(out, { recursive: true });

const FREEZE = () => {
  try { localStorage.clear(); localStorage.setItem('musicbox.v2.onboard', JSON.stringify({ done: true, howto: true, invite: 9 })); } catch (e) { /* */ }
  window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
  // [p24] 两条种子流：three 自己取的随机数（每建一个对象 / 材质 / 几何 generateUUID 取 4 个）走另一条，不占应用的那条。
  //   这一轮的改动会少建很多对象（几何算一次共用、烘焙），只要 uuid 也从同一条流里取，后面应用的随机数（松鼠的小动作、粒子）就整体错位，
  //   画面看起来「不一样」其实只是随机序列不同（线上 Math.random 本来就不设种子）。分开以后，应用这条流只被应用代码取用
  const mk = (seed) => { let s = seed; return () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const RA = mk(0x2f6b3a1d), RT = mk(0x1b873593);
  Math.random = function () { const l = (new Error().stack || '').split(String.fromCharCode(10))[2] || ''; return /\/three-[\w-]+\.js|node_modules\/three\//.test(l) ? RT() : RA(); };
  let T = 1000;
  performance.now = () => T;
  const D0 = 1767225600000; Date.now = () => D0 + T;   // 固定的「现在」（午夜钟等不会因真实时间不同而触发）
  const q = [];
  window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
  window.cancelAnimationFrame = () => {};
  window.__rafN = () => q.length;
  window.__step = (n = 1) => { for (let i = 0; i < n; i++) { T += 1000 / 60; const cbs = q.splice(0); for (const cb of cbs) { try { cb(T); } catch (e) { console.error(e); } } } return T; };
};

// —— PNG 编解码（无第三方依赖） ——
function decodePNG(buf) {
  let p = 8, w = 0, h = 0; const idat = [];
  while (p < buf.length) { const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8); const d = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || (d[9] !== 6 && d[9] !== 2)) throw new Error('png fmt'); var ct = d[9]; } if (type === 'IDAT') idat.push(d); p += 12 + len; }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, px = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x++) { const a = x >= bpp ? line[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x]; if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1; else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; } line[x] = v & 255; }
    for (let x = 0; x < w; x++) { px[(y * w + x) * 4] = line[x * bpp]; px[(y * w + x) * 4 + 1] = line[x * bpp + 1]; px[(y * w + x) * 4 + 2] = line[x * bpp + 2]; px[(y * w + x) * 4 + 3] = bpp === 4 ? line[x * bpp + 3] : 255; }
    prev = line;
  }
  return { w, h, px };
}
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function encodePNG(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// —— 场景 ——
// 每个场景：{ name, phone, query, run(page, snap) }，snap(tag) 取一张
const step = (page, n) => page.evaluate((n) => window.__step(n), n);
const grab = (page) => page.evaluate(() => document.getElementById('c').toDataURL('image/png'));
async function lessons(page, snap) {
  // 示范盒的两课（同 shoot-v2 的新手路径）：拖灯一拍 → 融雪波前；拖雪人一拍 → 结冰波前；中途和落定各取一张
  const ids = await page.evaluate(() => { const r = window.__v2.getResult(); const f = (rid) => (r.near.find((n) => n.rid === rid && n.kind === 'far') || {}).anchor ?? null; return { lamp: f('N1'), man: f('N2') }; });
  async function drag(id, tool) {
    const d = await page.evaluate((id) => {
      const v = window.__v2, p = v.props.find((q) => q.id === id);
      const th = (p.step + 1) * Math.PI * 2 / 32, tx = p.r * Math.cos(th), tz = p.r * Math.sin(th);
      const hy = p.g.position.y + (p.g.userData.lightY || p.g.userData.height || 1) * 0.7;
      const a = v.worldScreen(p.x, hy, p.z), f0 = v.worldScreen(p.x, p.g.position.y, p.z), f1 = v.worldScreen(tx, v.terrain.height(tx, tz), tz);
      return { a, b: { x: a.x + f1.x - f0.x, y: a.y + f1.y - f0.y } };
    }, id);
    await page.evaluate((t) => window.__v2.selectTool(t), tool); await step(page, 3);
    await page.mouse.move(d.a.x, d.a.y); await step(page, 2); await page.mouse.down(); await step(page, 2);
    for (let s = 1; s <= 10; s++) { await page.mouse.move(d.a.x + (d.b.x - d.a.x) * s / 10, d.a.y + (d.b.y - d.a.y) * s / 10); await step(page, 2); }
    await page.mouse.up(); await page.mouse.move(5, 5);
    await page.evaluate(() => window.__v2.selectTool('look'));
  }
  if (ids.lamp == null || ids.man == null) throw new Error('示范盒里没有「差一点」的灯 / 雪人');
  await drag(ids.lamp, 'lamp');
  await step(page, 50); await snap('melt_mid');                 // 融雪波前进行中
  await step(page, 400); await snap('melt_settled');
  await drag(ids.man, 'snowman');
  await step(page, 50); await snap('freeze_mid');               // 结冰波前进行中
  await step(page, 400); await snap('ice_settled');            // 冰 + 霜边 + 倒影 + 派生层全在
  // 推近到冰面
  await page.evaluate((id) => { const v = window.__v2, p = v.props.find((q) => q.id === id); const a = -v.alpha, bx = p.x * Math.cos(a) + p.z * Math.sin(a), bz = -p.x * Math.sin(a) + p.z * Math.cos(a); v.camGoal.target.set(bx, -0.5, bz); v.camGoal.dist = 13; }, ids.man);
  await step(page, 150); await snap('ice_close');
}
const SCENES = [
  { name: 'demo', query: '', run: async (page, snap) => { await step(page, 90); await snap('default'); await lessons(page, snap); } },
  { name: 'luxeOn', query: '&ff=luxe', run: async (page, snap) => { await step(page, 90); await snap('default'); await lessons(page, snap); } },
  { name: 'luxeOff', query: '&ff=-luxeEnv,-luxeBase,-luxeGlass,-luxeFoot', run: async (page, snap) => { await step(page, 90); await snap('default'); } },
  { name: 'recv', hash: true, query: '', run: async (page, snap) => {   // 收礼首屏（信封在桌上）→ 拆开读信 → 收起（信笺 + 钥匙邀请）
    await step(page, 90); await snap('first');
    await page.evaluate(() => window.__v2.ritual.unseal()); await step(page, 200); await snap('reading');
    await page.evaluate(() => window.__v2.ritual.putAway()); await step(page, 200); await snap('putaway');
  } },
  { name: 'recvPhone', hash: true, phone: true, query: '', run: async (page, snap) => {
    await step(page, 90); await snap('first');
    await page.evaluate(() => window.__v2.ritual.unseal()); await step(page, 200); await snap('reading');
    await page.evaluate(() => window.__v2.ritual.putAway()); await step(page, 200); await snap('putaway');
  } },
  { name: 'phone', phone: true, query: '', run: async (page, snap) => { await step(page, 90); await snap('default'); await lessons(page, snap); } },
];

async function render(url, sc) {
  const W = sc.phone ? 390 : 1280, H = sc.phone ? 844 : 800;
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbpx-')),
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`], protocolTimeout: 600000 });
  const shots = {}, states = {}; const errs = [];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: sc.phone ? 2 : 1, isMobile: !!sc.phone, hasTouch: !!sc.phone });
    page.on('pageerror', (e) => errs.push(e.message));
    await page.evaluateOnNewDocument(FREEZE);
    await page.goto(`${url}${url.includes('?') ? '&' : '?'}capture=1${sc.query}${sc.hash ? '#' + LINK : ''}`, { waitUntil: 'load' });
    // 就绪：编译用的是 setTimeout（真实时间），帧要手推。边推边等
    // 就绪前不推帧（推了几帧取决于编译快慢 = 真实时间，落雪等就不确定了）；只有等不到时才推（新版的揭开动画要帧）
    // [p24] 就绪（window.__v2）在揭开之后才有：揭开要两帧（rAF）+ 加载屏的退场（真实 setTimeout）。等到 boot 打了 reveal 点（编译完、主循环已开）
    //   就只推这确定的 2 帧，之后只等真实时间、不推帧 → 两次渲染推的帧数完全一样（原脚本等不到就按真实时间推帧，帧数不确定、A 对 A 都有噪声）
    let stepped = 0, revStepped = false;
    for (let i = 0; i < 2400; i++) {
      const st = await page.evaluate(() => { const m = (window.__boot && window.__boot.marks) || {}; return { ready: !!(window.__v2 && window.__v2.ready), rev: m.reveal != null, failed: window.__boot && window.__boot.failed, envWait: m.envShown != null && m.envReady == null && window.__rafN() > 0 }; });
      if (st.envWait) { await step(page, 1); stepped++; continue; }   // 收礼：加载屏上的信封淡入后要等两帧（rAF）才往下建 —— 只在它排着队时推，帧数固定
      if (st.ready || st.failed) { if (st.failed) errs.push('boot failed ' + st.failed); break; }
      if (st.rev && !revStepped) { await step(page, 2); revStepped = true; }
      await new Promise((r) => setTimeout(r, 100));
    }
    await step(page, 5);
    // 等瘤木烘焙（新版并行编完才烘）和后台编译都结束：推帧 + 真实等待，直到程序数稳定
    let last = -1;
    for (let i = 0; i < 80; i++) { await new Promise((r) => setTimeout(r, 250)); const n = await page.evaluate(() => window.__v2.ctx.renderer.info.programs.length); if (n === last && i > 8) break; last = n; }
    await sc.run(page, async (tag) => {
      shots[tag] = Buffer.from((await grab(page)).split(',')[1], 'base64');
      // 这一帧里改写过的着色器路径是不是真的在走：地面 / 水的波前、派生层、暖意；贴花层的槽
      states[tag] = await page.evaluate(() => { const v = window.__v2, U = v.terrain.derU || {}, val = (k) => (U[k] ? +(+U[k].value).toFixed(2) : null);
        const fx = v.ctx.fx && v.ctx.fx.stats ? v.ctx.fx.stats() : null;
        // 贴花层各槽的种类（读 three 存的着色器 uniforms）：disc 1 春天 2 半融 3 半路霜花 4 霜 5 根旁草；wave 1 融雪 2 蕨叶 3 回声 4 同拍闪
        const dm = v.scene.getObjectByName('fx-decal'), du = dm ? (v.ctx.renderer.properties.get(dm.material).uniforms || {}) : {};
        const kinds = (k) => (du[k] ? du[k].value.map((q) => q.w).filter((w) => w > 0.5).join('') : null);
        return { waveOn: val('uWaveOn'), derOn: val('uDerOn'), springOn: val('uSpringOn'), reflOn: val('uReflOn'), decal: fx ? fx.decal : null, discKinds: kinds('uD'), waveKinds: kinds('uW'), iceK: du.uIceK ? +du.uIceK.value.toFixed(2) : null, echo: du.uEcho ? +du.uEcho.value.w.toFixed(2) : null }; });
    });
  } finally { await browser.close(); }
  return { shots, states, errs };
}

function diff(a, b, file) {
  const A = decodePNG(a), B = decodePNG(b);
  if (A.w !== B.w || A.h !== B.h) return { sizeMismatch: [A.w, A.h, B.w, B.h] };
  let max = 0, sum = 0, over2 = 0, nd = 0; const n = A.w * A.h; const vis = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    let m = 0; for (let c = 0; c < 3; c++) { const d = Math.abs(A.px[i * 4 + c] - B.px[i * 4 + c]); sum += d; if (d > m) m = d; }
    if (m > max) max = m; if (m > 2) over2++; if (m > 0) nd++;
    const g = (A.px[i * 4] + A.px[i * 4 + 1] + A.px[i * 4 + 2]) / 12;   // 暗底 + 红色标出差别
    vis[i * 3] = m > 0 ? Math.min(255, 80 + m * 20) : g; vis[i * 3 + 1] = m > 0 ? 0 : g; vis[i * 3 + 2] = m > 0 ? 0 : g;
  }
  const r = { max, mean: +(sum / (n * 3)).toFixed(5), pixelsOver2: over2, pixelsDiff: nd };
  if (max > 2 && file) fs.writeFileSync(file, encodePNG(A.w, A.h, vis));
  return r;
}

const report = { A: UA, B: UB, at: new Date().toISOString(), scenes: {} };
for (const sc of SCENES) {
  if (only && sc.name !== only) continue;
  const ra = await render(UA, sc), ra2 = await render(UA, sc), rb = await render(UB, sc);
  const R = { errorsA: ra.errs, errorsB: rb.errs, shots: {} };
  for (const tag of Object.keys(ra.shots)) {
    const noise = ra2.shots[tag] ? diff(ra.shots[tag], ra2.shots[tag], null) : null;
    const d = rb.shots[tag] ? diff(ra.shots[tag], rb.shots[tag], path.join(out, `diff_${sc.name}_${tag}.png`)) : { missingInB: true };
    fs.writeFileSync(path.join(out, `A_${sc.name}_${tag}.png`), ra.shots[tag]);
    if (rb.shots[tag]) fs.writeFileSync(path.join(out, `B_${sc.name}_${tag}.png`), rb.shots[tag]);
    R.shots[tag] = { AvsA_noise: noise, AvsB: d, stateA: ra.states[tag], stateB: rb.states[tag] };
    console.log(sc.name.padEnd(8), tag.padEnd(14), 'A vs A', noise ? `max ${noise.max} mean ${noise.mean} diffPx ${noise.pixelsDiff}` : '-', JSON.stringify(ra.states[tag]), '| A vs B', d.max != null ? `max ${d.max} mean ${d.mean} diffPx ${d.pixelsDiff} >2px ${d.pixelsOver2}` : JSON.stringify(d));
  }
  report.scenes[sc.name] = R;
  fs.writeFileSync(path.join(out, 'pixel-diff.json'), JSON.stringify(report, null, 1));
}
