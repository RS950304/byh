// [p28·成片 v4] 60 秒竖屏短片（方案 v4，14 镜）的确定性逐帧拍摄。工具同 film.mjs（_film.mjs 时钟垫片 + _overlay.js 合成层），产品代码不动。
//   node src/v2/shots/p28-film/film60.mjs [--only=S01,S05,...]  环境变量 FPS（默认 30）
//   产出：docs/宣传短片/成片/_f60/<段>/NNNN.jpg + _f60/segments.json
import fs from 'node:fs';
import path from 'node:path';
import { launch, openSeg, hide, freeze, advance, run, setCam, toBox, grab, lerp, ease, lerpCam, sleep, ROOT, FPS, DT, W, H, BASE, QS, CHROME } from './_film.mjs';
import { FULL, GIFT, enc, encGrid, PINE, FULL_PROPS, BASE_PROPS, STAR, LAMP2, LETTER, C } from './_box.mjs';
import { PRESETS } from '../../data/presets.js';

const only = ((process.argv.find((a) => a.startsWith('--only=')) || '').slice(7)).split(',').filter(Boolean);
const want = (...k) => !only.length || k.some((x) => only.includes(x));
const OUT = path.join(ROOT, 'docs/宣传短片/成片/_f60'); fs.mkdirSync(OUT, { recursive: true });
const segFile = path.join(OUT, 'segments.json');
const SEG = fs.existsSync(segFile) ? JSON.parse(fs.readFileSync(segFile, 'utf8')) : {};
const save = () => fs.writeFileSync(segFile, JSON.stringify(SEG, null, 1));
const frameDir = (name) => { const d = path.join(OUT, name); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); return d; };
const nF = (a, b) => Math.round((b - a) * FPS);
const TAU = Math.PI * 2, BEAT_A = TAU / 32;
const wpos = (step, r) => [r * Math.cos(step * BEAT_A), r * Math.sin(step * BEAT_A)];
const clamp01 = (u) => Math.max(0, Math.min(1, u));
const fadeIO = (t, a, b, fi = 0.3, fo = 0.35) => clamp01((t - a) / fi) * clamp01((b - t) / fo);
const sm = (u) => ease(clamp01(u));
const PRESET = (id) => PRESETS.find((p) => p.id === id).code;
const browser = await launch();

async function makePage(code, { seen = true, keepUi = false, url, bg = null, camDirOff = true, vw, vh, dpr, store } = {}) {
  const s = await openSeg(browser, { seen, url, store, ...(vw ? { vw, vh, dpr } : {}) });
  if (code) await s.ev((c) => window.__v2.applyCode(c), code);
  await sleep(2600);
  if (bg != null) { await s.ev((bg) => window.__v2.setLook({ bg }), bg); await sleep(2600); }
  await hide(s.page, keepUi ? '#helpbtn, #toast, #howto, #invite, #sgtip, #sealcta, #dragchip, #placechip, #facechip, #rz, #sizecard, #recv-now' : CHROME);
  await s.ev((off) => { const v = window.__v2; if (off) v.camDir.update = () => {}; window.__film.clear(); }, camDirOff);
  return s;
}
let EMPTY = null;
async function emptyGrid(ev) { if (!EMPTY) { const code = await ev(() => { window.__v2.clear(); return window.__v2.encode(); }); EMPTY = C.decodeBox3(code).box.grid; } return EMPTY; }
const ov = (page, fn, arg) => page.evaluate(new Function('arg', `const F = window.__film; F.clear(); (${fn})(F, arg);`), arg);
const scr = (page, x, y, z) => page.evaluate(([x, y, z]) => window.__v2.worldScreen(x, y, z), [x, y, z]);
const boxPt = async (page, x, y, z) => { const [bx, bz] = await toBox(page, x, z); return { bx, by: y, bz, az: Math.atan2(bx, bz) }; };
const propsOf = (page) => page.evaluate(() => window.__v2.props.filter((p) => !p.dying).map((p) => ({ id: p.id, type: p.type, step: p.step, x: p.x, z: p.z, y: p.g.position.y, h: (p.g.userData.height || 1) * p.g.scale.y })));
const camNow = (ev) => ev(() => { const c = window.__v2.cam; return { az: c.az, pol: c.pol, dist: c.dist, tx: c.target.x, ty: c.target.y, tz: c.target.z }; });
const fovOf = (ev) => ev(() => window.__v2.camera.fov);
async function visitorBox(page) {
  return page.evaluate(() => {
    const v = window.__v2, V = v.camera.position.constructor; let m = null;
    v.scene.traverse((o) => { const mp = o.isMesh && o.material && o.material.map; if (!m && mp && mp.image && /\/ui\/persona\//.test(mp.image.src || '') && o.visible) m = o; });
    if (!m) return null;
    const w = m.getWorldPosition(new V()), a = -v.alpha, bx = w.x * Math.cos(a) + w.z * Math.sin(a), bz = -w.x * Math.sin(a) + w.z * Math.cos(a);
    return { bx, by: w.y, bz, az: Math.atan2(bx, bz) };
  });
}
/** 出一次人格（真实时间里，把立绘贴图拉下来），再让它化雪走掉，等拍片时重新聚 */
async function warmVisitor(ev) {
  await ev(() => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.persona.capture(); v.bus.emit('song:over', { why: 'end' }); });
  await sleep(3500);
  await ev(() => { const v = window.__v2; v.bus.emit('edit:begin', { source: 'brush' }); v.bus.emit('edit:end', {}); });
  await sleep(1800);
}
const summon = (ev) => ev(() => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.persona.capture(); v.bus.emit('song:over', { why: 'end' }); });

// ———————————————— 信封页（S01 / S13a）：窄视口 320×569 @3.88（截图 1242×2208），组装时按每帧 zoom 裁到 1080×1920 ————————————————
const EV_W = 320, EV_H = 569, EV_DPR = 3.88;
async function envelopePage({ hideTitle = false } = {}) {
  const s = await openSeg(browser, { url: `${BASE}?${QS}&ff=invite#${GIFT}`, waitReady: false, vw: EV_W, vh: EV_H, dpr: EV_DPR });
  await s.page.waitForFunction(() => document.querySelector('#boot .bt-env.tap'), { timeout: 240000, polling: 100 });
  await sleep(900);
  const geo = await s.ev((hideTitle) => {
    for (const e of document.querySelectorAll('#boot *')) if ((e.children.length === 0 && /打开盒子|第一次打开/.test(e.textContent)) || /bar|prog/.test(e.className || '')) e.style.visibility = 'hidden';
    if (hideTitle) for (const e of document.querySelectorAll('#boot .bt-title, #boot .bt-tap')) e.style.visibility = 'hidden';
    const r = document.querySelector('#boot .bt-env').getBoundingClientRect();
    const t = document.querySelector('#boot .bt-title'); const rt = t ? t.getBoundingClientRect() : r;
    return { seal: { x: r.x + r.width / 2, y: r.y + r.height * 0.5 }, cx: r.x + r.width / 2, cy: hideTitle ? r.y + r.height / 2 : (r.y + rt.bottom) / 2, ey: r.y + r.height / 2 };
  }, hideTitle);
  await freeze(s.page);
  return { ...s, ...geo };
}

// ———————————————— S01 0–3：大信封（约八成宽），极慢推近；2.8 s 指尖点下蜡封 ————————————————
if (want('S01')) {
  const { page, seal, cx, cy } = await envelopePage();
  const dir = frameDir('S01'), n = nF(0, 3), TAP = 2.78, zoom = [];
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    if (Math.abs(t - TAP) < 0.5 / FPS) await page.touchscreen.tap(seal.x, seal.y);
    const a = clamp01((t - 1.7) / 0.35) * (t < TAP + 0.12 ? 1 : clamp01(1 - (t - TAP - 0.12) / 0.2));
    const p = t >= TAP ? (t - TAP) / 0.5 : null;
    await ov(page, (F, [x, y, a, p]) => { if (a > 0.01 || (p != null && p <= 1)) F.tap(x + 3, y + 4, { a, p }); }, [seal.x, seal.y, a, p]);
    await page.evaluate((ms) => window.__clock.advance(ms, false), DT);   // 不跑 rAF：3D 不往下建，加载屏不会在信封还没拆时揭开
    await grab(page, dir, i);
    zoom.push([+lerp(1.15, 1.24, sm(t / 3)).toFixed(4), +(cx * EV_DPR).toFixed(1), +(cy * EV_DPR).toFixed(1)]);
  }
  SEG.S01 = { t0: 0, t1: 3, n, tap: TAP, zoom }; save();
  await page.close();
}

// ———————————————— S02 3–6：平安夜暖金的树（第 3 圈最满），镜头沿树从上往下缓降；玻璃起雾、雾里一句祝福，雾散后罩子空了 ————————————————
if (want('S02')) {
  const { page, ev } = await makePage(FULL, { bg: 0 });
  const E = await emptyGrid(ev); await ev((c) => { window.__v2.applyCode(c); window.__v2.setLook({ bg: 0 }); }, FULL); await sleep(3000);
  await freeze(page);
  await ev(() => window.__v2.autoWind());
  for (let k = 0; k < 400; k++) { await run(page, 500, 100); const pos = await ev(() => window.__v2.music.pos(window.__v2.audio.now())); if (pos >= 70) break; }
  const tree = (await propsOf(page)).find((p) => p.type === 'tree' && p.step === 5);
  const fov0 = await fovOf(ev);
  const dir = frameDir('S02'), n = nF(3, 6);
  const FOG = [0.35, 0.9, 2.45, 2.95], SWAP = 1.6, TXT = [0.7, 2.75];
  let swapped = false, endCam = null;
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = sm(t / 3);
    const b = await boxPt(page, tree.x, 0, tree.z);
    const cam = { az: b.az + 0.32, pol: lerp(1.36, 1.22, u), dist: lerp(36, 46, u), tx: lerp(b.bx, b.bx * 0.4, u), ty: lerp(tree.h - 2.4, 1.0, u), tz: lerp(b.bz, b.bz * 0.4, u), fov: fov0 * lerp(0.58, 0.8, u) };
    if (!swapped) endCam = cam;
    await setCam(page, swapped ? { ...endCam, pol: lerp(1.36, 1.22, u), dist: lerp(36, 46, u), ty: lerp(tree.h - 2.4, 1.0, u), fov: fov0 * lerp(0.58, 0.8, u) } : cam);
    if (!swapped && t >= SWAP) { swapped = true; await ev((c) => { const v = window.__v2; v.stopSong(); v.applyCode(c); v.settle(); }, encGrid(E, [])); }
    const fk = t < FOG[0] ? 0 : t < FOG[1] ? (t - FOG[0]) / (FOG[1] - FOG[0]) : t < FOG[2] ? 1 : clamp01(1 - (t - FOG[2]) / (FOG[3] - FOG[2]));
    const d = await ev(() => window.__v2.domeRect());
    const txt = fadeIO(t, TXT[0], TXT[1], 0.3, 0.3);
    await ov(page, (F, [d, fk, txt]) => {
      if (fk > 0) { F.fog(innerWidth / 2, innerHeight * 0.45, innerWidth * 0.62, innerHeight * 0.5, fk); F.fog(innerWidth / 2, innerHeight * 0.45, innerWidth * 0.5, innerHeight * 0.36, fk); }
      if (txt > 0) F.frost('独特的祝福\n送给独一无二的你', { x: innerWidth / 2, y: innerHeight * 0.42, size: 34, a: txt, fog: false });
    }, [d, fk, txt]);
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.S02 = { t0: 3, t1: 6, n, swap: 3 + SWAP, text: [3 + TXT[0], 3 + TXT[1]] }; save();
  await page.close();
}

// ———————————————— S03 6–11：界面一览：空罩 + 完整工具栏，依次点六个页签，每个托盘横滑一遍；霜字「亲手造一个冬天」；全景缓推到罩子 + 托盘中景 ————————————————
if (want('S03')) {
  const { page, ev } = await makePage(enc([]), { keepUi: true });
  const E = await emptyGrid(ev); await ev((c) => window.__v2.applyCode(c), encGrid(E, [])); await sleep(2000);
  await ev(() => { const v = window.__v2; v.resetView(); v.dock.collapse = () => {}; }); await sleep(1500);
  const wide = await camNow(ev), fov0 = await fovOf(ev);
  const tabs = await ev(() => [...document.querySelectorAll('#ui .tab')].filter((t) => !t.hidden).map((t) => { const r = t.getBoundingClientRect(); return { cat: t.dataset.cat, x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));
  await freeze(page);
  const ORDER = ['surface', 'terrain', 'decor', 'life', 'look', 'bg'];
  const T0 = 0.35, STEP = 0.74;
  const dir = frameDir('S03'), n = nF(6, 11);
  const taps = [];
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = sm(t / 5);
    await setCam(page, { ...wide, dist: wide.dist * lerp(1.0, 0.7, u), pol: lerp(wide.pol, wide.pol - 0.12, u), ty: wide.ty + lerp(0, -1.2, u), fov: fov0 });
    for (const [k, cat] of ORDER.entries()) {
      const tt = T0 + k * STEP;
      if (i === Math.round(tt * FPS)) { const tb = tabs.find((q) => q.cat === cat); if (tb) { await page.touchscreen.tap(tb.x, tb.y); taps.push([tb.x, tb.y, t]); } }   // 每个页签只点一次（点两次会把托盘收起）
      // 托盘横滑：点开后 0.12–0.62 s 从头滑到尾
      if (t >= tt + 0.12 && t <= tt + STEP) await ev((q) => { const tr = document.querySelector('#ui .track'); if (tr) tr.scrollLeft = (tr.scrollWidth - tr.clientWidth) * q; }, sm((t - tt - 0.12) / 0.5));
    }
    const d = await ev(() => window.__v2.domeRect());
    const txt = fadeIO(t, 0.45, 4.75, 0.35, 0.3);
    const rip = taps.filter(([, , tt]) => t - tt >= 0 && t - tt <= 0.5).map(([x, y, tt]) => [x, y, (t - tt) / 0.5]);
    await ov(page, (F, [d, txt, rip]) => {
      if (txt > 0) F.frost('亲手造一个冬天', { x: d.cx, y: Math.max(130, d.cy - d.r * 0.25), size: 32, a: txt });
      for (const [x, y, p] of rip) F.tap(x, y, { a: Math.max(0, 1 - p * 1.4), p });
    }, [d, txt, rip]);
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.S03 = { t0: 6, t1: 11, n, taps: taps.map(([, , t]) => +(6 + t).toFixed(3)) }; save();
  await page.close();
}

// ———————————————— S04 11–15.5：刷地面（界面保留）：草 → 雪 → 溪流 → 小路，笔刷光圈走过、地面长出来；斜俯、绕罩子缓慢环绕约 25° ————————————————
if (want('S04')) {
  const { page, ev } = await makePage(enc([]), { keepUi: true, camDirOff: false });
  const E = await emptyGrid(ev);
  await ev((c) => window.__v2.applyCode(c), encGrid(E, [])); await sleep(1500);
  await ev(async () => { const m = await import('/src/v2/data/grid.js'); window.__rebuild = (arr) => m.rebuild(window.__v2.terrain, Uint8Array.from(arr)); });
  const rect = (sel) => ev((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  const tabS = await rect('#ui .tab[data-cat="surface"]');
  await page.touchscreen.tap(tabS.x, tabS.y); await sleep(1500);
  const card = {}; for (const k of ['grass', 'snow', 'water', 'path']) card[k] = await rect(`#ui .pc[data-tool="${k}"]`);
  await page.touchscreen.tap(card.grass.x, card.grass.y); await sleep(1500);
  await ev(() => window.__v2.dock.setTray(true)); await sleep(1500);
  await ev(() => { const v = window.__v2; v.camDir.update = () => {}; v.dock.collapse = () => {}; v.resetView(); }); await sleep(1200);
  const cam = await camNow(ev);
  const C0 = { ...cam, pol: 0.9, dist: cam.dist * 0.6, tx: cam.tx + 2.2 * Math.sin(cam.az), tz: cam.tz + 2.2 * Math.cos(cam.az), ty: -1.3 };
  await setCam(page, C0);
  await freeze(page);
  await advance(page);
  const sizeMax = await ev(() => +document.querySelector('#size').max), sizeMin = await ev(() => +document.querySelector('#size').min);
  const cellsK = (kinds) => { const out = []; for (let k = 0; k < PINE.grid.length; k++) { const v = PINE.grid[k]; if (v === C.OUT || v === E[k]) continue; if (kinds.includes(C.KINDS[C.symKind(v)])) { const j = Math.floor(k / C.GRID), i = k % C.GRID; const [x, z] = C.cellCenter(i, j); out.push({ k, x, z }); } } return out; };
  const snake = (cells, rows) => { const zs = cells.map((c) => c.z), z0 = Math.min(...zs), z1 = Math.max(...zs), pts = []; for (let r = 0; r < rows; r++) { const zc = rows === 1 ? (z0 + z1) / 2 : lerp(z0, z1, r / (rows - 1)); const band = cells.filter((c) => Math.abs(c.z - zc) <= (z1 - z0) / rows / 2 + 0.3); const xs = band.length ? band.map((c) => c.x) : [0]; pts.push(r % 2 ? [Math.max(...xs), zc] : [Math.min(...xs), zc], r % 2 ? [Math.min(...xs), zc] : [Math.max(...xs), zc]); } return pts; };
  const spiral = () => { const pts = []; for (let k = 0; k <= 70; k++) { const u = k / 70, a = u * TAU * 3.2, r = 0.4 + u * 6.2; pts.push([r * Math.cos(a), r * Math.sin(a)]); } return pts; };
  const PASS = [
    { tool: 'grass', kinds: ['grass', 'flower'], t: [0.2, 1.75], R: 1.4, size: sizeMax },
    { tool: 'snow', kinds: ['snow', 'snowgrass'], t: [1.95, 2.85], R: 0.95, size: sizeMax * 0.7 },
    { tool: 'water', kinds: ['water'], t: [3.05, 3.6], R: 0.8, size: sizeMax * 0.55 },
    { tool: 'path', kinds: ['path'], t: [3.8, 4.3], R: 0.6, size: Math.max(sizeMin, sizeMax * 0.4) },
  ];
  for (const P of PASS) { P.cells = cellsK(P.kinds); P.path = P.tool === 'grass' ? spiral() : P.tool === 'path' ? (() => { const c = [...P.cells].sort((a, b) => a.x - b.x); return [[c[0].x, c[0].z], [c[Math.floor(c.length / 2)].x, c[Math.floor(c.length / 2)].z], [c[c.length - 1].x, c[c.length - 1].z]]; })() : snake(P.cells, P.tool === 'snow' ? 4 : 2); }
  const along = (pts, u) => { const L = []; let tot = 0; for (let k = 1; k < pts.length; k++) { const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); L.push(d); tot += d; } let s = u * tot; for (let k = 1; k < pts.length; k++) { if (s <= L[k - 1]) { const q = s / L[k - 1]; return [lerp(pts[k - 1][0], pts[k][0], q), lerp(pts[k - 1][1], pts[k][1], q)]; } s -= L[k - 1]; } return pts[pts.length - 1]; };
  const g = new Uint8Array(E);
  const dir = frameDir('S04'), n = nF(11, 15.5);
  let prevXZ = null, cur = -1, taps = [];
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = sm(t / 4.5);
    await setCam(page, { ...C0, az: C0.az - 0.22 + 0.44 * u });
    let fx = null, dirty = false;
    for (const [pi, P] of PASS.entries()) {
      if (t >= P.t[0] - 0.12 && cur < pi) {
        cur = pi; prevXZ = null;
        if (pi > 0) { await page.touchscreen.tap(card[P.tool].x, card[P.tool].y); taps.push([card[P.tool].x, card[P.tool].y, t]); }
        await ev(([tool, sz]) => { const v = window.__v2; v.selectTool(tool); v.setSize(sz); v.dock.setTray(true); }, [P.tool, P.size]);
      }
      if (t >= P.t[0] && t <= P.t[1] + 1e-6) {
        const [x, z] = along(P.path, clamp01((t - P.t[0]) / (P.t[1] - P.t[0])));
        const sp = await scr(page, x, 0.3, z);
        await page.mouse.move(sp.x, sp.y);
        fx = sp;
        const seg = prevXZ ? 8 : 1;
        for (let q = 1; q <= seg; q++) { const px = prevXZ ? lerp(prevXZ[0], x, q / seg) : x, pz = prevXZ ? lerp(prevXZ[1], z, q / seg) : z; for (const c of P.cells) if (g[c.k] !== PINE.grid[c.k] && (c.x - px) ** 2 + (c.z - pz) ** 2 <= P.R * P.R) { g[c.k] = PINE.grid[c.k]; dirty = true; } }
        prevXZ = [x, z];
        if (t + 1 / FPS > P.t[1]) for (const c of P.cells) if (g[c.k] !== PINE.grid[c.k]) { g[c.k] = PINE.grid[c.k]; dirty = true; }
      }
    }
    if (dirty) await ev((arr) => window.__rebuild(arr), Array.from(g));
    if (t > PASS[3].t[1] + 0.02) await page.mouse.move(W * 0.5, H * 0.99);
    const rip = taps.filter(([, , tt]) => t - tt >= 0 && t - tt <= 0.5).map(([x, y, tt]) => [x, y, (t - tt) / 0.5]);
    await ov(page, (F, [fx, rip]) => { for (const [x, y, p] of rip) F.tap(x, y, { a: Math.max(0, 1 - p * 1.4), p }); if (fx) F.tap(fx.x, fx.y, { a: 0.9 }); }, [fx, rip]);
    await advance(page);
    await grab(page, dir, i);
  }
  const q = await ev(() => Array.from(window.__v2.quantize()));
  let miss = 0; for (let k = 0; k < PINE.grid.length; k++) if (q[k] !== PINE.grid[k]) miss++;
  SEG.S04 = { t0: 11, t1: 15.5, n, groundMismatch: miss, pass: Object.fromEntries(PASS.map((P) => [P.tool, [+(11 + P.t[0]).toFixed(3), +(11 + P.t[1]).toFixed(3)]])) }; save();
  await page.close();
}

// ———————————————— S05 15.5–20：摆东西（界面保留）：零碎几件快进冒出来；小松（大）、雪人、路灯（落在雪人旁，雪人被照暖）、礼物盒从托盘一件件按进罩子；缓推到罩子近景 ————————————————
if (want('S05')) {
  // 盒子 = _box.mjs 去掉星（星在第 8 镜才挂）。主角四件用真工具点进去，落地后按原盒的大小定（setPropSize，不进撤销）
  const isBig = (p) => p.step === 5 && ['tree', 'lights', 'bird'].includes(p.kind);
  const FEAT = [
    { kind: 'tree', step: 5, r: 3.45, size: { s: 1.6, w: 1, h: 1 } },
    { kind: 'snowman', step: 21, r: 4.14, size: { s: 1.32, w: 1, h: 1 } },
    { kind: 'lamp', step: 20, r: 3.75, size: null },
    { kind: 'gift', step: 7, r: 2.76, size: { s: 1.16, w: 1, h: 1 } },
  ];
  const featKey = (p) => FEAT.some((f) => f.kind === p.kind && f.step === p.step && Math.abs(f.r - p.r) < 0.05);
  const minor = BASE_PROPS.concat([LAMP2]).filter((p) => !isBig(p) && !featKey(p));
  const hung = BASE_PROPS.filter((p) => p.step === 5 && (p.kind === 'lights' || p.kind === 'bird'));
  const { page, ev } = await makePage(enc(minor), { keepUi: true });
  const rect = (sel) => ev((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  const tabD = await rect('#ui .tab[data-cat="decor"]');
  await page.touchscreen.tap(tabD.x, tabD.y); await sleep(1500);
  await ev(() => { const v = window.__v2; v.dock.setTray(true); v.dock.collapse = () => {}; v.resetView(); }); await sleep(1500);
  const wide = await camNow(ev), fov0 = await fovOf(ev);
  const cards = {}; for (const k of ['tree', 'snowman', 'lamp', 'gift', 'lights', 'bird']) cards[k] = await rect(`#ui .pc[data-tool="${k}"]`);
  await ev(() => { for (const p of window.__v2.props) p.g.visible = false; });
  await freeze(page);
  const minorIds = await ev(() => window.__v2.props.map((p) => p.id));
  const dir = frameDir('S05'), n = nF(15.5, 20);
  const T_MINOR = [0.08, 0.06];   // 起点、间隔
  const TT = [1.15, 2.05, 2.85, 3.65];   // 四件主角落下的时刻
  const CA = { ...wide, dist: wide.dist * 0.72, pol: wide.pol - 0.1, ty: wide.ty - 0.6 };
  const CB = { ...wide, dist: wide.dist * 0.5, pol: wide.pol - 0.02, ty: wide.ty + 0.6 };
  const landed = [], taps = [];
  let fi = 0, hangAt = null;
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = sm(t / 4.5);
    await setCam(page, { ...lerpCam(CA, CB, u), fov: fov0 });
    // 零碎几件：快进冒出来
    const due = minorIds.filter((id, k) => Math.abs(t - (T_MINOR[0] + k * T_MINOR[1])) < 0.5 / FPS);
    if (due.length) await ev((ids) => { for (const p of window.__v2.props) if (ids.includes(p.id)) { p.g.visible = true; p.t = 0; } }, due);
    // 主角：点托盘卡片 → 按进罩子
    if (fi < FEAT.length && t >= TT[fi] - 0.35 && !taps.some((q) => q[3] === `c${fi}`)) { await ev(() => { const v = window.__v2; v.dock.setCat('decor'); v.dock.setTray(true); }); const c = await rect(`#ui .pc[data-tool="${FEAT[fi].kind}"]`); await page.touchscreen.tap(c.x, c.y); taps.push([c.x, c.y, t, `c${fi}`]); await ev(() => window.__v2.dock.setTray(true)); }
    if (fi < FEAT.length && t >= TT[fi]) {
      const f = FEAT[fi], [x, z] = wpos(f.step, f.r), sp = await scr(page, x, 0, z);
      await ev((k) => window.__v2.selectTool(k), f.kind);   // 卡片已经点过；再确认一次手里拿的是它
      await page.touchscreen.touchStart(sp.x, sp.y); await page.touchscreen.touchEnd();
      const id = await ev(([kind, size]) => { const v = window.__v2, p = [...v.props].reverse().find((q) => q.type === kind && !q.dying); if (p && size) v.setPropSize(p.id, size, false); return p ? p.id : null; }, [f.kind, f.size]);
      taps.push([sp.x, sp.y, t, `p${fi}`]); landed.push([f.kind, +(15.5 + t).toFixed(3), id]);
      if (f.kind === 'tree') hangAt = t + 0.55;
      await ev(() => { window.__v2.selectTool('look'); window.__v2.dock.setTray(true); });
      fi++;
    }
    if (hangAt != null && t >= hangAt) {   // 灯串、小鸟挂回大松（真工具点在树 62% 高处，树长好之后）
      hangAt = null;
      const tr = (await propsOf(page)).find((q) => q.type === 'tree' && q.step === 5);
      for (const hk of ['lights', 'bird']) { await ev((k) => window.__v2.selectTool(k), hk); const tp = await scr(page, tr.x, tr.y + tr.h * 0.62, tr.z); await page.touchscreen.touchStart(tp.x, tp.y); await page.touchscreen.touchEnd(); }
      await ev(() => { const v = window.__v2; v.selectTool('look'); v.dock.setCat('decor'); v.dock.setTray(true); });
    }
    const rip = taps.filter(([, , tt]) => t - tt >= 0 && t - tt <= 0.5).map(([x, y, tt]) => [x, y, (t - tt) / 0.5]);
    await ov(page, (F, rip) => { for (const [x, y, p] of rip) F.tap(x, y, { a: Math.max(0, 1 - p * 1.4), p }); }, rip);
    await advance(page);
    await grab(page, dir, i);
  }
  const end = await ev(() => window.__v2.props.filter((p) => !p.dying).map((p) => `${p.type}@${p.step}/${p.g.userData.size ? '' : ''}`));
  const r = await ev(() => window.__v2.getResult().reactions.map((x) => x.key));
  SEG.S05 = { t0: 15.5, t1: 20, n, landed, props: end.length, n17: r.filter((k) => k.startsWith('N17')) }; save();
  await page.close();
}

// ———————————————— S06 20–25：摆在哪，就唱在哪：贴着金铃弧，跟着转盘横移；连续四件被弹到（铃闪 + 摆 + 落光 + 大音符） ————————————————
if (want('S06')) {
  const { page, ev } = await makePage(enc([...BASE_PROPS, LAMP2]));
  await ev(() => { const v = window.__v2; v.stage.setState('playing'); });
  await freeze(page);
  const pres = await ev(() => window.__v2.presOff);
  await ev((p) => window.__v2.spinTo(25 - p), pres);
  const MA = 25 * BEAT_A, [mx, mz] = await toBox(page, Math.cos(MA), Math.sin(MA)), mer = Math.atan2(mx, mz);
  const fov0 = await fovOf(ev);
  const SPIN = [16.4 - pres, 26.6 - pres];
  await ev((s) => window.__v2.spinTo(s), SPIN[0]); await advance(page);
  const dir = frameDir('S06'), n = nF(20, 25);
  const hits = new Map();
  const rr = 4.2;
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = sm(t / 5);
    const spin = lerp(SPIN[0], SPIN[1], t / 5), prev = i ? lerp(SPIN[0], SPIN[1], (t - 1 / FPS) / 5) : spin;
    await ev((s) => { const v = window.__v2; if (v.music && !v.music.__p) { v.music.pos = () => window.__spin; v.music.__p = 1; } window.__spin = s; v.stage.setState('playing'); v.spinTo(s); }, spin);
    await setCam(page, { az: mer + lerp(1.05, 0.62, u), pol: lerp(1.3, 1.26, u), dist: lerp(38, 33, u), tx: rr * Math.sin(mer), ty: lerp(6.3, 5.6, u), tz: rr * Math.cos(mer), fov: fov0 * 0.75 });
    const ps = await propsOf(page);
    for (const p of ps) {
      if (['lights', 'bird', 'star'].includes(p.type)) continue;
      if (!hits.has(p.id) && prev + pres < p.step && spin + pres >= p.step) { hits.set(p.id, t); await ev((id) => { const v = window.__v2, q = v.props.find((o) => o.id === id); v.stage.hit({ obj: q.g, kind: q.type, band: q.band, when: v.audio.now() }); }, p.id); }
    }
    const tops = [];
    for (const p of ps) {
      if (['lights', 'bird', 'star'].includes(p.type)) continue;
      const s = await scr(page, p.x, p.y + p.h + 0.45, p.z);
      if (s.x < -40 || s.x > W + 40 || s.y < -40 || s.y > H + 40) continue;
      const hT = hits.has(p.id) ? t - hits.get(p.id) : null;
      let k = 0.45, sc = 1.2;
      if (hT != null && hT >= 0 && hT < 1.4) { const e = Math.exp(-hT / 0.5); k = 0.45 + 0.55 * e; sc = 1.4 + 1.6 * e; }
      tops.push([s.x, s.y, k, sc]);
    }
    const txt = fadeIO(t, 0.5, 4.5, 0.4, 0.4);
    await ov(page, (F, [tops, txt]) => { for (const [x, y, k, s] of tops) F.note(x, y, { k, s }); if (txt > 0) F.frost('摆在哪，就唱在哪', { x: innerWidth / 2, y: 118, size: 30, a: txt }); }, [tops, txt]);
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.S06 = { t0: 20, t1: 25, n, hits: [...hits].map(([id, t]) => [id, +(20 + t).toFixed(3)]) }; save();
  await page.close();
}

// ———————————————— S07 25–28：拧钥匙：钥匙特写缓缓拉出到整只盒子；霜字「拧一下」 ————————————————
if (want('S07')) {
  const { page, ev } = await makePage(enc([...BASE_PROPS, LAMP2]));
  await ev(() => window.__v2.resetView()); await sleep(1200);
  const wide = await camNow(ev), fov0 = await fovOf(ev);
  await freeze(page);
  const kw = await ev(() => { const v = window.__v2, V = v.camera.position.constructor; return v.key.getWorldPosition(new V()).toArray(); });
  const kb = await boxPt(page, kw[0], kw[1], kw[2]);
  const CK = { az: kb.az - 0.05, pol: 1.27, dist: 26, tx: kb.bx * 0.97, ty: kb.by + 2.2, tz: kb.bz * 0.97, fov: fov0 * 0.85 };
  const CW = { ...wide, az: wide.az + 0.25, fov: fov0 };
  const dir = frameDir('S07'), n = nF(25, 28), WIND = 0.25;
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = sm((t - 0.2) / 2.8);
    await setCam(page, lerpCam(CK, CW, u));
    if (Math.abs(t - WIND) < 0.5 / FPS) await ev(() => window.__v2.autoWind());
    const ks = await ev(() => window.__v2.keyScreen());
    const a = clamp01((t - 0.02) / 0.15) * clamp01((1.5 - t) / 0.3);
    const p = t >= WIND && t < 1.5 ? ((t - WIND) % 0.3) / 0.3 : null;
    const txt = fadeIO(t, 0.15, 2.4, 0.3, 0.35);
    await ov(page, (F, [ks, a, p, txt]) => { if (a > 0.01) F.tap(ks.x + 2, ks.y + 30, { a, p }); if (txt > 0) F.frost('拧一下', { x: innerWidth * 0.5, y: 150, size: 40, dark: true, a: txt }); }, [ks, a, p, txt]);
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.S07 = { t0: 25, t1: 28, n, wind: 25 + WIND }; save();
  await page.close();
}

// ———————————————— S08 28–33：手指把星放上树顶；从树根沿树缓缓上升，停在星上；霜字「放对了，会有奇观」 ————————————————
if (want('S08')) {
  const { page, ev } = await makePage(enc(FULL_PROPS.filter((p) => p !== STAR)), { bg: 0 });
  await ev(() => window.__v2.selectTool('star')); await sleep(800);
  await freeze(page);
  const tree = (await propsOf(page)).find((p) => p.type === 'tree' && p.step === 5);
  const tb = await boxPt(page, tree.x, 0, tree.z);
  const fov0 = await fovOf(ev);
  const dir = frameDir('S08'), n = nF(28, 33);
  const PRESS = 1.0, REL = 1.3;
  let crown = null; const prog = [];
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = sm(t / 5);
    await setCam(page, { az: tb.az - 0.45 + 0.12 * u, pol: lerp(1.26, 1.38, u), dist: lerp(46, 31, u), tx: tb.bx, ty: lerp(tree.h * 0.3, tree.h * 0.92, u), tz: tb.bz, fov: fov0 * 0.6 });
    if (i === Math.round(PRESS * FPS)) { for (const f of [0.62, 0.56, 0.5, 0.45]) { crown = await scr(page, tree.x, tree.y + tree.h * f, tree.z); const h = await ev(([x, y]) => window.__v2.hitTest(x, y), [crown.x, crown.y]); if (crown.y > 120 && crown.y < H - 200 && h.prop != null) break; } await page.touchscreen.touchStart(crown.x, crown.y); }
    if (t > PRESS && t < REL && crown) await page.touchscreen.touchMove(crown.x + 1, crown.y);
    if (i === Math.round(REL * FPS)) { await page.touchscreen.touchEnd(); await ev(() => window.__v2.selectTool('look')); SEG.S08hung = await ev(() => window.__v2.getResult().wonders.map((w) => w.key)); }
    const fa = t < PRESS - 0.25 ? 0 : t < REL + 0.1 ? clamp01((t - PRESS + 0.25) / 0.2) : clamp01(1 - (t - REL - 0.1) / 0.25);
    const fp = crown || (await scr(page, tree.x, tree.y + tree.h * 0.62, tree.z));
    const txt = fadeIO(t, 0.05, 2.3, 0.3, 0.35);
    await ov(page, (F, [c, fa, p, txt]) => { if (fa > 0.01) F.tap(c.x, c.y, { a: fa, p }); if (txt > 0) F.frost('放对了，会有奇观', { x: innerWidth / 2, y: 130, size: 31, dark: true, a: txt }); }, [fp, fa, t >= REL ? (t - REL) / 0.55 : null, txt]);
    await advance(page);
    const pr = await ev(() => { const f = window.__v2.ctx.fx; const p = f && f.progress ? f.progress() : null; return p ? p.key + ':' + (+p.u).toFixed(2) : null; });
    if (i % 6 === 0) prog.push([+(28 + t).toFixed(2), pr]);
    await grab(page, dir, i);
  }
  SEG.S08 = { t0: 28, t1: 33, n, star: 28 + REL, prog }; save();
  await page.close();
}

// ———————————————— S09 33–38：树下的礼物盒在铃铛光下打开（低机位、不挡），随后缓缓后拉成全景：整只盒子发着光转 ————————————————
if (want('S09')) {
  const { page, ev } = await makePage(FULL, { bg: 0 });
  await ev(() => window.__v2.resetView()); await sleep(1200);
  const wide = await camNow(ev), fov0 = await fovOf(ev);
  await freeze(page);
  await ev(() => { window.__gift = []; window.__v2.bus.on('gift:open', (e) => window.__gift.push({ id: e.id, t: window.__clock.now })); window.__v2.autoWind(); });
  const g = (await propsOf(page)).find((q) => q.type === 'gift' && q.step === 7);
  for (let k = 0; k < 2000; k++) { const pos = await ev(() => window.__v2.music.pos(window.__v2.audio.now())); if (pos >= g.step - 1.25) break; await run(page, 33.333, 33.333); }
  const dir = frameDir('S09'), n = nF(33, 38);
  let openedAt = null;
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = sm((t - 1.5) / 3.5);
    const b = await boxPt(page, g.x, 0, g.z);
    const close = { az: b.az + Math.PI - 0.45 + 0.05 * clamp01(t / 1.5), pol: 1.32, dist: lerp(14.5, 13.2, clamp01(t / 1.5)), tx: b.bx, ty: 0.7, tz: b.bz, fov: fov0 * 0.7 };
    const far = { ...wide, az: b.az + Math.PI - 0.45 + 0.3, pol: wide.pol - 0.05, fov: fov0 };
    await setCam(page, lerpCam(close, far, u));
    await advance(page);
    if (openedAt == null) { const o = await ev((id) => window.__gift.find((e) => e.id === id) || null, g.id); if (o) openedAt = t; }
    await grab(page, dir, i);
  }
  SEG.S09 = { t0: 33, t1: 38, n, openedAt: openedAt != null ? +(33 + openedAt).toFixed(3) : null }; save();
  await page.close();
}

// ———————————————— S10 38–42.5：雪往盒子旁聚拢，聚成小指挥站稳，头上挂真实小签「这只盒子像你」；缓推 ————————————————
const P1CAM = (vis) => ({ az: vis.az + 0.25, pol: 1.32, dist: 34, tx: vis.bx, ty: vis.by + 1.7, tz: vis.bz });
if (want('S10')) {
  const { page, ev } = await makePage(FULL);
  await ev(() => window.__v2.resetView()); await sleep(1200);
  await warmVisitor(ev);
  await freeze(page);
  await summon(ev);
  await run(page, 250);
  const dir = frameDir('S10'), n = nF(38, 42.5);
  let vis = null;
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    const v2 = (await visitorBox(page)) || vis; if (v2) vis = v2;
    if (vis) await setCam(page, { ...P1CAM(vis), dist: lerp(40, 30, sm(t / 4.5)), ty: vis.by + lerp(1.9, 1.5, sm(t / 4.5)) });
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.S10 = { t0: 38, t1: 42.5, n, vis }; save();
  fs.writeFileSync(path.join(OUT, 'p1cam.json'), JSON.stringify(vis));
  await page.close();
}

// ———————————————— S11 42.5–47：四宫格（每格 540×960 单独拍）：左上 = 小指挥这只；另外三只 = 炉边小夜 / 糖梅花园 / 雪原，各自的居民站在旁边；四格同时极慢推近 ————————————————
const CELLS = [
  { name: 'S11a', code: () => FULL, store: null },
  { name: 'S11b', code: () => PRESET('hearth') },
  { name: 'S11c', code: () => PRESET('garden') },
  { name: 'S11d', code: () => PRESET('snowmen') },
];
if (want('S11')) {
  const pineRef = PRESET('pine');
  for (const cell of CELLS) {
    const s = await openSeg(browser, { seen: true, vw: 540, vh: 960, dpr: 1, store: cell.name === 'S11a' ? null : { 'mb.v2.startRef': pineRef } });
    const { page, ev } = s;
    await ev((c) => window.__v2.applyCode(c), cell.code()); await sleep(3500);
    if (cell.name !== 'S11a') await ev((c) => localStorage.setItem('mb.v2.startRef', c), pineRef);
    await hide(page, CHROME + ', #pz-tag'); await ev(() => { window.__v2.camDir.update = () => {}; window.__film.clear(); });
    await ev(() => window.__v2.resetView()); await sleep(1200);
    await warmVisitor(ev);
    await summon(ev); await sleep(3000);
    const vis = await visitorBox(page);
    const code = await ev(() => window.__v2.persona.visitor && window.__v2.persona.visitor.code);
    const wide = await camNow(ev);
    await freeze(page);
    const dir = frameDir(cell.name), n = nF(42.5, 47);
    const C0 = vis ? { az: vis.az + 0.7, pol: 1.3, dist: wide.dist * 0.5, tx: vis.bx * 0.62, ty: vis.by + 2.4, tz: vis.bz * 0.62 } : { ...wide };
    for (let i = 0; i < n; i++) {
      const t = i / FPS;
      await setCam(page, { ...C0, dist: C0.dist * lerp(1.0, 0.9, sm(t / 4.5)) });
      await advance(page);
      await page.screenshot({ path: path.join(dir, String(i).padStart(4, '0') + '.jpg'), type: 'jpeg', quality: 94, optimizeForSpeed: true });
    }
    SEG[cell.name] = { t0: 42.5, t1: 47, n, resident: code };
    save();
    await page.close();
  }
  // 横跨四格的霜字：透明底单独出一张（组装时叠上去，雾带在组装里做）
  const pg = await browser.newPage();
  await pg.setViewport({ width: W, height: H, deviceScaleFactor: 2 });
  await pg.setContent('<html><body style="margin:0;background:transparent"></body></html>');
  await pg.addScriptTag({ content: fs.readFileSync(path.join(ROOT, 'src/v2/shots/p28-film/_overlay.js'), 'utf8') });
  await pg.evaluate(() => window.__film.frost('每一只，都只像一个人', { x: innerWidth / 2, y: innerHeight / 2, size: 36, fog: false }));
  await pg.screenshot({ path: path.join(OUT, 'S11_frost.png'), omitBackground: true });
  await pg.close();
}

// ———————————————— S12 47–51：干净的信纸（整张不裁，字大），信纸上缓推 → 折信、滴蜡 → 蜡封特写，铜印压下（音乐在这一刻骤停） ————————————————
if (want('S12')) {
  const VW = 320, VH = 569, DPR = 4.3;   // 截图 1376×2446
  const { page, ev } = await makePage(FULL, { vw: VW, vh: VH, dpr: DPR });
  await ev((L) => window.__v2.setLetter(L), LETTER);
  await ev(() => window.__v2.ritual.openWrite()); await sleep(1500);
  await ev(() => { const b = [...document.querySelectorAll('#rt-stage button, #rt-write button')].find((q) => /「树」/.test(q.textContent)); if (b) b.click(); });
  await sleep(800);
  await freeze(page);
  const HOLD = 2.05, SPEED = 2.15;
  await ev(() => { const s = document.createElement('style'); s.textContent = '#rt-write .rt-frame, #rt-write .rt-acts, #rt-write .rt-note, #rt-write .pcard-h { transition: none !important; opacity: 0 !important; visibility: hidden !important; }'; document.head.appendChild(s); });
  await ev((ms) => {
    window.__v2.ritual.seal();
    for (const e of document.querySelectorAll('#rt-stage *')) if (e.children.length === 0 && /^(换一面|换一首)$/.test((e.textContent || '').trim())) e.style.visibility = 'hidden';
    window.__clock.delayTimers(ms);
  }, HOLD * 1000);
  const sr = await ev(() => { const e = document.querySelector('#rt-stage .rt-sheet') || document.querySelector('#rt-stage > *'); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const dir = frameDir('S12'), n = nF(47, 51);
  const marks = {}, zoom = [];
  const ecx = VW / 2, ecy = Math.min(VH * 0.5, sr.y + sr.h * 0.55);
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    await advance(page, DT * (t >= HOLD ? SPEED : 1));
    const T = await ev(() => ({ ...window.__v2.ritual.timeline }));
    for (const k of Object.keys(T)) if (marks[k] == null) marks[k] = +(47 + t + 1 / FPS).toFixed(3);
    await grab(page, dir, i);
    // 信纸：1.0 → 1.07 缓推（整张信纸始终在画面里）；折信时缓回；滴蜡起推到蜡封特写
    let z, cx, cy;
    if (t < HOLD) { const u = sm(t / HOLD); z = lerp(1.0, 1.07, u); cx = lerp(VW / 2, sr.x + sr.w / 2, u); cy = lerp(VH / 2, sr.y + sr.h / 2, u); }
    else { const a = sm((t - HOLD) / 0.45), b = sm((t - HOLD - 0.9) / 0.9); z = lerp(lerp(1.07, 1.0, a), 1.27, b); cx = lerp(lerp(sr.x + sr.w / 2, VW / 2, a), ecx, b); cy = lerp(lerp(sr.y + sr.h / 2, VH / 2, a), ecy, b); }
    zoom.push([+z.toFixed(4), +(cx * DPR).toFixed(1), +(cy * DPR).toFixed(1)]);
  }
  SEG.S12 = { t0: 47, t1: 51, n, hold: HOLD, speed: SPEED, marks, press: marks.press, zoom, sheet: sr }; save();
  await page.close();
}

// ———————————————— S13a 51–52.4：和开头同一只信封打开（这次不留字），推进信封 ————————————————
if (want('S13')) {
  const { page, seal, cx, ey } = await envelopePage({ hideTitle: true });
  const dir = frameDir('S13a'), n = nF(51, 52.4), TAP = 0.32, zoom = [];
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    if (Math.abs(t - TAP) < 0.5 / FPS) await page.touchscreen.tap(seal.x, seal.y);
    const a = clamp01((t - 0.02) / 0.15) * (t < TAP + 0.12 ? 1 : clamp01(1 - (t - TAP - 0.12) / 0.2));
    const p = t >= TAP ? (t - TAP) / 0.5 : null;
    await ov(page, (F, [x, y, a, p]) => { if (a > 0.01 || (p != null && p <= 1)) F.tap(x + 3, y + 4, { a, p }); }, [seal.x, seal.y, a, p]);
    await page.evaluate((ms) => window.__clock.advance(ms, false), DT * (t > TAP ? 1.3 : 1));
    await grab(page, dir, i);
    zoom.push([+lerp(1.2, 1.5, sm(t / 1.4)).toFixed(4), +(cx * EV_DPR).toFixed(1), +(ey * EV_DPR).toFixed(1)]);
  }
  SEG.S13a = { t0: 51, t1: 52.4, n, tap: 51 + TAP, zoom }; save();
  await page.close();
}
// ———————————————— S13b 52.4–57：同一只盒子在 TA 的桌上唱到最后，小指挥雪聚成守盒人（真实小签「这只盒子的守盒人」）；罩子近景缓缓拉成全景 ————————————————
if (want('S13')) {
  const { page, ev } = await makePage(null, { url: `${BASE}?${QS}#${GIFT}` });
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 60000 }); await sleep(1200);
  await ev(() => window.__v2.ritual.unseal()); await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 }); await sleep(500);
  await ev(() => window.__v2.ritual.putAway()); await sleep(2200);
  await ev(() => { window.__v2.camDir.update = () => {}; });
  const wide = await camNow(ev), fov0 = await fovOf(ev);
  await freeze(page);
  await ev(() => { window.__g = null; window.__v2.bus.on('guard:shown', () => { window.__g = window.__clock.now; }); window.__v2.autoWind(); });
  // 快进到唱完前约 1.1 s
  for (let k = 0; k < 4000; k++) { const s = await ev(() => { const v = window.__v2, sg = v.music.song; return sg ? { pos: v.music.pos(v.audio.now()), end: sg.end } : null; }); if (s && s.pos >= s.end - 0.35) break; await run(page, 200, 100); }
  await run(page, 500, 33.3);   // 再走半秒：守盒人和小签早一点出来（小签要停够 2 秒）
  const dir = frameDir('S13b'), n = nF(52.4, 57);
  const CN = { ...wide, dist: wide.dist * 0.55, pol: wide.pol - 0.06, ty: wide.ty + 1.4 };
  const CF = { ...wide, dist: wide.dist * 1.02, az: wide.az + 0.18 };
  let guard = null;
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    await setCam(page, { ...lerpCam(CN, CF, sm(t / 4.6)), fov: fov0 });
    await advance(page);
    if (guard == null) { const g = await ev(() => window.__g); if (g) guard = t; }
    await grab(page, dir, i);
  }
  SEG.S13b = { t0: 52.4, t1: 57, n, guard: guard != null ? +(52.4 + guard).toFixed(3) : null }; save();
  await page.close();
}

// ———————————————— S14 57–60：空罩子，片名浮出；极慢推近 ————————————————
if (want('S14')) {
  const { page, ev } = await makePage(enc([]));
  const E = await emptyGrid(ev); await ev((c) => window.__v2.applyCode(c), encGrid(E, [])); await sleep(2000);
  await ev(() => window.__v2.resetView()); await sleep(1500);
  const wide = await camNow(ev);
  await freeze(page);
  const dir = frameDir('S14'), n = nF(57, 60);
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    await setCam(page, { ...wide, dist: wide.dist * lerp(1.03, 0.95, sm(t / 3)) });
    const a = clamp01((t - 0.15) / 0.6), dk = clamp01((t - 0.05) / 0.5);
    await ov(page, (F, [a, dk]) => { F.dim(0.6 * dk, { grad: true }); if (a > 0) F.endcard({ y: 0.44, a, rise: (1 - a) * 12, lines: ['拧给你听', '圣诞快乐', '圣诞前，做一只送给 TA · 链接在评论区'] }); }, [a, dk]);
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.S14 = { t0: 57, t1: 60, n }; save();
  await page.close();
}
await browser.close();
console.log(JSON.stringify(SEG, (k, v) => (k === 'zoom' ? undefined : v)).slice(0, 4000));
