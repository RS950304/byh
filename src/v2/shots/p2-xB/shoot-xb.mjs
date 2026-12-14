// 扩展线 xB 截图 + 自检：小桥（直、斜、冻、踏石、首演）、雪人对望、小住客靠灯睡 / 看雪人。
//   node src/v2/shots/p2-xB/shoot-xb.mjs [--phone]
// 需要 dev 服务在 127.0.0.1:5210。输出 src/v2/shots/p2-xB/*.jpg + xb.json
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const OUT = 'src/v2/shots/p2-xB';
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1600, H = phone ? 844 : 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
  protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 300)); });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto(`http://127.0.0.1:5210/v2.html?edit&capture&q=${phone ? 'low' : 'high'}`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__v2 && window.__v2.ready, { timeout: 120000 });
await sleep(1500);
const report = { errs };

// —— 页面里的小工具：造盒子（粗网格 + 立件）→ 编码 → applyCode；机位 ——
await page.evaluate(async () => {
  const C = await import('/src/v2/data/codec3.js');
  const CELLS = 2304, OUT = 255, KI = { none: 0, grass: 1, snow: 2, water: 3, flower: 4, path: 5, snowgrass: 6 };
  const cxz = (n) => [-7 + ((n % 48) + 0.5) * (14 / 48), -7 + (((n / 48) | 0) + 0.5) * (14 / 48)];
  window.__xb = {
    grid(base = 'snow') { const g = new Uint8Array(CELLS).fill(OUT); for (let n = 0; n < CELLS; n++) if (C.inside(n % 48, (n / 48) | 0)) g[n] = C.sym(KI[base], 0); return g; },
    seg(g, x0, z0, x1, z1, hw, kind) {
      const vx = x1 - x0, vz = z1 - z0, L2 = vx * vx + vz * vz || 1e-9;
      for (let n = 0; n < CELLS; n++) { if (g[n] === OUT) continue; const [x, z] = cxz(n), t = Math.max(0, Math.min(1, ((x - x0) * vx + (z - z0) * vz) / L2)), dx = x - x0 - vx * t, dz = z - z0 - vz * t; if (dx * dx + dz * dz <= hw * hw) g[n] = C.sym(KI[kind], 0); }
      return g;
    },
    /** 立件：给岛坐标 → 吸附到 (step, rq) */
    P(kind, x, z, yaw = 0) { const r = Math.hypot(x, z), step = ((Math.round(Math.atan2(z, x) / (Math.PI / 16)) % 32) + 32) % 32; return { kind, step, rq: Math.round(r / 0.03), r: Math.round(r / 0.03) * 0.03, yaw }; },
    apply(g, props) { const v = window.__v2; const code = C.encodeBox3({ grid: g, props, speed: 1 }); const e = v.applyCode(code); return e ? String(e.message || e.code) : code; },
    /** 机位看世界点 (x, y, z)：盒子坐标 = 世界绕 y 转 −α */
    look(x, y, z, dist, pol = 1.05, az = null) {
      const v = window.__v2, a = -v.alpha, c = Math.cos(a), s = Math.sin(a);
      const bx = x * c + z * s, bz = -x * s + z * c;
      for (const k of [v.cam, v.camGoal]) { k.target.set(bx, y, bz); k.dist = dist; k.pol = pol; if (az != null) k.az = az; }
    },
    /** 雪人：朝向相机（和壳 addProp 一样），yaw 按编码精度 */
    sm(x, z) { const c = window.__v2.camera.position, P = this.P('snowman', x, z); const r = P.rq * 0.03, th = P.step * Math.PI / 16, sx = r * Math.cos(th), sz = r * Math.sin(th); P.yaw = Math.atan2(c.x - sx, c.z - sz); return P; },
    wide() { window.__v2.setShot('wide'); const v = window.__v2; for (const k of ['az', 'pol', 'dist']) v.cam[k] = v.camGoal[k]; v.cam.target.copy(v.camGoal.target); },
  };
});
const shot = async (name) => { await sleep(150); const d = await page.evaluate(() => window.__v2.grab(0.9)); fs.writeFileSync(path.join(OUT, (phone ? 'phone_' : '') + name + '.jpg'), Buffer.from(d.split(',')[1], 'base64')); };
const res = () => page.evaluate(() => { const r = window.__v2.getResult(); return { bridges: r.bridges.map((b) => ({ key: b.key, kind: b.kind, span: b.span, frozen: b.frozen, ax: b.ax, az: b.az, bx: b.bx, bz: b.bz })), xr: r.reactions.filter((x) => /N19|N20|N21/.test(x.rid)).map((x) => x.key) }; });
const progs = () => page.evaluate(() => window.__v2.ctx.renderer.info.programs.length);

// 场景 1：直桥（雪地上一条竖溪，一条横路过河）+ 程序数 + 首演（拿掉路再刷回来 = edit 首演）
const programs0 = await progs();
report.straight = await page.evaluate(() => {
  const X = window.__xb, g = X.grid('snow');
  X.seg(g, -1.5, 1.6, 5.5, 1.6, 0.32, 'path');
  X.seg(g, 2.6, -6.9, 2.6, 6.9, 0.3, 'water');
  return X.apply(g, [X.P('lamp', -0.6, 3.2), X.P('tree', 0.4, -0.4), X.P('guest', 2.6, 1.6)]);   // 小住客吸附到 (2.54, 1.70)：站在桥上
});
await sleep(2500);
report.straightRes = await res();
report.programsBefore = programs0; report.programsAfterBridge = await progs();
await page.evaluate(() => window.__xb.wide()); await sleep(600); await shot('1_直桥_默认机位');
await page.evaluate(() => window.__xb.look(2.6, 0.3, 1.6, 8.5, 1.0)); await sleep(900); await shot('2_直桥_近景_小住客站在桥上');
report.deck = await page.evaluate(() => { const v = window.__v2, f = v.props.find((p) => p.type === 'guest'); return { deck: v.ctx.deckAt(2.6, 1.6), ground: v.terrain.height(2.6, 1.6), fox: f && { x: f.x, z: f.z, y: +f.g.position.y.toFixed(3), ground: +v.terrain.height(f.x, f.z).toFixed(3) }, stats: v.ctx.fx.bridges.stats() }; });

// 首演：同一盒子先去掉路（restore），再把路「刷」回来（edit）→ 首演；中途截一帧
await page.evaluate(() => {
  const X = window.__xb, g = X.grid('snow');
  X.seg(g, 2.6, -6.9, 2.6, 6.9, 0.3, 'water');
  X.apply(g, [X.P('lamp', -0.6, 3.2), X.P('tree', 0.4, -0.4)]);
});
await sleep(1200);
await page.evaluate(() => window.__xb.look(2.6, 0.3, 1.6, 8.5, 1.0)); await sleep(700);
report.premiereT = await page.evaluate(async () => {
  const v = window.__v2, T = v.terrain;
  for (let x = -1.5; x <= 5.5; x += 0.08) T.stamp('path', x, 1.6, 0.34, 1, true);
  T.endStroke(); v.settle(); v.commit('edit');
  const t0 = performance.now(); let maxDt = 0, last = t0;
  await new Promise((r) => { const f = () => { const t = performance.now(); maxDt = Math.max(maxDt, t - last); last = t; if (t - t0 < 400) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); });
  return { maxFrameMs: +maxDt.toFixed(1), playing: v.ctx.fx.progress() };
});
await shot('3_直桥_首演中');
await sleep(2600);
report.afterPremiere = await res();
report.programsAfterPremiere = await progs();

// 场景 2：斜桥
await page.evaluate(() => {
  const X = window.__xb, g = X.grid('snow');
  X.seg(g, -0.5, -1.4, 5.0, 4.1, 0.34, 'path');
  X.seg(g, 2.6, -6.9, 2.6, 6.9, 0.3, 'water');
  X.apply(g, [X.P('lamp', -0.6, 3.2)]);
});
await sleep(2000);
report.diagonal = await res();
await page.evaluate(() => window.__xb.look(2.6, 0.3, 1.3, 8, 0.95)); await sleep(900); await shot('4_斜桥_近景');
await page.evaluate(() => window.__xb.wide()); await sleep(600); await shot('5_斜桥_默认机位');

// 场景 3：冻上的溪（两个雪人挨着溪、也对望）——桥面积雪
await page.evaluate(() => {
  const X = window.__xb, g = X.grid('snow');
  X.seg(g, -1.5, 1.6, 5.5, 1.6, 0.32, 'path');
  X.seg(g, 2.6, -6.9, 2.6, 6.9, 0.3, 'water');
  X.apply(g, [X.sm(3.3, -0.9), X.sm(1.9, -0.9), X.P('tree', 0.4, -2.4)]);
});
await sleep(3000);
report.frozen = await res();
await page.evaluate(() => window.__xb.look(2.6, 0.4, 0.6, 9, 1.0)); await sleep(1200); await shot('6_冻桥积雪_两岸雪人对望');
await page.evaluate(() => window.__xb.look(2.6, 0.2, 1.6, 4.5, 0.9)); await sleep(1000); await shot('6b_冻桥积雪_特写');
await page.evaluate(() => window.__xb.wide()); await sleep(600); await shot('7_冻桥_默认机位');

// 场景 4：踏石（宽水 6 格）
await page.evaluate(() => {
  const X = window.__xb, g = X.grid('grass');
  X.seg(g, -2.5, 1.6, 6.0, 1.6, 0.32, 'path');
  X.seg(g, 2.6, -6.9, 2.6, 6.9, 0.88, 'water');
  X.apply(g, []);
});
await sleep(2000);
report.stones = await res();
await page.evaluate(() => window.__xb.look(2.6, 0.2, 1.6, 7.5, 1.0)); await sleep(900); await shot('8_踏石_近景');

// 场景 5：雪人对望（草地上两个）+ 小住客看雪人；放一圈歌，截一问一答
await page.evaluate(() => {
  const X = window.__xb, g = X.grid('snow');
  X.apply(g, [X.sm(1.9, 2.6), X.sm(3.1, 1.9), X.P('guest', 3.4, 3.1)]);
});
await sleep(2500);
report.gaze = await res();
report.gazeHeads = await page.evaluate(() => window.__v2.props.filter((p) => p.type === 'snowman' || p.type === 'guest').map((p) => ({ id: p.id, type: p.type, headYaw: +p.g.userData.state.headYaw.toFixed(3), body: +(p.g.rotation.y - p.yaw).toFixed(3), linkYaw: +p.yaw.toFixed(3) })));
// 转身之后点得到、链接不变：每件的屏幕中心点一下 = 命中它自己；编码前后逐字相同
report.gazeHits = await page.evaluate(() => { const v = window.__v2; return v.props.map((p) => { const s = v.propScreen(p.id); const h = v.hitTest(s.x, s.y); return { id: p.id, type: p.type, hit: h.prop }; }); });
report.gazeLinkSame = await page.evaluate(() => { const v = window.__v2, a = v.encode(); const d = v.decode(a); return a === v.encode() && d.ok && d.box.props.every((q, i) => Math.abs(((q.yaw - v.props[i].yaw) + 9 * Math.PI) % (2 * Math.PI) - Math.PI) < 0.2); });
await page.evaluate(() => window.__xb.look(2.6, 0.7, 2.4, 8, 1.12)); await sleep(1200); await shot('9_雪人对望_小住客看雪人');
await page.evaluate(() => window.__xb.wide()); await sleep(600); await shot('10_雪人对望_默认机位');

// 场景 6：小住客靠灯睡
await page.evaluate(() => {
  const X = window.__xb, g = X.grid('snow');
  X.apply(g, [X.P('lamp', 2.6, 2.0), X.P('guest', 3.3, 2.7), X.P('snowman', 4.0, 1.4)]);
});
await sleep(3500);
report.doze = await res();
report.dozeFox = await page.evaluate(() => { const p = window.__v2.props.find((q) => q.type === 'guest'); const m = p.g.children.find((c) => c.isMesh); return { pose: +p.g.userData.state.pose.toFixed(3), inner: m.material.userData.U.uInner.value.toArray().map((x) => +x.toFixed(3)), sy: +m.scale.y.toFixed(4) }; });
await page.evaluate(() => window.__xb.look(3.0, 0.4, 2.4, 5.0, 1.1)); await sleep(1200); await shot('11_小住客靠灯睡');

// 性能：默认机位，含一座桥的场景，fps 与绘制调用
await page.evaluate(() => {
  const X = window.__xb, g = X.grid('snow');
  X.seg(g, -1.5, 1.6, 5.5, 1.6, 0.32, 'path'); X.seg(g, 2.6, -6.9, 2.6, 6.9, 0.3, 'water');
  X.apply(g, [X.P('snowman', 3.35, 0.7), X.P('snowman', 3.4, 2.5), X.P('lamp', -2, 2), X.P('guest', -2.6, 2.6)]);
  window.__xb.wide();
});
await sleep(2500);
report.perf = await page.evaluate(() => new Promise((r) => { const v = window.__v2; v.resetPerf(); let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else r({ fps: +(n * 1000 / (performance.now() - t0)).toFixed(1), ...v.stats(), fxCost: v.ctx.fx.cost(true) }); }; requestAnimationFrame(f); }));
report.programsEnd = await progs();
fs.writeFileSync(path.join(OUT, phone ? 'xb_phone.json' : 'xb.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1).slice(0, 4000));
await browser.close();
