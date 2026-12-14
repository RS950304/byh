// 地形：高度场 + 分层遮罩（草、雪、水、花、路），刷子、溪流下坡、地面/水面/土壁网格
// 小样 B：台地只有一级（高 LV）。「抬高」只能刷出这一级；「挖低」只做池塘（挖到一定深度自动蓄水）。
// 台地升起/落下有动画（显示层 lv 追目标），岩壁石块、草尖、瀑布由 cliff.js / water.js 按台地边线生成。
import * as THREE from 'three';
import { PAL, GLSL_NOISE, smooth, clamp, fbm2, vnoise, u3, boundingSphereFast } from './util.js';
import { LABB } from './stone.js';
import { waterSurfaceMaterial } from './water.js';

export const E = 7.2;              // 网格半边长
export const N = 144;              // 格数（每格 0.1）
export const NV = N + 1;
export const C = (2 * E) / N;
export const RI = 7.0;             // 地块半径
export const BASE_TOP = -0.38;     // 木底座顶面
export const RD = 7.8;             // 玻璃罩半径（球心在底座顶面）
export const LV = 1.0;             // 台地高（唯一一级）
export const H_ON = 0.5;           // 原始高度过这个值就是台地
export const POND_LEVEL = -0.09;   // 池塘水面
const H_MIN = -0.7, H_LOW = 0.38;  // 挖低下限；罩边不许成台地时的上限
const LV_T = 0.35;                 // 台地升起/落下用时（秒）
const LV_EPS = 1e-4;               // 台地动画到位阈值
const SNOW_H = 0.11, BED = 0.22;
export const LAYERS = ['grass', 'snow', 'water', 'flower', 'path'];

// —— 第六轮 B 线：地面分两层（docs/m2-contract.md §4） ——
// L0 = 底层（只归笔刷写；编码、存盘、撤销只碰它）；L = 显示层 = L0 合成反应派生层（recompute 里合成，散布层照旧读 L）。
// 派生层是 48×48 粗网格每格一字节（contract.js 的 DERIVED：0 无、1 融水、2 冰），这里按粗网格常量自己算，不从 src/v2 反向依赖。
const DG = 48, DGE = 7.0, DGC = (2 * DGE) / DG, DCELLS = DG * DG;
const D_MELT = 1, D_ICE = 2;
const MELT_W = 0.42;               // 融水：浅水（水层值），比刷出来的水浅一档
// 融水的分档（细网格「融化原值」fr → 化掉多少雪 / 浅水核心）；着色器里同一组阈值（GLSL_DER）
const FM_A = 0.14, FM_B = 0.45, CORE_A = 0.78, CORE_B = 0.96;   // 雪退到融水格外一点，水只占中间：之间一圈约 0.2 的湿土
// Catmull-Rom 一维权重（粗网格 → 细网格，与 grid.js rebuild 同一套）
const crw = (t, w, o) => {
  const t2 = t * t, t3 = t2 * t;
  w[o] = -0.5 * t3 + t2 - 0.5 * t; w[o + 1] = 1.5 * t3 - 2.5 * t2 + 1; w[o + 2] = -1.5 * t3 + 2 * t2 + 0.5 * t; w[o + 3] = 0.5 * t3 - 0.5 * t2;
};
const WAVE_SLOTS = 2;

/** 原始高度 → 台地目标（0 地面，1 台地） */
export const lvTarget = (h) => smooth(0.42, 0.58, h);
const easeLv = (t) => t * t * (3 - 2 * t);
/** 兼容旧接口：原始高度 → 显示高度（无动画） */
export function terr(h) { return LV * lvTarget(h) + 0.1 * smooth(0.05, 0.45, h) * (1 - lvTarget(h)) - 0.42 * smooth(-0.02, -0.55, h); }
/** [globe·r12] 罩顶高度（离底座顶面，半径 r 处）：默认 = RD 半球；lab/dome.js 加载时换成当前罩形（水晶球高得多）。
 *  只给「抬台地会不会让立件顶到罩」用；地形自己的高度上限 capAt 仍按 RD 半球（老链接解出来的地形不变） */
let DOME_TOP = (r) => Math.sqrt(Math.max(0, RD * RD - r * r));
export function setDomeTop(fn) { DOME_TOP = fn; }
/** 罩子决定的高度上限 */
export function capAt(r) {
  const dome = Math.sqrt(Math.max(0, RD * RD - r * r)) + BASE_TOP;
  return clamp(Math.min(3.2, dome - 3.0), 0, 3.2);
}

/** 横竖两遍滑窗均值（边缘按夹取），O(格数)，与原来逐格求和结果相同 */
function boxBlur(A, B, T, R) {
  const k = 1 / (2 * R + 1);
  for (let j = 0; j < NV; j++) {
    const o = j * NV; let s = 0;
    for (let d = -R; d <= R; d++) s += A[o + Math.min(N, Math.max(0, d))];
    for (let i = 0; i < NV; i++) { T[o + i] = s * k; s += A[o + Math.min(N, i + R + 1)] - A[o + Math.max(0, i - R)]; }
  }
  for (let i = 0; i < NV; i++) {
    let s = 0;
    for (let d = -R; d <= R; d++) s += T[Math.min(N, Math.max(0, d)) * NV + i];
    for (let j = 0; j < NV; j++) { B[j * NV + i] = s * k; s += T[Math.min(N, j + R + 1) * NV + i] - T[Math.max(0, j - R) * NV + i]; }
  }
}

export class Terrain {
  constructor() {
    const M = NV * NV;
    this.H = new Float32Array(M);
    this.L0 = {}; for (const k of LAYERS) this.L0[k] = new Float32Array(M);   // 底层（笔刷写）
    this.L = {}; for (const k of LAYERS) this.L[k] = new Float32Array(M);     // 显示层（= L0 + 派生层）
    // 派生层：粗网格一份 + 细网格「融化 / 结冰原值」（Catmull-Rom 插值 + 边缘噪声，0..1）
    this.derived = new Uint8Array(DCELLS);
    this.dM = new Float32Array(M); this.dI = new Float32Array(M);
    this._derOn = false;
    this._nzM = null; this._nzI = null; this._nzOk = null;
    this._waves = [];
    for (let k = 0; k < WAVE_SLOTS; k++) this._waves.push({ w: null, to: new Uint8Array(DCELLS), vb: null, M: new Float32Array(M), I: new Float32Array(M), waterT: null, play: null, kind: 0 });
    this._reflCount = 0; this._springCount = 0;
    this.lv = new Float32Array(M);     // 显示中的台地程度（追 lvTarget(H)）
    this.base = new Float32Array(M);   // 台阶化后的地面（不含雪、河床）
    this.disp = new Float32Array(M);   // 最终地面
    this.surf = new Float32Array(M);   // 水面
    this.slope = new Float32Array(M);
    this.wNear = new Float32Array(M);
    this.cliffNear = new Float32Array(M);
    this.FX = new Float32Array(M); this.FZ = new Float32Array(M);   // 刷水时记下的笔划方向
    this._tmp = new Float32Array(M); this._blur = new Float32Array(M); this._lvS = new Float32Array(M);
    this.cap = new Float32Array(M);
    this.rad = new Float32Array(M);
    this.hMax = new Float32Array(M);
    this.topN = new Float32Array(M);
    this.snN1 = new Float32Array(M); this.snN2 = new Float32Array(M);   // 雪面起伏（静态噪声，预先算好）
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
      const x = -E + i * C, z = -E + j * C, n = j * NV + i, r = Math.hypot(x, z);
      this.rad[n] = r; this.cap[n] = capAt(r);
      // 罩边一圈不许成台地（岛缘只留单层石块）；罩子太低处也不许
      const edge = smooth(RI - 0.45, RI - 0.85, r);
      this.hMax[n] = this.cap[n] < LV + 0.15 ? H_LOW : H_LOW + (1 - H_LOW) * edge;
      this.topN[n] = (fbm2(x * 0.55 + 7.1, z * 0.55 + 2.3) - 0.5) * 0.08;
      this.snN1[n] = fbm2(x * 0.9 + 3.1, z * 0.9 + 1.7); this.snN2[n] = fbm2(x * 0.35, z * 0.35);
    }
    this.version = 0;
    this.hVersion = 0;                 // 高度（台地轮廓）变化计数
    this.dirty = true;
    this.lvBusy = false;
    this.dbox = null;                  // 上次被 cliff.js 取走以来改动过的范围 [x0,z0,x1,z1]
    this.flowQ = [];                   // 溪流下坡的待显现格子
    this.capHit = 0;
    this.time = 0;
    this._buildMeshes();
    this.recompute();
  }

  // —— 采样 ——
  idx(i, j) { return j * NV + i; }
  sample(arr, x, z) {
    const u = clamp((x + E) / C, 0, N - 0.001), v = clamp((z + E) / C, 0, N - 0.001);
    const i = u | 0, j = v | 0, f = u - i, h = v - j, n = j * NV + i;
    return (arr[n] * (1 - f) + arr[n + 1] * f) * (1 - h) + (arr[n + NV] * (1 - f) + arr[n + NV + 1] * f) * h;
  }
  nearest(x, z) { const i = clamp(Math.round((x + E) / C), 0, N), j = clamp(Math.round((z + E) / C), 0, N); return j * NV + i; }
  height(x, z) { return this.sample(this.disp, x, z); }
  _touch(x0, z0, x1, z1) {
    const b = this.dbox;
    if (!b) this.dbox = [x0, z0, x1, z1];
    else { b[0] = Math.min(b[0], x0); b[1] = Math.min(b[1], z0); b[2] = Math.max(b[2], x1); b[3] = Math.max(b[3], z1); }
  }
  /**
   * 抬高的禁区：场景里已摆的立件（userData.type），按包围体（高度、水平半径）判断
   * 「脚下成为一级台地后，立件顶是否碰罩」。碰就把立件占地 + 0.35 设为禁区。返回 [[x, z, 半径], …]
   */
  _propBlocks() {
    const scene = this.ground.parent, out = [];
    if (!scene) return out;
    const box = this._box || (this._box = new THREE.Box3());
    for (const g of scene.children) {
      if (!g.userData || !g.userData.type) continue;
      const s = g.scale.x;
      if (s < 0.05) continue;
      // 包围体（按满尺寸折算，生长动画中的缩放不影响判断）
      box.setFromObject(g);
      const h = (box.max.y - g.position.y) / s;
      const rp = Math.max(box.max.x - g.position.x, g.position.x - box.min.x, box.max.z - g.position.z, g.position.z - box.min.z) / s;
      const x = g.position.x, z = g.position.z;
      const ground = this.height(x, z);
      if (ground >= LV - 0.05) continue;               // 已在台上：再抬也不变
      // 立件最外缘处的罩面高度（取靠罩一侧最紧的那一圈）
      const r = Math.min(RD - 0.01, Math.hypot(x, z) + rp * 0.6);
      const dome = BASE_TOP + DOME_TOP(r);   // [globe·r12] 按当前罩形
      if (LV + h + 0.1 > dome) out.push([x, z, rp * 0.6 + 0.35]);
    }
    return out;
  }

  /** cliff.js 取走改动范围（取完清空） */
  takeDirty() { const b = this.dbox; this.dbox = null; return b; }

  // —— 刷子 ——
  /** 在 (x,z) 落一笔，半径 rad，强度 amt（约等于 dt×速率）；dir 为溪流方向（可选） */
  stamp(tool, x, z, rad, amt, noTrace = false, dir = null) {
    const i0 = Math.max(0, Math.floor((x - rad - 0.3 + E) / C)), i1 = Math.min(N, Math.ceil((x + rad + 0.3 + E) / C));
    const j0 = Math.max(0, Math.floor((z - rad - 0.3 + E) / C)), j1 = Math.min(N, Math.ceil((z + rad + 0.3 + E) / C));
    const { H, cap } = this, L = this.L0;   // 笔刷只写底层
    let hit = 0;
    const blocks = tool === 'raise' ? this._propBlocks() : null;
    // 水笔的笔划方向（同一笔内相邻两次落点）
    if (tool === 'water' && !dir) {
      const lw = this._lastW;
      if (lw && Math.hypot(x - lw[0], z - lw[1]) > 0.02) { const d = Math.hypot(x - lw[0], z - lw[1]); dir = [(x - lw[0]) / d, (z - lw[1]) / d]; }
      this._lastW = [x, z];
    }
    for (let j = j0; j <= j1; j++) {
      const pz = -E + j * C;
      for (let i = i0; i <= i1; i++) {
        const px = -E + i * C, n = j * NV + i;
        if (this.rad[n] > RI + 0.25) continue;
        // 边缘带一点噪声，免得圆规味
        // [p21·加载] 这一格的边缘噪声只跟格子位置有关：第一次算出来记住（双精度，值不变）。示范盒几十笔落在同一片格子上，以前每笔重算（手机 4× 降速约 0.9 秒）
        const en = this._edgeN || (this._edgeN = new Float64Array(NV * NV).fill(NaN));
        let nz = en[n]; if (nz !== nz) nz = en[n] = vnoise(px * 2.3, pz * 2.3);
        const d = Math.hypot(px - x, pz - z) / rad + (nz - 0.5) * 0.35;
        if (d >= 1) continue;
        const f = smooth(1, 0.55, d);
        const a = amt * f;
        switch (tool) {
          case 'grass':
            L.grass[n] = Math.min(1, L.grass[n] + a * 1.6);
            L.snow[n] = Math.max(0, L.snow[n] - a * 1.4);
            L.path[n] = Math.max(0, L.path[n] - a * 1.2);
            break;
          case 'snow':
            if (this.freshSnow && L.snow[n] < 0.98 && a > 1e-3) { this.aSnowT.array[n] = this.uTime.value + 10; this._snowTDirty = true; }   // [edit·b3] 新刷的雪面亮一下：记下这格最后一次被刷的时刻
            L.snow[n] = Math.min(1, L.snow[n] + a * 1.5);
            L.flower[n] = Math.max(0, L.flower[n] - a * 0.8);
            break;
          case 'flower':
            L.flower[n] = Math.min(1, L.flower[n] + a * 1.4);
            L.grass[n] = Math.min(1, L.grass[n] + a * 0.9);
            L.snow[n] = Math.max(0, L.snow[n] - a * 1.4);
            L.path[n] = Math.max(0, L.path[n] - a);
            break;
          case 'path':
            L.path[n] = Math.min(1, L.path[n] + a * 1.6);
            L.flower[n] = Math.max(0, L.flower[n] - a * 2);
            L.snow[n] = Math.max(0, L.snow[n] - a * 0.8);
            break;
          case 'water': {
            const fw = smooth(1, 0.35, d);
            L.water[n] = Math.min(1, L.water[n] + amt * fw * 1.8);
            L.flower[n] = Math.max(0, L.flower[n] - amt * fw * 2);
            L.path[n] = Math.max(0, L.path[n] - amt * fw * 2);
            L.snow[n] = Math.max(0, L.snow[n] - amt * fw * 1.5);
            if (dir) { const k = Math.min(1, fw * 0.6); this.FX[n] += (dir[0] - this.FX[n]) * k; this.FZ[n] += (dir[1] - this.FZ[n]) * k; }
            break;
          }
          case 'raise': {
            // 只能刷出一级：原始高度封顶 1（罩边与罩子低处封顶更低，刷不出台地）
            let hm = this.hMax[n];
            // 已摆立件脚下：抬到一级后会顶出罩子 → 这里不许再抬（连过线前的小鼓包也不要）
            if (blocks.length) for (const b of blocks) if ((px - b[0]) ** 2 + (pz - b[1]) ** 2 < b[2] * b[2]) { hit = 1; hm = Math.min(hm, Math.max(H[n], 0)); break; }
            const nh = Math.min(1, H[n] + a * 1.6);
            if (nh > hm) { if (hm < 1 && cap[n] < LV + 0.15) hit = 1; H[n] = Math.max(H[n], hm); } else H[n] = nh;
            break;
          }
          case 'dig': {
            // 挖低：先把台地挖回地面，再往下挖成池塘；够深就自动蓄水
            H[n] = Math.max(H_MIN, H[n] - a * 1.4);
            const fill = smooth(-0.1, -0.38, H[n]);
            if (fill > L.water[n]) L.water[n] = fill;
            if (fill > 0) { L.snow[n] *= 1 - fill; L.flower[n] *= 1 - fill; L.path[n] *= 1 - fill; }
            break;
          }
          case 'erase':
            for (const k of LAYERS) L[k][n] = Math.max(0, L[k][n] - a * 2);
            H[n] += (0 - H[n]) * Math.min(1, a * 0.8);
            break;
        }
      }
    }
    if (tool === 'raise') this.capHit = hit ? 0.4 : Math.max(0, this.capHit - amt);
    if (tool === 'raise' || tool === 'dig' || tool === 'erase') { this.lvBusy = true; this.hVersion++; }
    if (tool === 'water' && !noTrace) this.traceFlow(x, z, rad);
    this._touch(x - rad - 0.3, z - rad - 0.3, x + rad + 0.3, z + rad + 0.3);
    this.dirty = true;
  }

  /** 溪流：从笔下沿原始高度最陡的下坡走，排队逐格显现，形成往下流的水带 */
  traceFlow(x, z, rad) {
    let i = clamp(Math.round((x + E) / C), 1, N - 1), j = clamp(Math.round((z + E) / C), 1, N - 1);
    const H = this.H, seen = this._flowSeen || (this._flowSeen = new Set());
    let delay = 0;
    for (let s = 0; s < 90; s++) {
      const n = j * NV + i;
      let best = -1, bh = H[n] - 0.004, bi = i, bj = j;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj;
        if (ni < 1 || nj < 1 || ni >= N || nj >= N) continue;
        const m = nj * NV + ni;
        if (this.rad[m] > RI - 0.35) continue;
        const hh = H[m] + (di && dj ? 0.0005 : 0);
        if (hh < bh) { bh = hh; best = m; bi = ni; bj = nj; }
      }
      if (best < 0) break;
      const dx = bi - i, dz = bj - j, dl = Math.hypot(dx, dz);
      i = bi; j = bj; delay += 0.035;
      if (seen.has(best)) continue;
      seen.add(best);
      this.flowQ.push({ x: -E + i * C, z: -E + j * C, t: this.time + delay, r: Math.max(0.28, rad * 0.55), dir: [dx / dl, dz / dl] });
    }
  }
  endStroke() { this._flowSeen = null; this._lastW = null; }

  /** 推进溪流队列与台地升降动画；instant 时一次到位 */
  update(dt, instant = false) {
    this.time += dt;
    if (this._snowTDirty) { this._snowTDirty = false; this.aSnowT.needsUpdate = true; }   // [edit·b3]
    if (this.flowQ.length) {
      const keep = [];
      for (const q of this.flowQ) {
        if (instant || q.t <= this.time) {
          this.stamp('water', q.x, q.z, q.r, 1.0, true, q.dir);
        } else keep.push(q);
      }
      this.flowQ = keep;
    }
    if (this.lvBusy || instant) {
      const { H, lv } = this, M = NV * NV, stp = instant ? 2 : dt / LV_T;
      let moving = false;
      for (let n = 0; n < M; n++) {
        const t = lvTarget(H[n]), d = t - lv[n];
        if (Math.abs(d) <= LV_EPS) continue;          // 已到位（float32 存不下双精度目标，不能用 === 0 判定）
        lv[n] = Math.abs(d) <= stp ? t : lv[n] + Math.sign(d) * stp;
        moving = true;
      }
      this.lvBusy = moving;
      if (moving) this.dirty = true;
    }
    if (this._playing) this._advanceWaves(dt);
    if (this.dirty) this.recompute();
  }

  // —— 重算派生量并上传 ——
  recompute() {
    const { H, L, base, disp, surf, slope, lv, topN } = this;
    const M = NV * NV;
    this._compose();
    // 台地显示层 3×3 平滑：墙宽约两格，肩线不出网格锯齿
    const lvS = this._lvS;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
      const n = j * NV + i;
      if (i === 0 || j === 0 || i === N || j === N) { lvS[n] = lv[n]; continue; }
      lvS[n] = (lv[n] * 4 + (lv[n - 1] + lv[n + 1] + lv[n - NV] + lv[n + NV]) * 2 + lv[n - NV - 1] + lv[n - NV + 1] + lv[n + NV - 1] + lv[n + NV + 1]) / 16;
    }
    for (let n = 0; n < M; n++) {
      const h = H[n], e = easeLv(lvS[n]);
      // 一级台地 + 未过线时的小鼓包（抬高立刻有反馈）+ 池塘碗
      const b = e * (LV + topN[n]) + 0.1 * smooth(0.05, 0.45, h) * (1 - e) - 0.42 * smooth(-0.02, -0.55, h);
      base[n] = b;
      const w = L.water[n];
      const ws = smooth(0.08, 0.85, w), wb = smooth(0.02, 0.3, w);
      let hh = b - BED * ws * (h < -0.05 ? 0.3 : 1) - 0.05 * wb;
      hh -= 0.035 * smooth(0.3, 0.7, L.path[n]);
      const s = smooth(0.25, 0.75, L.snow[n]) * (1 - ws);
      if (s > 0) hh += s * (SNOW_H * (0.55 + 0.9 * this.snN1[n]) + 0.12 * smooth(0.5, 1, L.snow[n]) * this.snN2[n]);
      disp[n] = hh;
      // 水面：随所在那一级地面；池里取平
      surf[n] = Math.max(POND_LEVEL, b - 0.065);
    }
    // 水面抹平两遍，但不跨台地墙
    for (let pass = 0; pass < 2; pass++) {
      const T = this._tmp; T.set(surf);
      for (let j = 1; j < N; j++) for (let i = 1; i < N; i++) {
        const n = j * NV + i;
        if (L.water[n] < 0.02) continue;
        const c = T[n]; let s = c * 4, k = 4;
        for (const m of [n - 1, n + 1, n - NV, n + NV]) if (Math.abs(T[m] - c) < 0.12) { s += T[m]; k++; }
        surf[n] = s / k;
      }
    }
    // 近水程度：水遮罩横竖各模糊 5 格（岸边草矮下去）
    boxBlur(L.water, this.wNear, this._tmp, 5);
    // 下坡方向：地面大半径模糊后的梯度（看得到台地与池塘）
    boxBlur(base, this._blur, this._tmp, 6);
    // 坡度 + 法线 + 水流方向
    const pos = this.gPos.array, nor = this.gNor.array, wpos = this.wPos.array, fl = this.wFlow.array, Bl = this._blur;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
      const n = j * NV + i;
      const iL = i > 0 ? n - 1 : n, iR = i < N ? n + 1 : n, jD = j > 0 ? n - NV : n, jU = j < N ? n + NV : n;
      const dx = (disp[iR] - disp[iL]) / ((iR - iL) * C), dz = (disp[jU] - disp[jD]) / (((jU - jD) / NV) * C);
      slope[n] = Math.hypot(dx, dz);
      const inv = 1 / Math.hypot(dx, 1, dz);
      nor[n * 3] = -dx * inv; nor[n * 3 + 1] = inv; nor[n * 3 + 2] = -dz * inv;
      pos[n * 3 + 1] = disp[n];
      wpos[n * 3 + 1] = surf[n];
      if (L.water[n] > 0.01) {
        // 流向：笔划方向，按下坡定正负；没有笔划方向就直接用下坡
        const gx = -(Bl[iR] - Bl[iL]) / ((iR - iL) * C), gz = -(Bl[jU] - Bl[jD]) / (((jU - jD) / NV) * C), gl = Math.hypot(gx, gz);
        let fx = this.FX[n], fz = this.FZ[n], f = Math.hypot(fx, fz);
        if (f > 0.15) { fx /= f; fz /= f; if (gl > 0.04 && fx * gx + fz * gz < 0) { fx = -fx; fz = -fz; } }
        else if (gl > 0.01) { fx = gx / gl; fz = gz / gl; } else { fx = 0.97; fz = 0.22; }
        let still = Math.max(smooth(-0.03, -0.2, base[n]), smooth(0.5, 0.75, this.wNear[n]));
        if (this._derOn) still = Math.max(still, smooth(0.0, 0.12, L.water[n] - this.L0.water[n]));   // 融水是静水洼
        fl[n * 3] = fx * (1 - still); fl[n * 3 + 1] = fz * (1 - still); fl[n * 3 + 2] = still;
      }
    }
    this.gPos.needsUpdate = true; this.gNor.needsUpdate = true; this.wPos.needsUpdate = true; this.wFlow.needsUpdate = true;
    // 近陡坎程度：坡度横竖各模糊 3 格
    boxBlur(slope, this.cliffNear, this._tmp, 3);
    // 遮罩贴图 RGBA = 雪 水 路 草/花
    const md = this.maskTex.image.data;
    for (let n = 0; n < M; n++) {
      md[n * 4] = L.snow[n] * 255; md[n * 4 + 1] = L.water[n] * 255; md[n * 4 + 2] = L.path[n] * 255;
      md[n * 4 + 3] = Math.max(L.grass[n], L.flower[n]) * 255;
    }
    this.maskTex.needsUpdate = true;
    this._waterIndex(this._wavesOn() ? this._unionWater() : L.water);
    if (this._reflCount) this._reflAnchors();
    // 土壁顶边跟地面
    const sp = this.skirtPos.array, SM = this.skirtSeg;
    for (let s = 0; s <= SM; s++) {
      const a = (s / SM) * Math.PI * 2, x = Math.cos(a) * RI, z = Math.sin(a) * RI;
      sp[s * 6 + 1] = this.sample(disp, x * 0.995, z * 0.995) + 0.01;
    }
    this.skirtPos.needsUpdate = true;
    boundingSphereFast(this.ground.geometry);          // [perf] 同式快算（原 computeBoundingSphere，刷地时每帧 0.6 ms）
    this.dirty = false;
    this.version++;
  }

  /** 水面只留有水的格子；跨台地墙的格子断开（瀑布另做）。W = 用哪张水层（波前进行中 = 落定层与目标层的并集） */
  _waterIndex(W) {
    const surf = this.surf;
    const idx = this.wIdx.array; let k = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * NV + i, b = a + 1, c = a + NV, d = c + 1;
      if (W[a] + W[b] + W[c] + W[d] < 0.15) continue;
      const s0 = surf[a], s1 = surf[b], s2 = surf[c], s3 = surf[d];
      if (Math.max(s0, s1, s2, s3) - Math.min(s0, s1, s2, s3) > 0.16) continue;
      idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
    this.water.geometry.setDrawRange(0, k);
    this.wIdx.needsUpdate = true;
    this.water.visible = k > 0;
  }

  // —————————————————— 派生层（第六轮 B 线） ——————————————————
  /** 显示层合成：派生层为空时 L 与 L0 逐值相同（lab/brush.html、v1 画面不变） */
  _compose() {
    const { L, L0 } = this;
    if (!this._derOn) { for (const k of LAYERS) L[k].set(L0[k]); return; }
    const M = NV * NV, dM = this.dM;
    L.path.set(L0.path);
    for (let n = 0; n < M; n++) {
      const fr = dM[n];
      if (fr <= 0) { L.snow[n] = L0.snow[n]; L.water[n] = L0.water[n]; L.grass[n] = L0.grass[n]; L.flower[n] = L0.flower[n]; continue; }
      const fm = smooth(FM_A, FM_B, fr), core = smooth(CORE_A, CORE_B, fr);
      L.snow[n] = L0.snow[n] * (1 - fm);                        // 雪化掉
      L.water[n] = Math.max(L0.water[n], MELT_W * core);        // 中间一汪浅水，和原有的溪、池自然连上
      L.grass[n] = L0.grass[n] * (1 - 0.6 * fm * (1 - core));   // 外圈湿土：草稀
      L.flower[n] = L0.flower[n] * (1 - fm);
    }
  }

  /** 细网格静态噪声（派生层边缘用，懒算，只算用到的点） */
  _nz(n) {
    if (!this._nzOk) { const M = NV * NV; this._nzM = new Float32Array(M); this._nzI = new Float32Array(M); this._nzOk = new Uint8Array(M); }
    if (!this._nzOk[n]) {
      const i = n % NV, j = (n / NV) | 0, x = -E + i * C, z = -E + j * C;
      this._nzM[n] = ((fbm2(x * 1.9 + 3.1, z * 1.9 - 2.3) - 0.5) * 0.7 + (fbm2(x * 4.7 - 1.3, z * 4.7 + 6.1) - 0.5) * 0.3) * 0.75;
      this._nzI[n] = ((fbm2(x * 1.6 - 7.7, z * 1.6 + 4.9) - 0.5) * 0.6 + (fbm2(x * 5.3 + 2.2, z * 5.3 - 8.4) - 0.5) * 0.4) * 0.75;
      this._nzOk[n] = 1;
    }
  }

  /** 粗网格的格子范围 → 细网格顶点范围（外扩 pad 格） */
  _cellBoxToVerts(b, pad = 2) {
    const x0 = -DGE + (b[0] - pad) * DGC, z0 = -DGE + (b[1] - pad) * DGC, x1 = -DGE + (b[2] + 1 + pad) * DGC, z1 = -DGE + (b[3] + 1 + pad) * DGC;
    return [clamp(Math.floor((x0 + E) / C), 0, N), clamp(Math.floor((z0 + E) / C), 0, N), clamp(Math.ceil((x1 + E) / C), 0, N), clamp(Math.ceil((z1 + E) / C), 0, N)];
  }

  /** 派生层 d → 细网格融化 / 结冰原值（只算顶点范围 vb 内；范围外不动） */
  _derFields(d, outM, outI, vb) {
    if (!this._crI) {
      this._crI = new Int16Array(NV); this._crW = new Float32Array(NV * 4);
      for (let i = 0; i < NV; i++) { const u = (-E + i * C + DGE) / DGC - 0.5, i0 = Math.floor(u); this._crI[i] = i0 - 1; crw(u - i0, this._crW, i * 4); }
    }
    const I0 = this._crI, Wt = this._crW;
    for (let j = vb[1]; j <= vb[3]; j++) {
      for (let i = vb[0]; i <= vb[2]; i++) {
        const n = j * NV + i;
        let m = 0, ic = 0;
        for (let b = 0; b < 4; b++) {
          const jj = Math.max(0, Math.min(DG - 1, I0[j] + b)), wz = Wt[j * 4 + b], row = jj * DG;
          for (let a = 0; a < 4; a++) {
            const v = d[row + Math.max(0, Math.min(DG - 1, I0[i] + a))];
            if (v === D_MELT) m += wz * Wt[i * 4 + a]; else if (v === D_ICE) ic += wz * Wt[i * 4 + a];
          }
        }
        if (m > 0.002 || ic > 0.002) this._nz(n);
        // 边缘噪声只在有值处起作用（免得远处冒出斑点）
        // 噪声只推边（m·(1−m) 在边上最大，中间与远处为 0），免得中间冒出泥岛、远处冒出斑点
        outM[n] = m > 0.002 ? clamp(m + this._nzM[n] * Math.min(1, 4.4 * m * (1 - Math.min(1, m))), 0, 1) : 0;
        outI[n] = ic > 0.002 ? clamp(ic + this._nzI[n] * Math.min(1, 4.4 * ic * (1 - Math.min(1, ic))), 0, 1) : 0;
      }
    }
  }

  /**
   * 落定派生层（docs/m2-contract.md §4）：d = Uint8Array(2304)（DERIVED：0 无、1 融水、2 冰），null = 清空。
   * 一次整张重算（约 5 ms）；散布层按改动范围局部重算。返回 false = 与当前相同，什么都没做。
   */
  setDerived(d) {
    const cur = this.derived;
    let ci0 = DG, cj0 = DG, ci1 = -1, cj1 = -1, nonzero = false;
    for (let n = 0; n < DCELLS; n++) {
      const v = d ? d[n] : 0;
      if (v) nonzero = true;
      if (v !== cur[n]) { const i = n % DG, j = (n / DG) | 0; if (i < ci0) ci0 = i; if (i > ci1) ci1 = i; if (j < cj0) cj0 = j; if (j > cj1) cj1 = j; }
    }
    if (ci1 < 0) return false;
    if (d) cur.set(d); else cur.fill(0);
    const vb = this._cellBoxToVerts([ci0, cj0, ci1, cj1]);
    this._derFields(cur, this.dM, this.dI, vb);
    this._derOn = nonzero;
    const dd = this.derTex.image.data;
    for (let j = vb[1]; j <= vb[3]; j++) for (let i = vb[0]; i <= vb[2]; i++) {
      const n = j * NV + i;
      dd[n * 4] = this.dM[n] * 255; dd[n * 4 + 1] = this.dI[n] * 255;
    }
    this.derTex.needsUpdate = true;
    this.derU.uDerOn.value = nonzero ? 1 : 0;
    this._touch(-E + vb[0] * C, -E + vb[1] * C, -E + vb[2] * C, -E + vb[3] * C);
    this.dirty = true;
    this.recompute();
    for (let k = 0; k < WAVE_SLOTS; k++) if (this._waves[k].w) this._buildWave(k);   // 进行中的波前按新的落定层重建
    return true;
  }

  _wavesOn() { for (const S of this._waves) if (S.w && S.vb) return true; return false; }
  _unionWater() {
    const U = this._wU || (this._wU = new Float32Array(NV * NV));
    U.set(this.L.water);
    for (const S of this._waves) {
      if (!S.w || !S.vb || !S.waterT) continue;
      const vb = S.vb, T = S.waterT;
      for (let j = vb[1]; j <= vb[3]; j++) for (let i = vb[0], n = j * NV + vb[0]; i <= vb[2]; i++, n++) if (T[n] > U[n]) U[n] = T[n];
    }
    return U;
  }

  /** 显示层里某一点的地面高度公式（与 recompute 同式），给波前目标用 */
  _dispOf(n, snow, water, path) {
    const b = this.base[n], h = this.H[n];
    const ws = smooth(0.08, 0.85, water), wb = smooth(0.02, 0.3, water);
    let hh = b - BED * ws * (h < -0.05 ? 0.3 : 1) - 0.05 * wb;
    hh -= 0.035 * smooth(0.3, 0.7, path);
    const s = smooth(0.25, 0.75, snow) * (1 - ws);
    if (s > 0) hh += s * (SNOW_H * (0.55 + 0.9 * this.snN1[n]) + 0.12 * smooth(0.5, 1, snow) * this.snN2[n]);
    return hh;
  }

  /**
   * 波前（docs/m2-contract.md §4）：slot 0|1，w = { from, to, x, z, radius, invert } | null。
   * 着色器在以 (x, z) 为心、半径 radius 以内显示 to，以外显示 from；invert 时反过来（退回：radius 从最大缩回 0）。
   * 只有 from、to 不同的格子受波前影响；两个槽同时演、范围重叠时槽 1 盖槽 0。
   * 每帧只改 radius：可以直接改 w.radius（渲染前读），也可以再调一次 setWave(slot, 同一个 w)（内容没变只更新半径）。
   * 演完由调用方 setDerived(to) 再 setWave(slot, null)。from 与当前落定层不同时，先落定到 from。
   * 可选 w.reach（12-01 H2）：每格到达距离，波前沿它走而不是按圆走（结冰沿溪流蔓延用），见 _setReach。不给时与原来逐像素相同。
   */
  setWave(slot, w) {
    const S = this._waves[slot];
    if (!S) throw new Error('setWave: slot 只能是 0 或 1');
    if (!w) {
      if (!S.w) return;
      const hadWater = !!S.waterT;
      S.w = null; S.play = null; S.waterT = null; S.reach = null;
      this.derU.uWaveG.value.setComponent(slot, 0);
      if (S.vb) this._clearWaveAttr(slot, S.vb);
      S.vb = null;
      this.derU.uWaveA.value[slot].w = 0;
      this.derU.uWaveOn.value = this._wavesOn() ? 1 : 0;
      if (hadWater) this._waterIndex(this._wavesOn() ? this._unionWater() : this.L.water);
      return;
    }
    if (S.w === w && this._sameCells(S.to, w.to) && S.reach === (w.reach || null)) { this._syncWave(slot); return; }
    if (w.from && !this._sameCells(this.derived, w.from)) this.setDerived(w.from);
    S.w = w; S.to.set(w.to || new Uint8Array(DCELLS));
    this._setReach(slot, w);
    this._buildWave(slot);
    this._syncWave(slot);
  }
  /**
   * 沿水的波前（可选，12-01 H2）：w.reach = Float32Array(2304)，每格「波前到这格要走的距离」（世界单位，< 0 = 不知道）。
   * 着色器在 reach ≤ radius 处显示 to，所以波前沿着 reach 的等值线走（比如顺着溪流），radius 照旧由调用方推。
   * 不知道的格：先从知道的邻格外推 3 圈（+ 格距），再远的按到 (x, z) 的直线距离补——它们不在改动里，只影响插值的边。
   */
  _setReach(slot, w) {
    const S = this._waves[slot];
    S.reach = w.reach || null;
    this.derU.uWaveG.value.setComponent(slot, S.reach ? 1 : 0);
    if (!S.reach) return;
    const R = Float32Array.from(S.reach), D2 = DGC * Math.SQRT2;
    for (let pass = 0; pass < 3; pass++) {
      const nx = R.slice();
      for (let n = 0; n < DCELLS; n++) {
        if (R[n] >= 0) continue;
        const i = n % DG, j = (n / DG) | 0;
        let best = -1;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= DG || jj >= DG) continue;
          const v = R[jj * DG + ii];
          if (v < 0) continue;
          const c = v + (di && dj ? D2 : DGC);
          if (best < 0 || c < best) best = c;
        }
        nx[n] = best;
      }
      R.set(nx);
    }
    const data = this.waveReachTex[slot].image.data;
    for (let n = 0; n < DCELLS; n++) {
      let v = R[n];
      if (v < 0) { const i = n % DG, j = (n / DG) | 0; v = Math.hypot(-DGE + (i + 0.5) * DGC - w.x, -DGE + (j + 0.5) * DGC - w.z); }
      data[n] = THREE.DataUtils.toHalfFloat(v);
    }
    this.waveReachTex[slot].needsUpdate = true;
  }
  _sameCells(a, b) { if (a === b) return true; if (!a || !b) return false; for (let n = 0; n < DCELLS; n++) if (a[n] !== b[n]) return false; return true; }

  /** 波前要走多远：(x, z) 到 from、to 不同的格子里最远那格的格心距离 + 余量（演首演 0 → 它，退回 它 → 0） */
  waveExtent(from, to, x, z, reach = null) {
    let r = 0;
    for (let n = 0; n < DCELLS; n++) {
      if ((from ? from[n] : 0) === (to ? to[n] : 0)) continue;
      const i = n % DG, j = (n / DG) | 0, cx = -DGE + (i + 0.5) * DGC, cz = -DGE + (j + 0.5) * DGC;
      r = Math.max(r, reach && reach[n] >= 0 ? reach[n] : Math.hypot(cx - x, cz - z));
    }
    return r > 0 ? r + DGC * 0.8 + 0.3 : 0;
  }

  /**
   * 便捷：自己推进一条波前（每帧在 update 里改 radius），演完默认 setDerived(to) + setWave(slot, null)。
   * opts = { from, to, x, z, dur = 1.2（退回用 0.5）, invert = false, settle = true, reach = null }。返回 Promise（演完 resolve）。
   * C1 要自己控节奏就不用它，直接 setWave + 每帧改 radius。
   */
  playWave(slot, { from, to, x, z, dur = 1.2, invert = false, settle = true, reach = null } = {}) {
    const ext = this.waveExtent(from || this.derived, to, x, z, reach);
    const w = { from: from || this.derived.slice(), to, x, z, radius: invert ? ext : 0, invert, reach };
    this.setWave(slot, w);
    const S = this._waves[slot];
    return new Promise((resolve) => { S.play = { w, t: 0, dur, ext, invert, settle, resolve }; this._playing = true; });
  }
  _advanceWaves(dt) {
    let any = false;
    for (let k = 0; k < WAVE_SLOTS; k++) {
      const S = this._waves[k], P = S.play;
      if (!P) continue;
      P.t += dt;
      const u = Math.min(1, P.t / P.dur);
      const e = P.invert ? u * u * (3 - 2 * u) : 1 - (1 - u) * (1 - u) * (1 - u);   // 首演 easeOutCubic；退回 smoothstep
      P.w.radius = P.ext * (P.invert ? 1 - e : e);
      if (u >= 1) {
        S.play = null;
        if (P.settle) { this.setDerived(P.w.to); this.setWave(k, null); }
        P.resolve();
      } else any = true;
    }
    this._playing = any;
  }

  /** 每帧（渲染前）把波前半径同步进 uniform */
  _syncWave(k) {
    const S = this._waves[k], A = this.derU.uWaveA.value[k];
    if (!S.w || !S.vb) { A.w = 0; this.derU.uWaveOn.value = this._wavesOn() ? 1 : 0; return; }
    A.set(S.w.x, S.w.z, Math.max(0, S.w.radius || 0), 1);
    const B = this.derU.uWaveB.value[k];
    // 融雪：圆鼓的退潮边；结冰：蕨叶状的手指（霜花爬过去）
    if (S.kind === D_ICE) B.set(S.w.invert ? 1 : 0, 0.2, 0.2, 0.05); else B.set(S.w.invert ? 1 : 0, 0.16, 0.05, 0.08);
    this.derU.uWaveOn.value = 1;
  }
  _syncRadii() { for (let k = 0; k < WAVE_SLOTS; k++) { const S = this._waves[k]; if (S.w && S.vb) this.derU.uWaveA.value[k].z = Math.max(0, S.w.radius || 0); } }

  _clearWaveAttr(k, vb) {
    const A = this.waveAttr[k], a = A.array;
    for (let j = vb[1]; j <= vb[3]; j++) for (let i = vb[0], n = j * NV + vb[0]; i <= vb[2]; i++, n++) { a[n * 4] = 0; a[n * 4 + 1] = 0; a[n * 4 + 2] = 0; a[n * 4 + 3] = 0; }
    A.needsUpdate = true;
  }

  /** 按当前落定层与槽 k 的目标层，算目标的遮罩贴图、顶点高度 / 法线差、水面并集（只在改动范围内） */
  _buildWave(k) {
    const S = this._waves[k], to = S.to, cur = this.derived;
    if (S.vb) this._clearWaveAttr(k, S.vb);
    let ci0 = DG, cj0 = DG, ci1 = -1, cj1 = -1, nMelt = 0, nIce = 0;
    for (let n = 0; n < DCELLS; n++) {
      if (to[n] === cur[n]) continue;
      const i = n % DG, j = (n / DG) | 0;
      if (i < ci0) ci0 = i; if (i > ci1) ci1 = i; if (j < cj0) cj0 = j; if (j > cj1) cj1 = j;
      if (to[n] === D_ICE || cur[n] === D_ICE) nIce++; else nMelt++;
    }
    const tex = this.waveTex[k], td = tex.image.data, dd = this.derTex.image.data;
    // 范围外 = 落定值（着色器按「B/A 与落定层 R/G 是否相同」判断改动，范围外一律不动）
    const Ls = this.L.snow, Lw = this.L.water;
    for (let n = 0, M4 = NV * NV; n < M4; n++) { const o = n * 4; td[o] = Ls[n] * 255; td[o + 1] = Lw[n] * 255; td[o + 2] = dd[o]; td[o + 3] = dd[o + 1]; }
    if (ci1 < 0) { S.vb = null; S.waterT = null; tex.needsUpdate = true; return; }
    S.kind = nIce > nMelt ? D_ICE : D_MELT;
    const vb = this._cellBoxToVerts([ci0, cj0, ci1, cj1]);
    S.vb = vb;
    this._derFields(to, S.M, S.I, vb);
    const { L0, disp } = this, M = NV * NV;
    const dT = this._dispT || (this._dispT = new Float32Array(M));
    dT.set(disp);
    const WT = S.waterT || (S.waterT = new Float32Array(M));
    WT.fill(0);
    const fl = this.wFlow.array;
    let wetNew = false;
    for (let j = vb[1]; j <= vb[3]; j++) for (let i = vb[0]; i <= vb[2]; i++) {
      const n = j * NV + i, fr = S.M[n];
      const fm = fr > 0 ? smooth(FM_A, FM_B, fr) : 0, core = fr > 0 ? smooth(CORE_A, CORE_B, fr) : 0;
      const sn = L0.snow[n] * (1 - fm), wa = Math.max(L0.water[n], MELT_W * core);
      td[n * 4] = sn * 255; td[n * 4 + 1] = wa * 255; td[n * 4 + 2] = fr * 255; td[n * 4 + 3] = S.I[n] * 255;
      WT[n] = wa;
      dT[n] = this._dispOf(n, sn, wa, L0.path[n]);
      // 新长出水面的顶点：静水（recompute 只给有水的顶点写流向）
      if (wa > 0.01 && this.L.water[n] <= 0.01) { fl[n * 3] = 0; fl[n * 3 + 1] = 0; fl[n * 3 + 2] = 1; wetNew = true; }
    }
    tex.needsUpdate = true;
    if (wetNew) this.wFlow.needsUpdate = true;
    // 顶点差：高度 + 法线（与 recompute 同一套差分）
    const A = this.waveAttr[k], a = A.array, nor = this.gNor.array;
    for (let j = vb[1]; j <= vb[3]; j++) for (let i = vb[0]; i <= vb[2]; i++) {
      const n = j * NV + i;
      const iL = i > 0 ? n - 1 : n, iR = i < N ? n + 1 : n, jD = j > 0 ? n - NV : n, jU = j < N ? n + NV : n;
      const dx = (dT[iR] - dT[iL]) / ((iR - iL) * C), dz = (dT[jU] - dT[jD]) / (((jU - jD) / NV) * C);
      const inv = 1 / Math.hypot(dx, 1, dz);
      a[n * 4] = dT[n] - disp[n];
      a[n * 4 + 1] = -dx * inv - nor[n * 3]; a[n * 4 + 2] = inv - nor[n * 3 + 1]; a[n * 4 + 3] = -dz * inv - nor[n * 3 + 2];
    }
    A.needsUpdate = true;
    this._waterIndex(this._unionWater());
    if (this._reflCount) this._reflAnchors();
  }

  /** 水面倒影光带（N12）：[{ x, y, z, color, k }]，最多 4 个；y = 光源高度（世界），color = THREE.Color / '#rrggbb'，k = 强度 0..1 */
  setReflections(list = []) {
    const U = this.derU, n = Math.min(4, list ? list.length : 0);
    this._refl = [];
    for (let k = 0; k < 4; k++) {
      const v = U.uRefl.value[k];
      if (k >= n) { v.w = 0; continue; }
      const r = list[k];
      this._refl.push({ x: r.x, y: r.y, z: r.z, k: Math.max(0, r.k ?? 1) });
      const c = U.uReflC.value[k];
      if (r.color && r.color.isColor) c.copy(r.color); else c.set(r.color ?? '#ffc27a');
    }
    U.uReflOn.value = n > 0 ? 1 : 0;
    this._reflCount = n;
    this._reflAnchors();
  }
  /**
   * 光带的锚点：光源脚下 1.4 以内最近的水（显示层；波前进行中算上目标层），再往水里推 0.12。
   * 光带从锚点朝相机画（屏幕上是竖的）；只按物理镜面点画的话，光源在水的远岸时光带落在草上，看不见。
   * uRefl[k] = (锚点 x, 光源高度 y, 锚点 z, 强度)。找不到水就用脚下（画不出来也不报错）。
   */
  _reflAnchors() {
    if (!this._refl) return;
    const U = this.derU, W = this._wavesOn() ? this._unionWater() : this.L.water;
    this._refl.forEach((r, k) => {
      let bx = r.x, bz = r.z, bd = 1e9;
      const R = 1.4, i0 = clamp(Math.floor((r.x - R + E) / C), 0, N), i1 = clamp(Math.ceil((r.x + R + E) / C), 0, N);
      const j0 = clamp(Math.floor((r.z - R + E) / C), 0, N), j1 = clamp(Math.ceil((r.z + R + E) / C), 0, N);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        if (W[j * NV + i] < 0.45) continue;
        const x = -E + i * C, z = -E + j * C, d = (x - r.x) ** 2 + (z - r.z) ** 2;
        if (d < bd) { bd = d; bx = x; bz = z; }
      }
      // 往水里推：光带以锚点为中心前后都画，锚点贴岸就有一半落在岸上
      if (bd < 1e9 && bd > 1e-6) {
        const d = Math.sqrt(bd), ux = (bx - r.x) / d, uz = (bz - r.z) / d;
        for (const s of [0.45, 0.3, 0.12]) {
          const x = bx + ux * s, z = bz + uz * s;
          if (this.sample(W, x, z) >= 0.5) { bx = x; bz = z; break; }
        }
      }
      U.uRefl.value[k].set(bx, r.y, bz, r.k);
    });
  }

  /** 暖意（N6）脚下一小圈春天，只是画面、不写派生层：[{ x, z, r = 0.6, k }]，最多 4 个 */
  setSprings(list = []) {
    const U = this.derU, n = Math.min(4, list ? list.length : 0);
    for (let k = 0; k < 4; k++) {
      const v = U.uSpring.value[k];
      if (k >= n) { v.w = 0; continue; }
      const s = list[k];
      v.set(s.x, s.z, s.r ?? 0.6, Math.max(0, s.k ?? 1));
    }
    U.uSpringOn.value = n > 0 ? 1 : 0;
    this._springCount = n;
  }

  // —— 射线求交（沿射线步进高度场） ——
  raycast(ray) {
    const o = ray.origin, d = ray.direction;
    // 只在岛所在的竖直圆柱内步进：先求射线进出圆柱的 t。原先从相机处起步、最多走 1200×0.04 = 48，
    // 相机远于约 40（v2 全景约 43.7）时岛的远半边永远够不着 → 笔刷刷不动。起点对齐到 0.04 的整数倍，近处结果与原来逐位相同。
    const R = RI + 0.05, a2 = d.x * d.x + d.z * d.z;
    let tIn = 0, tOut = 80;
    if (a2 > 1e-12) {
      const b = o.x * d.x + o.z * d.z, c = o.x * o.x + o.z * o.z - R * R, disc = b * b - a2 * c;
      if (disc < 0) return null;
      const sq = Math.sqrt(disc);
      tIn = Math.max(0, (-b - sq) / a2); tOut = (-b + sq) / a2;
      if (tOut < 0) return null;
    }
    // 只认「从上面落到地面」的命中：射线在圆柱入口处已经低于地面，说明它是从岛的侧面（土壁）、或者先穿过木底座钻进来的，
    // 那不是地面（第八轮：按住底座拖会刷到岛的前沿、手机上 36% 的屏幕被当成地面）。入口处在地面之上，后面第一次穿过地面才算。
    let enter = null;
    if (tIn > 0) {
      const ex = o.x + d.x * tIn, ey = o.y + d.y * tIn, ez = o.z + d.z * tIn;
      if (ey <= this.height(ex, ez)) return null;
      enter = tIn;
    }
    let t = Math.max(0, Math.floor(tIn / 0.04) - 1) * 0.04, prev = null;
    const tMax = tOut + 0.05;
    for (let s = 0; s < 1200 && t < tMax; s++) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      const inside = x * x + z * z < (RI + 0.05) * (RI + 0.05);
      if (inside) {
        const h = this.height(x, z);
        if (y <= h) {
          let a = prev ?? enter ?? t - 0.05, b = t;
          for (let k = 0; k < 10; k++) {
            const m = (a + b) / 2, mx = o.x + d.x * m, my = o.y + d.y * m, mz = o.z + d.z * m;
            if (my <= this.height(mx, mz)) b = m; else a = m;
          }
          return new THREE.Vector3(o.x + d.x * b, o.y + d.y * b, o.z + d.z * b);
        }
        prev = t;
      } else prev = null;
      t += 0.04;
    }
    return null;
  }

  // —— 撤销快照 ——
  // 撤销快照、还原、清空只读写底层 L0（派生层不进快照：它由求值器按底层 + 立件重算，调用方再 setDerived）
  snapshot() {
    const s = { H: this.H.slice() };
    for (const k of LAYERS) s[k] = this.L0[k].slice();
    return s;
  }
  restore(s) {
    this.H.set(s.H);
    for (const k of LAYERS) this.L0[k].set(s[k]);
    this.flowQ = [];
    this._all();
  }
  clear() { this.H.fill(0); for (const k of LAYERS) this.L0[k].fill(0); this.FX.fill(0); this.FZ.fill(0); this.flowQ = []; this._all(); }
  _all() { this.lvBusy = true; this.hVersion++; this._touch(-E, -E, E, E); this.dirty = true; }

  // —— 网格与材质 ——
  _buildMeshes() {
    const M = NV * NV;
    const pos = new Float32Array(M * 3), nor = new Float32Array(M * 3);
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
      const n = j * NV + i; pos[n * 3] = -E + i * C; pos[n * 3 + 2] = -E + j * C; nor[n * 3 + 1] = 1;
    }
    const tri = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const cx = -E + (i + 0.5) * C, cz = -E + (j + 0.5) * C;
      if (Math.hypot(cx, cz) > RI + 0.12) continue;
      const a = j * NV + i, b = a + 1, c = a + NV, d = c + 1;
      tri.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    this.gPos = new THREE.BufferAttribute(pos, 3); this.gNor = new THREE.BufferAttribute(nor, 3);
    this.gPos.setUsage(THREE.DynamicDrawUsage); this.gNor.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.gPos); geo.setAttribute('normal', this.gNor);
    // 波前目标的顶点差（高度差, 法线差 xyz），每槽一份；没有波前时全 0、着色器也不读
    this.waveAttr = [0, 1].map((k) => { const a = new THREE.BufferAttribute(new Float32Array(M * 4), 4); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aWave' + k, a); return a; });
    // [edit·b3] 新刷的雪面在头 1.5 秒带一点暖色提亮（docs/编辑交互改版方案.html 2.1「新长的亮一下」）：每个顶点记最后一次被雪笔刷到的时刻（uTime + 10；0 = 从没刷过）
    //   freshSnow = false（lab 页面）时不记、uFreshSnow = 0 时着色器不提亮：画面与原来逐像素相同。v2 的 fx/touch.js 两样都打开
    this.aSnowT = new THREE.BufferAttribute(new Float32Array(M), 1); this.aSnowT.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aSnowT', this.aSnowT);
    this.freshSnow = false; this.uFreshSnow = { value: 0 };
    geo.setIndex(tri);

    this.maskTex = new THREE.DataTexture(new Uint8Array(M * 4), NV, NV, THREE.RGBAFormat);
    this.maskTex.magFilter = this.maskTex.minFilter = THREE.LinearFilter;
    this.maskTex.needsUpdate = true;
    const maskU = { value: this.maskTex };
    this.uTime = { value: 0 };
    this.uBrush = { value: new THREE.Vector4(0, 0, 0, 0) };

    // 派生层贴图（细网格，与遮罩同一映射）：R 融化原值 G 结冰原值；波前目标贴图每槽一张：R 雪 G 水 B 融化原值 A 结冰原值
    const dataTex = () => { const t = new THREE.DataTexture(new Uint8Array(M * 4), NV, NV, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    this.derTex = dataTex();
    this.waveTex = [dataTex(), dataTex()];
    // 沿水的波前（12-01 H2，可选）：每槽一张 48×48 的「到达距离」（半浮点，世界单位）。w.reach 有值时着色器按它推波前，没有时照旧按到 (x, z) 的直线距离
    const reachTex = () => { const t = new THREE.DataTexture(new Uint16Array(DCELLS), DG, DG, THREE.RedFormat, THREE.HalfFloatType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    this.waveReachTex = [reachTex(), reachTex()];
    const v4s = (n) => ({ value: Array.from({ length: n }, () => new THREE.Vector4(0, 0, 0, 0)) });
    // 全部默认等于关：uDerOn / uWaveOn / uSpringOn / uReflOn 为 0 时着色器走原路，画面与改前逐像素相同
    this.derU = {
      uDerTex: { value: this.derTex }, uWaveTex0: { value: this.waveTex[0] }, uWaveTex1: { value: this.waveTex[1] },
      uDerOn: { value: 0 }, uWaveOn: { value: 0 }, uWaveA: v4s(2), uWaveB: v4s(2),
      uWaveR0: { value: this.waveReachTex[0] }, uWaveR1: { value: this.waveReachTex[1] }, uWaveG: { value: new THREE.Vector2(0, 0) },
      uSpringOn: { value: 0 }, uSpring: v4s(4),
      uReflOn: { value: 0 }, uRefl: v4s(4), uReflC: { value: [0, 1, 2, 3].map(() => new THREE.Color(1, 1, 1)) },
    };
    const UVX = `(p + ${E.toFixed(2)}) / ${(C * NV).toFixed(5)} + ${(0.5 / NV).toFixed(6)}`;
    // 波前形状：半径 A.z 处一圈软边；B = (invert, 大波浪幅度, 蕨叶手指幅度, 边宽)。返回「显示 to」的权重
    const GLSL_FRONT = /* glsl */ `
      uniform float uWaveOn; uniform vec4 uWaveA[2], uWaveB[2];
      uniform sampler2D uWaveR0, uWaveR1; uniform vec2 uWaveG;
      // d = 波前要走的距离：默认到 (x, z) 的直线距离；沿水的波前（uWaveG）查到达距离图
      float waveFrontD(vec4 A, vec4 B, vec2 p, float d){
        vec2 dp = p - A.xy;
        float g = min(1.0, A.z);
        vec2 dir = dp / max(length(dp), 1e-3);
        float fing = vnoise(dir * 7.0 + A.xy * 3.0) * 0.6 + vnoise(dir * 17.0 + vec2(d * 2.0, 0.0)) * 0.4;
        float r = A.z + B.y * (fbm(p * 1.3 + A.xy) - 0.5) * 2.0 * g + B.z * (fing - 0.5) * 2.0 * g;
        float t = smoothstep(r + B.w, r - B.w, d) * smoothstep(0.0, 0.05, A.z);
        return B.x > 0.5 ? 1.0 - t : t;
      }
      float waveFront(vec4 A, vec4 B, vec2 p){ return waveFrontD(A, B, p, length(p - A.xy)); }
      vec2 waveRUV(vec2 p){ return (p + ${DGE.toFixed(2)}) / ${(2 * DGE).toFixed(2)}; }
      float waveFront0(vec2 p){ return waveFrontD(uWaveA[0], uWaveB[0], p, uWaveG.x > 0.5 ? texture2D(uWaveR0, waveRUV(p)).r : length(p - uWaveA[0].xy)); }
      float waveFront1(vec2 p){ return waveFrontD(uWaveA[1], uWaveB[1], p, uWaveG.y > 0.5 ? texture2D(uWaveR1, waveRUV(p)).r : length(p - uWaveA[1].xy)); }`;
    const GLSL_MASK = /* glsl */ `
      uniform sampler2D uMask;
      uniform sampler2D uDerTex, uWaveTex0, uWaveTex1;
      uniform float uDerOn;
      ${GLSL_FRONT}
      vec4 maskAt0(vec2 p){ return texture2D(uMask, ${UVX}); }
      // 槽：T = 目标贴图，s = 落定派生层，t = 波前权重；只改「目标与落定不同」的地方
      void waveSlot(vec4 T, vec4 s, float t, inout vec4 m, inout vec4 dv){
        float ch = clamp(max(abs(T.b - s.r), abs(T.a - s.g)) * 40.0, 0.0, 1.0);
        float w = t * ch;
        m.rg = mix(m.rg, T.rg, w);
        dv.rg = mix(dv.rg, T.ba, w);
        float rim = t * (1.0 - t) * 4.0 * ch;
        dv.b = max(dv.b, rim * step(0.02, abs(T.b - s.r)));
        dv.a = max(dv.a, rim * step(0.02, abs(T.a - s.g)));
      }
      void waveMix(vec2 p, inout vec4 m, inout vec4 dv){
        vec2 uv = ${UVX};
        vec4 s = texture2D(uDerTex, uv);
        if (uWaveA[0].w > 0.5) waveSlot(texture2D(uWaveTex0, uv), s, waveFront0(p), m, dv);
        if (uWaveA[1].w > 0.5) waveSlot(texture2D(uWaveTex1, uv), s, waveFront1(p), m, dv);
      }
      // 遮罩 RGBA = 雪 水 路 草/花（显示层；波前进行中按波前合成）
      vec4 maskAt(vec2 p){ vec4 m = maskAt0(p); if (uWaveOn > 0.5) { vec4 dv = vec4(0.0); waveMix(p, m, dv); } return m; }
      // 有效派生层：r 融化原值、g 结冰原值、b 融雪波前边、a 结冰波前边（derAt0 = 不含波前；要遮罩和派生层两样时，
      // 用 m = maskAt0(p); dv = derAt0(p); if (uWaveOn > 0.5) waveMix(p, m, dv); 一次取齐，和分别调 maskAt / derAt 结果相同）
      vec4 derAt0(vec2 p){ return vec4(texture2D(uDerTex, ${UVX}).rg, 0.0, 0.0); }
      vec4 derAt(vec2 p){
        vec4 dv = vec4(texture2D(uDerTex, ${UVX}).rg, 0.0, 0.0);
        if (uWaveOn > 0.5) { vec4 m = vec4(0.0); waveMix(p, m, dv); }
        return dv;
      }
    `;
    this.GLSL_MASK = GLSL_MASK; this.maskU = maskU;

    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const cc = (h) => u3(new THREE.Color(h));
    const U = {
      ...this.derU,
      uMask: maskU, uTime: this.uTime, uGrey: LABB.grey, uFreshSnow: this.uFreshSnow,
      uSoil: u3(PAL.soil), uSoil2: u3(PAL.soil2), uMoss: u3(PAL.moss),
      uGA: u3(PAL.gFloorA), uGB: u3(PAL.gFloorB),
      uPathA: u3(PAL.pathA), uPathB: u3(PAL.pathB), uPathPeb: u3(PAL.pathPeb),
      uWallD: cc('#262238'), uWallM: cc('#3d3658'), uBand: cc('#8f5d3e'), uBandD: cc('#5c3a2a'), uWet: cc('#5b3c2c'),
      uSnowA: u3(PAL.snowA), uSnowB: u3(PAL.snowB), uBed: u3(PAL.bed),
    };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vNw;
          attribute vec4 aWave0, aWave1;
          attribute float aSnowT; uniform float uFreshSnow, uTime; varying float vSnowF;
          ${GLSL_NOISE}
          ${GLSL_FRONT}`)
        // 波前：顶点在高度 / 法线上从落定层过渡到目标层（只在波前进行中）
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          vec4 gWv = vec4(0.0);
          if (uWaveOn > 0.5) {
            vec4 dv0 = uWaveA[0].w > 0.5 ? aWave0 * waveFront0(position.xz) : vec4(0.0);
            float t1 = uWaveA[1].w > 0.5 ? waveFront1(position.xz) : 0.0;
            gWv = mix(dv0, aWave1 * t1, step(1e-6, dot(abs(aWave1), vec4(1.0))));
            objectNormal = normalize(objectNormal + gWv.yzw);
          }`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nif (uWaveOn > 0.5) transformed.y += gWv.x;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz; vNw = normalize(mat3(modelMatrix) * objectNormal);\nvSnowF = aSnowT > 1.0 ? uFreshSnow * (1.0 - smoothstep(0.25, 1.5, uTime + 10.0 - aSnowT)) : 0.0;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vW; varying vec3 vNw; varying float vSnowF;
          uniform float uTime, uGrey;
          uniform vec3 uSoil, uSoil2, uMoss, uGA, uGB, uPathA, uPathB, uPathPeb, uWallD, uWallM, uBand, uBandD, uWet, uSnowA, uSnowB, uBed;
          uniform float uSpringOn; uniform vec4 uSpring[4];
          ${GLSL_NOISE}
          ${GLSL_MASK}
          float gSnow, gWall, gBand, gWet, gStrata, gN;
          // 遮罩、派生层每像素只取一次（含波前合成，同一次 waveMix 同时给出两样）：shade.js 的 rampGround 和下面的补色直接读。
          // 以前 maskAt / derAt 在地面着色器里各内联一份 waveMix，共三份；D3D 编译器对这种长分支代码超线性地慢（P2 启动线实测）。
          #define TERRAIN_GMASK
          vec4 gMaskV, gDerV;`)
        .replace('#include <color_fragment>', /* glsl */ `
          vec2 p = vW.xz;
          if (dot(p, p) > ${(RI * RI).toFixed(3)}) discard;
          vec4 m = maskAt0(p);
          gDerV = derAt0(p);
          if (uWaveOn > 0.5) waveMix(p, m, gDerV);
          gMaskV = m;
          float n = fbm(p * 1.6);
          float st = strokes(p * 1.3);
          vec3 col = mix(uSoil, uSoil2, n);
          col = mix(col, uMoss, smoothstep(0.35, 0.8, fbm(p * 1.9 + 3.0)) * 0.55);
          col *= 0.9 + 0.2 * st;
          float g = smoothstep(0.12, 0.5, m.a + (n - 0.5) * 0.3);
          col = mix(col, mix(uGA, uGB, st), g);
          // 小路
          float pe = m.b + (fbm(p * 4.0) - 0.5) * 0.3;
          float pth = smoothstep(0.32, 0.5, pe);
          vec3 pc = mix(uPathA, uPathB, smoothstep(0.3, 0.8, st));
          pc = mix(pc, uPathPeb, smoothstep(0.74, 0.8, vnoise(p * 13.0)) * 0.8);
          pc *= 0.82 + 0.18 * smoothstep(0.5, 0.9, pe);
          col = mix(col, pc, pth);
          // 台地墙（石块缝里露出的竖面）：最暗档 + 横向岩层；墙顶一条土带
          float slope = 1.0 - normalize(vNw).y;
          float steep = smoothstep(0.28, 0.5, slope);
          float hi = smoothstep(0.1, 0.22, vW.y);
          float strata = vnoise(vec2(vW.y * 10.0 + vnoise(p * 3.0) * 1.2, (vW.x - vW.z) * 1.3));
          vec3 wc = mix(uWallD, uWallM, smoothstep(0.4, 0.75, strata) * 0.7);
          float band = smoothstep(${(LV - 0.2).toFixed(2)}, ${(LV - 0.14).toFixed(2)}, vW.y);
          wc = mix(wc, mix(uBandD, uBand, smoothstep(${(LV - 0.14).toFixed(2)}, ${(LV - 0.04).toFixed(2)}, vW.y) * (0.8 + 0.2 * st)), band);
          col = mix(col, wc, steep * hi);
          // 池岸陡坡：湿土
          col = mix(col, uWet * (0.85 + 0.25 * n), steep * (1.0 - hi));
          // 水边湿土圈
          float wr = smoothstep(0.03, 0.11, m.g) * (1.0 - smoothstep(0.17, 0.24, m.g));
          col = mix(col, uWet * (0.85 + 0.3 * n), wr * 0.9);
          float chan = smoothstep(0.06, 0.25, m.g); gWall = steep * hi * (1.0 - band); gBand = steep * hi * band * (1.0 - chan); gWet = max(max(steep * (1.0 - hi), steep * hi * band * chan), wr * 0.9) * (1.0 - smoothstep(0.3, 0.5, m.r)); gStrata = strata; gN = n;
          // 河床
          col = mix(col, uBed * (0.8 + 0.4 * n), smoothstep(0.22, 0.5, m.g));
          // 雪
          float sn = smoothstep(0.36, 0.5, m.r + (fbm(p * 2.2 + 11.0) - 0.5) * 0.34);
          sn *= 1.0 - steep * 0.9;
          sn *= 1.0 - smoothstep(0.2, 0.45, m.g);
          float drift = fbm(rot2(p, 0.4) * vec2(0.9, 2.6));
          vec3 sc = mix(uSnowB, uSnowA, smoothstep(0.5, 0.98, normalize(vNw).y) * (0.72 + 0.28 * smoothstep(0.25, 0.75, drift)) * (0.88 + 0.12 * st));
          sc = mix(sc, uSnowB * 0.92, smoothstep(0.6, 0.62, vnoise(rot2(p, 0.4) * vec2(1.4, 7.0))) * 0.25);
          col = mix(col, sc, sn);
          gSnow = sn * (1.0 - uGrey);
          gWall *= 1.0 - sn; gBand *= 1.0 - sn;
          if (uGrey > 0.5) col = vec3(0.62);
          diffuseColor.rgb = col;
        `)
        // 接了 shade.js 的 rampGround 之后（main.js），在它算完的颜色上补：墙缝最暗档 + 岩层、墙顶土带、湿土圈；灰模
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
          #ifdef ROW_SOIL
          {
            vec3 nB = normalize(vShadeN);
            float Lb = uAmb + shadeMoon(nB, 0.0) - uShadowDrop * (1.0 - sShadowV) + sPoolsV;   // 阴影、灯池：shade.js 已算好
            vec3 c = gl_FragColor.rgb;
            // 石缝里露出的墙面：暗土（第三轮：石头间露土和草，不再是暗岩），岩层花纹改成土里的深浅
            c = mix(c, mix(shadeRamp(ROW_SOIL, Lb * 0.45 + 0.02 + smoothstep(0.4, 0.75, gStrata) * 0.06), shadeRamp(ROW_GRASS, Lb * 0.5 - 0.06), smoothstep(0.55, 0.8, gN) * 0.6), gWall);
            c = mix(c, shadeRamp(ROW_SOIL, Lb * 0.85 + 0.1 + (gN - 0.5) * 0.1), gBand);
            c = mix(c, shadeRamp(ROW_SOIL, Lb * 0.6 + 0.0 + (gN - 0.5) * 0.1), gWet);
            // —— 第六轮 B：派生层的地面（融雪湿土圈、冰边霜、波前边线、暖意春天）；全关时整段不走 ——
            if (uDerOn + uWaveOn + uSpringOn > 0.5) {
              vec2 dp = vW.xz;
              vec4 dv = gDerV;
              float Ld = uAmb + shadeMoon(nB, 0.35) - uShadowDrop * (1.0 - sShadowV) + sPoolsV + shadePatch(vShadeW.xz);
              // 融雪：雪退开处一圈深色湿土（中间那汪浅水由水面画），贴水一圈更湿；外沿一线半化的灰雪
              float fm = smoothstep(${FM_A.toFixed(2)}, ${FM_B.toFixed(2)}, dv.r), core = smoothstep(${CORE_A.toFixed(2)}, ${CORE_B.toFixed(2)}, dv.r);
              float wn = vnoise(dp * 7.0);
              c = mix(c, shadeRamp(ROW_SOIL, Ld * 0.5 - 0.02 + (gN - 0.5) * 0.12 + (wn - 0.5) * 0.07), fm * 0.92);
              c = mix(c, shadeRamp(ROW_SOIL, Ld * 0.36 - 0.03), smoothstep(0.45, 0.7, dv.r) * (1.0 - core) * 0.6);
              float slush = smoothstep(0.04, 0.16, dv.r) * (1.0 - fm) * gSnow;
              c = mix(c, shadeRamp(ROW_SNOW, Ld * 0.85 - 0.16), slush * 0.55);
              // 融雪波前：一线湿亮边
              c = mix(c, shadeRamp(ROW_SOIL, Ld * 0.32), dv.b * 0.45);
              c += shadeRamp(ROW_SNOW, min(Ld + 0.3, 0.6)) * dv.b * smoothstep(0.55, 0.75, wn) * 0.25;
              // 冰：冰面四周岸上一圈蕨叶状的霜；结冰波前一线霜白
              float fi = smoothstep(0.06, 0.4, dv.g);
              float fern = smoothstep(0.42, 0.62, fbm(rot2(dp, 0.7) * vec2(3.2, 10.0) + vnoise(dp * 2.0) * 1.5));
              c = mix(c, shadeRamp(ROW_SNOW, Ld + 0.04 + fern * 0.08), fi * (0.45 + 0.4 * fern));
              c = mix(c, shadeRamp(ROW_SNOW, min(Ld + 0.25, 0.6)), dv.a * 0.6);
              // 暖意：植物脚下一小圈春天（亮草 + 几点小花），盖在湿土和雪上
              if (uSpringOn > 0.5) {
                float spr = 0.0;
                for (int k = 0; k < 4; k++) {
                  vec4 S = uSpring[k];
                  if (S.w <= 0.0) continue;
                  float d = length(dp - S.xy) + (vnoise(dp * 6.0 + float(k) * 3.7) - 0.5) * 0.3 * S.z;
                  spr = max(spr, S.w * smoothstep(S.z, S.z * 0.55, d));
                }
                c = mix(c, shadeRamp(ROW_GRASS, Ld * 0.66 + 0.12 + (gN - 0.5) * 0.1 + (strokes(dp * 1.3) - 0.5) * 0.1), spr);
                vec2 fq = dp * 9.0, fc = floor(fq);
                float fh = h12(fc + 1.7);
                vec2 ff = fract(fq) - 0.5 - (vec2(h12(fc + 2.1), h12(fc + 5.3)) - 0.5) * 0.5;
                float blo = smoothstep(0.17, 0.1, length(ff)) * step(0.84, fh) * smoothstep(0.5, 0.9, spr);
                c = mix(c, shadeRamp(fh > 0.93 ? ROW_RED : ROW_WHITE, Ld + 0.28), blo);
              }
            }
            if (vSnowF > 0.001) c = mix(c, c * vec3(1.3, 1.22, 1.02) + vec3(0.09, 0.075, 0.03), vSnowF * gSnow);   // [edit·b3] 新刷的雪面亮一下（暖白，1.5 秒退回）
            if (uGrey > 0.5) c = vec3(clamp(0.06 + 0.85 * (uAmb + shadeMoon(nB, 0.0) - uShadowDrop * (1.0 - sShadowV)), 0.0, 1.0));
            gl_FragColor.rgb = c;
          }
          #endif`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            vec2 cell = floor(vW.xz * 34.0);
            float sp = step(0.986, h12(cell)) * (0.5 + 0.5 * sin(uTime * 2.3 + h12(cell + 3.1) * 40.0));
            totalEmissiveRadiance += vec3(0.85, 0.92, 1.0) * sp * gSnow * 0.9;
          }`);
    };
    this.ground = new THREE.Mesh(geo, mat);
    this.ground.receiveShadow = true;
    this.ground.castShadow = true;
    this.ground.userData.labB = true;

    // 水面（不透明；材质在 water.js）
    const wpos = new Float32Array(M * 3);
    for (let n = 0; n < M; n++) { wpos[n * 3] = pos[n * 3]; wpos[n * 3 + 2] = pos[n * 3 + 2]; }
    const wgeo = new THREE.BufferGeometry();
    this.wPos = new THREE.BufferAttribute(wpos, 3); this.wPos.setUsage(THREE.DynamicDrawUsage);
    this.wFlow = new THREE.BufferAttribute(new Float32Array(M * 3), 3); this.wFlow.setUsage(THREE.DynamicDrawUsage);
    this.wIdx = new THREE.BufferAttribute(new Uint32Array(N * N * 6), 1); this.wIdx.setUsage(THREE.DynamicDrawUsage);
    wgeo.setAttribute('position', this.wPos); wgeo.setAttribute('aFlow', this.wFlow); wgeo.setIndex(this.wIdx);
    wgeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 12);
    this.lampU = { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -10, 0, 0)) };
    this.water = new THREE.Mesh(wgeo, waterSurfaceMaterial({ maskU, GLSL_MASK, uTime: this.uTime, lampU: this.lampU, RI, derU: this.derU }));
    // 波前半径：调用方可以直接改 w.radius，渲染前同步进 uniform
    this.ground.onBeforeRender = this.water.onBeforeRender = () => { if (this.derU.uWaveOn.value) this._syncRadii(); };
    this.water.renderOrder = 2;
    this.water.frustumCulled = false;
    this.water.userData.labB = true;

    // 地块侧面土壁（顶上一条橙褐土带，下面被岛缘石块遮住）
    const SM = 240; this.skirtSeg = SM;
    const sp = new Float32Array((SM + 1) * 6), suv = new Float32Array((SM + 1) * 4), sidx = [];
    for (let s = 0; s <= SM; s++) {
      const a = (s / SM) * Math.PI * 2, x = Math.cos(a) * RI, z = Math.sin(a) * RI;
      sp.set([x, 0, z, x, BASE_TOP - 0.02, z], s * 6);
      suv.set([s / SM * 24, 1, s / SM * 24, 0], s * 4);
      if (s < SM) { const a0 = s * 2; sidx.push(a0, a0 + 1, a0 + 2, a0 + 2, a0 + 1, a0 + 3); }
    }
    const sgeo = new THREE.BufferGeometry();
    const skirtAttr = new THREE.BufferAttribute(sp, 3);
    sgeo.setAttribute('position', skirtAttr); sgeo.setAttribute('uv', new THREE.BufferAttribute(suv, 2));
    sgeo.setIndex(sidx); sgeo.computeVertexNormals();
    this.skirtPos = skirtAttr;
    const smat = new THREE.MeshLambertMaterial({ color: 0x3b2a26 });
    smat.onBeforeCompile = (sh) => {
      sh.uniforms.uGrey = LABB.grey;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform float uGrey;\n${GLSL_NOISE}`)
        .replace('#include <color_fragment>', `
          float a = atan(vW.z, vW.x) * 7.0;
          float band = vnoise(vec2(a * 2.0, vW.y * 9.0));
          vec3 c = mix(vec3(0.10, 0.06, 0.05), vec3(0.24, 0.15, 0.12), band) * (0.8 + 0.3 * smoothstep(-0.4, 0.2, vW.y));
          c = mix(c, mix(vec3(0.36, 0.22, 0.15), vec3(0.56, 0.36, 0.24), band), smoothstep(-0.16, -0.08, vW.y));
          if (uGrey > 0.5) c = vec3(0.5);
          diffuseColor.rgb = c;`);
    };
    this.skirt = new THREE.Mesh(sgeo, smat);
    this.skirt.receiveShadow = true;
    this.skirt.userData.labB = true;
  }
}
