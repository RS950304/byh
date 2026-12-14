// [fixlight] 12-03 用户两张截图（光的显示 + 树顶穿罩）的复现与验收。确定性满盒（链接写进 out/repro-link.txt），同一套机位前后各拍一遍：
//   PORT=5299 node src/v2/shots/fix-light/shoot.mjs before        # 修之前的快照（scratchpad/before，另起的 vite）
//   node src/v2/shots/fix-light/shoot.mjs after                    # 现在的代码（5210）
//   … [--phone]  手机视口 390×844 @2x
// 每个机位：静帧（常驻：金星、暖光、极光、光池）、光纹（平安夜每段开头那两道金环，触发后 0.9 / 1.5 秒）、第 3 圈回光；
// 再加钥匙最亮的那个角度（盒子方位 × 钥匙转角扫出来的）。量：每件立件离玻璃的最小余量、罩外的亮像素、钥匙框的白 / 热像素、程序数、帧率。
import fs from 'node:fs';
import path from 'node:path';
import { openPage, buildBox, settle, measure, frames, sleep } from './lib.mjs';

const tag = process.argv[2] || 'after';
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1920, H = phone ? 844 : 1080;
const OUT = path.join('src/v2/shots/fix-light', tag + (phone ? '-phone' : ''));
fs.mkdirSync(OUT, { recursive: true });
const { browser, page, errs } = await openPage({ W, H, dpr: phone ? 2 : 1, mobile: phone });
const rep = { tag, phone, port: process.env.PORT || 5210, errors: errs, views: {} };
const box = await buildBox(page);
fs.writeFileSync(path.join('src/v2/shots/fix-light', 'repro-link.txt'), `http://127.0.0.1:5210/v2.html?edit=1#${box.code}\n`);
rep.code = box.code;
await settle(page, 2500);
rep.result = await page.evaluate(() => { const r = window.__v2.getResult(); return { top: r.top, wonders: r.wonders.map((w) => w.key + '/' + w.variant) }; });
rep.gaps = await measure(page);
rep.minGap = Math.min(...rep.gaps.map((g) => g.gap));
console.log('min gap', rep.minGap, rep.result);

// 机位（盒子坐标，写进 cam 和 camGoal，不等缓动）：def = 默认全景；u1 = 用户图 1（正面低机位、罩子占满宽）；u2 = 用户图 2（推近罩子右上、经线铜铃）
const CAMS = phone
  ? { def: null, u1: { pol: 1.33, distK: 0.82, ty: 1.4 }, u2: { pol: 1.18, distK: 0.55, ty: 3.6, tx: 1.6, pos: 8 }, u3: { pol: 1.18, distK: 0.55, ty: 3.6, tx: 1.6, pos: 28 } }
  : { def: null, u1: { pol: 1.33, distK: 0.72, ty: 1.6 }, u2: { pol: 1.17, distK: 0.5, ty: 3.7, tx: 1.8, pos: 8 }, u3: { pol: 1.17, distK: 0.5, ty: 3.7, tx: 1.8, pos: 28 } };
// u2：盒子转到第 8 拍，后半圈台地上靠罩边的松正好在经线铜铃旁（= 用户图 2 红框）；u3：转到第 28 拍，前景冰上的极光在罩子右缘（= 用户图 1 右上）
const setView = (name) => page.evaluate((C) => {
  const v = window.__v2;
  v.spinTo((C && C.pos) || 0); v.resetView();
  for (const k of [v.cam, v.camGoal]) { k.az = v.camGoal.az; k.pol = v.camGoal.pol; k.dist = v.camGoal.dist; k.target.copy(v.camGoal.target); }
  if (!C) return;
  for (const k of [v.cam, v.camGoal]) { k.pol = C.pol; k.dist = k.dist * C.distK; k.target.y += C.ty; if (C.tx) k.target.x += C.tx; }
}, CAMS[name]);
// 罩外的亮像素：把罩子轮廓（以罩心为球心、RD 的球在屏幕上的投影，按经纬采样取凸包近似）外、底座上沿以上的区域里，亮度 > 200 的像素占比
const outsideGlow = () => page.evaluate(async () => {
  const v = window.__v2, T = await import('/lab/terrain.js');
  const c = v.composer.renderer.domElement, w = c.width, h = c.height;
  const pts = [];
  const P = new v.camera.position.constructor();
  for (let a = 0; a < 64; a++) for (let e = 0; e <= 16; e++) {
    const th = a / 64 * Math.PI * 2, el = e / 16 * Math.PI / 2;
    P.set(Math.cos(th) * Math.cos(el) * T.RD, T.BASE_TOP + Math.sin(el) * T.RD, Math.sin(th) * Math.cos(el) * T.RD).project(v.camera);
    pts.push([(P.x + 1) / 2 * w, (1 - P.y) / 2 * h]);
  }
  // 凸包
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of pts.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const hull = lo.slice(0, -1).concat(up.slice(0, -1));
  // 底座上沿（罩脚那一圈）在屏幕上最低处以下不算（底座、钥匙、台面另说）
  let footY = 0; for (let a = 0; a < 64; a++) { const th = a / 64 * Math.PI * 2; P.set(Math.cos(th) * T.RD, T.BASE_TOP, Math.sin(th) * T.RD).project(v.camera); footY = Math.max(footY, (1 - P.y) / 2 * h); }
  v.composer.render(0.016);
  const gl = v.composer.renderer.getContext();
  const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const inside = (x, y) => { let s = 0; for (let i = 0; i < hull.length; i++) { const a = hull[i], b = hull[(i + 1) % hull.length]; const c2 = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]); if (c2 < 0) return false; } return true; };
  let n = 0, hot = 0, warm = 0;
  for (let y = 0; y < h; y += 2) {
    const yy = h - 1 - y;                       // readPixels 自下而上
    for (let x = 0; x < w; x += 2) {
      // 罩外一圈 6 像素以内不算（玻璃边缘本身的反光、罩缘铜线）
      if (y > footY - 4) continue;
      if (inside(x, y)) continue;
      let near = false; for (const [dx, dy] of [[6, 0], [-6, 0], [0, 6], [0, -6]]) if (inside(x + dx, y + dy)) { near = true; break; }
      if (near) continue;
      const i = (yy * w + x) * 4, L = (px[i] + px[i + 1] + px[i + 2]) / 3;
      n++; if (L > 200) hot++; if (px[i] > 150 && px[i] > px[i + 2] * 1.6) warm++;
    }
  }
  return { n, hotPct: +(hot / n * 100).toFixed(3), warmPct: +(warm / n * 100).toFixed(3) };
});
const shoot = async (name) => { await frames(page, 3); await page.screenshot({ path: path.join(OUT, name + '.jpg'), type: 'jpeg', quality: 90 }); console.log('shot', name); };

const wonderBus = (evs) => page.evaluate((evs) => { const v = window.__v2; for (const [n, m] of evs) v.bus.emit(n, m); }, evs);
for (const name of Object.keys(CAMS)) {
  await setView(name); await frames(page, 20); await sleep(300);
  const r = {};
  await shoot(`${name}_0_常驻`); r.still = await outsideGlow();
  // 第 3 圈（奇观强度 1）+ 每段开头：平安夜的树荡开光纹、星一闪
  await wonderBus([['song:lap', { lap: 2, laps: 4 }], ['music:event', { type: 'lap', lap: 2 }], ['music:event', { type: 'seg', phase: 'lap' }]]);
  await sleep(850); await shoot(`${name}_1_光纹0.9s`); r.ripple1 = await outsideGlow();
  await sleep(600); await shoot(`${name}_2_光纹1.5s`); r.ripple2 = await outsideGlow();
  // 第 3 圈答句：回光（look 的玻璃回光 + 奇观色）
  await wonderBus([['music:event', { type: 'answer' }]]);
  await sleep(120); await shoot(`${name}_3_回光`); r.glint = await outsideGlow();
  await wonderBus([['song:lap', { lap: 0, laps: 4 }], ['music:event', { type: 'lap', lap: 0 }]]);
  await sleep(1800);
  rep.views[name] = r;
  console.log(name, JSON.stringify(r));
}

// 钥匙：锁住钥匙转角，扫盒子方位 × 钥匙转角，取钥匙框热像素最多的那一格（p1-look 的白 / 热定义），存图
await page.evaluate(() => {
  const k = window.__v2.key.rotation;
  Object.defineProperty(k, 'x', { get() { return this._x; }, set(v) { if (window.__keyLock == null) { this._x = v; this._onChangeCallback(); } }, configurable: true });
  window.__setKey = (a) => { k._x = a; k._onChangeCallback(); window.__keyLock = a; };
});
const keyStat = async (save) => {
  await frames(page, 4);
  const ks = await page.evaluate(() => window.__v2.keyScreen());
  const hw = phone ? 60 : 140, hh = phone ? 56 : 130;
  const clip = { x: Math.max(0, Math.round(ks.x - hw)), y: Math.max(0, Math.round(ks.y - hh)), width: hw * 2, height: hh * 2 };
  clip.width = Math.min(clip.width, W - clip.x); clip.height = Math.min(clip.height, H - clip.y);
  const buf = await page.screenshot({ type: 'png', clip });
  if (save) fs.writeFileSync(path.join(OUT, save + '.png'), buf);
  return page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data; let white = 0, n = 0, hot = 0;
    for (let i = 0; i < d.length; i += 4) { n++; if (Math.min(d[i], d[i + 1], d[i + 2]) >= 235) white++; if (d[i] >= 250 && d[i + 1] >= 200) hot++; }
    return { whitePct: +(white / n * 100).toFixed(2), hotPct: +(hot / n * 100).toFixed(2) };
  }, buf.toString('base64'));
};
await setView('def'); await frames(page, 10);
const sweep = [];
for (let pos = 0; pos < 32; pos += 2) for (let ka = 0; ka < 360; ka += 45) {
  await page.evaluate(([pos, ka]) => { window.__v2.spinTo(pos); window.__setKey(-ka * Math.PI / 180); }, [pos, ka]);
  sweep.push({ pos, ka, ...(await keyStat()) });
}
sweep.sort((a, b) => b.hotPct - a.hotPct);
const hots = sweep.map((s) => s.hotPct).sort((a, b) => a - b);
rep.key = { worst: sweep[0], median: hots[hots.length >> 1], over5: sweep.filter((s) => s.hotPct > 5).length, n: sweep.length };
await page.evaluate(([pos, ka]) => { window.__v2.spinTo(pos); window.__setKey(-ka * Math.PI / 180); }, [sweep[0].pos, sweep[0].ka]);
await keyStat('key_最亮角度');
await shoot('key_最亮角度_全幅');
console.log('key', JSON.stringify(rep.key));
await page.evaluate(() => { window.__keyLock = null; window.__v2.spinTo(0); });

// 程序数、帧率（默认机位，常驻满盒）
await setView('def'); await frames(page, 30);
await page.evaluate(() => window.__v2.resetPerf());
await sleep(3000);
rep.programs = await page.evaluate(() => window.__v2.composer.renderer.info.programs.length);
rep.stats = await page.evaluate(() => window.__v2.stats());
console.log('programs', rep.programs, 'fps', rep.stats.fps, 'calls', rep.stats.calls);
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(rep, null, 1));
console.log('errors', errs);
await browser.close();
