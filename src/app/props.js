// 道具展示页。约定见 docs/props-api.md「展示页」。
// 网址参数：?id=pine（只看一样东西的全部状态）  &all=1（十样东西基础形态各一个）
//          &quality=low|high  &shot=close  &t=秒  &seed=整数（种子偏移）  &spin=1（转盘跟着时间转，默认不转）
// 不给 id 也不给 all：每样东西各占一圈，把各自的全部状态排开。
import * as THREE from 'three';
import { createWorld } from '../world/world.js';
import { createToonMaterial } from '../world/materials.js';
import { PAL } from '../world/shared.js';
import { cellToLocal } from '../core/grid.js';
import { createProp } from '../world/props/index.js';
import { propScale, footprintOf } from './pieces.js';

{ const l = document.createElement('link'); l.rel = 'icon'; l.href = 'data:,'; document.head.appendChild(l); }
const q = new URLSearchParams(location.search);
const quality = q.get('quality') === 'low' ? 'low' : 'high';
const LAP = 16;
const IDS = ['bell', 'pine', 'shroom', 'stone', 'lamp', 'snow', 'pond', 'mill', 'star', 'gift'];
const seedOff = q.get('seed') ? +q.get('seed') : 0;
const spinWithTime = q.get('spin') === '1';
// ?away=度数：把展示位转离灯下这么多度（看离灯远处、暗处的样子），并多一个机位 away 对准它们
const awaySpin = q.get('away') ? (-(+q.get('away')) * Math.PI) / 180 : 0;

// 各道具模块的可选导出 `states`（也接受挂在 default 上的 states）
const MODS = import.meta.glob('../world/props/*.js', { eager: true });
function statesOf(id) {
  for (const [p, m] of Object.entries(MODS)) {
    if (m.default && m.default.id === id) {
      const s = m.states || m.default.states;
      if (Array.isArray(s) && s.length) return s;
    }
  }
  return [{ name: '基础', derived: {} }];
}

const canvas = document.createElement('canvas');
canvas.style.cssText = 'width:100vw;height:100vh;display:block';
document.body.appendChild(canvas);
const world = createWorld({ canvas, quality });
// 展示页自用的两个机位（只加在本页的机位表上）：near 更贴近灯下一圈，看细节；s4 俯 60 度远看，查缩小后的轮廓
{
  const c = world.shots.close.target;
  world.shots.near = { target: [c[0] + 0.2, 0.45, c[2] - 0.1], pitch: 16, yaw: -16, dist: 5.2 };
  {
    const a = world.lanternWorldAngle + awaySpin, R4 = 4.3;
    world.shots.away = { target: [Math.sin(a) * R4, 0.4, Math.cos(a) * R4], pitch: 22, yaw: (a * 180) / Math.PI, dist: 6.5 };
  }
  world.shots.macro = { target: [c[0] + 0.25, 0.3, c[2] + 0.2], pitch: 14, yaw: -16, dist: 2.6 };
  {
    const a = world.lanternWorldAngle + awaySpin;
    world.shots.s4 = { target: [Math.sin(a) * 4.3, 0.3, Math.cos(a) * 4.3], pitch: 60, yaw: (a * 180) / Math.PI, dist: 15 };
  }
}

// —— 排布 ——
// 灯下（spin=0 时本地 step 0 在灯下），沿同一圈按 step 递增排开
const RING = 4;
const layout = [];   // { id, name, derived, ring, step }
const wantId = q.get('id');
if (wantId) {
  const st = statesOf(wantId);
  const n = st.length;
  st.forEach((s, i) => layout.push({ id: wantId, name: s.name, derived: s.derived, ring: RING, step: (i - Math.floor((n - 1) / 2) + 32) % 32 }));
} else if (q.get('all')) {
  IDS.forEach((id, i) => layout.push({ id, name: '基础', derived: {}, ring: RING, step: (i - 4 + 32) % 32 }));
} else {
  IDS.forEach((id, i) => {
    const st = statesOf(id);
    st.forEach((s, j) => layout.push({ id, name: s.name, derived: s.derived, ring: i % 8, step: (Math.floor(i / 8) * 16 + j - Math.floor((st.length - 1) / 2) + 32) % 32 }));
  });
}

function baseDerived(id, ring, step) {
  return { index: 0, kind: id, ring, step, form: id, formPath: [id], attrs: [], scoped: {}, states: [], decor: [], pop: null, links: {}, wonders: [], partners: {} };
}

const placeholderMat = createToonMaterial({ colors: PAL.placeholder });
function makePlaceholder() {
  const g = new THREE.ConeGeometry(0.24, 0.7, 10).translate(0, 0.35, 0);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(g, placeholderMat));
  return { group, footprint: { r: 0.24, h: 0.7 }, setState() {}, trigger() {}, update() {}, dispose() { g.dispose(); }, placeholder: true };
}

const items = [];
const warned = new Set();
for (const L of layout) {
  const seed = (L.ring * 32 + L.step) * 7919 + 13 + seedOff;
  const ctx = { quality, scale: propScale(L.ring), seed };
  let inst = null;
  try { inst = createProp(L.id, ctx); } catch (e) { console.error(`道具 ${L.id} create 出错`, e); }
  if (!inst) {
    if (!warned.has(L.id)) { console.warn(`道具 ${L.id} 尚未建模，用灰色占位体`); warned.add(L.id); }
    inst = makePlaceholder();
  }
  const { x, z } = cellToLocal(L.ring, L.step);
  inst.group.position.set(x, 0, z);
  inst.group.rotation.y = Math.atan2(x, z);   // 正面（本地 +z）朝盘外，和应用层一致
  world.turntable.add(inst.group);
  const derived = { ...baseDerived(L.id, L.ring, L.step), ...(L.derived || {}) };
  try { inst.setState(derived, { animate: false, delay: 0 }); } catch (e) { console.error(`道具 ${L.id} setState(${L.name}) 出错`, e); }
  items.push({ ...L, inst, x, z, derived });
}
console.log('展示顺序（step 递增）：' + items.map((it) => `${it.id}/${it.name}@${it.ring}:${it.step}`).join('  '));

function pushCasters() {
  world.setShadowCasters(items.map((it) => ({ x: it.x, z: it.z, ...footprintOf(it.inst, it.inst.placeholder ? 1 : propScale(it.ring)) })));
}
pushCasters();

let manualTime = null;
let lastT = 0;
const clock = new THREE.Clock();
function frame(t) {
  const dt = Math.max(0, Math.min(0.1, t - lastT)); lastT = t;
  world.setSpin(spinWithTime ? (-Math.PI * 2 * t) / LAP : awaySpin);
  for (const it of items) it.inst.update(dt, t);
  world.update(0, t);
  world.render();
}
function loop() {
  requestAnimationFrame(loop);
  if (manualTime !== null) return;
  frame(clock.getElapsedTime());
}
function onResize() { world.resize(window.innerWidth, window.innerHeight); }
window.addEventListener('resize', onResize);
onResize();
if (q.get('shot')) world.setShot(q.get('shot')); else world.setShot(wantId || q.get('all') ? 'close' : 'top');
if (q.get('t') !== null) { manualTime = +q.get('t'); frame(manualTime); }

/** 每个道具实例的三角面数与绘制调用数（只数可见部件） */
function propStats() {
  return items.map((it) => {
    let tris = 0, calls = 0, points = 0;
    it.inst.group.traverseVisible((o) => {
      if (o.isSprite) { calls++; tris += 2; return; }
      if (o.isPoints) { calls++; points += o.geometry.drawRange.count !== Infinity ? o.geometry.drawRange.count : o.geometry.attributes.position.count; return; }
      if (!o.isMesh && !o.isLine) return;
      const g = o.geometry;
      let n = g.index ? g.index.count : g.attributes.position.count;
      if (g.drawRange && g.drawRange.count !== Infinity) n = Math.min(n, g.drawRange.count);
      const inst = o.isInstancedMesh ? o.count : 1;
      if (inst === 0) return;
      calls++;
      if (o.isMesh) tris += (n / 3) * inst;
    });
    return { id: it.id, state: it.name, tris: Math.round(tris), calls, ...(points ? { points } : {}), placeholder: !!it.inst.placeholder };
  });
}

window.__mb = {
  ready: false,
  world,
  items,
  setShot(name) { world.setShot(name); if (manualTime !== null) frame(manualTime); },
  setTime(seconds) { manualTime = seconds; frame(seconds); },
  resume() { manualTime = null; },
  /** 所有道具同时被触发（弹一下、亮一下） */
  triggerAll(strength = 1) { for (const it of items) it.inst.trigger(strength); if (manualTime !== null) frame(manualTime); },
  /** 调试换形：第 i 个展示位改成某个 derived（可播表演） */
  setStateAt(i, derived, opts = { animate: true }) {
    const it = items[i]; if (!it) return;
    it.derived = { ...baseDerived(it.id, it.ring, it.step), ...derived };
    it.inst.setState(it.derived, opts); pushCasters();
  },
  propStats,
  grab() {
    frame(manualTime ?? clock.getElapsedTime());
    return canvas.toDataURL('image/jpeg', 0.92);
  },
  stats() {
    const gl = world.renderer.getContext();
    const t = manualTime ?? clock.getElapsedTime();
    const n = 20;
    frame(t); gl.finish();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) frame(t + i * 0.016);
    gl.finish();
    const ms = (performance.now() - t0) / n;
    if (manualTime !== null) frame(manualTime);
    return { ...world.stats(), frameMs: +ms.toFixed(2), quality, size: [canvas.width, canvas.height], props: propStats() };
  },
};
loop();
window.__mb.ready = true;
