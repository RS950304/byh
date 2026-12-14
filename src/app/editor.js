// 输入：指针 → 转盘格位（评审 5.1 加第 5 阶段的手机改造，第二轮试玩后改成「点东西 = 选中，拖东西 = 挪」）。
// 射线求交到 y=0 平面 → 转盘本地坐标（turntable.worldToLocal）→ 最近的可用格位。
//
// 点盘上的东西 = 选中它（浮条：移动 / 拿走 / 换成手上的），不放新的。手里拿着东西时只认它的身子和它那一格，
//   旁边的空格照样能放（候选小点点得到的地方一律算空格）；空手时认得宽一些。
// 按住盘上的东西拖 = 挪：转盘当场停住、镜头不动，松手落在虚影所在的格，拖到盘外松手 = 不挪。按住不动半秒也算拿起来。
// 放东西（手里拿着）：按下出虚影，松手放在虚影那一格。触屏手指拖开之后落点移到手指上方 60 像素（不被手指挡住），
//   原地慢慢点的人落点不会跑。鼠标悬停就有虚影。拖到盘外松手 = 不放。
// 从托盘拖图标到盘上松手也能放（ui.js 转过来 trayDrag），和点选并存。
// 虚影画在哪一格就放哪一格：镜头或转盘还在动时每帧重算落点。
// 放不上一定说原因：落点处红圈抖一下，手指旁出一张短纸签。两根手指快速轮流点 = 两次放置，移动了才算双指缩放。
// 转盘只在空白处横拖时转：空手时盘面的空地、舞台、盘外、盒沿；手里拿着东西时只有盘外和舞台。拿着、拖着东西时绝不转。
//   双指 = 缩放、转动、前后平移；滚轮 = 缩放。
// 拉线：两头的命中区放大（到它身子的屏幕距离，触屏 52 / 鼠标 40 像素，保证离脚下 44 / 32 以内一定抓到）；
//   拖过去松手，或点一下起点再点一下终点，都行；连不上说原因。拉线时单指不转盘。
// 手机：画布 touch-action:none，单指在转盘上不会滚动页面；托盘里横向滑动不受影响。
import * as THREE from 'three';
import { localToCell, cellToLocal, RINGS, STEPS, STAGE_RADIUS } from '../core/grid.js';
import { wireDelayBetween } from '../core/sequencer.js';
import { MAX_ITEMS } from '../core/items.js';
import { REFUSE_TEXT } from './texts.js';
import { createWireFallback } from './placeholders.js';
import { createProp } from '../world/props/index.js';
import { propScale, ropeLine } from './pieces.js';

const ITEM_RADIUS = 0.5;       // 空手点东西、橡皮的判定半径（再乘道具尺度的一部分）
const ITEM_PX = 26;            // 同上，屏幕像素下限
const BODY_PX = 10;            // 手里拿着东西时，身子的最小半径
const DOT_PX = 11;             // 点在候选小点这么近以内，一律算那个空格
const SNAP_TAP = 0.75;         // 点：离最近空格位多远以内算数
const SNAP_AIM = 1.1;          // 瞄准时放宽
const R_IN = 1.95, R_OUT = 7.45;   // 盘面上可放东西的范围（含一点余量）；之外算空白
const LIFT_MS = 500, MOVE_PX = 9;
const WIRE_PX = { touch: 52, mouse: 40 };
const AIM_UP = 60, AIM_RAMP_PX = 60;       // 手指拖开这么远，落点完全移到上方

export function createEditor({ canvas, world, view, ctl }) {
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const v = new THREE.Vector3();
  const ndc = new THREE.Vector2();
  let enabled = true;
  let hover = null;            // { cell, local, r, item }
  let mouse = null;            // 鼠标悬停处 { x, y }（镜头动时重算落点）
  let target = null;           // 将要放下的格位
  let stroke = null;           // 当前按住的手势 { type: 'aim'|'grab'|'tray'|'erase'|'wire'|'miss'|'rotate'|'pinch'|'duo'|'dead', id, … }
  const pointers = new Map();  // 按着的指针 id → { x, y }
  let hoverKey = '';
  let wobbleFeet = [];
  let wireFrom = -1;           // 点一下选中的线起点（等着点终点）
  let wireHot = -1;            // 拉线时指着的那样东西
  let sel = null;              // 选中的东西 { kind, ring, step }
  let moving = false;          // 点了浮条里的「移动」：下一次点空格就挪过去
  let spinKey = '';
  const stats = { placed: 0, moved: 0, selected: 0, refused: 0, reasons: {} };
  // 拖线时的预览就用真的红绳（半透明，几拍几只铃）
  let preview = null;
  try { preview = createProp('wire', { quality: world.quality, scale: 1, seed: 3 }); } catch (e) { preview = null; }
  if (!preview || typeof preview.setEnds !== 'function') preview = createWireFallback();
  preview.group.visible = false;
  world.turntable.add(preview.group);

  const now = () => performance.now();
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  function groundAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, world.camera);
    return ray.ray.intersectPlane(plane, v) ? v.clone() : null;
  }
  /** 转盘本地点 → 屏幕；dx 为再往屏幕右方挪多少世界单位 */
  function toScreen(x, y, z, dx = 0) {
    const rect = canvas.getBoundingClientRect();
    v.set(x, y, z);
    world.turntable.localToWorld(v);
    v.x += dx;                     // 机位都是 yaw 0 或很小，世界 x 即屏幕横向
    v.project(world.camera);
    return [rect.left + ((v.x + 1) / 2) * rect.width, rect.top + ((1 - v.y) / 2) * rect.height];
  }
  /** 手指旁说一句为什么放不上，落点处红圈抖一下 */
  function refuse(reason, p, x, y) {
    stats.refused++;
    stats.reasons[reason] = (stats.reasons[reason] || 0) + 1;
    ctl.deny(p ? { x: p.local.x, z: p.local.z } : null, x, y, REFUSE_TEXT[reason] || reason);
  }
  const whyNot = (p, full = true) => {
    if (full && ctl.box().items.length >= MAX_ITEMS) return 'full';
    if (!p || p.r >= R_OUT) return 'off';
    if (p.r <= R_IN) return 'center';
    return 'crowded';
  };
  const at = (c) => (c ? ctl.box().items.findIndex((it) => it.ring === c.ring && it.step === c.step) : -1);
  const sameCell = (a, b) => !!a && !!b && a.ring === b.ring && a.step === b.step;
  const onTable = (p) => p && p.r > R_IN && p.r < R_OUT;
  /** 正在往盘上放的是什么、从哪一格挪来（新放的没有 from） */
  function held() {
    if (stroke && stroke.type === 'grab' && stroke.lifted) return { kind: stroke.kind, from: stroke.cell };
    if (stroke && stroke.type === 'tray') return { kind: stroke.kind, from: null };
    if (ctl.tool()) return null;
    if (moving && sel) return { kind: sel.kind, from: sel };
    return ctl.kind() ? { kind: ctl.kind(), from: null } : null;
  }

  /** 到它身子（脚下到七成高的线段）的屏幕距离 */
  function bodyPx(it, x, y) {
    const c = cellToLocal(it.ring, it.step), b = ctl.bodyOf(it);
    const [ax, ay] = toScreen(c.x, 0, c.z), [bx, by] = toScreen(c.x, Math.min(1.1, b.h * 0.7), c.z);
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const k = L > 1e-6 ? clamp(((x - ax) * dx + (y - ay) * dy) / L, 0, 1) : 0;
    return { d: Math.hypot(x - ax - dx * k, y - ay - dy * k), foot: Math.hypot(x - ax, y - ay), r: Math.abs(toScreen(c.x, 0, c.z, b.r)[0] - ax) };
  }
  function pick(clientX, clientY, { wire = 0, skip = -1 } = {}) {
    const w = groundAt(clientX, clientY);
    if (!w) return null;
    world.turntable.updateMatrixWorld();
    const local = world.turntable.worldToLocal(w.clone());
    const r = Math.hypot(local.x, local.z);
    const cell = localToCell(local.x, local.z);
    let item = -1, best = 1;
    ctl.box().items.forEach((it, i) => {
      if (i === skip) return;
      let d;
      if (wire) d = bodyPx(it, clientX, clientY).d / wire;      // 拉线：只按屏幕距离找最近的
      else {
        const c = cellToLocal(it.ring, it.step), s = propScale(it.ring);
        const [sx, sy] = toScreen(c.x, 0.25 * s, c.z);
        d = Math.min(Math.hypot(c.x - local.x, c.z - local.z) / (ITEM_RADIUS * (0.6 + 0.4 * s)), Math.hypot(sx - clientX, sy - clientY) / ITEM_PX);
      }
      if (d < best) { best = d; item = i; }
    });
    return { local, world: w, r, cell: cell.dist < 0.45 && r > STAGE_RADIUS - 0.05 && r < 7.05 ? { ring: cell.ring, step: cell.step } : null, item, x: clientX, y: clientY };
  }
  /** 手里拿着东西时点到的是谁：身子或它那一格；点在别的空格的候选小点上就不算 */
  function bodyAt(p) {
    if (!p) return -1;
    const free = nearestFree(p.local, 0.6, null);
    if (free) { const c = cellToLocal(free.ring, free.step), [sx, sy] = toScreen(c.x, 0, c.z); if (Math.hypot(sx - p.x, sy - p.y) < DOT_PX) return -1; }
    const own = p.cell ? at(p.cell) : -1;
    if (own >= 0) { const c = cellToLocal(p.cell.ring, p.cell.step); if (Math.hypot(c.x - p.local.x, c.z - p.local.z) < 0.34) return own; }
    let best = -1, bd = 1;
    ctl.box().items.forEach((it, i) => {
      const b = bodyPx(it, p.x, p.y), d = b.d / Math.max(BODY_PX, b.r * 0.72);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  /** 离 local 最近的空格位；keep 为当前落点，给它一点黏性避免来回跳；from 为正在挪的那一格（算空） */
  function nearestFree(local, max, keep, from = null) {
    const taken = new Set(ctl.box().items.filter((it) => !sameCell(it, from)).map((it) => it.ring * STEPS + it.step));
    let best = null, bd = max;
    for (let ring = 0; ring < RINGS; ring++) for (let step = 0; step < STEPS; step++) {
      if (taken.has(ring * STEPS + step)) continue;
      const c = cellToLocal(ring, step);
      let d = Math.hypot(c.x - local.x, c.z - local.z);
      if (keep && keep.ring === ring && keep.step === step) d -= 0.07;
      if (d < bd) { bd = d; best = { ring, step }; }
    }
    return best;
  }

  function updateMarks() {
    if (!enabled) { ctl.marks({ mode: 'off', feet: [] }); return; }
    const tool = ctl.tool();
    const box = ctl.box();
    const editing = view.on;
    const from = stroke && stroke.type === 'wire' ? stroke.from : tool === 'wire' ? wireFrom : -1;
    if (from >= 0 && box.items[from]) {
      const feet = box.items.filter((_, i) => i !== from && ctl.canWire(from, i));
      ctl.marks({ mode: 'wire', editing, feet, from: box.items[from], hot: wireHot >= 0 && wireHot !== from ? box.items[wireHot] : null });
      return;
    }
    if (tool === 'wire') { ctl.marks({ mode: 'wire', editing, feet: box.items, hot: hover && hover.item >= 0 ? box.items[hover.item] : null }); return; }
    if (tool === 'erase') { ctl.marks({ mode: 'erase', editing, feet: hover && hover.item >= 0 && box.items[hover.item] ? [box.items[hover.item]] : [] }); return; }
    const h = held();
    const others = h && h.from ? box.items.filter((it) => !sameCell(it, h.from)) : box.items;
    // 桌面悬停在盘面上（没有落点时，如指着一样东西、或只是选中着）：也给拍线
    const overStep = hover && onTable(hover) ? (hover.item >= 0 && box.items[hover.item] ? box.items[hover.item].step : hover.cell ? hover.cell.step : null) : null;
    if (h) {
      // 手指没挪、是镜头在动：虚影当场换格，不滑过去（松手时它就在落点上）
      const base = { snap: !!stroke && stroke.type === 'aim' && !(stroke.far > MOVE_PX), free: others, kind: h.kind, items: others, feet: wobbleFeet, sel: h.from ? null : sel, beat: target ? target.step : overStep };
      if (target) ctl.marks({ ...base, mode: 'hold', editing: true, hover: target });
      else ctl.marks({ ...base, mode: 'idle', editing, feet: hover && hover.body >= 0 && box.items[hover.body] ? [box.items[hover.body]] : [] });
      return;
    }
    ctl.marks({ mode: 'idle', editing, feet: hover && hover.item >= 0 && box.items[hover.item] ? [box.items[hover.item]] : [], sel, beat: sel ? overStep ?? sel.step : null });
  }

  /** 桌面拿着东西移动：能和它起反应的邻居晃一下、脚下亮一圈（只提示「会有事」，不提示是什么；不提示奇观） */
  function hoverHint() {
    const h = held();
    const key = h && target ? `${h.kind}:${target.ring}:${target.step}` : '';
    if (key === hoverKey) return;
    hoverKey = key;
    wobbleFeet = [];
    if (!h || !target || sameCell(target, h.from)) return;
    wobbleFeet = ctl.wouldReact(h.kind, target.ring, target.step, h.from);
    ctl.wobble(wobbleFeet);
  }

  // —— 选中 ——
  function select(cell, quiet = false) {
    const i = at(cell);
    const next = i >= 0 ? { kind: ctl.box().items[i].kind, ring: cell.ring, step: cell.step } : null;
    const was = sel;
    sel = next; moving = false;
    if (next && !quiet) { stats.selected++; ctl.poke(i); }
    if (!!was || !!next) ctl.onSelect(next);
    updateMarks();
  }
  function startMove() { if (!sel) return; moving = true; target = null; ctl.onSelect(sel); updateMarks(); }

  // —— 把东西放到格位上 ——
  /** 放下新的；core 拒绝也说原因。返回是否放上了 */
  function put(kind, cell, p, x, y) {
    const r = ctl.placeAt(kind, cell.ring, cell.step, ctl.newStroke());
    if (r.ok) { stats.placed++; if (sel) select(null); return true; }
    refuse(r.error.code === 'CAPACITY_ITEMS' ? 'full' : r.error.code === 'OCCUPIED' ? 'taken' : r.error.message, p, x, y);
    return false;
  }
  function moveTo(from, cell, keepSel) {
    if (sameCell(from, cell)) return false;
    const r = ctl.moveItem(from, cell);
    if (!r.ok) return false;
    stats.moved++;
    moving = false;
    if (keepSel || sameCell(sel, from)) select(cell, true);
    return true;
  }
  /** 松手：有虚影就放在虚影那一格 */
  function drop(h, t, x, y) {
    if (t) { if (h.from) { if (!moveTo(h.from, t, false)) select(h.from); return true; } return put(h.kind, t, pick(x, y), x, y); }
    return false;
  }

  function wirePreview(p) {
    const box = ctl.box();
    const a = box.items[stroke.from];
    if (!a) return;
    const ca = cellToLocal(a.ring, a.step);
    let to = null, bad = null;
    if (p.item >= 0 && p.item !== stroke.from) {
      to = box.items[p.item];
      const chk = ctl.checkWire(stroke.from, p.item);
      if (!chk.ok) bad = wireWhy(chk.error);
    }
    if (wireHot !== (to ? p.item : -1)) { wireHot = to ? p.item : -1; if (to && !bad) ctl.wobble([to]); }
    const tc = to || p.cell || localToCell(p.local.x, p.local.z);
    const beats = wireDelayBetween(a, tc);
    const end = to ? cellToLocal(to.ring, to.step) : { x: p.local.x, z: p.local.z };
    preview.group.visible = true;
    const A = new THREE.Vector3(ca.x, 0.72, ca.z), B = new THREE.Vector3(end.x, 0.72, end.z);
    preview.setEnds(A, B, beats, { preview: true });
    if (preview.labelAnchor) ctl.rope({ ...ropeLine(A, B, preview), hot: true, bad: !!bad });
    // 纸签在绳中点上方
    const [sx, sy] = toScreen((ca.x + end.x) / 2, 0.9, (ca.z + end.z) / 2);
    ctl.tag(sx, sy, bad ? bad : `${beats} 拍`, !!bad);
    stroke.target = to ? p.item : -1;
  }
  const wireWhy = (err) => REFUSE_TEXT[err.code] || err.message;

  // —— 瞄准：落点 = 指针处（触屏拖开后为手指上方）最近的空格位 ——
  function aimPoint() {
    const s = stroke;
    const q = !s.touch ? 0 : s.type === 'tray' ? 1 : clamp(((s.far || 0) - MOVE_PX) / AIM_RAMP_PX, 0, 1);
    const gx = (s.gx || 0) * (1 - q), gy = (s.gy || 0) * (1 - q);
    return [s.x + gx, s.y + gy - AIM_UP * q];
  }
  function aim() {
    const h = held();
    const [x, y] = aimPoint();
    const p = stroke.type === 'tray' && stroke.over ? null : pick(x, y);
    const full = h && !h.from && ctl.box().items.length >= MAX_ITEMS;
    target = h && !full && p && p.r > R_IN - 0.35 && p.r < R_OUT + 0.25 ? nearestFree(p.local, stroke.far > MOVE_PX || stroke.type !== 'aim' ? SNAP_AIM : SNAP_TAP, target, h.from) : null;
    updateMarks();
  }
  function far(e) {
    stroke.x = e.clientX; stroke.y = e.clientY;
    stroke.far = Math.max(stroke.far || 0, Math.hypot(e.clientX - stroke.x0, e.clientY - stroke.y0));
  }
  /** 把按住的那样拿起来 */
  function lift() {
    const s = stroke;
    if (at(s.cell) < 0) { stroke = { type: 'dead' }; return; }
    ctl.freeze();
    s.lifted = true;
    const c = cellToLocal(s.cell.ring, s.cell.step), [sx, sy] = toScreen(c.x, 0, c.z);
    s.gx = clamp(sx - s.x0, -40, 40); s.gy = clamp(sy - s.y0, -10, 60);
    s.far = Math.max(s.far || 0, 0);
    target = { ring: s.cell.ring, step: s.cell.step };
    ctl.lifted(s.cell, true);
    if (sel && !sameCell(sel, s.cell)) select(null);
    moving = false;
    ctl.onSelect(sel);             // 浮条先收起
  }

  function startRotate(e, p, still = false) {
    stroke = { type: 'rotate', id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: now(), w: p && p.world, moved: false, turn: false, still, p };
    view.grabSpin();
  }
  function doRotate(x, y) {
    const w = groundAt(x, y);
    if (w && stroke.w) {
      const dx = w.x - stroke.w.x, dz = w.z - stroke.w.z;
      const r2 = Math.max(9, w.x * w.x + w.z * w.z);
      // 盘外、舞台上拖动也按横向走：在镜头这半边直接用横向位移
      const dTheta = w.z > 1.5 || stroke.type === 'pinch' ? dx / Math.max(3, Math.min(7, Math.sqrt(r2))) : (w.z * dx - w.x * dz) / r2;
      view.rotate(dTheta, Math.max(0.004, (now() - stroke.t) / 1000));
    }
    stroke.w = w; stroke.t = now();
  }
  function cancelStroke() {
    if (!stroke) return;
    if (stroke.type === 'wire') hidePreview();
    if (stroke.type === 'grab' && stroke.lifted) ctl.lifted(stroke.cell, false);
    const was = stroke;
    stroke = null; target = null; wobbleFeet = [];
    if ((was.type === 'grab' && was.lifted) || was.type === 'tray') ctl.peek();
  }
  function hidePreview() { preview.group.visible = false; ctl.tag(0, 0, null); ctl.rope(null); wireHot = -1; }
  /** 第二根手指落下：先当成两次点，谁移动了才变成双指缩放 */
  function startDuo(e) {
    const s = stroke;
    stroke = { type: 'duo', t: now(), taps: [{ id: s.id, x0: s.x0, y0: s.y0 }, { id: e.pointerId, x0: e.clientX, y0: e.clientY }] };
    target = null;
  }
  function tapPlace(x, y) {
    const p = pick(x, y), h = held();
    if (!h) return;
    const c = onTable(p) ? nearestFree(p.local, SNAP_TAP, null, h.from) : null;
    if (c) { if (h.from) moveTo(h.from, c, true); else put(h.kind, c, p, x, y); } else refuse(whyNot(p, !h.from), p, x, y);
  }
  function startPinch() {
    cancelStroke();
    const [a, b] = [...pointers.values()];
    stroke = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, t: now(), w: null };
    stroke.w = groundAt(stroke.mx, stroke.my);
    view.grabSpin();
    updateMarks();
  }
  /** 以屏幕上某点为中心缩放：缩放后把那一点的前后位置对回来 */
  function zoomAt(f, x, y) {
    const before = groundAt(x, y);
    view.zoomBy(f);
    const after = groundAt(x, y);
    if (before && after) view.panZ(before.z - after.z);
  }
  function movePinch() {
    if (pointers.size < 2) return;
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    doRotate(mx, my);
    const g0 = groundAt(stroke.mx, stroke.my), g1 = groundAt(mx, my);
    if (g0 && g1) view.panZ(g0.z - g1.z);
    if (stroke.d > 10) zoomAt(d / stroke.d, mx, my);
    stroke.d = d; stroke.mx = mx; stroke.my = my;
    stroke.w = groundAt(mx, my);
  }

  function onDown(e) {
    if (!enabled) return;
    if (e.button !== undefined && e.button > 0) return;
    if (stroke && stroke.type === 'tray') return;
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    view.hold(true);
    const tool = ctl.tool();
    const touch = e.pointerType !== 'mouse';
    if (pointers.size === 2 && touch) {
      if (view.on && held() && stroke && stroke.type === 'aim' && !(stroke.far > MOVE_PX)) startDuo(e);
      else if (stroke && stroke.type === 'grab' && stroke.lifted) return;             // 正拖着东西，第二根手指不算
      else if (view.on) startPinch(); else cancelStroke();
      return;
    }
    if (pointers.size > 2) return;
    const p = pick(e.clientX, e.clientY, tool === 'wire' ? { wire: touch ? WIRE_PX.touch : WIRE_PX.mouse } : {});
    hover = p;
    if (!p) { if (view.on) startRotate(e, p); return; }
    if ((ctl.kind() || tool) && !view.on) ctl.enterEdit();

    if (tool === 'wire') {
      ctl.freeze();
      if (p.item >= 0) stroke = { type: 'wire', from: p.item, id: e.pointerId, target: -1, x0: e.clientX, y0: e.clientY, moved: false, p, touch };
      else stroke = { type: 'miss', id: e.pointerId, p };              // 想从东西上拉却没抓着：单指怎么拖都不转盘，松手说一声
    } else if (tool === 'erase') {
      if (p.item >= 0) {
        stroke = { type: 'erase', id: e.pointerId, sid: ctl.newStroke(), first: p.item, x0: e.clientX, y0: e.clientY, done: false };
        if (!touch) { ctl.eraseAt(ctl.box().items[p.item], stroke.sid); stroke.done = true; }
      } else startRotate(e, p);
    } else {
      const h = held();
      const i = h ? bodyAt(p) : p.item;
      const base = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: now(), far: 0, touch };
      if (i >= 0) {
        const it = ctl.box().items[i];
        stroke = { ...base, type: 'grab', cell: { ring: it.ring, step: it.step }, kind: it.kind, lifted: false };
        target = null;
        view.grabSpin();
      } else if (h && onTable(p)) {
        stroke = { ...base, type: 'aim' };
        view.grabSpin();
        // 鼠标悬停的虚影在哪就从哪开始，按下不会跳格
        if (touch) target = null;
        aim();
      } else startRotate(e, p, !!h && onTable(p));
    }
    updateMarks();
  }

  function onMove(e) {
    if (!enabled) return;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (stroke && stroke.type === 'pinch') { movePinch(); return; }
    if (stroke && stroke.type === 'duo') {
      const t = stroke.taps.find((x) => x.id === e.pointerId);
      if (t && Math.hypot(e.clientX - t.x0, e.clientY - t.y0) > MOVE_PX) { if (pointers.size >= 2) startPinch(); else stroke = { type: 'dead' }; }
      return;
    }
    if (stroke && stroke.type !== 'tray' && stroke.id === e.pointerId) {
      const s = stroke;
      if (s.type === 'aim') { far(e); aim(); hoverHint(); return; }
      if (s.type === 'grab') {
        far(e);
        if (!s.lifted && s.far > MOVE_PX) lift();
        if (stroke.type === 'grab' && s.lifted) { aim(); hoverHint(); }
        return;
      }
      if (s.type === 'rotate') {
        if (!s.moved && Math.hypot(e.clientX - s.x0, e.clientY - s.y0) > MOVE_PX) {
          s.moved = true;
          s.turn = !s.still && Math.abs(e.clientX - s.x0) >= Math.abs(e.clientY - s.y0);       // 只有横拖才转
          s.w = groundAt(e.clientX, e.clientY);
        }
        if (s.turn && view.on) doRotate(e.clientX, e.clientY); else s.t = now();
        return;
      }
      if (s.type === 'miss' || s.type === 'dead') return;
      const p = s.type === 'wire' ? pick(e.clientX, e.clientY, { wire: s.touch ? WIRE_PX.touch : WIRE_PX.mouse, skip: s.from }) : pick(e.clientX, e.clientY);
      hover = p;
      if (!p) return;
      if (s.type === 'erase') {
        if (!s.done && Math.hypot(e.clientX - s.x0, e.clientY - s.y0) > MOVE_PX) {
          s.done = true;
          if (ctl.box().items[s.first]) ctl.eraseAt(ctl.box().items[s.first], s.sid);
        } else if (s.done && p.item >= 0) ctl.eraseAt(ctl.box().items[p.item], s.sid);
      } else if (s.type === 'wire') {
        if (Math.hypot(e.clientX - s.x0, e.clientY - s.y0) > MOVE_PX) s.moved = true;
        if (s.moved) wirePreview(p);
      }
      updateMarks();
      return;
    }
    if (e.pointerType === 'mouse' && !stroke) {
      mouse = { x: e.clientX, y: e.clientY };
      const tool = ctl.tool();
      if ((ctl.kind() || tool) && !view.on) ctl.enterEdit();
      hoverAt();
      if (tool === 'wire' && wireFrom >= 0 && hover) {
        // 已点了起点：绳子跟着光标走
        stroke = { type: 'wire', from: wireFrom, id: -1 };
        wirePreview(hover.item === wireFrom ? { ...hover, item: -1 } : hover);
        stroke = null;
        updateMarks();
      }
    }
  }
  /** 鼠标悬停处的落点（移动时、镜头或转盘在动时都重算，虚影永远在光标下） */
  function hoverAt() {
    const tool = ctl.tool(), h = held();
    const p = pick(mouse.x, mouse.y, tool === 'wire' ? { wire: WIRE_PX.mouse } : {});
    hover = p;
    if (p) p.body = h ? bodyAt(p) : -1;
    const full = h && !h.from && ctl.box().items.length >= MAX_ITEMS;
    target = h && !full && onTable(p) && p.body < 0 ? nearestFree(p.local, SNAP_TAP, target, h.from) : null;
    canvas.classList.toggle('over-item', !tool && !!p && (h ? p.body >= 0 : p.item >= 0));
    hoverHint();
    updateMarks();
  }

  function connect(from, to, x, y) {
    if (to === undefined || to < 0) { refuse('wireEnd', null, x, y); return false; }
    const r = ctl.addWire(from, to);
    if (!r.ok) { refuse(r.error.code, null, x, y); return false; }
    return true;
  }
  /** 点一下：没有起点就当起点；已有起点就连过去；再点一次起点取消 */
  function tapWire(i, x, y) {
    if (wireFrom < 0 || !ctl.box().items[wireFrom]) { wireFrom = i; ctl.poke(i); ctl.tag(x, y - 24, '再点另一头'); return; }
    const from = wireFrom;
    wireFrom = -1;
    if (from !== i) connect(from, i, x, y);
  }

  function onUp(e, cancelled = false) {
    pointers.delete(e.pointerId);
    if (!pointers.size) view.hold(false);
    if (!stroke || stroke.type === 'tray') return;
    if (stroke.type === 'pinch') { if (pointers.size < 2) stroke = { type: 'dead' }; if (!pointers.size) stroke = null; updateMarks(); return; }
    if (stroke.type === 'dead') { if (!pointers.size) stroke = null; return; }
    if (stroke.type === 'duo') {
      const t = stroke.taps.find((x) => x.id === e.pointerId);
      if (t) stroke.taps = stroke.taps.filter((x) => x !== t);
      // 两根手指都按着超过 0.6 秒不动，多半是想缩放，不算点
      if (t && !cancelled && now() - stroke.t < 600) tapPlace(t.x0, t.y0);
      if (!pointers.size || !stroke.taps.length) stroke = null;
      updateMarks();
      return;
    }
    if (stroke.id !== e.pointerId) return;
    const s = stroke, h = held(), t = target;
    const x = e.clientX, y = e.clientY;
    if (s.type === 'grab' && s.lifted) {
      const [ax, ay] = cancelled ? [0, 0] : aimPoint();
      ctl.lifted(s.cell, false);
      stroke = null; target = null; wobbleFeet = []; hoverKey = '';
      if (!cancelled) {
        if (t) drop(h, t, ax, ay);
        else { const p = pick(ax, ay); if (onTable(p)) refuse(whyNot(p, false), p, x, y); }        // 拖到盘外松手 = 不挪
      }
      ctl.peek();                  // 放完才温和推近，拖的时候镜头不动
    } else if (!cancelled) {
      if (s.type === 'wire') {
        hidePreview();
        if (s.moved) { wireFrom = -1; connect(s.from, s.target, x, y); } else tapWire(s.from, x, y);
      } else if (s.type === 'miss') {
        if (wireFrom >= 0 && !onTable(s.p)) { wireFrom = -1; hidePreview(); } else refuse(wireFrom >= 0 ? 'wireEnd' : 'wireStart', s.p, x, y);
      } else if (s.type === 'grab') {
        stroke = null;
        if (sameCell(sel, s.cell)) { if (moving) { moving = false; ctl.onSelect(sel); } else select(null); } else select(s.cell);
      } else if (s.type === 'aim') {
        const [ax, ay] = aimPoint();
        if (t && h) { if (h.from) moveTo(h.from, t, true); else put(h.kind, t, pick(ax, ay), x, y); } else {
          const p = pick(ax, ay);
          // 拖到盘外松手 = 不放，是用户自己的意思，不提示
          if (!(s.far > MOVE_PX) || onTable(p)) refuse(whyNot(p, !(h && h.from)), p, x, y);
        }
      } else if (s.type === 'erase' && !s.done) {
        if (ctl.box().items[s.first]) ctl.eraseAt(ctl.box().items[s.first], s.sid);
      } else if (s.type === 'rotate' && !s.moved) tapBlank(s.p, x, y);
    } else if (s.type === 'wire') hidePreview();
    stroke = null;
    target = null;
    hoverKey = ''; wobbleFeet = [];
    if (e.pointerType !== 'mouse') hover = null; else if (mouse) { mouse = { x, y }; hoverAt(); }
    updateMarks();
  }
  /** 点在空白处 */
  function tapBlank(p, x, y) {
    const tool = ctl.tool(), h = held();
    if (tool === 'erase') { refuse('eraseNone', p, x, y); return; }
    if (h) { if (moving && !onTable(p)) { moving = false; ctl.onSelect(sel); } else refuse(whyNot(p, !h.from), p, x, y); return; }
    if (p && p.r < STAGE_RADIUS) { ctl.poke(-1); return; }
    if (sel) { select(null); return; }
    if (!onTable(p)) return;
    if (view.on || ctl.justDropped()) refuse('empty', p, x, y);
    if (!view.on) ctl.peek();      // 什么都没拿：温和推近一半，盒沿还看得见
  }

  // —— 从托盘拖过来（ui.js 转发按钮上的指针事件；overTray 为手指还在托盘上） ——
  function trayDrag(phase, kind, e, overTray) {
    if (!enabled) return;
    if (phase === 'start') {
      if (stroke) cancelStroke();
      ctl.freeze();
      if (sel) select(null);
      stroke = { type: 'tray', kind, id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, touch: e.pointerType !== 'mouse', over: true, far: 0 };
      target = null;
      aim();
      return;
    }
    if (!stroke || stroke.type !== 'tray') return;
    stroke.over = overTray;
    if (phase === 'move') { far(e); aim(); hoverHint(); return; }
    const [ax, ay] = aimPoint();
    const t = target, k = stroke.kind, over = stroke.over;
    stroke = null; target = null; wobbleFeet = []; hoverKey = '';
    if (phase === 'end' && !over) {
      const p = pick(ax, ay);
      if (t) put(k, t, p, e.clientX, e.clientY);
      else if (onTable(p) || ctl.box().items.length >= MAX_ITEMS) refuse(whyNot(p), p, e.clientX, e.clientY);
    }
    ctl.peek();
    updateMarks();
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', (e) => onUp(e));
  canvas.addEventListener('pointercancel', (e) => onUp(e, true));
  canvas.addEventListener('pointerleave', (e) => { if (!stroke && e.pointerType === 'mouse') { hover = null; mouse = null; target = null; hoverKey = ''; wobbleFeet = []; updateMarks(); } });
  canvas.addEventListener('wheel', (e) => {
    if (!enabled) return;
    e.preventDefault();
    if (!view.on || (stroke && stroke.type !== 'pinch')) return;       // 拖着东西时不缩放
    zoomAt(Math.exp(-e.deltaY * 0.0012), e.clientX, e.clientY);
  }, { passive: false });
  // 单指在转盘上不滚动页面（老 iOS 不认 touch-action 时兜底）
  canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  return {
    refresh() {
      // 选中的东西没了（撤销、拿走、换盒子）或换成别的了
      if (sel) { const i = at(sel), it = i >= 0 ? ctl.box().items[i] : null; if (!it || ctl.tool()) { sel = null; moving = false; ctl.onSelect(null, true); } else if (it.kind !== sel.kind) sel = { ...sel, kind: it.kind }; }
      if (!held() && !(stroke && (stroke.type === 'grab' || stroke.type === 'tray'))) { target = null; wobbleFeet = []; hoverKey = ''; if (stroke && (stroke.type === 'aim' || stroke.type === 'duo')) stroke = null; }
      if (ctl.tool() !== 'wire' && (wireFrom >= 0 || (stroke && stroke.type === 'wire'))) { wireFrom = -1; hidePreview(); if (stroke && stroke.type === 'wire') stroke = null; }
      if (wireFrom >= ctl.box().items.length) wireFrom = -1;
      if (stroke && stroke.type === 'grab' && at(stroke.cell) < 0) { stroke = { type: 'dead' }; target = null; }
      updateMarks();
    },
    update(dt, t) {
      preview.update(dt, t);
      // 镜头或转盘在动：落点每帧跟着指针重算
      const key = `${world.turntable.rotation.y.toFixed(5)}:${view.moving ? t : ''}`;
      const changed = key !== spinKey;
      spinKey = key;
      if (stroke && stroke.type === 'grab' && !stroke.lifted && now() - stroke.t > LIFT_MS) { lift(); if (stroke.type === 'grab') aim(); }
      if (!changed) return;
      if (stroke && (stroke.type === 'aim' || stroke.type === 'tray' || (stroke.type === 'grab' && stroke.lifted))) aim();
      else if (!stroke && mouse && enabled) hoverAt();
    },
    setEnabled(on) { enabled = on; if (!on) { cancelStroke(); sel = null; moving = false; wireFrom = -1; hidePreview(); pointers.clear(); view.hold(false); hover = null; mouse = null; } updateMarks(); },
    trayDrag,
    select, startMove,
    cancelMove() { if (moving) { moving = false; target = null; ctl.onSelect(sel); updateMarks(); } },
    get selected() { return sel ? { ...sel, index: at(sel), moving } : null; },
    /** 正在拖着的东西（浮条要收起、没有落点时图标跟着手指） */
    get dragging() { return stroke && (stroke.type === 'tray' || (stroke.type === 'grab' && stroke.lifted)) ? { kind: stroke.kind, x: stroke.x, y: stroke.y, has: !!target } : null; },
    get target() { return target; },
    get stroke() { return stroke ? stroke.type : null; },
    /** 自动化：模拟「手指停在某格」以截编辑标记 */
    simulateHover(ring, step) {
      const c = cellToLocal(ring, step);
      hover = { cell: { ring, step }, item: -1, body: -1, r: Math.hypot(c.x, c.z), local: c };
      target = { ring, step };
      hoverKey = ''; hoverHint();
      updateMarks();
    },
    /** 自动化：模拟正在从 fromIndex 拉线到某格（截纸签用） */
    simulateWire(from, ring, step) {
      const c = cellToLocal(ring, step);
      const box = ctl.box();
      const item = box.items.findIndex((it) => it.ring === ring && it.step === step);
      stroke = { type: 'wire', from, id: -1, moved: true };
      wirePreview({ local: { x: c.x, z: c.z }, cell: { ring, step }, item });
      updateMarks();
    },
    endSimulation() { stroke = null; target = null; wireFrom = -1; hidePreview(); hover = null; updateMarks(); },
    /** 自动化：放置记账 { placed, moved, selected, refused, reasons } */
    get stats() { return { ...stats, reasons: { ...stats.reasons } }; },
    get wireFrom() { return wireFrom; },
    get previewVisible() { return preview.group.visible; },
  };
}
