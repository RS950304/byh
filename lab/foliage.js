// 散布层：草丛、花丛、岸石、岩壁石块、沿边石。按地形遮罩逐实例“长出来/缩回去”
import * as THREE from 'three';
import { rng, smooth, clamp, easeOutBack, PAL, GLSL_NOISE, NORMAL_NOFLIP, u3, fbm2 } from './util.js';
const fbmC = (x, z) => fbm2(x * 0.7 + 4.0, z * 0.7 + 2.0);
import { RI, BASE_TOP, C, NV, E, N } from './terrain.js';
import { rockGeo, stoneMaterial } from './stone.js';
import { padsGeo, leafMaterial } from './props.js';
import { SHADE, SHADE_GLSL, SHADE_SHADOW_GLSL, applyRamp, ROW, BLOOM } from './shade.js';

function scatter(spacing, rmax, seed) {
  const r = rng(seed), pts = [];
  const n = Math.ceil((2 * rmax) / spacing);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -rmax + (i + 0.15 + r() * 0.7) * spacing, z = -rmax + (j + 0.15 + r() * 0.7) * spacing;
    if (x * x + z * z < rmax * rmax) pts.push([x, z, r(), r(), r(), r()]);
  }
  return pts;
}

// —— 生长场：每格一份（高度、尺寸系数、雪）+ 每个可见度档位「开/关的时刻」，着色器按丛根采样算生长 ——
// CPU 只在地形变化时逐格（145²）算一次，不再逐实例遍历；生长、缩回动画全在顶点着色器里。
// 时间纹理：值 > 0 = 从该时刻起「开」；< 0 = 从 −值 时刻起「关」。±1 = 很久以前（瞬时）。
const GRASS_LV = [0.12, 0.27, 0.42];
const FLOWER_LV = [0.12, 0.3, 0.5];
export class GrowField {
  constructor(terrain) {
    this.t = terrain;
    const M = NV * NV;
    this.M = M;
    this.f = new Uint16Array(M * 4);              // 半浮点：R 高度 G 草尺寸系数 B 雪量 A 花尺寸
    this.t0 = new Float32Array(M * 4).fill(-1);   // 草三档 + 雪里枯草
    this.t1 = new Float32Array(M * 4).fill(-1);   // 花三档 + 剑叶丛
    const mk = (data, type, filt) => {
      const tx = new THREE.DataTexture(data, NV, NV, THREE.RGBAFormat, type);
      tx.magFilter = tx.minFilter = filt; tx.generateMipmaps = false; tx.needsUpdate = true; return tx;
    };
    this.fieldTex = mk(this.f, THREE.HalfFloatType, THREE.LinearFilter);
    this.time0Tex = mk(this.t0, THREE.FloatType, THREE.NearestFilter);
    this.time1Tex = mk(this.t1, THREE.FloatType, THREE.NearestFilter);
    this.uniforms = {
      uField: { value: this.fieldTex }, uTime0: { value: this.time0Tex }, uTime1: { value: this.time1Tex },
      uNow: { value: 10 }, uTime: terrain.uTime,
      uBrush: { value: new THREE.Vector4(0, 0, 0, 0) },      // 笔刷推开草：x z 半径 强度
      uFreshK: { value: 0 },                                  // [edit·b3] 新长出来的头 1.5 秒暖色提亮（v2 的 fx/touch.js 打开；lab 页面默认 0 = 不变）
    };
    this.ver = -1;
    // [perf] 局部重算：记下地形自上次以来改动的格子范围（同 autodeco.js 的做法：包一层 terrain._touch）
    this.box = null; this._dv = -1; this._dPrev = null;
    const touch = terrain._touch.bind(terrain);
    terrain._touch = (x0, z0, x1, z1) => {
      const c = [Math.floor((x0 + E) / C), Math.floor((z0 + E) / C), Math.ceil((x1 + E) / C), Math.ceil((z1 + E) / C)];
      const b = this.box; this.box = b ? [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])] : c;
      touch(x0, z0, x1, z1);
    };
  }
  now() { return this.t.time + 10; }
  /** 每帧调用；地形没变只更新时钟 */
  update(instant = false) {
    const t = this.t;
    this.uniforms.uNow.value = this.now();
    // 自动修饰（autodeco.js）是显示层：只改长什么、多高、挂不挂霜，不改 L
    const D = t.deco && t.deco.enabled ? t.deco : null;
    const ver = t.version * 4096 + (D ? D.version % 4096 : 4095);
    if (ver === this.ver && !instant) return;
    this.ver = ver;
    const { grass, snow, water, path, flower } = t.L, slope = t.slope, H = THREE.DataUtils.toHalfFloat;
    const now = this.now(), f = this.f, t0 = this.t0, t1 = this.t1;
    const set = (arr, k, on) => {
      const v = arr[k];
      if (on && v <= 0) arr[k] = instant ? 1 : now;
      else if (!on && v > 0) arr[k] = instant ? -1 : -now;
      else if (instant) arr[k] = on ? 1 : -1;
    };
    // [perf] 只有地形局部变了（没有台地升降、不是 instant）且修饰层最多重算过一次：只重算「改动框外扩 8 格 ∪ 修饰层这次算的范围」。
    //   每格的结果只取决于本格的输入（L、坡度、近水 = 水模糊 5 格、近陡坎 = 坡度模糊 3 格、修饰层），框外的输入没变，重算也是原值；
    //   GrowField.local = false 回到整格；GrowField.verify = true 时局部算完再整格算一遍核对（自测用，应为 0 处不同）。
    const tb = this.box; this.box = null;
    const dSame = D === this._dPrev, dv = D ? D.version : -1, dStep = dv - this._dv;
    this._dPrev = D; this._dv = dv;
    let R = null;
    if (GrowField.local && !instant && tb && !t.lvBusy && dSame && (dStep === 0 || (dStep === 1 && D.lastBox))) {
      R = [Math.max(0, tb[0] - 8), Math.max(0, tb[1] - 8), Math.min(N, tb[2] + 8), Math.min(N, tb[3] + 8)];
      if (dStep === 1) { const b = D.lastBox; R = [Math.max(0, Math.min(R[0], b[0])), Math.max(0, Math.min(R[1], b[1])), Math.min(N, Math.max(R[2], b[2])), Math.min(N, Math.max(R[3], b[3]))]; }
    }
    const cell = (n) => {
      const sn = snow[n], w = water[n], pa = path[n], sl = slope[n];
      const block = (1 - smooth(0.05, 0.28, w)) * (1 - smooth(0.25, 0.5, pa)) * (1 - smooth(1.5, 2.4, sl));
      const vis = grass[n] * (1 - smooth(0.5, 0.75, sn)) * block * (D ? 1 - D.hide[n] : 1);
      let fv = flower[n] * (1 - smooth(0.3, 0.55, sn)) * (1 - smooth(0.05, 0.25, w)) * (1 - smooth(0.25, 0.5, pa)) * (1 - smooth(1.2, 2.0, sl));
      const deco = D ? D.bloom[n] : 0;
      if (deco > fv) fv = deco;
      // 剑叶丛：草的边缘带、陡坎脚、岸边；修饰层另加岸边芦苇、石脚高草
      const edge = vis > 0.3 ? Math.max(smooth(0.25, 0.9, t.cliffNear[n]), smooth(0.02, 0.2, t.wNear[n]) * (1 - smooth(0.3, 0.6, t.wNear[n])), 0.75 * (1 - smooth(0.6, 0.95, vis))) : 0;
      // 雪里枯草：无修饰层时厚雪上稀疏露头；有修饰层时成片 + 草缘一圈（autodeco D1/D3）
      const dry = D ? D.dry[n] > 0 : sn > 0.55 && w < 0.1 && pa < 0.3 && sl < 1.6;
      const fr = D ? D.frost[n] : sn;
      const o = n * 4;
      f[o] = H(t.disp[n]);
      f[o + 1] = H((1 - 0.6 * flower[n]) * (1 - 0.65 * smooth(0.0, 0.25, t.wNear[n])) * (1 - 0.5 * smooth(0.1, 0.5, pa)) * (1 - 0.6 * smooth(0.4, 1.4, t.cliffNear[n])) * (0.6 + 0.45 * smooth(0.1, 0.9, vis)) * (1 - 0.45 * smooth(0.1, 0.6, sn)) * (D ? D.size[n] : 1));
      f[o + 2] = H(fr);
      f[o + 3] = H(deco > 0 && flower[n] < 0.1 ? 0.62 : 0.75 + 0.35 * smooth(0.2, 0.9, fv));
      for (let k = 0; k < 3; k++) { set(t0, o + k, vis > GRASS_LV[k]); set(t1, o + k, fv > FLOWER_LV[k]); }
      set(t0, o + 3, dry);
      set(t1, o + 3, edge > 0.5 || (D ? D.reed[n] > 0 : false));
    };
    if (R) {
      for (let j = R[1]; j <= R[3]; j++) for (let i = R[0], n = j * NV + i; i <= R[2]; i++, n++) cell(n);
      if (GrowField.verify) {
        const a = f.slice(), b0 = t0.slice(), b1 = t1.slice(); let bad = 0;
        for (let n = 0; n < this.M; n++) cell(n);
        for (let k = 0; k < f.length; k++) if (a[k] !== f[k] || b0[k] !== t0[k] || b1[k] !== t1[k]) bad++;
        const V = GrowField.verifyStats; V.checks++; V.bad += bad; if (bad) V.last = { bad, R, tb };
      }
      GrowField.stats.local++;
    } else { for (let n = 0; n < this.M; n++) cell(n); GrowField.stats.full++; }
    this.fieldTex.needsUpdate = true; this.time0Tex.needsUpdate = true; this.time1Tex.needsUpdate = true;
    this.stamp = (this.stamp || 0) + 1;            // 时间表改写计数（Grass 的剔除按它重排）
  }
}
GrowField.local = true;                            // [perf] 局部重算开关（?perf=off / ?perf=-brush 时壳把它关掉）
GrowField.verify = false;
GrowField.verifyStats = { checks: 0, bad: 0, last: null };
GrowField.stats = { local: 0, full: 0 };

// 顶点着色器公共：取场、算生长（easeOutBack 回弹，参考片约 0.35 秒长成）
const GROW_GLSL = /* glsl */ `
  uniform sampler2D uField, uTime0, uTime1; uniform float uNow, uTime, uFreshK; uniform vec4 uBrush;
  // [edit·b3] 刚长出来（时间戳是真时刻、不是「很久以前」的 ±1）的头 1.5 秒：0..1
  float freshAt(float ts){ return ts > 2.0 ? uFreshK * (1.0 - smoothstep(0.2, 1.5, uNow - ts)) : 0.0; }
  vec2 fieldUV(vec2 p){ return (p + ${E.toFixed(2)}) / ${(C * NV).toFixed(5)} + ${(0.5 / NV).toFixed(6)}; }
  float growAt(float ts, float delay, float dur){
    if (ts > 0.0) {
      float u = clamp((uNow - ts - delay) / dur, 0.0, 1.0);
      float v = u - 1.0; return u <= 0.0 ? 0.0 : 1.0 + 2.9 * v * v * v + 1.9 * v * v;
    }
    float d = clamp((uNow + ts - delay * 0.4) / 0.22, 0.0, 1.0);
    return (1.0 - d) * (1.0 - d);
  }
  float pick3(vec4 T, float lv){ lv = floor(lv); return lv < 0.5 ? T.x : lv < 1.5 ? T.y : T.z; }
`;

const INST_VERT = /* glsl */ `
  attribute vec4 aPos;   // x y z 偏航
  attribute vec4 aGrow;  // 生长 / 类型或霜 / 尺寸 / 随机
  uniform float uTime;
`;

class Scatter {
  constructor(terrain, pts) {
    this.t = terrain; this.pts = pts;
    const n = pts.length;
    this.n = n;
    this.p = new Float32Array(n);          // 生长进度（可为负 = 延迟）
    this.delay = new Float32Array(n);
    for (let k = 0; k < n; k++) { this.delay[k] = pts[k][3] * 0.22; this.p[k] = -this.delay[k]; }
    this.near = new Int32Array(n);
    for (let k = 0; k < n; k++) this.near[k] = terrain.nearest(pts[k][0], pts[k][1]);
    this.ver = -1; this.anim = true;
  }
  step(k, target, dt, grow, shrink, instant) {
    let p = this.p[k];
    if (target > 0) {
      if (instant) p = 1; else if (p < 1) { p = Math.min(1, p + dt / grow); this.anim = true; }
    } else if (p > -this.delay[k]) {
      if (instant) p = -this.delay[k]; else { p = p > 0 ? Math.max(0, p - dt / shrink) : -this.delay[k]; this.anim = true; }
    }
    this.p[k] = p;
    return p <= 0 ? 0 : easeOutBack(p);
  }
}

// —— 叶片丛几何：B 片渐尖叶从一点扇开，每片 S 段（段点偏向叶尖，穗子的纺锤在 0.62–1.0） ——
function bladeTuftGeo(B, TS) {
  const pos = [], nor = [], at = [], abl = [], idx = [];
  const r = rng(5);
  for (let b = 0; b < B; b++) {
    // 叶向：均匀绕一圈 + 抖动；长度、外展、随机
    const ang = (b / B) * Math.PI * 2 + (r() - 0.5) * 0.9;
    const len = 0.55 + 0.45 * Math.pow(r(), 0.7);
    const spread = 0.25 + r() * 0.5;
    const rb = r();
    const base = pos.length / 3;
    for (let s = 0; s < TS.length; s++) {
      const t = TS[s];
      for (const side of [-1, 1]) { pos.push(side, t, b / B); nor.push(0, 1, 0); at.push(t); abl.push(ang, len, spread, rb); }
      if (s < TS.length - 1) { const a = base + s * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(at, 1));
  g.setAttribute('aBlade', new THREE.Float32BufferAttribute(abl, 4));
  g.setIndex(idx);
  return g;
}

// 品种：0 细草 1 高剑叶丛 2 霜穗（3 根穗杆 + 矮叶）3 雪里枯草
export const GRASS_KIND = { FINE: 0, SWORD: 1, SPIKE: 2, DRY: 3 };

/**
 * 草的尺度档（第八轮 R5「草太大、不够精美」；美术评审 round8 art.md「草」一节）。
 *   old：第八轮之前的原样（只为对比；?ff=grassOld）
 *   A  ：评审定的值 —— 细草 ×0.6、剑叶丛 ×0.5、枯草 ×0.8；细草加密约 1.4 倍、14 片；叶宽 h×0.13；岛内剑叶丛减半（默认）
 *   B  ：再细再密一档 —— 细草 ×0.5、剑叶 ×0.42、枯草 ×0.75；加密约 2 倍；叶宽 h×0.12（?ff=grassB）
 * 尺寸系数在建实例时乘进 aTuft.y；叶宽、片数、灯下封顶、枯草霜尖都走 uniform，档位不进着色器源码（程序缓存键不变）。
 *   fine/sword/dry 高度倍数；sp 细草散布间距（÷√density）；blades 每丛叶片（桌面）；fineW 细草叶宽 = h × fineW；
 *   swordW 剑叶宽 = x + y × 随机；minW 世界叶宽下限；swordKeep 岛内剑叶丛候选保留比例；dryJit 枯草高度错落下限（1 = 不错落）；
 *   refine 1 = 灯下封顶 + 枯草只挂叶尖霜（0 = 原样）
 */
export const GRASS_TIERS = {
  old: { fine: 1, sword: 1, dry: 1, sp: 0.1, blades: 12, fineW: 0.17, swordW: [0.10, 0.03], minW: 0.026, swordKeep: 0.6, dryJit: 1, refine: 0, minPx: 0 },
  A: { fine: 0.6, sword: 0.5, dry: 0.8, sp: 0.085, blades: 14, fineW: 0.13, swordW: [0.055, 0.02], minW: 0.016, swordKeep: 0.3, dryJit: 0.6, refine: 1, minPx: 1 },
  B: { fine: 0.5, sword: 0.42, dry: 0.75, sp: 0.07, blades: 14, fineW: 0.12, swordW: [0.045, 0.016], minW: 0.013, swordKeep: 0.3, dryJit: 0.6, refine: 1, minPx: 1 },
};

/**
 * 草：四个品种一个着色器、一次绘制。实例数据建好就不再改（位置、品种、档位、倒向），
 * 有无、高矮、生长全由顶点着色器按丛根采样 GrowField。
 * 剔除：每次 GrowField 改写时间表（或有丛缩回完毕）时，在 CPU 上把「开着 / 正在长 / 正在缩」的丛紧排到实例缓冲前面，
 * instanceCount 只画这些（没刷草的格子不再提交顶点）。判定与着色器同一套：最近格取样、同一个通道。
 * 抗锯齿：叶片多数比一个像素窄（叶尖收成 0），4× MSAA 下会断成虚线 / 闪。顶点里按「一个像素在该深度的世界宽」把叶宽
 * 撑到至少 1 像素，窄掉的比例写进 alpha，走 alphaToCoverage（多重采样目标上按覆盖率出样本；没有多重采样时等于不透明 1 像素线）。
 * opts.blades 每丛叶片（桌面按档位，原 12）；opts.widthMul 叶宽倍数（手机 1.6）；opts.tier 'A' | 'B' | 'old'（默认 A）
 */
export class Grass {
  constructor(terrain, field, density = 1, opts = {}) {
    this.t = terrain; this.field = field;
    const tierName = GRASS_TIERS[opts.tier] ? opts.tier : 'A', TI = GRASS_TIERS[tierName];
    this.tierName = tierName; this.tier = TI;
    const B = opts.blades ?? TI.blades;
    const TS = opts.segments === 2 ? [0, 0.62, 0.84, 1] : [0, 0.35, 0.62, 0.84, 1];
    const geo = bladeTuftGeo(B, TS);
    const r = rng(opts.seed ?? 21);
    const R = [], T = [];
    const dirField = (x, z) => (fbm2(x * 0.16 + 11.0, z * 0.16 + 3.0) - 0.5) * 5.0 + 0.55;   // 低频倒向场（整片朝右上）
    const clumpD = (x, z) => fbm2(x * 0.62 + 4.0, z * 0.62 + 2.0);
    const push = (x, z, kind, H, lv, leanRand = 0.3) => {
      const lean = r() < 1 - leanRand ? dirField(x, z) + (r() - 0.5) * 0.5 : r() * 6.2832;
      R.push(x, z, lean, r()); T.push(kind, H, lv, r());
    };
    // 细草（主体）：成团分布，团心高、团缘矮，团间留缝
    const sp = TI.sp / Math.sqrt(density);
    const jit = 0.05 * TI.sp / 0.1;                                       // 丛根抖动跟着间距缩
    for (const q of scatter(sp, RI - 0.05, opts.seed ?? 21)) {
      const D = clumpD(q[0], q[1]);
      if (q[3] > smooth(0.18, 0.42, D) * 0.72 + 0.3) continue;           // 团间暗缝
      const spike = fbm2(q[0] * 0.45 + 30, q[1] * 0.45 + 7) > 0.7 && q[4] < 0.07;
      const H = (0.24 + 0.46 * Math.pow(smooth(0.2, 0.85, D), 1.4)) * (0.72 + q[5] * 0.5) * TI.fine;
      push(q[0] + (q[2] - 0.5) * jit, q[1] + (q[5] - 0.5) * jit, spike ? 2 : 0, H, Math.floor(q[2] * 3 * 0.999) + clamp(D, 0, 1) * 0.99);
    }
    // 高剑叶丛：稀疏候选点，每丛 3 个实例叠成 30+ 片（A/B 档岛内只留一半：评审「海胆」的主要来源）
    for (const q of scatter(0.62 / Math.sqrt(Math.max(0.5, density)), RI - 0.15, 87)) {
      if (q[5] > TI.swordKeep) continue;
      const H = (0.8 + q[4] * 0.5) * TI.sword;
      for (let k = 0; k < 3; k++) push(q[0] + (r() - 0.5) * 0.05, q[1] + (r() - 0.5) * 0.05, 1, H * (0.75 + 0.25 * r()), 0.4, 0.5);
    }
    // 岛缘一圈加密的剑叶丛候选（自动修饰 D5 框边、以及刷到岛缘的草缘）：成簇时连成一片暗而高的边
    for (const q of scatter(0.34 / Math.sqrt(Math.max(0.5, density)), RI - 0.3, 97)) {
      if (Math.hypot(q[0], q[1]) < RI - 1.3 || q[5] > 0.7) continue;
      const H = (0.7 + q[4] * 0.5) * TI.sword;
      for (let k = 0; k < 2; k++) push(q[0] + (r() - 0.5) * 0.06, q[1] + (r() - 0.5) * 0.06, 1, H * (0.75 + 0.25 * r()), 0.4, 0.5);
    }
    // 雪里枯草（A/B：高度 ×0.6–1.0 错落，雪缘不再是一排等高的梳齿）
    for (const q of scatter(0.36 / Math.sqrt(density), RI - 0.1, 93)) if (q[2] < 0.6) push(q[0], q[1], 3, (0.16 + q[4] * 0.22) * TI.dry * (TI.dryJit + (1 - TI.dryJit) * q[5]), 0.5, 0.6);
    this.n = R.length / 4;
    // 实例缓冲：this.R / this.T 是全集；aRoot / aTuft 每次剔除时把在画的丛紧排到前面（_cull）
    this.R = new Float32Array(R); this.T = new Float32Array(T);
    const aRoot = new THREE.InstancedBufferAttribute(new Float32Array(R), 4), aTuft = new THREE.InstancedBufferAttribute(new Float32Array(T), 4);
    aRoot.setUsage(THREE.DynamicDrawUsage); aTuft.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aRoot', aRoot);
    geo.setAttribute('aTuft', aTuft);
    geo.instanceCount = this.n;
    this.count = this.n;
    // 每丛取哪张时间表的哪个通道、落在哪一格（与着色器 fieldUV + 最近取样一致；落在格界 ±1e-3 内的两格都看）
    this.chan = new Uint8Array(this.n);           // 0–3 = uTime0 的 xyzw，4–7 = uTime1 的 xyzw
    this.cellA = new Int32Array(this.n); this.cellB = new Int32Array(this.n);
    const cellOf = (x, z, ex, ez) => {
      const u = (x + E) / C + 0.5 + ex, v = (z + E) / C + 0.5 + ez;
      const i = clamp(Math.floor(u), 0, NV - 1), j = clamp(Math.floor(v), 0, NV - 1);
      return j * NV + i;
    };
    for (let k = 0; k < this.n; k++) {
      const kind = Math.round(this.T[k * 4]);
      this.chan[k] = kind === 1 ? 7 : kind === 3 ? 3 : Math.min(2, Math.floor(this.T[k * 4 + 2]));
      const x = this.R[k * 4], z = this.R[k * 4 + 1];
      this.cellA[k] = cellOf(x, z, -1e-3, -1e-3); this.cellB[k] = cellOf(x, z, 1e-3, 1e-3);
    }
    this.live = this.n; this.cullStamp = -1; this.cullUntil = Infinity;
    this.cull = opts.cull !== false;

    const U = {
      ...field.uniforms, uWidthMul: { value: opts.widthMul ?? 1 }, uWindAmp: { value: 0.065 },
      uFineW: { value: TI.fineW }, uSwordW: { value: new THREE.Vector2(...TI.swordW) }, uMinW: { value: TI.minW },
      uNBFine: { value: B >= 12 ? B - 2 : B },     // 细草每丛 nB..nB+2 片（手机少片时全画）
      uRefine: { value: TI.refine },
      uViewH: { value: 1080 }, uMinPx: { value: TI.minPx },
    };
    this.uniforms = U;
    const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    mat.alphaToCoverage = true;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, SHADE.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          ${SHADE_GLSL}
          ${GROW_GLSL}
          uniform float uWidthMul, uWindAmp, uFineW, uMinW, uNBFine, uRefine, uViewH, uMinPx; uniform vec2 uSwordW;
          attribute float aT; attribute vec4 aBlade; attribute vec4 aRoot; attribute vec4 aTuft;
          varying vec3 vC; varying vec3 vCs; varying vec4 vRootSC; varying float vA;`)
        .replace('#include <begin_vertex>', /* glsl */ `
          vec2 root = aRoot.xy;
          vec2 fuv = fieldUV(root);
          vec4 F = texture2D(uField, fuv);
          vec4 T0 = texture2D(uTime0, fuv), T1 = texture2D(uTime1, fuv);
          float kind = aTuft.x, bi = position.z * ${B.toFixed(1)};
          float t = aT;
          bool spikeStem = kind > 1.5 && kind < 2.5 && bi < 2.5;
          // 有无与生长（每片叶错开一点，像展开）
          float ts = kind < 0.5 || (kind > 1.5 && kind < 2.5) ? pick3(T0, aTuft.z) : kind < 1.5 ? T1.w : T0.w;
          float g = growAt(ts, aRoot.w * 0.2 + aBlade.w * 0.1, 0.36);
          float nB = kind < 0.5 ? uNBFine + floor(aTuft.w * 3.0) : kind < 2.5 ? ${B.toFixed(1)} : 6.0;
          if (bi >= nB) g = 0.0;
          // 尺寸（档位的高度倍数已乘进 aTuft.y；叶宽系数走 uniform）
          float H = aTuft.y * (kind < 0.5 || (kind > 1.5 && kind < 2.5) ? F.g : kind < 1.5 ? 0.7 + 0.3 * F.g : 1.0);
          float h = H * aBlade.y * (spikeStem ? 1.65 : 1.0);
          float w = kind < 0.5 ? h * uFineW : kind < 1.5 ? uSwordW.x + uSwordW.y * aBlade.w : kind < 2.5 ? h * 0.14 : mix(0.032, 0.026, uRefine);
          w = max(w, uMinW) * uWidthMul;
          float wt = w * pow(1.0 - t, 0.85);
          if (spikeStem) wt = (t <= 0.63 ? 0.018 : t <= 0.85 ? mix(0.018, 0.055, (t - 0.62) / 0.22) : mix(0.055, 0.0, (t - 0.84) / 0.16)) * uWidthMul * mix(1.0, 0.75, uRefine);
          h *= g; wt *= clamp(g * 2.5, 0.0, 1.0);
          // 形：外展 + 整丛倒向（倒向场 70%），叶尖下垂
          vec2 dOut = vec2(cos(aBlade.x), sin(aBlade.x));
          vec2 dLean = vec2(cos(aRoot.z), sin(aRoot.z));
          float spread = spikeStem ? 0.08 : aBlade.z * (kind > 0.5 && kind < 1.5 ? 0.75 : 1.0);
          float leanA = kind > 2.5 ? 0.5 : spikeStem ? 0.1 : 0.32;
          vec2 bend = dOut * spread + dLean * leanA;
          vec2 off = dOut * 0.018 + bend * h * t * t;
          float y = h * (t - 0.3 * length(bend) * t * t);
          // 风：叶尖摆幅约叶高 6%；笔刷经过时把叶子推开
          float wv = sin(uTime * 1.25 + root.x * 0.8 + root.y * 0.55) * 0.6 + sin(uTime * 2.3 + root.x * 2.1 - root.y * 1.7 + aBlade.w * 6.0) * 0.4;
          off += normalize(vec2(0.85, 0.5)) * wv * t * t * h * uWindAmp;
          vec2 bd = root - uBrush.xy; float bl = length(bd);
          float push = uBrush.w * smoothstep(uBrush.z * 1.1, uBrush.z * 0.3, bl);
          off += (bl > 1e-3 ? bd / bl : vec2(0.0)) * push * 0.45 * h * t * t;
          y -= push * 0.2 * h * t * t;
          vec2 bn = normalize(bend + vec2(1e-4, 0.0));
          vec2 side = vec2(-bn.y, bn.x);
          float tw = (aBlade.w - 0.5) * 0.9; side = vec2(side.x * cos(tw) - side.y * sin(tw), side.x * sin(tw) + side.y * cos(tw));
          vec3 ctr = vec3(root.x + off.x, F.r - 0.015 + y, root.y + off.y);
          // 抗锯齿（细线法）：叶宽不足 uMinPx 像素时撑到 uMinPx 像素，alpha = 原宽 / 撑后宽（alphaToCoverage 出覆盖率）；叶尖宽 0 → alpha 0
          vA = 1.0;
          if (h > 0.0 && uMinPx > 0.0) {
            float vz = max(-(modelViewMatrix * vec4(ctr, 1.0)).z, 1e-3);
            float wpx = uMinPx * 2.0 * vz / (projectionMatrix[1][1] * uViewH);
            vA = clamp(wt / wpx, 0.0, 1.0);
            if (wt > 0.0) wt = max(wt, wpx);
          }
          vec3 transformed = ctr + vec3(side.x, 0.0, side.y) * position.x * wt * 0.5;
          // 颜色：光量在丛根取（整团共享），再加品种、每丛、每片、叶根暗叶尖亮
          vec3 rootW = vec3(root.x, F.r, root.y);
          // 远处收掉逐片变化（只留团块），压高频
          float far = smoothstep(9.0, 22.0, length(cameraPosition - rootW));
          float L = uAmb + shadeMoon(vec3(0.0, 1.0, 0.0), 1.0) + shadePools(rootW) + shadePatch(root) + (fract(aTuft.z) - 0.5) * 0.36
                  + (1.0 - 0.65 * far) * ((aTuft.w - 0.5) * 0.08 + (aBlade.w - 0.5) * 0.10 + 0.20 * t - 0.12 * (1.0 - t) * (1.0 - t)) + far * 0.04;
          float fr = smoothstep(0.15, 0.75, F.b);
          float row = ROW_GRASS, Lr = L;
          if (kind > 0.5 && kind < 1.5) { row = ROW_PINE; Lr = L + 0.02; }
          else if (spikeStem) { row = ROW_DRY; Lr = L - 0.08 + 0.14 * smoothstep(0.6, 0.75, t); }
          else if (kind > 2.5) { row = ROW_DRY; Lr = L - 0.05; fr = max(fr, 0.6); }
          // A/B：灯下封顶 —— 草、剑叶色阶顶端是麦秆黄 / 柠檬黄绿，只有灯池到得了；丛身压回绿，叶尖还能亮一点
          if (uRefine > 0.5 && row < 1.5) { float cap = mix(0.65, 0.82, t * t); Lr = Lr > cap ? cap + (Lr - cap) * 0.35 : Lr; }
          vec3 c = shadeRamp(row, Lr), cs = shadeRamp(row, Lr - uShadowDrop);
          float fm = fr * smoothstep(0.1, 0.8, t + fr * 0.5);
          if (uRefine > 0.5 && kind > 2.5) fm = fr * smoothstep(0.62, 0.86, t);   // 枯草只挂叶尖约 30% 的霜
          c = mix(c, shadeRamp(ROW_SNOW, Lr + 0.18), fm); cs = mix(cs, shadeRamp(ROW_SNOW, Lr + 0.18 - uShadowDrop), fm);
          { float fz = freshAt(ts); c = mix(c, c * vec3(1.4, 1.26, 0.86) + vec3(0.08, 0.06, 0.0), fz); cs = mix(cs, cs * vec3(1.4, 1.26, 0.86) + vec3(0.08, 0.06, 0.0), fz); }   // [edit·b3] 新长的亮一下
          vC = c; vCs = cs;
          vRootSC = vec4(0.0);
          #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
            vRootSC = directionalShadowMatrix[0] * vec4(rootW + vec3(0.0, 0.12, 0.0), 1.0);
          #endif
        `);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vC; varying vec3 vCs; varying vec4 vRootSC; varying float vA;')
        .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${SHADE_SHADOW_GLSL}`)
        .replace('#include <opaque_fragment>', `outgoingLight = mix(vCs, vC, shadeShadowAt(vRootSC));\ndiffuseColor.a = vA;\n#include <opaque_fragment>`);
    };
    // 进着色器源码的只有 B、TS（片数、段数）；档位全在 uniform 里。v2 = 第八轮细线抗锯齿 + alphaToCoverage 版
    mat.customProgramCacheKey = () => 'bladegrass2_' + B + '_' + TS.length;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.userData.grass = this;
    // 一个像素在当前渲染目标里的高（多重采样 rt / 截图 / 手机像素比都按实际视口）
    const vp = new THREE.Vector4();
    this.mesh.onBeforeRender = (renderer) => { renderer.getCurrentViewport(vp); if (vp.w > 0) U.uViewH.value = vp.w; };
  }
  update(dt, instant = false) {
    this.field.update(instant);
    if (!this.cull) return;
    const f = this.field;
    if (f.stamp !== this.cullStamp || f.now() >= this.cullUntil) this._cull();
  }
  /** 把「开着 / 正在长 / 缩回还没完」的丛紧排到实例缓冲前面；缩回最早结束的时刻记下来，到点再排一次 */
  _cull() {
    const f = this.field, now = f.now(), t0 = f.t0, t1 = f.t1;
    const SHRINK = 0.4;                            // 着色器缩回：0.22 + 0.4 × 延迟（≤0.3）秒，留余量
    const R = this.R, T = this.T, aR = this.mesh.geometry.attributes.aRoot, aT = this.mesh.geometry.attributes.aTuft;
    const dR = aR.array, dT = aT.array;
    let m = 0, until = Infinity;
    const alive = (n, ch) => {
      const v = ch < 4 ? t0[n * 4 + ch] : t1[n * 4 + ch - 4];
      if (v > 0) return Infinity;
      if (v === -1) return 0;
      const end = -v + SHRINK;
      return end > now ? end : 0;
    };
    for (let k = 0; k < this.n; k++) {
      const ch = this.chan[k], a = this.cellA[k], b = this.cellB[k];
      let e = alive(a, ch);
      if (b !== a) e = Math.max(e, alive(b, ch));
      if (e === 0) continue;
      if (e !== Infinity && e < until) until = e;
      const s = k * 4, d = m * 4;
      dR[d] = R[s]; dR[d + 1] = R[s + 1]; dR[d + 2] = R[s + 2]; dR[d + 3] = R[s + 3];
      dT[d] = T[s]; dT[d + 1] = T[s + 1]; dT[d + 2] = T[s + 2]; dT[d + 3] = T[s + 3];
      m++;
    }
    this.live = m; this.cullStamp = f.stamp; this.cullUntil = until;
    this.mesh.geometry.instanceCount = m;
    for (const a of [aR, aT]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(4, m * 4)); a.needsUpdate = true; }
  }
}

// —— 花丛几何：6 张宽叶卡 + 主花 3 + 花苞 3 + 碎花 5（实例里按随机数显示 1–3 主花、0–2 苞、2–5 碎花） ——
// aHead.x 类别：0 叶 1 主花 2 花苞 3 碎花；aHead.y 该类里的序号
function clumpGeo(seed) {
  const r = rng(seed);
  const pos = [], nor = [], uv = [], head = [], idx = [];
  const quad = (c, ax, ay, kind, k, up) => {
    const b = pos.length / 3;
    const v = [[-1, 0], [1, 0], [1, 1], [-1, 1]], uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let q = 0; q < 4; q++) {
      const [s, t] = v[q];
      pos.push(c.x + ax.x * s + ay.x * t, c.y + ax.y * s + ay.y * t, c.z + ax.z * s + ay.z * t);
      nor.push(up.x, up.y, up.z); uv.push(uvs[q][0], uvs[q][1]); head.push(kind, k);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  const UP = new THREE.Vector3(0, 1, 0);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + r() * 0.5, L = 0.2 + r() * 0.07, tilt = 0.45 + r() * 0.35;
    const dir = new THREE.Vector3(Math.cos(a) * Math.cos(tilt), Math.sin(tilt), Math.sin(a) * Math.cos(tilt));
    const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(L * 0.5);
    const c = new THREE.Vector3(Math.cos(a) * 0.02, 0.01, Math.sin(a) * 0.02).addScaledVector(dir, -L * 0.12);
    quad(c, side, dir.clone().multiplyScalar(L), 0, k, new THREE.Vector3(dir.x * 0.4, 1, dir.z * 0.4).normalize());
  }
  const heads = (kind, n, rr0, rr1, y0, y1, s0, s1, tilt0) => {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + r() * 1.2, rr = rr0 + r() * (rr1 - rr0), y = y0 + r() * (y1 - y0), s = s0 + r() * (s1 - s0);
      const c = new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr);
      const tilt = tilt0 + r() * 0.4, yaw = r() * Math.PI * 2;
      const nrm = new THREE.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt));
      const ax = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw)); ax.addScaledVector(nrm, -ax.dot(nrm)).normalize();
      const ay = new THREE.Vector3().crossVectors(nrm, ax).normalize();
      quad(c.clone().addScaledVector(ay, -s), ax.multiplyScalar(s), ay.multiplyScalar(2 * s), kind, k, UP);
    }
  };
  heads(1, 3, 0.0, 0.09, 0.15, 0.22, 0.06, 0.08, 0.15);   // 主花：高、大、朝上
  heads(2, 3, 0.05, 0.13, 0.11, 0.18, 0.028, 0.036, 0.4);  // 花苞
  heads(3, 5, 0.08, 0.2, 0.05, 0.11, 0.022, 0.032, 0.3);   // 碎花：低、小、外圈
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aHead', new THREE.Float32BufferAttribute(head, 2));
  g.setIndex(idx);
  return g;
}

/** 花丛：朱红集中在少数几片（低频场），其余白花；颜色走色阶（贴图只给明度和形状） */
export class Flowers {
  constructor(terrain, field, atlas, density = 1) {
    this.t = terrain; this.field = field;
    const geo = clumpGeo(9);
    const R = [], F = [];
    for (const q of scatter(0.2 / Math.sqrt(density), RI - 0.1, 33)) {
      const red = fbm2(q[0] * 0.33 + 17.0, q[1] * 0.33 + 5.0) > 0.68 ? 1 : 0;
      R.push(q[0] + (q[2] - 0.5) * 0.08, q[1] + (q[3] - 0.5) * 0.08, q[2] * 6.2832, q[3]);
      F.push(red, 1.25 + q[4] * 0.55, Math.floor(q[5] * 3 * 0.999), q[4]);
    }
    this.n = R.length / 4; this.count = this.n;
    geo.setAttribute('aRoot', new THREE.InstancedBufferAttribute(new Float32Array(R), 4));
    geo.setAttribute('aFl', new THREE.InstancedBufferAttribute(new Float32Array(F), 4));
    geo.instanceCount = this.n;
    const mat = new THREE.MeshLambertMaterial({ map: atlas, alphaTest: 0.45, side: THREE.DoubleSide });
    mat.alphaToCoverage = true;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, SHADE.uniforms, field.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          ${SHADE_GLSL}
          ${GROW_GLSL}
          attribute vec2 aHead; attribute vec4 aRoot; attribute vec4 aFl;
          uniform vec4 uBloom[4];
          varying float vL; varying float vRow; varying vec4 vRootSC;`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vMapUv = vec2((aHead.x + vMapUv.x) * 0.25, vMapUv.y);`)
        .replace('#include <begin_vertex>', /* glsl */ `
          vec2 root = aRoot.xy;
          vec2 fuv = fieldUV(root);
          vec4 Fd = texture2D(uField, fuv);
          float tsF = pick3(texture2D(uTime1, fuv), aFl.z);
          float g = growAt(tsF, aRoot.w * 0.25, 0.5);
          float kind = aHead.x;
          // 1–3 主花、0–2 苞、2–5 碎花
          float nMain = 1.0 + floor(aFl.w * aFl.w * 2.99), nBud = floor(fract(aFl.w * 7.3) * 2.99), nFl = 2.0 + floor(fract(aFl.w * 13.7) * 3.99);
          float on = kind < 0.5 ? 1.0 : kind < 1.5 ? step(aHead.y, nMain - 0.5) : kind < 2.5 ? step(aHead.y, nBud - 0.5) : step(aHead.y, nFl - 0.5);
          float gl = clamp(g / 0.6, 0.0, 1.0);
          float gh = clamp((g - 0.35) / 0.65, 0.0, 1.2); float u = gh - 1.0; float eh = gh <= 0.0 ? 0.0 : 1.0 + 2.9 * u * u * u + 1.9 * u * u;
          vec3 transformed = position * aFl.y * Fd.a * (kind > 0.5 ? eh : gl) * on;
          float cy = cos(aRoot.z), sy = sin(aRoot.z);
          transformed.xz = mat2(cy, -sy, sy, cy) * transformed.xz;
          float wv = sin(uTime * 1.6 + root.x * 1.3 + root.y) * 0.5;
          transformed.xz += vec2(0.7, 0.4) * wv * transformed.y * 0.1;
          vec2 bd = root - uBrush.xy; float bl = length(bd);
          transformed.xz += (bl > 1e-3 ? bd / bl : vec2(0.0)) * uBrush.w * smoothstep(uBrush.z * 1.1, uBrush.z * 0.3, bl) * transformed.y * 0.5;
          transformed += vec3(root.x, Fd.r - 0.01, root.y);
          vec3 rootW = vec3(root.x, Fd.r, root.y);
          float L = uAmb + shadeMoon(vec3(0.0, 1.0, 0.0), 1.0) + shadePools(rootW) + shadePatch(root);
          vRow = kind < 0.5 ? ROW_PINE : kind < 2.5 ? (aFl.x > 0.5 ? ROW_RED : ROW_WHITE) : ROW_WHITE;
          // [scene·r2] 糖梅树下的花开成粉色：主花、花苞全粉，碎花六成粉（其余留白，像落了花瓣）；边缘按每丛的随机数错开，不是一条圆规线
          { float pk = 0.0;
            for (int b = 0; b < 4; b++) { vec4 B = uBloom[b]; if (B.w > 0.0) pk = max(pk, B.w * smoothstep(B.z, B.z * 0.55, length(root - B.xy))); }
            float cut = 0.25 + 0.5 * fract(aFl.w * 31.7);
            if (pk > cut && kind > 0.5 && (kind < 2.5 || fract(aFl.w * 5.13) < 0.6)) vRow = ROW_PINK; }
          vL = L + (kind < 0.5 ? 0.0 + 0.5 * position.y : kind < 1.5 ? -0.02 : kind < 2.5 ? -0.08 : -0.04);
          vL += 0.24 * freshAt(tsF);   // [edit·b3] 新开的花亮一下
          vRootSC = vec4(0.0);
          #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
            vRootSC = directionalShadowMatrix[0] * vec4(rootW + vec3(0.0, 0.15, 0.0), 1.0);
          #endif
        `);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\n${SHADE_GLSL}\nvarying float vL; varying float vRow; varying vec4 vRootSC;`)
        .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${SHADE_SHADOW_GLSL}`)
        .replace('#include <opaque_fragment>', `
          float fLum = diffuseColor.r;
          outgoingLight = shadeRamp(vRow, vL + (fLum - 0.6) * 0.7 - uShadowDrop * (1.0 - shadeShadowAt(vRootSC)));
          #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => 'flowers2';
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }
  update(dt, instant = false) {
    this.field.update(instant);
    // [scene·r2] 糖梅树：活着的（在场景里、看得见、不在预热的地下）前 4 棵 → uBloom；半径跟着树的大小走
    const U = SHADE.uniforms.uBloom.value;
    let k = 0;
    for (const g of BLOOM) {
      let vis = g.visible, o = g; for (; vis && o.parent; o = o.parent) vis = o.parent.visible;
      if (!vis || !o.isScene || k >= 4) continue;
      const e = g.matrixWorld.elements, y = e[13], sc = Math.hypot(e[0], e[1], e[2]);
      if (y < -5 || sc < 0.05) continue;
      U[k++].set(e[12], e[14], (g.userData.bloomR || 2.2) * sc, Math.min(1, sc * 1.2));
    }
    for (; k < 4; k++) U[k].w = 0;
  }
}

// —— 实例化石头的通用骨架 ——
class StoneSet extends Scatter {
  constructor(terrain, pts, geo, mat, mossFn) {
    super(terrain, pts);
    this.mesh = new THREE.InstancedMesh(geo, mat, this.n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mossV = new Float32Array(this.n);
    for (let k = 0; k < this.n; k++) this.mossV[k] = mossFn(this.pts[k]);
    this.aMoss = new THREE.InstancedBufferAttribute(new Float32Array(this.n), 1);
    this.aMoss.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aMoss', this.aMoss);
    this.m = 0;
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3();
    this.e = new THREE.Euler();
    this.place = new Float32Array(this.n * 4);
  }
  write(k, x, y, z, s, sy, yaw, tilt) {
    if (s < 0.002) return;
    this.e.set(tilt, yaw, tilt * 0.6);
    this.q.setFromEuler(this.e);
    this.m4.compose(this.v.set(x, y, z), this.q, this.s.set(s, s * sy, s));
    this.mesh.setMatrixAt(this.m, this.m4);
    this.aMoss.array[this.m] = this.mossV[k];
    this.m++;
  }
  begin() { this.m = 0; }
  end() { this.mesh.count = this.m; this.count = this.m; this.mesh.instanceMatrix.needsUpdate = true; this.aMoss.needsUpdate = true; }
}

export class BankStones extends StoneSet {
  constructor(terrain, density = 1) {
    super(terrain, scatter(0.2 / Math.sqrt(density), RI - 0.3, 41), rockGeo(77, 2, 0.85, 6, 0.62), stoneMaterial({ instanced: true, snow: 0.3, moss: 1 }), (q) => 0.45 + q[5] * 0.55);
  }
  update(dt, instant = false) {
    const t = this.t;
    if (!this.anim && t.version === this.ver && !instant) return;
    this.anim = false; this.ver = t.version;
    const W = t.L.water, slope = t.slope;
    this.begin();
    for (let k = 0; k < this.n; k++) {
      const q = this.pts[k], n = this.near[k];
      const w = t.sample(W, q[0], q[1]);
      // 岸线：水遮罩的边缘带，且附近确实有水
      const bank = w > 0.1 && w < 0.4 && slope[n] < 2.2 && q[2] < 0.75;
      const g = this.step(k, bank ? 1 : 0, dt, 0.35, 0.2, instant);
      const s = (0.11 + q[4] * 0.12) * g;
      this.write(k, q[0], t.sample(t.disp, q[0], q[1]) + 0.02 * s, q[1], s, 0.85 + q[3] * 0.4, q[2] * 6.28, (q[5] - 0.5) * 0.3);
    }
    this.end();
  }
}

/** 台地陡坎上的大石块：找邻域里最陡的点，按落差定大小 */
export class CliffRocks extends StoneSet {
  constructor(terrain, density = 1) {
    super(terrain, scatter(0.26 / Math.sqrt(density), RI - 0.15, 51), rockGeo(13, 2, 0.95, 7, 0.58), stoneMaterial({ instanced: true, snow: 0.35, moss: 1 }), (q) => 0.45 + q[5] * 0.55);
  }
  update(dt, instant = false) {
    const t = this.t;
    if (!this.anim && t.version === this.ver && !instant) return;
    this.anim = false; this.ver = t.version;
    const { slope, disp } = t, W = t.L.water;
    this.begin();
    for (let k = 0; k < this.n; k++) {
      const q = this.pts[k], n0 = this.near[k];
      const i0 = n0 % NV, j0 = (n0 / NV) | 0;
      let best = -1, bs = 0, hmin = 1e9, hmax = -1e9;
      for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
        const i = i0 + di, j = j0 + dj;
        if (i < 0 || j < 0 || i > N || j > N) continue;
        const n = j * NV + i;
        if (slope[n] > bs) { bs = slope[n]; best = n; }
        if (disp[n] < hmin) hmin = disp[n];
        if (disp[n] > hmax) hmax = disp[n];
      }
      const relief = hmax - hmin;
      const on = best >= 0 && bs > 2.2 && relief > 0.26 && W[best] < 0.12 && t.rad[best] < RI - 0.12 && q[2] < 0.85;
      const g = this.step(k, on ? 1 : 0, dt, 0.3, 0.2, instant);
      if (on) {
        const bi = best % NV, bj = (best / NV) | 0;
        this.place[k * 4] = -E + bi * C + (q[3] - 0.5) * 0.08; this.place[k * 4 + 2] = -E + bj * C + (q[4] - 0.5) * 0.08;
        this.place[k * 4 + 1] = hmin + relief * 0.3;
        this.place[k * 4 + 3] = clamp(relief * 0.6, 0.22, 0.5) * (0.8 + q[5] * 0.4);
      }
      const s = this.place[k * 4 + 3] * g;
      this.write(k, this.place[k * 4], this.place[k * 4 + 1], this.place[k * 4 + 2], s, 1.05, q[2] * 6.28, (q[3] - 0.5) * 0.4);
    }
    this.end();
  }
}

/** 沿边一圈石头：盖住土壁，厚岛缘 */
export class RimStones extends StoneSet {
  constructor(terrain) {
    const r = rng(61), pts = [];
    const M = 78;
    for (let k = 0; k < M; k++) {
      const a = (k + r() * 0.5) / M * Math.PI * 2;
      pts.push([Math.cos(a) * (RI + 0.02), Math.sin(a) * (RI + 0.02), r(), r(), r(), r()]);
    }
    for (let k = 0; k < 40; k++) {
      const a = (k + r()) / 40 * Math.PI * 2;
      pts.push([Math.cos(a) * (RI - 0.12), Math.sin(a) * (RI - 0.12), r(), r(), r(), r(), 1]);
    }
    super(terrain, pts, rockGeo(29, 2, 0.9, 7, 0.6), stoneMaterial({ instanced: true, snow: 0.3, moss: 1, tint: 0.62 }), (q) => 0.35 + q[5] * 0.65);
  }
  update(dt, instant = false) {
    const t = this.t;
    if (t.version === this.ver && !instant) return;
    this.ver = t.version;
    this.begin();
    for (let k = 0; k < this.n; k++) {
      const q = this.pts[k];
      const inner = q[6] === 1;
      const top = t.sample(t.disp, q[0] * 0.97, q[1] * 0.97);
      const s = inner ? 0.24 + q[4] * 0.16 : 0.44 + q[4] * 0.24;
      const drop = Math.max(0, top - BASE_TOP);
      const sy = inner ? 0.8 : clamp(drop / (s * 1.1), 0.75, 2.2);
      const y = inner ? top - s * 0.25 : top - s * sy * 0.55;
      this.write(k, q[0], y, q[1], s, sy, q[2] * 6.28 + Math.atan2(q[1], q[0]), (q[3] - 0.5) * 0.3);
    }
    this.end();
  }
}

/** 圆灌木：叶片卡团，长在草多的地方；落在雪里就换一套积雪的 */
export class Bushes extends Scatter {
  constructor(terrain, leafTex, density = 1) {
    super(terrain, scatter(0.78, RI - 0.45, 71));
    const r = rng(17);
    const geo = padsGeo([{ c: new THREE.Vector3(0, 0.32, 0), rx: 0.62, ry: 0.5, rz: 0.62, tier: 0.6 }, { c: new THREE.Vector3(0.28, 0.2, 0.18), rx: 0.4, ry: 0.32, rz: 0.4, tier: 0.4 }], r, 1, 0.75 * density);
    // 色阶：叶卡贴图与顶点 AO 只当明度；积雪的那套在朝上的叶面混雪行
    this.green = new THREE.InstancedMesh(geo, applyRamp(leafMaterial(leafTex, 0.0), ROW.PINE, { veg: 0.5, lumK: 0.8, lumRef: 0.45, ofs: -0.02 }), this.n);
    this.snowy = new THREE.InstancedMesh(geo, applyRamp(leafMaterial(leafTex, 0.0), ROW.PINE, { veg: 0.5, lumK: 0.8, lumRef: 0.45, ofs: -0.04,
      surface: 'sc = mix(sc, shadeRamp(ROW_SNOW, L0 + 0.05), smoothstep(0.35, 0.8, nW.y + (sh_vn(vShadeW.xz * 3.0 + vShadeW.y) - 0.5) * 0.5) * smoothstep(0.3, 0.55, sLum));' }), this.n);
    this.mesh = new THREE.Group();
    for (const m of [this.green, this.snowy]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      m.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.5 });
      this.mesh.add(m);
    }
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.up = new THREE.Vector3(0, 1, 0);
  }
  update(dt, instant = false) {
    const t = this.t;
    const D = t.deco && t.deco.enabled ? t.deco : null;   // 自动修饰：积雪版按显示雪量（含薄雪）选
    const ver = t.version * 4096 + (D ? D.version % 4096 : 4095);
    if (!this.anim && ver === this.ver && !instant) return;
    this.anim = false; this.ver = ver;
    const { grass, snow, water, path, flower } = t.L, slope = t.slope;
    let a = 0, b = 0;
    for (let k = 0; k < this.n; k++) {
      const q = this.pts[k], n = this.near[k];
      let wNear = 0;
      for (const [dx, dz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) wNear = Math.max(wNear, t.sample(water, q[0] + dx, q[1] + dz));
      const ok = grass[n] > 0.55 && wNear < 0.08 && path[n] < 0.15 && flower[n] < 0.3 && t.cliffNear[n] < 0.35 && q[2] < 0.2;
      const g = this.step(k, ok ? 1 : 0, dt, 0.5, 0.25, instant);
      if (g <= 0.001) continue;
      const s = (0.55 + q[4] * 0.4) * g;
      this.q.setFromAxisAngle(this.up, q[3] * 6.28);
      this.m4.compose(this.v.set(q[0], t.sample(t.disp, q[0], q[1]) - 0.06, q[1]), this.q, this.s.set(s, s * (0.85 + q[5] * 0.3), s));
      if ((D ? D.snowDisp[n] : snow[n]) > 0.5) this.snowy.setMatrixAt(b++, this.m4); else this.green.setMatrixAt(a++, this.m4);
    }
    this.green.count = a; this.snowy.count = b; this.count = a + b;
    this.green.instanceMatrix.needsUpdate = true; this.snowy.instanceMatrix.needsUpdate = true;
  }
}
