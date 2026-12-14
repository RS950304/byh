// 立件：叶簇树、苔石、路灯、雪人
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, smooth, PAL, GLSL_NOISE, NORMAL_NOFLIP, u3 } from './util.js';
import { rockGeo, stoneMaterial } from './stone.js';
import { RD, RI, BASE_TOP } from './terrain.js';
import { glassR } from './dome.js';   // [globe·r12]
import { applyRamp, ROW, SHADE, SHADE_GLSL } from './shade.js';
import { buildLamp } from './props/lamp.js';
import { buildSnowman } from './props/snowman.js';

// 硬表面：光量 → 色阶，再留一点月光高光（不然太平）
const HARD_SPEC = /* glsl */ `{ vec3 hv = normalize(normalize(cameraPosition - vShadeW) + uMoonDir); sc += shadeRamp(sRow, 0.95) * pow(max(dot(nW, hv), 0.0), 26.0) * 0.22; }`;
export function hardRamp(mat, row, opts = {}) { return applyRamp(mat, row, { noPatch: true, lumK: 0, surface: HARD_SPEC, ...opts }); }

// 渐细的管（树干、枝）
function taperTube(pts, r0, r1, radial = 8, segs = 16) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const fr = curve.computeFrenetFrames(segs, false);
  const pos = [], nor = [], col = [], idx = [];
  for (let s = 0; s <= segs; s++) {
    const t = s / segs, c = curve.getPointAt(t), r = r0 + (r1 - r0) * Math.pow(t, 0.8);
    const N = fr.normals[s], B = fr.binormals[s];
    for (let k = 0; k <= radial; k++) {
      const a = (k / radial) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
      const nx = N.x * cs + B.x * sn, ny = N.y * cs + B.y * sn, nz = N.z * cs + B.z * sn;
      pos.push(c.x + nx * r, c.y + ny * r, c.z + nz * r); nor.push(nx, ny, nz);
      const v = 0.55 + 0.45 * t; col.push(v, v, v);
    }
  }
  for (let s = 0; s < segs; s++) for (let k = 0; k < radial; k++) {
    const a = s * (radial + 1) + k, b = a + radial + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

function barkMaterial(stU = null) {
  const m = new THREE.MeshLambertMaterial({ color: PAL.bark, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    if (stU) Object.assign(sh.uniforms, stU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP;' + (stU ? ' varying vec3 vONb;' : ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position;' + (stU ? ' vONb = normal;' : ''));
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vOP;\n${GLSL_NOISE}` + (stU ? '\nvarying vec3 vONb; uniform float uTFrost, uTH;' : ''))
      .replace('#include <color_fragment>', `#include <color_fragment>
        float b = vnoise(vec2(atan(vOP.z, vOP.x) * 4.0, vOP.y * 3.0)) ;
        diffuseColor.rgb *= 0.75 + 0.5 * smoothstep(0.3, 0.8, b);` + (stU ? TREE_BARK_FROST : ''));
  };
  return applyRamp(m, ROW.BARK, { noPatch: true, lumK: 0.5, lumRef: 0.3 });
}
// 小松挂霜（第六轮 M2·D2）：霜线从树脚往上爬（uTFrost 0→1），朝上的枝面先白
const TREE_BARK_FROST = /* glsl */ `
        if (uTFrost > 0.001) {
          float fz = uTFrost * 1.15 - vOP.y / uTH + (vnoise(vOP.xz * 5.0 + vOP.y * 3.0) - 0.5) * 0.12;
          sRowB = ROW_SNOW; sOfsB = 0.08;
          sMixB = smoothstep(-0.02, 0.08, fz) * (0.22 + 0.6 * smoothstep(-0.1, 0.7, normalize(vONb).y));
        }`;

/** 叶团：一组扁椭球上的叶片卡（球面法线 + 顶亮底暗的顶点色） */
export function padsGeo(pads, r, S = 1, density = 1, contrast = 0) {
  const pos = [], nor = [], uv = [], col = [], idx = [];
  const v = new THREE.Vector3(), ax = new THREE.Vector3(), ay = new THREE.Vector3(), nn = new THREE.Vector3();
  for (const p of pads) {
    const cnt = Math.round(90 * (p.rx * p.rz) / (0.6 * 0.6 * S * S) * density) + 14;
    for (let k = 0; k < cnt; k++) {
      // 球面上偏上半部的方向
      const y = -0.45 + Math.pow(r(), 0.7) * 1.45, a = r() * Math.PI * 2, q = Math.sqrt(Math.max(0, 1 - Math.min(1, y) ** 2));
      const d = new THREE.Vector3(Math.cos(a) * q, Math.min(1, y), Math.sin(a) * q);
      const depth = 0.55 + 0.45 * Math.sqrt(r());
      const c = new THREE.Vector3(p.c.x + d.x * p.rx * depth, p.c.y + d.y * p.ry * depth, p.c.z + d.z * p.rz * depth);
      nn.set(d.x / p.rx, d.y / p.ry, d.z / p.rz).normalize();
      // 叶枝方向：由团心向外、略下垂
      ay.set(d.x + (r() - 0.5) * 0.7, 0.25 - r() * 0.55 + d.y * 0.3, d.z + (r() - 0.5) * 0.7).normalize();
      ax.crossVectors(ay, nn); if (ax.lengthSq() < 1e-4) ax.set(1, 0, 0); ax.normalize();
      const s = 0.42 * S * (0.75 + r() * 0.5);
      const b0 = c.clone().addScaledVector(ay, -s * 0.3);
      const b = pos.length / 3;
      const corners = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]];
      // 叶片光照法线：团的外法线偏上
      const ln = new THREE.Vector3(nn.x, nn.y + 0.45, nn.z).normalize();
      const ao = contrast ? (0.3 + 0.7 * smooth(-0.55, 0.75, d.y)) * (0.7 + 0.3 * depth) * (0.72 + 0.4 * p.tier)
        : (0.45 + 0.55 * smooth(-0.7, 0.9, d.y)) * (0.75 + 0.25 * depth) * (0.8 + 0.25 * p.tier);
      const warm = 0.94 + r() * 0.12;
      for (const [cx, cy] of corners) {
        v.copy(b0).addScaledVector(ax, cx * s).addScaledVector(ay, cy * s);
        pos.push(v.x, v.y, v.z); nor.push(ln.x, ln.y, ln.z);
        uv.push(cx + 0.5, cy);
        const tipAo = cy > 0.5 ? ao : ao * 0.8;
        col.push(tipAo * warm, tipAo, tipAo * (2 - warm));
      }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  lg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  lg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  lg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  lg.setIndex(idx);
  return lg;
}

/**
 * 叶簇树：弯干 + 6 层轮生枝，每层末端一团扁椭球叶团（叶片卡，球面法线，顶部积雪）
 * 尺度（比例表 5.1）：总高约 6.0 = 岛直径 43%；冠宽约 4.0，高宽比 ≈1.5，按冷杉的瘦高轮廓
 * opts.height 总高目标；opts.width 冠宽系数；opts.leaf 叶卡尺寸系数
 * 第六轮 M2（D2）新增，默认值 = 原样（lab/brush.html 画面不变）：
 *   opts.scale    整体缩放（设计稿 §5「小松缩到 0.8 倍」由 G 传 0.8；几何同拓扑等比缩小）
 *   opts.snowTop  雪顶 0..1（上部朝上的叶卡积满雪，和夜空在明度上拉开；F 给数）
 *   opts.ownBulbs 灯串由 builder 自己画（true）还是交给 C2 的 SpriteLayer 灯串（false，默认）；见 docs/m2-contract-changes/D2.md
 * 状态（全是 uniform / 子件变换，不换材质、不换几何）：userData.applyState({ grow, frost, lit, tone, litProg, litMode, fest })、actions.cross(u)
 *   grow：整树 ×1.25 + 树脚多长一层（预建子件从树干长出来）；frost：霜从树脚往上爬，满霜 = 白色雪松；
 *   lit / tone / litProg / litMode / fest：灯串（暖白 ↔ 冷白、逐层或螺旋点亮、平安夜红金）+ 叶子被照亮一点
 */
export function makeTree(leafTex, seed = 3, opts = {}) {
  const r = rng(seed);
  const SC = opts.scale ?? 1;
  const SH = (opts.height ?? 6.0) / 3.33;      // 高向系数（3.33 = 原 3.1 干高时的总高）
  const SW = opts.width ?? 1.12;               // 横向系数
  const SL = opts.leaf ?? 1.35;                // 叶卡
  const g = new THREE.Group();
  const H = 3.1 * SH;
  const top = new THREE.Vector3((r() - 0.5) * 0.25 * SW, H, (r() - 0.5) * 0.25 * SW);
  const trunkPts = [new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0.07 * SW, H * 0.3, -0.03 * SW), new THREE.Vector3(-0.06 * SW, H * 0.62, 0.04 * SW), top];
  const geos = [taperTube(trunkPts, 0.2 * SW, 0.04 * SW, 9, 22)];
  // 根部外撇
  for (let k = 0; k < 5; k++) {
    const a = k * 1.26 + r() * 0.5;
    geos.push(taperTube([new THREE.Vector3(0, 0.45 * SW, 0), new THREE.Vector3(Math.cos(a) * 0.2 * SW, 0.08 * SW, Math.sin(a) * 0.2 * SW), new THREE.Vector3(Math.cos(a) * 0.42 * SW, -0.08, Math.sin(a) * 0.42 * SW)], 0.09 * SW, 0.025 * SW, 6, 6));
  }
  // 层：h=沿干高度，n=枝数，L=枝长，R=叶团半径（自下而上收窄，层间留暗缝）
  const tiers = [
    { h: 0.22, n: 5, L: 1.02, R: 0.66 },
    { h: 0.37, n: 5, L: 0.88, R: 0.62 },
    { h: 0.52, n: 4, L: 0.72, R: 0.56 },
    { h: 0.66, n: 4, L: 0.55, R: 0.5 },
    { h: 0.79, n: 3, L: 0.36, R: 0.44 },
    { h: 0.93, n: 1, L: 0, R: 0.46 },
  ];
  const pads = [];
  let ang = r() * 6.28;
  const trunkCurve = new THREE.CatmullRomCurve3(trunkPts);
  for (const [ti, tr] of tiers.entries()) {
    for (let k = 0; k < tr.n; k++) {
      ang += 2.39996 + (r() - 0.5) * 0.4;
      const o = trunkCurve.getPointAt(Math.min(1, tr.h + (r() - 0.5) * 0.04));
      const L = tr.L * SW * (0.85 + r() * 0.3);
      const dir = new THREE.Vector3(Math.cos(ang), 0.18 + r() * 0.2, Math.sin(ang)).normalize();
      const end = o.clone().addScaledVector(dir, L);
      if (L > 0) {
        const mid = o.clone().lerp(end, 0.5); mid.y -= 0.08 * SW;
        geos.push(taperTube([o, mid, end], 0.065 * SW * (1 - ti * 0.13), 0.02 * SW, 6, 8));
      }
      const R = tr.R * SW * (0.85 + r() * 0.3);
      pads.push({ c: end.clone().add(new THREE.Vector3(0, 0.08 * SW, 0)), rx: R, ry: R * 0.4, rz: R * (0.85 + r() * 0.2), tier: ti / (tiers.length - 1) });
    }
  }
  const trunkGeo = mergeGeometries(geos);
  const lg = padsGeo(pads, r, SL, opts.density ?? 0.8, 1);

  // —— 第六轮 M2（D2）：状态件。另起随机流，上面原有的几何逐位不变 ——
  const r2 = rng(seed * 31 + 7);
  const Htot = opts.height ?? 6.0;
  // 滋长多出的一层：树脚一圈宽枝 + 叶团（预建；grow 0 时缩进树干上的支点 gP、隐藏）
  const gP = trunkCurve.getPointAt(0.11);
  const gGeos = [], gPads = [];
  let ga = r2() * 6.28;
  for (let k = 0; k < 6; k++) {
    ga += 1.047 + (r2() - 0.5) * 0.35;
    const o = trunkCurve.getPointAt(0.1 + (r2() - 0.5) * 0.03);
    const L = 1.12 * SW * (0.88 + r2() * 0.24);
    const dir = new THREE.Vector3(Math.cos(ga), 0.16 + r2() * 0.12, Math.sin(ga)).normalize();
    const end = o.clone().addScaledVector(dir, L);
    const mid = o.clone().lerp(end, 0.5); mid.y -= 0.1 * SW;
    gGeos.push(taperTube([o, mid, end], 0.07 * SW, 0.02 * SW, 6, 8));
    const R = 0.64 * SW * (0.88 + r2() * 0.24);
    gPads.push({ c: end.clone().add(new THREE.Vector3(0, 0.07 * SW, 0)), rx: R, ry: R * 0.38, rz: R * (0.85 + r2() * 0.2), tier: 0 });
  }
  const gTrunkGeo = mergeGeometries(gGeos), gLeafGeo = padsGeo(gPads, r2, SL, opts.density ?? 0.8, 1);
  // 灯串：每团叶（顶团除外）外缘两颗；两种序：螺旋（绕 3.5 圈）与逐层
  const bulbs = [];
  for (const p of pads) {
    if (p.tier >= 0.99) continue;
    const d = Math.atan2(p.c.z, p.c.x);
    for (let j = 0; j < 2; j++) {
      const a = d + (j - 0.5) * 0.9 + (r2() - 0.5) * 0.3;
      bulbs.push({ p: new THREE.Vector3(p.c.x + Math.cos(a) * p.rx * 1.02, p.c.y - p.ry * (0.1 + r2() * 0.35), p.c.z + Math.sin(a) * p.rz * 1.02), tier: p.tier, ph: r2() });
    }
  }
  const yTop = Math.max(...bulbs.map((b) => b.p.y)), TURNS = 3.5;
  for (const b of bulbs) {
    const h = b.p.y / yTop, th = (Math.atan2(b.p.z, b.p.x) / (Math.PI * 2) + 1) % 1;
    b.sp = Math.round(TURNS * h - th) + th;           // 螺旋参数（圈）
  }
  const order = (key, out) => bulbs.map((b, i) => [key(b), i]).sort((x, y) => x[0] - y[0]).forEach(([, i], k) => { bulbs[i][out] = k / (bulbs.length - 1); });
  order((b) => b.sp, 'sSp');
  order((b) => b.tier + b.ph * 0.05, 'sTier');
  const bulbGeo = mergeGeometries(bulbs.map((b, i) => {
    const bg = new THREE.OctahedronGeometry(0.06 * SW, 1);
    bg.translate(b.p.x, b.p.y, b.p.z);
    bg.deleteAttribute('uv');
    const n = bg.attributes.position.count, aB = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) aB.set([b.sSp, b.sTier, i % 2, b.ph], k * 4);
    bg.setAttribute('aB', new THREE.BufferAttribute(aB, 4));
    return bg;
  }));
  if (SC !== 1) for (const q of [trunkGeo, lg, gTrunkGeo, gLeafGeo, bulbGeo]) q.scale(SC, SC, SC);
  gP.multiplyScalar(SC);

  const stU = { uTFrost: { value: 0 }, uTH: { value: Htot * SC } };
  const leafU = { uTFrost: stU.uTFrost, uTH: stU.uTH, uTLit: { value: 0 }, uSnowTop: { value: opts.snowTop ?? 0 } };
  const bark = barkMaterial(stU);
  const trunk = new THREE.Mesh(trunkGeo, bark);
  trunk.castShadow = true; trunk.receiveShadow = true;
  g.add(trunk);

  const lm = leafMaterial(leafTex, opts.snow ?? 0.12, true, leafU);
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.5 });
  const leaves = new THREE.Mesh(lg, lm);
  leaves.castShadow = true; leaves.receiveShadow = true;
  leaves.customDepthMaterial = depth;
  g.add(leaves);

  // 子件挂在树干 / 叶团下面：跟着 grow 的整树 ×1.25 一起放大；同一份材质 → 同一个程序
  const gTrunk = new THREE.Mesh(gTrunkGeo, bark), gLeaves = new THREE.Mesh(gLeafGeo, lm);
  gTrunk.castShadow = gLeaves.castShadow = true; gTrunk.receiveShadow = gLeaves.receiveShadow = true;
  gLeaves.customDepthMaterial = depth;
  gTrunk.name = gLeaves.name = 'growTier';
  trunk.add(gTrunk); leaves.add(gLeaves);
  const bm = bulbMaterial();
  const bulbMesh = new THREE.Mesh(bulbGeo, bm);
  bulbMesh.name = 'bulbs';
  leaves.add(bulbMesh);

  const state = { grow: 0, frost: 0, lit: 0, tone: 0, litProg: 1, litMode: 0, fest: 0 };
  let shake = 0, chase = 0;
  let own = opts.ownBulbs ?? false;
  const c01 = (x) => Math.min(1, Math.max(0, x));
  const apply = () => {
    const gr = c01(state.grow), k = gr * gr * (3 - 2 * gr), s = 1 + 0.25 * gr;
    for (const m of [trunk, leaves]) { m.scale.setScalar(s); m.rotation.z = shake * 0.035; m.rotation.x = shake * 0.02; }
    for (const m of [gTrunk, gLeaves]) { m.visible = gr > 0.001; m.scale.setScalar(Math.max(1e-3, k)); m.position.copy(gP).multiplyScalar(1 - k); }
    stU.uTFrost.value = c01(state.frost);
    const lit = c01(state.lit);
    leafU.uTLit.value = lit * c01(state.litProg * 1.2);
    bulbMesh.visible = own && lit > 0.001;
    const U = bm.userData.U;
    U.uBLit.value = lit; U.uBProg.value = state.litProg; U.uBTone.value = c01(state.tone); U.uBMode.value = state.litMode; U.uBFest.value = c01(state.fest); U.uBChase.value = chase;
  };
  // 挂点（12-02 S-p1，约定见 立件规范.md §13）：空 Object3D 挂在会动的子件下面，世界位置随滋长 ×1.25、过线一抖一起走。
  //   top = 树尖（叶团最高处，取最高 0.12 内顶点的水平中心）；挂件（星星）的「挂点」就是它。只用叶团几何，不动原几何和随机流。
  {
    const P = lg.attributes.position;
    let ym = -Infinity;
    for (let k = 0; k < P.count; k++) ym = Math.max(ym, P.getY(k));
    let sx = 0, sz = 0, n = 0;
    for (let k = 0; k < P.count; k++) if (P.getY(k) > ym - 0.12 * SC) { sx += P.getX(k); sz += P.getZ(k); n++; }
    const top = new THREE.Object3D();
    top.name = 'mount:top';
    top.position.set(n ? sx / n : 0, ym, n ? sz / n : 0);
    leaves.add(top);
    g.userData.mounts = { top };
    // [xA] 12-02 扩展线 A：小鸟落枝（树顶有星时）、灯串的缠法。都只读上面已经算好的叶团，不动原几何和随机流。
    //   perch = 第 4 层（h 0.66）第一团叶的上沿外侧 0.55 处（小鸟脚下）；+y 朝上。
    //   wrap  = 叶团本地原点（灯串网格的矩阵 = wrap.matrixWorld，跟着滋长 ×1.25、过线一抖走）；
    //           wrap.userData.profile = 叶团外缘的半径轮廓 [[y, r], …]（16 档，自下而上，已含 SC），灯串照它绕螺旋。
    const pp = pads.find((p) => Math.abs(p.tier - 3 / 5) < 0.01) || pads[pads.length - 2];
    const pd = Math.hypot(pp.c.x, pp.c.z) || 1;
    const perch = new THREE.Object3D();
    perch.name = 'mount:perch';
    perch.position.set(pp.c.x + (pp.c.x / pd) * pp.rx * 0.55, pp.c.y + pp.ry * 0.78, pp.c.z + (pp.c.z / pd) * pp.rz * 0.55).multiplyScalar(SC);
    perch.rotation.y = Math.atan2(pp.c.x, pp.c.z);   // 本地 +z 朝外（小鸟背对树干）
    leaves.add(perch);
    const wrap = new THREE.Object3D();
    wrap.name = 'mount:wrap';
    const BINS = 16, y0 = pads.reduce((m, p) => Math.min(m, p.c.y - p.ry), Infinity), y1 = pads.reduce((m, p) => Math.max(m, p.c.y + p.ry), -Infinity);
    const prof = [];
    for (let b = 0; b < BINS; b++) {
      const y = y0 + (y1 - y0) * (b + 0.5) / BINS;
      let rr = 0;
      for (const p of pads) {
        const dy = (y - p.c.y) / p.ry;
        if (dy * dy >= 1) continue;
        rr = Math.max(rr, Math.hypot(p.c.x, p.c.z) + Math.max(p.rx, p.rz) * Math.sqrt(1 - dy * dy) * 0.92);
      }
      prof.push([y * SC, rr * SC]);
    }
    // 层间的空档（r = 0）不要让灯串钻进树干：取自上而下的外包络（越往下越宽的锥），再给一点最小半径
    for (let b = BINS - 2; b >= 0; b--) prof[b][1] = Math.max(prof[b][1], prof[b + 1][1]);
    for (let pass = 0; pass < 2; pass++) {                // 台阶抹平两遍（螺旋半径不跳），略放大补回被抹掉的外缘
      const rs = prof.map((q) => q[1]);
      for (let b = 0; b < BINS; b++) prof[b][1] = (rs[Math.max(0, b - 1)] + 2 * rs[b] + rs[Math.min(BINS - 1, b + 1)]) / 4;
    }
    for (const q of prof) q[1] = Math.max(q[1] * 1.03, 0.12 * SC);
    wrap.userData.profile = prof;
    leaves.add(wrap);
    g.userData.mounts.perch = perch;
    g.userData.mounts.wrap = wrap;
  }
  g.userData.height = Htot * SC;
  g.userData.grownScale = 1.25;
  g.userData.ownBulbs = own;
  g.userData.parts = { growTier: null, bulbs: null };      // 虚拟件：由 applyState 驱动（子件变换 / uniform）
  g.userData.state = state;
  g.userData.applyState = (partial = {}) => { for (const kk in partial) if (kk in state) state[kk] = partial[kk]; apply(); return state; };
  /** C2 的灯串交给 builder 画时调用（true）；也可以建好之后再切 */
  g.userData.setOwnBulbs = (v) => { own = g.userData.ownBulbs = !!v; apply(); };
  // 过线：整树轻轻一抖（抖落雪的那一下）；亮着时灯串追亮一轮
  g.userData.actions = { cross(u) { shake = u >= 1 ? 0 : Math.sin(u * Math.PI * 3) * (1 - u); chase = u >= 1 ? 0 : u; apply(); } };
  apply();
  return g;
}

let _leafMat = null;
/**
 * ramp=true 时接 shade.js（只给本文件的树用；foliage.js 的灌木仍用原材质，由甲决定）
 * stU（第六轮 M2·D2，只有 makeTree 传）：小松的状态 uniform —— uTFrost 挂霜（从下往上爬、枝梢先白）、uTLit 点亮时叶子被灯串照亮一点、
 *   uSnowTop 雪顶（上部朝上的叶卡积满雪）、uTH 树高（本地）。灌木不传，程序与画面都不变。
 */
export function leafMaterial(tex, snow, ramp = false, stU = null) {
  const colored = tex.colorSpace === THREE.SRGBColorSpace;
  const m = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true });
  m.alphaToCoverage = true;
  const U = { uD: u3(PAL.leafD), uM: u3(PAL.leafM), uL: u3(PAL.leafL), uT: u3(PAL.leafTip), uSnowC: u3(PAL.snowA), uSnow: { value: snow } };
  if (stU) Object.assign(U, stU);
  m.userData.U = U;
  // [resize·r12] 小松（stU）可被调宽 / 高（组缩放不等比）：雪的朝向 vNw 用模型矩阵的逆转置；灌木（无 stU）不变
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vNw; varying vec3 vWp;' + (stU ? ' varying float vOy;' : ''))
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vNw = normalize(${stU ? 'transpose(inverse(mat3(modelMatrix)))' : 'mat3(modelMatrix)'} * objectNormal);${stU ? ' vOy = position.y;' : ''}
        { vec4 w4 = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            w4 = instanceMatrix * w4;
          #endif
          vWp = (modelMatrix * w4).xyz; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uD, uM, uL, uT, uSnowC; uniform float uSnow;
        varying vec3 vNw; varying vec3 vWp;${stU ? ' varying float vOy; uniform float uTFrost, uTLit, uSnowTop, uTH;' : ''}
        ${GLSL_NOISE}`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec4 lt = texture2D(map, vMapUv);
        diffuseColor.a *= lt.a;
        ${colored ? `
        float lum = clamp(dot(sqrt(lt.rgb), vec3(0.3, 0.59, 0.11)) * 1.3, 0.0, 1.0);
        vec3 lc = lt.rgb;` : `
        float lum = lt.r;
        vec3 lc = mix(uD, uM, smoothstep(0.12, 0.5, lum));
        lc = mix(lc, uL, smoothstep(0.5, 0.86, lum));
        lc = mix(lc, uT, smoothstep(0.86, 1.0, lum) * 0.7);`}
        float sn = smoothstep(0.62, 0.85, vNw.y + (vnoise(vWp.xz * 3.0 + vWp.y) - 0.5) * 0.5) * uSnow;
        ${stU ? TREE_LEAF_STATE : ''}
        lc = mix(lc, uSnowC * (0.82 + 0.18 * lum), sn * smoothstep(0.35, 0.6, lum));
        diffuseColor.rgb = lc;
        ${ramp ? `sRowB = ROW_SNOW; sMixB = sn * smoothstep(0.35, 0.6, lum); sOfsB = 0.06;${stU ? ' sMixB = max(sMixB, stFr * smoothstep(0.2, 0.5, lum)); sOfsB += 0.07 * stFr; sOfs += 0.07 * uTLit;' : ''}` : ''}
      `)
      .replace('#include <normal_fragment_begin>', NORMAL_NOFLIP);
  };
  m.customProgramCacheKey = () => 'leaf' + snow + colored + ramp + (stU ? '|d2st:1' : '');
  return ramp ? applyRamp(m, ROW.PINE, { veg: 0.7, lumK: 0.8, lumRef: 0.4, ofs: 0.1 }) : m;
}
// 小松叶卡的状态（接在 sn 之后）：雪顶 = 上部 38% 朝上的叶卡积满雪；挂霜 = 霜线从下往上爬，叶卡尖（uv.y 大）先白，满霜 ≈ 白色雪松
const TREE_LEAF_STATE = /* glsl */ `
        float stFy = vOy / uTH;
        sn = max(sn, uSnowTop * smoothstep(0.6, 0.86, stFy) * smoothstep(0.15, 0.6, vNw.y + (vnoise(vWp.xz * 3.0 + 1.7) - 0.5) * 0.6));
        float stFr = uTFrost > 0.001 ? smoothstep(-0.02, 0.08, uTFrost * 1.15 - stFy + (vnoise(vWp.xz * 4.0 + vWp.y * 2.0) - 0.5) * 0.12) * (0.5 + 0.5 * smoothstep(0.2, 1.0, vMapUv.y)) : 0.0;
        lc = mix(lc, uSnowC, stFr * 0.8);`;

// 小松灯串（第六轮 M2·D2）：一个网格（小二十面体合并），不投影；颜色全取色阶（暖白 = WHITE 顶端、冷白 = SNOW 0.62、节日红金 = RED / BRASS）
//   aB = (螺旋序, 逐层序, 红/金, 闪烁相位)；uBMode 0 逐层往上（灯点亮）/ 1 螺旋（星星点亮、雪松）
function bulbMaterial() {
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const U = { uBLit: { value: 0 }, uBProg: { value: 1 }, uBTone: { value: 0 }, uBMode: { value: 0 }, uBFest: { value: 0 }, uBChase: { value: 0 } };
  m.userData.U = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, SHADE.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aB; varying vec4 vB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = aB;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vB;
uniform float uBLit, uBProg, uBTone, uBMode, uBFest, uBChase;
${SHADE_GLSL}`)
      .replace('#include <opaque_fragment>', /* glsl */ `{
        float seq = mix(vB.y, vB.x, uBMode);
        float on = smoothstep(seq, seq + 0.05, uBProg * 1.05);
        vec3 c = mix(mix(shadeRamp(ROW_WHITE, 1.0), shadeRamp(ROW_BRASS, 1.0), 0.45), shadeRamp(ROW_SNOW, 0.62) * 1.1, uBTone);
        c = mix(c, mix(shadeRamp(ROW_RED, 0.72) * 1.15, shadeRamp(ROW_BRASS, 1.0), vB.z), uBFest);
        float ch = uBChase > 0.0 ? exp(-pow((seq - uBChase) * 9.0, 2.0)) : 0.0;
        float tw = 1.0 + 0.08 * sin(uShadeTime * 3.0 + vB.w * 40.0);
        outgoingLight = mix(shadeRamp(ROW_IRON, 0.25), c * (2.1 + 1.6 * ch) * tw, on * clamp(uBLit, 0.0, 1.0));
      }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'd2-bulb:1';
  return m;
}

/** 苔石：一大两小（比例表：大石宽约岛直径 6%，大小比 ≥3） */
export function makeMossStone(seed = 5) {
  const g = new THREE.Group();
  const mat = stoneMaterial({ moss: 1, snow: 0.45 });
  const r = rng(seed);
  const big = new THREE.Mesh(rockGeo(seed * 7 + 1, 4, 0.8, 6, 0.66), mat);
  big.scale.setScalar(0.44); big.position.y = 0.09; big.rotation.y = r() * 6;
  const s1 = new THREE.Mesh(rockGeo(seed * 7 + 2, 3, 0.7, 3), mat);
  s1.scale.setScalar(0.19); s1.position.set(0.5, 0.03, 0.22);
  const s2 = new THREE.Mesh(rockGeo(seed * 7 + 3, 3, 0.65, 3), mat);
  s2.scale.setScalar(0.13); s2.position.set(-0.26, 0.01, 0.44);
  for (const m of [big, s1, s2]) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
  g.userData.height = 0.5;
  return g;
}

/** 路灯（程序化，见 lab/props/lamp.js 与 立件规范.md）：总高约 2.37 = 岛直径 17%；1 个网格 + 1 个光晕 */
export function makeLamp(glowTex) { return buildLamp(glowTex); }

/** 雪人（程序化，见 lab/props/snowman.js）：总高约 1.6 = 岛直径 11%；1 个网格 */
export function makeSnowman() { return buildSnowman(); }

// —— 罩内摆放：按整个包围体检测（不是只看根点），放不下就明说，不悄悄缩小 ——
const DOME_PAD = 0.12;                  // 离玻璃留的缝
const _profiles = new Map();
/** 立件的旋转不变包围轮廓：按高度分 14 档，每档记离中轴最远的半径（与朝向无关，偏保守） */
function measureProfile(g) {
  g.updateMatrixWorld(true);
  const BINS = 14, v = new THREE.Vector3(), pts = [];
  let ymax = 0;
  g.traverse((o) => {
    if (!o.geometry || o.isSprite) return;
    const a = o.geometry.attributes.position;
    const step = Math.max(1, Math.floor(a.count / 4000));
    for (let k = 0; k < a.count; k += step) { v.fromBufferAttribute(a, k).applyMatrix4(o.matrixWorld); pts.push(v.y, Math.hypot(v.x, v.z)); ymax = Math.max(ymax, v.y); }
  });
  const r = new Float32Array(BINS), y = new Float32Array(BINS);
  for (let b = 0; b < BINS; b++) y[b] = ymax * (b + 1) / BINS;
  for (let k = 0; k < pts.length; k += 2) { const b = Math.min(BINS - 1, Math.floor(pts[k] / ymax * BINS)); r[b] = Math.max(r[b], pts[k + 1]); }
  return { r, y, h: ymax, foot: Math.max(r[0], r[1]) };
}
export function propProfile(type, maker) {
  if (!_profiles.has(type)) _profiles.set(type, measureProfile(maker()));
  return _profiles.get(type);
}
/** 在 (x, groundY, z) 放一个 type 能不能整体装进罩子；返回 { ok, why, maxR } */
export function propFits(prof, x, z, groundY) {
  const d0 = Math.hypot(x, z);
  if (d0 > RI - 0.3) return { ok: false, why: '太靠边了', maxR: RI - 0.3 };
  // [globe·r12] 原来按 RD 半球算（水晶球比它宽得多、高得多：靠边的树只能长到半球那么高）。改按当前罩形：
  //   这一档（上下各让 DOME_PAD）玻璃最窄处的半径 − 缝 − 立件这一档的半径。球的下半截往下收，所以取档底和档顶较窄的那个
  let maxR = RI - 0.3;
  for (let b = 0; b < prof.r.length; b++) {
    const yy = groundY + prof.y[b] - BASE_TOP, y0 = b ? groundY + prof.y[b - 1] - BASE_TOP : groundY - BASE_TOP;
    const gr = Math.min(glassR(y0), glassR(yy + DOME_PAD));
    const lim = (gr === Infinity ? RD : gr) - DOME_PAD - prof.r[b];   // 这一档允许的中心离轴距离
    maxR = Math.min(maxR, lim);
  }
  if (d0 > maxR) return { ok: false, why: maxR <= 0 ? '这里太高，放上去会顶到玻璃罩' : '会顶到玻璃罩', maxR: Math.max(0, maxR) };
  return { ok: true, why: '', maxR };
}

const NAMES = { tree: '树', stone: '苔石', lamp: '路灯', snowman: '雪人' };
/** 放置预览：选立件时在光标处显示半透明虚影，放不下变橙红并在顶部提示原因 */
export class PropPreview {
  constructor(scene, makers) {
    this.scene = scene; this.makers = makers; this.ghosts = {}; this.cur = null; this.hold = 0;
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);padding:7px 14px;border-radius:10px;background:rgba(20,22,42,.82);color:#ffd2b8;font-size:13px;line-height:1.5;pointer-events:none;opacity:0;transition:opacity .15s;white-space:nowrap;z-index:5';
    document.body.appendChild(el);
    this.el = el;
  }
  profile(type) { return propProfile(type, this.makers[type]); }
  fits(type, x, z, y) { return propFits(this.profile(type), x, z, y).ok; }
  _ghost(type) {
    if (this.ghosts[type]) return this.ghosts[type];
    const g = this.makers[type]();
    const mats = [];
    g.traverse((o) => {
      if (o.isSprite || o.name === 'starLight') { o.visible = false; return; }   // 星星的光是网格不是 Sprite（D1；11-30 G 代改）
      if (!o.material) return;
      const src = o.material;
      const m = new THREE.MeshBasicMaterial({ color: '#fff6e6', transparent: true, opacity: 0.3, depthWrite: false, map: src.map || null, alphaTest: src.map ? 0.1 : 0, toneMapped: false, side: THREE.DoubleSide });
      o.material = m; o.castShadow = false; o.receiveShadow = false; o.customDepthMaterial = undefined; mats.push(m);
    });
    g.renderOrder = 9; g.visible = false;
    this.scene.add(g);
    return (this.ghosts[type] = { g, mats });
  }
  _show(type, p, y, res) {
    for (const k in this.ghosts) this.ghosts[k].g.visible = false;
    const G = this._ghost(type);
    G.g.position.set(p.x, y, p.z); G.g.visible = true;
    for (const m of G.mats) { m.color.set(res.ok ? '#fff6e6' : '#ff8a5c'); m.opacity = res.ok ? 0.26 : 0.42; }
    if (res.ok) this.el.style.opacity = 0;
    else {
      const d = Math.hypot(p.x, p.z);
      this.el.textContent = `${NAMES[type] || '它'}放不下：${res.why}` + (res.maxR > 0.3 && d > res.maxR ? `，往中间挪 ${(d - res.maxR + 0.1).toFixed(1)} 格` : res.maxR <= 0.3 ? '，换块低一点、靠中间的地方' : '');
      this.el.style.opacity = 1;
    }
  }
  /** 每帧：type 为空则隐藏 */
  update(type, p, terrain, dt = 0.016) {
    if (this.hold > 0) { this.hold -= dt; if (this.hold > 0) return; }
    if (!type || !p) { for (const k in this.ghosts) this.ghosts[k].g.visible = false; this.el.style.opacity = 0; return; }
    const y = terrain.height(p.x, p.z);
    this._show(type, p, y, propFits(this.profile(type), p.x, p.z, y));
  }
  /** 点了放不下的地方（触屏没有悬停）：红影和提示停 1.6 秒 */
  reject(type, p, terrain) {
    const y = terrain.height(p.x, p.z);
    this._show(type, p, y, propFits(this.profile(type), p.x, p.z, y));
    this.hold = 1.6;
  }
}
