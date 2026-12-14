// B 线地面测试页（src/v2/ground-test.html）：借 lab/brush.html 的整套场景，演示并自测 terrain 的新接口。
//   ① 雪上放灯 → 融雪波前（setWave 槽 0，1.2 秒）→ 落定（setDerived）
//   ② 水边放雪人 → 结冰波前（槽 1，1.5 秒）
//   ③ 拿走灯 → 退回（槽 0，invert，0.5 秒）
//   ④ 星星在水边 → 倒影光带（setReflections）；灯在融水边也有。小松挨着灯 → 脚下一小圈春天（setSprings）
// 求值用 A 线的 src/v2/react（evaluate）；没有就用本文件里按 contract §2.1 写的简版（只算暖区、融雪、结冰、倒影、暖意）。
// 自动化接口 window.__gt：reset / step(name, frac?) / play(name) / settleAll / cam(shot) / selftest() / perf()
import * as THREE from 'three';
import { rebuild, quantize } from './data/grid.js';
import { GRID, KINDS, OUT, sym, symKind, symLevel, inside, cellCenter, encodeBox3 } from './data/codec3.js';
import { COS32, SIN32, R_Q, STEPS, DERIVED, R2 } from './contract.js';
import { makeTree, makeLamp, makeSnowman } from '../../lab/props.js';
import { makeGlowTexture } from '../../lab/textures.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
while (!(window.__lab && window.__lab.ready)) await sleep(50);
const lab = window.__lab, terrain = lab.terrain, scene = lab.scene;
const logEl = document.getElementById('gtlog');
const log = (s) => { if (logEl) logEl.textContent = s; console.log('[gt]', s); };

// —— 求值器：A 线的，或简版 ——
let evaluate = null, evaluator = 'fake';
try { ({ evaluate } = await import('./react/index.js')); evaluator = 'react'; } catch (e) { /* A 线未交付 */ }
function fakeEvaluate(base) {
  const C = 48 * 48, derived = new Uint8Array(C), warm = new Uint8Array(C);
  const pos = base.props.map((p) => { const r = p.rq * R_Q; return { ...p, x: r * COS32[p.step], z: r * SIN32[p.step] }; });
  const lamps = pos.filter((p) => p.kind === 'lamp'), men = pos.filter((p) => p.kind === 'snowman');
  for (let n = 0; n < C; n++) {
    const s = base.grid[n]; if (s === OUT) continue;
    const i = n % 48, j = (n / 48) | 0, [x, z] = cellCenter(i, j), k = KINDS[symKind(s)];
    for (const l of lamps) if ((x - l.x) ** 2 + (z - l.z) ** 2 <= R2.MELT) warm[n] = 1;
    if ((k === 'snow' || k === 'snowgrass') && warm[n]) derived[n] = DERIVED.MELT;
    else if ((k === 'water' || symLevel(s) === 2) && !warm[n] && men.some((m) => (x - m.x) ** 2 + (z - m.z) ** 2 <= R2.FREEZE)) derived[n] = DERIVED.ICE;
  }
  const propStates = {};
  for (const p of pos) {
    const st = [];
    if ((p.kind === 'lamp' || p.kind === 'star')) {
      for (let n = 0; n < C; n++) {
        const s = base.grid[n]; if (s === OUT) continue;
        const [x, z] = cellCenter(n % 48, (n / 48) | 0), k = KINDS[symKind(s)];
        if ((k === 'water' || symLevel(s) === 2 || derived[n]) && (x - p.x) ** 2 + (z - p.z) ** 2 <= R2.WATER) { st.push('reflect'); break; }
      }
    }
    if (p.kind === 'tree' && lamps.some((l) => (l.x - p.x) ** 2 + (l.z - p.z) ** 2 <= R2.ADJ)) st.push('warmth');
    propStates[p.id] = { states: st };
  }
  return { derived, warm, propStates };
}
const evalBase = (base) => (evaluate ? evaluate(base) : fakeEvaluate(base));

// —— 立件 ——
const glowTex = makeGlowTexture();
const leafTex = await new THREE.TextureLoader().loadAsync('/lab/tex/leaf_pine_1k.png').then((t) => { t.colorSpace = THREE.SRGBColorSpace; return t; });
let buildStar = null;
try { ({ buildStar } = await import('../../lab/props/star.js')); } catch (e) { /* D1 未交付：用占位 */ }
function placeholderStar() {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.7, 2.0) }));
  m.position.y = 1.2; g.add(m); g.userData.lightY = 1.2; return g;
}
const MAKERS = {
  lamp: () => makeLamp(glowTex), snowman: () => makeSnowman(), tree: () => makeTree(leafTex, 3, {}),
  star: () => { const g = buildStar ? buildStar({ glowTex }) : placeholderStar(); return g; },
};
const LIGHT_COLOR = { lamp: '#ffc27a', star: '#b8ccff' };   // contract STATE_COLOR N5warm / N5cold
/** 吸附到（拍, 半径档），位置按 contract §3 的运算顺序算 */
function snap(x, z) {
  let step = Math.round(Math.atan2(z, x) / (2 * Math.PI / STEPS)); step = ((step % STEPS) + STEPS) % STEPS;
  const rq = Math.round(Math.hypot(x, z) / R_Q), r = rq * R_Q;
  return { step, rq, x: r * COS32[step], z: r * SIN32[step] };
}
let nextId = 1;
function addProp(kind, at) {
  const g = MAKERS[kind]();
  g.userData.type = kind;
  g.rotation.y = kind === 'snowman' ? Math.atan2(lab.camera.position.x - at.x, lab.camera.position.z - at.z) : 0.6;
  g.position.set(at.x, terrain.height(at.x, at.z), at.z);
  scene.add(g);
  const p = { type: kind, g, x: at.x, z: at.z, yaw: g.rotation.y, t: 1, dying: false, id: nextId++, step: at.step, rq: at.rq };
  lab.props.push(p);
  return p;
}
function removeKind(kind) {
  const p = lab.props.find((q) => q.type === kind && !q.dying);
  if (!p) return;
  scene.remove(p.g); lab.props.splice(lab.props.indexOf(p), 1);
}

// —— 场景：左雪地（放灯处），中间一条溪流入右边的池塘，雪人站在溪口，星星在池东岸，小松在雪地边挨着灯 ——
const P = { lamp: snap(-2.35, 1.0), snowman: snap(0.95, 0.5), star: snap(4.0, 1.25), tree: snap(-0.95, 0.15) };
const SNOW_C = [P.lamp.x, P.lamp.z], SNOW_R = 2.3, POND_C = [2.35, 1.5], POND_R = 1.45;
const STREAM = [[0.15, -3.3], [0.45, -1.6], [0.85, -0.1], [1.45, 1.0]];
function segDist(x, z, a, b) {
  const vx = b[0] - a[0], vz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz)));
  return Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t);
}
function buildGrid() {
  const g = new Uint8Array(GRID * GRID).fill(OUT), KI = (k) => KINDS.indexOf(k);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    if (!inside(i, j)) continue;
    const [x, z] = cellCenter(i, j);
    let k = 'grass', lv = 0;
    if (Math.hypot(x - SNOW_C[0], z - SNOW_C[1]) < SNOW_R) k = 'snow';
    let sd = 9; for (let s = 0; s < STREAM.length - 1; s++) sd = Math.min(sd, segDist(x, z, STREAM[s], STREAM[s + 1]));
    if (sd < 0.3) k = 'water';
    if (Math.hypot(x - POND_C[0], z - POND_C[1]) < POND_R) { k = 'water'; lv = 2; }
    g[j * GRID + i] = sym(KI(k), lv);
  }
  return g;
}

let cur = null;                       // 当前求值结果（已落定的那份）
const pending = [null, null];         // 停在半路的波前（step(name, frac) 用）
function evalNow() {
  const base = { grid: quantize(terrain), props: lab.props.filter((p) => !p.dying).map((p) => ({ id: p.id, kind: p.type, step: p.step, rq: p.rq, yaw: 0 })) };
  return evalBase(base);
}
/** 常驻：倒影光带、暖意春天（按结果里的状态） */
function applyResident(res) {
  const refl = [], springs = [];
  for (const p of lab.props) {
    const st = res.propStates && res.propStates[p.id];
    if (!st) continue;
    if (st.states.includes('reflect') && reflOn) refl.push({ x: p.x, y: terrain.height(p.x, p.z) + (p.type === 'star' ? 1.2 : (p.g.userData.lightY ?? 0.9)), z: p.z, color: LIGHT_COLOR[p.type], k: 1 });
    if (st.states.includes('warmth')) springs.push({ x: p.x, z: p.z, r: Math.sqrt(R2.SPRING), k: 1 });
  }
  terrain.setReflections(refl);
  terrain.setSprings(springs);
  return { refl: refl.length, springs: springs.length };
}
let reflOn = true;

function settleAll() {
  for (let k = 0; k < 2; k++) {
    const w = pending[k];
    if (w) { terrain.setDerived(w.to); terrain.setWave(k, null); pending[k] = null; }
  }
}
async function reset() {
  settleAll();
  terrain.setWave(0, null); terrain.setWave(1, null);
  for (const p of [...lab.props]) scene.remove(p.g);
  lab.props.length = 0;
  terrain.clear();
  rebuild(terrain, buildGrid());
  lab.settle();
  addProp('tree', P.tree); addProp('star', P.star);
  lab.settle();
  cur = evalNow();
  terrain.setDerived(cur.derived);
  applyResident(cur);
  log(`重置（求值器 ${evaluator}）`);
}
const SCN = {
  melt: { slot: 0, act: () => addProp('lamp', P.lamp), at: () => P.lamp, dur: 1.2, invert: false },
  freeze: { slot: 1, act: () => addProp('snowman', P.snowman), at: () => P.snowman, dur: 1.5, invert: false },
  retreat: { slot: 0, act: () => removeKind('lamp'), at: () => P.lamp, dur: 0.5, invert: true },
};
/** 走一步。frac = null：实时演（playWave，演完落定）；frac = 0..1：停在波前这一进度（截图用），下一步前 settleAll */
async function step(name, frac = null) {
  settleAll();
  const s = SCN[name], prev = cur;
  s.act();
  lab.settle();
  const next = evalNow();
  const from = prev.derived, to = next.derived, at = s.at();
  const t0 = performance.now();
  const nCells = to.reduce((a, v, n) => a + (v !== from[n] ? 1 : 0), 0);
  cur = next;
  if (frac == null) {
    const done = terrain.playWave(s.slot, { from, to, x: at.x, z: at.z, dur: s.dur, invert: s.invert });
    applyResident(next);
    await done;
  } else {
    const ext = terrain.waveExtent(from, to, at.x, at.z);
    const w = { from, to, x: at.x, z: at.z, invert: s.invert, radius: s.invert ? ext * (1 - frac) : ext * frac };
    terrain.setWave(s.slot, w);
    pending[s.slot] = w;
    applyResident(next);
  }
  const info = { name, cells: nCells, waveSetupMs: +(performance.now() - t0).toFixed(2) };
  log(`${name}：${nCells} 格改变`);
  return info;
}
function cam(shot) {
  const S = {
    wide: null,
    melt: { az: 0.75, pol: 0.92, dist: 9.5, target: [P.lamp.x + 0.3, 0.2, P.lamp.z] },
    freeze: { az: 0.35, pol: 0.88, dist: 9, target: [1.3, 0.0, 0.9] },
    star: { az: 0.2, pol: 0.95, dist: 9.5, target: [3.4, 0.4, 1.2] },
  }[shot];
  if (!S) { lab.setShot('wide'); return; }
  lab.setShot('wide');
  for (const c of [lab.cam, lab.camGoal]) { c.az = S.az; c.pol = S.pol; c.dist = S.dist; c.target.set(...S.target); }
}

/** 自测：底层不受派生层影响（编码只碰 L0） */
function selftest() {
  settleAll();
  const enc = () => {
    const live = lab.props.filter((p) => !p.dying);
    return encodeBox3({ grid: quantize(terrain), props: live.map((p) => ({ kind: p.type, step: p.step, r: p.rq * R_Q, yaw: 0 })), speed: 1 });
  };
  const out = {};
  // 1) 灯放在雪上，再编码：网格字节与放灯前一致（派生层有融水，但 quantize 只读 L0）
  removeKind('lamp'); lab.settle(); cur = evalNow(); terrain.setDerived(cur.derived);
  const gridA = quantize(terrain), codeA = enc();
  addProp('lamp', P.lamp); lab.settle(); cur = evalNow(); terrain.setDerived(cur.derived);
  const gridB = quantize(terrain);
  out.meltCells = cur.derived.reduce((a, v) => a + (v === DERIVED.MELT ? 1 : 0), 0);
  out.displayDiffers = (() => { let d = 0; for (let n = 0; n < terrain.L.snow.length; n++) if (terrain.L.snow[n] !== terrain.L0.snow[n]) d++; return d; })();
  out.lampOnSnow_gridSame = gridA.every((v, n) => v === gridB[n]);
  // 2) 放灯 → 编码 → 拿走灯 → 再编码：与放灯前完全一致
  const codeWithLamp = enc();
  removeKind('lamp'); lab.settle(); cur = evalNow(); terrain.setDerived(cur.derived);
  const codeC = enc();
  out.removeLamp_codeSame = codeC === codeA;
  out.codeWithLampLongerOnlyByProp = codeWithLamp !== codeA;
  // 3) 撤销快照只含底层
  const snap0 = terrain.snapshot();
  out.snapshotIsL0 = snap0.snow.every((v, n) => v === terrain.L0.snow[n]);
  applyResident(cur);
  return out;
}

/** 帧耗时（1920×1080，后期全开）：同步连画 n 帧，读回 1 像素逼 GPU 做完，取平均 */
function frameMs(n = 40) {
  const gl = lab.renderer.getContext(), px = new Uint8Array(4);
  lab.composer.render(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const t0 = performance.now();
  for (let k = 0; k < n; k++) lab.composer.render(0.016);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return (performance.now() - t0) / n;
}
const median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
async function perf() {
  // 状态：融雪 + 结冰都落定
  settleAll();
  if (!lab.props.some((p) => p.type === 'lamp')) addProp('lamp', P.lamp);
  if (!lab.props.some((p) => p.type === 'snowman')) addProp('snowman', P.snowman);
  lab.settle();
  const full = evalNow(), empty = new Uint8Array(48 * 48);
  const R = { evaluator };
  // CPU：setDerived（整张重算 + 派生细场）与 setWave（目标贴图 / 顶点差 / 水面并集）
  const tD = [], tW = [], tRe = [];
  for (let k = 0; k < 6; k++) {
    let t = performance.now(); terrain.setDerived(k % 2 ? full.derived : empty); tD.push(performance.now() - t);
    t = performance.now(); terrain.setWave(0, { from: terrain.derived.slice(), to: k % 2 ? empty : full.derived, x: P.lamp.x, z: P.lamp.z, radius: 1 }); tW.push(performance.now() - t);
    terrain.setWave(0, null);
    t = performance.now(); terrain.recompute(); tRe.push(performance.now() - t);
  }
  R.cpu = { setDerivedMs: +median(tD).toFixed(2), setWaveMs: +median(tW).toFixed(2), recomputeMs: +median(tRe).toFixed(2) };
  // 散布层跟着重算的代价（setDerived 之后的那一帧：草、花、岸石、自动修饰）
  terrain.setDerived(empty); lab.settle();
  let t = performance.now(); terrain.setDerived(full.derived); for (const L of [lab.deco, lab.grass, lab.flowers]) L && L.update && L.update(0.016); R.cpu.setDerivedPlusScatterMs = +(performance.now() - t).toFixed(2);
  // GPU：全关 / 常驻（融水 + 冰 + 倒影 2 条 + 春天 1 圈）/ 再加两条波前正在演
  const meas = async () => { await sleep(100); const a = []; for (let k = 0; k < 5; k++) a.push(frameMs(30)); return +median(a).toFixed(2); };
  terrain.setDerived(empty); terrain.setReflections([]); terrain.setSprings([]);
  R.frameOff = await meas();
  terrain.setDerived(full.derived);
  terrain.setReflections([{ x: P.star.x, y: terrain.height(P.star.x, P.star.z) + 1.2, z: P.star.z, color: LIGHT_COLOR.star, k: 1 }, { x: P.lamp.x, y: terrain.height(P.lamp.x, P.lamp.z) + 0.9, z: P.lamp.z, color: LIGHT_COLOR.lamp, k: 1 }]);
  terrain.setSprings([{ x: P.tree.x, z: P.tree.z, r: 0.6, k: 1 }]);
  R.frameResident = await meas();
  terrain.setWave(0, { from: full.derived, to: empty, x: P.lamp.x, z: P.lamp.z, radius: 0.8, invert: true });
  const melt2 = full.derived.map((v) => (v === DERIVED.ICE ? 0 : v));
  terrain.setWave(1, { from: full.derived, to: melt2, x: P.snowman.x, z: P.snowman.z, radius: 0.7 });
  R.frameWaves = await meas();
  terrain.setWave(0, null); terrain.setWave(1, null);
  // 同一状态再测一次全关，看底噪
  terrain.setDerived(empty); terrain.setReflections([]); terrain.setSprings([]);
  R.frameOff2 = await meas();
  terrain.setDerived(full.derived); cur = full; applyResident(cur);
  R.size = [innerWidth, innerHeight, lab.renderer.getPixelRatio()];
  return R;
}

window.__gt = { ready: false, reset, step, settleAll, cam, selftest, perf, P, evaluator, play: (n) => step(n, null), get cur() { return cur; } };
document.getElementById('gt').addEventListener('click', async (e) => {
  const k = e.target.dataset && e.target.dataset.gt;
  if (!k) return;
  if (k === 'reset') await reset();
  else if (k === 'reflect') { reflOn = !reflOn; applyResident(cur); log(`倒影 ${reflOn ? '开' : '关'}`); }
  else await step(k, null);
});
await reset();
window.__gt.ready = true;
