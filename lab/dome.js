// 八音盒木底座 + 半球玻璃罩 + 罩内薄雪圈 + 飘雪
import * as THREE from 'three';
import { PAL, GLSL_NOISE, u3, rng } from './util.js';
import { RD, RI, BASE_TOP, setDomeTop } from './terrain.js';
import { applyRamp, ROW, SHADE } from './shade.js';
import { buildPedestal, buildKey, buildKnob, caseEnv, pedestalRadiusAt } from './pedestal.js';
import { LUXE, LUXE_BH, grabScene, GLASS_U, cubeUVDefines, causticMaterial } from './luxe.js';

// —— 罩子形状（对比用，可切换）：网址 ?dome=hemi|arch|tall|island|none，或 __lab.setDome(name) ——
// 罩子轮廓 = 超椭圆 (r/RD)^p + (y/H)^p = 1（y 从底座顶面量起），H = b·RD；p=2 即椭球，p>2 肩更方（蛋糕罩）。
// 底座：同一套车削轮廓，只按罩子比例改高度 BH（扁罩配薄座，高罩配厚座）与外半径 BR。
export const DOME_SHAPES = {
  hemi: { label: '半球', b: 1.0, p: 2.0, glass: true, BH: 2.3, BR: 8.7 },   // 底座照参考：高≈0.3·RD、外半径≈1.11·RD
  arch: { label: '扁拱', b: 0.68, p: 2.6, glass: true, BH: 1.05, BR: 8.45 },
  arch85: { label: '扁拱(0.85)', b: 0.85, p: 2.6, glass: true, BH: 1.15, BR: 8.45 },   // 补测：大树刚好放得下的扁拱
  hemi12: { label: '半球加高 1.2', b: 1.2, p: 2.0, glass: true, BH: 2.3, BR: 8.7 },   // 用户 12-04：罩子太低、里面挤 → 加高对比
  hemi135: { label: '半球加高 1.35', b: 1.35, p: 2.0, glass: true, BH: 2.3, BR: 8.7 },
  tall: { label: '长椭球', b: 1.5, p: 2.0, glass: true, BH: 1.8, BR: 8.35 },
  island: { label: '不规则岛', b: 1.0, p: 2.0, glass: true, BH: 1.35, BR: 8.4, island: true },
  none: { label: '无罩', b: 1.0, p: 2.0, glass: false, BH: 1.35, BR: 8.4 },
  // [globe·r12] 水晶球（用户 12-04 拍板）：一颗球在球心下方切掉一截坐进底座。切口半径 = RD（岛、罩脚不动），
  //   k = c / Rs（球心在底座顶面上方 c，球半径 Rs = RD / √(1 − k²)，罩高 H = c + Rs）。BR 跟松鼠的台沿走（球往外鼓，座位要往外挪）。
  //   BH 同其它形状：精装底座再 × LUXE_BH。三档对比：?dome=globe45 | globe55 | globe70
  globe45: { label: '水晶球 0.45', globe: 0.45, glass: true, BH: 2.9 },
  globe55: { label: '水晶球 0.55', globe: 0.55, glass: true, BH: 2.9 },
  globe70: { label: '水晶球 0.70', globe: 0.70, glass: true, BH: 2.9 },
};
/** [fb·12-06] 水晶球罩脚外的唇边宽（世界单位） */
const RIM = 1.3;
/** [globe·r12] 默认罩形 */
export const DOME_DEFAULT = 'globe55';
/** 当前形状（可变对象，camera.js / demo.js 读它） */
export const DOME = {};
function pickShape(name) {
  const key = DOME_SHAPES[name] ? name : DOME_DEFAULT;   // [globe·r12] 默认水晶球（之前 hemi12：半球加高 20%，?dome=hemi12 / hemi 可对比）
  for (const k of Object.keys(DOME)) delete DOME[k];
  const S = DOME_SHAPES[key];
  Object.assign(DOME, S, { name: key, H: (S.b || 1) * RD });
  // [globe·r12] 统一的「罩子外形」参数，给各处画在罩面上的东西用（经线、回光、极光、罩心投影）：
  //   罩面上仰角 el 的点 = (rx·cos el, cy + ry·sin el)（y 从底座顶面量起）；Req = 最宽处半径；sphere = 能装下整只罩子的球（GLSL 裁剪用）
  if (S.globe) {
    const k = S.globe, Rs = RD / Math.sqrt(1 - k * k), c = k * Rs;
    Object.assign(DOME, { b: (c + Rs) / RD, p: 2, Rs, c, H: c + Rs, cy: c, rx: Rs, ry: Rs, Req: Rs, sphere: { cy: c, R: Rs } });
    // [fb·12-06] 松鼠搬进罩子（成了「生灵」里的一件），底座不用再留台沿：底座按比例缩小（外半径、高度同一个比例），
    //   等于球和里面的世界相对底座放大。罩脚外只留 RIM 一圈唇边（?rim= 可比）。原来台沿版 BR = 那一高度玻璃半径 + 1.44 ≈ 10.1
    if (S.BR == null) {
      const old = glassR(1.7, DOME) + 1.44;
      const q = typeof location !== 'undefined' ? parseFloat(new URLSearchParams(location.search).get('rim')) : NaN;
      DOME.BR = +(RD + (Number.isFinite(q) ? q : RIM)).toFixed(2);
      DOME.BH = +(DOME.BH * DOME.BR / old).toFixed(3);
    }
  } else {
    // 老形状：椭球 / 超椭圆，球心在底座顶面；GLSL 裁剪仍用原来的 RD 半球（保守）
    Object.assign(DOME, { cy: 0, rx: RD, ry: DOME.H, Req: RD, sphere: { cy: 0, R: RD } });
  }
  if (LUXE.base) DOME.BH = +(DOME.BH * LUXE_BH).toFixed(3);       // 精装底座加高（半球罩 2.3 → 2.81，罩高的 36%）
}
/**
 * 精装开关（lab/luxe.js；只有 v2 壳调用：v2 默认只开 env，?ff=luxe 全开；lab / v1 不调，全关）。要在 initCaseEnv / makeBase / makeDome 之前调。
 * o = { env, base, glass, foot, caustic, low }
 */
export function setLuxe(o = {}) {
  for (const k of Object.keys(LUXE)) if (k in o) LUXE[k] = !!o[k];
  pickShape(DOME.name);
  return { ...LUXE };
}
pickShape(typeof location !== 'undefined' ? new URLSearchParams(location.search).get('dome') : null);
setDomeTop((r) => domeTop(r));   // [globe·r12] 地形「抬台地会不会顶罩」按当前罩形（domeTop 读 DOME，切换罩形也跟着走）

/** 半径 r 处玻璃内表面离底座顶面的高度（无罩时为无穷大） */
export function domeTop(r, s = DOME) {
  if (!s.glass) return Infinity;
  if (s.globe) { const a = Math.abs(r); return a >= s.Rs ? 0 : s.c + Math.sqrt(s.Rs * s.Rs - a * a); }   // [globe·r12]
  const q = Math.min(1, Math.abs(r) / RD);
  return s.b * RD * Math.pow(Math.max(0, 1 - Math.pow(q, s.p)), 1 / s.p);
}
/**
 * [globe·r12] 离底座顶面 h 高处玻璃的半径（罩子在这一高度有多宽；无罩为无穷大，罩顶以上为 0，h < 0 按罩脚）。
 * 摆件放不放得下、松鼠避让、落雪边界、树顶星的夹取都用它（原来各处自己写超椭圆 / RD 半球公式）
 */
export function glassR(h, s = DOME) {
  if (!s.glass) return Infinity;
  if (h >= s.H) return 0;
  if (s.globe) { const d = Math.max(0, h) - s.c; return Math.sqrt(Math.max(0, s.Rs * s.Rs - d * d)); }
  return RD * Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, h) / s.H, s.p)), 1 / s.p);
}
/** 罩子轮廓点（底→顶），供车削与取景用 */
export function domeProfile(n = 64, s = DOME) {
  const out = [];
  if (s.globe) {
    // [globe·r12] 从切口（球心下方 c 处）沿球面到顶；均分角度
    const t0 = -Math.asin(s.c / s.Rs);
    for (let k = 0; k <= n; k++) {
      const t = t0 + (Math.PI / 2 - t0) * (k / n);
      out.push([k === n ? 0 : k === 0 ? RD : s.Rs * Math.cos(t), k === 0 ? 0 : s.c + s.Rs * Math.sin(t)]);
    }
    return out;
  }
  for (let k = 0; k <= n; k++) {
    const ph = (k / n) * Math.PI / 2, c = Math.cos(ph), sn = Math.sin(ph);
    out.push([k === n ? 0 : RD * Math.pow(c, 2 / s.p), s.b * RD * Math.pow(sn, 2 / s.p)]);
  }
  return out;
}
/**
 * [globe·r12] 罩面往里收 off 的一条经线（底→顶，[r, y]，y 从底座顶面量起）：金色经线、铃铛挂点用。
 * off 可以是数，也可以是函数 off(θ)（θ = 球面上的仰角，赤道 0、顶 π/2）：赤道附近多收一点，挂着的铃不碰玻璃。
 * 老形状同原来的写法（半径 RD − off、竖向按罩高比例）；水晶球 = 球面往里收，从罩脚（离底座顶面 y0）到罩顶。
 * 返回 { pts, at(f), len }：at(f) 按弧长取点，f = 0 罩脚 … 1 罩顶
 */
export function domeInset(off, n = 64, s = DOME, y0 = 0.08) {
  const pts = [], O = typeof off === 'function' ? off : () => off;
  if (s.globe) {
    // 罩脚：在 y0 高处找 θ（R 随 θ 变，迭代两次）
    let t0 = -Math.asin(s.c / s.Rs);
    for (let i = 0; i < 4; i++) t0 = Math.asin(Math.max(-1, Math.min(1, (y0 - s.c) / (s.Rs - O(t0)))));
    for (let k = 0; k <= n; k++) { const t = t0 + (Math.PI / 2 - t0) * (k / n), R = s.Rs - O(t); pts.push([R * Math.cos(t), s.c + R * Math.sin(t)]); }
  } else {
    for (let k = 0; k <= n; k++) { const t = (k / n) * Math.PI / 2, RM = RD - O(t); pts.push([RM * Math.cos(t), s.b * RM * Math.sin(t)]); }
  }
  const L = [0];
  for (let k = 1; k <= n; k++) L.push(L[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  const at = (f) => {
    const d = Math.max(0, Math.min(1, f)) * L[n];
    let k = 1; while (k < n && L[k] < d) k++;
    const u = (d - L[k - 1]) / Math.max(1e-6, L[k] - L[k - 1]);
    return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * u, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * u];
  };
  return { pts, at, len: L[n] };
}

/** 不规则岛的轮廓半径（角度 a，弧度；+z 朝默认机位）：几个谐波叠出参考片那种块状剪影，右前方留一个湾放池塘 */
export function islandR(a) {
  let r = 5.15 + 0.55 * Math.sin(2 * a + 0.9) + 0.38 * Math.sin(3 * a + 2.4) + 0.22 * Math.sin(5 * a + 0.3) + 0.12 * Math.sin(9 * a + 1.7);
  const bay = Math.cos(a - 1.0);                       // 右前方的湾（x≈+2, z≈+3.5）
  r -= 1.25 * Math.pow(Math.max(0, bay), 10);
  return Math.min(6.0, Math.max(3.6, r));
}

const DOME_PAD = 0.12;                                // 与 props.js 放置规则同一缝隙
/** 立件包围轮廓（按高度 14 档的最大离轴半径），从已摆在场景里的物体量（去掉它的位置） */
export function profileAt(g) {
  g.updateMatrixWorld(true);
  const BINS = 14, v = new THREE.Vector3(), pts = [];
  let ymax = 0;
  g.traverse((o) => {
    if (!o.geometry || o.isSprite || !o.geometry.attributes.position) return;
    const a = o.geometry.attributes.position, step = Math.max(1, Math.floor(a.count / 4000));
    for (let k = 0; k < a.count; k += step) {
      v.fromBufferAttribute(a, k).applyMatrix4(o.matrixWorld).sub(g.position);
      pts.push(v.y, Math.hypot(v.x, v.z)); ymax = Math.max(ymax, v.y);
    }
  });
  const r = new Float32Array(BINS), y = new Float32Array(BINS);
  for (let b = 0; b < BINS; b++) y[b] = ymax * (b + 1) / BINS;
  for (let k = 0; k < pts.length; k += 2) { const b = Math.min(BINS - 1, Math.floor(pts[k] / ymax * BINS)); r[b] = Math.max(r[b], pts[k + 1]); }
  return { r, y, h: ymax };
}
/** 现有放置规则（props.js propFits）换成当前罩形：整个包围体装得进罩子才算放得下；返回 { ok, maxR } */
export function domeFits(prof, x, z, groundY, s = DOME) {
  const d0 = Math.hypot(x, z);
  let maxR = RI - 0.3;
  if (s.glass) for (let b = 0; b < prof.r.length; b++) {
    const yy = groundY + prof.y[b] - BASE_TOP;
    // 这一高度处罩子的内半径，再让出缝隙与立件半径（[globe·r12] 改用通用的 glassR）
    const rr = Math.max(0, Math.min(glassR(yy, s), glassR(yy + DOME_PAD, s)) - DOME_PAD);   // 球的下半截往下收：取这一档上下两头较窄的
    maxR = Math.min(maxR, rr - prof.r[b]);
  }
  return { ok: d0 <= maxR, maxR: Math.max(0, maxR) };
}

/**
 * 木底座：深胡桃色（饱和 ≤0.5）、只留一道细铜线（罩座环）+ 侧面发条钥匙；高度与外半径随罩形（DOME.BH / BR）。
 * 上沿一圈被罩内暖光照亮的边（常亮一点底，靠近路灯的方向更亮）。lampU 默认用 shade.js 的 uShadeLamps（vec4[4]：灯脚位置 xyz、强度 w）
 */
export function makeBase(woodTex, lampU = null) {
  const g = new THREE.Group();
  g.userData.args = [woodTex, lampU];
  buildBase(g, woodTex, lampU);
  return g;
}
/** 底座下面那张台面的高度（v2 的 look.js 3D 台面 look-table 也用它）：底座底再低一点 */
export const TABLE_GAP = 0.012;
export function floorY(s = DOME) { return BASE_TOP - s.BH - TABLE_GAP; }
/** 钥匙几何（本地、未缩放）：reach = 全部网格（含藏着的另一款柄）离轴（局部 x 轴）最远；plateR = 贴座那段（x < 0.35：钥匙座、螺丝）离轴最远 */
function keyExtent(key) {
  key.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let reach = 0, plateR = 0;
  key.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);   // key 此时是单位变换：matrixWorld = 相对钥匙
      const r = Math.hypot(v.y, v.z);
      if (r > reach) reach = r;
      if (v.x < 0.35 && r > plateR) plateR = r;
    }
  });
  return { reach, plateR };
}
const KEY_S = 1.25;         // 钥匙的设计缩放（放得下时用它）
const KEY_CLEAR = 0.05;     // 柄转到朝下时离台面至少这么高
const KEY_TOP_PAD = 0.1;    // 钥匙座上沿离底座顶面至少这么低
function buildBase(g) {
  // 造型与材质见 pedestal.js（照 lab/refs/dome_target.png；[globe·r12] 水晶球款照用户参考：收腰、两道嵌线金线）
  buildPedestal(g, DOME.BH, DOME.BR, { globe: !!DOME.globe });
  const key = buildKey();
  // 钥匙绕自己的轴转一整圈，柄扫出半径 reach·s 的圆盘；轴离台面不够时，柄朝下就插进台面（第八轮 tech §A）。
  // 所以缩放和轴高不写死，按台面反算：先保「柄朝下不碰台面、钥匙座上沿在底座顶面以下」，放得下就用设计缩放，放不下才缩；
  // 轴高取设计高度（离顶 56%）和「柄刚好离台面 KEY_CLEAR」中较高的一个。默认底座约缩到 0.78 倍并抬高，精装底座（加高）只抬高。
  const { reach, plateR } = keyExtent(key);
  const floor = floorY(), top = BASE_TOP - KEY_TOP_PAD;
  const s = Math.min(KEY_S, (top - (floor + KEY_CLEAR)) / (reach + plateR));
  const y = Math.max(BASE_TOP - DOME.BH * (DOME.globe ? 0.5 : 0.56), floor + KEY_CLEAR + reach * s);   // [globe·r12] 水晶球款钥匙略高（参考在座身上部 ~40%）
  key.scale.setScalar(s);
  // 钥匙在默认机位右前方约 44°（照参考：钥匙座落在座身右侧、轮廓线以内）（机位方位 0.32），轴沿半径朝外
  const az = 0.32 + 0.77, d = new THREE.Vector3(Math.sin(az), 0, Math.cos(az));
  key.rotation.y = Math.atan2(-d.z, d.x);
  const kr = (pedestalRadiusAt(y - BASE_TOP) ?? DOME.BR) - 0.02;   // [globe·r12] 贴着这一高度的座身（收腰款座身比 BR 细）
  key.position.set(d.x * kr, y, d.z * kr);
  key.userData.fit = { s: +s.toFixed(3), y: +y.toFixed(3), reach: +reach.toFixed(3), plateR: +plateR.toFixed(3), floor: +floor.toFixed(3) };
  g.add(key);
  g.userData.key = key;
}

// 窗形高光的环境方向：按默认机位（方位 0.32、仰角 26.5°）推出，让它落在罩子左上；之后固定在世界里，转视角时合理移动
const WIN = (() => {
  const az = 0.32, el = THREE.MathUtils.degToRad(21);
  const v = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  const right = new THREE.Vector3().crossVectors(v.clone().negate(), new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, v.clone().negate());
  const sx = -0.6, sy = 0.56;                     // 罩子轮廓上的位置（罩半径为 1）
  const n = v.clone().multiplyScalar(Math.sqrt(1 - sx * sx - sy * sy)).addScaledVector(right, sx).addScaledVector(up, sy).normalize();
  const W = v.clone().negate().addScaledVector(n, 2 * n.dot(v)).normalize();   // reflect(-v, n)
  const WR = new THREE.Vector3().crossVectors(W, new THREE.Vector3(0, 1, 0)).normalize();
  const WU = new THREE.Vector3().crossVectors(WR, W).normalize();
  return { W, WR, WU };
})();

/**
 * 玻璃罩：只有一层可见外壳。边缘菲涅尔轮廓 + 左上一块弯曲窗形柔光（环境方向定义，只出现在罩上部）。
 * 中间区域近乎全透明（正对视线处 alpha → 0）。
 */
/**
 * [scene·r2] 点在罩子玻璃上还是被底座挡住：解析判定，不对网格做射线求交。
 *   原来 main.js 的 hitDome 对 [罩子, 底座] 整组网格 raycast（底座约 9.3 万三角面 + 罩子 2.2 万），每次按下 ≈ 23 ms。
 *   这里沿射线在罩子 + 底座的外接圆柱里步进：罩面 = glassR(h) 的回转面（h 从底座顶面量起），
 *   底座 = 座身轮廓 pedestalRadiusAt(y) 的回转体（上檐线脚一带按外挑量放宽）+ 罩脚外的压圈。先碰到谁算谁；碰到罩面时二分求交点。
 *   ray：罩子 / 底座所在坐标系（caseRig 本地）里的射线。返回 { what: 'dome' | 'base', point（同一坐标系） } 或 null。只认玻璃罩形（DOME.glass）
 */
const _hp = new THREE.Vector3();
export function hitCase(ray, s = DOME) {
  if (!s.glass) return null;
  const BH = s.BH, R0 = Math.max(s.Req || RD, (s.BR || RD) + 0.3) + 0.05, yLo = BASE_TOP - BH, yHi = BASE_TOP + s.H + 0.05;
  const o = ray.origin, d = ray.direction;
  // 外接圆柱的进出区间
  const a = d.x * d.x + d.z * d.z, b = 2 * (o.x * d.x + o.z * d.z), c = o.x * o.x + o.z * o.z - R0 * R0;
  let t0 = 0, t1 = Infinity;
  if (a < 1e-9) { if (c > 0) return null; } else {
    const D = b * b - 4 * a * c; if (D <= 0) return null;
    const q = Math.sqrt(D); t0 = Math.max(0, (-b - q) / (2 * a)); t1 = (-b + q) / (2 * a);
  }
  if (Math.abs(d.y) > 1e-9) { const ta = (yLo - o.y) / d.y, tb = (yHi - o.y) / d.y; t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb)); }
  else if (o.y < yLo || o.y > yHi) return null;
  if (!(t1 > t0)) return null;
  const at = (t) => _hp.copy(d).multiplyScalar(t).add(o);
  const inBase = (p) => {
    const yr = p.y - BASE_TOP, r = Math.hypot(p.x, p.z);
    if (yr >= -BH && yr <= 0.02) return r < (yr > -0.3 ? RD + 0.2 : yr > -0.75 ? (s.BR || RD) + 0.25 : (pedestalRadiusAt(yr) ?? s.BR ?? RD) + 0.05);   // 顶面平台到 RD + 0.18；往下是上唇、上檐的外挑
    return yr > 0 && yr < 0.28 && r > RD - 0.05 && r < RD + 0.2;   // 罩脚外的黄铜压圈
  };
  const fDome = (p) => { const h = p.y - BASE_TOP; return h < 0 || h > s.H ? 1 : Math.hypot(p.x, p.z) - glassR(h, s); };   // < 0 = 罩内
  const N = 160, dt = (t1 - t0) / N;
  let prevT = t0, prevF = fDome(at(t0));
  if (inBase(at(t0))) return { what: 'base', point: at(t0).clone() };
  for (let i = 1; i <= N; i++) {
    const t = t0 + dt * i, p = at(t);
    const f = fDome(p);
    if (prevF >= 0 && f < 0) {                          // 穿进玻璃：二分到罩面
      let lo = prevT, hi = t;
      for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (fDome(at(m)) < 0) hi = m; else lo = m; }
      return { what: 'dome', point: at(hi).clone() };
    }
    if (inBase(p)) return { what: 'base', point: p.clone() };
    prevT = t; prevF = f;
  }
  return null;
}

// ———————————————————————— [glass·p26] 背景即房间 ————————————————————————
// 方案见 docs/玻璃罩质感.html（用户 12-09 拍板 C 精简版）。背景图是从「参照机位」投上去、方位跟着镜头转的，所以房间绑在镜头上：
//   反射按视空间方向直接采背景图（2D，不烘 PMREM、不加程序）。罩子背后那半边 = 原图；镜头身后那半边 = 同一张图（以镜头平面镜像）压暗。
//   只按反射方向的 xy 取：左边的窗映在罩子左侧、右边的炉火映在右侧；亮处提成 HDR。再叠 ≤ 4 个手标光源（窗格 / 光斑），HDR 进泛光。
//   换背景只换贴图和 uniform（程序数不变）。接口：setGlassRoom(image, lights)（look.js 换上背景图时调）
const ROOM = { blank: new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1), tex: null, src: null, lights: [], U: null };
ROOM.blank.needsUpdate = true;
const ROOM_GLSL = /* glsl */ `
  uniform sampler2D uRoom; uniform float uRoomOn, uRoomK, uHotK, uHotT, uHandK, uCardK, uThick, uFootK, uEnvK;
  uniform vec4 uL[4]; uniform vec4 uLC[4];   // 光源：uL = 图上中心 uv（y 朝上）、半宽、半高；uLC = 线性颜色 × 强度、形状（1 = 窗格）
  float sdBox2(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
  vec3 roomAt(vec3 rv){
    vec2 u0 = 0.5 + 0.5 * rv.xy * 1.25;
    vec3 c = texture2D(uRoom, clamp(u0, 0.0, 1.0)).rgb;
    float outside = max(abs(u0.x - 0.5), abs(u0.y - 0.5)) - 0.5;   // 落到图外：不拉伸图边那一排像素（会成放射状条纹），淡到整张图的平均色
    c = mix(c, texture2D(uRoom, vec2(0.5), 8.0).rgb, smoothstep(-0.05, 0.12, outside));
    float back = smoothstep(-0.25, 0.25, rv.z);                 // 镜头身后那半边
    c *= mix(1.0, 0.6, back);
    float h = max(0.0, max(c.r, max(c.g, c.b)) - uHotT) / (1.0 - uHotT);
    vec3 o = (c + c * h * h * uHotK) * uRoomK;
    float side = mix(1.0, 0.2, back) * uCardK;
    for (int i = 0; i < 4; i++) {
      vec4 L = uL[i];
      if (L.z <= 0.0) continue;
      vec2 d = (u0 - L.xy) / L.zw;
      float m;
      if (uLC[i].w > 0.5) m = smoothstep(0.12, -0.05, sdBox2(d, vec2(1.0), 0.25)) * (1.0 - 0.85 * max(smoothstep(0.1, 0.04, abs(d.x)), smoothstep(0.1, 0.04, abs(d.y))));   // 窗格 + 十字窗棂
      else m = smoothstep(1.0, 0.35, length(d)) + 0.25 * exp(-dot(d, d) * 0.6);   // 灯 / 烛 / 炉火：实心一点 + 一圈柔晕
      o += uLC[i].rgb * m * side;
    }
    return o;
  }
  // 没有折射的那条分支（手机 / 电脑没有半浮点时）：颜色 = 房间、alpha = 双面菲涅尔；厚度边带、罩脚 = 一层压暗的青绿；手画高光叠在最上
  //   room = roomAt(rvv)（main 里只算一次：roomAt 带光源循环，内联两份编译要多 0.1 秒以上）
  vec4 thinGlass(vec3 col, float a, vec3 room, float ndv, float band, float footB){
    float e = 1.0 - ndv, Fm = 0.04 + 0.96 * pow(e, 5.0); Fm = 2.0 * Fm / (1.0 + Fm) * uRoomOn;
    vec3 refl = room * uEnvK * mix(0.6, 1.0, smoothstep(0.3, 0.85, e));
    float aB = band * 0.26 + footB * 0.3;
    float A = clamp(a, 0.0, 0.82);
    float At = 1.0 - (1.0 - A) * (1.0 - Fm) * (1.0 - aB);
    vec3 Ct = (col * A + refl * Fm + vec3(0.035, 0.06, 0.05) * aB * (1.0 - A)) / max(At, 1e-3);
    return vec4(Ct, clamp(At * uK, 0.0, 0.95));
  }
`;
/** 房间图：背景图缩到 320 宽（两步缩小 ≈ 轻模糊；不用 ctx.filter，Safari 不支持），带 mipmap */
function roomTexture(img) {
  const w0 = img.naturalWidth || img.videoWidth || img.width, h0 = img.naturalHeight || img.videoHeight || img.height;
  if (!w0 || !h0) return null;
  const W = 320, Hh = Math.max(1, Math.round(W * h0 / w0));
  const mid = document.createElement('canvas'); mid.width = W * 2; mid.height = Hh * 2;
  const g0 = mid.getContext('2d'); g0.imageSmoothingQuality = 'high'; g0.drawImage(img, 0, 0, mid.width, mid.height);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
  const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(mid, 0, 0, W, Hh);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
  // 房间多亮：整张图「最亮通道」的线性均值。亮房间（素净）的提亮门槛跟着抬、整体增益收，免得满罩发白；暗房间（炉边、窗台）照旧
  const d = g.getImageData(0, 0, W, Hh).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 16) sum += Math.pow(Math.max(d[i], d[i + 1], d[i + 2]) / 255, 2.2);
  t.userData.mean = sum / (d.length / 16);
  return t;
}
function applyRoom(U) {
  if (!U) return;
  U.uRoom.value = ROOM.tex || ROOM.blank; U.uRoomOn.value = ROOM.tex ? 1 : 0;
  const mean = ROOM.tex ? ROOM.tex.userData.mean : 0;
  U.uHotT.value = Math.min(0.85, Math.max(0.35, mean + 0.35));
  U.uRoomK.value = 1.5 - 0.5 * THREE.MathUtils.smoothstep(mean, 0.1, 0.4);
  for (let i = 0; i < 4; i++) {
    const L = ROOM.lights[i];
    if (!L) { U.uL.value[i].set(0, 0, 0, 0); continue; }
    U.uL.value[i].set(L.x, 1 - L.y, L.hw, L.hh);
    U.uLC.value[i].set(L.c.r * L.k, L.c.g * L.k, L.c.b * L.k, L.win ? 1 : 0);
  }
}
/**
 * [glass·p26] 罩子映出的房间 = 当前背景图。image：背景贴图的 image（HTMLImageElement / ImageBitmap / canvas；同一张重复传不重做）；
 * lights：这张图上的光源 [[x, y, 半宽, 半高, '#rrggbb', 强度, 'win' | 'dot'], …]（图上 0–1，左上原点；最多 4 个）。image 传 null = 回到原来的环境图反射
 */
export function setGlassRoom(image, lights = []) {
  if (!image) { if (ROOM.tex) ROOM.tex.dispose(); ROOM.tex = null; ROOM.src = null; }
  else if (image !== ROOM.src) {
    const t = roomTexture(image);
    if (t) { if (ROOM.tex) ROOM.tex.dispose(); ROOM.tex = t; ROOM.src = image; }
  }
  ROOM.lights = (lights || []).slice(0, 4).map(([x, y, hw, hh, c, k, kind]) => ({ x, y, hw, hh, c: new THREE.Color(c), k, win: kind === 'win' }));
  applyRoom(ROOM.U);
  return !!ROOM.tex;
}

export function makeDome() {
  const g = new THREE.Group();
  buildDome(g);
  return g;
}
function buildDome(g) {
  if (!DOME.glass) return;
  // 车削超椭圆轮廓（p=2、b=1 时与原半球一致）
  const geo = new THREE.LatheGeometry(domeProfile(64).map(([x, y]) => new THREE.Vector2(x, y)), 128);
  // 第六轮 F 追加（默认 = 关，画面与原来逐像素相同）：uFrost 小调盒罩脚内壁霜边 0..1；uFootWarm = (暖色 rgb, 量) 第 4 圈天将亮时罩脚转暖
  const U = { uTint: u3(new THREE.Color('#cfe0ff')), uW: { value: WIN.W }, uWR: { value: WIN.WR }, uWU: { value: WIN.WU }, uK: { value: 1 },
    uFrost: { value: 0 }, uFootWarm: { value: new THREE.Vector4(1.0, 0.62, 0.36, 0) }, uSTime: { value: 0 },
    // [glass·p26] 背景即房间（docs/玻璃罩质感.html 方案 C 精简版）：反射采当前背景图 + 手标光源映像 + 厚玻璃边带 / 罩脚。
    //   电脑（LUXE）、手机（非 LUXE）同一套 uniform；没有房间图时 uRoomOn = 0，走原来的环境图 / 手画高光。uEnvK = 夜色倍数（look.js 写）
    uRoom: { value: ROOM.blank }, uRoomOn: { value: 0 }, uRoomK: { value: 1.5 }, uHotK: { value: 6 }, uHotT: { value: 0.35 }, uHandK: { value: 0.6 }, uCardK: { value: 1 },
    uL: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uLC: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    uThick: { value: 1 }, uFootK: { value: 1 }, uEnvK: { value: 1 } };
  // 精装玻璃（LUXE.glass）：屏幕空间折射 + 轮廓色散 + Schlick 反射环境图 + 底缘青绿。默认不开，着色器走原来的分支
  const luxe = LUXE.glass && !!caseEnv();
  const defines = DOME.globe ? { GLOBE: '' } : {};   // [globe·r12] 水晶球的高光布置（只换这一份程序的代码，不多编程序）
  if (luxe) {
    Object.assign(U, GLASS_U, {
      envMap: { value: caseEnv() }, uEnvRot: { value: new THREE.Matrix3() }, uEnvK: { value: 1 },
      // 偏移量以「罩子在屏幕上的半径」为单位（与画面大小、横竖屏、远近无关）。
      // 第 1 阶段（R11）改薄壳：原来 0.26 + 0.078 是实心玻璃球 / 鱼缸的量级，罩边把岛缘拉成弧带、推近把底座拉成彩带；
      // 薄玻璃罩真实的光线错位只有壳厚量级 → 0.05 + 0.02（第八轮 tech §B 实测三个缺陷全消），色散跟着收到几乎看不见
      uRefr: { value: 0.05 }, uRim: { value: 0.02 }, uDomeR: { value: 0.37 }, uDisp: { value: LUXE.low ? 0 : 0.03 }, uFootC: { value: new THREE.Color('#d3eadf') },
    });
    Object.assign(defines, { LUXE: '' }, cubeUVDefines(caseEnv()));
    if (LUXE.low) defines.LUXE_LOW = '';
  }
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.FrontSide,
    uniforms: U, defines,
    vertexShader: /* glsl */ `
      varying vec3 vWN; varying vec3 vWP; varying float vH; varying vec3 vOP;
      void main(){
        vH = position.y / ${DOME.H.toFixed(2)};
        vOP = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWP = wp.xyz; vWN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint, uW, uWR, uWU; uniform float uK, uFrost, uSTime; uniform vec4 uFootWarm;
      varying vec3 vWN; varying vec3 vWP; varying float vH; varying vec3 vOP;
      ${GLSL_NOISE}
      #ifdef LUXE
      uniform sampler2D uScene; uniform vec2 uRes; uniform float uHave;
      uniform sampler2D envMap; uniform mat3 uEnvRot; uniform float uRefr, uRim, uDisp, uDomeR; uniform vec3 uFootC;
      ${THREE.ShaderChunk.cube_uv_reflection_fragment}
      #endif
      ${ROOM_GLSL}
      void main(){
        vec3 n = normalize(vWN), v = normalize(cameraPosition - vWP);
        float ndv = clamp(dot(n, v), 0.0, 1.0);
        float fr = pow(1.0 - ndv, 4.0);
        float edge = smoothstep(0.12, 0.015, ndv);                 // 轮廓细边
        // 窗形柔光：反射方向落进一块弯曲的圆角窗里
        // 参考图的玻璃：高光都和罩子轮廓同心（像镜头后方一块弧形柔光箱的倒影），用视空间法线定位：
        //   rr = 离罩心的径向位置（0 正对镜头 → 1 轮廓），ang = 绕罩心的角度（左上 ≈ 2.3 弧度）
        vec3 nv = normalize((viewMatrix * vec4(n, 0.0)).xyz);
        float rr = length(nv.xy), ang = atan(nv.y, nv.x);
        // [glass·p26] 视空间反射方向（背景图绑在镜头上，房间反射也按镜头算）；厚玻璃：轮廓内侧一圈边带、罩脚一截（薄：读得出厚度即可）
        vec3 rvv = reflect(-normalize((viewMatrix * vec4(v, 0.0)).xyz), nv);
        vec3 room = uRoomOn > 0.5 ? roomAt(rvv) : vec3(0.0);
        float band = smoothstep(0.80, 0.965, rr) * (1.0 - smoothstep(0.978, 0.998, rr)) * uThick;
        float footB = smoothstep(0.045, 0.0, vH) * uFootK;
        float fl0 = (vH - 0.045) / 0.005, footLine = exp(-fl0 * fl0) * uFootK;   // 罩脚上沿一道细亮线
        float win1 = smoothstep(0.42, 0.0, abs(ang - 2.5));              // 主弧的角度窗（约 10 点钟）
        float win2 = smoothstep(0.6, 0.0, abs(ang - 2.3));
        float arc1 = smoothstep(0.085, 0.0, abs(rr - 0.78)) * win1;       // 宽一点的柔亮弧
        float arc1c = smoothstep(0.022, 0.0, abs(rr - 0.785)) * win1;     // 弧心更亮一线
        float arc2 = smoothstep(0.012, 0.0, abs(rr - 0.875)) * win2;      // 外侧一道细弧
        float hot = smoothstep(0.06, 0.0, abs(rr - 0.78)) * smoothstep(0.16, 0.0, abs(ang - 2.55));   // 弧中段一团最亮
        // 双层轮廓：外表面一道 + 内表面一道（玻璃厚度），左上更亮
        float topL = 0.55 + 0.45 * smoothstep(1.2, 0.0, abs(ang - 2.0));
        float rimO = smoothstep(0.965, 0.995, rr);
        float rimI = smoothstep(0.012, 0.0, abs(rr - 0.948)) * topL;
        float foot = smoothstep(0.05, 0.0, vH) * 0.35;
        float hl = arc1 * 0.26 + arc1c * 0.3 + hot * 0.35 + arc2 * 0.45 + rimI * 0.35;
        #ifdef GLOBE
        // [globe·r12] 照用户参考图：①左侧一道宽而柔的弧形高光（8 点半到 11 点，贴着轮廓内侧）+ 弧心一线；②顶左一个亮点（带一圈柔晕）；
        //   ③右缘一条细亮轮廓（1 点到 5 点）；④其余轮廓只留很淡的一圈。都按视空间法线定位：球面上 rr 就是到球心投影的半径比例
        {
          float dL = abs(mod(ang - 2.8 + 3.14159, 6.28318) - 3.14159);
          float winL = smoothstep(1.05, 0.25, dL);
          float gL = (rr - 0.875) / 0.06;
          float arcL = exp(-gL * gL) * winL;                                              // 宽柔弧
          float gC = (rr - 0.9) / 0.011;
          float arcLc = exp(-gC * gC) * smoothstep(0.55, 0.05, abs(mod(ang - 2.55 + 3.14159, 6.28318) - 3.14159));   // 弧心一线
          vec2 sp = nv.xy - 0.84 * vec2(cos(2.02), sin(2.02));
          float ds = dot(sp, sp);
          float spot = exp(-ds / 0.0005) + 0.3 * exp(-ds / 0.005);                       // 顶左亮点 + 柔晕
          float dR = abs(mod(ang + 0.35 + 3.14159, 6.28318) - 3.14159);
          float rimR = smoothstep(0.965, 0.99, rr) * smoothstep(1.15, 0.4, dR);           // 右缘细亮轮廓
          rimI = smoothstep(0.012, 0.0, abs(rr - 0.955)) * smoothstep(0.9, 0.2, abs(mod(ang - 2.2 + 3.14159, 6.28318) - 3.14159)) * 0.6;
          hl = arcL * 0.5 + arcLc * 0.34 + spot * 0.9 + rimR * 0.85 + rimI * 0.3;
          topL = 0.45 + 0.35 * smoothstep(1.4, 0.0, abs(ang - 2.0));
        }
        #endif
        #ifdef LUXE
        float a = rimO * 0.22 * topL + hl + foot * 0.4;            // 精装：整体菲涅尔改由真反射给，手画的弧光与内轮廓线保留（风格）
        #else
        float a = fr * 0.16 + rimO * 0.4 * topL + hl + foot;
        #endif
        a = a * mix(1.0, uHandK, uRoomOn) + footLine * 0.15;            // [glass·p26] 有房间反射时手画弧光留 60%（用户 12-09 拍板）
        hl += footLine * 0.3;
        vec3 col = mix(uTint, vec3(1.0, 0.96, 0.9), clamp(hl * 2.0 + rimO * 0.7 + foot, 0.0, 1.0));
        // 天将亮：罩脚一圈暖光（从底往上 35% 衰减），轮廓也带一点
        if (uFootWarm.w > 0.0) {
          float fw = uFootWarm.w * (smoothstep(0.38, 0.0, vH) * 0.55 + rimO * 0.25 * smoothstep(0.7, 0.0, vH));
          col = mix(col, uFootWarm.rgb, clamp(fw * 2.2, 0.0, 1.0));
          a += fw * 0.35;
        }
        // 小调盒：罩脚内壁一圈霜花蕾丝（高约 15%，顶边像蕨叶一样参差），带几颗冷闪点
        if (uFrost > 0.0) {
          float az = atan(vOP.z, vOP.x);
          float edge = 0.155 * uFrost + (vnoise(vec2(az * 22.0, 1.3)) - 0.5) * 0.05 + (vnoise(vec2(az * 70.0, 4.1)) - 0.5) * 0.025;
          float band = smoothstep(edge, edge - 0.025, vH);
          float fern = vnoise(vec2(az * 140.0 + vH * 30.0, vH * 90.0)) * 0.6 + vnoise(vec2(az * 330.0, vH * 260.0)) * 0.4;
          float lace = band * (0.35 + 0.65 * smoothstep(0.35, 0.75, fern)) * (0.55 + 0.45 * smoothstep(edge * 0.2, edge, vH));
          float spk = step(0.985, h12(floor(vec2(az * 260.0, vH * 220.0)))) * band * (0.5 + 0.5 * sin(uSTime * 2.1 + az * 50.0));
          col = mix(col, vec3(0.86, 0.93, 1.0), clamp(lace * 1.4, 0.0, 1.0));
          col += vec3(0.6, 0.75, 1.0) * spk * 1.4;
          a += lace * 0.42 * uFrost + spk * 0.5;
        }
        #ifdef LUXE
        if (uHave > 0.5) {
          // 屏幕空间折射：按视空间法线往罩心方向偏移采样（越近轮廓偏得越多 → 罩边把后面的石圈、岛缘推开放大）
          vec2 suv = gl_FragCoord.xy / uRes;
          float e = 1.0 - ndv;
          vec2 asp = vec2(uRes.y / uRes.x, 1.0);
          float lat = mix(0.4, 1.0, abs(nv.x) / max(rr, 1e-3));    // 左右轮廓弯得足，罩顶（俯视下大片掠射、经线铜铃在那）收着
          vec2 off = -nv.xy * asp * (e * e * uRefr + smoothstep(0.8, 1.0, rr) * uRim) * lat * min(uDomeR, 0.45);   // 特写时封顶
          // 薄壳偏移很小（轮廓处约 0.07 个罩半径，正面几乎为 0），不再按深度门控：原来的逐像素深度门控在叶片 / 经线的深度跳变处
          // 一个像素偏、一个不偏，就是草边毛边和罩顶铜弧残影（第八轮 tech §B）。也省掉每帧一次深度拷贝
          #ifdef LUXE_LOW
          float dsp = 0.0;
          #else
          float dsp = smoothstep(0.62, 0.9, e) * uDisp * lat;      // 只在轮廓边带做 RGB 三次采样（轻色散）
          #endif
          vec3 refr;
          if (dsp > 0.0) refr = vec3(texture2D(uScene, suv + off * (1.0 - dsp)).r, texture2D(uScene, suv + off).g, texture2D(uScene, suv + off * (1.0 + dsp)).b);
          else refr = texture2D(uScene, suv + off).rgb;
          // 吸收：底缘（厚处）和轮廓（光程长）只带一丝青绿（薄壳：不再染成一圈薄荷绿）
          refr *= mix(vec3(1.0), uFootC, clamp(smoothstep(0.05, 0.0, vH) * 0.5 + smoothstep(0.9, 1.0, rr) * 0.25, 0.0, 1.0));
          refr *= mix(vec3(1.0), vec3(0.6, 0.74, 0.69), band * 0.6);         // [glass·p26] 厚玻璃边带：压暗偏青
          refr *= mix(vec3(1.0), vec3(0.55, 0.72, 0.63), footB * 0.5);       //   罩脚：一丝青绿
          // Schlick（ior 1.5）反射：有房间图时采背景图（roomAt），否则同一张底座环境图（盒子坐标）
          float F = 0.04 + 0.96 * pow(e, 5.0);
          vec3 refl;
          if (uRoomOn > 0.5) refl = room * uEnvK;
          else refl = min(textureCubeUV(envMap, uEnvRot * reflect(-v, n), 0.1).rgb * uEnvK * 0.38, vec3(1.2));   // 正面只是淡淡的房间倒影，不抢岛
          #ifdef GLOBE
          refl *= mix(uRoomOn > 0.5 ? 0.6 : 0.06, 1.0, smoothstep(0.3, 0.85, e));   // [globe·r12] 平视时房间的灯带倒影正好横在球心（一道灰条压着岛）：正面的倒影再收，轮廓处照旧（真房间收得少）
          #endif
          float F2 = 2.0 * F / (1.0 + F);                                     // [glass·p26] 薄壳两个面
          vec3 g = uRoomOn > 0.5 ? refr * (1.0 - F2) + refl * F2 : mix(refr, refl, F) + refl * 0.03;
          g = mix(g, col, clamp(a, 0.0, 0.82));
          gl_FragColor = vec4(g, uK);
        } else gl_FragColor = thinGlass(col, (a + fr * 0.16), room, ndv, band, footB);
        #else
        gl_FragColor = thinGlass(col, a, room, ndv, band, footB);
        #endif
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const outer = new THREE.Mesh(geo, mat);
  outer.renderOrder = 10;
  outer.position.y = BASE_TOP;
  g.add(outer);
  g.userData.U = U;
  ROOM.U = U; applyRoom(U);                                    // [glass·p26] 换罩形重建后接着用当前房间
  if (luxe) {
    // 罩子画之前：拷一次帧缓冲；环境图（按背景换）与盒子转角跟上
    const _c = new THREE.Vector3();
    outer.onBeforeRender = (renderer, scene, camera) => {
      grabScene(renderer);
      // 罩子投影半径（屏幕高 = 1）：0.5 · RD / (罩心视深 · tan(fov/2))
      _c.set(0, DOME.globe ? DOME.c : DOME.H * 0.4, 0).applyMatrix4(outer.matrixWorld).applyMatrix4(camera.matrixWorldInverse);   // [globe·r12] 水晶球：球心、球半径
      U.uDomeR.value = camera.isPerspectiveCamera ? 0.5 * DOME.Req / (Math.max(1, -_c.z) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) : 0.37;
      U.envMap.value = caseEnv();
      U.uEnvRot.value.setFromMatrix4(outer.matrixWorld).transpose();
    };
  }
  if (LUXE.foot || LUXE.caustic) buildFoot(g);
  // 罩顶钮（第六轮 F）：坐在罩顶外表面，收住经线顶端；跟礼盒款金属
  const knob = buildKnob();
  knob.position.y = BASE_TOP + DOME.H - 0.03;
  knob.scale.setScalar(0.8 * Math.min(1, 0.85 + 0.15 * DOME.b));
  g.add(knob);
  g.userData.knob = knob;
}

/**
 * 精装（LUXE.foot）：罩脚一圈厚玻璃环（压罩边的玻璃底圈，上下两条亮边）；台面暖色焦散贴花另走 LUXE.caustic。
 * 第 1 阶段（R11，第八轮美术）：原来是一圈不透明的薄荷绿（像牙膏 / 玉）→ 改成透明玻璃：正对处几乎看不见，只在掠射的厚度边缘
 *   带一丝青绿、上沿一道细亮线；环也矮一点、薄一点（0.32 → 0.22 高）。焦散（像台面上的头发）默认关，只有 ?ff=luxeCaustic 才有。
 * 绿环在罩子之前画（renderOrder 9.5，写深度）：罩子的折射拷贝里有它（后侧的环透过罩子被折射），前侧的环挡住罩脚。
 */
function buildFoot(g) {
  const T = BASE_TOP;
  const FU = {};
  if (LUXE.foot) {
    const H0 = 0.22, wo = RD + 0.07, wi = RD - 0.03, rr = (wo - wi) / 2;
    const prof = [[wo, 0.0], [wo, H0 - rr]];
    for (let i = 1; i <= 8; i++) { const t = (i / 8) * Math.PI; prof.push([(wo + wi) / 2 + Math.cos(t) * rr, H0 - rr + Math.sin(t) * rr]); }
    prof.push([wi, 0.0]);
    const geo = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 200);
    const env = caseEnv();
    Object.assign(FU, { envMap: { value: env }, uEnvRot: { value: new THREE.Matrix3() }, uEnvK: { value: 1 }, uK: { value: 1 }, uTeal: { value: new THREE.Color('#bfe3d4') }, uH: { value: H0 } });
    const fm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: true, uniforms: FU, defines: env ? { ...cubeUVDefines(env), HAS_ENV: '' } : {},
      vertexShader: /* glsl */ `varying vec3 vWN; varying vec3 vWP; varying float vY;
        void main(){ vY = position.y; vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; vWN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTeal; uniform float uEnvK, uK, uH; uniform mat3 uEnvRot;
        #ifdef HAS_ENV
        uniform sampler2D envMap;
        ${THREE.ShaderChunk.cube_uv_reflection_fragment}
        #endif
        varying vec3 vWN; varying vec3 vWP; varying float vY;
        void main(){
          vec3 n = normalize(vWN), v = normalize(cameraPosition - vWP);
          float ndv = clamp(dot(n, v), 0.0, 1.0), e = 1.0 - ndv;
          float F = 0.04 + 0.96 * pow(e, 5.0);
          vec3 refl = vec3(0.0);
          #ifdef HAS_ENV
          refl = textureCubeUV(envMap, uEnvRot * reflect(-v, n), 0.05).rgb * uEnvK;
          #endif
          float top = smoothstep(0.72, 0.98, n.y) * smoothstep(uH * 0.55, uH * 0.9, vY);   // 上沿圆边：一道细亮线
          float graze = smoothstep(0.55, 0.95, e);                                          // 掠射的厚度边缘：一丝青绿
          vec3 col = refl * (F * 1.3 + top * 0.35) + uTeal * graze * 0.06;
          float a = clamp(0.03 + 0.22 * graze * graze + top * 0.28 + F * 0.4, 0.0, 0.6) * uK;
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }`,
    });
    const ring = new THREE.Mesh(geo, fm);
    ring.position.y = T + 0.02; ring.renderOrder = 9.5; ring.name = 'luxe-footRing';
    ring.onBeforeRender = () => { if (FU.envMap) FU.envMap.value = caseEnv(); FU.uEnvRot.value.setFromMatrix4(ring.matrixWorld).transpose(); };
    g.add(ring);
  }
  let CU = null;
  if (LUXE.caustic) {
    // 台面焦散：底座外一圈（台面在 BASE_TOP − BH − 0.012，look.js 的 FLOOR_Y）
    const c = causticMaterial({ r0: DOME.BR + 0.05, r1: DOME.BR + 5.5, dir: new THREE.Vector2(0.6, 0.8) });
    CU = c.U;
    const decal = new THREE.Mesh(new THREE.RingGeometry(DOME.BR + 0.05, DOME.BR + 5.5, 160, 1), c.mat);
    decal.rotation.x = -Math.PI / 2; decal.position.y = T - DOME.BH - 0.008; decal.renderOrder = -5; decal.name = 'luxe-caustic';
    decal.onBeforeRender = () => { CU.uTime.value = performance.now() / 1000; };
    g.add(decal);
  }
  g.userData.luxe = { foot: LUXE.foot ? FU : null, caustic: CU };
}

/** 罩脚内壁一圈薄雪：贴着玻璃堆起来的小雪坡（克制：矮、闪点少、略偏蓝） */
export function makeSnowRing() {
  const T = BASE_TOP;
  const prof = [[RI - 0.2, T + 0.06], [RI + 0.1, T + 0.1], [RI + 0.4, T + 0.11], [RD - 0.2, T + 0.15], [RD - 0.06, T + 0.2], [RD - 0.01, T + 0.13], [RD - 0.01, T]].map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(prof, 200);
  // 顶边起伏
  const p = geo.attributes.position, v = new THREE.Vector3();
  for (let k = 0; k < p.count; k++) {
    v.fromBufferAttribute(p, k);
    const a = Math.atan2(v.z, v.x);
    const n = Math.sin(a * 13.0) * 0.5 + Math.sin(a * 29.0 + 1.3) * 0.3 + Math.sin(a * 7.0 + 2.0) * 0.2;
    if (v.y > T + 0.01) v.y += n * 0.035 * ((v.y - T) / 0.2);
    p.setY(k, v.y);
  }
  geo.computeVertexNormals();
  const m = new THREE.MeshLambertMaterial({ color: PAL.snowA });
  const uRingSpark = { value: 0.3 };                       // 闪点强度（第六轮 F：一夜第 2 圈加倍；默认 0.3 = 原值）
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRingSpark = uRingSpark;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vOP; uniform float uRingSpark;\n${GLSL_NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float n = vnoise(vec2(atan(vOP.z, vOP.x) * 60.0, vOP.y * 20.0));
        diffuseColor.rgb *= mix(vec3(0.74, 0.8, 0.95), vec3(0.92, 0.94, 1.0), smoothstep(0.2, 0.9, n));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec2 c = floor(vec2(atan(vOP.z, vOP.x) * 160.0, vOP.y * 60.0)); totalEmissiveRadiance += vec3(0.8, 0.9, 1.0) * step(0.993, h12(c)) * uRingSpark; }`);
  };
  applyRamp(m, ROW.SNOW, { veg: 0.3, lumK: 0.6, lumRef: 0.85, ofs: -0.04, noPatch: true });
  const mesh = new THREE.Mesh(geo, m);
  mesh.receiveShadow = true;
  mesh.visible = DOME.glass;
  mesh.name = 'snowRing';
  mesh.userData.uRingSpark = uRingSpark;
  return mesh;
}

/**
 * 罩内飘雪：点精灵，慢落 + 横摆，限制在罩内。数量约为原来的 40%；三档大小（小 65%、中 27%、大 8%）；
 * 近大远暗（远侧半球只剩 30% 不透明）；落在画面中心的雪再淡一半，不遮主景。
 */
export function makeSnowfall(count) {
  const r = rng(91);
  const seed = new Float32Array(count * 4), size = new Float32Array(count);
  for (let k = 0; k < count; k++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r());
    seed.set([Math.cos(a) * d, Math.sin(a) * d, 0.2 + r() * 0.3, r()], k * 4);
    const t = r();
    // [globe·r12] 水晶球机位远了 ~1.35 倍（雪点小到 1–2 像素、大小看不出差别）：水晶球按参考放大、拉开三档（小 ~1.4 / 中 ~2.6 / 大 ~4.5 像素）
    size[k] = DOME.globe ? (t < 0.62 ? 0.04 + r() * 0.012 : t < 0.9 ? 0.075 + r() * 0.018 : 0.13 + r() * 0.035)
      : t < 0.65 ? 0.026 + r() * 0.008 : t < 0.92 ? 0.045 + r() * 0.01 : 0.075 + r() * 0.015;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 20);
  const uTime = { value: 0 };
  // 第六轮 F 追加（默认 = 原样）：uTimeOfs 时间偏移（look.js 积分出「落得快慢」而不跳位）、uSizeK 大小倍数、
  //   uFrac 显示的比例（按种子剔掉一部分 = 变稀）、uSparkle 闪点（少数雪片一闪一闪进泛光）
  const FX = { uTimeOfs: { value: 0 }, uSizeK: { value: 1 }, uFrac: { value: 1 }, uSparkle: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, defines: DOME.globe ? { GLOBE: '' } : {},
    // [globe·r12] uGc / uGR：水晶球的球心高度、球半径（uGR = 0 = 老形状，按超椭圆 uDH / uDP）
    uniforms: { uTime, uScale: { value: 600 }, uDH: { value: DOME.H }, uDP: { value: DOME.p }, uGc: { value: DOME.globe ? DOME.c : 0 }, uGR: { value: DOME.globe ? DOME.Rs : 0 }, ...FX },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed; attribute float aSize; uniform float uTime; uniform float uScale; uniform float uDH, uDP, uGc, uGR; varying float vA;
      uniform float uTimeOfs, uSizeK, uFrac, uSparkle; varying float vS;
      void main(){
        float H = uDH - 0.4;
        float tt = uTime + uTimeOfs;
        float y = H - mod(aSeed.w * H + tt * aSeed.z, H);
        float rmax = (uGR > 0.0 ? sqrt(max(0.0, uGR * uGR - (y - uGc) * (y - uGc)))                       // [globe·r12] 球面
          : ${RD.toFixed(2)} * pow(max(0.0, 1.0 - pow(clamp(y / uDH, 0.0, 1.0), uDP)), 1.0 / uDP)) - 0.35;   // 罩形（超椭圆）内半径
        vec2 xz = aSeed.xy * rmax;
        xz += vec2(sin(tt * 0.7 + aSeed.w * 30.0), cos(tt * 0.53 + aSeed.w * 17.0)) * 0.18;
        float l = length(xz); if (l > rmax) xz *= rmax / l;
        vec3 p = vec3(xz.x, y + ${BASE_TOP.toFixed(2)}, xz.y);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = max(1.5, uScale * aSize * uSizeK / -mv.z);
        // 远侧暗：以罩心深度为界
        float zc = -(modelViewMatrix * vec4(0.0, ${BASE_TOP.toFixed(2)} + uGc, 0.0, 1.0)).z;
        float Rq = max(uGR, ${RD.toFixed(2)});
        float far = clamp((-mv.z - zc + Rq * 0.6) / (Rq * 1.4), 0.0, 1.0);
        vec2 nd = gl_Position.xy / gl_Position.w;
        float centre = mix(uGR > 0.0 ? 0.75 : 0.5, 1.0, smoothstep(0.25, 0.8, length(nd * vec2(1.0, 1.25))));   // [globe·r12] 水晶球：画面中心是球上半截的深色空处，不必再压一半
        vA = smoothstep(0.0, 0.6, y) * smoothstep(H, H - 1.0, y) * mix(1.0, 0.3, far) * centre;
        float keep = step(fract(aSeed.w * 7.31 + aSeed.x * 3.7), uFrac);
        vA *= keep;
        float sw = max(0.0, sin(uTime * (2.0 + aSeed.z * 6.0) + aSeed.w * 61.0)); sw *= sw; sw *= sw; sw = sw * sw * sw;   // sin^12（不用 pow：ANGLE 上 pow(0,·) 可能出 NaN）
        vS = uSparkle * step(0.8, fract(aSeed.w * 37.17)) * sw;
        if (vS > 0.0) { vA = max(vA, keep * vS * 0.9 * smoothstep(0.0, 0.6, y)); gl_PointSize *= 1.0 + vS * 1.4; }
      }`,
    fragmentShader: /* glsl */ `
      varying float vA; varying float vS;
      void main(){ vec2 d = gl_PointCoord - 0.5;
        #ifdef GLOBE
        float l = length(d), a = smoothstep(0.5, 0.28, l) * 0.75 + smoothstep(0.3, 0.0, l) * 0.25;   // [globe·r12] 亮点：实心一点、边缘略柔
        gl_FragColor = vec4(vec3(0.94, 0.96, 1.0) * (1.0 + vS * 4.0), a * vA * 0.95);
        #else
        float a = smoothstep(0.5, 0.15, length(d)); gl_FragColor = vec4(vec3(0.86, 0.9, 0.97) * (1.0 + vS * 4.0), a * vA * 0.8);
        #endif
      }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  pts.userData.uTime = uTime;
  pts.userData.FX = FX;
  pts.name = 'snowfall';
  pts.visible = DOME.glass;
  return pts;
}

/**
 * 灯尘：每盏灯 72 粒（原来全场 36 粒），绕灯缓慢漂浮，分布半径随灯池半径 uPoolR。
 * update(time, pointScale, lamps)：lamps 为 vec4[4]（灯脚位置 xyz、强度 w），即 terrain.lampU.value
 */
export function makeLampMotes(perLamp = 72, poolR = 2.6) {
  const n = perLamp * 4;
  const r = rng(57);
  const seed = new Float32Array(n * 4), lamp = new Float32Array(n);
  for (let k = 0; k < n; k++) { seed.set([r(), r(), Math.sqrt(r()), r()], k * 4); lamp[k] = k % 4; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  geo.setAttribute('aLamp', new THREE.BufferAttribute(lamp, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 30);
  const U = {
    uTime: { value: 0 }, uScale: { value: 600 }, uPoolR: { value: poolR },
    uLamps: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -20, 0, 0)) },
    uC: { value: new THREE.Color('#ffc27a').multiplyScalar(2.2) },
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U,
    vertexShader: /* glsl */ `attribute vec4 aSeed; attribute float aLamp; uniform float uTime, uScale, uPoolR; uniform vec4 uLamps[4]; varying float vA;
      void main(){
        vec4 L = uLamps[0];
        if (aLamp > 0.5) L = uLamps[1];
        if (aLamp > 1.5) L = uLamps[2];
        if (aLamp > 2.5) L = uLamps[3];
        float a = aSeed.x * 6.283 + uTime * (0.08 + aSeed.y * 0.12);
        float r = 0.3 + aSeed.z * uPoolR;
        vec3 p = L.xyz + vec3(cos(a) * r, 0.2 + aSeed.w * 2.5 + sin(uTime * 0.6 + aSeed.x * 20.0) * 0.18, sin(a) * r);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = L.w > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = uScale * (0.03 + 0.035 * aSeed.y) / -mv.z;
        vA = L.w * (0.45 + 0.55 * sin(uTime * (1.2 + aSeed.z * 2.0) + aSeed.w * 30.0)) * smoothstep(uPoolR + 0.3, uPoolR * 0.3, r);
      }`,
    fragmentShader: `uniform vec3 uC; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(uC, smoothstep(0.5, 0.0, d) * max(vA, 0.0)); }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.renderOrder = 7;
  pts.userData.update = (t, scale, lamps) => {
    U.uTime.value = t; U.uScale.value = scale;
    for (let k = 0; k < 4; k++) { const v = lamps[k]; if (v) U.uLamps.value[k].copy(v); else U.uLamps.value[k].w = 0; }
  };
  pts.userData.U = U;
  pts.name = 'lampMotes';
  return pts;
}

/**
 * 切换罩形：原地重建底座与玻璃、更新飞雪范围；无罩时藏起罩脚雪圈和飞雪。
 * 调用方随后重刷示范场景（不规则岛的地形不同、立件放不放得下要重判）并重新适配全景。
 */
export function setDomeShape(name, { base, dome, snowfall, snowRing } = {}) {
  pickShape(name);
  const drop = (g) => { for (const o of [...g.children]) { g.remove(o); o.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); } };
  if (base) { drop(base); buildBase(base, ...base.userData.args); }
  if (dome) { drop(dome); buildDome(dome); }
  if (snowfall) { const u = snowfall.material.uniforms; u.uDH.value = DOME.H; u.uDP.value = DOME.p; u.uGc.value = DOME.globe ? DOME.c : 0; u.uGR.value = DOME.globe ? DOME.Rs : 0; snowfall.material.defines = DOME.globe ? { GLOBE: '' } : {}; snowfall.material.needsUpdate = true; snowfall.visible = DOME.glass; }
  if (snowRing) snowRing.visible = DOME.glass;
  return DOME.name;
}
