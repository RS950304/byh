// Fable 里程碑 2 走查：新手头 3 分钟。node walk.mjs [part]  part = song | react | wonder
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
const here = path.dirname(fileURLToPath(import.meta.url));
const part = process.argv[2] || 'song';
const qs = process.argv[3] || '';
const out = path.join(here, 'shots' + (qs ? '_' + qs.replace(/W/g, '') : '')); fs.mkdirSync(out, { recursive: true });
const W = +(process.env.W || 1920), H = +(process.env.H || 1080);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`], protocolTimeout: 300000 });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('err ' + m.text().slice(0, 200)); });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) {} });
await page.goto(`http://127.0.0.1:5210/v2.html?q=high${qs ? '&' + qs : ''}`, { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
await page.evaluate(() => { window.__log = []; const t0 = performance.now(); const B = window.__v2.bus;
  const names = [...Object.values(B.names), 'egg:blizzard', 'hint:near', 'prop:move', 'place:bounce'];
  for (const n of names) B.on(n, (p) => { if (n === 'music:event' && p && p.type !== 'answer' && p.type !== 'end' && p.type !== 'lap') return;
    window.__log.push({ t: +((performance.now() - t0) / 1000).toFixed(2), n, type: p && p.type, lap: p && p.lap, cause: p && p.cause, content: p && p.content,
      added: p && p.diff ? p.diff.reactions.added.map((x) => x.key) : undefined, wadd: p && p.diff ? p.diff.wonders.added.map((x) => x.wid + ':' + (x.variant || '')) : undefined }); }); });
const ev = (fn, a) => page.evaluate(fn, a);
const shot = (name) => page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 86 });
const rep = { part, W, H };
const state = () => ev(() => { const v = window.__v2, r = v.getResult(); return { reactions: r.reactions.map((x) => x.key + (x.cells && x.cells.length ? '(' + x.cells.length + ')' : '')), wonders: r.wonders.map((w) => w.wid + ':' + (w.variant || '')), near: r.near.map((n) => `${n.key} gap=${n.gap}`), gifts: r.gifts.map((g) => `${g.id}:${g.content}`), props: v.props.map((p) => `${p.type}#${p.id}@${p.step}b${p.band}`).join(' ') }; });
await sleep(2500);
rep.start = await state();
await shot(`${part}_00_首屏`);

async function clickKey() { const k = await ev(() => window.__v2.keyScreen()); await page.mouse.click(k.x, k.y); }
async function nudge(id, dStep, tag, times) {
  const d = await ev(([id, dStep]) => { const v = window.__v2, p = v.props.find((q) => q.id === id);
    const th = (p.step + dStep) * Math.PI * 2 / 32, tx = p.r * Math.cos(th), tz = p.r * Math.sin(th);
    const hy = p.g.position.y + (p.g.userData.lightY || p.g.userData.height || 1) * 0.7;
    const a = v.worldScreen(p.x, hy, p.z), f0 = v.worldScreen(p.x, p.g.position.y, p.z), f1 = v.worldScreen(tx, v.terrain.height(tx, tz), tz);
    return { a, b: { x: a.x + f1.x - f0.x, y: a.y + f1.y - f0.y }, px: Math.round(Math.hypot(f1.x - f0.x, f1.y - f0.y)) }; }, [id, dStep]);
  await ev(() => window.__v2.selectTool('lamp')); await page.mouse.move(5, 5); await sleep(300);
  await shot(`${tag}_a_之前`);
  await page.mouse.move(d.a.x, d.a.y); await page.mouse.down();
  for (let s = 1; s <= 10; s++) { await page.mouse.move(d.a.x + (d.b.x - d.a.x) * s / 10, d.a.y + (d.b.y - d.a.y) * s / 10); await sleep(30); }
  await shot(`${tag}_b_拖着`);
  await page.mouse.up(); await page.mouse.move(5, 5);
  const t0 = Date.now(); const cam = [];
  for (const t of times) { await sleep(Math.max(0, t * 1000 - (Date.now() - t0))); cam.push({ t, dist: +(await ev(() => window.__v2.cam.dist)).toFixed(2) }); await shot(`${tag}_c_${String(t).replace('.', 'p')}s`); }
  return { px: d.px, cam };
}
async function place(kind, x, z) { await ev((k) => window.__v2.selectTool(k), kind); const pt = await ev(([x, z]) => { const v = window.__v2; const s = v.worldScreen(x, v.terrain.height(x, z), z); return { ...s, hit: v.hitTest(s.x, s.y) }; }, [x, z]); await page.mouse.click(pt.x, pt.y); await sleep(400); return pt.hit; }
async function brush(tool, pts, size = 1.0) { await ev(([t, s]) => { window.__v2.selectTool(t); window.__v2.setSize(s); }, [tool, size]);
  const sc = []; for (const [x, z] of pts) sc.push(await ev(([x, z]) => { const v = window.__v2; return v.worldScreen(x, v.terrain.height(x, z), z); }, [x, z]));
  await page.mouse.move(sc[0].x, sc[0].y); await page.mouse.down(); for (const s of sc) { await page.mouse.move(s.x, s.y, { steps: 4 }); await sleep(25); } await page.mouse.up(); await sleep(300); }

if (part === 'song') {
  await clickKey(); const t0 = Date.now();
  await sleep(600); await shot('song_01_上弦中');
  let k = 2; let ended = 0;
  while (Date.now() - t0 < 110000) {
    await sleep(4000);
    const s = await ev(() => ({ st: window.__v2.music.state, pos: +window.__v2.music.pos().toFixed(1), end: window.__log.some((e) => e.n === 'song:end') }));
    await shot(`song_${String(k++).padStart(2, '0')}_t${Math.round((Date.now() - t0) / 1000)}s_pos${Math.round(s.pos)}`);
    if (s.end) { if (++ended >= 3) break; }
  }
  rep.log = await ev(() => window.__log);
  rep.end = await state();
}
if (part === 'react') {
  const lamp = await ev(() => { const n = window.__v2.getResult().near.find((x) => x.rid === 'N1' && x.kind === 'far'); return n ? n.anchor : null; });
  rep.lamp = lamp;
  rep.melt = await nudge(lamp, 1, 'react_融雪', [0.4, 1.2, 2.2, 3.5, 5, 7]);
  rep.afterMelt = await state();
  const man = await ev(() => { const n = window.__v2.getResult().near.find((x) => x.rid === 'N2' && x.kind === 'far'); return n ? { id: n.anchor, gap: n.gap } : null; });
  rep.man = man;
  if (man) {
    for (const ds of [1, -1]) { const before = (await state()).reactions.filter((x) => x.startsWith('N2')).length;
      rep['freeze' + ds] = await nudge(man.id, ds, 'react_结冰' + ds, [0.4, 1.2, 2.2, 3.5, 5, 7]);
      const st = await state(); rep['afterFreeze' + ds] = st; if (st.reactions.filter((x) => x.startsWith('N2')).length > before) break;
      await page.click('[data-act="undo"]'); await sleep(1500); }
  }
  // 拧钥匙：看礼物第一次过线拆开
  await ev(() => window.__v2.setShot && window.__v2.setShot('wide')); await sleep(800);
  await clickKey(); const t0 = Date.now(); let got = false;
  while (Date.now() - t0 < 30000) { await sleep(500); const g = await ev(() => window.__log.filter((e) => e.n === 'gift:open')); if (g.length && !got) { got = true; await shot('react_拆礼物_0s'); await sleep(700); await shot('react_拆礼物_0p7s'); await sleep(1500); await shot('react_拆礼物_2s'); break; } }
  rep.giftOpened = got;
  rep.log = await ev(() => window.__log);
}
if (part === 'wonder') {
  // 新手式尝试：清空 → 刷一片雪 → 放小松 → 旁边放灯
  await page.click('[data-act="clear"]'); await sleep(1200);
  await shot('wonder_00_清空');
  const ring = []; for (let r = 0.6; r < 5.6; r += 0.7) for (let a = 0; a < 6.3; a += 0.25) ring.push([r * Math.cos(a), r * Math.sin(a)]);
  await brush('snow', ring, 1.4);
  rep.h1 = await place('tree', 0.5, 2.4);
  await sleep(1500); rep.afterTree = await state(); await shot('wonder_01_雪上小松');
  rep.h2 = await place('lamp', 2.0, 2.4);
  for (const t of [0.5, 1.5, 3, 5]) { await sleep(t === 0.5 ? 500 : 1200); await shot(`wonder_02_放灯后_${t}s`); }
  rep.afterLamp = await state();
  const pond = []; for (let x = -4.2; x <= -1.2; x += 0.35) for (let z = -1.8; z <= 1.0; z += 0.35) pond.push([x, z]);
  await brush('water', pond, 1.0); await sleep(600);
  await shot('wonder_03_刷水');
  rep.sm = [];
  for (const [x, z] of [[-4.6, -0.4], [-2.7, -2.4], [-0.9, -0.4], [-2.7, 1.5]]) { rep.sm.push(await place('snowman', x, z)); await sleep(2500); rep.sm.push((await state()).reactions.filter((x) => x.startsWith('N2')).join(',')); }
  await shot('wonder_04_雪人结冰');
  rep.afterSnowmen = await state();
  rep.h3 = await place('star', -2.7, -0.4);
  for (const t of [0.5, 1.5, 3, 5]) { await sleep(t === 0.5 ? 500 : 1200); await shot(`wonder_05_放星后_${t}s`); }
  rep.afterStar = await state();
  await ev(() => window.__v2.setShot && window.__v2.setShot('wide')); await page.mouse.move(5, 5); await sleep(1500);
  await shot('wonder_06_全景');
  await clickKey(); const t0 = Date.now();
  while (Date.now() - t0 < 75000) { await sleep(5000); const s = await ev(() => ({ pos: +window.__v2.music.pos().toFixed(1), end: window.__log.some((e) => e.n === 'song:end') })); await shot(`wonder_07_播放_t${Math.round((Date.now() - t0) / 1000)}s_pos${Math.round(s.pos)}`); if (s.end) break; }
  rep.log = await ev(() => window.__log.filter((e) => e.n !== 'react:result' || (e.wadd && e.wadd.length)));
}
rep.errs = errs.slice(0, 20);
fs.writeFileSync(path.join(here, `walk_${part}${qs ? '_' + qs.replace(/\W/g, '') : ''}.json`), JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep, null, 1).slice(0, 7000));
await browser.close();
