// [perf] 长时间玩一遍（刷、摆、挪、整首拧、换款、人格卡、撤销、示范 / 清空），定时取样看有没有随时间涨的东西。
//   node src/v2/shots/perf/soak.mjs [--mins 16] [--dsf 1.5] [--extra "perf=off"] [--phone] [--out soak.json]
import fs from 'node:fs';
import { launch, open, syncFrame, pageCounters, cdpMetrics, gpuTelemetry, procCpu, opt, has, sleep } from './lib.mjs';
const phone = has('phone');
const MINS = +opt('mins', 16), dsf = +opt('dsf', phone ? 3 : 1.5), extra = opt('extra', ''), OUT = opt('out', 'src/v2/shots/perf/soak.json');
const { browser, page, cdp, errs } = await launch(phone ? { w: 390, h: 844, dsf, phone: true } : { dsf });
const gpu0 = await gpuTelemetry(4);
await open(page, `http://127.0.0.1:5210/v2.html?${extra}`);
const T0 = Date.now();
const ev = (fn, a) => page.evaluate(fn, a);
const samples = [], log = [];
let lastCpu = null, lastM = null, lastC = null, lastT = 0;
async function sample(phase) {
  const g = await gpuTelemetry(3, 400);                       // 先取显卡（这一刻页面在自己跑，没有被探针打断）
  const c = await pageCounters(page), pc = await procCpu(browser), t = Date.now();
  await ev(() => { if (window.gc) window.gc(); });
  const m = await cdpMetrics(cdp);
  const f = await syncFrame(page, 8);
  const s = { t: Math.round((t - T0) / 1000), phase, gpuMs: f.gpuMs, wallMs: f.wallMs, submitMs: f.submitMs, util: g.util, watt: g.watt, vram: g.memMB, temp: g.temp, heapMB: m.heapMB, nodes: m.nodes, listeners: m.listeners, geo: c.geo, tex: c.tex, prog: c.prog, calls: c.calls, tris: c.tris, objs: c.objs, props: c.props, audioLive: c.audio.live, audioActive: c.audio.active, audioCreated: c.audio.created, offline: c.audio.offline, canvases: c.canvases, readbacks: c.readbacks, intervals: c.intervals, music: c.music, eventLog: c.eventLog, fx: c.fx && { items: c.fx.items, particles: c.fx.particles }, wonders: c.wonders && c.wonders.calls, perf: c.perf };
  if (lastC) {
    const dt = (t - lastT) / 1000, dn = c.raf.n - lastC.raf.n;
    s.fps = +(dn / dt).toFixed(1); s.rafMs = +((c.raf.ms - lastC.raf.ms) / Math.max(1, dn)).toFixed(2); s.rafMax = c.raf.max;
    s.mainPct = +(((m.task - lastM.task) / (m.ts - lastM.ts)) * 100).toFixed(1); s.scriptPct = +(((m.script - lastM.script) / (m.ts - lastM.ts)) * 100).toFixed(1);
    if (pc && lastCpu) { s.rendererCpu = +(((pc.renderer - lastCpu.renderer) / dt) * 100).toFixed(1); s.gpuProcCpu = +(((pc.GPU - lastCpu.GPU) / dt) * 100).toFixed(1); }
  }
  await ev(() => { window.__perf.raf.max = 0; });
  lastC = await pageCounters(page); lastM = await cdpMetrics(cdp); lastCpu = await procCpu(browser); lastT = Date.now();
  s.liveByType = c.audio.liveByType;
  samples.push(s);
  console.log(`${String(s.t).padStart(4)}s ${phase.padEnd(12)} gpu ${s.gpuMs} ms  fps ${s.fps ?? '-'}  raf ${s.rafMs ?? '-'} ms  util ${s.util}% ${s.watt} W  heap ${s.heapMB}  geo ${s.geo} tex ${s.tex} prog ${s.prog} calls ${s.calls} tris ${s.tris}  objs ${s.objs} props ${s.props}  audio live ${s.audioLive} act ${s.audioActive}  dom ${s.nodes} lis ${s.listeners}`);
  fs.writeFileSync(OUT, JSON.stringify({ url: page.url(), dsf, phone, gpu0, samples, log, errs }, null, 1));
  return s;
}
const freeGround = () => ev(() => { const v = window.__v2, out = []; for (let y = 0.3; y < 0.72; y += 0.06) for (let x = 0.3; x < 0.7; x += 0.05) { const h = v.hitTest(x * innerWidth, y * innerHeight); if (h.ground && h.prop == null && !h.key) out.push({ x: x * innerWidth, y: y * innerHeight }); } return out; });
const pickRnd = (a) => a[Math.floor(Math.random() * a.length)];
const down = async (x, y) => { if (phone) { await page.touchscreen.touchStart(x, y); } else { await page.mouse.move(x, y); await page.mouse.down(); } };
const moveTo = async (x, y) => { if (phone) await page.touchscreen.touchMove(x, y); else await page.mouse.move(x, y); };
const up = async () => { if (phone) await page.touchscreen.touchEnd(); else await page.mouse.up(); };
const click = async (x, y) => { if (phone) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); };

async function brush(tool, sec = 4) {
  await ev((t) => { window.__v2.selectTool(t); window.__v2.setSize(0.6 + Math.random() * 0.8); }, tool);
  const g = await freeGround(); if (!g.length) return;
  const a = pickRnd(g); await down(a.x, a.y);
  const n = Math.round(sec * 1000 / 40);
  for (let s = 0; s < n; s++) { await moveTo(a.x + Math.sin(s / 9) * 160 + s * 1.5, a.y + Math.cos(s / 7) * 60); await sleep(40); }
  await up();
}
async function place(n) {
  const kinds = await ev(() => window.__v2.modules.pickable);
  let ok = 0;
  for (let i = 0; i < n; i++) {
    const before = await ev(() => window.__v2.props.length);
    await ev((k) => window.__v2.selectTool(k), pickRnd(kinds));
    const g = await freeGround(); if (!g.length) break;
    const a = pickRnd(g); await moveTo(a.x, a.y); await sleep(120); await click(a.x, a.y); await sleep(450);
    if (await ev(() => window.__v2.props.length) > before) ok++;
  }
  await ev(() => window.__v2.selectTool('look'));
  return ok;
}
async function moveProps(n) {
  let moved = 0;
  for (let i = 0; i < n; i++) {
    const p = await ev(() => { const v = window.__v2, L = v.props.filter((q) => !q.dying); if (!L.length) return null; const q = L[Math.floor(Math.random() * L.length)]; v.selectTool(q.type); return { id: q.id, x: q.x, z: q.z, ...v.propScreen(q.id) }; });
    if (!p) break;
    const g = await freeGround(); if (!g.length) break; const b = pickRnd(g);
    await down(p.x, p.y); for (let s = 1; s <= 12; s++) { await moveTo(p.x + (b.x - p.x) * s / 12, p.y + (b.y - p.y) * s / 12); await sleep(35); } await up(); await sleep(300);
    const q = await ev((id) => { const q = window.__v2.props.find((x) => x.id === id); return q ? { x: q.x, z: q.z } : null; }, p.id);
    if (q && (Math.abs(q.x - p.x) + Math.abs(q.z - p.z) > 0.05)) moved++;
  }
  await ev(() => window.__v2.selectTool('look'));
  return moved;
}
async function playFull(maxSec = 200) {
  await ev(() => window.__v2.autoWind());
  const t0 = Date.now(); let k = 0;
  await sleep(4000);
  while (Date.now() - t0 < maxSec * 1000) {
    const st = await ev(() => ({ a: window.__v2.appState, m: window.__v2.music && window.__v2.music.state }));
    if (st.a === 'make' && st.m !== 'playing' && st.m !== 'winding') break;
    await sample('play' + (k++ ? '' : '-start'));
    await sleep(9000);
  }
  const sec = Math.round((Date.now() - t0) / 1000);
  if (await ev(() => window.__v2.appState !== 'make')) await ev(() => window.__v2.stopSong());
  return sec;
}
const act = (a) => ev((a) => { const b = document.querySelector(`#ui [data-act="${a}"]`); if (b) b.click(); return !!b; }, a);

await sleep(6000);
await sample('idle-0');
await sleep(15000);
await sample('idle');
let cycle = 0;
while ((Date.now() - T0) / 60000 < MINS) {
  cycle++;
  const L = { cycle, at: Math.round((Date.now() - T0) / 1000) };
  await ev(() => { const v = window.__v2; if (v.howto && v.howto.isOpen) v.howto.close(); if (v.persona && v.persona.closeCard) v.persona.closeCard(); v.resetView && v.resetView(); });
  await sleep(800);
  const code0 = await ev(() => window.__v2.encode());
  for (const t of ['grass', 'snow', 'water', 'flower', 'raise', 'path', 'dig', 'erase']) await brush(t, 3);
  L.brushed = (await ev(() => window.__v2.encode())) !== code0;
  await sample('brush');
  const np = await ev(() => window.__v2.props.length);
  L.placed = np < 30 ? await place(Math.min(8, 30 - np)) : 0;
  L.moved = await moveProps(4);
  await sample('place');
  for (let i = 0; i < 4; i++) { await ev((i) => window.__v2.setLook({ style: i % 4, handle: (i * 3) % 4, bg: (i * 5) % 4 }), cycle * 4 + i); await sleep(1500); }
  await sample('look');
  for (let i = 0; i < 4; i++) { await act('undo'); await sleep(500); }
  L.persona = await ev(async () => { const p = window.__v2.persona; if (!p || !p.openCard) return 'none'; for (let i = 0; i < 2; i++) { try { await p.openCard(); } catch (e) { return 'err ' + e.message; } await new Promise((r) => setTimeout(r, 2500)); p.closeCard(); await new Promise((r) => setTimeout(r, 800)); } return 'ok'; });
  await sample('persona');
  L.songSec = await playFull();
  await sleep(2500);
  await sample('after-song');
  await ev(async () => { const v = window.__v2; for (let i = 0; i < 5; i++) { v.tapDome(); await new Promise((r) => setTimeout(r, 300)); } for (const p of v.props.slice(0, 6)) { v.tapProp(p.id); await new Promise((r) => setTimeout(r, 250)); } });
  if (cycle % 3 === 0) { await act('demo'); await sleep(6000); await sample('demo'); await act('clear'); await sleep(2500); await act('undo'); await sleep(2500); }
  await sleep(12000);
  await sample('idle');
  log.push(L); console.log('cycle', JSON.stringify(L));
}
// —— 收尾：停手 60 秒，看「什么都不做」时还在花多少 ——
await ev(() => window.__v2.selectTool('look'));
await sleep(30000); await sample('rest-30s');
await sleep(30000); await sample('rest-60s');
// —— 切到别的标签页：rAF 还在跑吗、音频上下文在不在跑 ——
const other = await browser.newPage(); await other.goto('about:blank'); await other.bringToFront();
await sleep(1500);
const h0 = await pageCounters(page), hp0 = await procCpu(browser); await sleep(8000); const h1 = await pageCounters(page), hp1 = await procCpu(browser);
const hg = await gpuTelemetry(4);
const hidden = { hidden: h1.hidden, rafPerSec: +((h1.raf.n - h0.raf.n) / 8).toFixed(1), ctxState: h1.audio.ctxState, rendererCpu: +(((hp1.renderer - hp0.renderer) / 8) * 100).toFixed(1), gpuProcCpu: +(((hp1.GPU - hp0.GPU) / 8) * 100).toFixed(1), util: hg.util, watt: hg.watt };
console.log('hidden', JSON.stringify(hidden));
await page.bringToFront(); await other.close(); await sleep(2000);
await sample('back');
fs.writeFileSync(OUT, JSON.stringify({ url: page.url(), dsf, phone, gpu0, samples, log, hidden, errs }, null, 1));
console.log('errs', errs.slice(0, 8));
await browser.close();
