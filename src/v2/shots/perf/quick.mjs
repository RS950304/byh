// [perf] 快速探针：显卡、DPR、同步帧耗时、rAF 频率
//   node src/v2/shots/perf/quick.mjs [--dsf 1.5] [--extra "perf=..."] [--phone]
import { launch, open, syncFrame, pageCounters, gpuTelemetry, procCpu, opt, has, sleep } from './lib.mjs';
const phone = has('phone');
const dsf = +opt('dsf', phone ? 3 : 1.5), extra = opt('extra', '');
const { browser, page, errs } = await launch(phone ? { w: 390, h: 844, dsf, phone: true } : { dsf });
const g0 = await gpuTelemetry(4);
await open(page, `http://127.0.0.1:5210/v2.html?${extra}`);
await sleep(8000);
const info = await page.evaluate(() => { const v = window.__v2, R = v.ctx.renderer, gl = R.getContext(); const d = gl.getExtension('WEBGL_debug_renderer_info'); const s = R.getDrawingBufferSize(new v.ctx.THREE.Vector2()); return { gpu: d && gl.getParameter(d.UNMASKED_RENDERER_WEBGL), timer: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'), dpr: devicePixelRatio, pr: R.getPixelRatio(), buf: [s.x, s.y], low: v.LOW, luxe: v.luxe, hidden: document.hidden, shadowAuto: R.shadowMap.autoUpdate }; });
const f = await syncFrame(page, 20);
const c0 = await pageCounters(page), p0 = await procCpu(browser); await sleep(6000); const c1 = await pageCounters(page), p1 = await procCpu(browser);
const g1 = await gpuTelemetry(6);
const cpu = p0 && p1 ? Object.fromEntries(Object.keys(p1).map((k) => [k, +(((p1[k] - (p0[k] || 0)) / 6) * 100).toFixed(1)])) : null;
console.log(JSON.stringify({ info, frame: f, rafPerSec: +((c1.raf.n - c0.raf.n) / 6).toFixed(1), rafMsPerFrame: +((c1.raf.ms - c0.raf.ms) / Math.max(1, c1.raf.n - c0.raf.n)).toFixed(2), cpuPctOfCore: cpu, counters: c1, gpuBefore: g0, gpuRunning: g1, errs }, null, 1));
await browser.close();
