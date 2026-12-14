// [perf] 主线程 CPU 采样：停着 / 刷地 / 放歌 各一段，按函数自耗时排行
//   node src/v2/shots/perf/cpuprof.mjs [--dsf 1.5] [--extra ""] [--only idle|brush|play] [--out cpuprof.json]
import fs from 'node:fs';
import { launch, open, opt, sleep, pageCounters } from './lib.mjs';
const dsf = +opt('dsf', 1.5), extra = opt('extra', ''), only = opt('only', '');
const { browser, page, cdp, errs } = await launch({ dsf });
await open(page, `http://127.0.0.1:5210/v2.html?${extra}`);
await sleep(9000);
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
async function prof(name, during) {
  const c0 = await pageCounters(page), t0 = Date.now();
  await cdp.send('Profiler.start');
  await during();
  const { profile } = await cdp.send('Profiler.stop');
  const c1 = await pageCounters(page), sec = (Date.now() - t0) / 1000;
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map(), dts = profile.timeDeltas; let total = 0;
  profile.samples.forEach((id, i) => { const n = byId.get(id), d = dts[i] / 1000; total += d; const f = n.callFrame; const key = `${f.functionName || '(anon)'} ${f.url.replace(/^.*\/(src|lab|node_modules)\//, '$1/').replace(/\?.*$/, '')}:${f.lineNumber + 1}`; self.set(key, (self.get(key) || 0) + d); });
  // 自顶向下：每个节点的总时间（含子），按文件归并
  const parent = new Map(); for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const selfById = new Map(); profile.samples.forEach((id, i) => selfById.set(id, (selfById.get(id) || 0) + dts[i] / 1000));
  const incl = new Map();
  for (const [id, ms] of selfById) { const seen = new Set(); for (let p = id; p != null; p = parent.get(p)) { const f = byId.get(p).callFrame; const key = `${f.functionName || '(anon)'} ${f.url.replace(/^.*\/(src|lab|node_modules)\//, '$1/').replace(/\?.*$/, '')}:${f.lineNumber + 1}`; if (seen.has(key)) continue; seen.add(key); incl.set(key, (incl.get(key) || 0) + ms); } }
  const frames = c1.raf.n - c0.raf.n;
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ fn: k, ms: +v.toFixed(0), perFrame: +(v / frames).toFixed(3) }));
  const idle = (self.get('(idle) :1') || 0) + (self.get('(program) :1') || 0);
  const r = { name, sec: +sec.toFixed(1), frames, fps: +(frames / sec).toFixed(1), rafMsPerFrame: +((c1.raf.ms - c0.raf.ms) / frames).toFixed(2), busyPct: +(((total - (self.get('(idle) :1') || 0)) / total) * 100).toFixed(1), self: top(self, 28), incl: top(incl, 45) };
  console.log(`\n== ${name}: ${r.fps} fps, rAF ${r.rafMsPerFrame} ms/帧, 主线程忙 ${r.busyPct}%`);
  console.log(' 自耗时：'); for (const x of r.self.slice(0, 22)) console.log(`  ${String(x.perFrame).padStart(7)} ms/帧  ${x.fn}`);
  console.log(' 含子调用：'); for (const x of r.incl.slice(0, 36)) console.log(`  ${String(x.perFrame).padStart(7)} ms/帧  ${x.fn}`);
  return r;
}
const out = {};
if (!only || only === 'idle') out.idle = await prof('idle', () => sleep(6000));
if (!only || only === 'brush') out.brush = await prof('brush', async () => {
  for (const t of ['grass', 'snow', 'water', 'raise']) {
    await page.evaluate((t) => { window.__v2.selectTool(t); window.__v2.setSize(1.0); }, t);
    const a = { x: 860, y: 560 }; await page.mouse.move(a.x, a.y); await page.mouse.down();
    for (let s = 0; s < 60; s++) { await page.mouse.move(a.x + Math.sin(s / 9) * 160 + s * 1.5, a.y + Math.cos(s / 7) * 60); await sleep(40); }
    await page.mouse.up();
  }
  await page.evaluate(() => window.__v2.selectTool('look'));
});
if (!only || only === 'hover') out.hover = await prof('hover-brush', async () => {
  await page.evaluate(() => { window.__v2.selectTool('grass'); });
  for (let s = 0; s < 150; s++) { await page.mouse.move(860 + Math.sin(s / 9) * 160, 560 + Math.cos(s / 7) * 60); await sleep(40); }
  await page.evaluate(() => window.__v2.selectTool('look'));
});
if (!only || only === 'play') { await page.evaluate(() => window.__v2.autoWind()); await sleep(5000); out.play = await prof('play', () => sleep(8000)); }
fs.writeFileSync(opt('out', 'src/v2/shots/perf/cpuprof.json'), JSON.stringify({ out, errs }, null, 1));
await browser.close();
