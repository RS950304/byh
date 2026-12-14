// fx 截图与实测：node src/v2/fx/tools/shoot.mjs [输出目录=src/v2/shots/m2-C1] [--only N1,N2] [--covers] [--phases] [--perf]
//   --covers：封面级（融雪、结冰）各 2 张真渲染，1920×1080，示范盒，默认机位：首演进行中一帧 + 常驻一帧
//   --phases：每条反应的 首演中 / 常驻 / 过线 / 退回中，差一点各一张（半尺寸，拼接审阅用）
//   --perf：绘制调用（fx 开 / 关）、帧率、fx.update CPU 耗时
// 截图走 __v2.grab()：当场渲染一帧取像（不含页面工具栏），所以和演出进度严格对上。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const out = args.find((a) => !a.startsWith('--')) || 'src/v2/shots/m2-C1';
const flag = (f) => args.includes(f);
const only = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const all = !flag('--covers') && !flag('--phases') && !flag('--perf');
fs.mkdirSync(out, { recursive: true });
const W = 1920, H = 1080;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`], protocolTimeout: 600000 });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const errs = [];
page.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 300)); });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/src/v2/fx/test.html?capture=1', { waitUntil: 'load' });
await page.waitForFunction('window.__fxTest && window.__fxTest.ready', { timeout: 120000, polling: 300 });
await page.evaluate(() => { __fxTest.unlock(); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(1500);
const report = { when: new Date().toISOString(), modules: await page.evaluate(() => __fxTest.V.modules) };

async function grab(name, scale = 1) {
  const url = await page.evaluate(() => __fxTest.V.grab(0.93));
  const buf = Buffer.from(url.split(',')[1], 'base64');
  const f = path.join(out, name + '.jpg');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, buf);
  return f;
}
/** 等首演进度到 u（按渲染帧轮询） */
const waitProgress = (u, key = null) => page.evaluate((u, key) => new Promise((res) => {
  const t0 = performance.now();
  const f = () => { const p = __fxTest.fx.progress(); if ((p && p.u >= u && (!key || p.key === key)) || performance.now() - t0 > 8000) res(p); else requestAnimationFrame(f); };
  f();
}), u, key);
const waitIdle = () => page.evaluate(() => new Promise((res) => { const t0 = performance.now(); const f = () => { const s = __fxTest.fx.stats(); if ((!s.playing && !s.queue && !s.retreats) || performance.now() - t0 > 10000) res(s); else requestAnimationFrame(f); }; f(); }));
// 封面摆位：融雪 = bestSpot 选出的前景雪地中间（拍 5、半径档 166，整圈化开）；
// 结冰 = 雪人站在示范盒左后那条窄溪上（屏幕 (650, 450) 处取点 → 拍 14、半径档 166）：冻成横跨溪面的一段冰，下游的水照流，看得出停在冰边
const COVER_SPOT = { N1: { step: 5, rq: 166 }, N2: { step: 14, rq: 166 } };   // N1 由 bestSpot 选出后固定（像素差排序有渲染噪声，每次可能换位）
async function setup(rid, { firstFound = true, best = false } = {}) {
  await page.evaluate(async (ff) => { await __fxTest.fresh(); if (ff) __fxTest.fx.resetSeen(); }, firstFound);
  await sleep(900);
  const spot = best ? (COVER_SPOT[rid] || (await page.evaluate((rid) => __fxTest.bestSpot(rid, 6), rid))[0]) : null;
  if (best) await sleep(500);
  return page.evaluate((rid, spot) => __fxTest.stage(rid, { spot }), rid, spot);
}

// —— 封面：两套。a = 默认机位（?fxfocus=0）；b = 首演对焦（第一次发现时镜头推近起因，演完退回）——
// 摆法（主）：补示范盒里 G 埋的「差一点」——那件沿圈挪 2 拍；（次，--n2creek）结冰另出 COVER_SPOT 的窄溪版。
async function coverSet(tag, focus, rids = [['N1', '融雪', 0.5], ['N2', '结冰', 0.55]], spotFirst = false) {
  await page.goto(`http://127.0.0.1:5210/src/v2/fx/test.html?capture=1${focus ? '' : '&fxfocus=0'}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__fxTest && window.__fxTest.ready', { timeout: 120000, polling: 300 });
  await page.evaluate(() => { __fxTest.unlock(); });
  await sleep(1200);
  const out = {};
  for (const [rid, name, mid] of rids) {
    await page.evaluate(async () => { await __fxTest.fresh(); __fxTest.fx.resetSeen(); });
    await sleep(1000);
    // 主：照 G 的上手设计，把差一点那件沿圈挪 2 拍（示范盒定稿：灯 2 拍化 37 格、雪人 2 拍冻 25 格）；挪不成再按距离补
    let s = spotFirst ? null : await page.evaluate((rid) => __fxTest.closeByBeats(rid, 2), rid);
    let how = 'closeByBeats(2)';
    if (!s && !spotFirst) { s = await page.evaluate((rid) => __fxTest.closeNear(rid, rid === 'N1' ? 12 : 10), rid); how = 'closeNear'; }
    if (!s) { how = 'COVER_SPOT'; s = await page.evaluate((rid, spot) => __fxTest.stage(rid, { spot }), rid, COVER_SPOT[rid]); }
    const p = await waitProgress(mid, `${rid}:${s.id}`);
    const f1 = await grab(`cover_${tag}_${rid}_${name}_1首演`);
    const pend = await waitProgress(0.97, `${rid}:${s.id}`);
    await waitIdle(); await sleep(focus ? 300 : 2200);
    if (focus) {   // 常驻帧也在对焦机位上看（演完镜头本来会退回；这里为了并排比较再推一次，报告里注明）
      await page.evaluate((id) => { const T = __fxTest, q = T.V.props.find((x) => x.id === id); T.V.ctx.cameraFocus.focus({ x: q.x, y: T.V.terrain.height(q.x, q.z) + 0.4, z: q.z }, 0.3, 0.01); }, s.id);
      await sleep(1600);
    }
    const f2 = await grab(`cover_${tag}_${rid}_${name}_2常驻`);
    if (focus) await page.evaluate(() => __fxTest.V.ctx.cameraFocus.release(0.01));
    out[rid] = { how, spot: s, midProgress: p, files: [f1, f2] };
  }
  return out;
}
if (all || flag('--covers')) {
  report.covers = { a_默认机位: await coverSet('a默认机位', false), b_首演对焦: await coverSet('b首演对焦', true) };
  // --n2creek：结冰另出一版「雪人站在窄溪上」（COVER_SPOT），在示范盒的差一点冻得不够显眼时给用户比较
  if (flag('--n2creek')) {
    const creek = [['N2', '结冰溪边', 0.55]];
    report.covers.a_默认机位_溪边 = await coverSet('a默认机位', false, creek, true);
    report.covers.b_首演对焦_溪边 = await coverSet('b首演对焦', true, creek, true);
  }
}

// 各段、实测都在默认机位（不对焦）下拍
if (report.covers && (all || flag('--phases') || flag('--perf'))) {
  await page.goto('http://127.0.0.1:5210/src/v2/fx/test.html?capture=1&fxfocus=0', { waitUntil: 'load' });
  await page.waitForFunction('window.__fxTest && window.__fxTest.ready', { timeout: 120000, polling: 300 });
  await page.evaluate(() => { __fxTest.unlock(); }); await sleep(1200);
}
// —— 各段 ——
if (all || flag('--phases')) {
  report.phases = {};
  const rids = only.length ? only : ['N1', 'N2', 'N3', 'N4', 'N6', 'N12', 'N17', 'N18'];
  for (const rid of rids) {
    const s = await setup(rid);
    if (!s) { report.phases[rid] = 'no spot'; continue; }
    await waitProgress(0.5, `${rid}:${s.id}`);
    await grab(`phases/${rid}_1首演中`);
    await waitIdle(); await sleep(1500);
    await grab(`phases/${rid}_2常驻`);
    await page.evaluate((id) => __fxTest.cross(id), s.id);
    await sleep(230);
    await grab(`phases/${rid}_3过线`);
    await sleep(1500);
    await page.evaluate((id) => __fxTest.remove(id), s.id);
    await sleep(220);
    await grab(`phases/${rid}_4退回中`);
    report.phases[rid] = s;
  }
  for (const k of only.length ? [] : ['N1:far', 'N2:far', 'N2:blocked', 'N3:far', 'N4:blocked']) {
    await page.evaluate(async () => { await __fxTest.fresh(); });
    await sleep(600);
    const s = await page.evaluate((k) => __fxTest.stage(k), k);
    if (!s) { report.phases[k] = 'no spot'; continue; }
    await sleep(k.includes('blocked') ? 1500 : 1800);
    await grab(`phases/near_${k.replace(':', '_')}`);
    report.phases[k] = s;
  }
}

// —— 实测 ——
if (all || flag('--perf')) {
  const perf = {};
  await page.evaluate(async () => { await __fxTest.fresh(); });
  await sleep(1500);
  await page.evaluate(() => { __fxTest.fx.cost(true); __fxTest.V.resetPerf(); });
  await sleep(3000);
  perf.demoResident = await page.evaluate(() => ({ ...__fxTest.calls(), cost: __fxTest.fx.cost(true) }));
  // 最忙：同时常驻 8 条 + 一条在首演 + 过线
  const ids = await page.evaluate(() => { const o = []; for (const r of ['N1', 'N2', 'N3', 'N4', 'N6', 'N12', 'N17', 'N18']) { const s = __fxTest.stage(r); if (s) o.push(s.id); } return o; });
  await waitIdle(); await sleep(800);
  await page.evaluate(() => { __fxTest.fx.cost(true); __fxTest.V.resetPerf(); });
  await sleep(3000);
  perf.allResident = await page.evaluate(() => ({ ...__fxTest.calls(), cost: __fxTest.fx.cost(true) }));
  await page.evaluate((ids) => { for (const id of ids) __fxTest.cross(id); }, ids);
  await sleep(120);
  perf.allCrossing = await page.evaluate(() => __fxTest.calls());
  await page.evaluate((ids) => { for (const id of ids) __fxTest.removeProp(id); __fxTest.commit('edit'); }, ids);
  await sleep(150);
  perf.allRetreating = await page.evaluate(() => ({ ...__fxTest.calls(), cost: __fxTest.fx.cost() }));
  await grab('perf_退回中');
  report.perf = perf;
}
report.errors = errs.slice(0, 30);
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1).slice(0, 6000));
await browser.close();
