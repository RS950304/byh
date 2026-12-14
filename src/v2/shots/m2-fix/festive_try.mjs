// 真页面里做一次极光（H2 验收）：清空 → 刷雪 → 刷池子 → 雪人 1 → 星星（应出「差一点：缺雪人」）→ 雪人 2（应出极光）。
// 另做一次节日树（H8 验收）：清空 → 刷雪 → 松 → 灯（应不成、差一点缺水，首演只演 2 条 + 一批）→ 松旁刷水（应成）。
import fs from 'node:fs'; import path from 'node:path';
const puppeteer = (await import('file:///D:/moyu/musicbox/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default;
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const W = 1920, H = 1080;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`], protocolTimeout: 300000 });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text().slice(0, 200)); });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) {} });
await page.goto('http://127.0.0.1:5210/v2.html?q=high', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
const ev = (fn, a) => page.evaluate(fn, a);
await ev(() => { window.__plog = []; const B = window.__v2.bus; B.on('fx:batch', (p) => window.__plog.push({ t: performance.now(), batch: p.n }));
  setInterval(() => { const f = window.__v2.ctx.fx; const p = f && f.progress(); if (p && (!window.__plog.length || window.__plog[window.__plog.length - 1].key !== p.key)) window.__plog.push({ t: performance.now(), key: p.key }); }, 50); });
const shot = (name) => page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 88 });
const state = () => ev(() => { const r = window.__v2.getResult(); return { reactions: r.reactions.map((x) => x.key + (x.cells.length ? '(' + x.cells.length + ')' : '')), wonders: r.wonders.map((w) => w.key + '/' + w.variant), near: r.near.filter((n) => n.wid).map((n) => `${n.key}?${n.missing}${n.need ? '>' + n.need : ''}`), ice: r.ice.comps.map((c) => c.size + (c.lit ? '*' : '')) }; });
const scr = (x, z) => ev(([x, z]) => { const v = window.__v2; const s = v.worldScreen(x, v.terrain.height(x, z), z); return { ...s, hit: v.hitTest(s.x, s.y) }; }, [x, z]);
async function place(kind, x, z) { await ev((k) => window.__v2.selectTool(k), kind); const pt = await scr(x, z); await page.mouse.click(pt.x, pt.y); await page.mouse.move(5, 5); }
async function brush(tool, pts, size) { await ev(([t, s]) => { window.__v2.selectTool(t); window.__v2.setSize(s); }, [tool, size]);
  const sc = []; for (const [x, z] of pts) sc.push(await scr(x, z));
  await page.mouse.move(sc[0].x, sc[0].y); await page.mouse.down(); for (const s of sc) { await page.mouse.move(s.x, s.y, { steps: 4 }); await sleep(25); } await page.mouse.up(); await page.mouse.move(5, 5); await sleep(400); }
const waitIdle = () => page.waitForFunction(() => { const f = window.__v2.ctx.fx; return f && !f.progress() && f.stats().queue === 0; }, { timeout: 30000, polling: 100 });
const waitProg = (key, u) => page.waitForFunction(([k, u]) => { const p = window.__v2.ctx.fx.progress(); return p && p.key.startsWith(k) && p.u >= u; }, { timeout: 15000, polling: 16 }, [key, u]);
const rep = { steps: [] };
await sleep(2000);
const ring = []; for (let r = 0.6; r < 5.6; r += 0.7) for (let a = 0; a < 6.3; a += 0.25) ring.push([r * Math.cos(a), r * Math.sin(a)]);
// —— 节日树（H8）——
await page.click('[data-act="clear"]'); await sleep(1500);
await brush('snow', ring, 1.4);
const t = await ev(() => { const h = window.__v2.hitTest(innerWidth * 0.5, innerHeight * 0.6); return { x: h.gx, z: h.gz }; });
await place('tree', t.x, t.z); await waitIdle(); await sleep(500);
await ev(() => { window.__plog.length = 0; });
await place('lamp', t.x + 1.5, t.z); await sleep(300);
await waitIdle(); await sleep(800);
rep.fest1 = { ...(await state()), premieres: await ev(() => window.__plog.splice(0).map((e) => e.key || 'batch:' + e.batch)) };
await shot('festive_01_刷雪松灯_不成');
let wp = null;
for (let k = 0; k < 16 && !wp; k++) {
  const th = k * Math.PI / 8, ux = Math.cos(th), uz = Math.sin(th);
  const pts = []; for (let a = -0.45; a <= 0.45; a += 0.15) pts.push([t.x + ux * 0.72 - uz * a, t.z + uz * 0.72 + ux * a]);
  let clean = true; for (const [x, z] of pts) { const h = (await scr(x, z)).hit; if (h.prop != null || !h.ground) { clean = false; break; } }
  if (clean) wp = pts;
}
rep.strokeFound = !!wp;
await brush('water', wp, 0.7);
rep.waterCells = await ev(([x, z]) => { const b = window.__v2.getBase(); let n = 0; for (let k = 0; k < 2304; k++) { const s = b.grid[k]; if (s === 255 || !((s / 3 | 0) === 3 || s % 3 === 2)) continue; const cx = -7 + ((k % 48) + 0.5) * 14 / 48, cz = -7 + (((k / 48) | 0) + 0.5) * 14 / 48; if (Math.hypot(cx - x, cz - z) <= 0.9) n++; } return n; }, [t.x, t.z]);
await waitIdle(); await sleep(1500);
rep.fest2 = { ...(await state()), premieres: await ev(() => window.__plog.splice(0).map((e) => e.key || 'batch:' + e.batch)) };
await shot('festive_02_松旁刷水_成');
await ev(() => { window.__v2.ctx.fx.resetSeen && window.__v2.ctx.fx.resetSeen(); });
rep.errs = errs;
fs.writeFileSync(path.join(out, 'festive_try.json'), JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep, null, 1));
await browser.close();
