// C2 封面图 / 自测截图：打开测试页，按脚本摆场景、推进固定步长的时间、截图；同时量帧耗和绘制调用。
//   node src/v2/fx/wonder/shoot.mjs [输出目录=src/v2/shots/m2-C2] [只拍某几张，逗号分隔] [--w 1920 --h 1080] [--perf]
// 需要 dev 服务在 127.0.0.1:5210。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const out = args[0] && !args[0].startsWith('--') ? args[0] : 'src/v2/shots/m2-C2';
const only = args[1] && !args[1].startsWith('--') && args[1] !== 'all' ? new Set(args[1].split(',')) : null;
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const W = +opt('w', 1920), H = +opt('h', 1080);
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// —— 镜头脚本：每张 = 场景 + 步 + 动作 ——
//   do: [['load', 场景, 步, cause], ['next'], ['advance', 秒], ['lap', k], ['answer'], ['emitProp', id], ['frame', {target, az, pol, dist}], ['seen']]
const SHOTS = {
  // 点亮：灯放下后的首演（光源一闪、波前、灯串自下而上），再到接力那一棵
  '点亮_1_首演中': [['load', 'lit', 0], ['next'], ['until', 'N5:1'], ['advance', 1.2]],
  '点亮_1b_接力': [['load', 'lit', 0], ['next'], ['until', 'N5:2'], ['advance', 0.95]],
  '点亮_2_常驻接力': [['load', 'lit', 2, 'open'], ['advance', 1.5], ['frame', { target: [1.9, 1.8, 2.2], az: 1.15, pol: 1.2, dist: 16 }]],
  // 拆礼物：过线那一下（盖子后沿掀开、金粉、蹦出物在空中），以及拆开后
  '拆礼物_1_掀盖金粉': [['load', 'gift', 0], ['emitProp', 2], ['advance', 0.62]],
  '拆礼物_2_拆开后': [['load', 'gift', 0], ['emitProp', 2], ['emitProp', 4], ['emitProp', 6], ['advance', 2.6], ['frame', { target: [1.6, 0.45, 2.1], az: 0.95, pol: 1.22, dist: 9 }]],
  // 节日树：灯路揭晓到一半（逐层往上）、星路揭晓中（冷转暖）、第 3 圈高潮
  '节日树_1_灯路揭晓中': [['load', 'festLamp', 0], ['next'], ['until', 'festive:p1'], ['advance', 0.95]],
  '节日树_2_星路冷转暖': [['load', 'festStar', 0], ['next'], ['until', 'festive:p1'], ['advance', 1.85]],
  '节日树_3_第3圈高潮': [['load', 'festLamp', 1, 'open'], ['lap', 2], ['advance', 1.2], ['answer'], ['advance', 0.3], ['answer'], ['advance', 0.3], ['answer'], ['advance', 0.25], ['answer'], ['advance', 0.12]],
  '节日树_4_雪松': [['load', 'festCedar', 1, 'open'], ['lap', 1], ['advance', 1.5]],
  // 极光：第 3 圈（top，铺满罩顶约 1/3，答音时下沿一亮、对侧玻璃回光）
  '极光_1_揭晓中': [['load', 'aurora', 0], ['next'], ['until', 'aurora:c644'], ['advance', 1.2]],
  '极光_2_第3圈': [['load', 'aurora', 1, 'open'], ['lap', 2], ['advance', 2.5], ['answer'], ['advance', 0.18]],
  '极光_3_第1圈': [['load', 'aurora', 1, 'open'], ['lap', 0], ['advance', 2.5]],
};

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', `--window-size=${W},${H}`],
  protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('error ' + m.text().slice(0, 300)); });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto(`http://127.0.0.1:5210/src/v2/fx/wonder/test.html?capture=1`, { waitUntil: 'load' });
await page.waitForFunction('window.__c2 && window.__c2.ready', { timeout: 120000 });
await page.addStyleTag({ content: '#hint,#toast,#ui,#c2{display:none!important}' });
const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

const report = { size: [W, H], shots: {} };
for (const [name, steps] of Object.entries(SHOTS)) {
  if (only && !only.has(name)) continue;
  await page.evaluate(() => window.__c2.setManual(true));
  for (const [op, ...a] of steps) {
    if (op === 'load') { await page.evaluate((s, k, c) => { window.__c2.setManual(false); window.__c2.stop(); window.__c2.loadScene(s, k, c || 'open', true); }, a[0], a[1], a[2]); await frames(30); await page.evaluate(() => window.__c2.setManual(true)); await page.evaluate(() => window.__c2.advance(2.0)); }
    else if (op === 'next') await page.evaluate(() => window.__c2.next());
    else if (op === 'advance') await page.evaluate((s) => window.__c2.advance(s), a[0]);
    else if (op === 'until') console.log('  until', a[0], await page.evaluate((k, ph) => window.__c2.advanceUntil(k, ph || 'playing'), a[0], a[1]), 's');
    else if (op === 'lap') await page.evaluate((k) => window.__c2.setLap(k), a[0]);
    else if (op === 'answer') await page.evaluate(() => window.__c2.answer());
    else if (op === 'emitProp') await page.evaluate((id) => window.__c2.emitProp(id), a[0]);
    else if (op === 'frame') await page.evaluate((s) => window.__c2.frame(s), a[0]);
    else if (op === 'seen') await page.evaluate(() => window.__c2.fx && window.__c2.fx.resetSeen && window.__c2.fx.resetSeen());
  }
  await frames(4);
  await page.screenshot({ path: path.join(out, `${name}.jpg`), type: 'jpeg', quality: 92 });
  report.shots[name] = await page.evaluate(() => { const s = window.__c2.stats(); return { c2: s.wonders, calls: s.page.calls }; });
  console.log(name, JSON.stringify(report.shots[name].c2), 'calls', report.shots[name].calls);
}

// —— 帧耗：最重的两种情形，C2 开 / 关交替各量 3 次（无头 Chrome 的帧率有噪声，看差值）——
if (args.includes('--perf')) {
  const fpsOver = (ms) => page.evaluate((ms) => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(n * 1000 / (performance.now() - t0)); }; requestAnimationFrame(f); }), ms);
  const setOn = (on) => page.evaluate((on) => { window.__c2.wonders.W.sprites.mesh.parent.visible = on; }, on);
  report.perf = {};
  for (const [tag, sc, lap] of [['极光+第3圈', 'aurora', 2], ['节日树+第3圈', 'festLamp', 2], ['点亮接力', 'lit', 0]]) {
    await page.evaluate((sc, lap) => { window.__c2.setManual(false); window.__c2.loadScene(sc, 99, 'open', true); window.__c2.setLap(lap); }, sc, lap);
    await sleep(1500);
    const on = [], off = [];
    for (let k = 0; k < 3; k++) { await setOn(true); await sleep(200); on.push(await fpsOver(2000)); await setOn(false); await sleep(200); off.push(await fpsOver(2000)); }
    await setOn(true);
    const st = await page.evaluate(() => window.__c2.stats());
    const cpu = await page.evaluate(() => { const w = window.__c2.wonders; const t0 = performance.now(); for (let i = 0; i < 200; i++) w.update(1 / 60, window.__c2.clock.now, 0); return +((performance.now() - t0) / 200).toFixed(3); });
    const avg = (a) => +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1);
    report.perf[tag] = { fpsOn: avg(on), fpsOff: avg(off), msPerFrameOn: +(1000 / avg(on)).toFixed(2), msPerFrameOff: +(1000 / avg(off)).toFixed(2), totalCalls: st.page.calls, c2calls: st.wonders.calls, sprites: st.wonders.sprites, groundQuads: st.wonders.quads, c2UpdateMs: cpu };
    console.log('perf', tag, JSON.stringify(report.perf[tag]));
  }
}
report.errors = errs;
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
console.log('errors:', errs.length ? errs.slice(0, 8).join('\n') : 0);
await browser.close();
