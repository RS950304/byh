// 第 0 阶段速修的探针（钥匙 / 环境 / 底座拖动）。node src/v2/shots/p0/p0-probe.mjs <tag> [--ff luxe] [--env-off]
//   tag 用在文件名上（before / after …）。只读运行时，不改源码。
//   1. 钥匙：锁住 key.rotation.x，0–359° 逐度求「钥匙全部网格（含藏着的心形柄）最低点」与台面高度之差，并核钥匙座上沿离底座顶面；
//      0/90/150/180/270/330° 各截一张钥匙特写，统计特写里的「泛白」像素（三通道都 ≥ 235）和平均亮度。
//   2. 拾取：每个角度在钥匙屏幕中心、两环环心（洞）各打一次 hitTest。
//   3. 默认机位全景一张。
//   4. 底座拖动：按在木底座正面拖一段（草工具），比较前后的地面底层；右键在岛上拖一段，同样比较。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const tag = args[0] || 'probe';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const ff = [opt('ff', ''), args.includes('--env-off') ? '-luxeEnv' : ''].filter(Boolean).join(',');
const OUT = 'src/v2/shots/p0';
fs.mkdirSync(OUT, { recursive: true });
const W = 1920, H = 1080;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
  protocolTimeout: 180000,
});
const rep = { tag, ff };
const errs = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(`http://127.0.0.1:5210/v2.html?capture=1&q=high${ff ? '&ff=' + ff : ''}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
  await page.addStyleTag({ content: '#hint,#toast{display:none!important}' });
  const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  await frames(30);
  rep.luxe = await page.evaluate(() => window.__v2.luxe);
  const tag2 = `${tag}${ff ? '_' + ff.replace(/-/g, 'no').replace(/[^a-z]/gi, '') : ''}`;
  await page.screenshot({ path: path.join(OUT, `${tag2}_wide.jpg`), type: 'jpeg', quality: 90 });

  // —— 1. 钥匙几何 ——
  await page.evaluate(() => {
    const r = window.__v2.key.rotation;
    Object.defineProperty(r, 'x', { get() { return this._x; }, set() {}, configurable: true });
    window.__setSpin = (a) => { r.set(a, r._y, r._z); window.__v2.key.updateWorldMatrix(true, true); };
  });
  rep.geom = await page.evaluate(() => {
    const v = window.__v2, key = v.key, V = key.position.constructor;
    const tableY = v.scene.getObjectByName('look-table').getWorldPosition(new V()).y;
    const pts = [];                                   // 钥匙全部网格的顶点（世界），含藏着的另一款柄
    const q = new V();
    const sweep = [];
    let worst = { deg: 0, gap: 1e9 };
    for (let deg = 0; deg < 360; deg++) {
      window.__setSpin(deg * Math.PI / 180);
      let minY = 1e9;
      key.traverse((o) => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) { q.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); if (q.y < minY) minY = q.y; } });
      const gap = minY - tableY;
      if (gap < worst.gap) worst = { deg, gap };
      if (deg % 30 === 0) sweep.push(`${deg}:${gap.toFixed(3)}`);
    }
    window.__setSpin(0);
    void pts;
    // 钥匙座上沿：轴向 x < 0.35 的部件离轴最远 × 缩放 + 轴高
    let plateR = 0;
    key.traverse((o) => { if (!o.isMesh) return; const p = o.geometry.attributes.position, m = o.matrix; for (let i = 0; i < p.count; i++) { q.fromBufferAttribute(p, i); if (o.parent !== key) continue; q.applyMatrix4(m); if (q.x < 0.35) plateR = Math.max(plateR, Math.hypot(q.y, q.z)); } });
    const kw = key.getWorldPosition(new V());
    return { scale: +key.scale.x.toFixed(3), axisY: +kw.y.toFixed(3), tableY: +tableY.toFixed(3), minGap: +worst.gap.toFixed(4), worstDeg: worst.deg, plateTopBelowBaseTop: +(-0.38 - (kw.y + plateR * key.scale.x)).toFixed(3), sweep: sweep.join(' ') };
  });
  // —— 1b. 钥匙特写 + 泛白统计 + 拾取 ——
  const ks0 = await page.evaluate(() => window.__v2.keyScreen());
  const clip = { x: Math.round(ks0.x - 190), y: Math.round(ks0.y - 170), width: 380, height: 340 };
  rep.angles = {};
  for (const deg of [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]) {
    await page.evaluate((a) => window.__setSpin(a), deg * Math.PI / 180);
    await frames(4);
    const file = path.join(OUT, `key_${tag2}_${String(deg).padStart(3, '0')}.png`);
    const buf = await page.screenshot({ type: 'png', clip });
    if ([0, 90, 150, 180, 270, 330].includes(deg)) fs.writeFileSync(file, buf);
    const st = await page.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; let white = 0, n = 0, sum = 0, hot = 0;
      for (let i = 0; i < d.length; i += 4) { n++; const mn = Math.min(d[i], d[i + 1], d[i + 2]); if (mn >= 235) white++; if (d[i] >= 250 && d[i + 1] >= 200) hot++; sum += (d[i] + d[i + 1] + d[i + 2]) / 3; }
      return { whitePct: +(white / n * 100).toFixed(2), hotPct: +(hot / n * 100).toFixed(2), mean: +(sum / n).toFixed(1) };
    }, buf.toString('base64'));
    // 拾取：钥匙中心、两环环心（洞）、柄尖外 0.3（不该中）
    const hits = await page.evaluate(() => {
      const v = window.__v2, key = v.key, V = key.position.constructor, out = {};
      const sc = (lx, ly) => { const p = new V(lx, ly, 0).applyMatrix4(key.matrixWorld).project(v.camera); return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight }; };
      const at = (name, lx, ly) => { const s = sc(lx, ly); out[name] = v.hitTest(s.x, s.y).key; };
      at('plate', 0.2, 0); at('shaft', 0.8, 0); at('ringA_hole', 2.42, 0.66); at('ringB_hole', 2.42, -0.66); at('ringA_tube', 2.42, 0.66 + 0.5); at('outside', 3.6, 0);
      return out;
    });
    rep.angles[deg] = { ...st, hits };
  }
  await page.evaluate(() => window.__setSpin(0));

  // —— 4. 底座拖动 / 右键 ——
  const base0 = await page.evaluate(() => Array.from(window.__v2.quantize()).join(','));
  await page.evaluate(() => window.__v2.selectTool('grass'));
  const pts = await page.evaluate(() => {
    const v = window.__v2, V = v.key.position.constructor;
    // 木底座正面：默认机位方向的底座外缘、顶面下 0.9 处（盒子坐标 → 世界）
    const az = Math.atan2(v.camera.position.x, v.camera.position.z);
    const sc = (x, y, z) => { const p = new V(x, y, z).project(v.camera); return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight }; };
    const base = [-0.25, 0, 0.25].map((d) => sc(Math.sin(az + d) * 8.75, -1.2, Math.cos(az + d) * 8.75));
    let island = null;                                    // 岛面上一个空地（不在立件 / 钥匙上）
    for (let k = 0; k < 64 && !island; k++) { const a = az + (k % 16 - 8) * 0.12, r = 2.5 + Math.floor(k / 16) * 0.8; const c = sc(Math.sin(a) * r, v.terrain.height(Math.sin(a) * r, Math.cos(a) * r), Math.cos(a) * r); const h = v.hitTest(c.x, c.y); if (h.ground && h.prop == null && !h.key && h.dome) island = c; }
    const front = sc(Math.sin(az) * 6.95, -0.3, Math.cos(az) * 6.95);   // 岛前沿土壁（侧面）
    return { base, island, front, hitBase: v.hitTest(base[1].x, base[1].y), hitFront: v.hitTest(front.x, front.y), hitIsland: v.hitTest(island.x, island.y) };
  });
  rep.hit = { base: pts.hitBase, frontSide: pts.hitFront, islandTop: pts.hitIsland };
  const camAz0 = await page.evaluate(() => window.__v2.camGoal.az);
  await page.mouse.move(pts.base[0].x, pts.base[0].y);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) { await page.mouse.move(pts.base[0].x + (pts.base[2].x - pts.base[0].x) * i / 20, pts.base[0].y + (pts.base[2].y - pts.base[0].y) * i / 20); await sleep(25); }
  await page.mouse.up();
  await sleep(400);
  const camAz1 = await page.evaluate(() => window.__v2.camGoal.az);
  const base1 = await page.evaluate(() => Array.from(window.__v2.quantize()).join(','));
  const diffN = (a, b) => { const A = a.split(','), B = b.split(','); let n = 0; for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) n++; return n; };
  rep.baseDrag = { gridCellsChanged: diffN(base0, base1), camAzChange: +(camAz1 - camAz0).toFixed(3) };
  await page.evaluate((a) => { window.__v2.camGoal.az = a; }, camAz0);
  await sleep(1500);
  await page.screenshot({ path: path.join(OUT, `basedrag_${tag2}.jpg`), type: 'jpeg', quality: 90 });
  // 右键在岛上拖
  await page.mouse.move(pts.island.x, pts.island.y);
  await page.mouse.down({ button: 'right' });
  for (let i = 1; i <= 15; i++) { await page.mouse.move(pts.island.x + i * 8, pts.island.y); await sleep(25); }
  await page.mouse.up({ button: 'right' });
  await sleep(400);
  const base2 = await page.evaluate(() => Array.from(window.__v2.quantize()).join(','));
  const camAz2 = await page.evaluate(() => window.__v2.camGoal.az);
  rep.rightDrag = { gridCellsChanged: diffN(base1, base2), camAzChange: +(camAz2 - camAz0).toFixed(3) };
  // 对照：左键在岛上拖（应该刷）
  await page.evaluate((a) => { window.__v2.camGoal.az = a; }, camAz0);
  await sleep(1200);
  const isl = pts.island;
  await page.mouse.move(isl.x, isl.y); await page.mouse.down();
  for (let i = 1; i <= 15; i++) { await page.mouse.move(isl.x + i * 8, isl.y); await sleep(40); }
  await page.mouse.up(); await sleep(400);
  const base3 = await page.evaluate(() => Array.from(window.__v2.quantize()).join(','));
  rep.leftIslandDrag = { gridCellsChanged: diffN(base2, base3) };
  // 屏幕上被当成地面的比例（每 24 px 一个点）
  rep.groundPct = await page.evaluate(() => { const v = window.__v2; let n = 0, g = 0, below = 0; for (let y = 12; y < innerHeight; y += 24) for (let x = 12; x < innerWidth; x += 24) { n++; const h = v.hitTest(x, y); if (h.ground) { g++; } } return +(g / n * 100).toFixed(1); });
} finally {
  await browser.close();
}
rep.errors = errs;
fs.writeFileSync(path.join(OUT, `probe_${tag}${ff ? '_' + ff.replace(/-/g, 'no').replace(/[^a-z]/gi, '') : ''}.json`), JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep, null, 1));
