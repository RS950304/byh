// [sq4] 第四版松鼠：头（和第一阶段暂用的躯干）换成 N4D 图生 3D 的雕刻形体；尾巴、耳簇、四肢仍是代码（squirrel.js）。
//   方案：docs/松鼠精度根因与方案.html §5 阶段 1、§7 比例表。这里只放「只依赖 three」的部分（node 里也能跑：自测脚本拿它出遮罩预览）：
//     1 资产：public/companion/squirrel-n4d.bin（src/v2/companion/n4d/pack.py 从 assets-src/n4d-squirrel/ready 打包；位置 u16 量化 + u16 索引 + 每顶点 N4D 基础色 u8×3）
//     2 头的预处理：填平 N4D 雕出来的凶眼窝和眉棱（眼睛由代码另做）、算奶白 / 深色遮罩（N4D 基础色的明度 + 代码画的泪滴眼斑）、量出眼 / 鼻 / 嘴 / 耳尖的位置
//     3 松鼠自己的着色层 sqShader：接在小狐狸的顺毛着色（foxShader）之后，缓存键多 '|sq4:1' → 只有松鼠用，+1 个程序（阴影深度材质不变，仍是 'd2st-depth:1'）
//        · 毛色三段（亮暖 / 中 / 暗紫），奶白、深色各三段 —— 色值是 §7 的色表（uniform，不烘进程序）
//        · 一道「暖色侧光」：明暗交界按相机左上方的一个方向算（只在松鼠材质里；场景的灯一盏没动），交界柔
import * as THREE from 'three';

// —— 尺寸：N4D 坐标（坐高 1.0、脚底 y = 0、脸朝 +z）→ 松鼠 root 本地（建模单位，坐高约 0.45，和第三版一样大） ——
//   头按 §7「头宽约后腿总宽的六成」另放大：N4D 原头宽 0.372 / 后腿总宽 0.708 = 0.53 → ×1.14 ≈ 0.6
export const SCULPT = Object.freeze({ k: 0.45, head: 1.14, pivot: Object.freeze([0, 0.745, 0.02]), drop: 0.014 });   // drop：头往围脖里再沉一点（N4D 单位），放大后的头下沿不露出围脖的锯齿边
export const N4D_URL = 'companion/squirrel-n4d.bin';
// [sq4·2d] A/B：?tail=ready 换成 N4D 原样的尾巴（ready/，Blender 精修之前）—— 另一个小 bin，只有带这个参数时才下
export const TAIL_READY_URL = 'companion/squirrel-tail-ready.bin';

// —— 1 资产 ——
let _p = null;
/** 下载并解析（同一页只下一次）；失败给 null（松鼠退回第三版代码模型，不黑屏） */
export function loadN4D(url = N4D_URL) {
  if (!_p) {
    _p = fetch(url).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
      .then(parseN4D)
      .then((d) => {
        const alt = typeof location !== 'undefined' && new URLSearchParams(location.search).get('tail') === 'ready';
        if (!alt) return d;
        return fetch(TAIL_READY_URL).then((r) => r.arrayBuffer()).then(parseN4D).then((t) => ({ ...d, tail: t.tail, tailLo: t.tailLo, tailLine: t.tailLine || d.tailLine, tailVersion: 'ready' }));
      })
      .catch((e) => { console.warn('[companion] N4D 松鼠没加载到，改用代码模型', e); return null; });
  }
  return _p;
}
export function parseN4D(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  if (u8[0] !== 83 || u8[1] !== 81 || u8[2] !== 52) throw new Error('squirrel-n4d.bin: 文件头不对');
  const n = dv.getUint32(8, true), out = { bytes: buf.byteLength };
  let o = 12;
  for (let k = 0; k < n; k++) {
    const L = u8[o]; let name = ''; for (let i = 0; i < L; i++) name += String.fromCharCode(u8[o + 1 + i]);
    o += 1 + L; o += (4 - (o % 4)) % 4;
    const nV = dv.getUint32(o, true), nI = dv.getUint32(o + 4, true); o += 8;
    const lo = [0, 1, 2].map((i) => dv.getFloat32(o + 4 * i, true)), hi = [0, 1, 2].map((i) => dv.getFloat32(o + 12 + 4 * i, true)); o += 24;
    if (name === 'tailLine') { out[name] = new Float32Array(buf.slice(o, o + nV * 12)); o += nV * 12; o += (4 - (o % 4)) % 4; continue; }   // [sq4·2d] 尾巴中心线：float32 原样
    const q = new Uint16Array(buf, o, nV * 3); o += nV * 6;
    const idx = new Uint16Array(buf.slice(o, o + nI * 2)); o += nI * 2;
    const col = new Uint8Array(buf.slice(o, o + nV * 3)); o += nV * 3; o += (4 - (o % 4)) % 4;
    const P = new Float32Array(nV * 3);
    for (let i = 0; i < nV * 3; i++) { const a = i % 3; P[i] = lo[a] + (q[i] / 65535) * (hi[a] - lo[a]); }
    out[name] = { P, idx, col, nV };
  }
  return out;
}

// —— 网格小工具 ——
const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const LW = [0.2126, 0.7152, 0.0722];
export function neighbors(nV, idx) {
  const s = Array.from({ length: nV }, () => new Set());
  for (let t = 0; t < idx.length; t += 3) { const a = idx[t], b = idx[t + 1], c = idx[t + 2]; s[a].add(b).add(c); s[b].add(a).add(c); s[c].add(a).add(b); }
  return s.map((x) => Int32Array.from(x));
}
/** 椭球距离（N4D 坐标）：|(p − c) / r| */
const edist = (P, i, c, r) => Math.hypot((P[i * 3] - c[0]) / r[0], (P[i * 3 + 1] - c[1]) / r[1], (P[i * 3 + 2] - c[2]) / r[2]);
/**
 * 填平凹窝 / 削平棱：只改「到中心的距离」（方向不动），对它做加权拉普拉斯 —— 收敛到边界上的调和插值：窝填平、棱削平、整体不缩。
 * 再做 Taubin（λ/μ 交替，不缩）把径向移动留下的折痕抹顺。w[i] 0..1 = 这个点参与多少
 */
function fillRadial(P, nb, w, center, iters) {
  const n = w.length, r = new Float32Array(n), U = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const dx = P[i * 3] - center[0], dy = P[i * 3 + 1] - center[1], dz = P[i * 3 + 2] - center[2], l = Math.hypot(dx, dy, dz) || 1;
    r[i] = l; U[i * 3] = dx / l; U[i * 3 + 1] = dy / l; U[i * 3 + 2] = dz / l;
  }
  const act = []; for (let i = 0; i < n; i++) if (w[i] > 0) act.push(i);
  for (let it = 0; it < iters; it++) for (const i of act) { const N = nb[i]; let s = 0; for (let k = 0; k < N.length; k++) s += r[N[k]]; r[i] += w[i] * (s / N.length - r[i]); }
  for (const i of act) { P[i * 3] = center[0] + U[i * 3] * r[i]; P[i * 3 + 1] = center[1] + U[i * 3 + 1] * r[i]; P[i * 3 + 2] = center[2] + U[i * 3 + 2] * r[i]; }
}
function taubin(P, nb, w, pairs) {
  const act = []; for (let i = 0; i < w.length; i++) if (w[i] > 0) act.push(i);
  const T = new Float32Array(act.length * 3);
  for (let it = 0; it < pairs * 2; it++) {
    const f = it % 2 ? -0.53 : 0.5;
    act.forEach((i, a) => {
      const N = nb[i]; let x = 0, y = 0, z = 0;
      for (let k = 0; k < N.length; k++) { const j = N[k] * 3; x += P[j]; y += P[j + 1]; z += P[j + 2]; }
      const m = 1 / N.length, g = f * w[i];
      T[a * 3] = P[i * 3] + g * (x * m - P[i * 3]); T[a * 3 + 1] = P[i * 3 + 1] + g * (y * m - P[i * 3 + 1]); T[a * 3 + 2] = P[i * 3 + 2] + g * (z * m - P[i * 3 + 2]);
    });
    act.forEach((i, a) => { P[i * 3] = T[a * 3]; P[i * 3 + 1] = T[a * 3 + 1]; P[i * 3 + 2] = T[a * 3 + 2]; });
  }
}
/** 射线 × 网格（只在建模时用几次：嘴线贴面） */
const _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3(), _h = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
export function rayMesh(P, idx, o, d) {
  let best = Infinity;
  for (let t = 0; t < idx.length; t += 3) {
    _a.fromArray(P, idx[t] * 3); _b.fromArray(P, idx[t + 1] * 3); _c.fromArray(P, idx[t + 2] * 3);
    _e1.subVectors(_b, _a); _e2.subVectors(_c, _a); _h.crossVectors(d, _e2);
    const det = _e1.dot(_h); if (Math.abs(det) < 1e-12) continue;
    const f = 1 / det; _s.subVectors(o, _a);
    const u = f * _s.dot(_h); if (u < 0 || u > 1) continue;
    _q.crossVectors(_s, _e1); const v = f * d.dot(_q); if (v < 0 || u + v > 1) continue;
    const tt = f * _e2.dot(_q); if (tt > 1e-6 && tt < best) best = tt;
  }
  return best < Infinity ? o.clone().addScaledVector(d, best) : null;
}

// —— 2 头 ——
// N4D 原模上量的点（N4D 坐标）：眼窝中心（深色基础色顶点的重心）、鼻、耳尖
const N4D_EYE = [0.097, 0.856, 0.157], N4D_NOSE = [0.0, 0.829, 0.262], N4D_EAR = [0.0836, 1.092, -0.02];
/**
 * 设计参数（§7 + 用户 12-03）：眼宽 ≈ 头宽 22%、杏仁、上睑略平；眼斑 = 奶白泪滴（宽约眼的 1.7 倍、往后上拖），和吻部的白之间隔一条毛色；
 * 嘴 = 鼻下一小道人中 + 两小弯（啮齿的小嘴，不是猫的 ω）。全是 N4D 坐标的增量，调这里不用重新打包。
 */
export const FACE = {
  eye: { dx: 0.0, dy: 0.004, dz: 0, w: 0.078, h: 0.042, tilt: 0.14, lid: 0.74, depth: 0.22, sink: 0.45, front: 0.35 },
  // 眼斑（单位 = 眼的半宽 / 半高）：椭圆中心往外上偏（ox, oy），半径 rx / ry → 眼前、眼下只剩一道细边，眼上、眼后厚；再往外上拖一条尾巴
  patch: { ox: 0.35, oy: 0.5, rx: 1.45, ry: 1.65, tail: 1.1, tailAng: 0.5, soft: 0.16 },
  stripe: 0.55,           // 眼斑下方那条毛色（0 = 不压吻部的白）
  mouth: { y0: 0.809, y1: 0.799, w: 0.03, dy: 0.0065, up: 0.0035 },
  cream: [0.61, 0.69], dark: [0.4, 0.3],
};

/**
 * 头：返回（全部在「头本地」= 颈支点为原点、已按 SCULPT 缩放）
 *   geo（索引、平滑法线）、cream / dark（每顶点 0..1，接 aFur.zw）、eyes[{ c, n, xa, ya, sx }]、nose{ c, n }、mouthPts[[Vector3…]]、ears[{ tip, sx }]、
 *   center（毛向坐标的中心）、map(v) N4D → 头本地
 */
export function prepHead(d) {
  const { idx, col } = d, nV = d.nV, P = new Float32Array(d.P), P0 = d.P;
  const nb = neighbors(nV, idx);
  const eyeC = [-1, 1].map((sx) => [sx * N4D_EYE[0], N4D_EYE[1], N4D_EYE[2]]);
  // 1 填眼窝、削眉棱（两只眼一块椭球区，边上软过渡）；嘴周围轻轻抹（猫的 ω 褶）
  const w = new Float32Array(nV), wm = new Float32Array(nV);
  for (let i = 0; i < nV; i++) {
    for (const c of eyeC) w[i] = Math.max(w[i], 1 - sstep(0.75, 1.25, edist(P0, i, c, [0.058, 0.045, 0.06])));
    wm[i] = 0.6 * (1 - sstep(0.7, 1.2, edist(P0, i, [0, 0.79, 0.24], [0.06, 0.035, 0.05])));
  }
  fillRadial(P, nb, w, [0, 0.86, 0], 150);
  for (let i = 0; i < nV; i++) wm[i] = Math.max(wm[i], w[i]);
  taubin(P, nb, wm, 20);
  // 2 头本地
  const S = SCULPT.k * SCULPT.head, pv = SCULPT.pivot;
  const map = (v) => new THREE.Vector3((v[0] - pv[0]) * S, (v[1] - pv[1]) * S, (v[2] - pv[2]) * S);
  const L = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) for (let a = 0; a < 3; a++) L[i * 3 + a] = (P[i * 3 + a] - pv[a]) * S;   // 头本地（颈支点 = 原点；整头下沉由颈的位置 SCULPT.drop 管）
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(L, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  const N = geo.attributes.normal;
  // 3 眼：原眼窝那片顶点填平后就在表面上 → 平均位置 / 法线 = 眼心、朝向
  const E = FACE.eye;
  const eyes = eyeC.map((c) => {
    const sx = Math.sign(c[0]); const pc = new THREE.Vector3(), pn = new THREE.Vector3(); let k = 0;
    for (let i = 0; i < nV; i++) if (edist(P0, i, c, [0.022, 0.018, 0.03]) < 1) { pc.x += L[i * 3]; pc.y += L[i * 3 + 1]; pc.z += L[i * 3 + 2]; pn.x += N.getX(i); pn.y += N.getY(i); pn.z += N.getZ(i); k++; }
    pc.divideScalar(k); pn.normalize();
    pc.add(new THREE.Vector3(sx * E.dx, E.dy, E.dz).multiplyScalar(S));
    const xa = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), pn).normalize(), ya = new THREE.Vector3().crossVectors(pn, xa).normalize();
    return { c: pc, n: pn, xa, ya, sx };
  });
  // [sq4·2g] 两只眼严格镜像（N4D 头不严格对称，各自平均出来差 ~1 mm），朝向再往正前收一点：默认机位 3/4 看过去远侧那只不被压扁得太厉害，两只眼的睑线和露出来的面积读成一样
  {
    const [l, r] = eyes, c = new THREE.Vector3((r.c.x - l.c.x) / 2, (r.c.y + l.c.y) / 2, (r.c.z + l.c.z) / 2), n = new THREE.Vector3((r.n.x - l.n.x) / 2, (r.n.y + l.n.y) / 2, (r.n.z + l.n.z) / 2);
    n.add(new THREE.Vector3(0, 0, FACE.eye.front)).normalize();
    for (const e of eyes) {
      e.c.set(e.sx * c.x, c.y, c.z); e.n.set(e.sx * n.x, n.y, n.z);
      e.xa.crossVectors(new THREE.Vector3(0, 1, 0), e.n).normalize(); e.ya.crossVectors(e.n, e.xa).normalize();
    }
  }
  // 4 遮罩：N4D 基础色的明度 → 奶白（下半张脸、下巴、腮）/ 深色（鼻）；眼周一圈换成代码画的泪滴眼斑
  const cream = new Float32Array(nV), dark = new Float32Array(nV), Pt = new THREE.Vector3(), D = new THREE.Vector3();
  const pa = FACE.patch, ew = E.w * S, eh = E.h * S;
  for (let i = 0; i < nV; i++) {
    const lum = (col[i * 3] * LW[0] + col[i * 3 + 1] * LW[1] + col[i * 3 + 2] * LW[2]) / 255;
    let cr = sstep(FACE.cream[0], FACE.cream[1], lum), dk = sstep(FACE.dark[0], FACE.dark[1], lum);
    Pt.fromArray(L, i * 3);
    let zone = 0, patch = 0, stripe = 0;
    for (const e of eyes) {
      D.subVectors(Pt, e.c);
      const zn = D.dot(e.n), x = D.dot(e.xa) * e.sx, y = D.dot(e.ya);   // x：往外眼角为正
      if (zn < -0.6 * ew) continue;   // 头的另一面
      // N4D 原来那块（偏大的）眼斑的范围：N4D 坐标里眼心往外 +0.06 / 往里 −0.05、往上 +0.05 / 往下 −0.03 → 这一块的基础色奶白不要
      zone = Math.max(zone, 1 - sstep(1.0, 1.3, Math.hypot((x - 0.005 * S) / (0.06 * S), (y - 0.01 * S) / (0.045 * S))));
      // 泪滴：偏心椭圆 + 往外上方拖出去的尾巴（沿 tailAng 方向收尖）
      const ex = (x / (ew * 0.5) - pa.ox) / pa.rx, ey = (y / (eh * 0.5) - pa.oy) / pa.ry;
      let r = Math.hypot(ex, ey);
      const ta = pa.tailAng, tx = Math.cos(ta), ty = Math.sin(ta), along = (ex * tx + ey * ty), across = (-ex * ty + ey * tx);
      if (along > 0) r = Math.min(r, Math.hypot(Math.max(0, along - pa.tail) * 1.6, across / Math.max(0.05, 1 - 0.85 * sat(along / (1 + pa.tail)))));
      patch = Math.max(patch, 1 - sstep(1 - pa.soft, 1 + pa.soft, r));
      // 眼斑下沿到吻部之间压一条毛色（不让眼斑和吻部的白连成一片 = 面罩）
      const xh = x / (ew * 0.5), yh = y / (eh * 0.5);
      stripe = Math.max(stripe, (1 - sstep(0.8, 1.3, Math.abs(xh + 0.3) / 1.6)) * sstep(-2.8, -2.0, yh) * (1 - sstep(-1.5, -1.0, yh)));
    }
    cr = Math.max(cr * (1 - zone) * (1 - FACE.stripe * stripe), patch);
    dk *= 1 - zone;
    // [sq4·2] 基础色里那道猫的 ω 嘴和人中（鼻子下面一片紫褐的脏印）不要：深色只留鼻头本身
    if (P0[i * 3 + 1] < 0.812) dk = 0;
    // [sq4·2c] 头和围脖之间那圈深色领子的根因：N4D 头在下巴底下还带着一截颈（y 0.72–0.79），基础色是毛色、面朝下 → 一圈暗紫。
    //   参考里喉咙从下巴到围兜一路是奶白：这一截正面和两侧（z > −0.06）改奶白，背面（后颈）仍是毛色。（_diag_collar.mjs：关月光阴影还在、藏掉身子看得见是头自己的下沿）
    cr = Math.max(cr, sstep(0.795, 0.765, P0[i * 3 + 1]) * sstep(-0.09, -0.03, P0[i * 3 + 2]));
    cream[i] = cr; dark[i] = dk;
  }
  // 5 鼻（N4D 鼻头的位置、朝向）；嘴线（N4D 坐标里画，从正前方投到面上）
  const nose = { c: map(N4D_NOSE), n: new THREE.Vector3(0, -0.05, 1).normalize() };
  const M = FACE.mouth, m3 = (x, y) => { const o = map([x, y, 0.5]), hit = rayMesh(L, idx, o, new THREE.Vector3(0, 0, -1)); return hit ? hit.addScaledVector(new THREE.Vector3(0, 0, 1), 0.0012) : null; };
  void m3;
  // [sq4·2] 嘴改成贴在面上的「印」（着色器里按头本地 x、y 到一条折线的距离画，只画在头的皮上、朝前的那半）：
  //   不再是几何细管 —— 转到 3/4 时远侧那一笔不会飘出吻部的轮廓
  const m2 = (x, y) => { const v = map([x, y, 0]); return [v.x, v.y]; };
  const mouth2D = [m2(0, M.y0), m2(0, M.y1)];
  for (const sx of [-1, 1]) for (const [x, y] of [[sx * M.w * 0.35, M.y1 - M.dy * 0.8], [sx * M.w * 0.7, M.y1 - M.dy], [sx * M.w, M.y1 - M.dy + M.up]]) mouth2D.push(m2(x, y));
  const mouthZ = map([0, 0, 0.2]).z;   // 只画在 z 大于这里的皮上（吻部那一截）
  const ears = [-1, 1].map((sx) => ({ tip: map([sx * N4D_EAR[0], N4D_EAR[1], N4D_EAR[2]]), sx }));
  const center = map([0, 0.865, 0.03]);
  return { geo, cream, dark, eyes, nose, mouth2D, mouthZ, ears, center, map, scale: S };
}

// —— 躯干 ——
// [sq4·2b] N4D 的前爪和胸粘在一起、后脚和身子是一个壳 → 换成代码的前爪 / 后脚（会动、跳的时候腿伸得出去）。
//   第一次的做法（把前臂 / 后脚的顶点径向「压平」进身子）是错的：一根管压平以后前后两层皮叠在一起（diag_torso.mjs 量到 252 对重合、法线相反的顶点）→
//   深度打架，身侧出现一块块方的「糊块」，还留下棱和脚跟的残桩。改成：删掉前臂 / 后脚的三角形，在留下的洞上补一片新皮：
//   洞边一圈 → 往洞心收 RINGS 圈 → 中心一点，新顶点的「离竖轴的水平距离」对洞边做调和插值（贴着身子的弧度鼓起来），再 Taubin 抹顺接缝。
//   奶白 / 深色遮罩同样从洞边插值进来。最后只保留用到的顶点（撑点、包围盒都不会量到删掉的爪子）。
const segD = (P, i, a, b, r) => {
  const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], px = P[i * 3] - a[0], py = P[i * 3 + 1] - a[1], pz = P[i * 3 + 2] - a[2];
  const t = Math.max(0, Math.min(1, (px * ax + py * ay + pz * az) / (ax * ax + ay * ay + az * az)));
  return Math.hypot(px - ax * t, py - ay * t, pz - az * t) / r;
};
export const TORSO_FILL = { arm: [[0.2, 0.555, 0.05], [0.11, 0.47, 0.2], [0.095, 0.42, 0.27]], armR: 0.072,   // 肩那头压低到围脖花瓣以下（花瓣往外翻，柱坐标里不是单值，补皮会折）
   foot: [[0.16, 0.04, -0.07], [0.21, 0.04, 0.34]], footR: 0.1, cut: 1.0, rings: 4, iters: 400 };   // 后脚连脚趾、脚掌一起删（只删到脚背高 y ≈ 0.14，不吃大腿）
export function prepTorso(d) {
  const { idx, col } = d, nV0 = d.nV, k = SCULPT.k, F = TORSO_FILL;
  // 1 要删的顶点：前臂（肩 → 肘 → 爪）、后脚两段管子以内
  const cut = new Uint8Array(nV0);
  for (let i = 0; i < nV0; i++) for (const s of [-1, 1]) {
    const m = (q) => [q[0] * s, q[1], q[2]];
    const da = Math.min(segD(d.P, i, m(F.arm[0]), m(F.arm[1]), F.armR), segD(d.P, i, m(F.arm[1]), m(F.arm[2]), F.armR * 0.93));
    const df = segD(d.P, i, m(F.foot[0]), m(F.foot[1]), F.footR);
    if (Math.min(da, df) < F.cut) cut[i] = 1;
  }
  // 删的区域先「闭运算」一下：大半邻点都要删的点也删、孤立的删点留着 → 洞边光顺、少出「两个洞共一个顶点」的掐点
  {
    const nb0 = neighbors(nV0, idx);
    for (let pass = 0; pass < 3; pass++) {
      const add = [];
      for (let i = 0; i < nV0; i++) if (!cut[i]) { let c = 0; for (const j of nb0[i]) c += cut[j]; if (c * 2 > nb0[i].length) add.push(i); }
      for (const i of add) cut[i] = 1;
    }
    for (let i = 0; i < nV0; i++) if (cut[i]) { let c = 0; for (const j of nb0[i]) c += cut[j]; if (c <= 1) cut[i] = 0; }
  }
  // 2 留下的三角形；洞边 = 只被一个留下的三角形用到的有向边（a→b 在、b→a 不在）
  const tris = [];
  for (let t = 0; t < idx.length; t += 3) if (!cut[idx[t]] && !cut[idx[t + 1]] && !cut[idx[t + 2]]) tris.push(idx[t], idx[t + 1], idx[t + 2]);
  const E = new Set(); for (let t = 0; t < tris.length; t += 3) for (let e = 0; e < 3; e++) E.add(tris[t + e] * 65536 + tris[t + (e + 1) % 3]);
  const out = new Map();   // 起点 → 洞边终点（掐点会有两条）
  for (const key of E) { const a = Math.floor(key / 65536), b = key % 65536; if (!E.has(b * 65536 + a)) { if (!out.has(a)) out.set(a, []); out.get(a).push(b); } }
  // 沿洞边走；走回路径上已有的点（掐点）就把那一段切出来当一个洞（8 字形拆成两个圈）
  const loops = [];
  for (const s0 of [...out.keys()]) {
    const path = [], at = new Map();
    let v = s0, guard = 0;
    while (out.has(v) && out.get(v).length && guard++ < 20000) {
      if (at.has(v)) { const j = at.get(v), L = path.splice(j); for (const u of L) at.delete(u); if (L.length >= 3) loops.push(L); }
      at.set(v, path.length); path.push(v);
      const nx = out.get(v); const u = nx.pop(); if (!nx.length) out.delete(v);
      v = u;
    }
    if (at.has(v) && path.length) { const L = path.splice(at.get(v)); if (L.length >= 3) loops.push(L); }
  }
  // 3 补皮：每个洞 RINGS 圈 + 中心点（顶点先放在洞边和洞心之间的直线上，下一步再贴回身子的弧度）
  const pos = Array.from(d.P), C = [], D = [];
  for (let i = 0; i < nV0; i++) {
    const lum = (col[i * 3] * LW[0] + col[i * 3 + 1] * LW[1] + col[i * 3 + 2] * LW[2]) / 255;
    let c = sstep(FACE.cream[0], FACE.cream[1], lum);
    // [sq4·2c] 围脖上面那截颈（和围脖花瓣的上沿）：正面和两侧奶白，后颈毛色。2b 曾改成毛色（怕跳的时候露出来读成舌头），结果平时从上面看是一圈褐色的台阶 = 领子；
    //   现在头自己的下沿也是奶白了（prepHead），跳的时候露出来的这截和喉咙连成一片奶白，不再是暗下巴底下一块亮的「舌头」
    if (d.P[i * 3 + 2] > -0.06) c = Math.max(c, sstep(0.66, 0.7, d.P[i * 3 + 1]) * sstep(-0.12, -0.03, d.P[i * 3 + 2]));
    C.push(c); D.push(sstep(0.36, 0.28, lum));
  }
  const fresh = [], flat = new Set();   // flat：贴地的洞（两只后脚连成一个洞，跨过身子底）—— 用平的膜补（坐在台面上看不见），不按离竖轴的距离插值（洞心在竖轴上，插值没意义、会折）
  let curFlat = false;
  const addV = (x, y, z, c) => { pos.push(x, y, z); C.push(c); D.push(0); const v = pos.length / 3 - 1; fresh.push(v); if (curFlat) flat.add(v); return v; };
  for (const L of loops) {
    const n = L.length; let cx = 0, cy = 0, cz = 0, cc = 0;
    curFlat = Math.min(...L.map((v) => pos[v * 3 + 1])) < 0.03;
    for (const v of L) { cx += pos[v * 3]; cy += pos[v * 3 + 1]; cz += pos[v * 3 + 2]; cc += C[v]; }
    cx /= n; cy /= n; cz /= n; cc /= n;
    let prev = L;
    for (let r = 1; r <= F.rings; r++) {
      const f = r / (F.rings + 1);
      const ring = L.map((v) => addV(pos[v * 3] + (cx - pos[v * 3]) * f, pos[v * 3 + 1] + (cy - pos[v * 3 + 1]) * f, pos[v * 3 + 2] + (cz - pos[v * 3 + 2]) * f, C[v] + (cc - C[v]) * f));
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; tris.push(prev[j], prev[i], ring[i], prev[j], ring[i], ring[j]); }   // 洞边 a→b 属于留下的三角形 → 补的三角形走 b→a
      prev = ring;
    }
    const c0 = addV(cx, cy, cz, cc);
    for (let i = 0; i < n; i++) tris.push(prev[(i + 1) % n], prev[i], c0);
  }
  // 4 新皮贴回身子：离竖轴的水平距离做调和插值（洞边固定），再 Taubin 抹顺（新皮 + 洞边外两圈）
  const nV1 = pos.length / 3, P = new Float32Array(pos), triA = Uint32Array.from(tris);
  const nb = neighbors(nV1, triA), w = new Float32Array(nV1);
  for (const v of fresh) w[v] = 1;
  {
    const r = new Float32Array(nV1);
    for (let i = 0; i < nV1; i++) r[i] = Math.hypot(P[i * 3], P[i * 3 + 2]) || 1e-6;
    const side = fresh.filter((v) => !flat.has(v)), bottom = fresh.filter((v) => flat.has(v));
    // 侧面的洞（前臂）：在柱坐标（绕竖轴的角、高、离轴距离）里三样都做调和（Tutte 嵌入：洞边固定、里面每点 = 邻点平均）→ 补的皮不折叠，贴着身子的弧度
    const th = new Float32Array(nV1); for (let i = 0; i < nV1; i++) th[i] = Math.atan2(P[i * 3], P[i * 3 + 2]);
    for (let it = 0; it < F.iters; it++) for (const i of side) {
      const N = nb[i]; let sr = 0, st = 0, sy = 0;
      for (let q = 0; q < N.length; q++) { const j = N[q]; sr += r[j]; st += th[j]; sy += P[j * 3 + 1]; }
      r[i] = sr / N.length; th[i] = st / N.length; P[i * 3 + 1] = sy / N.length;
    }
    for (const i of side) { P[i * 3] = Math.sin(th[i]) * r[i]; P[i * 3 + 2] = Math.cos(th[i]) * r[i]; }
    for (let it = 0; it < F.iters; it++) for (const i of bottom) { const N = nb[i]; let x = 0, y = 0, z = 0; for (let q = 0; q < N.length; q++) { x += P[N[q] * 3]; y += P[N[q] * 3 + 1]; z += P[N[q] * 3 + 2]; } P[i * 3] = x / N.length; P[i * 3 + 1] = y / N.length; P[i * 3 + 2] = z / N.length; }
    // 抹顺：新皮全权重、洞边外两圈逐圈减半
    let front = fresh.slice();
    for (const g of [0.6, 0.3]) { const nx = []; for (const i of front) for (const j of nb[i]) if (w[j] === 0) { w[j] = g; nx.push(j); } front = nx; }
    taubin(P, nb, w, 30);
    for (let it = 0; it < 60; it++) for (const i of fresh) { const N = nb[i]; let s = 0; for (let q = 0; q < N.length; q++) s += C[N[q]]; C[i] = s / N.length; }
  }
  // 5 只留用到的顶点
  const remap = new Int32Array(nV1).fill(-1); let m = 0;
  for (const v of triA) if (remap[v] < 0) remap[v] = m++;
  const Lp = new Float32Array(m * 3), cream = new Float32Array(m), dark = new Float32Array(m), patch = new Float32Array(m);
  for (let i = 0; i < nV1; i++) { const j = remap[i]; if (j < 0) continue; Lp[j * 3] = P[i * 3] * k; Lp[j * 3 + 1] = P[i * 3 + 1] * k; Lp[j * 3 + 2] = P[i * 3 + 2] * k; cream[j] = C[i]; dark[j] = D[i]; patch[j] = w[i]; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(Lp, 3));
  geo.setIndex(new THREE.BufferAttribute(Uint32Array.from(triA, (v) => remap[v]), 1));
  geo.computeVertexNormals();
  const span = (L) => { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const v of L) for (let q = 0; q < 3; q++) { lo[q] = Math.min(lo[q], d.P[v * 3 + q]); hi[q] = Math.max(hi[q], d.P[v * 3 + q]); } return [lo.map((x) => +x.toFixed(2)), hi.map((x) => +x.toFixed(2))]; };
  {   // [sq4·2g] 奶白的边整体抹顺几遍（围脖读成边缘锯齿的厚围兜：分界跟着三角形一格一格的；抹顺后笔触推出来的是几大块毛的边）
    const nbA = neighbors(m, geo.index.array);
    for (let it = 0; it < 4; it++) { const t = Float32Array.from(cream); for (let i = 0; i < m; i++) { const N = nbA[i]; let a = t[i] * 2; for (let q = 0; q < N.length; q++) a += t[N[q]]; cream[i] = a / (N.length + 2); } }
  }
  return { geo, cream, dark, fillW: patch, holes: loops.map((L) => ({ n: L.length, at: span(L) })) };
}

// —— 尾巴 ——
// [sq4·2d] N4D 尾巴（问号形的羽，短柄插进臀部）。交付约定：Y 上、+Z 朝松鼠前、卷往 −Z、X 居中；原点 = 短柄插入端中心；坐高 1.0 时尾高 1.08；
//   插入方向（从尾身指向臀部）≈ (0, −0.955, +0.296)。
//   安放：原点放在臀部背面往里一点（沿插入方向），整根绕原点往后仰 pitch —— 不仰的话尾巴肚子（70% 高处往前鼓 0.15）会顶进后脑勺；
//   仰了以后尾巴肚子正好贴着背和后脑（目标图里尾巴贴着背）。全部按 N4D 身子坐标写，最后 × SCULPT.k 到 root 本地。
//   [sq4·2e] scale：屏上量（p3-squirrel6e/ratio.mjs，420 像素 3/4）尾高只有坐高的 0.94、尾宽是后腿总宽的 0.82；目标 1.08 / 0.85 → 整根放大 1.14（绕插入原点）
const _ts = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('tailSeat') || '').split(',').map(Number);   // 开发用：?tailSeat=仰角,放大（找问号读得出来的摆法）
export const TAIL_SEAT = Object.freeze({ origin: Object.freeze([0, 0.05, -0.215]), pitch: Number.isFinite(_ts[0]) && _ts[0] !== 0 ? _ts[0] : 0.17, scale: Number.isFinite(_ts[1]) && _ts[1] > 0 ? _ts[1] : 1.14 });
/** 尾巴局部 → N4D 身子坐标（放大 scale、绕 X 往后仰 pitch，再平移到原点） */
function seatTail(x, y, z) {
  const a = TAIL_SEAT.pitch, c = Math.cos(a), s = Math.sin(a), o = TAIL_SEAT.origin, k = TAIL_SEAT.scale;
  x *= k; y *= k; z *= k;
  return [x + o[0], y * c + z * s + o[1], z * c - y * s + o[2]];
}
/**
 * 尾巴：返回 root 本地的几何（焊接、平滑法线）、中心线（root 本地，供 tailRest 建脊线）、每顶点霜边遮罩。
 *   霜边：交付件有 COLOR_0（Blender 写的遮罩，打包时 B 记 1）就用它的 R；没有 = 按位置算：上半段、朝上 / 朝后的外圈、边界一节一节的软 V，尾尖不堆白。
 */
export function prepTail(d, line) {
  const { idx, col } = d, nV = d.nV, k = SCULPT.k;
  const L = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) { const q = seatTail(d.P[i * 3], d.P[i * 3 + 1], d.P[i * 3 + 2]); L[i * 3] = q[0] * k; L[i * 3 + 1] = q[1] * k; L[i * 3 + 2] = q[2] * k; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(L, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  const pts = []; for (let i = 0; i < line.length / 3; i++) { const q = seatTail(line[i * 3], line[i * 3 + 1], line[i * 3 + 2]); pts.push(new THREE.Vector3(q[0] * k, q[1] * k, q[2] * k)); }
  const baked = col[2] > 127;   // B = 1：交付件带了霜边遮罩
  const frost = new Float32Array(nV), N = geo.attributes.normal, H = 1.08;
  const ub = new THREE.Vector3(0, 0.5, -0.87).normalize(), n = new THREE.Vector3();
  for (let i = 0; i < nV; i++) {
    // [sq4·2e] 协调人：尾巴整体太白 —— 霜边只留卷的外上那四分之一左右（Blender 遮罩 R 抬阈值）
    if (baked) { frost[i] = sstep(0.55, 0.85, col[i * 3] / 255); continue; }
    const y = d.P[i * 3 + 1] / H;
    n.fromBufferAttribute(N, i);
    const f = n.dot(ub), chev = 0.1 * Math.abs(((y * 9) % 1) - 0.5) * 2;   // 边界沿高度一节一节往里收：软的 V
    frost[i] = sstep(0.5, 0.64, y) * sstep(0.28 + chev, 0.55 + chev, f) * (1 - 0.6 * sstep(0.62, 0.7, y) * sstep(0.2, 0.6, -n.y));
  }
  // [sq4·2f] 卷里的暗（类似环境遮蔽）：问号的钩和对着它的那面尾身，法线朝卷心、离卷心近的顶点压暗 —— 默认机位问号的缺口靠这道暗读出来
  //   （2d 能读出来主要靠奶白霜边勾了卷的外沿；2e 霜边收了，钩和尾身同色，缺口就没了）。卷心 = 中心线卷那段（第 16–23 点）的平均位置
  const cc = new THREE.Vector3(); for (let i = 16; i < 24 && i < line.length / 3; i++) cc.add(new THREE.Vector3(line[i * 3], line[i * 3 + 1], line[i * 3 + 2])); cc.divideScalar(Math.min(8, line.length / 3 - 16));
  const curlAO = new Float32Array(nV), q = new THREE.Vector3(), nl = new THREE.Vector3(), a2 = TAIL_SEAT.pitch;
  for (let i = 0; i < nV; i++) {
    q.set(d.P[i * 3], d.P[i * 3 + 1], d.P[i * 3 + 2]);
    n.fromBufferAttribute(N, i);
    nl.set(n.x, n.y * Math.cos(a2) - n.z * Math.sin(a2), n.z * Math.cos(a2) + n.y * Math.sin(a2));   // 法线转回尾巴局部（去掉往后仰）
    const toC = cc.clone().sub(q), dist = toC.length();
    curlAO[i] = sstep(0.15, 0.55, nl.dot(toC.normalize())) * (1 - sstep(0.12, 0.3, dist)) * sstep(0.5, 0.62, q.y / H);
  }
  return { geo, pts, frost, baked, curlAO, neighbors: neighbors(nV, idx) };
}

// —— 3 松鼠的着色层 ——
const SQ_FRAG = /* glsl */ `
uniform vec4 uSqKey;     // (侧光占比 0..1, 相机右方向分量（负 = 从画面左边来）, 上, 朝相机)
uniform vec2 uSqTone2;   // [sq4·2w] (灯池里再提亮多少：2g 0.5；白毛提多了胸口肚子一片死白, 0)
uniform vec4 uSqStrand;  // [sq4·2w] 细毛丝：(横毛频率, 沿毛频率, 明度幅度, 冷暖幅度)；用户 12-04「毛色糊成一片、简陋」
uniform vec4 uSqRim;    // 轮廓光（颜色, 强度）：和背景分开；强度 0 = 关
uniform float uSqRimP;  // 轮廓光的收窄指数
uniform vec3 uSqWarm;   // 受光面的暖色倍率（原写死 1.06, 0.99, 0.9）
uniform vec4 uSqTone;    // (暗、中、亮三档的光量位置, 奶白的光量偏移)
uniform vec4 uSqSoft;    // (明暗交界半宽, 三档之间过渡半宽, 受光面暖色量, 交界被笔触推多少)
uniform vec3 uSqCoat[3]; uniform vec3 uSqCream[3]; uniform vec3 uSqDark[2];
uniform vec2 uSqMouth[8];  // [sq4·2] 嘴：人中 0→1，两边各 1→2→3→4 / 1→5→6→7（头本地 x、y）
uniform vec4 uSqMouthP;    // (线半宽, 只画在 z 大于这里的皮上, 浓度, 0)
uniform float uSqBounce;
uniform float uSqShadowK;   // [sq4·2g] 松鼠身上收月光阴影的力度（小角色上阴影图的方块、头和围脖投到胸口的大块紫读成脏块）
float sqSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
float sqMouth() {
  if (vSt.z < 1.5 || vSt.z > 2.5 || vObj.z < uSqMouthP.y) return 0.0;
  vec2 p = vObj.xy;
  float d = sqSeg(p, uSqMouth[0], uSqMouth[1]);
  d = min(d, min(sqSeg(p, uSqMouth[1], uSqMouth[2]), min(sqSeg(p, uSqMouth[2], uSqMouth[3]), sqSeg(p, uSqMouth[3], uSqMouth[4]))));
  d = min(d, min(sqSeg(p, uSqMouth[1], uSqMouth[5]), min(sqSeg(p, uSqMouth[5], uSqMouth[6]), sqSeg(p, uSqMouth[6], uSqMouth[7]))));
  float aa = max(fwidth(d), 1e-5);
  float vis = smoothstep(0.25, 0.6, uSqMouthP.x / aa);   // [sq4·2g] 线宽不到半个像素（默认机位）就淡掉：细线在 136 像素上只会糊成一团脏
  return (1.0 - smoothstep(uSqMouthP.x - aa, uSqMouthP.x + aa, d)) * uSqMouthP.z * vis * smoothstep(uSqMouthP.y, uSqMouthP.y + 0.006, vObj.z);
}
// [sq4·2b] 「毛簇」花纹（按毛向坐标切格子、每格下沿压暗）删了：格子边是硬的，斜着看时淡出得太晚 → 身侧一块块方的糊块、尾巴上一张编织网
//   （_diag_smear.mjs 逐项关掉查出来的：关笔触、关三档色块都还在，关它就没了）。毛的层次交给小狐狸那套顺毛笔触。
vec3 sqKeyDir() {
  vec3 vv = normalize(cameraPosition - vShadeW);
  vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  return normalize(camR * uSqKey.y + vec3(0.0, 1.0, 0.0) * uSqKey.z + vv * uSqKey.w);
}
float sqNd(vec3 n) { return mix(dot(n, uMoonDir), dot(n, sqKeyDir()), uSqKey.x); }
// [sq4·2w] 细毛丝：顺毛坐标（vFur.x 沿毛、vFur.y 横毛）上拉长的笔触贴图 → 一丝一丝的亮暗；一根丝的宽度不到 ~1.5 像素就淡掉（远看不闪、不糊成噪点）
float sqStrand() {
  vec2 q = vec2(vFur.x * uSqStrand.y, vFur.y * uSqStrand.x);   // 贴图里的笔画横着拉长（约 1/4 张长、1/25 张宽）→ 贴图 x = 沿毛
  float a = texture2D(uBrushTex, q + vec2(0.17, 0.53)).g, b = texture2D(uBrushTex, q * vec2(1.93, 0.71) + vec2(0.61, 0.29)).g;
  float s = (a * 0.6 + b * 0.4) - 0.5;
  float px = fwidth(q.y) * 25.0;   // 每像素跨几根丝
  return s * (1.0 - smoothstep(0.5, 0.9, px)) * uBrushOn;
}
vec3 sq3(vec3 a, vec3 b, vec3 c, float L) {
  float w = uSqSoft.y;
  vec3 col = mix(a, b, smoothstep(uSqTone.x + w, uSqTone.y - w, L));
  col = mix(col, c, smoothstep(uSqTone.y + w, uSqTone.z - w, L));
  return col * (1.0 + uSqTone2.x * max(L - uSqTone.z, 0.0)) * (0.82 + 0.18 * smoothstep(uSqTone.x - 0.12, uSqTone.x, L));   // 灯池里再亮一点；最暗处再沉一点
}
vec3 sqFur(float row, float L, vec2 m, float lit) {
  if (abs(row - ROW_PATH) > 0.5) return furCol(row, L, m);
  L += uSqBounce * max(0.0, -normalize(vShadeN).y);
  float st = sqStrand();
  L += st * uSqStrand.z;
  vec3 c = sq3(uSqCoat[0], uSqCoat[1], uSqCoat[2], L);
  c = mix(c, sq3(uSqCream[0], uSqCream[1], uSqCream[2], L + uSqTone.w - (vSt.z > 2.5 ? 0.24 : 0.0)), m.x * (vSt.z > 2.5 ? 0.8 : 1.0));   // 尾巴的霜边比胸口的白低一档（§7：霜边 #F0DFD2 / #B895AC）；[sq4·2e] 再暗一档
  c = mix(c, mix(uSqDark[0], uSqDark[1], smoothstep(uSqTone.x, uSqTone.z, L)), m.y);
  c = mix(c, uSqDark[0] * 1.2, sqMouth());
  c *= mix(vec3(1.0), uSqWarm, uSqSoft.z * lit);
  c *= 1.0 + uSqStrand.w * st * vec3(-0.6, -0.1, 0.8);   // 丝的暗处偏冷蓝、亮处偏暖白（冬毛的银针毛）
  if (uSqRim.w > 0.0) { float fr = 1.0 - max(dot(normalize(vShadeN), normalize(cameraPosition - vShadeW)), 0.0); c = mix(c, uSqRim.rgb, uSqRim.w * pow(fr, uSqRimP)); }
  return c;   // 受光面偏暖（暗部的紫在色表里）
}
`;
const hex = (h) => { const c = new THREE.Color(h); return new THREE.Vector3(c.r, c.g, c.b); };   // sRGB 色表 → 线性
/**
 * 松鼠专用：接在 foxShader 之后。改三处：明暗交界的方向（月光 → 侧光）、交界宽度（笔触推出来的锯齿 → 柔）、毛色（色阶行 → §7 色表三段）。
 * 只有 ROW.PATH（毛色）的部件走松鼠色表；眼、鼻、嘴、爪尖仍查原色阶行。
 */
export function sqShader(mat) {
  const U = {
    uSqKey: { value: new THREE.Vector4(0.85, -0.78, 0.62, 0.5) },
    uSqTone: { value: new THREE.Vector4(0.06, 0.3, 0.56, 0.12) },
    // [sq4·2g] 交界、三档之间都再柔一点（评审：紫色硬块切得碎）。三档过渡半宽 y 必须小于相邻两档光量差的一半（0.24 / 0.26 → ≤ 0.12）：
    //   试过 0.13，sq3 里 smoothstep 的两个边交叉（edge0 > edge1，GLSL 里没定义）→ 颜色整体发灰（饱和中位 0.38 → 0.28）
    uSqSoft: { value: new THREE.Vector4(0.32, 0.1, 1.2, 0.1) },
    // §7 色表：毛色 亮 #C89A7C / 中 #8E6A5E / 暗 #4A3558；奶白 #F6E2C8 / #E3BFA6 / #A98593；耳簇、爪 #4B3340 / #2A1C26
    // [sq4·2w] 用户 12-04 定 w5「雪地精灵」：冷银白、阴影带蓝、肚皮纯白，和深色底座 / 背景分开（2g 暖棕 = ?coat=g 对比用）
    uSqCoat: { value: [hex('#585C7A'), hex('#A9AFC2'), hex('#E2E4EB')] },   // 2g：#50405A / #8C6A5F / #C59B80   // [sq4·2g] 往灰褐挪一小步、暗部紫降一点饱和（原 #4A3558 / #8E6A5E / #C89A7C）   // [sq4·2g] 往灰褐 / 灰紫各挪一小步（原 #4A3558 / #8E6A5E / #C89A7C：评审说偏桃橘、紫偏艳）
    uSqCream: { value: [hex('#BFC3D4'), hex('#F3F4F8'), hex('#FFFFFF')] },   // 2g：#A98593 / #E3BFA6 / #F6E2C8
    uSqDark: { value: [hex('#26222E'), hex('#463F55')] },   // 2g：#2A1C26 / #4B3340
    uSqMouth: { value: Array.from({ length: 8 }, () => new THREE.Vector2(0, -9)) },
    uSqMouthP: { value: new THREE.Vector4(0.00062, 9, 0.85, 0) },
    uSqWarm: { value: new THREE.Vector3(1.02, 1.01, 1.0) },   // 2g：1.06, 0.99, 0.9
    uSqRim: { value: new THREE.Vector4(1, 1, 1, 0) }, uSqRimP: { value: 3 },
    uSqStrand: { value: new THREE.Vector4(10, 8, 0.2, 0.14) },
    uSqTone2: { value: new THREE.Vector2(0.12, 0) },
    uSqBounce: { value: 0.3 },
    uSqShadowK: { value: 0.5 },   // 朝下的面（下巴底、肚子底）接一点下面奶白围脖 / 台面的反光：下巴底不读成一圈深色领子
  };
  // 开发用：?coat=w1|w2|w3 试更白、更冷的冬毛（用户 12-04：整体再白一点，现在偏黄）。只换 uniform，不加程序
  const CW = { g: [['#50405A', '#8C6A5F', '#C59B80'], ['#A98593', '#E3BFA6', '#F6E2C8'], ['#2A1C26', '#4B3340'], [1.06, 0.99, 0.9]],
    w1: [['#4A4352', '#857A7A', '#C2B2A8'], ['#A3949C', '#DDD2C8', '#F7F2EA'], ['#26202A', '#463C48'], [1.03, 1.0, 0.96]],
    w2: [['#47454F', '#8B878C', '#CAC6C6'], ['#A39BA4', '#E2DDDA', '#FAF8F5'], ['#24212A', '#45404C'], [1.02, 1.0, 0.98]],
    w3: [['#6B6672', '#ABA6A8', '#E4E0DC'], ['#ADA6AE', '#E8E4E2', '#FCFBF8'], ['#24212A', '#45404C'], [1.01, 1.0, 0.99]],
    w4: [['#6E7290', '#C6CBD8', '#F3F2EF'], ['#B4B9CC', '#ECEEF4', '#FFFFFF'], ['#2C2836', '#4E4860'], [1.02, 1.01, 1.0]],
    w5: [['#585C7A', '#A9AFC2', '#E2E4EB'], ['#BFC3D4', '#F3F4F8', '#FFFFFF'], ['#26222E', '#463F55'], [1.02, 1.01, 1.0]] }[
    typeof location !== 'undefined' && new URLSearchParams(location.search).get('coat')];
  const STR = typeof location !== 'undefined' && (new URLSearchParams(location.search).get('strand') || '').split(',').map(Number);   // 开发用：?strand=横,沿,明度,冷暖
  if (STR && STR.length === 4 && STR.every(Number.isFinite)) U.uSqStrand.value.set(...STR);
  const BO = typeof location !== 'undefined' && new URLSearchParams(location.search).get('boost'); if (BO != null && BO !== '') U.uSqTone2.value.x = +BO;   // 开发用
  const RIM = typeof location !== 'undefined' && +new URLSearchParams(location.search).get('rim');   // 开发用：?rim=强度（0.3–0.6）
  if (RIM > 0) { U.uSqRim.value.set(0.86, 0.93, 1.0, RIM); }
  if (CW) { U.uSqCoat.value = CW[0].map(hex); U.uSqCream.value = CW[1].map(hex); U.uSqDark.value = CW[2].map(hex); U.uSqWarm.value.set(...CW[3]); }
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  const must = (s, a, b) => { if (!s.includes(a)) throw new Error('squirrel sq4 shader: 找不到 ' + a.slice(0, 60)); return s.split(a).join(b); };
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, U);
    let f = sh.fragmentShader;
    f = must(f, 'vec3 furBrush() {', SQ_FRAG.replace(/vec3 sqFur[\s\S]*$/, '') + '\nvec3 furBrush() {');
    f = must(f, 'vec3 furCol(float row, float Lx, vec2 m) {', 'vec3 furCol(float row, float Lx, vec2 m);\n' + SQ_FRAG.match(/vec3 sqFur[\s\S]*$/)[0] + '\nvec3 furCol(float row, float Lx, vec2 m) {');
    f = must(f, 'float nd = dot(nW, uMoonDir);', 'float nd = sqNd(nW);');
    f = must(f, '- uShadowDrop * (1.0 - sShadowV)', '- uShadowDrop * uSqShadowK * (1.0 - sShadowV)');
    // [sq4·2] 双面的毛边片：背面不翻法线（片的法线是整团毛的外法线，两面都该按它受光；翻了背面全暗 → 一道道紫黑的斑）
    f = must(f, 'nW *= gl_FrontFacing ? 1.0 : -1.0;', '');
    f = must(f, 'float lit = brushTerm(nd - 0.02, bb, uBrushJit, 0.045);', 'float lit = brushTerm(nd - 0.02, bb, uBrushJit * uSqSoft.w, uSqSoft.x);');
    f = must(f, 'sc = furCol(row, L, fm);', 'sc = sqFur(row, L, fm, lit);');
    f = must(f, 'smoothstep(uBandAt.x - 0.025, uBandAt.x + 0.025, L)', 'smoothstep(uBandAt.x - uSqSoft.y, uBandAt.x + uSqSoft.y, L)');
    f = must(f, 'smoothstep(uBandAt.y - 0.025, uBandAt.y + 0.025, L)', 'smoothstep(uBandAt.y - uSqSoft.y, uBandAt.y + uSqSoft.y, L)');
    f = must(f, 'furCol(row, L + uBrushDryLift + 0.1 * lit, fm)', 'sqFur(row, L + uBrushDryLift + 0.1 * lit, fm, lit)');
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => prevKey.call(mat) + '|sq4:1';
  mat.userData.SQ = U;
  return mat;
}
