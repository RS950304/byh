// 地形：高度场 + 分层遮罩（草、雪、水、花、路），刷子、溪流下坡、地面/水面/土壁网格
// 小样 B：台地只有一级（高 LV）。「抬高」只能刷出这一级；「挖低」只做池塘（挖到一定深度自动蓄水）。
// 台地升起/落下有动画（显示层 lv 追目标），岩壁石块、草尖、瀑布由 cliff.js / water.js 按台地边线生成。
import * as THREE from 'three';
import { PAL, GLSL_NOISE, smooth, clamp, fbm2, vnoise, u3 } from '/lab/util.js';
import { LABB } from '/lab/stone.js';
import { waterSurfaceMaterial } from '/src/v2/shots/m2-B/orig/water.js';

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

/** 原始高度 → 台地目标（0 地面，1 台地） */
export const lvTarget = (h) => smooth(0.42, 0.58, h);
const easeLv = (t) => t * t * (3 - 2 * t);
/** 兼容旧接口：原始高度 → 显示高度（无动画） */
export function terr(h) { return LV * lvTarget(h) + 0.1 * smooth(0.05, 0.45, h) * (1 - lvTarget(h)) - 0.42 * smooth(-0.02, -0.55, h); }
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
    this.L = {}; for (const k of LAYERS) this.L[k] = new Float32Array(M);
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
      const dome = BASE_TOP + Math.sqrt(RD * RD - r * r);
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
    const { H, L, cap } = this;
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
        const d = Math.hypot(px - x, pz - z) / rad + (vnoise(px * 2.3, pz * 2.3) - 0.5) * 0.35;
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
    if (this.dirty) this.recompute();
  }

  // —— 重算派生量并上传 ——
  recompute() {
    const { H, L, base, disp, surf, slope, lv, topN } = this;
    const M = NV * NV;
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
        const still = Math.max(smooth(-0.03, -0.2, base[n]), smooth(0.5, 0.75, this.wNear[n]));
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
    // 水面只留有水的格子；跨台地墙的格子断开（瀑布另做）
    const idx = this.wIdx.array; let k = 0;
    const W = L.water;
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
    // 土壁顶边跟地面
    const sp = this.skirtPos.array, SM = this.skirtSeg;
    for (let s = 0; s <= SM; s++) {
      const a = (s / SM) * Math.PI * 2, x = Math.cos(a) * RI, z = Math.sin(a) * RI;
      sp[s * 6 + 1] = this.sample(disp, x * 0.995, z * 0.995) + 0.01;
    }
    this.skirtPos.needsUpdate = true;
    this.ground.geometry.computeBoundingSphere();
    this.dirty = false;
    this.version++;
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
    let t = Math.max(0, Math.floor(tIn / 0.04) - 1) * 0.04, prev = null;
    const tMax = tOut + 0.05;
    for (let s = 0; s < 1200 && t < tMax; s++) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      const inside = x * x + z * z < (RI + 0.05) * (RI + 0.05);
      if (inside) {
        const h = this.height(x, z);
        if (y <= h) {
          let a = prev ?? t - 0.05, b = t;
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
  snapshot() {
    const s = { H: this.H.slice() };
    for (const k of LAYERS) s[k] = this.L[k].slice();
    return s;
  }
  restore(s) {
    this.H.set(s.H);
    for (const k of LAYERS) this.L[k].set(s[k]);
    this.flowQ = [];
    this._all();
  }
  clear() { this.H.fill(0); for (const k of LAYERS) this.L[k].fill(0); this.FX.fill(0); this.FZ.fill(0); this.flowQ = []; this._all(); }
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
    geo.setIndex(tri);

    this.maskTex = new THREE.DataTexture(new Uint8Array(M * 4), NV, NV, THREE.RGBAFormat);
    this.maskTex.magFilter = this.maskTex.minFilter = THREE.LinearFilter;
    this.maskTex.needsUpdate = true;
    const maskU = { value: this.maskTex };
    this.uTime = { value: 0 };
    this.uBrush = { value: new THREE.Vector4(0, 0, 0, 0) };

    const GLSL_MASK = /* glsl */ `
      uniform sampler2D uMask;
      vec4 maskAt(vec2 p){ return texture2D(uMask, (p + ${E.toFixed(2)}) / ${(C * NV).toFixed(5)} + ${(0.5 / NV).toFixed(6)}); }
    `;
    this.GLSL_MASK = GLSL_MASK; this.maskU = maskU;

    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const cc = (h) => u3(new THREE.Color(h));
    const U = {
      uMask: maskU, uTime: this.uTime, uGrey: LABB.grey,
      uSoil: u3(PAL.soil), uSoil2: u3(PAL.soil2), uMoss: u3(PAL.moss),
      uGA: u3(PAL.gFloorA), uGB: u3(PAL.gFloorB),
      uPathA: u3(PAL.pathA), uPathB: u3(PAL.pathB), uPathPeb: u3(PAL.pathPeb),
      uWallD: cc('#262238'), uWallM: cc('#3d3658'), uBand: cc('#8f5d3e'), uBandD: cc('#5c3a2a'), uWet: cc('#5b3c2c'),
      uSnowA: u3(PAL.snowA), uSnowB: u3(PAL.snowB), uBed: u3(PAL.bed),
    };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vNw;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz; vNw = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vW; varying vec3 vNw;
          uniform float uTime, uGrey;
          uniform vec3 uSoil, uSoil2, uMoss, uGA, uGB, uPathA, uPathB, uPathPeb, uWallD, uWallM, uBand, uBandD, uWet, uSnowA, uSnowB, uBed;
          ${GLSL_NOISE}
          ${GLSL_MASK}
          float gSnow, gWall, gBand, gWet, gStrata, gN;`)
        .replace('#include <color_fragment>', /* glsl */ `
          vec2 p = vW.xz;
          if (dot(p, p) > ${(RI * RI).toFixed(3)}) discard;
          vec4 m = maskAt(p);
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
            float Lb = uAmb + shadeMoon(nB, 0.0) - uShadowDrop * (1.0 - shadeShadow()) + shadePools(vShadeW);
            vec3 c = gl_FragColor.rgb;
            // 石缝里露出的墙面：暗土（第三轮：石头间露土和草，不再是暗岩），岩层花纹改成土里的深浅
            c = mix(c, mix(shadeRamp(ROW_SOIL, Lb * 0.45 + 0.02 + smoothstep(0.4, 0.75, gStrata) * 0.06), shadeRamp(ROW_GRASS, Lb * 0.5 - 0.06), smoothstep(0.55, 0.8, gN) * 0.6), gWall);
            c = mix(c, shadeRamp(ROW_SOIL, Lb * 0.85 + 0.1 + (gN - 0.5) * 0.1), gBand);
            c = mix(c, shadeRamp(ROW_SOIL, Lb * 0.6 + 0.0 + (gN - 0.5) * 0.1), gWet);
            if (uGrey > 0.5) c = vec3(clamp(0.06 + 0.85 * (uAmb + shadeMoon(nB, 0.0) - uShadowDrop * (1.0 - shadeShadow())), 0.0, 1.0));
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
    this.water = new THREE.Mesh(wgeo, waterSurfaceMaterial({ maskU, GLSL_MASK, uTime: this.uTime, lampU: this.lampU, RI }));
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
