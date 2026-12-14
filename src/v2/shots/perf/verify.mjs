// [perf] 自测：歇着 / 放歌不歇 / 动态分辨率换档 / 几何释放 / 草场局部重算核对。结果写 verify.json，任何一项不过退出码 1。
//   node src/v2/shots/perf/verify.mjs [--only rest|dyn|free|brush] [--dsf 1.5]
import fs from 'node:fs';
import { launch, open, pageCounters, gpuTelemetry, syncFrame, opt, sleep } from './lib.mjs';
const only = opt('only', ''), dsf = +opt('dsf', 1.5);
const out = {}, fails = [];
const check = (name, ok, info) => { (out.checks = out.checks || []).push({ name, ok: !!ok, info }); if (!ok) fails.push(name); console.log(ok ? '  ok ' : '  FAIL', name, info != null ? JSON.stringify(info) : ''); };
const fpsOver = async (page, ms) => { const a = await pageCounters(page), t = Date.now(); await sleep(ms); const b = await pageCounters(page); return +((b.perf.frames - a.perf.frames) / ((Date.now() - t) / 1000)).toFixed(1); };
const rafOver = async (page, ms) => { const a = await pageCounters(page), t = Date.now(); await sleep(ms); const b = await pageCounters(page); return +((b.raf.n - a.raf.n) / ((Date.now() - t) / 1000)).toFixed(1); };

if (!only || only === 'rest') {
  console.log('== 歇着（rest）');
  const { browser, page, errs } = await launch({ dsf });
  await open(page, 'http://127.0.0.1:5210/v2.html');
  await sleep(4000);
  await page.mouse.move(600, 400); await sleep(300);
  check('刚动过鼠标：没在歇，60 帧', !(await pageCounters(page)).perf.resting && Math.abs((await fpsOver(page, 3000)) - 60) < 3);
  const g60 = await gpuTelemetry(6);
  await sleep(31000);                                           // 不碰 30 秒（之前已过约 10 秒开机保护）
  const c = await pageCounters(page);
  const f30 = await fpsOver(page, 4000), g30 = await gpuTelemetry(6);
  check('不碰 30 秒后：歇着，约 30 帧', c.perf.resting && f30 > 27 && f30 < 50,   // 30 帧；中间小田鼠动一下的那一两秒是 60
    { resting: c.perf.resting, fps: f30 });
  out.rest = { watt60: g60.watt, watt30: g30.watt, util60: g60.util, util30: g30.util };
  console.log('   显卡', JSON.stringify(out.rest));
  await page.mouse.move(640, 420);
  const t0 = Date.now(); let woke = -1;
  for (let i = 0; i < 40; i++) { if (!(await page.evaluate(() => window.__v2.perf.pacer.state.resting))) { woke = Date.now() - t0; break; } await sleep(10); }
  check('一动鼠标立刻回 60 帧', woke >= 0 && woke < 200 && Math.abs((await fpsOver(page, 3000)) - 60) < 3, { wokeMs: woke });
  // 放歌：全程不歇
  await page.evaluate(() => window.__v2.autoWind());
  await sleep(36000);
  const cp = await pageCounters(page), fp = await fpsOver(page, 4000);
  check('放歌 40 秒不碰：不歇，60 帧', !cp.perf.resting && cp.music === 'playing' && fp > 55 && fp < 62, { resting: cp.perf.resting, music: cp.music, fps: fp });
  await page.evaluate(() => window.__v2.stopSong());
  // 切走标签页：不画
  const other = await browser.newPage(); await other.goto('about:blank'); await other.bringToFront(); await sleep(1000);
  const rh = await rafOver(page, 4000);
  check('切到别的标签页：一帧不画', rh === 0, { rafPerSec: rh });
  await page.bringToFront(); await other.close(); await sleep(1500);
  check('切回来：60 帧', Math.abs((await fpsOver(page, 3000)) - 60) < 3);
  check('没有页面报错', errs.filter((e) => !/500|Failed to load resource/.test(e)).length === 0, errs.slice(0, 3));
  await browser.close();
}

if (!only || only === 'dyn') {
  console.log('== 动态分辨率（dyn）');
  const { browser, page, errs } = await launch({ dsf });
  await open(page, 'http://127.0.0.1:5210/v2.html');
  await sleep(18000);
  const s0 = await page.evaluate(() => window.__v2.perf.state);
  check('显卡跟得上：不降档（像素比 = 原值）', s0.step === 0 && Math.abs(s0.pixelRatio - dsf) < 1e-6 && s0.drops === 0, { step: s0.step, pr: s0.pixelRatio, gpuMs: s0.gpuMs && +s0.gpuMs.toFixed(2), hz: s0.hz });
  const f0 = await syncFrame(page, 12);
  await page.evaluate(() => { window.__v2.perf.pacer.state.fakeGpuMs = 20; });
  await sleep(6000);
  const s1 = await page.evaluate(() => window.__v2.perf.state);
  check('假装显卡慢（20 ms）：约 3–6 秒内降一档', s1.step >= 1 && s1.pixelRatio < dsf, { step: s1.step, pr: +s1.pixelRatio.toFixed(3), log: s1.log });
  // 换档那一帧不能是空的：换档后立刻取一帧，看不是全黑
  const dark = await page.evaluate(() => { const v = window.__v2, gl = v.ctx.renderer.getContext(); v.composer.render(1 / 60); const px = new Uint8Array(4 * 64); gl.readPixels(gl.drawingBufferWidth / 2 - 4, gl.drawingBufferHeight / 2 - 4, 8, 8, gl.RGBA, gl.UNSIGNED_BYTE, px); let s = 0; for (let i = 0; i < px.length; i += 4) s += px[i] + px[i + 1] + px[i + 2]; return s; });
  check('换档后画面在（不是黑的）', dark > 0, { sum: dark });
  for (let i = 0; i < 20; i++) { await page.mouse.move(400 + i * 3, 300); await sleep(1000); }
  const s2 = await page.evaluate(() => window.__v2.perf.state);
  check('一直慢：一档一档降到最低 0.6 为止', s2.step === 3 && Math.abs(s2.scale - 0.6) < 1e-6, { step: s2.step, scale: s2.scale });
  const f2 = await syncFrame(page, 12);
  await page.evaluate(() => { const st = window.__v2.perf.pacer.state; st.fakeGpuMs = 3; st.upWait = 3000; });
  for (let i = 0; i < 26; i++) { await page.mouse.move(500 + i * 3, 300); await sleep(1000); }   // 一直有人在动（歇着时不判升降档）
  const s3 = await page.evaluate(() => window.__v2.perf.state);
  check('缓过来（3 ms）：升回原分辨率', s3.step === 0 && Math.abs(s3.pixelRatio - dsf) < 1e-6, { step: s3.step, pr: s3.pixelRatio, log: s3.log.slice(-4) });
  out.dyn = { gpuMsFull: f0.gpuMs, gpuMsLowest: f2.gpuMs };
  console.log('   整帧 GPU：原分辨率', f0.gpuMs, 'ms → 最低档', f2.gpuMs, 'ms');
  check('没有页面报错', errs.filter((e) => !/500|Failed to load resource/.test(e)).length === 0, errs.slice(0, 3));
  await browser.close();
}

if (!only || only === 'free') {
  console.log('== 几何释放（free）');
  for (const q of ['perf=off', '']) {
    const { browser, page, errs } = await launch({ dsf: 1 });
    await open(page, 'http://127.0.0.1:5210/v2.html?' + q);
    await sleep(5000);
    const g0 = (await pageCounters(page)).geo;
    // 改一笔 → 撤销，来回 12 次；示范 / 清空各 2 次；随机盒 3 个
    for (let i = 0; i < 12; i++) {
      await page.evaluate(() => { const v = window.__v2; v.selectTool('snow'); });
      await page.mouse.move(600 + i * 6, 430); await page.mouse.down(); for (let s = 0; s < 6; s++) { await page.mouse.move(600 + i * 6 + s * 10, 430 + s * 3); await sleep(25); } await page.mouse.up();
      await sleep(250);
      await page.evaluate(() => { const b = document.querySelector('#ui [data-act="undo"]'); if (b) b.click(); });
      await sleep(250);
    }
    const g1 = (await pageCounters(page)).geo;
    await page.evaluate(async () => { const v = window.__v2; for (const k of v.RANDOM_KINDS.slice(0, 3)) { v.paintRandom(k, 5); await new Promise((r) => setTimeout(r, 600)); } v.clear(); await new Promise((r) => setTimeout(r, 400)); await v.paintDemo(false); });
    await sleep(2500);
    const c2 = await pageCounters(page);
    // 画面照常：取一帧，立件都在
    const okDraw = await page.evaluate(() => { const v = window.__v2; v.composer.render(1 / 60); return { props: v.props.length, glErr: v.ctx.renderer.getContext().getError() }; });
    console.log(`   ${q || '(默认)'}：几何 ${g0} → 撤销 12 次后 ${g1} → 再换 3 个随机盒 + 清空 + 示范后 ${c2.geo}；立件 ${okDraw.props}，GL 错误 ${okDraw.glErr}`);
    (out.free = out.free || {})[q || 'default'] = { g0, g1, g2: c2.geo };
    if (!q) { check('撤销 12 次：几何数不涨（±8）', Math.abs(g1 - g0) <= 8, { g0, g1 }); check('换盒 / 清空 / 示范之后回到原来的量级', c2.geo <= g0 + 40, { g0, g2: c2.geo }); check('无 GL 错误、无页面报错', okDraw.glErr === 0 && errs.filter((e) => !/500|Failed to load resource/.test(e)).length === 0, errs.slice(0, 3)); }
    await browser.close();
  }
}

if (!only || only === 'brush') {
  console.log('== 草场局部重算核对（brush）');
  const { browser, page, errs } = await launch({ dsf: 1 });
  await open(page, 'http://127.0.0.1:5210/v2.html');
  await sleep(5000);
  await page.evaluate(() => { const G = window.__v2.perf.GrowField; G.verify = true; G.stats.local = G.stats.full = 0; });
  const strokes = async (tools, n = 40) => { for (const t of tools) { await page.evaluate((t) => { window.__v2.selectTool(t); window.__v2.setSize(0.5 + Math.random() * 0.9); }, t); const x = 520 + Math.random() * 240, y = 380 + Math.random() * 120; await page.mouse.move(x, y); await page.mouse.down(); for (let s = 0; s < n; s++) { await page.mouse.move(x + Math.sin(s / 7) * 150 + s, y + Math.cos(s / 5) * 70); await sleep(22); } await page.mouse.up(); await sleep(300); } };
  await strokes(['grass', 'snow', 'water', 'flower', 'path', 'raise', 'dig', 'erase', 'snow', 'grass', 'water', 'flower']);
  for (let i = 0; i < 4; i++) { await page.evaluate(() => { const b = document.querySelector('#ui [data-act="undo"]'); if (b) b.click(); }); await sleep(400); }
  // 摆灯 / 雪人（修饰层、融雪 / 结冰的派生层都会动）再刷
  await page.evaluate(() => window.__v2.selectTool('lamp')); for (const [x, y] of [[560, 420], [700, 470], [640, 380]]) { await page.mouse.click(x, y); await sleep(1500); }
  await page.evaluate(() => window.__v2.selectTool('snowman')); for (const [x, y] of [[600, 460], [720, 400]]) { await page.mouse.click(x, y); await sleep(1500); }
  await strokes(['snow', 'water', 'grass', 'erase', 'raise', 'flower', 'path', 'dig']);
  await sleep(3000);
  const V = await page.evaluate(() => { const G = window.__v2.perf.GrowField; return { ...G.verifyStats, ...G.stats }; });
  out.brush = V;
  check('局部重算真的在走（次数 > 100）', V.local > 100, { local: V.local, full: V.full });
  check('每次局部重算后整格再算一遍：0 处不同', V.checks > 100 && V.bad === 0, { checks: V.checks, bad: V.bad, last: V.last });
  check('没有页面报错', errs.filter((e) => !/500|Failed to load resource/.test(e)).length === 0, errs.slice(0, 3));
  await browser.close();
}
out.fails = fails;
fs.writeFileSync(`src/v2/shots/perf/verify${only ? '_' + only : ''}.json`, JSON.stringify(out, null, 1));
console.log(fails.length ? `不过：${fails.join('；')}` : '全部通过');
process.exit(fails.length ? 1 : 0);
