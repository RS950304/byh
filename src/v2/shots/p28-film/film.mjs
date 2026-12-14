// [p28·成片] 40 秒竖屏短片的确定性逐帧拍摄：每一镜一段（各开一页），页面时钟冻结后按 1/FPS 推进、机位按关键帧、
//   事件（笔刷 / 摆件 / 钥匙 / 星 / 礼物 / 人格 / 封存 / 收礼）按时间线触发，合成层（_overlay.js）每帧重画后一起截。
//   node src/v2/shots/p28-film/film.mjs [--only=K2,B2] [FPS=30 环境变量]
//   产出：docs/宣传短片/成片/_frames/<段>/NNNN.jpg + _frames/segments.json（每段的起止、帧数、关键时刻）
import fs from 'node:fs';
import path from 'node:path';
import { launch, openSeg, hide, freeze, advance, run, setCam, toBox, grab, frameDir, lerp, ease, easeOut, lerpCam, sleep, ROOT, FPS, DT, W, H, BASE, QS, CHROME } from './_film.mjs';
import { FULL, GIFT, enc, encGrid, GREEN_GRID, PINE, FULL_PROPS, BASE_PROPS, STAR, LAMP2, LETTER, cellsOf, C } from './_box.mjs';

const only = ((process.argv.find((a) => a.startsWith('--only=')) || '').slice(7)).split(',').filter(Boolean);
const want = (k) => !only.length || only.includes(k);
const OUT = path.join(ROOT, 'docs/宣传短片/成片/_frames'); fs.mkdirSync(OUT, { recursive: true });
const segFile = path.join(OUT, 'segments.json');
const SEG = fs.existsSync(segFile) ? JSON.parse(fs.readFileSync(segFile, 'utf8')) : {};
const save = () => fs.writeFileSync(segFile, JSON.stringify(SEG, null, 1));
const TYPES = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/v2/persona/types.json'), 'utf8'));
const nF = (a, b) => Math.round((b - a) * FPS);
const TAU = Math.PI * 2, BEAT_A = TAU / 32;
const wpos = (step, r) => [r * Math.cos(step * BEAT_A), r * Math.sin(step * BEAT_A)];
const clamp01 = (u) => Math.max(0, Math.min(1, u));
const fadeIO = (t, a, b, fi = 0.25, fo = 0.3) => clamp01((t - a) / fi) * clamp01((b - t) / fo);
const browser = await launch();

/** 共用：一页做的状态的盒子，藏工具栏，关掉自动运镜（拍片机位每帧自己写） */
async function makePage(code, { seen = true, keepUi = false, url, bg = null, camDirOff = true, vw, vh, dpr } = {}) {
  const s = await openSeg(browser, { seen, url, ...(vw ? { vw, vh, dpr } : {}) });
  if (code) await s.ev((c) => window.__v2.applyCode(c), code);
  await sleep(2600);
  if (bg != null) { await s.ev((bg) => window.__v2.setLook({ bg }), bg); await sleep(2600); }
  await hide(s.page, keepUi ? '#helpbtn, #toast, #howto, #invite, #sgtip, #sealcta, #dragchip, #placechip, #facechip, #rz, #sizecard, #recv-now' : CHROME);
  await s.ev(() => { const v = window.__v2; v.camDir.update = () => {}; window.__film.clear(); });
  return s;
}
let EMPTY = null;
/** 真正的空盘 = 应用里「清空」之后的地面（K3 的终点、B1 的起点同一块） */
async function emptyGrid(ev) { if (!EMPTY) { const code = await ev(() => { window.__v2.clear(); return window.__v2.encode(); }); EMPTY = C.decodeBox3(code).box.grid; } return EMPTY; }
const ov = (page, fn, arg) => page.evaluate(new Function('arg', `const F = window.__film; F.clear(); (${fn})(F, arg);`), arg);
/** 屏幕坐标：世界点 */
const scr = (page, x, y, z) => page.evaluate(([x, y, z]) => window.__v2.worldScreen(x, y, z), [x, y, z]);
/** 世界点的盒子坐标 + 方位（盒子在转时每帧要重算） */
const boxPt = async (page, x, y, z) => { const [bx, bz] = await toBox(page, x, z); return { bx, by: y, bz, az: Math.atan2(bx, bz) }; };
const propsOf = (page) => page.evaluate(() => window.__v2.props.filter((p) => !p.dying).map((p) => ({ id: p.id, type: p.type, step: p.step, x: p.x, z: p.z, y: p.g.position.y, h: (p.g.userData.height || 1) * p.g.scale.y })));

// ———————————————————————————————— K1 0.0–1.2：收礼信封（加载屏），放大；指尖落在蜡封上，0.9 s 点下去 ————————————————————————————————
// 放大的做法：窄一点的 CSS 视口（360×640）+ 高像素比 3.45 → 截图 1242×2208，信封、字一起按真实布局变大（拆信时信纸挪进另一层也不会「缩回去」）；
//   组装时再按每帧的 zoom 裁到 1080×1920（信封阶段 1.15 倍 → 信封约占画面宽 78%；信纸升起来时缓回 1.0，整张信纸放得下）。
const EV_W = 320, EV_H = 569, EV_DPR = 3.88;   // 截图 1242×2208
async function envelopePage() {
  const s = await openSeg(browser, { url: `${BASE}?${QS}&ff=invite#${GIFT}`, waitReady: false, vw: EV_W, vh: EV_H, dpr: EV_DPR });
  await s.page.waitForFunction(() => document.querySelector('#boot .bt-env.tap'), { timeout: 240000, polling: 100 });
  await sleep(900);
  const geo = await s.ev(() => {
    for (const e of document.querySelectorAll('#boot *')) if ((e.children.length === 0 && /打开盒子|第一次打开/.test(e.textContent)) || /bar|prog/.test(e.className || '')) e.style.visibility = 'hidden';
    const r = document.querySelector('#boot .bt-env').getBoundingClientRect();
    const t = document.querySelector('#boot .bt-title'); const rt = t ? t.getBoundingClientRect() : r;
    return { seal: { x: r.x + r.width / 2, y: r.y + r.height * 0.5 }, cx: r.x + r.width / 2, cy: (r.y + rt.bottom) / 2, w: r.width };
  });
  await freeze(s.page);
  return { ...s, ...geo };
}
async function segEnvelope(name, t0, t1, { tapAt, fingerFrom, cover = false, speedAfter = 1 }) {
  const { page, seal, cx, cy, w } = await envelopePage();
  const dir = frameDir(name), n = nF(t0, t1);
  const Z = 1.15, ZR = 1.1, rise = tapAt + 0.86 / speedAfter;      // 信纸开始升起（拆信动画 860 ms 处）；读信时 1.1 倍（整张信纸仍在画面里）
  const zoom = [];
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    if (Math.abs(t - tapAt) < 0.5 / FPS) await page.touchscreen.tap(seal.x, seal.y);
    const a = clamp01((t - fingerFrom) / 0.2) * (t < tapAt + 0.12 ? 1 : clamp01(1 - (t - tapAt - 0.12) / 0.25));
    const p = t >= tapAt ? (t - tapAt) / 0.55 : null;
    await ov(page, (F, [x, y, a, p]) => { if (a > 0.01 || (p != null && p <= 1)) F.tap(x + 3, y + 4, { a, p }); }, [seal.x, seal.y, a, p]);
    await advance(page, DT * (t > tapAt ? speedAfter : 1));
    await grab(page, dir, i);
    const u = ease(clamp01((t - rise) / 0.55));
    zoom.push([+lerp(Z, ZR, u).toFixed(4), +(lerp(cx, EV_W / 2, u) * EV_DPR).toFixed(1), +(lerp(cy, EV_H / 2, u) * EV_DPR).toFixed(1)]);
  }
  SEG[name] = { t0, t1, n, tapAt: t0 + tapAt, zoom, envW: w / EV_W * Z }; save();
  await page.close();
}
if (want('K1')) await segEnvelope('K1', 0, 1.2, { tapAt: 0.9, fingerFrom: 0.12, cover: true });

// ———————————————————————————————— K2 1.2–3.0：平安夜第 3 圈峰值，树梢特写（低机位往上看、长焦、背景压暗），慢推 ————————————————————————————————
if (want('K2')) {
  const { page, ev } = await makePage(FULL, { bg: 0 });
  await freeze(page);
  await ev(() => window.__v2.autoWind());
  const P0 = +(process.env.K2POS || 70);
  for (let k = 0; k < 400; k++) { await run(page, 500, 100); const pos = await ev(() => window.__v2.music.pos(window.__v2.audio.now())); if (pos >= P0) break; }
  await run(page, 0);
  const tree = (await propsOf(page)).find((p) => p.type === 'tree' && p.step === 5);
  const top = tree.y + tree.h;
  const dir = frameDir('K2'), n = nF(1.2, 3.0);
  const fov0 = await ev(() => window.__v2.camera.fov);
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1), b = await boxPt(page, tree.x, 0, tree.z);
    await setCam(page, { az: b.az + 0.3 - 0.07 * u, pol: 1.42, dist: lerp(42, 35, ease(u)), tx: b.bx, ty: top - 2.8 + 0.3 * u, tz: b.bz, fov: fov0 * 0.55 });
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.K2 = { t0: 1.2, t1: 3.0, n, P0, fov0 }; save();
  await page.close();
}

// ———————————————————————————————— K3 3.0–4.5：倒放。正着拍「空罩 → 雪坡池塘铺开 → 摆件一件件冒出来 → 平安夜」，帧序倒过来 ————————————————————————————————
if (want('K3')) {
  const { page, ev } = await makePage(enc([]));
  const E = await emptyGrid(ev);
  await ev((c) => window.__v2.applyCode(c), encGrid(E, [])); await sleep(1500);
  const n = nF(3.0, 4.5);
  // 地面渐变：按离池塘的远近排序，T_GRID 内铺完（倒放时就是地面一片片退回空盘）
  const order = []; for (let k = 0; k < PINE.grid.length; k++) if (PINE.grid[k] !== E[k]) { const j = Math.floor(k / C.GRID), i = k % C.GRID; const [x, z] = C.cellCenter(i, j); order.push([Math.hypot(x - 0.6, z - 4.3) + Math.sin(i * 1.7 + j * 2.3) * 0.6, k]); }
  order.sort((a, b) => a[0] - b[0]);
  const gridAt = (u) => { const g = new Uint8Array(E); const m = Math.round(order.length * u); for (let q = 0; q < m; q++) g[order[q][1]] = PINE.grid[order[q][1]]; return g; };
  const camA = await ev(() => { const v = window.__v2; v.resetView(); return null; });
  await sleep(1200);
  const wide = await ev(() => { const c = window.__v2.cam; return { az: c.az, pol: c.pol, dist: c.dist, tx: c.target.x, ty: c.target.y, tz: c.target.z }; });
  const CA = { ...wide, az: wide.az - 0.55, pol: 1.08, dist: wide.dist * 0.98, ty: wide.ty + 0.6 };
  const CB = { ...CA, dist: wide.dist * 0.86, pol: 1.14 };
  await freeze(page);
  const fwd = path.join(OUT, '_K3fwd'); fs.rmSync(fwd, { recursive: true, force: true }); fs.mkdirSync(fwd, { recursive: true });
  const T_GRID = 0.32, T_PROPS = 0.36, POP_DT = 0.055;
  // 冒出来的顺序（正放）：先石头、礼物、灯、雪人、后面那棵松，最后大松连同挂在它身上的灯串 / 小鸟 / 星；倒放时大松最先走
  const isBig = (p) => p.step === 5 && ['tree', 'lights', 'bird', 'star'].includes(p.type);
  const popOrder = (ps) => { const rank = { stone: 0, gift: 1, lamp: 2, snowman: 3, tree: 4 }; return ps.filter((p) => !isBig(p)).sort((a, b) => (rank[a.type] ?? 5) - (rank[b.type] ?? 5) || a.step - b.step); };
  let small = null, big = null, popped = new Set(), bigAt = null, wonderOn = false, gridDone = -1;
  for (let f = 0; f < n; f++) {
    const t = f / FPS, film = 3.0 + (n - 1 - f) / FPS;   // 这一帧倒放后在片子里的时刻
    if (t < T_GRID + 2 / FPS) { const g = Math.min(1, t / T_GRID); /* 第 0 帧 = 纯空盘（倒放后的最后一帧接 B1） */ await ev((code) => { window.__v2.applyCode(code); window.__v2.settle(); }, encGrid(gridAt(g), [])); }
    if (!small && t >= T_PROPS - 1e-6) {
      await ev((c) => window.__v2.applyCode(c), FULL);
      const ps = await propsOf(page); small = popOrder(ps); big = ps.filter(isBig);
      await ev(() => { const v = window.__v2; for (const p of v.props) p.g.visible = false; v.scene.traverse((o) => { if (/^wonder-/.test(o.name)) { o.userData.__film = o.layers.mask; o.layers.set(31); } }); });
    }
    if (small) {
      const due = [];
      small.forEach((p, k) => { if (!popped.has(p.id) && t >= T_PROPS + k * POP_DT) { popped.add(p.id); due.push(p.id); } });
      if (bigAt == null && t >= T_PROPS + small.length * POP_DT + 0.02) { bigAt = t; for (const p of big) due.push(p.id); }
      if (due.length) await ev((ids) => { for (const p of window.__v2.props) if (ids.includes(p.id)) { p.g.visible = true; p.t = 0; } }, due);
      if (!wonderOn && bigAt != null && t >= bigAt + 0.4) { wonderOn = true; await ev(() => { window.__v2.scene.traverse((o) => { if (o.userData.__film != null) o.layers.mask = o.userData.__film; }); }); }
    }
    await setCam(page, lerpCam(CA, CB, ease(f / (n - 1))));
    // 霜字：倒放后 3.55 s 起雾、3.75 s 出字（停到 5.5 s，B1 接着）
    const d = await ev(() => window.__v2.domeRect());
    const fogK = clamp01((film - 3.5) / 0.45), txt = clamp01((film - 3.7) / 0.35);
    await ov(page, (F, [d, fogK, txt]) => { if (fogK > 0) F.fog(d.cx, d.cy + d.r * 0.05, d.r * 0.92, d.r * 0.88, 0.8 * fogK); if (txt > 0) F.frost('从一只空罩子开始', { x: d.cx, y: d.cy - d.r * 0.22, size: 31, a: txt }); }, [d, fogK, txt]);
    await advance(page);
    await grab(page, fwd, f);
  }
  const dir = frameDir('K3');
  for (let f = 0; f < n; f++) fs.copyFileSync(path.join(fwd, String(n - 1 - f).padStart(4, '0') + '.jpg'), path.join(dir, String(f).padStart(4, '0') + '.jpg'));
  SEG.K3 = { t0: 3.0, t1: 4.5, n }; save();
  await page.close();
}

// ———————————————————————————————— B1 4.5–7.5：从空盘开始，用笔刷一遍遍把地刷出来（草 → 雪坡 → 池塘 → 小路，快进），托盘里点小松、按进罩子 ————————————————————————————————
// 笔刷：选真工具（托盘里真的点那张卡），鼠标悬停 = 应用自己的笔刷光圈跟着走（悬停不落笔）；圈扫过的格子按这只盒子的地面一格格出现
//   （直接改地面网格 data/grid.js 的 rebuild —— 真正的落笔是软刷、量化后对不上原盒；这样刷完的地面和 _box.mjs 一格不差）。
if (want('B1')) {
  const { page, ev } = await makePage(enc([]), { keepUi: true, camDirOff: false });
  const E = await emptyGrid(ev);
  await ev((c) => window.__v2.applyCode(c), encGrid(E, [])); await sleep(1500);
  await ev(async () => { const m = await import('/src/v2/data/grid.js'); window.__rebuild = (arr) => m.rebuild(window.__v2.terrain, Uint8Array.from(arr)); });
  const rect = (sel) => ev((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; }, sel);
  const tabS = await rect('#ui .tab[data-cat="surface"]'), tabD = await rect('#ui .tab[data-cat="decor"]');
  await page.touchscreen.tap(tabS.x, tabS.y); await sleep(1500);
  const card = {}; for (const k of ['grass', 'snow', 'water', 'path']) card[k] = await rect(`#ui .pc[data-tool="${k}"]`);
  await page.touchscreen.tap(card.grass.x, card.grass.y); await sleep(1500);
  await ev(() => { window.__v2.dock.setTray(true); }); await sleep(1500);
  await ev(() => { const v = window.__v2; v.camDir.update = () => {}; v.dock.collapse = () => {}; });
  const cam = await ev(() => { const c = window.__v2.cam; return { az: c.az, pol: c.pol, dist: c.dist, tx: c.target.x, ty: c.target.y, tz: c.target.z }; });
  const CB = { ...cam, pol: 0.85, dist: cam.dist * 0.55, tx: cam.tx + 2.5 * Math.sin(cam.az), tz: cam.tz + 2.5 * Math.cos(cam.az), ty: -1.5 };
  await setCam(page, CB);
  await freeze(page);
  await advance(page);
  const sizeMax = await ev(() => +document.querySelector('#size').max), sizeMin = await ev(() => +document.querySelector('#size').min);
  // 四遍：每遍一种工具、只亮出这种地面的格子
  const cellsK = (kinds) => { const out = []; for (let k = 0; k < PINE.grid.length; k++) { const v = PINE.grid[k]; if (v === C.OUT || v === E[k]) continue; if (kinds.includes(C.KINDS[C.symKind(v)])) { const j = Math.floor(k / C.GRID), i = k % C.GRID; const [x, z] = C.cellCenter(i, j); out.push({ k, x, z }); } } return out; };
  const snake = (cells, rows) => { if (!cells.length) return [[0, 0]]; const zs = cells.map((c) => c.z), z0 = Math.min(...zs), z1 = Math.max(...zs), pts = []; for (let r = 0; r < rows; r++) { const zc = rows === 1 ? (z0 + z1) / 2 : lerp(z0, z1, r / (rows - 1)); const band = cells.filter((c) => Math.abs(c.z - zc) <= (z1 - z0) / rows / 2 + 0.3); const xs = band.length ? band.map((c) => c.x) : [0]; const xa = Math.min(...xs), xb = Math.max(...xs); pts.push(r % 2 ? [xb, zc] : [xa, zc], r % 2 ? [xa, zc] : [xb, zc]); } return pts; };
  const spiral = () => { const pts = []; for (let k = 0; k <= 60; k++) { const u = k / 60, a = u * Math.PI * 2 * 3.2, r = 0.4 + u * 6.2; pts.push([r * Math.cos(a), r * Math.sin(a)]); } return pts; };
  const PASS = [
    { tool: 'grass', kinds: ['grass', 'flower'], t: [0.06, 0.92], R: 1.45, size: sizeMax },
    { tool: 'snow', kinds: ['snow', 'snowgrass'], t: [1.0, 1.45], R: 1.0, size: sizeMax * 0.7 },
    { tool: 'water', kinds: ['water'], t: [1.52, 1.76], R: 0.85, size: sizeMax * 0.55 },
    { tool: 'path', kinds: ['path'], t: [1.8, 1.97], R: 0.6, size: Math.max(sizeMin, sizeMax * 0.4) },
  ];
  for (const P of PASS) { P.cells = cellsK(P.kinds); P.path = P.tool === 'grass' ? spiral() : P.tool === 'path' ? (() => { const c = [...P.cells].sort((a, b) => a.x - b.x); return [[c[0].x, c[0].z], [c[Math.floor(c.length / 2)].x, c[Math.floor(c.length / 2)].z], [c[c.length - 1].x, c[c.length - 1].z]]; })() : snake(P.cells, P.tool === 'snow' ? 4 : 2); }
  const along = (pts, u) => { const L = []; let tot = 0; for (let k = 1; k < pts.length; k++) { const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); L.push(d); tot += d; } let s = u * tot; for (let k = 1; k < pts.length; k++) { if (s <= L[k - 1]) { const q = s / L[k - 1]; return [lerp(pts[k - 1][0], pts[k][0], q), lerp(pts[k - 1][1], pts[k][1], q)]; } s -= L[k - 1]; } return pts[pts.length - 1]; };
  const g = new Uint8Array(E);
  const dir = frameDir('B1'), n = nF(4.5, 7.5);
  const EV = { tabD: 2.02, card: 2.16, press: 2.34, release: 2.78 };
  let touching = false, cardPt = null, ghostTgt = null, taps = [], prevXZ = null, cur = -1;
  const hit = await ev(([x, y]) => window.__v2.hitTest(x, y), [W * 0.64, H * 0.36]);
  const tgtW = [hit.gx ?? 2, hit.gz ?? -1];
  for (let i = 0; i < n; i++) {
    const t = i / FPS, film = 4.5 + t;
    let fx = null, dirty = false;
    for (const [pi, P] of PASS.entries()) {
      if (t >= P.t[0] - 0.08 && cur < pi) {          // 换工具：点托盘里那张卡（第一遍开场前已选好草）
        cur = pi; prevXZ = null;
        if (pi > 0) { await page.touchscreen.tap(card[P.tool].x, card[P.tool].y); taps.push([card[P.tool].x, card[P.tool].y, t]); }
        await ev(([tool, sz]) => { const v = window.__v2; v.selectTool(tool); v.setSize(sz); v.dock.setTray(true); }, [P.tool, P.size]);
      }
      if (t >= P.t[0] && t <= P.t[1] + 1e-6) {
        const u = clamp01((t - P.t[0]) / (P.t[1] - P.t[0]));
        const [x, z] = along(P.path, u);
        const sp = await scr(page, x, 0.3, z);
        await page.mouse.move(sp.x, sp.y);              // 悬停：应用自己的笔刷圈
        fx = sp;
        const seg = prevXZ ? 8 : 1;
        for (let q = 1; q <= seg; q++) { const px = prevXZ ? lerp(prevXZ[0], x, q / seg) : x, pz = prevXZ ? lerp(prevXZ[1], z, q / seg) : z; for (const c of P.cells) if (g[c.k] !== PINE.grid[c.k] && (c.x - px) ** 2 + (c.z - pz) ** 2 <= P.R * P.R) { g[c.k] = PINE.grid[c.k]; dirty = true; } }
        prevXZ = [x, z];
        if (t + 1 / FPS > P.t[1]) { for (const c of P.cells) if (g[c.k] !== PINE.grid[c.k]) { g[c.k] = PINE.grid[c.k]; dirty = true; } }   // 这一遍收尾：漏掉的边角补齐
      }
    }
    if (dirty) await ev((arr) => window.__rebuild(arr), Array.from(g));
    if (t > PASS[3].t[1] + 0.02 && t < EV.tabD) await page.mouse.move(W * 0.5, H * 0.97);   // 光标挪开（圈消失）
    if (Math.abs(t - EV.tabD) < 0.5 / FPS) { await ev(() => window.__v2.selectTool('look')); await page.touchscreen.tap(tabD.x, tabD.y); taps.push([tabD.x, tabD.y, t]); }
    if (Math.abs(t - EV.card) < 0.5 / FPS) { const c = await rect('#ui .pc[data-tool="tree"]'); cardPt = c; await page.touchscreen.tap(c.x, c.y); taps.push([c.x, c.y, t]); }
    if (t >= EV.press && t <= EV.release) {
      const sp = await scr(page, tgtW[0], 0.2, tgtW[1]);
      ghostTgt = sp;
      if (!touching) { await page.touchscreen.touchStart(sp.x, sp.y); touching = true; await ev(() => window.__v2.dock.setTray(true)); }
      fx = { x: sp.x, y: sp.y };
      if (t + 1 / FPS > EV.release) { await page.touchscreen.touchEnd(); touching = false; }
    }
    const fr = clamp01((5.3 - film) / 0.35);
    const tr = cardPt && ghostTgt && t >= EV.card && t <= EV.release + 0.3 ? (() => { const q = clamp01((t - EV.card) / (EV.press + 0.15 - EV.card)); const pts = []; for (let k = 0; k <= 20 * q; k++) { const u = k / 20, e = ease(u); pts.push([lerp(cardPt.x, ghostTgt.x, e) + Math.sin(Math.PI * u) * 36, lerp(cardPt.y - 10, ghostTgt.y, e) - Math.sin(Math.PI * u) * 46]); } return pts; })() : null;
    const tA = cardPt && t > EV.release ? clamp01(1 - (t - EV.release) / 0.3) : 1;
    const rip = taps.filter(([, , tt]) => t - tt >= 0 && t - tt <= 0.55).map(([x, y, tt]) => [x, y, (t - tt) / 0.55]);
    await ov(page, (F, [fr, fx, tr, tA, rip]) => {
      if (fr > 0) F.frost('从一只空罩子开始', { x: innerWidth / 2, y: 120, size: 29, a: fr });
      if (tr && tr.length > 1) F.trail(tr, { a: tA });
      for (const [x, y, p] of rip) F.tap(x, y, { a: Math.max(0, 1 - p * 1.6), p });
      if (fx) F.tap(fx.x, fx.y, { a: 1 });
    }, [fr, fx, tr, tA, rip]);
    await advance(page);
    await grab(page, dir, i);
  }
  // 核对：刷完的地面 = 原盒地面（量化后逐格比）
  const q = await ev(() => Array.from(window.__v2.quantize()));
  let miss = 0; for (let k = 0; k < PINE.grid.length; k++) if (q[k] !== PINE.grid[k]) miss++;
  SEG.B1 = { t0: 4.5, t1: 7.5, n, groundMismatch: miss, EV: Object.fromEntries(Object.entries({ ...EV, ...Object.fromEntries(PASS.map((P) => [P.tool, P.t[0]])) }).map(([k, v]) => [k, +(4.5 + v).toFixed(3)])) }; save();
  await page.close();
}

// ———————————————————————————————— B2 7.5–12.5：三件一件件落下（最后一盏灯落在雪人旁，雪人被照暖），推近到金铃弧：转盘转过去，四件依次被弹到 ————————————————————————————————
if (want('B2')) {
  const TAP = [{ kind: 'stone', step: 25, r: 4.86 }, { kind: 'snowman', step: 21, r: 4.14 }, { kind: 'lamp', step: 20, r: 3.75 }];
  const pre = [...BASE_PROPS, LAMP2].filter((p) => !(p.kind === 'stone' && p.step === 25) && !(p.kind === 'snowman' && p.step === 21) && p !== LAMP2);
  const { page, ev } = await makePage(enc(pre));
  // 转盘：music.pos 改由拍片给（盒子没在放歌，pos 走 spinTo 的数）
  await ev(() => { const v = window.__v2; window.__spin = 19.0; v.spinTo(19.0 - v.presOff); v.stage.setState('playing'); });
  await ev(() => window.__v2.resetView()); await sleep(1200);
  const wide = await ev(() => { const c = window.__v2.cam; return { az: c.az, pol: c.pol, dist: c.dist, tx: c.target.x, ty: c.target.y, tz: c.target.z }; });
  await freeze(page);
  // 金铃弧在盒子坐标里的方位：转到拍位 P 时，第 P 拍那个方向正好在弧下（经线在盒子坐标里不动）
  const pres0 = await ev(() => window.__v2.presOff); await ev((p) => window.__v2.spinTo(25 - p), pres0);
  const pres = await ev(() => window.__v2.presOff), MA = 25 * BEAT_A, [mx, mz] = await toBox(page, Math.cos(MA), Math.sin(MA)), mer = Math.atan2(mx, mz);
  await ev((p) => window.__v2.spinTo(19 - p), pres);
  const smW = wpos(21, 4.14), [sbx, sbz] = await toBox(page, smW[0], smW[1]);
  const fov0 = await ev(() => window.__v2.camera.fov);
  const dir = frameDir('B2'), n = nF(7.5, 12.5);
  await ev((s) => window.__v2.spinTo(s), 19.0 - pres0); await advance(page);
  const T = { taps: [0.12, 0.5, 0.88], push: [1.25, 2.05], spin: [1.35, 4.95], text: [1.7, 4.3] };
  const SPIN = [19.0 - pres, 27.2 - pres];   // 盒子呈现偏移（presOff）扣掉：有效拍位 19 → 27.2
  // 中景：从斜上方看雪人那一侧；特写：金铃弧下沿 + 正经过的立件，侧 3/4、长焦
  const CM = { az: Math.atan2(sbx, sbz) + 0.35, pol: 1.1, dist: 48, tx: sbx * 0.75, ty: 2.2, tz: sbz * 0.75, fov: fov0 * 0.8 };
  const rr = 4.2, CE = { az: mer + 0.8, pol: 1.28, dist: 36, tx: rr * Math.sin(mer), ty: 6.0, tz: rr * Math.cos(mer), fov: fov0 * 0.75 };
  const hits = new Map(), landed = new Map();
  let tapped = 0;
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    const spin = t < T.spin[0] ? SPIN[0] : lerp(SPIN[0], SPIN[1], clamp01((t - T.spin[0]) / (T.spin[1] - T.spin[0])));
    await ev((s) => { const v = window.__v2; window.__spin = s; if (v.music && !v.music.__p) { v.music.pos = () => window.__spin; v.music.__p = 1; } v.stage.setState('playing'); v.spinTo(s); }, spin);
    const cu = ease(clamp01((t - T.push[0]) / (T.push[1] - T.push[0])));
    await setCam(page, lerpCam(CM, CE, cu));
    // 落件：真工具 + 真触屏点
    if (tapped < TAP.length && t >= T.taps[tapped]) {
      const q = TAP[tapped]; const [x, z] = wpos(q.step, q.r);
      await ev((k) => window.__v2.selectTool(k), q.kind);
      const sp = await scr(page, x, 0, z);
      await page.touchscreen.touchStart(sp.x, sp.y); await page.touchscreen.touchEnd();
      await ev(() => window.__v2.selectTool('look'));
      landed.set(q.step, t); tapped++;
    }
    // 过线：盒子转过去，拍位到了就让那颗铃响（闪 + 摆 + 落光 + 立件小动作）
    const ps = await propsOf(page);
    for (const p of ps) {
      if (['lights', 'bird', 'star'].includes(p.type)) continue;
      const prevSpin = i > 0 ? (t - 1 / FPS < T.spin[0] ? SPIN[0] : lerp(SPIN[0], SPIN[1], clamp01((t - 1 / FPS - T.spin[0]) / (T.spin[1] - T.spin[0])))) : spin;
      const po = await ev(() => window.__v2.presOff);
      if (!hits.has(p.id) && prevSpin + po < p.step && spin + po >= p.step) { hits.set(p.id, t); await ev((id) => { const v = window.__v2, q = v.props.find((o) => o.id === id); v.stage.hit({ obj: q.g, kind: q.type, band: q.band, when: v.audio.now() }); }, p.id); }
    }
    // 合成：每件头顶一个音符（落下那一刻亮，被弹到时放大变亮），霜字
    const tops = [];
    for (const p of ps) {
      if (['lights', 'bird', 'star'].includes(p.type) && ps.some((q) => q.type === 'tree' && q.step === p.step)) continue;
      const s = await scr(page, p.x, p.y + p.h + 0.45, p.z);
      const hT = hits.has(p.id) ? t - hits.get(p.id) : null, lT = landed.has(p.step) && p.type !== 'tree' ? t - landed.get(p.step) : null;
      let k = 0.5, sc = 0.95;
      if (lT != null && lT >= 0 && lT < 0.9) { const e = Math.exp(-lT / 0.35); k = 0.5 + 0.5 * e; sc = 0.95 + 0.6 * e; }
      if (hT != null && hT >= 0 && hT < 1.2) { const e = Math.exp(-hT / 0.45); k = Math.max(k, 0.5 + 0.5 * e); sc = Math.max(sc, 1.05 + 1.25 * e); }
      if (lT != null && lT < 0.12 && lT >= 0) sc *= lT / 0.12;
      const tooFar = s.x < -40 || s.x > innerW() + 40 || s.y < -40 || s.y > H + 40;
      if (!tooFar) tops.push([s.x, s.y, k, sc * (1 + 1.0 * cu)]);
    }
    const txt = fadeIO(t, T.text[0], T.text[1], 0.35, 0.4);
    const tapRip = TAP.slice(0, tapped).map((q, j) => [q, t - T.taps[j]]).filter(([, d]) => d >= 0 && d < 0.5);
    const rips = [];
    for (const [q, d] of tapRip) { const [x, z] = wpos(q.step, q.r); const sp = await scr(page, x, 0, z); rips.push([sp.x, sp.y, d / 0.5]); }
    await ov(page, (F, [tops, txt, rips]) => {
      for (const [x, y, k, s] of tops) F.note(x, y, { k, s });
      for (const [x, y, p] of rips) F.tap(x, y, { a: Math.max(0, 1 - p * 1.8), p });
      if (txt > 0) F.frost('摆在哪，就唱在哪', { x: innerWidth / 2, y: 118, size: 29, a: txt });
    }, [tops, txt, rips]);
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.B2 = { t0: 7.5, t1: 12.5, n, mer, landed: [...landed].map(([s, t]) => [s, 7.5 + t]), hits: [...hits].map(([id, t]) => [id, +(7.5 + t).toFixed(3)]) }; save();
  await page.close();
}
function innerW() { return W; }

// ———————————————————————————————— B3 12.5–14.5：钥匙特写（正面），指尖按住、拧；盒子转起来，罩里的岛在钥匙后面转过去 ————————————————————————————————
if (want('B3')) {
  const { page, ev } = await makePage(enc([...BASE_PROPS, LAMP2]));
  await freeze(page);
  const kw = await ev(() => { const v = window.__v2, V = v.camera.position.constructor; return v.key.getWorldPosition(new V()).toArray(); });
  const kb = await boxPt(page, kw[0], kw[1], kw[2]);
  const fov0 = await ev(() => window.__v2.camera.fov);
  const dir = frameDir('B3'), n = nF(12.5, 14.5);
  const WIND = 0.32;
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = i / (n - 1);
    await setCam(page, { az: kb.az - 0.12 + 0.1 * u, pol: 1.26, dist: lerp(34, 29, ease(u)), tx: kb.bx * 0.96, ty: kb.by + 3.0, tz: kb.bz * 0.96, fov: fov0 * 0.8 });
    if (Math.abs(t - WIND) < 0.5 / FPS) await ev(() => window.__v2.autoWind());
    const ks = await ev(() => window.__v2.keyScreen());
    const a = clamp01((t - 0.06) / 0.18) * clamp01((1.75 - t) / 0.25);
    const p = t >= WIND ? ((t - WIND) % 0.6) / 0.6 : null;
    const txt = fadeIO(t, 0.12, 1.98, 0.3, 0.3);
    await ov(page, (F, [ks, a, p, txt]) => { if (a > 0.01) F.tap(ks.x + 2, ks.y + 52, { a, p }); if (txt > 0) F.frost('拧一下', { x: innerWidth * 0.66, y: 150, size: 38, dark: true, a: txt }); }, [ks, a, p, txt]);
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.B3 = { t0: 12.5, t1: 14.5, n, wind: 12.5 + WIND }; save();
  await page.close();
}

// ———————————————————————————————— W1a 14.5–17.2：手指把星挂上大松树顶 → 平安夜揭晓（银转金、红金灯串从星往下换、树脚金环），金色压满画面 ————————————————————————————————
if (want('W1')) {
  const { page, ev } = await makePage(enc(FULL_PROPS.filter((p) => p !== STAR)), { bg: 0 });
  await ev(() => window.__v2.selectTool('star')); await sleep(800);
  await freeze(page);
  const tree = (await propsOf(page)).find((p) => p.type === 'tree' && p.step === 5);
  const tb = await boxPt(page, tree.x, 0, tree.z);
  const fov0 = await ev(() => window.__v2.camera.fov);
  const dir = frameDir('W1a'), t1 = 17.2, n = nF(14.5, t1);
  const PRESS = 0.12, REL = 0.42, SPEED = +(process.env.W1SPEED || 1.8);
  const CA = { az: tb.az - 0.5, pol: 1.24, dist: 48, tx: tb.bx, ty: tree.h * 0.66, tz: tb.bz, fov: fov0 * 0.56 };
  const CB = { ...CA, az: tb.az - 0.38, dist: 40, ty: tree.h * 0.74 };
  const prog = [];
  let crown = null;
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = i / (n - 1);
    await setCam(page, lerpCam(CA, CB, ease(u)));
    if (Math.abs(t - PRESS) < 0.5 / FPS) { crown = await scr(page, tree.x, tree.y + tree.h * 0.62, tree.z); await page.touchscreen.touchStart(crown.x, crown.y); }
    if (t > PRESS && t < REL && crown) await page.touchscreen.touchMove(crown.x + 1, crown.y);
    if (Math.abs(t - REL) < 0.5 / FPS) { await page.touchscreen.touchEnd(); await ev(() => window.__v2.selectTool('look')); }
    const top = await scr(page, tree.x, tree.y + tree.h * 0.98, tree.z);
    const fa = t < PRESS ? clamp01(t / 0.1) : t < REL + 0.1 ? 1 : clamp01(1 - (t - REL - 0.1) / 0.25);
    await ov(page, (F, [c, fa, p]) => { if (c && fa > 0.01) F.tap(c.x, c.y, { a: fa, p }); }, [crown || (await scr(page, tree.x, tree.y + tree.h * 0.62, tree.z)), fa, t >= REL ? (t - REL) / 0.55 : null]);
    await advance(page, DT * (t > REL ? SPEED : 1));
    const pr = await ev(() => { const f = window.__v2.ctx.fx; const p = f && f.progress ? f.progress() : null; return p ? p.key + ':' + (+p.u).toFixed(2) : null; });
    prog.push(pr);
    await grab(page, dir, i);
  }
  SEG.W1a = { t0: 14.5, t1, n, prog: prog.filter((x, k) => k % 3 === 0) }; save();
  await page.close();
}
// ———————————————————————————————— W1b 17.2–19.5：放歌中，礼物盒第一次过金铃弧：落光打下来，盖子掀开、金光、彩纸 —— 礼物盒占满画面 ————————————————————————————————
if (want('W1')) {
  const { page, ev } = await makePage(FULL, { bg: 0 });
  await freeze(page);
  await ev(() => { window.__gift = []; window.__v2.bus.on('gift:open', (e) => window.__gift.push({ id: e.id, t: window.__clock.now })); window.__v2.autoWind(); });
  const gifts = (await propsOf(page)).filter((p) => p.type === 'gift');
  const g = gifts.find((q) => q.step === 7) || gifts[0];   // 第 7 拍那只：从岛心一侧看过去，灯和松枝都不挡
  // 快进到礼物过线前 0.55 s：先探一次过线时刻（同一页再来一遍会不确定，所以按拍算）
  const OPEN_AT = 0.55;
  for (let k = 0; k < 2000; k++) { const pos = await ev(() => window.__v2.music.pos(window.__v2.audio.now())); if (pos >= g.step - 1.25) break; await run(page, 33.333, 33.333); }
  const fov0 = await ev(() => window.__v2.camera.fov);
  const dir = frameDir('W1b'), n = nF(17.2, 19.5);
  let openedAt = null;
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = i / (n - 1);
    const b = await boxPt(page, g.x, 0, g.z);
    await setCam(page, { az: b.az + Math.PI - 0.45 + 0.06 * u, pol: 1.32, dist: lerp(14.5, 12.5, ease(u)), tx: b.bx, ty: 0.7, tz: b.bz, fov: fov0 * 0.7 });
    await advance(page);
    if (openedAt == null) { const o = await ev((id) => window.__gift.find((e) => e.id === id) || null, g.id); if (o) openedAt = t; }
    await grab(page, dir, i);
  }
  SEG.W1b = { t0: 17.2, t1: 19.5, n, gift: g.id, openedAt: openedAt != null ? 17.2 + openedAt : null }; save();
  await page.close();
}

// ———————————————————————————————— W2 19.5–22.0：盒子在转，背景每拍一换（炉边 → 小镇 → 窗台），低机位全景、另一侧 ————————————————————————————————
if (want('W2')) {
  const { page, ev } = await makePage(FULL);
  for (const bg of [0, 2, 4, 3]) { await ev((bg) => window.__v2.setLook({ bg }), bg); await sleep(2500); }   // 预载三张背景
  await ev((bg) => window.__v2.setLook({ bg }), 0); await sleep(2500);
  await ev(() => window.__v2.resetView()); await sleep(1200);
  const wide = await ev(() => { const c = window.__v2.cam; return { az: c.az, pol: c.pol, dist: c.dist, tx: c.target.x, ty: c.target.y, tz: c.target.z }; });
  await freeze(page);
  await ev(() => window.__v2.autoWind());
  for (let k = 0; k < 400; k++) { await run(page, 500, 100); const pos = await ev(() => window.__v2.music.pos(window.__v2.audio.now())); if (pos >= 76) break; }
  const dir = frameDir('W2'), n = nF(19.5, 22.0);
  const SW = [[0.0, 0], [0.83, 2], [1.66, 4]];
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = i / (n - 1);
    for (const [ts, bg] of SW) if (Math.abs(t - ts) < 0.5 / FPS) await ev((bg) => window.__v2.setLook({ bg }), bg);
    await setCam(page, { ...wide, az: wide.az + 0.9 - 0.12 * u, pol: 1.36, dist: wide.dist * lerp(1.0, 0.94, u), ty: wide.ty + 0.4 });
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.W2 = { t0: 19.5, t1: 22.0, n, swaps: SW.map(([t, bg]) => [19.5 + t, bg]) }; save();
  await page.close();
}

// ———————————————————————————————— P1 22.0–26.0：雪聚成居民 + 小签「这只盒子像你」→ 六张立绘快切（家族色，无字）→ 落定人格卡（只留卡面） ————————————————————————————————
const P1CAM = (vis) => ({ az: vis.az + 0.25, pol: 1.32, dist: 34, tx: vis.bx, ty: vis.by + 1.7, tz: vis.bz });
async function visitorBox(page) {
  return page.evaluate(() => {
    const v = window.__v2, V = v.camera.position.constructor; let m = null;
    v.scene.traverse((o) => { const mp = o.isMesh && o.material && o.material.map; if (!m && mp && mp.image && /\/ui\/persona\//.test(mp.image.src || '') && o.visible) m = o; });
    if (!m) return null;
    const w = m.getWorldPosition(new V()), a = -v.alpha, bx = w.x * Math.cos(a) + w.z * Math.sin(a), bz = -w.x * Math.sin(a) + w.z * Math.cos(a);
    return { bx, by: w.y, bz, az: Math.atan2(bx, bz) };
  });
}
if (want('P1')) {
  const { page, ev } = await makePage(FULL);
  await ev(() => window.__v2.resetView()); await sleep(1200);
  // 先在真实时间里出一次卡，把立绘 / 字体加载好，再收起
  await ev(() => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.persona.capture(); v.bus.emit('song:over', { why: 'end' }); });
  await sleep(3500);
  await ev(() => window.__v2.persona.openCard()); await sleep(4000); await ev(() => { window.__v2.persona.finishReveal(); window.__v2.persona.closeCard(); }); await sleep(800);
  const vis = await visitorBox(page);
  // 化掉重来：改一下盒子的事件 → 居民走掉；再重放一次「唱完」
  await ev(() => { const v = window.__v2; v.bus.emit('edit:begin', { source: 'brush' }); v.bus.emit('edit:end', {}); });
  await sleep(1800);
  await setCam(page, P1CAM(vis));
  await freeze(page);
  await ev(() => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.persona.capture(); v.bus.emit('song:over', { why: 'end' }); });
  await run(page, 450);
  const fam = TYPES.families, quick = [13, 6, 3, 14, 11, 7].map((i) => TYPES.types[i]).map((t) => [`/ui/persona/${t.code.toLowerCase()}.webp`, fam[t.family].color]);
  const dir = frameDir('P1'), n = nF(22.0, 26.0);
  const Q0 = 2.2, Q1 = 2.8, CARD = 2.8;
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = clamp01(t / Q0);
    const v2 = await visitorBox(page);
    if (v2) await setCam(page, { ...P1CAM(v2), dist: lerp(36, 32, ease(u)) });
    if (Math.abs(t - (Q0 - 0.05)) < 0.5 / FPS) {
      await ev(() => window.__v2.persona.openCard());
      await run(page, 400);
      await ev(() => { window.__v2.persona.finishReveal(); const s = document.createElement('style'); s.textContent = '#pz-card .pz-row, #pz-card .pz-back, #pz-card .pz-hint, #pz-card .pz-sheet { visibility: hidden !important; }'; document.head.appendChild(s); });
    }
    const qi = t >= Q0 && t < Q1 ? Math.min(quick.length - 1, Math.floor((t - Q0) / ((Q1 - Q0) / quick.length))) : -1;
    await ov(page, (F, q) => { if (q) F.portrait(q[0], q[1]); }, qi >= 0 ? quick[qi] : null);
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.P1 = { t0: 22.0, t1: 26.0, n, vis, quick: [22.0 + Q0, 22.0 + Q1], card: 22.0 + CARD }; save();
  fs.writeFileSync(path.join(OUT, 'p1cam.json'), JSON.stringify(vis));
  await page.close();
}

// ———————————————————————————————— S1 26.0–30.5：信纸（「给小满：拧一下，听听我。—— 阿树」读得清）→ 折进信封 → 滴蜡 → 压印（全片唯一的重音） ————————————————————————————————
if (want('S1')) {
  // 字要大：360×640 的 CSS 视口（@3x = 1080×1920），界面的字相对画面放大 1.5 倍
  const S1W = 320, S1H = 569, S1DPR = 4.725;   // 截图 1512×2688：读信时 1.4 倍裁到字上仍是原生像素
  const { page, ev } = await makePage(FULL, { vw: S1W, vh: S1H, dpr: S1DPR });
  await ev((L) => window.__v2.setLetter(L), LETTER);
  await ev(() => window.__v2.ritual.openWrite()); await sleep(1500);
  await ev(() => { const b = [...document.querySelectorAll('#rt-stage button, #rt-write button')].find((q) => /「树」/.test(q.textContent)); if (b) b.click(); });
  await sleep(800);
  await freeze(page);
  // 一开场就按「封存」：编辑器立刻冻成一张干净的信纸（没有框、按钮、格线），把后面的计时器整体推后 HOLD 秒 = 信纸静静停着读
  const HOLD = 1.6, SPEED = 1.7;
  await ev((ms) => {
    window.__v2.ritual.seal();
    for (const e of document.querySelectorAll('#rt-stage *')) if (e.children.length === 0 && /^(换一面|换一首)$/.test((e.textContent || '').trim())) e.style.visibility = 'hidden';   // 编辑用的小链接（拍片时藏）
    window.__clock.delayTimers(ms);
  }, HOLD * 1000);
  const dir = frameDir('S1'), n = nF(26.0, 30.5);
  const marks = {};
  const sr = await ev(() => { const e = document.querySelector('#rt-stage .rt-sheet') || document.querySelector('#rt-stage > *'); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const ZS = 1.4, tc = [sr.x + sr.w * 0.4, sr.y + sr.h * 0.36], zoom = [];
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    await advance(page, DT * (t >= HOLD ? SPEED : 1));
    const T = await ev(() => ({ ...window.__v2.ritual.timeline }));
    for (const k of Object.keys(T)) if (marks[k] == null) marks[k] = +(26.0 + t + 1 / FPS).toFixed(3);
    await grab(page, dir, i);
    const u = ease(clamp01((t - HOLD + 0.05) / 0.5));
    zoom.push([+lerp(ZS, 1, u).toFixed(4), +(lerp(tc[0], S1W / 2, u) * S1DPR).toFixed(1), +(lerp(tc[1], S1H / 2, u) * S1DPR).toFixed(1)]);
  }
  SEG.S1 = { t0: 26.0, t1: 30.5, n, hold: HOLD, speed: SPEED, marks, zoom, sheet: sr, seal: 26.0, press: marks.press, wax: marks.wax, flap: marks.flap, env: marks.envelope }; save();
  await page.close();
}

// ———————————————————————————————— R1a 30.5–33.2：同一只信封（与开头同一画面）→ 点开 → 信展开、读 ————————————————————————————————
if (want('R1') || want('R1a')) await segEnvelope('R1a', 30.5, 34.2, { tapAt: 1.0, fingerFrom: 0.45, speedAfter: 2.0 });
// ———————————————————————————————— R1b 33.2–34.2：收礼页，拧钥匙，盒子唱起来 ————————————————————————————————
if (want('R1')) {
  const { page, ev } = await makePage(null, { url: `${BASE}?${QS}#${GIFT}` });
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 60000 }); await sleep(1200);
  await ev(() => window.__v2.ritual.unseal()); await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 }); await sleep(500);
  await ev(() => window.__v2.ritual.putAway()); await sleep(2200);
  await ev(() => { window.__v2.camDir.update = () => {}; });
  const kw = await ev(() => { const v = window.__v2, V = v.camera.position.constructor; return v.key.getWorldPosition(new V()).toArray(); });
  const kb = await boxPt(page, kw[0], kw[1], kw[2]);
  const c0 = await ev(() => { const c = window.__v2.cam; return { az: c.az, pol: c.pol, dist: c.dist, tx: c.target.x, ty: c.target.y, tz: c.target.z }; });
  await freeze(page);
  const dir = frameDir('R1b'), n = nF(34.2, 34.7);
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = i / (n - 1);
    await setCam(page, { ...c0, az: lerp(kb.az - 0.6, kb.az - 0.45, u), pol: 1.22, dist: lerp(c0.dist * 0.66, c0.dist * 0.6, u) });
    if (i === 3) await ev(() => window.__v2.autoWind());
    const ks = await ev(() => window.__v2.keyScreen());
    const a = clamp01(t / 0.08) * clamp01((0.47 - t) / 0.1);
    await ov(page, (F, [ks, a, p]) => { if (a > 0.01) F.tap(ks.x, ks.y + 30, { a, p }); }, [ks, a, i >= 3 ? ((t - 0.1) % 0.6) / 0.6 : null]);
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.R1b = { t0: 34.2, t1: 34.7, n, wind: 34.2 + 3 / FPS }; save();
  await page.close();
}
// ———————————————————————————————— R1c + R2a 34.2–37.8：唱完，同一位小指挥雪聚成守盒人（与 P1 同机位），小签「这只盒子的守盒人」、信笺「—— 阿树」；手指点「我也做一个」 ————————————————————————————————
if (want('R1')) {
  const { page, ev } = await makePage(null, { url: `${BASE}?${QS}#${GIFT}` });
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 60000 }); await sleep(1200);
  await ev(() => window.__v2.ritual.unseal()); await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 }); await sleep(500);
  await ev(() => window.__v2.ritual.putAway()); await sleep(2200);
  await ev(() => { window.__v2.camDir.update = () => {}; });
  const vis = JSON.parse(fs.readFileSync(path.join(OUT, 'p1cam.json'), 'utf8'));
  await setCam(page, { ...P1CAM(vis), dist: 34 });
  await freeze(page);
  await ev(() => { window.__g = null; window.__v2.bus.on('guard:shown', (e) => { window.__g = window.__clock.now; }); window.__v2.autoWind(); });
  // 快进整首（约 64 s）到唱完前 0.2 s
  for (let k = 0; k < 4000; k++) { const st = await ev(() => { const m = window.__v2.music; return m.state; }); if (st === 'idle' && k > 20) break; await setCam(page, { ...P1CAM(vis), dist: 34 }); await run(page, 200, 100); }
  const dir = frameDir('R1c'), n = nF(34.7, 37.8);
  const TAPMAKE = 2.45;
  let btn = null;
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    const v2 = await visitorBox(page);
    const cm = v2 ? { ...P1CAM(v2), dist: lerp(36, 32, ease(clamp01(t / 2.2))) } : { ...P1CAM(vis), dist: 34 };
    await setCam(page, cm);
    if (!btn && t > 1.8) btn = await ev(() => { const b = document.querySelector('#recv-end .re-make'); if (!b) return null; const r = b.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; });
    const a = btn ? clamp01((t - (TAPMAKE - 0.35)) / 0.15) : 0;
    await ov(page, (F, [b, a, p]) => { if (b && a > 0.01) F.tap(b.x + 6, b.y + 3, { a, p }); }, [btn, a, t >= TAPMAKE ? (t - TAPMAKE) / 0.55 : null]);
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.R1c = { t0: 34.7, t1: 37.8, n, tapMake: 34.7 + TAPMAKE, guard: await ev(() => window.__g) }; save();
  await page.close();
}

// ———————————————————————————————— R2b 37.8–40.0：切到空罩（同一个工坊背景），片名浮出 ————————————————————————————————
if (want('R2')) {
  const { page, ev } = await makePage(enc([]));
  await ev(() => { window.__v2.clear(); window.__v2.setLook({ bg: 3 }); }); await sleep(2500);
  await ev(() => window.__v2.resetView()); await sleep(1500);
  const wide = await ev(() => { const c = window.__v2.cam; return { az: c.az, pol: c.pol, dist: c.dist, tx: c.target.x, ty: c.target.y, tz: c.target.z }; });
  await freeze(page);
  const dir = frameDir('R2'), n = nF(37.8, 40.0);
  for (let i = 0; i < n; i++) {
    const t = i / FPS, u = i / (n - 1);
    await setCam(page, { ...wide, dist: wide.dist * lerp(1.04, 0.97, ease(u)) });
    const a = clamp01((t - 0.12) / 0.55), dk = clamp01((t - 0.05) / 0.5);
    await ov(page, (F, [a, dk]) => { F.dim(0.62 * dk, { grad: true }); if (a > 0) F.endcard({ y: 0.44, a, rise: (1 - a) * 14 }); }, [a, dk]);
    await advance(page);
    await grab(page, dir, i);
  }
  SEG.R2 = { t0: 37.8, t1: 40.0, n }; save();
  await page.close();
}
await browser.close();
console.log(JSON.stringify(SEG, null, 0).slice(0, 3000));
