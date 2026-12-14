// 灯串（12-02 扩展线 A；docs/m2-contract-changes/X-A.md、立件规范 §13）：玩家自己给小松缠的一串暖白小灯。
//
// 只能缠在小松上（同 (step, rq) = 挂上，求值器 hang 一步）；不是光源（不化雪、不点亮植物、不算节日树的光），只是装饰。
// 画法：一根深色细线沿小松叶团外缘绕约 4 圈螺旋往上，线上每隔一段吊一颗小灯珠（自发光 > 1 进泛光）。
//   - 一个网格、一个材质：kit.js propMaterial('m2', { instance: true })，和礼物盒 / 蹦出物同一个缓存键 → 不新增着色程序；不投影。
//   - 几何在「小松叶团本地坐标」里建（小松挂点 mounts.wrap 的坐标系），挂上时由壳（src/v2/ui/hang.js）把网格矩阵设成
//     立件组的逆 × wrap.matrixWorld，于是跟着滋长 ×1.25、过线一抖、壳的整件缩放走，不用知道小松内部怎么动。
//   - 几何按段排（每段 = 一截线 + 一颗灯珠，自下而上），揭开用 drawRange：缠上去就是从树脚往上一段段出现。
//   - 没有树（拿走树后剩下的）：同一份几何压扁、缩成地上一小圈，灯珠几乎不亮。
//
// userData：
//   applyState({ wrap 0..1 缠上的进度, glow 0..1 亮度, tone 0 暖白 → 1 冷白, coil 0|1 地上一圈 })
//   fit(profile)          按某棵小松的轮廓（mounts.wrap.userData.profile）重建几何；同一份轮廓不重建
//   setHost(m4 | null)    挂上时每帧给网格矩阵（立件组本地 ← 叶团本地）；null = 地上一圈
//   beads                 灯珠在叶团本地的位置 [{ x, y, z, s 沿灯串 0..1, h 高度 0..1, i }]（奇观灯串接管时用，见 fx/wonder/lights.js）
//   actions.cross(u)      过线：一串亮光从下往上追一轮
import * as THREE from 'three';
import { PropKit, lumpSphere, sweep, ROW, propMaterial } from './kit.js';

/** 小松（×0.8）叶团外缘的大致轮廓：只在还没见过真树时用（预编译、打开链接时没有树的灯串）。真树挂上后按树的轮廓重建 */
const DEFAULT_PROFILE = [[0.959, 1.501], [1.179, 1.482], [1.399, 1.453], [1.62, 1.434], [1.84, 1.418], [2.061, 1.376], [2.281, 1.313], [2.502, 1.257], [2.722, 1.189], [2.943, 1.087], [3.163, 0.969], [3.384, 0.856], [3.604, 0.75], [3.825, 0.632], [4.045, 0.513], [4.266, 0.446]];   // = 小松（×0.8）mounts.wrap 的轮廓（12-02 量），平常不用重建
/** 同一份轮廓的几何只建一次：各串共用顶点属性（只上传一次），每串自己一个 BufferGeometry（各自的 drawRange 揭开）。共用的属性不 dispose */
const CACHE = new Map();
const TURNS = 4.2;
const COIL = new THREE.Matrix4().compose(new THREE.Vector3(0, 0.035, 0), new THREE.Quaternion(), new THREE.Vector3(0.3, 0.03, 0.3));

function rAt(prof, y) {
  if (y <= prof[0][0]) return prof[0][1];
  for (let k = 1; k < prof.length; k++) if (y <= prof[k][0]) { const [y0, r0] = prof[k - 1], [y1, r1] = prof[k]; return r0 + (r1 - r0) * (y - y0) / Math.max(1e-6, y1 - y0); }
  return prof[prof.length - 1][1];
}

/** 螺旋上的 n 颗灯珠（按弧长等距）。返回 { beads, pts }：pts 是相邻两颗之间的线（带一点下垂） */
function layout(prof, n, phase) {
  const ya = prof[0][0] + (prof[prof.length - 1][0] - prof[0][0]) * 0.03, yb = prof[prof.length - 1][0] - (prof[prof.length - 1][0] - prof[0][0]) * 0.04;
  const dense = [];
  for (let k = 0; k <= 600; k++) {
    const t = k / 600, y = ya + (yb - ya) * t, a = phase + t * TURNS * Math.PI * 2, r = rAt(prof, y) * 1.0 + 0.04;
    dense.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  const cum = [0];
  for (let k = 1; k < dense.length; k++) cum.push(cum[k - 1] + dense[k].distanceTo(dense[k - 1]));
  const L = cum[cum.length - 1];
  const at = (d) => {
    let j = 0;
    while (j < cum.length - 2 && cum[j + 1] < d) j++;
    const t = (d - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
    return dense[j].clone().lerp(dense[j + 1], t);
  };
  const beads = [];
  for (let k = 0; k < n; k++) {
    const p = at(((k + 0.5) / n) * L);
    beads.push({ x: p.x, y: p.y, z: p.z, s: (k + 0.5) / n, h: (p.y - ya) / Math.max(1e-6, yb - ya), i: k });
  }
  return { beads, start: at(0), end: at(L) };
}

export function buildLights({ seed = 1, low = false } = {}) {
  void seed;
  const N = low ? 28 : 38;
  const mat = propMaterial('m2', {
    instance: true, term: 0.75, gain: 1.4, mottle: 0.03, bands: 0.2,
    brush: { tile: 0.5, ang: 0.5, jit: 0.2, stroke: 0.04, dry: 0.4, dryLift: 0.3, tintMot: 0, temper: [ROW.BRASS, ROW.CLIFF, 0.25, 0.4] },
  });
  const U = mat.userData.U;
  const g = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  mesh.name = 'lights';
  mesh.castShadow = false; mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  g.add(mesh);
  let ends = [0], profKey = '', beads = [];

  function rebuild(prof, key) {
    const ck = key + (low ? "|low" : "");
    let c = CACHE.get(ck);
    if (!c) { c = make(prof); CACHE.set(ck, c); }
    const geo = new THREE.BufferGeometry();
    for (const [n, a] of Object.entries(c.geo.attributes)) geo.setAttribute(n, a);
    geo.boundingSphere = c.geo.boundingSphere; geo.boundingBox = c.geo.boundingBox;
    mesh.geometry = geo;
    ends = c.ends; beads = c.beads;
    g.userData.beads = beads;
    apply();
  }
  function make(prof) {
    const kit = new PropKit();
    const { beads: bs, start } = layout(prof, N, 0.7);
    const off = [0];
    let prev = start, count = 0;
    const sag = new THREE.Vector3();
    for (const b of bs) {
      const p = new THREE.Vector3(b.x, b.y, b.z);
      // 线：上一颗 → 这一颗，中间下垂一点（灯串是挂着的，不是绷直的）
      sag.copy(prev).add(p).multiplyScalar(0.5); sag.y -= 0.05 + 0.03 * prev.distanceTo(p);
      const w = sweep(new THREE.QuadraticBezierCurve3(prev.clone(), sag.clone(), p.clone()), { segs: low ? 3 : 4, radial: 3, rw: 0.013, caps: false });
      count += kit.add(w, { row: ROW.IRON, ofs: 0.04, gloss: 0.4 }).attributes.position.count;
      // 灯珠：吊在线下 0.035，略长的小水滴；一暖一金交替（亮度略不同，不像一排 LED）
      const bead = lumpSphere(0.048, { detail: low ? 0 : 1, amp: 0, squashY: 1.3 });
      bead.translate(p.x, p.y - 0.04, p.z);
      count += kit.add(bead, { row: b.i % 2 ? ROW.BRASS : ROW.WHITE, ofs: 0.1, glow: b.i % 2 ? 2.7 : 2.1, gloss: 0.6 }).attributes.position.count;
      off.push(count);
      prev = p;
    }
    const geo = kit.merge();
    geo.computeBoundingSphere();
    return { geo, ends: off, beads: bs };
  }

  const state = { wrap: 1, glow: 1, tone: 0, coil: 0 };
  let chase = 0;
  const c01 = (x) => Math.min(1, Math.max(0, x));
  function apply() {
    const u = c01(state.wrap);
    mesh.geometry.setDrawRange(0, u >= 1 ? Infinity : ends[Math.round(u * (ends.length - 1))]);
    U.uGlowK.value = c01(state.glow) * (state.coil ? 0.12 : 1) * (1 + 0.8 * chase);
    U.uGlowTone.value = c01(state.tone);
  }
  g.userData.fit = (prof) => {
    const p = prof && prof.length > 2 ? prof : DEFAULT_PROFILE;
    const key = p.map(([y, r]) => `${y.toFixed(3)},${r.toFixed(3)}`).join(';');
    if (key === profKey) return false;
    profKey = key;
    rebuild(p, key);
    return true;
  };
  const _m = new THREE.Matrix4();
  g.userData.setHost = (m) => {
    if (m) { mesh.matrix.copy(m); state.coil = 0; } else { mesh.matrix.copy(COIL); state.coil = 1; }
    mesh.matrixWorldNeedsUpdate = true;
    apply();
  };
  void _m;
  g.userData.fit(null);
  g.userData.setHost(null);
  g.userData.type = 'lights';
  g.userData.height = 0.3;
  g.userData.hangOnly = true;
  g.userData.parts = { wire: null, beads: null };   // 虚拟件：drawRange 揭开 + uGlowK
  g.userData.state = state;
  g.userData.applyState = (partial = {}) => { for (const k in partial) if (k in state) state[k] = partial[k]; apply(); return state; };
  g.userData.actions = { cross(u) { chase = u >= 1 ? 0 : Math.sin(Math.PI * Math.min(1, u)) ; apply(); } };
  return g;
}
