// 自动修饰（第二轮任务三）：让随手刷的结果也自然好看
//
// 原则：只读用户刷的遮罩 terrain.L 与立件位置，从不写回 L。算出来的是「显示层」：
//   1) 地面遮罩贴图 terrain.maskTex（terrain.recompute 每次按 L 原样写，本模块紧接着按规则改写显示值）；
//   2) 给 GrowField（foliage.js）用的逐格修饰场：霜、枯草、芦苇、碎花、尺寸。
// 撤销、橡皮、存档都只碰 L，关掉本模块（setEnabled(false)）画面回到「L 原样」。
// 确定性：所有随机都是位置哈希 / 位置噪声，同样的刷得到同样的结果。
// 代价：每次地形或立件变化时整格（145²）重算一遍，约与 terrain.recompute 同量级（见 stats().decoMs）。
//
// 规则（编号与汇报一致）：
//   D0 未刷的地 = 薄雪：空白处不是褐土，而是一层薄薄的、有起伏的雪（比刷出来的雪薄、不隆起）。
//   D1 草与雪交界：草缘外一圈雪里枯草，草缘内叶尖挂霜；草高在边缘约 0.4 格内渐矮（不再一刀切）。
//   D2 水边：岸线带化雪露湿土，长芦苇（剑叶丛），雪里的芦苇挂霜。
//   D3 大片单一区域的低频变化：大片草地深处成片偶尔开小白花；雪原上枯草成片露头（不是均匀撒）。
//   D4 立件脚下小环境：树下雪窝（露出暗地）；石脚化雪 + 高草丛；灯下光斑里多几朵花；雪人脚下一圈雪垫。
//   D5 岛缘框边：没刷过的岛缘一圈，成簇长深青绿高草丛（叶尖挂霜），有断口，像画框。用户刷到哪里哪里让位。
import * as THREE from 'three';
import { C, NV, N, E, RI } from './terrain.js';
import { smooth, fbm2 } from './util.js';

const h1 = (n, s) => { const v = Math.sin(n * 12.9898 + s * 78.233) * 43758.5453; return v - Math.floor(v); };

/** 横竖两遍滑窗均值（与 terrain.js 同法，边缘夹取），只算框 [i0,j0,i1,j1] 内的输出 */
function blur(A, B, T, R, b) {
  const [i0, j0, i1, j1] = b, k = 1 / (2 * R + 1);
  const ja = Math.max(0, j0 - R), jb = Math.min(N, j1 + R);
  for (let j = ja; j <= jb; j++) {
    const o = j * NV; let s = 0;
    for (let d = -R; d <= R; d++) s += A[o + Math.min(N, Math.max(0, i0 + d))];
    for (let i = i0; i <= i1; i++) { T[o + i] = s * k; s += A[o + Math.min(N, i + R + 1)] - A[o + Math.max(0, i - R)]; }
  }
  for (let i = i0; i <= i1; i++) {
    let s = 0;
    for (let d = -R; d <= R; d++) s += T[Math.min(N, Math.max(0, j0 + d)) * NV + i];
    for (let j = j0; j <= j1; j++) { B[j * NV + i] = s * k; s += T[Math.min(N, j + R + 1) * NV + i] - T[Math.max(0, j - R) * NV + i]; }
  }
}
const grow = (b, m) => [Math.max(0, b[0] - m), Math.max(0, b[1] - m), Math.min(N, b[2] + m), Math.min(N, b[3] + m)];
const FULL = [0, 0, N, N];

export const DECO_RULES = { D0: true, D1: true, D2: true, D3: true, D4: true, D5: true };

export class AutoDeco {
  constructor(terrain) {
    this.t = terrain;
    terrain.deco = this;
    const M = NV * NV;
    this.M = M;
    this.enabled = true;
    this.rules = { ...DECO_RULES };
    // 输出（GrowField 读）
    this.snowDisp = new Float32Array(M);   // 显示用雪量（地面 + 草的霜）
    this.frost = new Float32Array(M);      // 草叶挂霜量 0..1
    this.dry = new Uint8Array(M);          // 雪里枯草开
    this.reed = new Uint8Array(M);         // 剑叶丛 / 芦苇开
    this.bloom = new Float32Array(M);      // 追加的小花可见度（0 或 ≥0.13）
    this.size = new Float32Array(M).fill(1); // 草尺寸倍数
    this.hide = new Float32Array(M);       // 立件脚下压草（雪人雪垫）
    // 中间量
    this._cov = new Float32Array(M); this._covB = new Float32Array(M); this._gB = new Float32Array(M); this._gW = new Float32Array(M);
    this._sB = new Float32Array(M); this._tmp = new Float32Array(M);
    // 静态噪声（预先算好）
    this.nLow = new Float32Array(M); this.nMid = new Float32Array(M); this.hash = new Float32Array(M); this.hash2 = new Float32Array(M);
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
      const x = -E + i * C, z = -E + j * C, n = j * NV + i;
      this.nLow[n] = fbm2(x * 0.32 + 21.7, z * 0.32 + 8.3);
      this.nMid[n] = fbm2(x * 0.9 + 3.3, z * 0.9 + 15.1);
      this.hash[n] = h1(i * 0.731 + j * 1.977, 3.1); this.hash2[n] = h1(i * 1.313 + j * 0.417, 7.7);
    }
    this.tv = -1; this.sig = ''; this.version = 0; this.ms = 0;
    // 局部重算：记下地形自上次以来改动的格子范围（包一层 terrain._touch，不改 terrain.js；cliff.js 照常取它自己的 dbox）
    this.box = null;
    const touch = terrain._touch.bind(terrain);
    terrain._touch = (x0, z0, x1, z1) => {
      const c = [Math.floor((x0 + E) / C), Math.floor((z0 + E) / C), Math.ceil((x1 + E) / C), Math.ceil((z1 + E) / C)];
      const b = this.box; this.box = b ? [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])] : c;
      touch(x0, z0, x1, z1);
    };
    this.mesh = new THREE.Group();   // 空组：main.js 把本模块当作散布层之一，排在最前统一 update
  }
  setEnabled(on) { this.enabled = !!on; this.tv = -1; this.t.dirty = true; this.t.recompute(); this.update(0, true); }
  setRule(k, on) { this.rules[k] = !!on; this.update(0, true); }

  /** 场景里的立件（userData.type），返回 [type, x, z] */
  _props() {
    const sc = this.t.ground.parent, out = [];
    if (!sc) return out;
    for (const g of sc.children) if (g.userData && g.userData.type && g.visible !== false && g.scale.x > 0.5 && g.renderOrder !== 9) out.push([g.userData.type, g.position.x, g.position.z]);
    return out;
  }

  update(dt = 0, instant = false) {
    const t = this.t;
    const props = this._props();
    const sig = props.map((p) => p[0] + (p[1] * 20 | 0) + ',' + (p[2] * 20 | 0)).join(';');
    if (t.version === this.tv && sig === this.sig && !instant) return;
    const t0 = performance.now();
    // 只有地形局部变了：重算改动框外扩 1.2 格（模糊半径 + 近水带）；立件变了、开关、settle：整格
    const local = !instant && sig === this.sig && this.box && this.tv >= 0;
    const box = local ? grow(this.box, 12) : FULL;
    this.box = null;
    this.tv = t.version; this.sig = sig;
    this.lastBox = box;                                // [perf] 这次重算的范围（GrowField 的局部重算要它）
    this.compute(props, box);
    this.version++;
    this.ms = performance.now() - t0;
  }

  compute(props, box = FULL) {
    const t = this.t, { grass, snow, water, path, flower } = t.L, M = this.M, R = this.rules;
    const { snowDisp, frost, dry, reed, bloom, size, hide, nLow, nMid, hash, hash2 } = this;
    const md = t.maskTex.image.data;
    if (!this.enabled) {
      for (let n = 0; n < M; n++) { snowDisp[n] = snow[n]; frost[n] = snow[n]; dry[n] = 0; reed[n] = 0; bloom[n] = 0; size[n] = 1; hide[n] = 0; }
      return;
    }
    const cov = this._cov, covB = this._covB, gB = this._gB, gW = this._gW, sB = this._sB, T = this._tmp;
    const b5 = grow(box, 5), b3 = grow(box, 3);
    const each = (b, f) => { for (let j = b[1]; j <= b[3]; j++) for (let i = b[0], n = j * NV + b[0]; i <= b[2]; i++, n++) f(n); };
    each(b5, (n) => { const g = Math.max(grass[n], flower[n]); cov[n] = Math.max(g, water[n], path[n]); gW[n] = g; });   // 雪不算「刷走」薄雪
    blur(cov, covB, T, 2, b3);      // 0.5 格：刷过的范围（软边）
    blur(gW, gB, T, 4, box);        // 0.9 格：草的近邻程度（边缘渐变、草缘外枯草）

    // —— 立件影响场（逐格距离，立件很少，只遍历其包围格） ——
    const fresh = !this._pf;
    const P = this._pf || (this._pf = { tree: new Float32Array(M), stone: new Float32Array(M), lamp: new Float32Array(M), snowman: new Float32Array(M) });
    if (box === FULL || fresh) for (const k in P) P[k].fill(9);
    if (R.D4 && (box === FULL || fresh)) for (const [type, px, pz] of props) {
      const A = P[type]; if (!A) continue;
      const rr = 1.6, i0 = Math.max(0, Math.floor((px - rr + E) / C)), i1 = Math.min(N, Math.ceil((px + rr + E) / C));
      const j0 = Math.max(0, Math.floor((pz - rr + E) / C)), j1 = Math.min(N, Math.ceil((pz + rr + E) / C));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const n = j * NV + i, d = Math.hypot(-E + i * C - px, -E + j * C - pz);
        if (d < A[n]) A[n] = d;
      }
    }

    // —— 第一遍：显示雪量 ——
    each(b3, (n) => {
      const wN = t.wNear[n];
      let s = snow[n];
      if (R.D0) {
        // 未刷处薄雪：按刷过程度软退；低频起伏让薄处略露地
        const blank = 1 - smooth(0.0, 0.75, Math.max(cov[n], covB[n] * 0.9));
        let f = blank * (0.6 + 0.12 * nLow[n]);
        if (R.D2) f *= 1 - smooth(0.06, 0.2, wN);          // 水边化雪露湿土（窄）
        s = Math.max(s, f);
      }
      if (R.D2) s *= 1 - 0.75 * smooth(0.08, 0.22, wN) * (1 - smooth(0.5, 0.9, snow[n]));   // 薄雪靠水化开（厚雪保留）
      if (R.D4) {
        const dt_ = P.tree[n], ds = P.stone[n], dm = P.snowman[n];
        if (dt_ <= 1.05) s *= 0.25 + 0.75 * smooth(0.45, 1.05, dt_ + (nMid[n] - 0.5) * 0.3);   // 树下雪窝
        if (ds < 0.9) s *= smooth(0.45, 0.85, ds + (nMid[n] - 0.5) * 0.2);          // 石脚化雪
        if (dm < 0.95 && gW[n] < 0.3) s = Math.max(s, 0.62 * smooth(0.95, 0.5, dm)); // 雪人雪垫
      }
      snowDisp[n] = s;
    });
    blur(snowDisp, sB, T, 3, box);

    // —— 第二遍：散布修饰 ——
    each(box, (n) => {
      const g = gW[n], sn = snowDisp[n], w = water[n], pa = path[n], sl = t.slope[n], wN = t.wNear[n];
      // D1 草缘：叶尖霜（来自周围显示雪）、边缘渐矮
      frost[n] = R.D1 ? Math.max(snow[n], 0.75 * smooth(0.12, 0.45, sB[n])) : snow[n];
      if (R.D1 && g < 0.3) frost[n] = Math.min(frost[n], 0.45);               // 雪里的芦苇、枯草只挂霜尖，不整丛变白
      size[n] = R.D1 ? 0.55 + 0.45 * smooth(0.25, 0.8, gB[n]) : 1;
      // 雪里枯草：原规则是厚雪上均匀撒；改为成片 + 草缘外一圈
      const snowy = sn > 0.4 && w < 0.1 && pa < 0.3 && sl < 1.6 && g < 0.35;
      let d = 0;
      if (snowy) {
        const ring = R.D1 && gB[n] > 0.06 && gB[n] < 0.5;                        // 草缘外 0.3–0.9 格
        const patch = R.D3 && nMid[n] > 0.58 && hash[n] < 0.55;                  // 雪原成片露头
        const foot = R.D4 && P.tree[n] < 1.3 && P.tree[n] > 0.5 && hash[n] < 0.6; // 树脚
        d = ring && hash[n] < 0.8 || patch || foot ? 1 : 0;
      }
      dry[n] = R.D0 || R.D1 || R.D3 ? d : (snow[n] > 0.55 && w < 0.1 && pa < 0.3 && sl < 1.6 ? 1 : 0);
      // D2 岸边芦苇（剑叶丛）：近水带、不在水里、不在路上
      let rd = 0;
      if (R.D2 && wN > 0.03 && wN < 0.4 && w < 0.08 && pa < 0.3 && sl < 1.4 && hash2[n] < 0.55) rd = 1;
      if (R.D4 && P.stone[n] > 0.3 && P.stone[n] < 0.75 && pa < 0.3 && w < 0.08 && hash2[n] < 0.5) rd = 1;   // 石脚高草
      // D3 大片空雪原：低频成片处偶尔一丛挂霜高草（只在离任何刷过的东西 0.5 格以外）
      if (R.D3 && sn > 0.5 && covB[n] < 0.02 && snow[n] < 0.3 && nLow[n] > 0.64 && hash2[n] < 0.22 && sl < 1.2) rd = 1;
      // D5 岛缘框边
      if (R.D5 && covB[n] < 0.04 && w < 0.05 && sl < 1.2) {
        const rr = t.rad[n], rim = smooth(RI - 1.3, RI - 0.9, rr) * (1 - smooth(RI - 0.4, RI - 0.25, rr));
        // 参考岛缘：深青绿高草丛是「暗、高」的一层；这里成簇、有断口，霜只挂叶尖
        if (rim > 0.5 && nMid[n] > 0.45) { rd = 1; frost[n] = Math.min(frost[n], 0.22); }
      }
      reed[n] = rd;
      // D3 大片草地深处的小白花（成片、稀）；D4 灯下光斑多几朵
      let b = 0;
      if (g > 0.5 && flower[n] < 0.1 && w < 0.05 && pa < 0.2 && snow[n] < 0.3) {
        const deep = smooth(0.85, 0.97, gB[n]);
        if (R.D3 && deep > 0.5 && nLow[n] > 0.6 && hash2[n] < 0.16) b = 0.2;
        if (R.D4 && P.lamp[n] < 1.4 && P.lamp[n] > 0.35 && hash2[n] < 0.3) b = 0.2;
      }
      bloom[n] = b;
      hide[n] = R.D4 && P.snowman[n] < 0.6 && g < 0.3 ? 1 : 0;
    });

    // —— 地面遮罩显示值：雪通道换成显示雪量（草、水、路通道照 L 原样）。terrain.recompute 每次整张按 L 重写，所以这里整张写回 ——
    for (let n = 0; n < M; n++) md[n * 4] = Math.min(1, snowDisp[n]) * 255;
    t.maskTex.needsUpdate = true;
  }
}
