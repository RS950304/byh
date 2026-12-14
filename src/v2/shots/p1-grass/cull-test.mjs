// 草剔除的正确性：同一帧（同步、时钟不走）画两遍 —— 剔除后的实例 vs 全部实例 —— 逐像素比较。
// 场景：默认盒、刷草（长出来的动画中途）、在草上刷雪（缩回的动画中途 + 缩完以后）、清空、链接还原。
//   cd /d/moyu/musicbox && node src/v2/shots/p1-grass/cull-test.mjs [--ff grassB]
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const ff = args.includes('--ff') ? args[args.indexOf('--ff') + 1] : '';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--window-size=1280,720'], protocolTimeout: 300000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(`http://127.0.0.1:5210/v2.html?capture=1&q=high${ff ? '&ff=' + ff : ''}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
  const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  await frames(30);
  await page.evaluate(() => { let g = null; window.__v2.scene.traverse((o) => { if (o.userData?.grass) g = o.userData.grass; }); window.__g = g; });
  // 同步画两遍：只画草所在的场景一遍（rt → 读回），比较
  const check = (label) => page.evaluate((label) => {
    const v = window.__v2, g = window.__g, r = v.composer.renderer, gl = r.getContext(), geo = g.mesh.geometry;
    const read = () => { v.composer.render(0); const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
    const a = read(), live = geo.instanceCount;
    // 全部实例
    const aR = geo.attributes.aRoot, aT = geo.attributes.aTuft, saveR = aR.array.slice(), saveT = aT.array.slice();
    aR.array.set(g.R); aT.array.set(g.T); for (const x of [aR, aT]) { x.clearUpdateRanges(); x.needsUpdate = true; } geo.instanceCount = g.n;
    const b = read();
    aR.array.set(saveR); aT.array.set(saveT); for (const x of [aR, aT]) { x.clearUpdateRanges(); x.needsUpdate = true; } geo.instanceCount = live;
    let diff = 0, maxd = 0;
    for (let k = 0; k < a.length; k += 4) { const d = Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]); if (d > 0) diff++; if (d > maxd) maxd = d; }
    return { label, live, total: g.n, diffPx: diff, maxDiff: maxd };
  }, label);
  const drag = async (tool, x0, y0, x1, y1) => {
    await page.evaluate((t) => window.__v2.selectTool(t), tool);
    await page.mouse.move(x0, y0); await page.mouse.down();
    for (let k = 1; k <= 12; k++) { await page.mouse.move(x0 + (x1 - x0) * k / 12, y0 + (y1 - y0) * k / 12); await sleep(16); }
    await page.mouse.up();
  };
  out.push(await check('默认盒'));
  // 找一块空地（点得到地面、不在立件上）
  const bare = await page.evaluate(() => { const v = window.__v2; for (let y = 360; y < 640; y += 12) for (let x = 300; x < 1000; x += 12) { const h = v.hitTest(x, y); if (h.ground && h.prop == null && !h.key) return { x, y }; } return { x: 640, y: 500 }; });
  await drag('grass', bare.x, bare.y, bare.x + 140, bare.y + 30);
  out.push(await check('刷草·长出中'));
  await frames(6); out.push(await check('刷草·+6 帧'));
  await frames(40); out.push(await check('刷草·长完'));
  await drag('snow', bare.x - 20, bare.y, bare.x + 160, bare.y + 30);
  out.push(await check('刷雪·缩回中'));
  await frames(8); out.push(await check('刷雪·+8 帧'));
  await frames(60); out.push(await check('刷雪·缩完'));
  await drag('water', bare.x - 20, bare.y, bare.x + 160, bare.y + 30);
  out.push({ ...(await check('刷水·缩回中')), shrinking: await page.evaluate(() => { const g = window.__g, t0 = g.field.t0; let n = 0; for (let k = 0; k < t0.length; k++) if (t0[k] < -1) n++; return n; }) });
  await frames(8); out.push(await check('刷水·+8 帧'));
  await frames(60); out.push(await check('刷水·缩完'));
  const code = await page.evaluate(() => window.__v2.encode());
  await page.evaluate(() => window.__v2.clear()); await frames(5);
  out.push(await check('清空·缩回中'));
  await frames(60); out.push(await check('清空·缩完'));
  await page.evaluate((c) => window.__v2.applyCode(c), code); await frames(3);
  out.push(await check('链接还原·长出中'));
  await frames(60); out.push(await check('链接还原·长完'));
  out.push({ errors: errs });
} finally { await browser.close(); }
console.log(JSON.stringify(out, null, 1));
