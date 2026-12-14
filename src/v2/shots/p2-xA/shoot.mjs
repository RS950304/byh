// 扩展线 A（12-02）截图 + 验收：node src/v2/shots/p2-xA/shoot.mjs [--phone] [--only a,b,...]
// 需要 dev 服务 127.0.0.1:5210。真页面、真鼠标（选工具 → 指 → 松手），盒子用 codec3 现编（node 里编码，页面 applyCode）。
//   段：lights（灯串虚影 / 缠上 / 节日树 / 平安夜）、bird（小鸟落松 / 灯 / 雪人 / 地上）、puff（每种地面的落地一撮，帧序列）、
//       check（链接往返、旧盒子逐字节、程序数、36 件帧率、第一次放的卡顿、拖动带挂件、0 报错）
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeBox3, inside, sym } from '../../data/codec3.js';
import { forCells } from '../../react/geom.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const phone = args.includes('--phone');
const only = (() => { const i = args.indexOf('--only'); return i >= 0 ? args[i + 1].split(',') : null; })();
const want = (s) => !only || only.includes(s);
const W = phone ? 390 : 1600, H = phone ? 844 : 900;
const OUT = path.join(HERE, phone ? 'phone' : '.');
fs.mkdirSync(OUT, { recursive: true });

// —— 盒子 ——
const KI = { none: 0, grass: 1, snow: 2, water: 3, flower: 4, path: 5, snowgrass: 6 };
const TH = (s) => (s * Math.PI * 2) / 32;
const XZ = (step, rq) => [rq * 0.03 * Math.cos(TH(step)), rq * 0.03 * Math.sin(TH(step))];
function grid(base = 'grass') {
  const g = new Uint8Array(2304).fill(255);
  for (let n = 0; n < 2304; n++) if (inside(n % 48, (n / 48) | 0)) g[n] = sym(KI[base], 0);
  return g;
}
function disc(g, step, rq, r, kind) { const [x, z] = XZ(step, rq); forCells(x, z, r * r, (n) => { if (g[n] !== 255) g[n] = sym(KI[kind], 0); }); return g; }
const P = (kind, step, rq, yaw = 0.6) => ({ kind, step, rq, r: rq * 0.03, yaw });
const code = (g, props) => encodeBox3({ grid: g, props, speed: 1 });

// 灯串场景：一棵松单独（缠灯串）+ 节日树 / 平安夜的配方（水 + 灯 + 星 + 礼物）
const gL = disc(disc(grid('grass'), 4, 140, 0.35, 'water'), 4, 100, 0.0, 'grass');
const BOX_L0 = code(gL, [P('tree', 4, 112), P('tree', 20, 90), P('stone', 12, 60)]);
const BOX_FEST = code(gL, [P('tree', 4, 112), P('lights', 4, 112), P('lamp', 4, 62), P('tree', 20, 90), P('stone', 12, 60)]);
const BOX_EVE = code(gL, [P('tree', 4, 112), P('lights', 4, 112), P('lamp', 4, 62), P('star', 4, 112), P('gift', 6, 112), P('tree', 20, 90), P('stone', 12, 60)]);
// 小鸟场景：松、灯、雪人各一，地上一只
const gB = disc(grid('snow'), 22, 120, 1.4, 'grass');
const BOX_B0 = code(gB, [P('tree', 6, 110), P('lamp', 27, 100), P('snowman', 18, 90, 2.2), P('stone', 13, 60)]);
const BOX_B1 = code(gB, [P('tree', 6, 110), P('bird', 6, 110, 2.6), P('lamp', 27, 100), P('bird', 27, 100, 1.4), P('snowman', 18, 90, 2.2), P('bird', 18, 90, 3.9), P('bird', 22, 120, 4.4), P('stone', 13, 60)]);
// 落地一撮：雪 / 水 / 花 / 路 / 草 / 冰 五块（冰 = 水 + 雪人）
const gP = grid('grass');
disc(gP, 2, 120, 1.1, 'snow'); disc(gP, 8, 120, 1.0, 'water'); disc(gP, 14, 120, 1.0, 'flower'); disc(gP, 20, 120, 1.0, 'path'); disc(gP, 28, 120, 1.0, 'water');
const BOX_P = code(gP, [P('snowman', 28, 160, 1.0), P('snowman', 28, 85, 1.0)]);
const PUFFS = [['snow', 2, 120], ['water', 8, 120], ['flower', 14, 120], ['path', 20, 120], ['grass', 17, 60], ['ice', 28, 120]];

// —— 浏览器 ——
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone },
});
const page = await browser.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(`http://127.0.0.1:5210/v2.html?edit&capture${phone ? '&q=low' : ''}`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__v2 && window.__v2.ready, { timeout: 180000 });
await page.waitForFunction(() => !window.__v2.warmup || window.__v2.warmup.idle(), { timeout: 90000 }).catch(() => {}); await new Promise((r) => setTimeout(r, 500));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { phone, errors };
const shot = async (name) => { await page.screenshot({ path: path.join(OUT, name + '.jpg'), type: 'jpeg', quality: 88 }); };
const apply = (c) => page.evaluate((c) => { __v2.applyCode(c); __v2.spinTo(0); __v2.resetView(); const g = __v2.camGoal, c0 = __v2.cam; c0.az = g.az; c0.pol = g.pol; c0.dist = g.dist; c0.target.copy(g.target); }, c);
/** 把相机推到岛上一点 (x, y, z)，dist = 距离 */
const closeUp = (x, y, z, dist, daz = 0) => page.evaluate((x, y, z, dist, daz) => {
  const T = __v2.ctx.THREE, v = new T.Vector3(x, y, z).applyAxisAngle(new T.Vector3(0, 1, 0), -__v2.alpha);
  for (const c of [__v2.camGoal, __v2.cam]) { c.target.copy(v); c.dist = dist; c.az += daz; c.pol = Math.min(c.pol, 1.1); }
}, x, y, z, dist, daz);
const wide = () => page.evaluate(() => { __v2.resetView(); const g = __v2.camGoal, c0 = __v2.cam; c0.az = g.az; c0.pol = g.pol; c0.dist = g.dist; c0.target.copy(g.target); });
const propsOf = (kind) => page.evaluate((k) => __v2.props.filter((p) => !p.dying && p.type === k).map((p) => ({ id: p.id, x: p.x, z: p.z, y: p.g.position.y, step: p.step })), kind);
const scr = (x, y, z) => page.evaluate((x, y, z) => __v2.worldScreen(x, y, z), x, y, z);
const tool = (t) => page.evaluate((t) => __v2.selectTool(t), t);
async function clickAt(pt, hold = 60) { await page.mouse.move(pt.x, pt.y, { steps: 4 }); await sleep(120); await page.mouse.down(); await sleep(hold); await page.mouse.up(); }
const groundY = (x, z) => page.evaluate((x, z) => __v2.terrain.height(x, z), x, z);
const programs = () => page.evaluate(() => __v2.ctx.renderer.info.programs.length);
const states = () => page.evaluate(() => { const r = __v2.getResult(); return Object.fromEntries(Object.entries(r.propStates).map(([id, p]) => [id, p.kind + ':' + p.states.join(',') + (p.partner.host != null ? '@' + p.partner.host : '')])); });

// ———————— 灯串 ————————
if (want('lights')) {
  await apply(BOX_L0); await sleep(600);
  const [T] = await propsOf('tree');
  const p0 = await programs();
  await tool('lights');
  // 先指地上：没有虚影；松手 = 弹回 + 提示
  const gpt = await scr(...XZ(12, 150).flatMap((v, i) => (i ? [0.3, v] : [v])));
  await page.mouse.move(gpt.x, gpt.y, { steps: 3 }); await sleep(300);
    await shot('L0_灯串指地上_没有虚影');
  await page.mouse.down(); await sleep(60); await page.mouse.up(); await sleep(250);
  report.lightsBounceToast = await page.evaluate(() => { const t = document.getElementById('toast'); return t.classList.contains('on') ? t.textContent : null; });
  report.lightsOnGround = (await propsOf('lights')).length;
  await shot('L1_灯串放地上_弹回加提示');
  await sleep(1700);
  // 指到松：树上出虚影
  const tp = await scr(T.x, T.y + 2.2, T.z);
  await page.mouse.move(tp.x, tp.y, { steps: 5 }); await sleep(400);
  await shot('L2_灯串虚影_默认机位');
  await closeUp(T.x, T.y + 2.2, T.z, 9.5); await sleep(700);
  const tp2 = await scr(T.x, T.y + 2.0, T.z);
  await page.mouse.move(tp2.x, tp2.y, { steps: 3 }); await sleep(400);
  await shot('L3_灯串虚影_近景');
  // 松手：缠上去（帧序列）
  await page.mouse.down(); await sleep(50); await page.mouse.up();
  for (const [i, ms] of [[0, 120], [1, 250], [2, 300], [3, 500]]) { await sleep(ms); await shot(`L4_缠上去_${i}`); }
  await page.mouse.move(5, 5); await tool('look'); await sleep(500);
  await shot('L5_缠好_近景');
  await wide(); await sleep(700);
  await shot('L6_缠好_默认机位');
  report.lightsStates = await states();
  report.lightsProgramsDelta = (await programs()) - p0;
  // 节日树 / 平安夜（打开链接 = 直接常驻）
  await apply(BOX_FEST); await sleep(2500);
  await shot('L7_灯串树成节日树_默认机位');
  await closeUp(T.x, T.y + 2.2, T.z, 9.5); await sleep(900);
  await shot('L8_灯串树成节日树_近景');
  report.festive = await page.evaluate(() => __v2.getResult().wonders.map((w) => w.key));
  await apply(BOX_EVE); await sleep(3000);
  await shot('L9_灯串树成平安夜_默认机位');
  await closeUp(T.x, T.y + 2.2, T.z, 9.5); await sleep(900);
  await shot('L10_灯串树成平安夜_近景');
  report.eve = await page.evaluate(() => ({ wonders: __v2.getResult().wonders.map((w) => w.key), garland: __v2.props.filter((p) => p.type === 'tree' && p.g.userData.garland).length }));
  // 编辑中演：先只缠灯串 + 灯（点亮 → 节日树还缺水），再刷水 = 节日树首演（截首演中间一帧）
  // 挪树带灯串：拖树到另一拍
  await apply(BOX_FEST); await sleep(800); await wide(); await sleep(400);
  await tool('tree');
  const [T1] = await propsOf('tree');
  const a = await scr(T1.x, T1.y + 0.4, T1.z), [bx, bz] = XZ(9, 112), b = await scr(bx, await groundY(bx, bz), bz);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 12 }); await sleep(200);
  await shot('L11_拖树_灯串一起藏');
  await page.mouse.up(); await sleep(900);
  report.moveTree = await states();
  await shot('L12_挪树_灯串跟着');
  await page.evaluate(() => document.querySelector('[data-act="undo"]') && 0);
  await tool('look');
}

// ———————— 小鸟 ————————
if (want('bird')) {
  await apply(BOX_B0); await sleep(600);
  await tool('bird');
  const [T] = await propsOf('tree'), [L] = await propsOf('lamp'), [S] = await propsOf('snowman');
  const p0 = await programs();
  const tp = await scr(T.x, T.y + 3.0, T.z);
  await page.mouse.move(tp.x, tp.y, { steps: 4 }); await sleep(400);
  await shot('B0_小鸟虚影_指松');
  // 真鼠标放：松、灯、雪人、地上
  const t0 = Date.now();
  await page.evaluate(() => { window.__xaMax = 0; let last = performance.now(); const f = () => { const n = performance.now(); window.__xaMax = Math.max(window.__xaMax, n - last); last = n; if (window.__xaOn) requestAnimationFrame(f); }; window.__xaOn = true; requestAnimationFrame(f); });
  await clickAt(tp); await sleep(900);
  report.firstBirdMaxFrameMs = await page.evaluate(() => { window.__xaOn = false; return Math.round(window.__xaMax); });
  void t0;
  { const lp = await scr(L.x, L.y + 2.0, L.z); report.lampHit = await page.evaluate((p) => __v2.hitTest(p.x, p.y), lp); await clickAt(lp); await sleep(700); }
  await clickAt(await scr(S.x, S.y + 1.2, S.z)); await sleep(700);
  const [gx, gz] = XZ(22, 120);
  await clickAt(await scr(gx, await groundY(gx, gz), gz)); await sleep(900);
  await tool('look'); await page.mouse.move(5, 5); await sleep(600);
  report.birdStates = await states();
  report.birdProgramsDelta = (await programs()) - p0;
  await shot('B1_小鸟四只_默认机位');
  const birds = await propsOf('bird');
  const near = [['松', T, 3.6, 0], ['灯', L, 2.1, 0], ['雪人', S, 1.4, 0]];
  for (const [nm, h, dy] of near) { await closeUp(h.x, h.y + dy, h.z, 5.0); await sleep(900); await shot(`B2_小鸟在${nm}上_近景`); }
  const gb = birds.find((b) => Math.abs(b.x - gx) < 0.2 && Math.abs(b.z - gz) < 0.2);
  if (gb) { await closeUp(gb.x, gb.y + 0.2, gb.z, 3.4); await sleep(900); await shot('B3_小鸟在地上_近景'); }
  // 树顶来一颗星：小鸟挪到枝头
  await wide(); await sleep(500);
  await tool('star'); await clickAt(await scr(T.x, T.y + 3.0, T.z)); await sleep(1200); await tool('look'); await page.mouse.move(5, 5);
  await closeUp(T.x, T.y + 3.2, T.z, 6.5); await sleep(900);
  await shot('B4_树顶有星_小鸟落枝头');
  report.birdWithStar = await states();
  // 歌经过：拧钥匙放一圈，截小鸟起飞
  await apply(BOX_B1); await sleep(800);
  await page.evaluate(() => __v2.autoWind && __v2.autoWind());
  await sleep(9000);
  await shot('B5_放歌中');
  await page.evaluate(() => __v2.stopSong && __v2.stopSong());
  await sleep(1500);
}

// ———————— 落地一撮（帧序列） ————————
if (want('puff')) {
  await apply(BOX_P); await sleep(1500);
  report.puffGround = {};
  for (const [name, step, rq] of PUFFS) {
    await wide(); await sleep(300);
    const [x, z] = XZ(step, rq), y = await groundY(x, z);
    await closeUp(x, y + 0.4, z, 8.0); await sleep(700);
    await tool('gift');
    const pt = await scr(x, y, z);
    report.puffGround[name] = await page.evaluate((x, z) => __v2.ctx.sampleGround(x, z).type, x, z);
    await page.mouse.move(pt.x, pt.y, { steps: 3 }); await sleep(200);
    await page.mouse.down(); await sleep(40);
    await page.mouse.up();
    // 松手后逐帧截下来（页面里拼成一条）：先换回「看」（收起放置虚影），裁指针周围 360×240
    const strip = page.evaluate((cx, cy) => new Promise((res) => {
      __v2.selectTool('look');
      const c = document.getElementById('c'), dpr = c.width / innerWidth, w = 360, h = 240, N = 8;
      const out = document.createElement('canvas'); out.width = w * N; out.height = h;
      const ctx2 = out.getContext('2d');
      let k = 0, f = 0;
      const step = () => { f++; if (f % 3 === 0) { ctx2.drawImage(c, (cx - w / 2) * dpr, (cy - h * 0.6) * dpr, w * dpr, h * dpr, k * w, 0, w, h); k++; } if (k < N) requestAnimationFrame(step); else res(out.toDataURL('image/jpeg', 0.88)); };
      requestAnimationFrame(step);
    }), pt.x, pt.y);
    const url = await strip;
    fs.writeFileSync(path.join(OUT, `P_${name}_落地帧序列.jpg`), Buffer.from(url.split(',')[1], 'base64'));
    await sleep(600);
    await tool('look'); await page.mouse.move(5, 5);
  }
}

// ———————— 验收 ————————
if (want('check')) {
  // 旧盒子：示范 + 8 个真链接逐字节
  const fixtures = JSON.parse(fs.readFileSync(path.join(HERE, '../../react/fixtures/boxes.json'), 'utf8'));
  const codes = [fixtures.demo, ...Object.values(fixtures.random)];
  report.oldBoxes = await page.evaluate((codes) => codes.map((c) => { __v2.applyCode(c); return __v2.encode() === c; }), codes);
  // 新盒子往返
  report.newRoundTrip = await page.evaluate((cs) => cs.map((c) => { __v2.applyCode(c); const e = __v2.encode(); __v2.applyCode(e); return e === c && __v2.encode() === c; }), [BOX_EVE, BOX_B1]);
  report.newRoundTripStates = await page.evaluate((c) => { __v2.applyCode(c); return Object.values(__v2.getResult().propStates).filter((p) => p.states.includes('hung')).length; }, BOX_B1);
  // 36 件（含 6 串灯串、6 只鸟）帧率
  const props36 = [];
  for (let i = 0; i < 6; i++) { props36.push(P('tree', i * 5, 120), P('lights', i * 5, 120), P('bird', i * 5, 120, i)); }
  for (let i = 0; i < 6; i++) props36.push(P('lamp', i * 5 + 2, 70), P('snowman', i * 5 + 3, 160), P('gift', i * 5 + 2, 150));
  const BOX36 = code(disc(grid('snow'), 0, 0, 1.5, 'water'), props36.slice(0, 36));
  await apply(BOX36); await sleep(2500);
  await page.evaluate(() => __v2.resetPerf());
  await sleep(4000);
  report.perf36 = await page.evaluate(() => __v2.stats());
  await shot('C1_36件含灯串小鸟');
  await page.evaluate(() => __v2.autoWind && __v2.autoWind()); await sleep(1500);
  await page.evaluate(() => __v2.resetPerf()); await sleep(4000);
  report.perf36playing = await page.evaluate(() => __v2.stats());
  await page.evaluate(() => __v2.stopSong && __v2.stopSong()); await sleep(1500);
  report.programs = await programs();
  report.firstFramePrograms = await page.evaluate(() => __v2.firstFramePrograms);
}

report.errors = errors;
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
await browser.close();
