// 第 0 阶段速修：36 件上限、链接逐字节、着色器程序确定性、默认机位帧率。node src/v2/shots/p0/p0-check.mjs
//   1. 程序确定性：同一地址开两次，比 renderer.info.programs 的 cacheKey 集合；再放满八种立件看有没有新编译的程序。
//   2. 链接：示范盒、36 件随机盒各编码 → 新页面按 #hash 打开 → 再编码，逐字节比。
//   3. 上限：36 件随机盒上用小灯工具点岛面空地，件数仍是 36，toast 出现。
//   4. 帧率：默认机位空闲 3 秒。
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
const W = 1920, H = 1080;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`], protocolTimeout: 300000 });
const errs = [];
async function open(url) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H });
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
  await page.addStyleTag({ content: '#hint{display:none!important}' });
  return page;
}
const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const progs = (page) => page.evaluate(() => { const r = window.__v2.composer.renderer; return r.info.programs.map((p) => p.cacheKey).sort(); });
const rep = {};
try {
  const URL0 = 'http://127.0.0.1:5210/v2.html?capture=1&q=high';
  // 1
  const a = await open(URL0); await frames(a, 30);
  const pa = await progs(a);
  rep.precompileMs = await a.evaluate(() => window.__v2precompileMs);
  rep.fpsIdle = await a.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else r(+(n * 1000 / (performance.now() - t0)).toFixed(1)); }; requestAnimationFrame(f); }));
  const b = await open(URL0); await frames(b, 30);
  const pb = await progs(b);
  rep.programs = { first: pa.length, second: pb.length, sameSet: JSON.stringify(pa) === JSON.stringify(pb) };
  { const c = await open(URL0 + '&ff=-luxeEnv'); await frames(c, 30); const pe = await progs(c); rep.programs.envOff = pe.length; rep.programs.envOffSameSet = JSON.stringify(pe) === JSON.stringify(pa); rep.programs.envOffExtra = pe.filter((k) => !pa.includes(k)).map((k) => k.slice(0, 160)); rep.programs.envOnExtra = pa.filter((k) => !pe.includes(k)).map((k) => k.slice(0, 160)); await c.close(); }
  await b.close();
  // 2 示范盒
  const demoCode = await a.evaluate(() => window.__v2.encode());
  rep.demo = { props: await a.evaluate(() => window.__v2.props.filter((p) => !p.dying).length), chars: demoCode.length };
  const d2 = await open(`${URL0}#${demoCode}`); await frames(d2, 10);
  rep.demo.roundTrip = (await d2.evaluate(() => window.__v2.encode())) === demoCode;
  await d2.close();
  // 36 件盒：照用户的路径，用工具栏点岛面空地一件件放（八种轮着来），放到 36；再点 3 次，应该都弹回
  const kinds = ['stone', 'lamp', 'tree', 'snowman', 'gift', 'star', 'lily', 'stone'];
  const place = async (kind) => {
    await a.evaluate((k) => window.__v2.selectTool(k), kind);
    const spot = await a.evaluate((k) => { const v = window.__v2; for (let y = 380; y < 760; y += 11) for (let x = 560; x < 1360; x += 11) { const h = v.hitTest(x, y); if (h.ground && h.prop == null && !h.key) { const s = v.yieldPlace(k, h.gx, h.gz); if (s && !v.props.some((p) => !p.dying && Math.hypot(p.x - s.x, p.z - s.z) < 0.9)) return { x, y }; } } return null; }, kind);
    if (!spot) return false;
    await a.mouse.click(spot.x, spot.y); await sleep(260);
    return true;
  };
  const live = () => a.evaluate(() => window.__v2.props.filter((p) => !p.dying).length);
  let tries = 0;
  while ((await live()) < 36 && tries < 120) { await place(kinds[tries % kinds.length]); tries++; }
  rep.full = { n: await live(), clicks: tries };
  rep.cap = [];
  for (let k = 0; k < 3; k++) { const ok = await place('stone'); rep.cap.push({ clicked: ok, n: await live(), toast: await a.evaluate(() => document.getElementById('toast').classList.contains('on') ? document.getElementById('toast').textContent : null) }); }
  await a.screenshot({ path: 'src/v2/shots/p0/cap36_toast.jpg', type: 'jpeg', quality: 85 });
  const code36 = await a.evaluate(() => window.__v2.encode());
  rep.full.decodedProps = await a.evaluate((c) => { const d = window.__v2.decode(c); return d.ok ? d.box.props.length : d.error; }, code36);
  rep.full.chars = code36.length;
  rep.full.kinds = await a.evaluate(() => [...new Set(window.__v2.props.filter((p) => !p.dying).map((p) => p.type))].join(','));
  const pAll = await progs(a);
  rep.programs.afterAllKinds = pAll.length; rep.programs.newAfterAllKinds = pAll.filter((k) => !pa.includes(k)).length;
  const d3 = await open(`${URL0}#${code36}`); await frames(d3, 10);
  rep.full.roundTrip = (await d3.evaluate(() => window.__v2.encode())) === code36;
  await d3.close();
  await a.close();
} finally { await browser.close(); }
rep.errors = errs;
fs.writeFileSync('src/v2/shots/p0/check.json', JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep, null, 1));
