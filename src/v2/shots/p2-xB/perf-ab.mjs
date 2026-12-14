// xB 帧率 A/B：同一页、36 件随机盒，xB 的每帧逻辑开 / 关各量 3 次（关 = deckAt 置空、N19 / 桥的 tick 换成空）
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--window-size=1920,1080'] });
const page = await browser.newPage(); await page.setViewport({ width: 1920, height: 1080 });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/v2.html?edit&capture&q=high', { waitUntil: 'load' });
await page.waitForFunction(() => window.__v2 && window.__v2.ready, { timeout: 120000 });
const r = await page.evaluate(async () => {
  const v = window.__v2; v.paintRandom('careful', 7); for (let i = 0; i < 36 && v.props.length < 36; i++) {} await new Promise((r) => setTimeout(r, 2500));
  const fps = (ms) => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(+(n * 1000 / (performance.now() - t0)).toFixed(1)); }; requestAnimationFrame(f); });
  const fx = v.ctx.fx, on = { N19: fx.api && null }, out = { on: [], off: [] };
  const P = (id) => fx.phaseOf; void P;
  const reg = new Map();
  const { gaze: G0 } = await import('/src/v2/fx/reactions/xb.js'); const tk = G0.tick; let tms = 0, tn = 0, tmax = 0; G0.tick = (...a) => { const t = performance.now(); tk(...a); const d = performance.now() - t; tms += d; tn++; tmax = Math.max(tmax, d); };
  for (let k = 0; k < 4; k++) out.on.push(await fps(3000));
  out.gazeTick = { avg: +(tms / tn).toFixed(4), max: +tmax.toFixed(3) }; G0.tick = tk; out.fxCost = fx.cost(true);
  const deck = v.ctx.deckAt; v.ctx.deckAt = null;
  const { gaze } = await import('/src/v2/fx/reactions/xb.js'); const t0 = gaze.tick; gaze.tick = () => {};
  const bt = fx.bridges.performer.tick; fx.bridges.performer.tick = () => {};
  for (let k = 0; k < 4; k++) out.off.push(await fps(3000));
  v.ctx.deckAt = deck; gaze.tick = t0; fx.bridges.performer.tick = bt;
  out.props = v.props.length; out.kinds = [...new Set(v.props.map((p) => p.type))];
  return out;
});
console.log(JSON.stringify(r)); await browser.close();
