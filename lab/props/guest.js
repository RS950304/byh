// 小住客：小红狐（第六轮 M2·D2；设计稿 §5、W4、art.md；第七轮精装：lab/review/round7-质感/brief.md §2，参考 E 第 2 次）
//   两个姿态，不用骨骼：pose 0 蜷成一团睡（尾巴绕到身前盖住鼻子、闭眼）→ pose 1 坐起来听（前腿撑地、尾巴绕脚、睁眼）。
//   身体 = 形变目标（同一套部件按两个姿态各摆一次，morph 插值）；头 = 同一网格里 head=1 的顶点，在着色器里按 uniform 刚体转
//   （姿态之间 slerp，再叠「看向正在响的东西」）；耳朵、眼睛也是 uniform。一个网格、一个材质 = 1 次绘制 + 1 次阴影（阴影用同一套变换）。
//   不出声、不参加任何反应（KIND_ATTRS.guest = []）；一盒最多 1 只（G 管）。
//   尺寸：坐姿耳尖高约 1.13（岛直径 8.2%），蜷着约 0.50 高（第七轮放宽：馒头形）、0.94 长。
//
// 第七轮精装（只动建模和这一种立件的着色，状态接口不变）：
//   - 轮廓：楔形头（宽额 + 外扫圆颊毛 + 收尖的吻；整个头 ×1.15、偏圆、吻短一点）、V 形白围兜（下巴 → 胸口，不再是两团白腮）、
//     圆杏仁眼（上眼线缓弧、不挑眼角）+ 一粒暖白高光、耳 ×1.2 耳背深、胸是上宽下收的蛋形（收腰）、lump 起伏 0.05 → 0.03、
//     前腿短 15%、一根管到底只有下 40% 黑袜、尾巴中段最粗两头收 + 3–4 节起伏 + 白尖占 20%、蜷姿团成更高更圆的馒头。
//   - 顺毛笔触：每个部件建模时顺手算一套「毛向坐标」aFur.xy（沿毛 u、横毛 v，模型单位弧长；球 = 从毛根极点放射的经线，
//     管 = 沿曲线），着色时用它采样同一张笔触贴图（细笔一层 + 大笔一层），不再用三平面 —— 笔顺着毛走。
//     白 / 黑两块色（围兜、尾尖、袜、耳背）不再拆部件，用 aFur.zw 遮罩在着色里换色阶行，分界被笔触推得毛糙（像一笔一笔的毛边）。
//     贴图有 mip：远了细笔自动平均掉，只剩色块，不会变噪点。程序仍是一份（缓存键 'prop-guest|d2st:1|fox:1'，只有小住客用）。
import * as THREE from 'three';
import { PropKit, lathe, sweep, lumpSphere, TRS, ROW, groundAO } from './kit.js';
import { stateMaterial, stateDepthMaterial, tag, finishTags, ST_OP, setHead, localAim, wrapA, clamp01, smooth01 } from './stateFx.js';

const S = 1.1;                        // 整体缩放（建模单位 → 立件本地）
const TAU = Math.PI * 2;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// 两个姿态的身体摆法（同一套部件、同样顺序，只换位置/朝向/曲线）
const POSE = {
  curl: {
    hips: { c: [-0.13, 0.195, -0.07], s: [1.05, 0.82, 1.02], r: [0, 0.3, 0] },
    chest: { c: [0.1, 0.19, 0.02], s: [1.12, 1.3, 0.95], r: [0, 0.75, -Math.PI / 2] },
    leg: [[V(0.08, 0.15, 0.05), V(0.11, 0.1, 0.11), V(0.13, 0.07, 0.17)], [V(0.15, 0.15, -0.03), V(0.18, 0.1, 0.03), V(0.2, 0.07, 0.09)]],
    paw: [[0.135, 0.055, 0.19], [0.205, 0.055, 0.11]],
    foot: [[-0.1, 0.1, 0.02], [-0.2, 0.1, -0.04]],
    tail: [V(-0.33, 0.17, -0.11), V(-0.41, 0.165, 0.1), V(-0.26, 0.165, 0.3), V(0.0, 0.17, 0.37), V(0.24, 0.175, 0.31)],
  },
  sit: {
    hips: { c: [0, 0.235, -0.11], s: [1.04, 0.92, 1.1], r: [0, 0, 0] },
    chest: { c: [0, 0.448, 0.045], s: [0.94, 1.32, 0.92], r: [0.2, 0, 0] },
    leg: [[V(-0.072, 0.395, 0.118), V(-0.077, 0.215, 0.155), V(-0.08, 0.05, 0.168)], [V(0.072, 0.395, 0.118), V(0.077, 0.215, 0.155), V(0.08, 0.05, 0.168)]],
    paw: [[-0.08, 0.03, 0.2], [0.08, 0.03, 0.2]],
    foot: [[-0.17, 0.035, 0.04], [0.17, 0.035, 0.04]],
    tail: [V(0, 0.14, -0.33), V(0.25, 0.1, -0.27), V(0.34, 0.09, -0.02), V(0.24, 0.08, 0.22), V(0.02, 0.07, 0.31)],
  },
};
// 头的两个姿态（头本地：支点 = 颈，朝 +z）：T = 颈在身上的位置；base = 姿态朝向
const HEAD = {
  curl: { T: V(0.23, 0.215, 0.2), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.28, -1.25, 0.42, 'YXZ')) },
  sit: { T: V(0, 0.635, 0.12), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, 0, 0, 'YXZ')) },
};

const FUR = { row: ROW.FABRIC, ofs: 0.22, gloss: 0.04 };
const CREAM = { row: ROW.WHITE, ofs: 0.04, gloss: 0.03 };
const SOCK = { row: ROW.IRON, ofs: 0.1, gloss: 0.15 };

// —— 毛向坐标 ——
// 每个部件给一个 perVert(j, p) → [u 沿毛弧长, frac 绕向 0..1（接缝在 0/1）, per 绕一圈的弧长, 白, 黑]（j = 原始顶点号，p = 部件本地坐标）。
// kit.add 会转成非索引几何（顺序 = index 数组），这里按同一顺序写 aFur，并逐三角形把跨接缝的 frac 解缠（不然接缝那一条三角形会糊）。
function addFur(kit, geo, t, M, perVert) {
  const P = geo.attributes.position, nV = P.count, d = new Float32Array(nV * 5), p = new THREE.Vector3();
  for (let j = 0; j < nV; j++) { p.fromBufferAttribute(P, j); d.set(perVert(j, p), j * 5); }
  const idx = geo.index ? geo.index.array : null;
  const g = kit.add(geo, t, M);
  const n = g.attributes.position.count, a = new Float32Array(n * 4), fr = [0, 0, 0];
  for (let i0 = 0; i0 < n; i0 += 3) {
    let mx = -1, sum = 0, cnt = 0;
    for (let c = 0; c < 3; c++) { const j = idx ? idx[i0 + c] : i0 + c; fr[c] = d[j * 5 + 1]; if (fr[c] >= 0) mx = Math.max(mx, fr[c]); }
    for (let c = 0; c < 3; c++) if (fr[c] >= 0) { if (mx - fr[c] > 0.5) fr[c] += 1; sum += fr[c]; cnt++; }
    for (let c = 0; c < 3; c++) {
      const i = i0 + c, j = idx ? idx[i] : i;
      const f = fr[c] >= 0 ? fr[c] : cnt ? sum / cnt : 0;   // frac < 0 = 管端盖的中心点：取同三角形另两点的平均
      a[i * 4] = d[j * 5]; a[i * 4 + 1] = f * d[j * 5 + 2]; a[i * 4 + 2] = d[j * 5 + 3]; a[i * 4 + 3] = d[j * 5 + 4];
    }
  }
  g.setAttribute('aFur', new THREE.BufferAttribute(a, 4));
  return g;
}
/** 球形部件：毛从极点 pole 放射（沿经线），接缝在 −seam 方向（藏到底下/背后）；mask(q 单位球坐标) → [白, 黑] */
function lumpFur(R, sM, pole, seam, mask = null) {
  const a = pole.clone().normalize(), b = seam.clone().addScaledVector(a, -seam.dot(a)).normalize().negate(), c = new THREE.Vector3().crossVectors(a, b), q = new THREE.Vector3();
  return (j, p) => {
    q.copy(p).divideScalar(R);
    const nn = q.clone().normalize();
    const th = Math.acos(Math.max(-1, Math.min(1, nn.dot(a))));
    const m = mask ? mask(q) : [0, 0];
    return [th * R * sM, (Math.atan2(nn.dot(c), nn.dot(b)) / TAU + 1) % 1, TAU * R * sM * 0.9, m[0], m[1]];
  };
}
/** 扫掠管：u = 沿曲线弧长，绕向接缝放在 −N（截面「下方」）；mask(s 0..1, k 截面角号) → [白, 黑] */
function tubeFur(curve, segs, radial, rw, rh, mask = null) {
  const L = curve.getLength(), ring = (segs + 1) * radial;
  return (j) => {
    const cap = j >= ring, s = cap ? (j - ring) : Math.floor(j / radial) / segs, k = j % radial;
    const m = mask ? mask(s, k) : [0, 0];
    return [s * L, cap ? -1 : ((k / radial - 0.75) % 1 + 1) % 1, Math.PI * (rw(s) + rh(s)), m[0], m[1]];
  };
}
/** 车削件：u = 沿轴（本地 y），接缝在 shift 处；mask(p, r 本行半径, y) → [白, 黑] */
function latheFur(profile, segs, shift = 0, sM = 1, mask = null) {
  return (j, p) => {
    const row = Math.floor(j / segs), [r, y] = profile[row], k = j % segs;
    const m = mask ? mask(p, r, y) : [0, 0];
    return [y * sM, ((k / segs - shift) % 1 + 1) % 1, TAU * Math.max(r, 0.004) * sM, m[0], m[1]];
  };
}
const ramp = (sd, w) => sat(0.5 + sd / w);   // 有符号距离 → 0..1 遮罩（0.5 = 分界；在着色里被笔触推毛）

function body(kit, P, low) {
  const D = low ? 2 : 3;
  const lump = (rad, seed, det = D) => lumpSphere(rad, { detail: det, amp: 0.03, freq: 1.5, seed });
  const at = (o) => TRS(...o.c, ...o.r, ...o.s);
  const aoG = groundAO(0.16, 0.16);
  // 臀：毛从前上（接胸处，两个姿态都埋在胸里）往后下顺，汇到臀尖下方（贴地 / 尾根挡着）；接缝在底下
  addFur(kit, lump(0.25, 11), { ...FUR, ao: aoG }, at(P.hips), lumpFur(0.25, 1.0, V(0, 0.4, 0.92), V(0, -1, 0.4)));
  // 胸：上宽下收的蛋形（收腰）；毛从颈往下；V 形白围兜（前面、上宽下尖）
  const chest = lump(0.17, 12, low ? 3 : 4);
  { const Pp = chest.attributes.position; for (let i = 0; i < Pp.count; i++) { const y = Pp.getY(i) / 0.17, k = 1 + 0.1 * y - 0.06 * y * y; Pp.setX(i, Pp.getX(i) * k); Pp.setZ(i, Pp.getZ(i) * (1 + 0.06 * y)); } chest.computeVertexNormals(); }
  addFur(kit, chest, { ...FUR, ofs: 0.2, ao: aoG }, at(P.chest), lumpFur(0.17, 1.1, V(0, 1, 0.15), V(0, 0, -1), (q) => {
    const w = 0.06 + 0.5 * (q.y + 0.42);                       // 围兜半宽：胸口下方收成尖，往上张开接下巴
    const zc = 0.05 - 0.45 * sstep(0.35, 1.0, q.y);             // 胸口上段往两侧包（接颈下的白和颊毛）
    return [ramp(Math.min(w - Math.abs(q.x), (q.z - zc) * 1.6, 0.95 - q.y + 0.4), 0.22), 0];
  }));
  // 前腿：肩 → 爪一根管，上粗下细；只有下 40% 是黑袜
  for (let k = 0; k < 2; k++) {
    const crv = new THREE.CatmullRomCurve3(P.leg[k]);
    const segs = low ? 5 : 7, radial = low ? 6 : 8, rw = (s) => 0.044 - 0.016 * s + 0.006 * Math.sin(Math.PI * s), rh = rw;
    const L = crv.getLength();
    addFur(kit, sweep(crv, { segs, radial, rw, up: V(0, 0, 1) }), { ...FUR, ofs: 0.16, ao: aoG }, null,
      tubeFur(crv, segs, radial, rw, rh, (s) => [0, ramp((s - 0.74) * L, 0.06)]));
    addFur(kit, lumpSphere(0.046, { detail: 1, amp: 0.06, seed: 20 + k, squashY: 0.62 }), { ...SOCK, ao: aoG }, TRS(...P.paw[k], 0, 0, 0, 1, 1, 1.3), lumpFur(0.046, 1, V(0, 1, 0), V(0, -1, 0.01)));
    addFur(kit, lumpSphere(0.062, { detail: 1, amp: 0.06, seed: 22 + k, squashY: 0.5 }), { ...SOCK, ofs: 0.06, ao: aoG }, TRS(...P.foot[k], 0, 0, 0, 0.8, 1, 1.4), lumpFur(0.062, 1, V(0, 1, 0), V(0, -1, 0.01)));
  }
  // 尾巴：根细 → 中段最粗（≈ 身宽 0.7）→ 尖收成尖；叠 3–4 节起伏（几大笔毛）；白尾尖占尾长 20%（遮罩，边被笔触推毛）
  const tc = new THREE.CatmullRomCurve3(P.tail);
  const prof = (s) => {
    const base = s < 0.45 ? 0.4 + 0.6 * Math.sin((Math.PI / 2) * (s / 0.45)) : s < 0.88 ? 1 - 0.62 * sstep(0.45, 0.88, s) : 0.38 * Math.pow(Math.max(0, 1 - (s - 0.88) / 0.12), 0.75) + 0.02;
    return base * (1 + 0.06 * Math.sin(s * TAU * 3.5 + 0.6));
  };
  const trw = (s) => 0.14 * prof(s), trh = (s) => 0.108 * prof(s);
  const tsegs = low ? 16 : 26, trad = low ? 8 : 12, TL = tc.getLength();
  addFur(kit, sweep(tc, { segs: tsegs, radial: trad, rw: trw, rh: trh }), { ...FUR, ofs: 0.12, ao: aoG }, null,
    tubeFur(tc, tsegs, trad, trw, trh, (s) => [ramp((s - 0.8) * TL, 0.09), 0]));
}

function head(kit, low) {
  const H = { head: 1 };
  // 整个头 ×1.15（绕颈支点）：大一点、软一点（坐姿近景读「可爱」而不是「精」）
  const HS = 1.15, hm = (M) => new THREE.Matrix4().makeScale(HS, HS, HS).multiply(M), hp = (v) => v.clone().multiplyScalar(HS).toArray();
  // 头骨：宽额、偏圆；毛从鼻尖往后放射。
  // 白：整个下颌连两侧腮（眼下留一道橘），往后包到颈下 —— 和颊毛、胸前 V 形围兜连成一片（第 1 阶段：原来只有下巴前面白，
  //   两团颊毛和围兜之间隔着橘色，正面像两撇小胡子）
  const SK = [1.08, 0.92, 1.0];
  tag(addFur(kit, lumpSphere(0.13, { detail: low ? 3 : 4, amp: 0.02, seed: 41 }), { ...FUR, ofs: 0.2 }, hm(TRS(0, 0.1, 0.0, 0, 0, 0, ...SK)), lumpFur(0.13, HS, V(0, 0, 1), V(0, -1, -0.3), (q) => {
    const n = q.clone().normalize();
    return [ramp(Math.min(-0.36 + 0.4 * n.z - n.y, (n.z + 0.5) * 1.2), 0.2), 0];
  })), H);
  // 吻：略往下的锥；上半橘、下半白；鼻头一颗亮黑。
  // 第 1 阶段（第八轮美术「吻部偏短偏圆，侧面像小狗」）：长 0.191 → 0.22（+15%），前半段收得更快、鼻尖收尖，鼻头小一号
  const snP = [[0.07, 0], [0.067, 0.035], [0.058, 0.08], [0.045, 0.13], [0.03, 0.172], [0.016, 0.202], [0.006, 0.216], [0.0, 0.22]];
  const snSeg = low ? 10 : 14;
  tag(addFur(kit, lathe(snP, snSeg), { ...FUR, ofs: 0.22 }, hm(TRS(0, 0.0705, 0.045, Math.PI / 2 + 0.1, 0, 0, 1, 1, 0.78)), latheFur(snP, snSeg, 0.25, HS, (p, r) => [ramp(p.z / Math.max(r, 0.01) - 0.05, 0.5), 0])), H);
  tag(kit.add(lumpSphere(0.02, { detail: 2, amp: 0 }), { row: ROW.IRON, ofs: -0.05, gloss: 0.9 }, hm(TRS(0, 0.0505, 0.259, 0, 0, 0, 1.12, 0.85, 0.95))), H);
  // 颊毛：每侧 2 撮水滴形软毛（前圆后收），从腮往后下扫向颈下（接围兜），奶白。
  // 第 1 阶段：原来两撮又大又往外鼓（r 0.05 / 0.04、朝外 0.5），正面读成两团小胡子、3/4 侧贴在眼下像浣熊的白脸 →
  //   缩小、压低、贴脸，方向改成往后下（和下颌的白连成一片，一笔扫到胸口）
  const TUFTS = [[0.08, 0.052, 0.035, 0.36, -0.46, -0.81, 0.038, 1.05, 51], [0.074, 0.022, 0.01, 0.3, -0.78, -0.55, 0.032, 0.95, 53]];
  for (const sx of [-1, 1]) for (const [x, y, z, dx, dy, dz, r, L, sd] of TUFTS) {
    const tg = lumpSphere(1, { detail: low ? 1 : 2, amp: 0.03, seed: sd });
    { const Pp = tg.attributes.position; for (let i = 0; i < Pp.count; i++) { const v = Pp.getY(i), k = v > 0 ? Math.pow(Math.max(0, 1 - v), 0.55) * (1 + 0.45 * v) : 1; Pp.setX(i, Pp.getX(i) * k); Pp.setZ(i, Pp.getZ(i) * k); Pp.setY(i, v > 0 ? v * 1.35 : v); } tg.computeVertexNormals(); }
    const M = new THREE.Matrix4().compose(V(sx * x, y, z), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), V(sx * dx, dy, dz).normalize()), V(r, r * L, r * 0.85));
    tag(addFur(kit, tg, { ...CREAM, ofs: 0.04 }, hm(M), lumpFur(1, r * 1.2 * HS, V(0, -1, 0), V(0, 0, -1))), H);
  }
  // 耳：×1.2 的三角锥（外橘、耳背深棕黑、耳尖黑），内耳奶白；支点在耳根，ear 参数在着色器里竖/贴
  const earP = [[0.064, 0], [0.05, 0.07], [0.028, 0.135], [0.0, 0.19]], inP = [[0.042, 0], [0.03, 0.065], [0.0, 0.14]];
  for (const sx of [-1, 1]) {
    const base = V(sx * 0.074, 0.172, -0.01);
    const M = TRS(base.x, base.y, base.z, -0.12, 0, -sx * 0.3);
    const E = { head: 1, op: ST_OP.EAR, seq: sx };
    tag(addFur(kit, lathe(earP, 8), { ...FUR, ofs: 0.14 }, hm(M.clone().multiply(TRS(0, 0, 0, 0, 0, 0, 1, 1, 0.5))), latheFur(earP, 8, 0.75, HS, (p, r, y) =>
      [0, Math.max(ramp(-p.z / Math.max(r, 0.01) + 0.15, 0.4), ramp(y - 0.128, 0.03))])), E, hp(base));
    tag(addFur(kit, lathe(inP, 6), { ...CREAM, ofs: -0.04 }, hm(M.clone().multiply(TRS(0, 0.012, 0.02, 0, 0, 0, 1, 1, 0.3))), latheFur(inP, 6)), E, hp(base));
  }
  // 眼：圆一点的杏仁（上眼线是一道缓弧、下眼线平一点，不挑眼角），贴着头骨表面朝外；左上前方一粒暖白高光（不发光，取 WHITE 行顶端）
  //     闭眼：两道向下弯的细线
  for (const sx of [-1, 1]) {
    const c = V(sx * 0.068, 0.108, 0.115);
    const R = [-0.06, sx * 0.48, 0];
    const EO = { head: 1, op: ST_OP.EYE_OPEN };
    const al = lumpSphere(1, { detail: 2, amp: 0 });
    { const Pp = al.attributes.position; for (let i = 0; i < Pp.count; i++) { const x = Math.abs(Pp.getX(i)), y = Pp.getY(i); Pp.setY(i, y > 0 ? y * (1 - 0.22 * x) : y * 0.78 * (1 - 0.4 * x)); } al.computeVertexNormals(); }
    const Me = TRS(c.x, c.y, c.z, ...R, 0.036, 0.026, 0.0125);   // 第 1 阶段：眼珠薄一点（0.016 → 0.0125），侧看不再是一颗凸起的黑珠 + 一圈阴影（浣熊感）
    tag(kit.add(al, { row: ROW.IRON, ofs: -0.1, gloss: 1.0 }, hm(Me)), EO, hp(c));
    const hl = V(-sx * 0.32, 0.4, 0.97).applyMatrix4(Me);
    tag(kit.add(lumpSphere(0.0052, { detail: 1, amp: 0 }), { row: ROW.WHITE, ofs: 0.8 }, hm(TRS(hl.x, hl.y, hl.z))), EO, hp(c));
    const arc = new THREE.QuadraticBezierCurve3(V(-0.032, 0.006, 0), V(0, -0.012, 0.006), V(0.032, 0.006, 0));
    tag(kit.add(sweep(arc, { segs: 7, radial: 4, rw: 0.0048 }), { row: ROW.IRON, ofs: -0.02 }, hm(TRS(c.x, c.y, c.z + 0.008, ...R))), { head: 1, op: ST_OP.EYE_SHUT }, hp(c));
  }
}

function buildKit(P, low) {
  const kit = new PropKit();
  body(kit, P, low);
  head(kit, low);
  for (const g of kit.parts) if (!g.attributes.aFur) g.setAttribute('aFur', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4), 4));
  return finishTags(kit);
}

// —— 小住客自己的着色（接在 kit / stateFx 之后，只有这一种立件用 → 缓存键加 '|fox:1'，同种所有实例共用一份程序）——
//   笔触：aFur 坐标采样同一张笔触贴图两次（细笔 + 大笔），代替三平面；遮罩：白 / 黑两块按 aFur.zw 换色阶行，分界被笔触推毛
const FOX_FRAG = /* glsl */ `
varying vec4 vFur;
uniform vec4 uFurTile;   // (细笔 沿毛, 横毛, 大笔 沿毛, 横毛)：每单位弧长几张贴图
uniform vec4 uFurMask;   // (分界半宽, 白边被笔推多少, 黑边被笔推多少, 细笔在短笔通道里占比)
uniform vec2 uFurOfs;    // 白、黑相对毛色的光量偏移
vec3 furBrush() {
  vec3 f = texture2D(uBrushTex, vFur.xy * uFurTile.xy + vec2(0.31, 0.07)).rgb;
  vec3 c = texture2D(uBrushTex, vFur.xy * uFurTile.zw + vec2(0.63, 0.41)).rgb;
  return mix(vec3(0.5, 0.5, 0.0), vec3(c.r, mix(c.g, f.g, uFurMask.w), max(f.b, c.b * 0.8)), uBrushOn);
}
vec3 furCol(float row, float Lx, vec2 m) {
  vec3 c = shadeRamp(row, Lx);
  c = mix(c, shadeRamp(ROW_WHITE, Lx + uFurOfs.x), m.x);
  return mix(c, shadeRamp(ROW_IRON, Lx + uFurOfs.y), m.y);
}
`;
function foxShader(mat) {
  const FU = {
    uFurTile: { value: new THREE.Vector4(1 / 0.5, 1 / 0.2, 1 / 1.05, 1 / 0.9) },
    uFurMask: { value: new THREE.Vector4(0.07, 0.5, 0.42, 0.62) },
    uFurOfs: { value: new THREE.Vector2(-0.2, -0.14) },
  };
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  const must = (s, a, b) => { if (!s.includes(a)) throw new Error('guest fox shader: 找不到 ' + a.slice(0, 50)); return s.replace(a, b); };
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, FU);
    sh.vertexShader = must(must(sh.vertexShader, '#include <common>', '#include <common>\nattribute vec4 aFur; varying vec4 vFur;'), 'void main() {', 'void main() {\n  vFur = aFur;');
    let f = sh.fragmentShader;
    f = must(f, 'void main() {', FOX_FRAG + '\nvoid main() {');
    f = must(f, 'vec3 bb = brushTri(vObj, normalize(vObjN), uBrushTile, uBrushAng);', `vec3 bb = furBrush();
  float fS = bb.g - 0.5;
  vec2 fm = smoothstep(vec2(0.5 - uFurMask.x), vec2(0.5 + uFurMask.x), vFur.zw + vec2(fS * uFurMask.y + (bb.r - 0.5) * 0.12, fS * uFurMask.z));`);
    f = must(f, 'sc = shadeRamp(row, L);', 'sc = furCol(row, L, fm);');
    f = must(f, 'brushDry(sc, shadeRamp(row, L + uBrushDryLift + 0.1 * lit)', 'brushDry(sc, furCol(row, L + uBrushDryLift + 0.1 * lit, fm)');
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => prevKey.call(mat) + '|fox:1';
  mat.userData.FU = FU;
  return mat;
}

export function buildGuest({ seed = 1, low = false } = {}) {
  void seed;
  const mat = foxShader(stateMaterial('guest', {
    term: 0.82, floor: 0.06, gain: 1.5, mottle: 0.035, bands: 0.55,
    // 毛：顺毛笔（aFur 坐标，tile / ang 不用）；交界被笔推得软；受光偶尔偏 BRASS（金橘），背光少量偏冷 —— 紫只在暗面里
    brush: { jit: 0.34, stroke: 0.1, dry: 0.26, dryLift: 0.16, tintMot: 0, temper: [ROW.BRASS, ROW.CLIFF, 0.16, 0.2] },
  }));
  const kc = buildKit(POSE.curl, low), ks = buildKit(POSE.sit, low);
  const mesh = kc.build(mat);
  const sit = ks.build(mat).geometry;
  const geo = mesh.geometry;
  geo.morphAttributes.position = [sit.attributes.position];
  geo.morphAttributes.normal = [sit.attributes.normal];
  geo.boundingSphere = new THREE.Sphere(V(0, 0.45, 0.05), 0.85);   // 头的顶点存在头本地，自动包围不准，手给
  mesh.updateMorphTargets();
  mesh.scale.setScalar(S);
  const SU = mat.userData.SU;
  mesh.customDepthMaterial = stateDepthMaterial(SU);
  const g = new THREE.Group();
  g.add(mesh);

  const state = { pose: 0, ear: 0.35, headYaw: 0, headPitch: 0 };
  const _T = new THREE.Vector3(), _q = new THREE.Quaternion(), _from = new THREE.Vector3();
  const apply = () => {
    const p = smooth01(state.pose);
    mesh.morphTargetInfluences[0] = p;
    _T.lerpVectors(HEAD.curl.T, HEAD.sit.T, p);
    _q.slerpQuaternions(HEAD.curl.q, HEAD.sit.q, p);
    // 看的范围：坐着 ±100°、仰俯 ±0.5；蜷着只抬一点（睡眼惺忪地瞟一下）
    const yawLim = 0.35 + 1.4 * p, pitLim = 0.15 + 0.35 * p;
    const yaw = Math.max(-yawLim, Math.min(yawLim, state.headYaw)), pit = Math.max(-pitLim, Math.min(pitLim, state.headPitch));
    setHead(SU, { yaw, pitch: pit, base: _q, T: _T, P: new THREE.Vector3() });
    SU.uSt2.value.x = p;
    SU.uSt2.value.y = clamp01(state.ear);
  };
  g.userData = {
    type: 'guest',
    height: 1.15,
    silent: true,
    parts: { head: null, ears: null },   // 虚拟件：头、耳由 uniform 驱动（applyState / lookAt）
    state,
    applyState(partial = {}) { for (const k in partial) if (k in state) state[k] = partial[k]; apply(); return state; },
    /**
     * 看向世界坐标里的一点（正在响的东西）；null = 回正。k = 这一帧往目标靠多少（0..1，每帧调用时传 1 − exp(−dt·6) 一类的值）
     * 返回实际用的 { yaw, pitch }（已按姿态限幅）
     */
    lookAt(target, k = 1) {
      let yaw = 0, pitch = 0;
      if (target) {
        _from.lerpVectors(HEAD.curl.T, HEAD.sit.T, smooth01(state.pose)).multiplyScalar(S).add(V(0, 0.1 * S, 0));
        ({ yaw, pitch } = localAim(g, target, _from));
      }
      state.headYaw += wrapA(yaw - state.headYaw) * k;
      state.headPitch += (pitch - state.headPitch) * k;
      apply();
      return { yaw: state.headYaw, pitch: state.headPitch };
    },
    // 过线（它自己不出声，music 照样发 prop 事件 silent:true）：竖起耳朵、头轻轻一点
    actions: {
      cross(u) {
        const e = u >= 1 ? 0 : Math.sin(Math.PI * Math.min(1, u * 1.6));
        SU.uSt2.value.y = clamp01(Math.max(state.ear, e));
        if (u >= 1) apply();
      },
    },
  };
  apply();
  return g;
}

// [sq3] 陪伴松鼠（src/v2/companion/squirrel.js）共用小狐狸的顺毛着色与毛向坐标：同一缓存键 'prop-guest|d2st:1|fox:1' → 不新增着色程序
export { foxShader, addFur, lumpFur, latheFur };
