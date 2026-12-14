// 陪伴角色：底座台面上的雪地松鼠（12-03 用户：「小田鼠不合适，就是雪地松鼠吧（魔王松鼠）」）。
// [sq3] 12-03 第三版（用户：「松鼠本身要很精美，至少达到之前codex的狐狸的参考图的状态」「动态动作也要自然，比如毛，比如爪子，比如形体」）
//   参考 = lab/review/round11-松鼠/refs/松鼠_近景.png、松鼠_三姿态.png；质感对标岛上的小狐狸（lab/props/guest.js）。
//
//   着色：和小狐狸同一套顺毛笔触 —— foxShader(stateMaterial('guest'))，缓存键 'prop-guest|d2st:1|fox:1'，每个网格正好 1 个形变目标
//         （位置 + 法线，和小狐狸的蜷 / 坐形变同一种程序变体）→ 0 个新着色程序；阴影用 stateDepthMaterial（'d2st-depth:1' 形变变体，也已在）。
//         毛向坐标 aFur.xy（沿毛 / 横毛）让笔触顺着毛走；aFur.zw = 白 / 黑遮罩（肚皮、下巴、眼圈、尾巴霜边 / 耳簇、爪尖），分界被笔触推毛。
//         毛色：PATH 行（暗端紫、中段暖灰褐、亮端奶米）；白 = WHITE 行，黑 = IRON 行（光量偏移是本实例自己的 uniform）。
//   网格只有 3 个（各 1 次绘制 + 1 次投影）：
//     body  （臀部的子）：躯干 + 大后腿 + 胸前围兜 + 颈毛；形变目标 = 吸气（胸腹往外鼓一点）
//     head  （颈的子）  ：头骨 + 吻 + 鼻 + 嘴 + 颊毛 + 眼（睁 / 闭，着色器里按 uSt2.x 眨）+ 耳 & 耳簇（着色器里按 uSt2.y 抖）+ 鼻头（uSt0.x 抽）；
//                         形变目标 = 嚼（下颌往下、颊鼓）
//     limbs （root 的子，CPU 蒙皮）：大尾巴 + 两只前爪（上臂到爪尖一根连续的管，肘处两骨平滑过渡）+ 两只后脚（脚踝连进大腿）+ 松果。
//            尾巴 = 一整条脊线上 24 个采样骨；弯曲连续地分布在整条脊线上（不是几节香肠），外面一圈两头尖的毛撮（轮廓一缕一缕），
//            法线取「包络法线」（尾巴读成一整团光滑的体积，轮廓毛糙）。几何先 mergeVertices 回索引 → CPU 每帧只算几千个顶点。
import * as THREE from 'three';
import { mergeVertices } from '../../../lab/mergeVerts.js';   // [p24·加载] three 原版的同式快算（逐位相同，tests/merge-verts.test.js）
import { PropKit, lathe, sweep, lumpSphere, TRS, ROW, noise3 } from '../../../lab/props/kit.js';
import { stateMaterial, stateDepthMaterial, tag, finishTags, ST_OP } from '../../../lab/props/stateFx.js';
import { foxShader, addFur, lumpFur, latheFur } from '../../../lab/props/guest.js';
import { SCULPT, prepHead, prepTorso, prepTail, sqShader, FACE, rayMesh } from './sculpt.js';   // [sq4] N4D 雕刻的头 + 暂用躯干、松鼠自己的着色层

// —— 骨架尺寸（root 本地：站在台面上，+z 朝前，建模单位；坐高到头顶约 0.45，耳簇尖约 0.58）——
export const HIP = Object.freeze({ y: 0.1, z: -0.015 });           // 臀部支点（root 本地）
export const NECK = Object.freeze({ y: 0.205, z: 0.05 });          // 颈（臀部本地）
export const SHOULDER = Object.freeze({ x: 0.042, y: 0.163, z: 0.068 });   // 肩（臀部本地）
export const ARM = Object.freeze({ L1: 0.052, L2: 0.055 });          // 上臂、前臂（肩 → 肘 → 爪心）
export const FEET_PIVOT = 0.122;                                     // 后脚支点（脚尖，root 本地 z）
export const TAIL_K = 24;                                            // 尾巴脊线采样骨数
export const TAIL_J = 6;                                             // 尾巴弹簧关节数（弯曲在关节之间连续分布）

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;
const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const ramp = (sd, w) => sat(0.5 + sd / w);
const jag = (p, f = 40, a = 0.05) => a * (noise3(p.x * f + 3.1, p.y * f * 0.6 + 1.7, p.z * f + 5.3) * 2 - 1);

const COAT = ROW.PATH;
const C0 = -0.035;                     // 毛色基准光量偏移
const coat = (ofs = C0, gloss = 0.03) => ({ row: COAT, ofs, gloss });
// 臀部本地 ← root 本地
const R2H = TRS(0, -HIP.y, -HIP.z);
const hm = (M) => R2H.clone().multiply(M);

// —— 部件工具 ——
/** 部件 + 毛向坐标 + （可选）蒙皮数据 aSkin = (骨 0, 骨 1, 权重, 尾巴 s)。skin(j, p) 按原始顶点给，或常量数组 */
function part(kit, geo, t, M, fur, skin = null) {
  const idx = geo.index ? geo.index.array : null;
  let sk = null;
  if (skin) {
    const P = geo.attributes.position, d = new Float32Array(P.count * 4), p = new THREE.Vector3();
    for (let j = 0; j < P.count; j++) { p.fromBufferAttribute(P, j); d.set(typeof skin === 'function' ? skin(j, p) : skin, j * 4); }
    sk = d;
  }
  const g = fur ? addFur(kit, geo, t, M, fur) : kit.add(geo, t, M);
  if (sk) {
    const n = g.attributes.position.count, a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const j = idx ? idx[i] : i; a[i * 4] = sk[j * 4]; a[i * 4 + 1] = sk[j * 4 + 1]; a[i * 4 + 2] = sk[j * 4 + 2]; a[i * 4 + 3] = sk[j * 4 + 3]; }
    g.setAttribute('aSkin', new THREE.BufferAttribute(a, 4));
  }
  return g;
}
/** 没有毛向的部件（眼、鼻、爪尖）：只写遮罩 */
const flatFur = (mask = null) => (j, p) => { const m = mask ? mask(p) : [0, 0]; return [0, 0, 0, m[0], m[1]]; };
/** 扫掠管的毛向：u 沿曲线弧长，绕向接缝在 shift 处（0 = +B 方向起算的角号比例）；mask(s, k) → [白, 黑] */
function tubeFur(curve, segs, radial, rw, rh, shift = 0.75, sM = 1, mask = null) {
  const L = curve.getLength(), ring = (segs + 1) * radial;
  const f = (x) => (typeof x === 'function' ? x : () => x);
  const w = f(rw), h = f(rh);
  return (j) => {
    const cap = j >= ring, s = cap ? (j - ring) : Math.floor(j / radial) / segs, k = j % radial;
    const m = mask ? mask(s, k) : [0, 0];
    return [s * L * sM, cap ? -1 : ((k / radial - shift) % 1 + 1) % 1, Math.PI * (w(s) + h(s)) * sM, m[0], m[1]];
  };
}
/** 水滴形毛撮：+y 一头收尖（小狐狸颊毛的做法） */
function tuftDrop(detail, seed, pointy = 1.4) {
  const g = lumpSphere(1, { detail, amp: 0.035, seed });
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) { const v = P.getY(i), k = v > 0 ? Math.pow(Math.max(0, 1 - v), 0.6) * (1 + 0.45 * v) : 1; P.setX(i, P.getX(i) * k); P.setZ(i, P.getZ(i) * k); P.setY(i, v > 0 ? v * pointy : v); }
  g.computeVertexNormals();
  return g;
}
/** 包络法线：毛撮的法线往「整团体积」的法线（从中心 c(p) 指出去）靠 k → 光照读成一整团，轮廓仍是一缕一缕 */
function envNormals(g, center, k) {
  const P = g.attributes.position, N = g.attributes.normal, p = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    p.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i);
    e.copy(p).sub(center(p, i)).normalize();
    n.lerp(e, k).normalize();
    N.setXYZ(i, n.x, n.y, n.z);
  }
}
const quatTo = (from, to) => new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());

/** 网格的「撑点」：沿 26 个方向各取最远的一个顶点（网格本地）。壳每帧拿它们量离玻璃罩多远 */
export function supportPoints(mesh) { return supportOf(mesh.geometry.attributes.position, null); }
function supportOf(P, filter) {
  const dirs = [], out = [], v = new THREE.Vector3();
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) dirs.push(new THREE.Vector3(x, y, z).normalize());
  for (const d of dirs) {
    let best = -1e9, bi = -1;
    for (let i = 0; i < P.count; i++) { if (filter && !filter(i)) continue; const k = d.x * P.getX(i) + d.y * P.getY(i) + d.z * P.getZ(i); if (k > best) { best = k; bi = i; } }
    if (bi < 0) continue;
    v.fromBufferAttribute(P, bi);
    if (!out.some((q) => q.distanceToSquared(v) < 1e-8)) out.push(v.clone());
  }
  return out;
}

/** 合成：一个带 1 个形变目标的索引几何（缺的属性补 0 → 合并 → 回索引）。morph(p, n, out) 写形变后的位置（null = 同底形） */
function finish(kit, morph = null) {
  for (const g of kit.parts) if (!g.attributes.aFur) g.setAttribute('aFur', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4), 4));
  finishTags(kit);
  let geo = kit.merge();
  geo = mergeVertices(geo, 1e-6);
  const P = geo.attributes.position, N = geo.attributes.normal;
  const mp = new Float32Array(P.array), p = new THREE.Vector3(), n = new THREE.Vector3(), o = new THREE.Vector3();
  if (morph) for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i); morph(p, n, o.copy(p)); mp[i * 3] = o.x; mp[i * 3 + 1] = o.y; mp[i * 3 + 2] = o.z; }
  geo.morphAttributes.position = [new THREE.BufferAttribute(mp, 3)];
  geo.morphAttributes.normal = [new THREE.BufferAttribute(new Float32Array(N.array), 3)];
  geo.computeBoundingSphere(); geo.computeBoundingBox();
  return geo;
}

// ———————————————————————————— 尾巴：一条整的脊线（root 本地，静止姿态） ————————————————————————————
// S 形：尾根在臀后贴地往后 → 往上立起（离背一点点）→ 和头一样高时往后卷 → 尾尖往下勾。截面在脊线平面里宽、横向（x）厚 0.8。
const TAIL_PTS = [
  [0, 0.04, -0.085], [0, 0.022, -0.145], [0, 0.04, -0.2], [0, 0.11, -0.228], [0, 0.205, -0.212],
  [0, 0.3, -0.185], [0, 0.38, -0.175], [0, 0.442, -0.2], [0, 0.468, -0.258], [0, 0.452, -0.315], [0, 0.418, -0.356], [0, 0.375, -0.37],
].map((q) => V(...q));
/** 截面半径（脊线平面里）：尾根细、往上越来越蓬、卷处最粗、尾尖收成圆头 */
const TRin = (s) => 0.03 + 0.058 * sstep(0.04, 0.45, s) + 0.016 * sstep(0.45, 0.68, s) * (1 - sstep(0.76, 0.92, s)) - 0.046 * sstep(0.84, 1.0, s);
const TRx = (s) => 0.82 * TRin(s);
function tailRest(pts = TAIL_PTS) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const L = curve.getLength(), K = TAIL_K, C = [], T = [], B = [], N = V(1, 0, 0);
  for (let i = 0; i < K; i++) { const s = i / (K - 1); C.push(curve.getPointAt(s)); T.push(curve.getTangentAt(s)); B.push(new THREE.Vector3().crossVectors(T[i], N).normalize()); }
  // 任意 s（可以略超 0..1：沿端点切线外推）的脊线点与截面轴
  const at = (s, out = { c: V(0, 0, 0), t: V(0, 0, 0), b: V(0, 0, 0) }) => {
    const x = Math.min(1, Math.max(0, s)) * (K - 1), i = Math.min(K - 2, Math.floor(x)), f = x - i;
    out.c.lerpVectors(C[i], C[i + 1], f); out.t.lerpVectors(T[i], T[i + 1], f).normalize(); out.b.lerpVectors(B[i], B[i + 1], f).normalize();
    if (s > 1) out.c.addScaledVector(T[K - 1], (s - 1) * L); else if (s < 0) out.c.addScaledVector(T[0], s * L);
    return out;
  };
  return { curve, L, C, T, B, N, at };
}

// ———————————————————————————— [sq4] N4D 雕刻的头 + 暂用的躯干 ————————————————————————————
// 头本地 = 颈支点为原点（N4D 的 SCULPT.pivot），放大已烘进顶点；躯干 = N4D × SCULPT.k，再换到臀部本地。
// 毛向坐标 aFur.xy 按小狐狸的球形做法（从一个极点放射：头从鼻尖往后、躯干从颈往下）；aFur.zw = sculpt.js 算好的奶白 / 深色遮罩。
// 眼、鼻头、嘴、耳簇是代码件（和第三版同一套状态标签：眨眼 / 抽鼻子 / 耳簇抖）。
/**
 * [p21·加载] 一页里松鼠要建两只（立件的静态外形模板 + 会动的那只 companion），雕刻部分（N4D 躯干 / 头的合并、焊点、形变目标）
 * 两次结果一模一样，以前各算一遍（电脑约 0.3 秒、手机 4× 降速约 1.2 秒）。只读的几何两只共用；壳层（shell.js）给共用几何加的 aShell / aRest
 * 两个属性静态外形的着色器不读，画面不变。
 */
const _sculpts = new Map();
function sculptOnce(n4d, low, d3) {
  const k = `${low ? 1 : 0}|${d3}`;
  let m = _sculpts.get(n4d);
  if (!m) { m = new Map(); _sculpts.set(n4d, m); }
  if (!m.has(k)) m.set(k, buildSculpt(n4d, { low, d3 }));
  return m.get(k);
}
function buildSculpt(n4d, { low, d3 }) {
  const out = {};
  // —— 躯干（第一阶段暂用 N4D 原形：和胸粘着的前爪、后脚都在里面；阶段 2 重做） ——
  {
    const kb = new PropKit(), T = prepTorso(n4d.torso);
    const lf = lumpFur(1, 0.16, V(0, 1, 0.2), V(0, -0.6, -1)), c = V(0, 0.19, 0);
    part(kb, T.geo, { ...coat(C0 + 0.01), ao: (p) => -0.1 * sat(1 - (p.y + HIP.y) / 0.05) }, R2H, (j, p) => { const r = lf(j, p.clone().sub(c)); r[3] = T.cream[j]; r[4] = T.dark[j]; return r; });
    out.bodyGeo = finish(kb, (p, n, o) => {   // 吸气：胸、肚子往外鼓
      const y = p.y + HIP.y, w = sstep(0.06, 0.18, y) * (1 - sstep(0.24, 0.32, y)) * sat(n.z * 1.5);
      o.addScaledVector(n, 0.006 * w);
    });
  }
  // —— 头 ——
  const kh = new PropKit(), H = prepHead(n4d.head), S = H.scale;
  {
    const lf = lumpFur(1, 0.1, V(0, 0.15, 1), V(0, -0.6, -1));
    tag(part(kh, H.geo, coat(C0 + 0.02), null, (j, p) => { const r = lf(j, p.clone().sub(H.center)); r[3] = H.cream[j]; r[4] = H.dark[j]; return r; }), { seq: 2 });   // [sq4·2] seq 2 = 头的皮：嘴印只画在这上面
  }
  // 眼：一块近黑的杏仁（上睑略平、外眼角略挑）+ 下半一点暖棕 + 一粒暖白高光 + 一道细上睑线；闭眼 = 一道往下弯的弧
  const E = FACE.eye, EYES = [];
  for (const e of H.eyes) {
    const { c, n, xa, ya, sx } = e;
    const W = (E.w * S) / 2, Hh = (E.h * S) / 2, Dd = Hh * E.depth;
    const B = new THREE.Matrix4().makeBasis(xa, ya, n).setPosition(c.clone().addScaledVector(n, -Dd * E.sink));   // 眼嵌进脸一半（贴面的一片杏仁，不鼓出来）
    const lidY = (xo) => E.lid + 0.08 * xo;
    const shape = (x, y, xo) => y * (1 - 0.45 * x * x) + E.tilt * xo * (1 - Math.abs(y)) * 0.6;   // 杏仁：两个眼角收尖，外眼角略挑
    const al = lumpSphere(1, { detail: d3, amp: 0 });
    { const P = al.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), xo = sx * x; P.setXYZ(i, x, Math.min(shape(x, y, xo), lidY(xo)), z * (z > 0 ? 1 : 0.3)); } al.computeVertexNormals(); }
    const Me = B.clone().multiply(new THREE.Matrix4().makeScale(W, Hh, Dd));
    const EO = { op: ST_OP.EYE_OPEN };
    // 深色（IRON）为主，眼心偏下一团柔的暖棕（虹膜），边上全黑
    tag(part(kh, al, { row: ROW.WOOD, ofs: -0.2, gloss: 0.9 }, Me, flatFur((p) => [0, 1 - 0.6 * (1 - sstep(0.15, 0.7, Math.hypot(p.x * 0.95, (p.y + 0.22) * 1.15)))])), EO, c.toArray());
    const hl = V(-0.3, 0.3, 1.0).applyMatrix4(Me);
    tag(part(kh, lumpSphere(W * 0.15, { detail: 1, amp: 0 }), { row: ROW.WHITE, ofs: 0.85 }, TRS(hl.x, hl.y, hl.z, 0, 0, 0, 1, 1, 0.5), flatFur()), EO, c.toArray());
    // 上睑线：沿上沿，从内眼角到外眼角，外眼角稍粗、略拖出一点
    const lid = [];
    for (let k = 0; k <= 8; k++) {
      const xo = -0.9 + 2.15 * k / 8, x = sx * xo, cl = Math.min(1, Math.abs(x));
      const yt = Math.min(shape(x, Math.sqrt(Math.max(0, 1 - cl * cl)), xo), lidY(xo)) + (xo > 1 ? 0.25 * (xo - 1) : 0);
      lid.push(V(x, yt - 0.07, 0.4 * Math.sqrt(Math.max(0, 1 - cl * cl)) + E.sink + 0.12).applyMatrix4(Me));   // 贴着上沿、浮在脸面上（眼本身嵌进去 sink）
    }
    tag(part(kh, sweep(new THREE.CatmullRomCurve3(lid), { segs: 12, radial: 4, rw: (t) => W * (0.02 + 0.085 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.04 + t * 0.85)), 0.8)), rh: W * 0.06, up: n }), { row: ROW.IRON, ofs: -0.08 }, null, flatFur()), EO, c.toArray());
    const arc = new THREE.QuadraticBezierCurve3(V(-W * 1.0, 0.0, 0), V(0, -Hh * 0.7, Dd * 0.3), V(W * 1.0, Hh * 0.1 * sx, 0));
    tag(part(kh, sweep(arc, { segs: 8, radial: 4, rw: W * 0.09, rh: W * 0.07 }), { row: ROW.IRON, ofs: -0.02 }, B.clone().multiply(TRS(0, 0, Dd * 0.5)), flatFur()), { op: ST_OP.EYE_SHUT }, c.toArray());
    EYES.push(c);
  }
  // 鼻头：亮深色圆三角（盖住 N4D 的鼻头；抽鼻子 = GROW 往后缩）
  {
    const c = H.nose.c, s = S;
    const g = lumpSphere(1, { detail: 2, amp: 0 });
    { const P = g.attributes.position; for (let i = 0; i < P.count; i++) { const y = P.getY(i); P.setX(i, P.getX(i) * (1 - 0.38 * Math.max(0, -y))); } g.computeVertexNormals(); }   // 圆三角：下沿收窄
    tag(part(kh, g, { row: ROW.PATH, ofs: C0 - 0.05, gloss: 0.6 }, TRS(c.x, c.y + 0.001, c.z + 0.001, 0.3, 0, 0, 0.0245 * s, 0.0142 * s, 0.0128 * s), flatFur(() => [0, 1])), { op: ST_OP.GROW }, [c.x, c.y - 0.006, c.z - 0.018]);   // 颜色走松鼠色表的深色（紫褐，不是纯黑）
  }
  // 嘴：[sq4·2] 不再是几何细管，改成着色器里的印（sculpt.js sqMouth；折线点 H.mouth2D 写进材质 uniform）
  // [sq4·2e] 耳簇：宽的火苗形一甩（协调人 12-03：上一版 420 像素读成两根直的细天线）。
  //   每侧 3 缕：主缕长 ≈ 头高 1.15 倍，1/3 处最宽（约头高 0.32），往后倒、越往梢越往后卷（梢回勾一点），往外撇；
  //   下 1/3 暖灰褐、上 2/3 往暗走（光量偏移 + 一点深色遮罩，不到近黑）。支点 = 耳尖：uSt2.y 偏离 1 = 往后外倒
  const EARS = [];
  const HH = 0.28 * S;   // 头高（头本地）
  for (const { tip, sx } of H.ears) {
    const EA = { op: ST_OP.EAR, seq: sx };
    for (const [o, Ls, wk, side, lean] of [[0, 1.15, 1.0, 0.0, 0.5], [1, 0.85, 0.72, 1.0, 0.42], [-1, 0.92, 0.7, -0.5, 0.62]]) {
      const b = tip.clone().add(V(sx * 0.003 * side, -0.014, -0.004 * o - 0.002));
      const L = HH * Ls, NSTEP = 10, pts = [b.clone()];
      let y = 0, z = 0;
      for (let k = 1; k <= NSTEP; k++) {
        const u = k / NSTEP, th = lean + 0.85 * Math.pow(u, 1.4) + 0.6 * sstep(0.65, 1.0, u);   // 根部往后 ~30°，越往上越往后卷，梢再回勾一点（[sq4·2g] 弯得更明显）
        y += Math.cos(th) * L / NSTEP; z -= Math.sin(th) * L / NSTEP;
        pts.push(b.clone().add(V(sx * (0.012 + 0.008 * side) * L / HH * Math.pow(u, 1.2), y, z)));   // 往外撇
      }
      const c = new THREE.CatmullRomCurve3(pts), w0 = 0.4 * HH * 0.5 * wk;   // [sq4·2f] 窄 30%（2e 默认机位读成兔耳的圆桨）
      // 根部 0.45 → 1/3 处最宽 → 梢收尖（火苗形）
      const rw = (t) => w0 * (t < 0.33 ? 0.4 + 0.6 * Math.sin((Math.PI / 2) * t / 0.33) : Math.pow(Math.max(0, 1 - (t - 0.33) / 0.67), 2.2)) + 0.0002, rh = (t) => rw(t) * 0.36;   // [sq4·2f] 上半截收成尖（指数 2.2）
      tag(part(kh, sweep(c, { segs: low ? 12 : 16, radial: 8, rw, rh, up: V(sx * 0.8, 0, 0.6) }), { ...coat(C0 - 0.04), ofs: (p) => C0 - 0.04 - 0.38 * sat((p.y - b.y - L * 0.15) / (L * 0.4)) }, null,   // [sq4·2f] 宽面转一半（2d 侧对、2e 正对之间）→ 默认机位读成一甩，不是一片；上 2/3 再暗
        tubeFur(c, low ? 12 : 16, 8, rw, rh, 0.75, 1, (s) => [0, 0.85 * sstep(0.25, 0.55, s)])), EA, tip.toArray());
    }
    EARS.push(tip);
  }
  // 嚼：下颌往下一点、两腮往外鼓一点（头本地；嘴在 y ≈ 0.025、z ≈ 0.12）
  out.headGeo = finish(kh, (p, n, o) => {
    const jaw = sstep(0.028, 0.008, p.y) * sstep(0.05, 0.1, p.z);
    const cheek = sstep(0.05, 0.08, Math.abs(p.x)) * sstep(0.06, 0.02, p.y) * sstep(-0.02, 0.05, p.z);
    o.y -= 0.0045 * jaw; o.x += Math.sign(p.x) * 0.004 * cheek; o.z += 0.002 * jaw;
  });
  const pv = SCULPT.pivot, k = SCULPT.k;
  out.neck0 = { y: (pv[1] - SCULPT.drop) * k - HIP.y, z: pv[2] * k - HIP.z };
  out.EYES = EYES; out.EARS = EARS; out.H = H;
  return out;
}

// ———————————————————————————— [sq4·2] 第四版：骨架尺寸、四肢、尾巴霜边、毛边片 ————————————————————————————
const RIG3 = Object.freeze({ sh: SHOULDER, L1: ARM.L1, L2: ARM.L2, feetPivot: FEET_PIVOT, chest: [0.022, 0.116, 0.134], chestAsym: 0, idleYaw: 1.2, tailYaw: 0, tailSideIn: 0.08, tailFluff: 1, hopTuck: 0, turnStep: 0, turnHop: 0,
  face: { wash: [0, 0.035, 0.088], nibble: [0, 0.008, 0.13], scratch: [0.058, 0.07, 0.012] } });
// N4D 躯干上量的：肩在 N4D (±0.19, 0.6, 0.05)、爪在 (±0.096, 0.43, 0.257)、后脚中心 (±0.2, 0.04, 0.18)、脚尖 z 0.29（× SCULPT.k，再换到臀部本地）
//   face = 颈本地的几个点（洗脸时爪子抹的脸前、啃松果时松果的位置、挠的腮后），按 N4D 头（嘴 y≈0.027 z≈0.118、腮宽 ±0.095）定
//   idleYaw：平时看你时头最多往你这边转多少（协调人 12-03：头整个转过来正对镜头会露出 N4D 头宽平的正脸，3/4 更好看）
//   tailYaw：[sq4·2d] 尾巴静止时绕尾根竖轴往罩子外侧转多少（尾巴的面对着默认机位，问号读得出来；p3-squirrel5b/tail_broadside.jpg 的试验）
//   chest：[sq4·2g] 两只爪分开（评审：前臂读成一根横杆）、左右高低差一点（chestAsym）
const RIG4 = Object.freeze({ sh: Object.freeze({ x: 0.074, y: 0.168, z: 0.05 }), L1: 0.06, L2: 0.064, feetPivot: 0.128, chest: [0.062, 0.094, 0.126], chestAsym: 0.012, idleYaw: 0.7, tailYaw: 0.7, tailSideIn: 0.02, tailFluff: 0.5, hopTuck: 0.3, turnStep: 0.14, turnHop: 0.035,   // [sq4·2e] hopTuck：空中低头收下巴；[sq4·2f] turnStep / turnHop：大转身面朝罩子那一段先往外（离开玻璃）跳一小步（世界单位 / 跳高，建模单位）   // [sq4·2d] tailSideIn / tailFluff：N4D 尾巴比第三版大得多 —— 往罩子那边甩每节最多 0.02（第三版 0.08 × 6 节 ≈ 0.48 rad 全压向罩子）、蓬起只要一半（高潮大跳时它俩把往外让顶到 0.38）
  face: { wash: [0, 0.042, 0.1], nibble: [0, 0.0, 0.15], scratch: [0.095, 0.058, 0.0] } });
/** 代码四肢（第四版）：两只小手套前爪（上臂到腕一根车削管，爪 = 压扁的球 + 三道指缝的凹痕和暗线）、两只宽后脚（脚掌 + 四个脚趾 + 奶白小爪 + 脚踝接进大腿） */
function buildLimbs4(kl, { BONE, shRest, low, d3 }) {
  const { L1, L2 } = RIG4, K = 1.35;
  const paw = coat(C0 - 0.06);   // 毛色暗一档（不是近黑：协调人 12-03）
  for (const sx of [-1, 1]) {
    const b0 = sx > 0 ? BONE.shL : BONE.shR, b1 = sx > 0 ? BONE.elL : BONE.elR, S0 = shRest(sx);
    const prof = [[0, 0.024], [0.02 * K, 0.016], [0.0235 * K, 0.0], [0.021 * K, -0.02], [0.018 * K, -L1], [0.0158 * K, -L1 - 0.022], [0.0135 * K, -L1 - L2 + 0.01], [0.012 * K, -L1 - L2 + 0.003], [0, -L1 - L2 - 0.004]];
    const pr = prof.slice().reverse(), segs = low ? 8 : 10;
    part(kl, lathe(pr, segs), coat(C0 - 0.02), TRS(S0.x, S0.y, S0.z), latheFur(pr, segs, 0.25, 1), (j, p) => [b0, b1, sstep(-L1 + 0.014, -L1 - 0.014, p.y), 0]);
    // 手套：前下方三道指缝 = 往里压的浅凹 + 一点暗
    const g = lumpSphere(1, { detail: d3, amp: 0.02, seed: 50 + sx });
    const slit = (x, y, z) => { let m = 0; for (const xk of [-0.36, 0, 0.36]) m = Math.max(m, 1 - sstep(0.05, 0.13, Math.abs(x - xk))); return m * sstep(0.05, 0.45, z) * sstep(0.3, -0.25, y); };
    { const P = g.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = 1 - 0.07 * slit(x, y, z); P.setXYZ(i, x * k, y * k * (y < 0 ? 0.9 : 1), z * k); } g.computeVertexNormals(); }
    const py = -L1 - L2;
    part(kl, g, paw, TRS(S0.x, S0.y + py, S0.z + 0.006, 0.35, 0, 0, 0.0205, 0.0185, 0.0195), lumpFur(1, 0.016, V(0, 1, 0), V(0, -1, -0.2), (q) => [0, 0.45 * slit(q.x, q.y, q.z)]), [b1, b1, 0, 0]);
  }
  for (const sx of [-1, 1]) {
    const x = sx * 0.088;
    const ft = lumpSphere(1, { detail: d3, amp: 0.015, seed: 60 + sx });
    { const P = ft.attributes.position; for (let i = 0; i < P.count; i++) { const z = P.getZ(i); P.setY(i, P.getY(i) * (1 - 0.25 * Math.max(0, z)) + 0.15 * Math.max(0, -z)); P.setX(i, P.getX(i) * (1 + 0.18 * z)); } ft.computeVertexNormals(); }
    part(kl, ft, { ...coat(C0 - 0.06), ao: (p) => -0.08 * sat(1 - p.y / 0.02) }, TRS(x, 0.019, 0.058, 0, sx * 0.1, 0, 0.038, 0.02, 0.074), lumpFur(1, 0.07, V(0, 0.3, -1), V(0, -1, 0.2)), [BONE.feet, BONE.feet, 0, 0]);
    for (let k = 0; k < 4; k++) {
      const a = (k - 1.5) * 0.36 + sx * 0.1, tx = x + Math.sin(a) * 0.032 + sx * 0.004, tz = 0.124 + Math.cos(a) * 0.006 - Math.abs(k - 1.5) * 0.007;
      part(kl, lumpSphere(1, { detail: 1, amp: 0.03, seed: 62 + k }), coat(C0 - 0.08), TRS(tx, 0.011, tz, 0, a, 0, 0.0098, 0.009, 0.0135), flatFur(), [BONE.feet, BONE.feet, 0, 0]);
      part(kl, lathe([[0.0022, 0], [0.0011, 0.006], [0, 0.0105]], 5), { ...coat(C0 + 0.12), gloss: 0.4 }, TRS(tx, 0.006, tz + 0.012, Math.PI / 2 + 0.45, a, 0), flatFur(() => [1, 0]), [BONE.feet, BONE.feet, 0, 0]);   // 奶白小爪
    }
    const ak = new THREE.CatmullRomCurve3([V(x, 0.026, 0.0), V(x + sx * 0.004, 0.04, -0.022), V(x + sx * 0.008, 0.07, -0.028), V(x + sx * 0.012, 0.1, -0.01)]);
    const aw = (t) => 0.022 + 0.016 * t;
    part(kl, sweep(ak, { segs: 8, radial: 9, rw: aw, up: V(1, 0, 0) }), coat(C0 - 0.03), null, tubeFur(ak, 8, 9, aw, aw, 0.75, 1), (j) => {
      const t = j >= 9 * 9 ? (j - 81) : Math.floor(j / 9) / 8; const w = sstep(0.25, 0.85, t); return [BONE.feet, BONE.body, w, 0];
    });
  }
}

// —— [sq4·2d] 尾巴：N4D 的问号形羽，按交付的中心线绑到 24 个采样骨上 ——
//   每个顶点的脊线参数 s = 离它最近的中心线采样点的弧长比例，再在网格上按邻点平滑（卷的内圈两层离得近，就近找会绑错一层，平滑把它拉回来）；
//   蒙皮 = 相邻两根采样骨按 s 线性插（采样骨本身就是 6 个弹簧关节沿弧长平滑铺开的结果，两根已经够顺；卷过头 / 高潮甩尾看到折痕再加宽到 4 根高斯权重）。
//   毛向坐标 aFur：沿毛 = 弧长、横毛 = 绕脊线的角；遮罩 = 霜边（sculpt.js prepTail）。颜色交给松鼠材质（seq 3 = 尾巴：霜边比胸口的白低一档）。
function buildTail4(kl, { T, TL, tailSkin }) {
  const geo = T.geo, P = geo.attributes.position, nV = P.count, NS = 400;
  const S = [], F = { c: V(0, 0, 0), t: V(0, 0, 0), b: V(0, 0, 0) };
  for (let i = 0; i <= NS; i++) { TL.at(i / NS, F); S.push(F.c.clone()); }
  const s = new Float32Array(nV), p = V(0, 0, 0);
  for (let i = 0; i < nV; i++) {
    p.fromBufferAttribute(P, i);
    let best = 1e9, bi = 0;
    for (let j = 0; j <= NS; j++) { const dd = p.distanceToSquared(S[j]); if (dd < best) { best = dd; bi = j; } }
    s[i] = bi / NS;
  }
  const nb = T.neighbors;
  for (let it = 0; it < 12; it++) { const t = Float32Array.from(s); for (let i = 0; i < nV; i++) { const N = nb[i]; let a = t[i]; for (let q = 0; q < N.length; q++) a += t[N[q]]; s[i] = a / (N.length + 1); } }
  // 毛向：横毛角 = 顶点相对脊线点在（B, N）里的方位
  const per = TAU * 0.06;
  const fur = (j) => {
    p.fromBufferAttribute(P, j); TL.at(s[j], F);
    const dx = p.clone().sub(F.c), fr = (Math.atan2(dx.dot(TL.N), dx.dot(F.b)) / TAU + 1) % 1;
    return [s[j] * TL.L, fr, per, T.frost[j], 0];
  };
  // [sq4·2e] 尾巴的毛色比身子压一点（协调人：整根读得太白）；[sq4·2f] 卷里压暗（T.curlAO：按顶点位置查回顶点号）
  const aoMap = new Map(); for (let i = 0; i < nV; i++) aoMap.set(`${P.getX(i).toFixed(5)},${P.getY(i).toFixed(5)},${P.getZ(i).toFixed(5)}`, T.curlAO[i]);
  const g = part(kl, geo, { ...coat(C0 - 0.05), ao: (q) => -0.2 * (aoMap.get(`${q.x.toFixed(5)},${q.y.toFixed(5)},${q.z.toFixed(5)}`) || 0) }, null, fur, (j) => tailSkin(s[j]));
  tag(g, { seq: 3 });
  return g;
}

// ———————————————————————————— 建一只 ————————————————————————————
/**
 * [p24·加载] 松鼠的几何（和材质无关的那一半）。一页里要建两只（立件的静态外形 + 会动的那只 companion），两只的几何逐字节相同：
 *   每个 (N4D, 手机 / 电脑) 只算一次；构建时还把它烘成二进制（bake.js、tools/squirrel-bake.mjs），运行时到了就用 useSquirrelGeo 塞进来，不再现算。
 *   返回 { bodyGeo, headGeo, limbGeo（蒙皮前原样：建实例时各 clone 一份，CPU 蒙皮改的是自己那份）, sk, TL, skinPre, eyes, ears, neck0, mouth2D, mouthZ }。
 *   body / head 两只共用同一份（只读；shell.js 给会动的那只加的 aShell / aRest 静态外形的着色器不读，和以前一样）。
 */
const _geos = new Map();
export function squirrelGeo({ low = false, n4d = null } = {}) {
  let m = _geos.get(n4d);
  if (!m) { m = new Map(); _geos.set(n4d, m); }
  if (!m.has(!!low)) { if (n4d && n4d.baked) throw new Error('squirrelGeo：烘焙数据里没有这一款（low=' + !!low + '）'); m.set(!!low, computeSquirrelGeo({ low, n4d })); }
  return m.get(!!low);
}
/** [p24·加载] 烘焙好的几何（bake.js 解出来的）塞进缓存：之后 squirrelGeo / buildSquirrel 直接用它 */
export function useSquirrelGeo(n4d, low, data) {
  let m = _geos.get(n4d);
  if (!m) { m = new Map(); _geos.set(n4d, m); }
  m.set(!!low, data);
}
function computeSquirrelGeo({ low, n4d }) {
  const D = low ? 3 : 4, d3 = low ? 2 : 3;
  const RIG = n4d ? RIG4 : RIG3, SH = RIG.sh;
  // ———————— 身子（臀部本地；建模按 root 本地写，hm() 换到臀部本地） ————————
  const kb = new PropKit();
  let bodyGeo, headGeo, EYES = [], EARS = [], neck0 = NECK, Hs = null;
  if (n4d) {   // [sq4]
    ({ bodyGeo, headGeo, EYES, EARS, neck0, H: Hs } = sculptOnce(n4d, low, d3));   // [p21·加载] 同一份 N4D 只雕一次
  } else {
  // 躯干：梨形（下宽上收、肚子往前鼓）；毛从颈往下顺。奶白肚皮 = 正面一块宽椭圆（上接围兜，下到两腿之间）
  const TC = V(0, 0.172, 0.014), TS = [0.097, 0.165, 0.09];
  {
    const g = lumpSphere(1, { detail: D, amp: 0.012, freq: 1.2, seed: 11 });
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = 1 - 0.2 * y - 0.06 * y * y;
      P.setXYZ(i, x * k, y, z * (1 - 0.1 * y) + (z > 0 ? 0.12 * z * Math.max(0, 1 - Math.abs(y + 0.25) * 1.3) : 0));
    }
    g.computeVertexNormals();
    part(kb, g, coat(), hm(TRS(TC.x, TC.y, TC.z, 0.07, 0, 0, ...TS)), lumpFur(1, 0.16, V(0, 1, 0.25), V(0, -0.6, -1), (q) => {
      const w = 0.36 + 0.1 * Math.cos((q.y + 0.1) * 2.4);
      return [ramp(Math.min(w - Math.abs(q.x) + jag(q, 9, 0.06), (q.z - 0.18) * 2), 0.18), 0];
    }));
  }
  // 颈毛：一团接住头（转头时不露缝），前面奶白
  { const g = part(kb, lumpSphere(1, { detail: d3, amp: 0.02, seed: 13 }), coat(), hm(TRS(0, 0.29, 0.03, 0, 0, 0, 0.066, 0.062, 0.062)), lumpFur(1, 0.07, V(0, 1, 0.3), V(0, -1, -0.5), (q) => [ramp(q.z - 0.15 - 0.3 * Math.abs(q.x), 0.3), 0]));
    const c = V(0, 0.255, 0.02).applyMatrix4(R2H); envNormals(g, () => c, 0.6); }   // 颈：法线往一个低一点的中心靠（和头后脑那团的光照接得上，交线不显）
  // 臀背：填住躯干和大后腿之间的腰（四脚着地 / 空中放平时背线是一条顺的弧，不是花生形）
  part(kb, lumpSphere(1, { detail: d3, amp: 0.012, seed: 17 }), coat(C0 - 0.01), hm(TRS(0, 0.125, -0.045, 0.35, 0, 0, 0.088, 0.1, 0.085)), lumpFur(1, 0.1, V(0, 1, 0.2), V(0, -0.8, 0.6)));
  // 大后腿：蛋形大圆，前低后高地压在身子两侧；毛从前上往后下放射
  for (const sx of [-1, 1]) {
    part(kb, lumpSphere(1, { detail: D, amp: 0.012, seed: 14 + sx }), { ...coat(C0 + 0.02), ao: (p) => -0.1 * sat(1 - (p.y + HIP.y) / 0.06) }, hm(TRS(sx * 0.079, 0.09, -0.004, -0.2, sx * 0.1, 0, 0.07, 0.088, 0.104)),
      lumpFur(1, 0.09, V(sx * 0.1, 0.55, 0.85), V(0, -0.7, -0.6), (q) => [ramp(-0.62 - sx * q.x + 0.15 * q.z, 0.25) * sat(q.z + 0.5), 0]));
  }
  // 胸前围兜：两排往下的奶白毛撮（上排 5、下排 4，错开），法线往胸口那团的法线靠 → 读成一整片蓬松的毛
  const bibC = V(0, 0.235, 0.02);
  const BIB = [];
  for (let k = 0; k < 5; k++) { const a = (k - 2) / 2; BIB.push([a * 0.04, 0.272 - 0.008 * a * a, 0.074 - 0.028 * a * a, a * 0.3, 0.021, 1.25, 30 + k]); }
  for (let k = 0; k < 4; k++) { const a = (k - 1.5) / 1.5; BIB.push([a * 0.034, 0.238 - 0.006 * a * a, 0.088 - 0.02 * a * a, a * 0.3, 0.019, 1.15, 36 + k]); }
  for (let k = 0; k < 4; k++) { const a = (k - 1.5) / 1.5; BIB.push([a * 0.034, 0.3 - 0.01 * a * a, 0.056 - 0.024 * a * a, a * 0.35, 0.018, 1.2, 26 + k]); }
  for (const [x, y, z, ax, r, L, sd] of BIB) {
    const dir = V(ax, -1, 0.32);
    const M = new THREE.Matrix4().compose(V(x, y, z), quatTo(V(0, 1, 0), dir), V(r, r * L, r * 0.5));
    const g = part(kb, tuftDrop(d3 - 1 > 0 ? d3 - 1 : 1, sd), { ...coat(C0 + 0.04) }, hm(M), lumpFur(1, r * 1.6, V(0, -1, 0), V(0, 0, -1), () => [1, 0]));
    const c = new THREE.Vector3().copy(bibC).applyMatrix4(R2H);
    envNormals(g, () => c, 0.75);
  }
  // 围兜两侧的轮廓：每侧 4 撮往下外的奶白毛尖（3/4 看过去胸口的轮廓是一缕一缕的，不是一条光滑的线）
  for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) {
    const y = 0.28 - k * 0.028, x = sx * (0.046 + 0.005 * k), z = 0.066 - 0.004 * k;
    const r = 0.014 - 0.001 * k, dir = V(sx * 0.45, -1, 0.1);
    const M = new THREE.Matrix4().compose(V(x, y, z), quatTo(V(0, 1, 0), dir), V(r, r * 1.1, r * 0.5));
    const g = part(kb, tuftDrop(d3 - 1 > 0 ? d3 - 1 : 1, 80 + k + (sx > 0 ? 4 : 0)), coat(C0 + 0.02), hm(M), lumpFur(1, r * 1.6, V(0, -1, 0), V(0, 0, -1), (q) => [ramp(-sx * q.x * 0.6 - q.y * 0.3 - 0.1, 0.5), 0]));
    const c = V(0, 0.22, 0.0).applyMatrix4(R2H);
    envNormals(g, () => c, 0.6);
  }
  bodyGeo = finish(kb, (p, n, o) => {   // 吸气：胸、肚子往外鼓（背、腿几乎不动）
    const q = p.clone().applyMatrix4(new THREE.Matrix4().copy(R2H).invert());
    const w = sstep(0.04, 0.2, q.y) * (1 - sstep(0.26, 0.34, q.y)) * (Math.abs(q.x) < 0.11 ? 1 : 0.3);
    o.addScaledVector(n, 0.007 * w);
  });

  // ———————— 头（头本地：支点 = 颈，+z 朝前） ————————
  const kh = new PropKit();
  const HC = V(0, 0.07, 0.01), HR = [0.077, 0.07, 0.072];
  const onSkull = (d, k = 1) => { const t = 1 / Math.hypot(d.x / HR[0], d.y / HR[1], d.z / HR[2]); return HC.clone().addScaledVector(d, t * k); };
  const skullN = (p) => V((p.x - HC.x) / (HR[0] * HR[0]), (p.y - HC.y) / (HR[1] * HR[1]), (p.z - HC.z) / (HR[2] * HR[2])).normalize();
  const EYE_D = (sx) => V(sx * 0.6, 0.2, 0.77).normalize();
  // 头骨：圆、两腮略宽；毛从鼻尖往后放射。白：下半张脸（吻侧、下巴、眼下到腮）+ 一圈往后上拖的泪滴形眼圈
  {
    const g = lumpSphere(1, { detail: D, amp: 0.012, seed: 21 });
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) { const y = P.getY(i), z = P.getZ(i); P.setX(i, P.getX(i) * (1 + 0.16 * Math.max(0, -y) * (1 - 0.4 * Math.max(0, z)) - 0.05 * Math.max(0, y))); }
    g.computeVertexNormals();
    const eL = EYE_D(-1), eR = EYE_D(1);
    part(kh, g, coat(C0 + 0.02), TRS(HC.x, HC.y, HC.z, 0, 0, 0, ...HR), lumpFur(1, 0.07, V(0, 0.1, 1), V(0, -0.5, -1), (q) => {
      const n = q.clone().normalize();
      const lw = ramp(-0.4 + 0.3 * n.z - n.y + jag(n, 6, 0.05), 0.14) * sat(1.4 * (n.z + 0.35));
      let ring = 0;
      for (const e of [eL, eR]) {
        const d = n.clone().sub(e), back = -d.z, up = d.y;
        const dist = Math.hypot(d.x * 1.0, (up - 0.02) * 1.15, back * (back > 0 ? 0.6 : 1.15));
        ring = Math.max(ring, ramp(0.385 - dist + jag(n, 9, 0.03), 0.07));
      }
      return [Math.max(lw, ring), 0];
    }));
  }
  // 后脑 / 颈：接住颈毛（转头不露缝）
  { const g = part(kh, lumpSphere(1, { detail: d3, amp: 0.015, seed: 22 }), coat(C0), TRS(0, 0.03, -0.006, 0, 0, 0, 0.066, 0.062, 0.064), lumpFur(1, 0.06, V(0, 0.6, 0.8), V(0, -1, -0.3), (q) => [ramp(q.z * 0.7 - q.y - 0.25, 0.3), 0]));
    envNormals(g, () => V(0, -0.02, -0.012), 0.6); }
  // 吻：短而尖的啮齿吻（前段收窄、略往下），上脊毛色、两侧和下面奶白
  const snP = [[0.04, 0], [0.039, 0.014], [0.035, 0.03], [0.028, 0.044], [0.019, 0.055], [0.011, 0.062], [0.004, 0.066], [0, 0.067]];
  const snSeg = low ? 12 : 16;
  part(kh, lathe(snP, snSeg), coat(C0 + 0.04), TRS(0, 0.05, 0.046, Math.PI / 2 + 0.2, 0, 0, 1, 1, 0.8), latheFur(snP, snSeg, 0.25, 1, (p, r) => [ramp(p.z / Math.max(r, 0.004) + 0.7 + 14 * p.y, 0.5), 0]));
  // 下巴
  part(kh, lumpSphere(1, { detail: d3, amp: 0.01, seed: 23 }), coat(C0), TRS(0, 0.024, 0.066, 0.25, 0, 0, 0.026, 0.017, 0.03), flatFur(() => [1, 0]));
  // 鼻头（亮黑小三角，抽鼻子 = GROW 往后缩）、嘴（一道往上翘的细线：得意的小笑）
  const noseC = V(0, 0.045, 0.115);
  tag(part(kh, lumpSphere(1, { detail: 2, amp: 0 }), { row: ROW.IRON, ofs: -0.08, gloss: 0.85 }, TRS(noseC.x, noseC.y, noseC.z, 0.35, 0, 0, 0.0105, 0.0078, 0.0075), flatFur()), { op: ST_OP.GROW }, [0, 0.037, 0.095]);
  for (const sx of [-1, 1]) {
    const c = new THREE.CatmullRomCurve3([V(0, 0.038, 0.113), V(sx * 0.002, 0.032, 0.111), V(sx * 0.008, 0.03, 0.107), V(sx * 0.014, 0.032, 0.1), V(sx * 0.018, 0.035, 0.093)]);
    part(kh, sweep(c, { segs: 8, radial: 4, rw: (t) => 0.0013 * (1 - 0.6 * t), rh: 0.0009 }), { row: ROW.IRON, ofs: 0.1 }, null, flatFur());
  }
  // 颊毛：每侧 3 撮往后下扫的奶白毛（接到颈下、胸前围兜）
  for (const sx of [-1, 1]) {
    for (const [x, y, z, dx, dy, dz, r, L, sd] of [[0.05, 0.03, 0.026, 0.35, -0.5, -0.78, 0.017, 1.05, 41], [0.056, 0.05, 0.004, 0.45, -0.3, -0.8, 0.015, 1.05, 43], [0.038, 0.016, 0.016, 0.2, -0.8, -0.55, 0.015, 1.0, 45]]) {
      const M = new THREE.Matrix4().compose(V(sx * x, y, z), quatTo(V(0, 1, 0), V(sx * dx, dy, dz)), V(r, r * L, r * 0.6));
      const g = part(kh, tuftDrop(low ? 1 : 2, sd + (sx > 0 ? 1 : 0)), coat(C0), M, lumpFur(1, r * 1.6, V(0, -1, 0), V(0, 0, -1), (q) => [ramp(0.35 - q.y, 0.7), 0]));
      envNormals(g, () => V(0, 0.045, 0.012), 0.7);
    }
  }
  // 眼：杏仁形（上眼线平一点、外眼角略挑 = 骄傲的半眯），棕色虹膜 + 黑瞳 + 深色眼线一圈；一粒暖白大高光 + 一粒小的；
  //     上眼线一道深色细线往外眼角拖出一点（眼睑）。睁眼部件 = EYE_OPEN（uSt2.x 眨），闭眼 = 一道往下弯的弧（EYE_SHUT）
  for (const sx of [-1, 1]) {
    const dir = EYE_D(sx), c = onSkull(dir, 1.012), n = skullN(c);   // 眼贴在头骨表面略外（头骨有起伏：埋进去的话上沿被吃掉，眼线就浮在眼上面像眉毛）
    const xa = new THREE.Vector3().crossVectors(V(0, 1, 0), n).normalize(), ya = new THREE.Vector3().crossVectors(n, xa).normalize();
    const B = new THREE.Matrix4().makeBasis(xa, ya, n).setPosition(c);
    const W = 0.0245, Hh = 0.0158, Dd = 0.0092;
    // 上眼睑 = 一条斜直线（内眼角低、外眼角高）把眼的上沿削平：骄傲的半眯（凶萌），下沿保持圆
    const lidY = (xo) => 0.64 + 0.2 * xo;
    const natY = (x, y, xo) => (y > 0 ? 0.9 : 1.0) * y * (1 - 0.3 * x * x) + 0.12 * xo * (1 - 0.3 * Math.abs(y));
    const al = lumpSphere(1, { detail: d3, amp: 0 });
    { const P = al.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), xo = sx * x; P.setXYZ(i, x, Math.min(natY(x, y, xo), lidY(xo)), z * (z > 0 ? 1 : 0.35)); } al.computeVertexNormals(); }
    const Me = B.clone().multiply(new THREE.Matrix4().makeScale(W, Hh, Dd));
    const EO = { op: ST_OP.EYE_OPEN };
    tag(part(kh, al, { row: ROW.WOOD, ofs: 0.06, gloss: 1.0 }, Me, flatFur((p) => {
      const r = Math.hypot(p.x * 0.92, (p.y + 0.02 - 0.12 * sx * p.x) * 1.05);
      return [0, Math.max(ramp(0.58 - r, 0.16), ramp(r - 0.95, 0.06), ramp(p.y - lidY(sx * p.x) + 0.06, 0.08))];
    })), EO, c.toArray());
    for (const [hx, hy, rr] of [[-0.26, 0.12, 0.005], [0.42, -0.44, 0.0018]]) {
      const hl = V(sx * hx, hy, 0.95).applyMatrix4(Me);
      tag(part(kh, lumpSphere(rr, { detail: 1, amp: 0 }), { row: ROW.WHITE, ofs: 0.85 }, TRS(hl.x, hl.y, hl.z), flatFur()), EO, c.toArray());
    }
    // 上眼线（眼睑）：沿削平的那条斜线，往外眼角稍粗、再往后上拖出一点点
    const lid = [];
    for (let k = 0; k <= 8; k++) {
      const xo = -0.5 + 1.3 * k / 8, x = sx * xo, cl = Math.min(1, Math.abs(x));
      const yt = Math.min(natY(x, Math.sqrt(Math.max(0, 1 - cl * cl)), xo), lidY(xo)) + (xo > 1 ? 0.22 * (xo - 1) : 0);
      lid.push(V(x, yt - 0.02, 0.6 * Math.sqrt(Math.max(0, 1 - cl * cl)) + 0.25).applyMatrix4(Me));
    }
    tag(part(kh, sweep(new THREE.CatmullRomCurve3(lid), { segs: 12, radial: 4, rw: (t) => 0.0003 + 0.0012 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.05 + t * 0.82)), 0.8), rh: 0.0009, up: n }), { row: ROW.IRON, ofs: -0.06 }, null, flatFur()), EO, c.toArray());
    // 闭眼：一道往下弯的弧
    const arc = new THREE.QuadraticBezierCurve3(V(-W * 1.05, 0.002, 0), V(0, -0.011, 0.003), V(W * 1.05, 0.002 + 0.004 * sx, 0));
    const arcM = B.clone().multiply(TRS(0, 0, Dd * 0.6));
    tag(part(kh, sweep(arc, { segs: 8, radial: 4, rw: 0.0022, rh: 0.0016 }), { row: ROW.IRON, ofs: -0.02 }, arcM, flatFur()), { op: ST_OP.EYE_SHUT }, c.toArray());
    EYES.push(c);
  }
  // 耳：小尖耳（外毛色、里深一点），往外后斜；耳簇 = 3 缕往上往后扫的火苗形长毛（基部宽、互相叠成一团，梢细而弯）
  //     耳 + 耳簇都是 EAR 部件（支点在耳根）：uSt2.y 偏离 1 = 往后外倒（落地、吓一跳时弹簧抖）
  for (const sx of [-1, 1]) {
    const E = V(sx * 0.037, 0.124, -0.016), Re = new THREE.Euler(-0.3, sx * 0.3, -sx * 0.3);
    const M = TRS(E.x, E.y, E.z, Re.x, Re.y, Re.z);
    const EA = { op: ST_OP.EAR, seq: sx };
    const earP = [[0.022, 0], [0.021, 0.014], [0.016, 0.029], [0.009, 0.04], [0.003, 0.047], [0, 0.049]];
    tag(part(kh, lathe(earP, 12), coat(C0 - 0.02), M.clone().multiply(TRS(0, 0, 0, 0, 0, 0, 1, 1, 0.5)), latheFur(earP, 12, 0.75, 1)), EA, E.toArray());
    const inP = [[0.014, 0], [0.012, 0.016], [0.007, 0.03], [0, 0.038]];
    tag(part(kh, lathe(inP, 8), coat(C0 - 0.18), M.clone().multiply(TRS(0, 0.005, 0.008, 0, 0, 0, 1, 1, 0.3)), latheFur(inP, 8, 0.75, 1)), EA, E.toArray());
    // 耳簇（头本地）：从耳尖下面一点起，往上、往后扫，梢往后勾
    const tip = V(0, 0.034, -0.004).applyMatrix4(M);
    // 三缕：中间最长；前一缕往外岔、短一点；后一缕更往后倒。每缕沿路径积分：先往上，越往梢越往后倒（θ 从 0.15 到 1.25 rad）
    const STR = [[0, 1.0, 0, 0.0175], [1, 0.82, 0.7, 0.0145], [-1, 0.84, -0.6, 0.015], [0.5, 0.66, 0.35, 0.0125], [-0.5, 0.62, -0.3, 0.012]];
    for (const [o, Ls, sw, w0] of STR) {
      const b = V(0, 0.026, -0.003).applyMatrix4(M).add(V(sx * 0.003 * o, 0, -0.004 * o));
      const pts = [b.clone()], L = 0.118 * Ls, NSTEP = 6;
      let y = 0, z = 0;
      for (let k = 1; k <= NSTEP; k++) {
        const u = k / NSTEP, th = 0.05 + (0.62 + 0.3 * Math.max(0, -sw)) * Math.pow(u, 1.6);
        y += Math.cos(th) * L / NSTEP; z -= Math.sin(th) * L / NSTEP;
        pts.push(b.clone().add(V(sx * (0.002 + 0.012 * Math.max(0, sw)) * u, y, z + 0.022 * sw * u)));
      }
      const c = new THREE.CatmullRomCurve3(pts);
      const rw = (t) => w0 * (t < 0.3 ? 0.85 + 0.5 * t : Math.pow(Math.max(0, 1 - (t - 0.3) / 0.7), 1.1)) + 0.0004, rh = (t) => rw(t) * 0.75;
      tag(part(kh, sweep(c, { segs: low ? 10 : 14, radial: 6, rw, rh, up: V(sx, 0, 0) }), { ...coat(C0 - 0.05), ofs: (p) => C0 - 0.05 - 0.2 * sat((p.y - b.y) / 0.06) }, null,
        tubeFur(c, low ? 10 : 14, 6, rw, rh, 0.75, 1, (s) => [0, ramp(s - 0.62, 0.4)])), EA, E.toArray());
    }
    EARS.push(E);
  }
  headGeo = finish(kh, (p, n, o) => {   // 嚼：下颌往下一点、两腮往外鼓一点
    const jaw = sstep(0.045, 0.02, p.y) * sstep(0.03, 0.08, p.z);
    const cheek = sstep(0.035, 0.06, Math.abs(p.x)) * sstep(0.07, 0.03, p.y) * sstep(-0.03, 0.03, p.z);
    o.y -= 0.0045 * jaw; o.x += Math.sign(p.x) * 0.004 * cheek; o.z += 0.002 * jaw;
  });
  }   // [sq4] 第三版代码头 / 身子到此

  // ———————— limbs（CPU 蒙皮；root 本地静止姿态） ————————
  // 骨号：0 左肩、1 左肘、2 右肩、3 右肘、4 松果、5 后脚、6 身子（脚踝接进大腿）、7.. 尾巴采样骨（TAIL_K 个）
  const BONE = { shL: 0, elL: 1, shR: 2, elR: 3, nut: 4, feet: 5, body: 6, tail: 7 };
  const kl = new PropKit();
  const T4 = n4d ? prepTail(low ? n4d.tailLo : n4d.tail, n4d.tailLine) : null;   // [sq4·2d] N4D 尾巴（手机用减面档）
  const TL = tailRest(T4 ? T4.pts : TAIL_PTS);
  // 尾巴：芯 + 8 排两头尖的毛撮（沿脊线错开），蒙皮 s = 构造时的脊线参数
  const tailSkin = (s) => { const x = Math.min(1, Math.max(0, s)) * (TAIL_K - 1), i = Math.min(TAIL_K - 2, Math.floor(x)); return [BONE.tail + i, BONE.tail + i + 1, x - i, s]; };
  const tailParts = [];
  if (T4) buildTail4(kl, { T: T4, TL, tailSkin });   // [sq4·2d] 第四版：N4D 尾巴；下面整段（芯 + 毛撮 + 尾尖 + 霜边）只给第三版（?sq=3）
  else {
    const segs = low ? 28 : 40, radial = low ? 10 : 12;
    const rw = (t) => TRin(t), rh = (t) => TRx(t);
    // 截面：+B 方向起算（sweep 的 a = 0）；接缝放在 −B（卷的外侧 = 尾巴靠背那一侧，被身子挡着）
    const g = part(kl, sweep(TL.curve, { segs, radial, rw, rh, up: V(1, 0, 0) }), coat(C0), null, tubeFur(TL.curve, segs, radial, rw, rh, 0.5, 1),
      (j) => tailSkin(j >= (segs + 1) * radial ? j - (segs + 1) * radial : Math.floor(j / radial) / segs));
    tailParts.push(g);
    // 毛撮
    const rows = 8, F = { c: V(0, 0, 0), t: V(0, 0, 0), b: V(0, 0, 0) };
    for (let r = 0; r < rows; r++) {
      const phi0 = (r / rows) * TAU;
      const n = low ? 9 : 11;
      for (let j = 0; j < n; j++) {
        const s0 = 0.14 + (j + (r % 2) * 0.5) * (0.84 / n), len = 0.12 + 0.03 * Math.sin(j * 1.7 + r);
        if (s0 > 0.95) continue;
        const phi = phi0 + 0.25 * Math.sin(j * 2.3 + r * 1.1);
        const pts = [], ss = [];
        for (let k = 0; k <= 4; k++) {
          const u = k / 4, s = s0 + len * u;
          TL.at(s, F);
          const rin = TRin(Math.min(1, s)), rx = TRx(Math.min(1, s));
          const reach = 0.52 + (0.56 - 0.3 * sstep(0.7, 0.9, s)) * Math.pow(u, 0.8) + 0.05 * Math.sin(j + r * 0.7);
          pts.push(F.c.clone().addScaledVector(F.b, Math.cos(phi) * rin * reach).addScaledVector(TL.N, Math.sin(phi) * rx * reach)); ss.push(s);
        }
        const c = new THREE.CatmullRomCurve3(pts);
        const rm = TRin(Math.min(1, s0 + len * 0.4));
        const w = (0.36 + 0.07 * Math.cos(j * 1.3 + r)) * rm;
        const rwT = (t) => w * (t < 0.22 ? 0.55 + 0.45 * Math.sin((Math.PI / 2) * t / 0.22) : Math.pow(Math.max(0, 1 - (t - 0.22) / 0.78), 0.9)) + 0.0006;
        const rhT = (t) => rwT(t) * 0.5;
        TL.at(s0, F);
        const up = F.b.clone().multiplyScalar(Math.cos(phi)).addScaledVector(TL.N, Math.sin(phi));
        const tsg = low ? 4 : 6, trd = 5;
        const sOf = (j2) => { const ring = (tsg + 1) * trd; const t = j2 >= ring ? j2 - ring : Math.floor(j2 / trd) / tsg; return s0 + len * t; };
        const gt = part(kl, sweep(c, { segs: tsg, radial: trd, rw: rwT, rh: rhT, up }), coat(C0), null, tubeFur(c, tsg, trd, rwT, rhT, 0.75, 1), (j2) => tailSkin(sOf(j2)));
        tailParts.push(gt);
      }
    }
    // 尾尖：一团圆蓬蓬的奶白毛尖（7 撮往外张开再收拢，短而宽 —— 不是一根根冰棱）
    for (let k = 0; k < 7; k++) {
      const phi = (k / 7) * TAU + 0.4, s0 = 0.86, len = 0.065 + 0.01 * Math.sin(k * 2.1);
      const pts = [];
      for (let q = 0; q <= 4; q++) { const u = q / 4, s = s0 + len * u; TL.at(s, F); const rr = TRin(Math.min(1, s)) * (0.7 + 0.75 * Math.sin(Math.PI * 0.7 * u)); pts.push(F.c.clone().addScaledVector(F.b, Math.cos(phi) * rr).addScaledVector(TL.N, Math.sin(phi) * rr * 0.85)); }
      const c = new THREE.CatmullRomCurve3(pts), w = 0.62 * TRin(0.86);
      const rwT = (t) => w * (t < 0.3 ? 0.7 + 0.3 * t / 0.3 : Math.pow(1 - (t - 0.3) / 0.7, 0.8)) + 0.0006, rhT = (t) => rwT(t) * 0.65;
      TL.at(s0, F);
      const sOf = (j2) => { const ring = 8 * 6; const t = j2 >= ring ? j2 - ring : Math.floor(j2 / 6) / 7; return s0 + len * t; };
      tailParts.push(part(kl, sweep(c, { segs: 7, radial: 6, rw: rwT, rh: rhT, up: F.b }), coat(C0), null, tubeFur(c, 7, 6, rwT, rhT, 0.75, 1), (j2) => tailSkin(sOf(j2))));
    }
    // 尾巴的色：卷的外侧（−B）上半段霜白、尾尖奶白；中间两道往尾尖张开的 V 形深带；贴地那段暗一点；包络法线
    const p = V(0, 0, 0), d = V(0, 0, 0), nn = V(0, 0, 0), e = V(0, 0, 0);
    for (const g of tailParts) {
      const P = g.attributes.position, Nn = g.attributes.normal, S = g.attributes.aSkin, A = g.attributes.aFur, Tn = g.attributes.aTone;
      for (let i = 0; i < P.count; i++) {
        const s = S.getW(i);
        p.fromBufferAttribute(P, i); TL.at(s, F);
        d.copy(p).sub(F.c);
        const db = d.dot(F.b), dn = d.dot(TL.N), rin = Math.max(1e-3, TRin(Math.min(1, s))), rx = Math.max(1e-3, TRx(Math.min(1, s)));
        const phi = Math.atan2(dn / rx, db / rin), rho = Math.hypot(db / rin, dn / rx);
        const outer = -Math.cos(phi);   // 1 = 卷的外侧（−B）
        const frost = sstep(0.6, 0.74, s) * ramp(outer - 0.58 + 0.35 * (rho - 1) + jag(p, 60, 0.12), 0.24);
        const tipW = ramp(s - 0.885 + jag(p, 50, 0.03), 0.05) * ramp(outer + 0.45, 0.5);   // 尾尖奶白只在外侧和两面：卷的下面（内侧）保持毛色，不挂成一缕缕白冰棱
        const vband = s - 0.1 * Math.abs(Math.sin(phi)) - 0.06 * outer;
        const band = Math.max(sstep(0.3, 0.36, vband) * (1 - sstep(0.46, 0.52, vband)), sstep(0.6, 0.65, vband) * (1 - sstep(0.72, 0.77, vband))) * (1 - frost);
        A.setZ(i, Math.max(frost, tipW)); A.setW(i, 0);
        Tn.setY(i, Tn.getY(i) - 0.16 * band - 0.08 * (1 - sstep(0.12, 0.3, s)) + jag(p, 30, 0.04));
        // 包络法线：截面椭圆的法线（往外）
        e.copy(F.b).multiplyScalar(db / (rin * rin)).addScaledVector(TL.N, dn / (rx * rx)).addScaledVector(F.t, d.dot(F.t) / (rin * rin) * 0.5).normalize();
        nn.fromBufferAttribute(Nn, i).lerp(e, 0.7).normalize();
        Nn.setXYZ(i, nn.x, nn.y, nn.z);
      }
    }
  }
  // 前爪（肩本地静止：沿 −y 垂下）：上臂到腕一根连续的车削管（肘处两骨平滑过渡）+ 爪心 + 四个小指头 + 深色小爪尖
  const shRest = (sx) => V(sx * SH.x, HIP.y + SH.y, HIP.z + SH.z);
  if (n4d) buildLimbs4(kl, { BONE, shRest, low, d3 });   // [sq4·2] 代码四肢：小手套前爪（三道指缝）+ 宽后脚，颜色是毛色暗一档
  // [sq4] 第一阶段：N4D 躯干自带（和胸粘着的）前爪、后脚，代码的前爪 / 后脚先不建（骨架、IK 照常跑；阶段 2 换成代码四肢）
  for (const sx of n4d ? [] : [-1, 1]) {
    const b0 = sx > 0 ? BONE.shL : BONE.shR, b1 = sx > 0 ? BONE.elL : BONE.elR, S0 = shRest(sx);
    const L1 = ARM.L1, L2 = ARM.L2;
    const prof = [[0, 0.02], [0.018, 0.014], [0.0225, 0.0], [0.021, -0.02], [0.018, -L1], [0.0158, -L1 - 0.022], [0.0135, -L1 - L2 + 0.008], [0.012, -L1 - L2 + 0.002], [0, -L1 - L2 - 0.004]];
    const pr = prof.slice().reverse();   // lathe 自下而上
    const segs = low ? 8 : 10;
    const skinArm = (j, p) => [b0, b1, sstep(-L1 + 0.012, -L1 - 0.012, p.y), 0];
    part(kl, lathe(pr, segs), coat(C0 - 0.03), TRS(S0.x, S0.y, S0.z), latheFur(pr, segs, 0.25, 1), skinArm);
    // 爪：爪心（略压扁）+ 四个往前下卷的小指头 + 深色爪尖
    const py = -L1 - L2;
    part(kl, lumpSphere(1, { detail: 2, amp: 0.02, seed: 50 + sx }), coat(C0 - 0.1), TRS(S0.x, S0.y + py, S0.z + 0.004, 0, 0, 0, 0.0155, 0.014, 0.0158), lumpFur(1, 0.012, V(0, 1, 0), V(0, -1, -0.2)), [b1, b1, 0, 0]);
    for (let f = 0; f < 4; f++) {
      const x = (f - 1.5) * 0.0074, fx = S0.x + x;
      part(kl, lumpSphere(1, { detail: 1, amp: 0.03, seed: 52 + f }), coat(C0 - 0.14), TRS(fx, S0.y + py - 0.009, S0.z + 0.013, 0.5, 0, 0, 0.0042, 0.0068, 0.0046), flatFur(), [b1, b1, 0, 0]);
      part(kl, lathe([[0.0016, 0], [0.0008, 0.0045], [0, 0.007]], 5), { row: ROW.IRON, ofs: 0.06, gloss: 0.5 }, TRS(fx, S0.y + py - 0.0145, S0.z + 0.0145, Math.PI - 0.4, 0, 0), flatFur(() => [0, 1]), [b1, b1, 0, 0]);
    }
  }
  // 后脚（root 本地，支点在脚尖 FEET_PIVOT）：长脚掌 + 四个脚趾 + 深色小爪；脚踝一段从脚跟连进大腿（脚跟那头跟脚、上头跟身子）
  for (const sx of n4d ? [] : [-1, 1]) {
    const x = sx * 0.068;
    const ft = lumpSphere(1, { detail: d3, amp: 0.015, seed: 60 + sx });
    { const P = ft.attributes.position; for (let i = 0; i < P.count; i++) { const z = P.getZ(i); P.setY(i, P.getY(i) * (1 - 0.25 * Math.max(0, z)) + 0.15 * Math.max(0, -z)); P.setX(i, P.getX(i) * (1 + 0.15 * z)); } ft.computeVertexNormals(); }
    part(kl, ft, { ...coat(C0 - 0.08), ao: (p) => -0.08 * sat(1 - p.y / 0.02) }, TRS(x, 0.016, 0.05, 0, sx * 0.08, 0, 0.03, 0.016, 0.08), lumpFur(1, 0.07, V(0, 0.3, -1), V(0, -1, 0.2)), [BONE.feet, BONE.feet, 0, 0]);
    for (let k = 0; k < 4; k++) {
      const a = (k - 1.5) * 0.36 + sx * 0.08, tx = x + Math.sin(a) * 0.024 + sx * 0.004, tz = 0.122 + Math.cos(a) * 0.006 - Math.abs(k - 1.5) * 0.006;
      part(kl, lumpSphere(1, { detail: 1, amp: 0.03, seed: 62 + k }), coat(C0 - 0.12), TRS(tx, 0.009, tz, 0, a, 0, 0.0078, 0.0072, 0.0115), flatFur(), [BONE.feet, BONE.feet, 0, 0]);
      part(kl, lathe([[0.0018, 0], [0.0009, 0.005], [0, 0.0085]], 5), { row: ROW.IRON, ofs: 0.08, gloss: 0.5 }, TRS(tx, 0.0055, tz + 0.0105, Math.PI / 2 + 0.45, a, 0), flatFur(() => [0, 1]), [BONE.feet, BONE.feet, 0, 0]);
    }
    // 脚踝：脚跟 → 大腿里
    const ak = new THREE.CatmullRomCurve3([V(x, 0.022, 0.0), V(x + sx * 0.004, 0.035, -0.022), V(x + sx * 0.006, 0.065, -0.03), V(x + sx * 0.008, 0.09, -0.015)]);
    const aw = (t) => 0.017 + 0.012 * t;
    part(kl, sweep(ak, { segs: 8, radial: 9, rw: aw, up: V(1, 0, 0) }), coat(C0 - 0.04), null, tubeFur(ak, 8, 9, aw, aw, 0.75, 1), (j) => {
      const t = j >= 9 * 9 ? (j - 81) : Math.floor(j / 9) / 8; const w = sstep(0.25, 0.85, t); return [BONE.feet, BONE.body, w, 0];
    });
  }
  // 松果（松果本地：卵形芯 + 6 圈往外翘的鳞片，暗棕、鳞尖亮）
  {
    const NB = (p) => [BONE.nut, BONE.nut, 0, 0];
    const CK = 1.5;   // 松果比上一版大一半（参考里捧着的松果约半个头宽）
    part(kl, lumpSphere(1, { detail: 2, amp: 0.02, seed: 70 }), { row: ROW.WOOD, ofs: 0.05 }, TRS(0, 0, 0, 0, 0, 0, 0.016 * CK, 0.025 * CK, 0.016 * CK), flatFur(), NB);
    for (let r = 0; r < 6; r++) {
      const y = (-0.022 + r * 0.0088) * CK, rr = (0.016 * Math.sin(Math.PI * (r + 0.7) / 6.4) + 0.004) * CK;
      for (let j = 0; j < 7; j++) {
        const a = (j + r * 0.5) / 7 * TAU;
        part(kl, lumpSphere(1, { detail: 0, amp: 0.05, seed: 71 + j }), { row: ROW.WOOD, ofs: (p) => 0.16 + 0.22 * sstep(0.0, 0.022 * CK, Math.hypot(p.x, p.z)) }, TRS(Math.cos(a) * rr, y, Math.sin(a) * rr, 0, -a, 0.9, 0.0085 * CK, 0.0033 * CK, 0.0075 * CK), flatFur(), NB);
      }
    }
  }
  // 合成 limbs：蒙皮数据取出来（回索引之后），从几何里删掉
  const limbGeo = finish(kl);
  const SK = limbGeo.attributes.aSkin;
  const nV = SK.count, skB = new Uint16Array(nV * 2), skW = new Float32Array(nV), skS = new Float32Array(nV);
  for (let i = 0; i < nV; i++) { skB[i * 2] = SK.getX(i); skB[i * 2 + 1] = SK.getY(i); skW[i] = SK.getZ(i); skS[i] = SK.getW(i); }
  limbGeo.deleteAttribute('aSkin');
  limbGeo.boundingSphere = new THREE.Sphere(V(0, 0.25, -0.05), 0.75);   // 蒙皮后会动：手给一个够大的
  limbGeo.boundingBox = null;
  limbGeo.attributes.position.setUsage(THREE.DynamicDrawUsage);
  limbGeo.attributes.normal.setUsage(THREE.DynamicDrawUsage);
  // [p24·加载] 蒙皮的分组、撑点（Skin 构造时要的，只取决于静止顶点和蒙皮数据）：两只共用，也一起烘进文件
  const skinPre = skinPrep(limbGeo.attributes.position, { B: skB, W: skW, S: skS });
  return { bodyGeo, headGeo, limbGeo, sk: { B: skB, W: skW, S: skS }, TL: { C: TL.C, T: TL.T, B: TL.B }, skinPre, eyes: EYES, ears: EARS, neck0, mouth2D: Hs ? Hs.mouth2D : null, mouthZ: Hs ? Hs.mouthZ : null };
}

/** 返回 { root, parts, mat, skin }。[sq4] n4d = loadN4D() 的结果：有就用 N4D 的头（+ 第一阶段暂用的躯干），没有 = 第三版代码模型 */
export function buildSquirrel({ low = false, n4d = null } = {}) {
  const G = squirrelGeo({ low, n4d });   // [p24·加载] 几何算一次（或烘焙好的），两只共用
  // 和小狐狸同一套着色（同一程序），只改本实例的 uniform：
  //   三色块、交界被笔推毛；受光偶尔借 SOIL 暖褐、背光借 CLIFF 紫（参考里的紫影）
  // [sq4] 有 N4D 时再接松鼠自己的一层（sqShader：侧光、柔交界、§7 色表；缓存键 +'|sq4:1' → 只有松鼠用的 1 个新程序）
  const fox = foxShader(stateMaterial('guest', {
    term: 0.82, floor: 0.05, gain: 1.6, mottle: 0.035, bands: 0.58,
    brush: { jit: 0.36, stroke: 0.12, dry: 0.26, dryLift: 0.16, tintMot: 0, temper: [ROW.SOIL, ROW.ROCK, 0.3, 0.22] },   // 第三版的值；[sq4·2g] 第四版在下面另调
  }));
  const mat = n4d ? sqShader(fox) : fox;
  if (n4d) {
    mat.userData.U.uFloor.value = 0.3;
    // [sq4·2g] 评审：尾巴上大块硬边的紫、刮花的笔丝 —— 三档色块收一点（硬边少）、块内短笔触和干笔擦边减弱、冷暖借色（背光借 ROCK 紫）减半
    const U = mat.userData.U; U.uBands.value = 0.4; U.uBrushStroke.value = 0.06; U.uBrushDry.value = 0.14; U.uMottle.value = 0.025; U.uBrushTemper.value.set(ROW.SOIL, ROW.ROCK, 0.3, 0.1);
  }
  // [sq4·2] 骨架尺寸随模型：第四版的身子是 N4D 的梨形（肩更宽、爪子更靠前、后脚更宽）。index.js 从返回的 rig 读
  const RIG = n4d ? RIG4 : RIG3;
  const SH = RIG.sh, AL1 = RIG.L1, AL2 = RIG.L2;   // [sq4] 背光面不压到最暗：暗部是一整块中暗紫，最暗那档只留给缝里
  const FU = mat.userData.FU, SU = mat.userData.SU;
  // 松鼠比小狐狸小一半多（建模单位）：笔触贴图按毛的弧长铺得更密，屏上一笔的大小和小狐狸差不多
  FU.uFurTile.value.set(1 / 0.28, 1 / 0.1, 1 / 0.55, 1 / 0.45);
  FU.uFurMask.value.set(0.07, n4d ? 0.3 : 0.55, 0.45, 0.62);   // [sq4·2g] 第四版：奶白分界被笔触推得少一点（围脖边不锯齿）
  FU.uFurOfs.value.set(0.26, 0.12);
  SU.uSt2.value.set(1, 1, 0, 0);   // 睁眼、耳朵竖着
  SU.uSt0.value.set(0.7, 0, 0, 0); // 鼻头原大（GROW：k = grow / 0.7）

  if (n4d) {   // [sq4] 嘴印的折线（头本地）
    const MU = mat.userData.SQ;
    G.mouth2D.forEach(([x, y], i) => MU.uSqMouth.value[i].set(x, y));
    MU.uSqMouthP.value.y = G.mouthZ;
  }
  const { bodyGeo, headGeo, sk, TL } = G, EYES = G.eyes, EARS = G.ears, neck0 = G.neck0;
  const limbGeo = G.limbGeo.clone();                 // CPU 蒙皮每帧改 position / normal：每只一份
  const skB = sk.B, skW = sk.W, skS = sk.S;
  // ———————— 组装 ————————
  const depth = stateDepthMaterial(SU);
  const mk = (geo, name) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.castShadow = true; m.receiveShadow = true; m.customDepthMaterial = depth; m.updateMorphTargets(); return m; };
  const root = new THREE.Group(); root.name = 'companion-squirrel';
  const feet = new THREE.Group(); feet.name = 'feet'; feet.position.set(0, 0, RIG.feetPivot);
  const nut = new THREE.Group(); nut.name = 'nut'; nut.visible = false;   // 啃的时候才显示（蒙皮里按 visible 缩到 0）
  const hip = new THREE.Group(); hip.name = 'hip'; hip.position.set(0, HIP.y, HIP.z);
  const body = mk(bodyGeo, 'body');
  const neck = new THREE.Group(); neck.name = 'neck'; neck.position.set(0, neck0.y, neck0.z);
  const head = mk(headGeo, 'head');
  if (!n4d) head.scale.setScalar(1.18);   // 头大一点（参考：头宽约身宽的六成，可爱比例）；[sq4] N4D 头的放大已烘进顶点（SCULPT.head）
  neck.add(head);
  const arm = (sx) => {
    const sh = new THREE.Group(); sh.position.set(sx * SH.x, SH.y, SH.z);
    const el = new THREE.Group(); el.position.set(0, -AL1, 0);
    sh.add(el);
    return { sh, el };
  };
  const aL = arm(1), aR = arm(-1);
  hip.add(body, neck, aL.sh, aR.sh);
  const limbs = mk(limbGeo, 'limbs');
  limbs.frustumCulled = false;
  root.add(feet, nut, hip, limbs);
  const skin = new Skin(limbs, root, [aL.sh, aL.el, aR.sh, aR.el, nut, feet, body], { B: skB, W: skW, S: skS }, TL, hip, G.skinPre);
  const parts = { feet, nut, hip, body, neck, head, limbs, armL: aL.sh, armR: aR.sh, elbowL: aL.el, elbowR: aR.el };
  const rig = { shoulder: SH, L1: AL1, L2: AL2, feetPivot: RIG.feetPivot, chest: RIG.chest, chestAsym: RIG.chestAsym, face: RIG.face, idleYaw: RIG.idleYaw, tailYaw: RIG.tailYaw, tailSideIn: RIG.tailSideIn, tailFluff: RIG.tailFluff, hopTuck: RIG.hopTuck, turnStep: RIG.turnStep, turnHop: RIG.turnHop };
  return { root, parts, mat, SU, skin, eyes: EYES, ears: EARS, neck0, rig, sculpt: !!n4d };
}

// ———————————————————————————— CPU 蒙皮 ————————————————————————————
// 每个顶点两根骨 + 一个权重（p' = (1−w)·S_b0·p + w·S_b1·p，法线同理再归一）。骨矩阵 S = 骨此刻（相对 root）× 骨静止（相对 root）⁻¹。
// 尾巴的采样骨不是 Object3D：setTail() 按弹簧给的弯 / 侧摆角沿脊线连续积分出来（弯曲分布在关节之间，脊线处处光滑，没有关节折角）。
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _s = new THREE.Vector3();
const _X = new THREE.Vector3(1, 0, 0), _ry = new THREE.Matrix4();
/**
 * [p24·加载] Skin 构造时那两样（算法一字不改，从构造函数里挪出来）：只取决于静止顶点和蒙皮数据，两只松鼠一样 → 算一次共用（也烘进文件）。
 *   groups：顶点按（骨 0, 骨 1）分组，两根骨这一帧都没动的组整组跳过（坐着时后脚、收着的松果不用每帧重算）
 *   probes：每根骨的撑点（静止，root 本地；顶点归主骨）
 */
export function skinPrep(P, sk) {
  const groups = new Map();
  for (let i = 0; i < P.count; i++) { const k = sk.B[i * 2] * 1024 + sk.B[i * 2 + 1]; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
  const G = [...groups.entries()].map(([k, list]) => ({ a: Math.floor(k / 1024), b: k % 1024, idx: Uint32Array.from(list) }));
  const probes = [];
  const owner = (i) => (sk.W[i] < 0.5 ? sk.B[i * 2] : sk.B[i * 2 + 1]);
  const byBone = new Map();
  for (let i = 0; i < P.count; i++) { const b = owner(i); if (!byBone.has(b)) byBone.set(b, []); byBone.get(b).push(i); }
  for (const [b, list] of byBone) {
    const set = new Set(list);
    probes.push({ b, pts: supportOf(P, (i) => set.has(i)) });
  }
  return { groups: G, probes };
}
export class Skin {
  constructor(mesh, root, bones, sk, TL, hip, pre = null) {   // [p24·加载] pre = skinPrep 的结果（两只共用 / 烘焙好的）；不给就现算
    this.mesh = mesh; this.root = root; this.bones = bones; this.sk = sk; this.TL = TL; this.hip = hip;
    const P = mesh.geometry.attributes.position, N = mesh.geometry.attributes.normal;
    this.P = P; this.N = N; this.p0 = new Float32Array(P.array); this.n0 = new Float32Array(N.array);
    const nb = bones.length + TAIL_K;
    this.nb = nb; this.M = new Float32Array(nb * 12);
    // 骨的静止矩阵（相对 root）之逆
    root.updateMatrixWorld(true);
    _inv.copy(root.matrixWorld).invert();
    this.bind = bones.map((b) => new THREE.Matrix4().multiplyMatrices(_inv, b.matrixWorld).invert());
    this.H0inv = new THREE.Matrix4().multiplyMatrices(_inv, hip.matrixWorld).invert();
    // 尾巴静止脊线（臀部本地）
    this.Crest = TL.C.map((c) => c.clone().applyMatrix4(this.H0inv));
    this.Trest = TL.T.map((t) => t.clone());
    this.Brest = TL.B.map((b) => b.clone());
    this.bend = new Float32Array(TAIL_J); this.side = new Float32Array(TAIL_J); this.fluff = 0;
    this.restYaw = 0;   // [sq4·2d] 整根尾巴绕尾根的竖轴（root 本地 y）转多少：静止时把尾巴的面转向罩子外侧（index.js 每帧按朝向写）
    this.Cdef = this.Crest.map((c) => c.clone()); this.Qdef = this.Crest.map(() => new THREE.Quaternion());
    const sp = pre || skinPrep(P, sk);
    this.groups = sp.groups;                           // 顶点按（骨 0, 骨 1）分组（只读，可共用）
    this.Mprev = new Float32Array(nb * 12).fill(NaN); this.dirty = new Uint8Array(nb);
    this.probes = sp.probes;                           // 每根骨的撑点（只读，可共用）
    this.update();
  }
  /** 尾巴：bend[j] / side[j] = 第 j 个关节的弯（绕 x：+ 往前卷）、侧摆（绕截面的 B 轴：出平面）；fluff 截面蓬起 */
  setTail(bend, side, fluff) { for (let j = 0; j < TAIL_J; j++) { this.bend[j] = bend[j]; this.side[j] = side[j]; } this.fluff = fluff; }
  _tailBones() {
    const K = TAIL_K, J = TAIL_J, C = this.Crest, Cd = this.Cdef, Q = this.Qdef;
    // 累积角：关节 j 的弯在 [j/J, (j+1)/J] 这一段里平滑铺开
    const cum = (arr, s) => { let a = 0; for (let j = 0; j < J; j++) a += arr[j] * sstep(j / J, (j + 1) / J, s); return a; };
    Cd[0].copy(C[0]); Q[0].identity();
    let pb = cum(this.bend, 0), ps = cum(this.side, 0);
    for (let i = 1; i < K; i++) {
      const s = i / (K - 1), b = cum(this.bend, s), sd = cum(this.side, s);
      // 本段的增量：先绕 x（平面内的弯），再绕本段静止 B 轴（出平面）；右乘（在静止坐标里）
      _qa.setFromAxisAngle(_X, b - pb); _qb.setFromAxisAngle(this.Brest[i - 1], sd - ps);
      _q.copy(Q[i - 1]).multiply(_qa).multiply(_qb);
      // 位置：上一点 + 半步旋转后的静止段向量
      _qa.copy(Q[i - 1]).slerp(_q, 0.5);
      _v.subVectors(C[i], C[i - 1]).applyQuaternion(_qa);
      Cd[i].copy(Cd[i - 1]).add(_v);
      Q[i].copy(_q);
      pb = b; ps = sd;
    }
    // 骨矩阵（root 本地）：H × T(Cdef) × Q × 蓬 × T(−Crest) × H0⁻¹
    const H = this.hip.matrix;
    if (this.restYaw) { _v.copy(C[0]).applyMatrix4(H); _ry.makeTranslation(_v.x, _v.y, _v.z).multiply(_m.makeRotationY(this.restYaw)).multiply(_m2.makeTranslation(-_v.x, -_v.y, -_v.z)); }
    for (let i = 0; i < K; i++) {
      const s = i / (K - 1), k = 1 + this.fluff * (0.35 + 0.65 * s);
      _s.set(k, k, k);
      _m.compose(Cd[i], Q[i], _s).multiply(_m2.makeTranslation(-C[i].x, -C[i].y, -C[i].z));
      _m2.multiplyMatrices(H, _m).multiply(this.H0inv);
      if (this.restYaw) _m2.premultiply(_ry);
      this._put(this.bones.length + i, _m2);
    }
  }
  _put(b, m) { const e = m.elements, o = b * 12, M = this.M; M[o] = e[0]; M[o + 1] = e[1]; M[o + 2] = e[2]; M[o + 3] = e[4]; M[o + 4] = e[5]; M[o + 5] = e[6]; M[o + 6] = e[8]; M[o + 7] = e[9]; M[o + 8] = e[10]; M[o + 9] = e[12]; M[o + 10] = e[13]; M[o + 11] = e[14]; }
  /** 骨矩阵 → 顶点（调用前 root 以下的矩阵要是新的：root.updateMatrixWorld） */
  update() {
    const root = this.root;
    root.updateMatrixWorld(true);
    _inv.copy(root.matrixWorld).invert();
    for (let b = 0; b < this.bones.length; b++) { _m.multiplyMatrices(_inv, this.bones[b].matrixWorld).multiply(this.bind[b]); this._put(b, _m); }
    this.hip.updateMatrix();
    this._tailBones();
    const M = this.M, Mp = this.Mprev, dirty = this.dirty;
    let any = false;
    for (let b = 0; b < this.nb; b++) { let d = 0; const o = b * 12; for (let q = 0; q < 12; q++) if (!(Math.abs(M[o + q] - Mp[o + q]) < 2e-6)) d = 1;   // 变化不到 2e-6（建模单位，看不见）算没动
      if (d) for (let q = 0; q < 12; q++) Mp[o + q] = M[o + q]; dirty[b] = d; if (d) any = true; }
    if (!any) return;
    this._apply({ P: this.P, N: this.N, p0: this.p0, n0: this.n0, sk: this.sk, groups: this.groups });
  }
  _apply({ P, N, p0, n0, sk, groups }) {
    const M = this.M, Wt = sk.W, pa = P.array, na = N.array, dirty = this.dirty;
    for (const g of groups) {
      if (!dirty[g.a] && !dirty[g.b]) continue;
      const idx = g.idx, a = g.a * 12, b = g.b * 12;
      // 本组两根骨的矩阵（列主序 3×4）只取一次；每个顶点 p' = A·p + w·(B·p − A·p)
      const a0 = M[a], a1 = M[a + 1], a2 = M[a + 2], a3 = M[a + 3], a4 = M[a + 4], a5 = M[a + 5], a6 = M[a + 6], a7 = M[a + 7], a8 = M[a + 8], a9 = M[a + 9], a10 = M[a + 10], a11 = M[a + 11];
      if (a === b) {
        for (let gi = 0; gi < idx.length; gi++) {
          const i3 = idx[gi] * 3, x = p0[i3], y = p0[i3 + 1], z = p0[i3 + 2], nx = n0[i3], ny = n0[i3 + 1], nz = n0[i3 + 2];
          pa[i3] = a0 * x + a3 * y + a6 * z + a9; pa[i3 + 1] = a1 * x + a4 * y + a7 * z + a10; pa[i3 + 2] = a2 * x + a5 * y + a8 * z + a11;
          const ox = a0 * nx + a3 * ny + a6 * nz, oy = a1 * nx + a4 * ny + a7 * nz, oz = a2 * nx + a5 * ny + a8 * nz, l = 1 / (Math.sqrt(ox * ox + oy * oy + oz * oz) || 1);
          na[i3] = ox * l; na[i3 + 1] = oy * l; na[i3 + 2] = oz * l;
        }
        continue;
      }
      const b0 = M[b], b1 = M[b + 1], b2 = M[b + 2], b3 = M[b + 3], b4 = M[b + 4], b5 = M[b + 5], b6 = M[b + 6], b7 = M[b + 7], b8 = M[b + 8], b9 = M[b + 9], b10 = M[b + 10], b11 = M[b + 11];
      for (let gi = 0; gi < idx.length; gi++) {
        const i = idx[gi], i3 = i * 3, w = Wt[i], x = p0[i3], y = p0[i3 + 1], z = p0[i3 + 2], nx = n0[i3], ny = n0[i3 + 1], nz = n0[i3 + 2];
        const px = a0 * x + a3 * y + a6 * z + a9, py = a1 * x + a4 * y + a7 * z + a10, pz = a2 * x + a5 * y + a8 * z + a11;
        pa[i3] = px + w * (b0 * x + b3 * y + b6 * z + b9 - px); pa[i3 + 1] = py + w * (b1 * x + b4 * y + b7 * z + b10 - py); pa[i3 + 2] = pz + w * (b2 * x + b5 * y + b8 * z + b11 - pz);
        const qx = a0 * nx + a3 * ny + a6 * nz, qy = a1 * nx + a4 * ny + a7 * nz, qz = a2 * nx + a5 * ny + a8 * nz;
        const ox = qx + w * (b0 * nx + b3 * ny + b6 * nz - qx), oy = qy + w * (b1 * nx + b4 * ny + b7 * nz - qy), oz = qz + w * (b2 * nx + b5 * ny + b8 * nz - qz), l = 1 / (Math.sqrt(ox * ox + oy * oy + oz * oz) || 1);
        na[i3] = ox * l; na[i3 + 1] = oy * l; na[i3 + 2] = oz * l;
      }
    }
    P.needsUpdate = true; N.needsUpdate = true;
  }
  /** 撑点 → 世界：cb(世界坐标) 对每个点调用一次（壳量罩子用） */
  eachProbe(cb) {
    const M = this.M, mw = this.root.matrixWorld;
    for (const { b, pts } of this.probes) {
      if (b === 4 && !this.bones[4].visible) continue;   // 松果收着时不量
      const o = b * 12;
      for (const q of pts) {
        _w.set(M[o] * q.x + M[o + 3] * q.y + M[o + 6] * q.z + M[o + 9], M[o + 1] * q.x + M[o + 4] * q.y + M[o + 7] * q.z + M[o + 10], M[o + 2] * q.x + M[o + 5] * q.y + M[o + 8] * q.z + M[o + 11]).applyMatrix4(mw);
        cb(_w);
      }
    }
  }
}
