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
await page.click('[data-act="clear"]'); await sleep(1200);
const ring = []; for (let r = 0.6; r < 5.6; r += 0.7) for (let a = 0; a < 6.3; a += 0.25) ring.push([r * Math.cos(a), r * Math.sin(a)]);
await brush('snow', ring, 1.4);
// 池子：照 Fable 的手法（屏幕中下方那一点当池心）
const c = await ev(() => { const h = window.__v2.hitTest(innerWidth * 0.46, innerHeight * 0.56); return { x: h.gx, z: h.gz }; });
const pond = []; for (let r = 0; r <= 1.0; r += 0.33) for (let a = 0; a < 6.3; a += 0.5) pond.push([c.x + r * Math.cos(a), c.z + r * Math.sin(a)]);
await brush('water', pond, 0.8);
await sleep(800);
await shot('aurora_01_池子');
// 雪人 1：首演中（冰沿水爬）+ 落定
await place('snowman', c.x + 1.75, c.z);
try { await waitProg('N2', 0.45); await shot('aurora_02a_雪人1_结冰首演中'); } catch (e) { rep.warn1 = String(e); }
await waitIdle(); await sleep(600);
rep.steps.push({ add: 'snowman1', ...(await state()) });
await shot('aurora_02b_雪人1_结冰落定');
// 星星：映亮了，但只有一个雪人 → 差一点（缺 size，need snowman）
await place('star', c.x + 2.0 * Math.cos(Math.PI / 4), c.z + 2.0 * Math.sin(Math.PI / 4));
await waitIdle(); await sleep(2500);
rep.steps.push({ add: 'star', ...(await state()) });
await shot('aurora_03_星星_差一点');
// 雪人 2：整片冻上 → 极光
await place('snowman', c.x, c.z + 1.75);
try { await waitProg('N2', 0.5); await shot('aurora_04a_雪人2_结冰首演中'); } catch (e) { rep.warn2 = String(e); }
try { await waitProg('aurora', 0.6); await shot('aurora_04b_极光揭晓中'); } catch (e) { rep.warn3 = String(e); }
await waitIdle(); await sleep(1500);
rep.steps.push({ add: 'snowman2', ...(await state()) });
await shot('aurora_05_极光常驻_默认机位');
// 拧钥匙听到第 3 圈：极光升到最高
const k = await ev(() => window.__v2.keyScreen()); await page.mouse.click(k.x, k.y);
await ev(() => { window.__lap = -1; window.__v2.bus.on('song:lap', (p) => { window.__lap = p.lap; }); });
await page.waitForFunction(() => window.__lap >= 2, { timeout: 90000, polling: 200 }).catch(() => {});
await sleep(5000);
rep.lap = await ev(() => window.__lap);
await shot('aurora_06_极光_播放中');
await page.mouse.click(k.x, k.y); await sleep(1500);
rep.premieres1 = await ev(() => window.__plog.splice(0));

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
await brush('water', [[t.x - 0.55, t.z + 0.1], [t.x - 0.6, t.z - 0.2]], 0.5);
await waitIdle(); await sleep(1500);
rep.fest2 = { ...(await state()), premieres: await ev(() => window.__plog.splice(0).map((e) => e.key || 'batch:' + e.batch)) };
await shot('festive_02_松旁刷水_成');
rep.errs = errs;
fs.writeFileSync(path.join(out, 'aurora_try.json'), JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep, null, 1));
await browser.close();
