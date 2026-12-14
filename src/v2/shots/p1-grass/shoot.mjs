// P1 草线：同一套机位截「默认全景 / 雪人旁 / 小灯旁 / 狐狸旁」+ 量草实例与帧率（解锁 vsync）+ 草的 GPU 毫秒
//   cd /d/moyu/musicbox && node src/v2/shots/p1-grass/shoot.mjs <标签> [--ff grassB] [--phone]
// 产物：src/v2/shots/p1-grass/<标签>_*.jpg|png、<标签>_perf.json。并排图用 sheet.py 拼。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const tag = args[0] && !args[0].startsWith('--') ? args[0] : 'cur';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const phone = args.includes('--phone');
const ff = opt('ff', '');
const OUT = 'src/v2/shots/p1-grass';
fs.mkdirSync(OUT, { recursive: true });
const W = phone ? 390 : 1920, H = phone ? 844 : 1080;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--disable-gpu-vsync', '--disable-frame-rate-limit', `--window-size=${W},${H}`],
  protocolTimeout: 300000,
});
const rep = { tag, ff, phone };
try {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  const t0 = Date.now();
  await page.goto(`http://127.0.0.1:5210/v2.html?capture=1&q=${phone ? 'low' : 'high'}${ff ? '&ff=' + ff : ''}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
  rep.readyMs = Date.now() - t0;
  rep.precompileMs = await page.evaluate(() => window.__v2precompileMs ?? null);
  await page.addStyleTag({ content: '#hint,#toast,.toolbar,#toolbar,#ui{display:none!important}' });
  const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const fpsOver = (ms) => page.evaluate((ms) => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(+(n * 1000 / (performance.now() - t0)).toFixed(1)); }; requestAnimationFrame(f); }), ms);
  await frames(40);

  // —— 量：草实例（总数 / 各品种 / 实际在画）、场景绘制调用与三角面、帧率、草的 GPU+CPU 毫秒 ——
  const grassInfo = () => page.evaluate(async () => {
    const v = window.__v2; let g = null;
    v.scene.traverse((o) => { if (o.isMesh && o.geometry?.attributes?.aTuft) g = o; });
    const geo = g.geometry, idx = geo.index.count / 3;
    const tuft = geo.attributes.aTuft, kinds = [0, 0, 0, 0];
    const src = g.userData.grass;
    const all = src ? src.n : tuft.count;
    if (src) for (let k = 0; k < src.n; k++) kinds[Math.round(src.T[k * 4])]++;
    else for (let k = 0; k < tuft.count; k++) kinds[Math.round(tuft.array[k * 4])]++;
    // 在画的丛的高度（世界单位，最高叶 ×0.85 弯曲，与美术评审 probe 同口径）：H = aTuft.y × 尺寸场
    const half = (h) => { const e = (h >> 10) & 31, m = h & 1023, sg = h >> 15 ? -1 : 1; return e === 0 ? sg * m * 2 ** -24 : sg * (1 + m / 1024) * 2 ** (e - 15); };
    const DataUtils = { fromHalfFloat: half };
    const hs = { 0: [], 1: [], 3: [] };
    if (src && DataUtils) {
      const f = src.field.f, A = geo.attributes.aTuft.array;
      for (let k = 0; k < geo.instanceCount; k++) {
        const kind = Math.round(A[k * 4]); if (!(kind in hs)) continue;
        const R = geo.attributes.aRoot.array, x = R[k * 4], z = R[k * 4 + 1];
        const i = Math.max(0, Math.min(144, Math.round((x + 7.2) / 0.1))), j = Math.max(0, Math.min(144, Math.round((z + 7.2) / 0.1)));
        const Fg = DataUtils.fromHalfFloat(f[(j * 145 + i) * 4 + 1]);
        hs[kind].push(A[k * 4 + 1] * (kind === 0 ? Fg : kind === 1 ? 0.7 + 0.3 * Fg : 1) * 0.85);
      }
    }
    const pct = (a, p) => { if (!a.length) return null; a.sort((x, y) => x - y); return +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(3); };
    const H = {}; for (const [k, nm] of [[0, 'fine'], [1, 'sword'], [3, 'dry']]) H[nm] = { p50: pct(hs[k], 0.5), p90: pct(hs[k], 0.9), max: pct(hs[k], 1) };
    return { total: all, kinds: { fine: kinds[0], sword: kinds[1], spike: kinds[2], dry: kinds[3] }, drawn: geo.instanceCount, trisPerTuft: idx, trisDrawn: idx * geo.instanceCount, tier: src ? src.tierName : 'old', heights: H };
  });
  rep.grass = await grassInfo();
  rep.stats = await page.evaluate(() => window.__v2.stats());
  rep.fpsUncapped = await fpsOver(4000);
  rep.ms = await page.evaluate(() => {
    const v = window.__v2, r = v.composer.renderer, gl = r.getContext();
    let g = null; v.scene.traverse((o) => { if (o.isMesh && o.geometry?.attributes?.aTuft) g = o; });
    const px = new Uint8Array(4);
    const run = (n) => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const t0 = performance.now(); for (let k = 0; k < n; k++) v.composer.render(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return (performance.now() - t0) / n; };
    run(5);
    const on = [], off = [];
    for (let rep = 0; rep < 3; rep++) { g.visible = true; on.push(run(20)); g.visible = false; off.push(run(20)); }
    g.visible = true;
    const med = (a) => a.sort((x, y) => x - y)[1];
    // 同一场景不剔除（全部实例照画 = 改前的提交方式）的草代价
    const src = g.userData.grass, geo = g.geometry, full = [];
    if (src) {
      const aR = geo.attributes.aRoot, aT = geo.attributes.aTuft, sR = aR.array.slice(), sT = aT.array.slice(), live = geo.instanceCount;
      src.cull = false; aR.array.set(src.R); aT.array.set(src.T); for (const x of [aR, aT]) { x.clearUpdateRanges(); x.needsUpdate = true; } geo.instanceCount = src.n;
      for (let rep = 0; rep < 3; rep++) full.push(run(20));
      aR.array.set(sR); aT.array.set(sT); for (const x of [aR, aT]) { x.clearUpdateRanges(); x.needsUpdate = true; } geo.instanceCount = live; src.cull = true;
    }
    return { frameWithGrass: +med(on).toFixed(2), frameNoGrass: +med(off).toFixed(2), grass: +(med(on) - med(off)).toFixed(2), grassNoCull: full.length ? +(med(full) - med(off)).toFixed(2) : null };
  });

  // —— 截图 ——
  const shot = async (name, clip) => { await frames(50); await page.screenshot({ path: path.join(OUT, `${tag}_${name}.png`), type: 'png', ...(clip ? { clip } : {}) }); };
  rep.cam = await page.evaluate(() => { const c = window.__v2.cam; return [c.az, c.pol, c.dist, ...c.target.toArray()].map((x) => +x.toFixed(3)); });
  await shot('1_default');
  if (!phone) {
    const c0 = await page.evaluate(() => { const c = window.__v2.cam; return { az: c.az, pol: c.pol, dist: c.dist, target: c.target.toArray() }; });
    // 岛（世界）坐标 → 盒子坐标（相机参数在盒子坐标里，整体再转 alpha）
    const setCamAt = (wx, wy, wz, pol, dist, daz = 0) => page.evaluate(([wx, wy, wz, pol, dist, az0, daz]) => {
      const v = window.__v2, a = -v.alpha, x = wx * Math.cos(a) + wz * Math.sin(a), z = -wx * Math.sin(a) + wz * Math.cos(a);
      for (const c of [v.cam, v.camGoal]) { c.az = az0 + daz; c.pol = pol; c.dist = dist; c.target.set(x, wy, z); }
    }, [wx, wy, wz, pol, dist, c0.az, daz]);
    const props = await page.evaluate(() => window.__v2.props.filter((p) => !p.dying).map((p) => ({ id: p.id, type: p.type, x: p.x, z: p.z, y: p.g.position.y })));
    rep.props = props.length;
    // 摄像机一侧最近的那只雪人、那盏灯（离相机近 = 截出来大）
    const camPos = await page.evaluate(() => window.__v2.camera.position.toArray());
    const nearest = (type) => props.filter((p) => p.type === type).sort((a, b) => Math.hypot(a.x - camPos[0], a.z - camPos[2]) - Math.hypot(b.x - camPos[0], b.z - camPos[2]))[0];
    const sm = nearest('snowman'), lp = nearest('lamp');
    // 在雪人旁放一只小狐狸（朝相机一侧 1.3 处，找得到空地就放）
    if (sm) {
      await page.evaluate(() => window.__v2.selectTool('guest'));
      const pt = await page.evaluate(([x, z, cx, cz]) => {
        const v = window.__v2, dx = cx - x, dz = cz - z, L = Math.hypot(dx, dz), a0 = Math.atan2(dz, dx);
        for (let d = 1.1; d < 2.6; d += 0.2) for (const da of [0.9, -0.9, 0.5, -0.5, 1.3, -1.3, 0]) {
          const xx = x + Math.cos(a0 + da) * d, zz = z + Math.sin(a0 + da) * d;
          const s = v.worldScreen(xx, v.terrain.height(xx, zz), zz); const h = v.hitTest(s.x, s.y);
          if (h.ground && h.prop == null && !h.key) return s;
        }
        return null;
      }, [sm.x, sm.z, camPos[0], camPos[2]]);
      if (pt) { await page.mouse.move(pt.x, pt.y); await page.mouse.down(); await sleep(60); await page.mouse.up(); await sleep(700); }
      await page.evaluate(() => window.__v2.selectTool('grass'));
      await page.mouse.move(5, 5);
      const fox = await page.evaluate(() => window.__v2.props.filter((p) => p.type === 'guest' && !p.dying).map((p) => ({ x: p.x, z: p.z }))[0] || null);
      rep.fox = fox;
      await setCamAt(sm.x, sm.y + 0.9, sm.z, 1.2, 11);
      await shot('2_snowman');
      if (fox) { await setCamAt(fox.x, sm.y + 0.5, fox.z, 1.12, 10.5, 0.25); await shot('4_fox'); }
    }
    if (lp) { await setCamAt(lp.x, lp.y + 1.0, lp.z, 1.2, 11, 0.5); await shot('3_lamp'); }
    // 草叶边缘：低机位近景，1:1 像素（并排时 2× 最近邻放大）
    await setCamAt(1.5, 0.4, 2.5, 1.3, 10.5, -0.6);
    await shot('5_edge');
  }
  rep.errors = errs;
} finally { await browser.close(); }
fs.writeFileSync(path.join(OUT, `${tag}_perf.json`), JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep, null, 1));
