// fx 自测页：跑真的 v2（main.js 按约定 §10 自己把 fx 挂上），在示范盒里摆一件立件 → 壳的 commit('edit')
// → A 的 evaluate / diff → 总线 react:result → fx 演首演；过线 = 往总线发一个 prop 事件；退回 = 拿走再 commit。
// 打开：http://127.0.0.1:5210/src/v2/fx/test.html    ?capture=1 隐藏面板    第一次点面板上的按钮会解锁音频（过线的落光要音频时钟走起来）
// 不碰本机存盘：页面里 musicbox.v2.box / musicbox.v2.seen 的读写都只在内存里。
import * as THREE from 'three';
import { STORE, BUS, R_Q, STEPS, REACTIONS } from '../contract.js';
import * as A from '../react/index.js';
import { makeTree, makeMossStone, makeLamp, makeSnowman } from '../../../lab/props.js';
import { makeGlowTexture } from '../../../lab/textures.js';
import { createCameraFocus } from './focus.js';

// —— 0 存盘隔离 ——
const mem = new Map();
const gi = Storage.prototype.getItem, si = Storage.prototype.setItem, ri = Storage.prototype.removeItem;
const iso = (k) => k === STORE.BOX || k === STORE.SEEN;
Storage.prototype.getItem = function (k) { return iso(k) ? (mem.has(k) ? mem.get(k) : null) : gi.call(this, k); };
Storage.prototype.setItem = function (k, v) { if (iso(k)) mem.set(k, String(v)); else si.call(this, k, v); };
Storage.prototype.removeItem = function (k) { if (iso(k)) mem.delete(k); else ri.call(this, k); };
if (location.hash) history.replaceState(null, '', location.pathname + location.search);   // 不从链接打开

// —— 1 搬 v2.html 的骨架，再跑 main.js ——
const html = await (await fetch('/v2.html')).text();
const doc = new DOMParser().parseFromString(html, 'text/html');
for (const st of doc.querySelectorAll('style')) document.head.append(st.cloneNode(true));
for (const el of [...doc.body.children].reverse()) if (el.tagName !== 'SCRIPT') document.body.prepend(document.importNode(el, true));
const CAPTURE = location.search.includes('capture');
if (CAPTURE) document.body.classList.add('capture');
await import('/src/v2/main.js');
await new Promise((r) => { const f = () => (window.__v2?.ready ? r() : setTimeout(f, 50)); f(); });
const V = window.__v2;
const fx = V.ctx.fx;
if (!fx) throw new Error('fx 没挂上：' + JSON.stringify(V.modules));
const bus = V.bus;
// 首演对焦：壳还没接 ctx.cameraFocus 时，自测页照约定的那一行自己接上
if (!V.ctx.cameraFocus) V.ctx.cameraFocus = createCameraFocus({ goal: V.camGoal, getAlpha: () => V.alpha, canvas: document.getElementById('c'), clampDist: (d) => V.camRig.clampDist(d) });

// —— 2 摆立件（照 main.js 的 addProp：记录推进 __v2.props，main 每帧贴地、给小灯点光）——
const glowTex = makeGlowTexture();
const leafTex = await new THREE.TextureLoader().loadAsync('/lab/tex/leaf_pine_1k.png').then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; });
const MAKERS = { tree: () => makeTree(leafTex, 3, {}), stone: () => makeMossStone(5), lamp: () => makeLamp(glowTex), snowman: () => makeSnowman() };
const BEAT = (2 * Math.PI) / STEPS;
const live = () => V.props.filter((p) => !p.dying);
let nextId = 1000;
function addProp(kind, step, rq) {
  const r = rq * R_Q, x = r * Math.cos(step * BEAT), z = r * Math.sin(step * BEAT);
  const g = MAKERS[kind]();
  g.userData.type = kind;
  const cam = V.camera.position;
  g.rotation.y = kind === 'snowman' ? Math.atan2(cam.x - x, cam.z - z) : step * 0.7;
  g.position.set(x, V.terrain.height(x, z), z);
  V.scene.add(g);
  const band = Math.max(0, Math.min(7, Math.floor(((6.6 - r) / 5.6) * 8)));
  const p = { id: nextId++, type: kind, g, x, z, r, step, band, yaw: g.rotation.y, t: 1, dying: false };
  V.props.push(p);
  return p;
}
function moveProp(id, step, rq) {
  const p = V.props.find((q) => q.id === id && !q.dying); if (!p) return;
  const r = rq * R_Q;
  Object.assign(p, { step, r, x: r * Math.cos(step * BEAT), z: r * Math.sin(step * BEAT), band: Math.max(0, Math.min(7, Math.floor(((6.6 - r) / 5.6) * 8))) });
  p.g.position.set(p.x, V.terrain.height(p.x, p.z), p.z);
}
/**
 * 把示范盒里埋的「差一点」补上（新手会做的那一下）：rid 的 far 条目里 gap 最小的那件，朝差的那一格挪 gap + 余量，
 * 让这条反应成立且改动 ≥ minCells 格，然后 commit('edit') 演首演。返回 { id, step, rq, cells, gap } 或 null
 */
function closeNear(rid, minCells = 8) {
  const res = V.getResult(), b = V.getBase();
  const ns = res.near.filter((n) => n.rid === rid && n.kind === 'far' && n.other?.cells?.length).sort((a, c) => a.gap - c.gap);
  for (const n of ns) {
    const p = V.props.find((q) => q.id === n.anchor && !q.dying); if (!p) continue;
    const c = n.other.cells[0], cx = -7 + ((c % 48) + 0.5) * 14 / 48, cz = -7 + (((c / 48) | 0) + 0.5) * 14 / 48;
    const d = Math.hypot(cx - p.x, cz - p.z) || 1, ux = (cx - p.x) / d, uz = (cz - p.z) / d;
    // 往差的那边挪 gap + 0.12…0.7，取改动格最多的那一档（同样多取挪得最少的）
    let best = null;
    for (const extra of [0.12, 0.25, 0.4, 0.55, 0.7]) {
      const s = snapXZ(p.x + ux * (n.gap + extra), p.z + uz * (n.gap + extra));
      const r = A.evaluate({ grid: b.grid, props: b.props.map((q) => (q.id === p.id ? { ...q, step: s.step, rq: s.rq } : q)) });
      const inst = r.reactions.find((q) => q.key === `${rid}:${p.id}`);
      if (inst && inst.cells.length >= minCells && (!best || inst.cells.length > best.cells)) best = { ...s, cells: inst.cells.length, extra };
    }
    if (best) { moveProp(p.id, best.step, best.rq); commit('edit'); return { id: p.id, kind: p.type, step: best.step, rq: best.rq, cells: best.cells, moved: +(n.gap + best.extra).toFixed(2), gap: n.gap, near: n.key }; }
  }
  return null;
}
/** 按 G 的上手设计补差一点：差一点那件沿圈挪 beats 拍（两个方向都试，取成立且改动格多的那边），半径不变 */
function closeByBeats(rid, beats = 2, minCells = 8) {
  const res = V.getResult(), b = V.getBase();
  const ns = res.near.filter((n) => n.rid === rid && n.kind === 'far').sort((a, c) => a.gap - c.gap);
  for (const n of ns) {
    const p = V.props.find((q) => q.id === n.anchor && !q.dying); if (!p) continue;
    const rq = Math.round(p.r / R_Q);
    let best = null;
    for (const dir of [1, -1]) {
      const step = (((p.step + dir * beats) % STEPS) + STEPS) % STEPS;
      const r = A.evaluate({ grid: b.grid, props: b.props.map((q) => (q.id === p.id ? { ...q, step } : q)) });
      const inst = r.reactions.find((q) => q.key === `${rid}:${p.id}`);
      if (inst && inst.cells.length >= minCells && (!best || inst.cells.length > best.cells)) best = { step, cells: inst.cells.length };
    }
    if (best) { const from = p.step; moveProp(p.id, best.step, rq); commit('edit'); return { id: p.id, kind: p.type, from, step: best.step, rq, beats, cells: best.cells, near: n.key }; }
  }
  return null;
}
function removeProp(id) { const p = V.props.find((q) => q.id === id); if (!p) return; V.scene.remove(p.g); V.props.splice(V.props.indexOf(p), 1); }

// —— 3 找位置：拍位 × 半径档里搜，让求值器给出想要的反应 / 差一点；离别的立件 ≥ 0.75、在画面里 ——
const _v = new THREE.Vector3();
function onScreen(x, z) {
  _v.set(x, V.terrain.height(x, z) + 0.3, z).project(V.camera);
  return Math.abs(_v.x) < 0.72 && _v.y > -0.8 && _v.y < 0.7 && _v.z < 1;
}
function findSpot(kind, want, { rq0 = 40, rq1 = 205, drq = 3 } = {}) {
  const b0 = V.getBase(), others = live();
  let best = null;
  for (let s = 0; s < STEPS; s++) for (let rq = rq0; rq <= rq1; rq += drq) {
    const r = rq * R_Q, x = r * Math.cos(s * BEAT), z = r * Math.sin(s * BEAT);
    if (kind !== 'snowman' && kind !== 'stone' && r > 5.6) continue;
    if (others.some((p) => Math.hypot(p.x - x, p.z - z) < 0.75)) continue;
    if (!onScreen(x, z)) continue;
    const id = 9999;
    const res = A.evaluate({ grid: b0.grid, props: [...b0.props, { id, kind, step: s, rq, yaw: 0 }] });
    const v = want(res, id);
    if (v == null || v === false) continue;
    const sc = typeof v === 'number' ? v : 0;
    if (!best || sc > best.sc) best = { step: s, rq, sc, x, z };
  }
  return best;
}
/** 前若干个候选（按 want 分数 × 改动格在屏幕上的大小；排除被立件自己挡住的格） */
function findSpots(kind, want, k = 6, rid = null) {
  const b0 = V.getBase(), others = live(), out = [];
  for (let s = 0; s < STEPS; s++) for (let rq = 40; rq <= 205; rq += 3) {
    const r = rq * R_Q, x = r * Math.cos(s * BEAT), z = r * Math.sin(s * BEAT);
    if (kind !== 'snowman' && kind !== 'stone' && r > 5.6) continue;
    if (others.some((p) => Math.hypot(p.x - x, p.z - z) < 0.75)) continue;
    if (!onScreen(x, z)) continue;
    const res = A.evaluate({ grid: b0.grid, props: [...b0.props, { id: 9999, kind, step: s, rq, yaw: 0 }] });
    const v = want(res, 9999);
    if (v == null || v === false) continue;
    const inst = rid && res.reactions.find((q) => q.key === `${rid}:9999`);
    let size = 1;
    if (inst && inst.cells.length) {
      const foot = V.worldScreen(x, V.terrain.height(x, z), z), cam = V.camera.position;
      size = 0;
      for (const n of inst.cells) {
        const cx = -7 + ((n % 48) + 0.5) * 14 / 48, cz = -7 + (((n / 48) | 0) + 0.5) * 14 / 48, cy = V.terrain.height(cx, cz);
        const sp = V.worldScreen(cx, cy, cz);
        const hidden = sp.y < foot.y + 4 && Math.abs(sp.x - foot.x) < 28;   // 立件身后
        if (!hidden) size += 1 / Math.max(1, (cx - cam.x) ** 2 + (cy - cam.y) ** 2 + (cz - cam.z) ** 2);
      }
      size *= 1e3;
    }
    out.push({ step: s, rq, x, z, sc: (typeof v === 'number' ? v : 1) * size });
  }
  out.sort((a, b) => b.sc - a.sc);
  return out.slice(0, k);
}
/** 真画一遍看改了多少像素：摆上 → 直接落成常驻（cause restore）→ 截图对比 → 拿走复原 */
async function visibleChange(kind, spot) {
  const shot = () => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = V.grab(0.9); });
  const px = (im) => { const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 640, 360); return g.getImageData(0, 0, 640, 360).data; };
  const p = addProp(kind, spot.step, spot.rq);
  await new Promise((r) => setTimeout(r, 300));
  const a = px(await shot());
  V.commit('restore', false);
  await new Promise((r) => setTimeout(r, 700));
  const b = px(await shot());
  removeProp(p.id); V.commit('restore', false);
  await new Promise((r) => setTimeout(r, 300));
  let n = 0;
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 45) n++;
  return n;
}
/** 封面用：候选里真画面变化最大的那个 */
async function bestSpot(rid, k = 6) {
  const sc = SCEN[rid];
  const cands = findSpots(sc.kind, sc.want, k, rid.replace(/band$/, ''));
  for (const c of cands) c.px = await visibleChange(sc.kind, c);
  cands.sort((a, b) => b.px - a.px);
  return cands;
}
const has = (res, key) => res.reactions.find((r) => r.key === key);
const nearOf = (res, id, rid, kind) => res.near.find((n) => n.anchor === id && n.rid === rid && n.kind === kind);
const only = (res, id, rid) => res.reactions.filter((r) => r.anchor === id).every((r) => r.rid === rid || r.rid === 'N18' || r.rid === 'N5');
// 每条反应的搭法：摆什么 + 打分（越大越好；null = 不行）。尽量只触发这一条，免得几条叠在一起看不清
const SCEN = {
  N1: { kind: 'lamp', want: (r, id) => { const x = has(r, `N1:${id}`); return x && x.cells.length >= 12 ? x.cells.length : null; } },
  N2: { kind: 'snowman', want: (r, id) => { const x = has(r, `N2:${id}`); return x && x.cells.length >= 10 && !has(r, `N17:${id}`) ? x.cells.length : null; } },
  N3: { kind: 'tree', want: (r, id) => (has(r, `N3:${id}`) && only(r, id, 'N3') ? 1 : null) },
  N4: { kind: 'tree', want: (r, id) => (has(r, `N4:${id}`) && only(r, id, 'N4') ? 1 : null) },
  N6: { kind: 'tree', want: (r, id) => (has(r, `N6:${id}`) && !has(r, `N3:${id}`) && !has(r, `N4:${id}`) ? 1 : null) },
  N12: { kind: 'lamp', want: (r, id) => (has(r, `N12:${id}`) && !has(r, `N1:${id}`) ? 1 : null) },
  N17: { kind: 'snowman', want: (r, id) => (has(r, `N17:${id}`) && !has(r, `N2:${id}`) ? 1 : null) },
  N18: { kind: 'stone', want: (r, id) => (has(r, `N18:${id}`) ? 1 : null) },
};
/** 结冰封面：冰要横穿一条窄水（每格的水邻居少），且冰边外还有没冻的水（看得出流水停在冰边） */
function bandScore(r, id) {
  const x = has(r, `N2:${id}`); if (!x || x.cells.length < 8 || has(r, `N17:${id}`)) return null;
  const g = V.getBase().grid, W = (n) => n >= 0 && n < 2304 && g[n] !== 255 && (((g[n] / 3) | 0) === 3 || g[n] % 3 === 2);
  const ice = new Set(x.cells);
  let narrow = 0, edgeWater = 0;
  for (const n of x.cells) {
    const nb = [n - 1, n + 1, n - 48, n + 48];
    if (nb.filter(W).length <= 2) narrow++;
    for (const m of nb) if (W(m) && !ice.has(m)) edgeWater++;
  }
  if (edgeWater < 3) return null;
  return x.cells.length * (0.25 + narrow / x.cells.length) + Math.min(10, edgeWater) * 0.5;
}
SCEN.N2band = { kind: 'snowman', want: bandScore };
const NEARS = {
  'N1:far': { kind: 'lamp', want: (r, id) => { const n = nearOf(r, id, 'N1', 'far'); return n && n.gap < 0.45 && !has(r, `N12:${id}`) ? 1 - n.gap : null; } },
  'N2:far': { kind: 'snowman', want: (r, id) => { const n = nearOf(r, id, 'N2', 'far'); return n && n.gap < 0.45 && !has(r, `N17:${id}`) ? 1 - n.gap : null; } },
  'N2:blocked': { kind: 'snowman', want: (r, id) => (nearOf(r, id, 'N2', 'blocked') && !has(r, `N2:${id}`) ? 1 : null) },
  'N3:far': { kind: 'tree', want: (r, id) => { const n = nearOf(r, id, 'N3', 'far'); return n && only(r, id, 'none') ? 1 - n.gap : null; } },
  'N4:blocked': { kind: 'tree', want: (r, id) => (nearOf(r, id, 'N4', 'blocked') && !has(r, `N3:${id}`) ? 1 : null) },
};

// —— 4 场景操作 ——
const log = { last: null };
bus.on(BUS.RESULT, ({ result, diff, cause }) => {
  log.last = { cause, added: diff ? diff.reactions.added.map((r) => r.key) : [], removed: diff ? diff.reactions.removed.map((r) => r.key) : [], near: result.near.map((n) => n.key) };
});
async function fresh() { await V.paintDemo(false); V.setShot('wide'); }
function commit(cause = 'edit') { V.commit(cause, false); }
/** 摆一件，让它触发 rid（或差一点 key），走 edit → 首演 */
function stage(rid, { spot = null } = {}) {
  const sc = SCEN[rid] || NEARS[rid];
  const s = spot || findSpot(sc.kind, sc.want);
  if (!s) { console.warn('[fx-test] 找不到位置', rid); return null; }
  const p = addProp(sc.kind, s.step, s.rq);
  commit('edit');
  return { id: p.id, step: s.step, rq: s.rq, kind: sc.kind };
}
function cross(id) {
  const p = V.props.find((q) => q.id === id); if (!p) return;
  bus.emit(BUS.MUSIC, { type: 'prop', id, kind: p.type, band: p.band, when: V.audio.now() + 0.03 });
}
function remove(id, cause = 'edit') { removeProp(id); commit(cause); }
/** 用溪流笔刷刷一条水（和手刷同一条路径），然后直接落定（cause restore，不演） */
function paintStream(pts, r = 0.32, amt = 1.0) {
  const T = V.terrain;
  for (let k = 0; k < pts.length - 1; k++) {
    const [x0, z0] = pts[k], [x1, z1] = pts[k + 1], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (r * 0.25)));
    for (let i = 0; i <= n; i++) { const t = i / n; T.stamp('water', x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, r, amt); }
  }
  T.endStroke();
  for (let k = 0; k < 40 && T.flowQ.length; k++) T.update(0.1, true);
  V.settle();
  commit('restore');
}
/** 屏幕像素 → 岛上的点（射线打地形） */
const _ray = new THREE.Raycaster();
function pick(sx, sy) { _ray.setFromCamera(new THREE.Vector2((sx / innerWidth) * 2 - 1, -(sy / innerHeight) * 2 + 1), V.camera); const p = V.terrain.raycast(_ray.ray); return p ? { x: +p.x.toFixed(3), z: +p.z.toFixed(3) } : null; }
/** 岛上的点 → 最近的（拍, 半径档） */
function snapXZ(x, z) { const k = Math.round(Math.atan2(z, x) / BEAT); return { step: ((k % STEPS) + STEPS) % STEPS, rq: Math.round(Math.hypot(x, z) / R_Q) }; }
let unlocked = false;
const unlock = () => { if (!unlocked) { unlocked = true; V.audio.unlock(); } };

window.__fxTest = {
  V, fx, A, SCEN, NEARS, fresh, stage, cross, remove, paintStream, pick, snapXZ, closeNear, closeByBeats, moveProp, addProp, removeProp, commit, findSpot, findSpots, visibleChange, bestSpot, unlock, log,
  /** 绘制调用：fx 两个对象开 / 关 */
  calls() {
    const objs = fx.drawObjects(), vis = objs.map((o) => o.visible);
    const a = V.stats();
    objs.forEach((o) => { o.visible = false; });
    const b = V.stats();
    objs.forEach((o, i) => { o.visible = vis[i]; });
    return { with: a.calls, without: b.calls, fx: a.calls - b.calls, fps: a.fps, cpuRenderMs: a.cpuRenderMs, stats: fx.stats() };
  },
};

// —— 5 面板 ——
const P = document.getElementById('fxp');
const btn = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { unlock(); fn(); }; return b; };
const row = (title, ...bs) => { const d = document.createElement('div'); d.className = 'r'; const t = document.createElement('b'); t.textContent = title; d.append(t, ...bs); return d; };
const h4 = (t) => { const h = document.createElement('h4'); h.textContent = t; return h; };
const cur = {};
P.append(h4(`fx 自测　挂载：${V.modules.mounted.join(' ')}　求值：${V.modules.react}`));
P.append(row('盒子', btn('示范盒', () => fresh()), btn('清已发现', () => fx.resetSeen())));
for (const r of REACTIONS) {
  if (!SCEN[r.rid]) continue;
  P.append(row(`${r.rid} ${r.name}`,
    btn('首演', () => { const s = stage(r.rid); if (s) cur[r.rid] = s; }),
    btn('过线', () => cur[r.rid] && cross(cur[r.rid].id)),
    btn('退回', () => { if (cur[r.rid]) { remove(cur[r.rid].id); delete cur[r.rid]; } })));
}
P.append(h4('差一点'));
for (const k of Object.keys(NEARS)) {
  P.append(row(k, btn('摆', () => { const s = stage(k); if (s) cur[k] = s; }), btn('过线', () => cur[k] && cross(cur[k].id)), btn('拿走', () => { if (cur[k]) { remove(cur[k].id); delete cur[k]; } })));
}
const pre = document.createElement('pre'); P.append(pre);
setInterval(() => { const c = V.stats(); pre.textContent = `fps ${c.fps}  calls ${c.calls}\n${JSON.stringify(fx.stats())}\n${JSON.stringify(log.last)}`; }, 500);
window.__fxTest.ready = true;
