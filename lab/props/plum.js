// [scene·r2] 糖梅树（「糖梅花园」主题的主角大件）：弯干分三枝 → 一团团粉色花冠（手捏的蓬松花团，同雪人的捏法）+ 冠下挂几颗糖梅。
//   一个网格、一个材质 = 1 次绘制调用（阴影另 1 次）；着色走 kit 的 'm2' 程序（和礼物盒、星星同一份），颜色全来自色阶行（新增 ROW.PINK）。
//   不唱、不参加规则（main.js 的 DECOR）；它的作用是画面：树冠下 bloomR 以内的花丛开成粉色（lab/foliage.js 读 shade.js 的 BLOOM / uBloom）。
//   尺寸（1×）：总高 ≈ 3.0（岛直径 14 的 21%），冠宽 ≈ 2.5；主题里调到 1.5–1.6 倍当主角。
import * as THREE from 'three';
import { PropKit, propMaterial, propDepthMaterial, sweep, lumpSphere, TRS, ROW, contactAO, groundAO } from './kit.js';
import { BLOOM } from '../shade.js';
import { rng } from '../util.js';

export const PLUM = { H: 3.5, BLOOM_R: 3.0 };
const _geo = new Map();

function plumGeometry(low) {
  const k = low ? 'L' : 'H';
  if (_geo.has(k)) return _geo.get(k);
  const r = rng(71);
  const kit = new PropKit();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const BARK = { row: ROW.BARK, ofs: 0.02, gloss: 0.1 };
  // —— 树干：从地面微微弯起，1.05 高处分三枝 ——
  const trunk = new THREE.CatmullRomCurve3([V(0, -0.05, 0), V(0.05, 0.4, 0.02), V(-0.02, 0.8, -0.03), V(0.04, 1.1, 0.0)]);
  kit.add(sweep(trunk, { segs: low ? 8 : 14, radial: low ? 7 : 10, rw: (t) => 0.19 - 0.09 * t }), { ...BARK, ao: groundAO(0.22, 0.3) });
  // 根脚：几道往外撇的根
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + 0.4;
    const c = new THREE.CatmullRomCurve3([V(0, 0.22, 0), V(Math.cos(a) * 0.14, 0.06, Math.sin(a) * 0.14), V(Math.cos(a) * 0.3, -0.03, Math.sin(a) * 0.3)]);
    kit.add(sweep(c, { segs: 5, radial: 6, rw: (t) => 0.07 - 0.05 * t }), { ...BARK, ofs: -0.06, ao: groundAO(0.2, 0.2) });
  }
  // —— 花团：一大团居中偏上 + 一圈侧团，组成圆鼓鼓的花冠（前低后高无所谓，整件朝向随机）——
  //   花冠：中心 y ≈ 2.25、宽 ≈ 3.0（比树干高出一大截：远看是一朵圆圆的粉云，不是一根杆子顶个球）
  const C = [
    [0.0, 2.3, 0.0, 0.98], [-0.85, 1.98, 0.3, 0.74], [0.82, 2.05, -0.15, 0.76], [0.25, 1.86, 0.84, 0.68],
    [-0.28, 2.02, -0.82, 0.7], [0.12, 2.9, 0.1, 0.66], [-0.6, 2.6, -0.2, 0.6], [0.66, 2.58, 0.4, 0.58], [-0.42, 1.8, 0.78, 0.5], [0.56, 1.84, -0.7, 0.52],
  ];
  const sph = C.map(([x, y, z, R]) => [x, y, z, R * 0.92]);
  // 枝：从分叉点伸进每个侧团（藏在花团里，冠下看得见一截）
  for (const [x, y, z, R] of C.slice(1, 5).concat(C.slice(8))) {
    const c = new THREE.CatmullRomCurve3([V(0.03, 1.02, 0), V(x * 0.45, 1.35, z * 0.45), V(x * 0.85, y - R * 0.5, z * 0.85)]);
    kit.add(sweep(c, { segs: low ? 6 : 10, radial: 6, rw: (t) => 0.075 - 0.04 * t }), BARK);
  }
  kit.add(sweep(new THREE.CatmullRomCurve3([V(0.03, 1.02, 0), V(0.0, 1.5, 0.02), V(0.0, 1.85, 0)]), { segs: 6, radial: 6, rw: (t) => 0.08 - 0.03 * t }), BARK);
  // —— [scene·r2·二轮] 花冠 = 一层暗粉的「花团芯」（只填空隙、给深度）+ 外面密密一层五瓣小花（和针叶松的叶卡同一个细节层级）——
  //   小花：五片微微上翘的花瓣卡（双面三角，不用透明贴图：kit 的 'm2' 程序就能画，不多编程序），每朵朝外、随机自转、大小不一；
  //   约一成半挑出花团外沿（剪影碎、不再是光滑的一块），一成带一点自发光（边缘碎花透光）；地上落一圈花瓣。
  C.forEach(([x, y, z, R], i) => {
    const others = sph.filter((_, j) => j !== i);
    const ao = contactAO(others, 0.2, 0.22);
    const g = lumpSphere(R * 0.74, { detail: low ? 1 : 2, amp: 0.18, freq: 2.1, seed: 40 + i, squashY: 0.82 });
    kit.add(g, { row: ROW.PINK, ofs: (q) => -0.24 + 0.05 * Math.max(-1, Math.min(1, (q.y - y) / R)), ao: (q, n) => ao(q, n) - (q.y < y - R * 0.4 ? 0.08 : 0) }, TRS(x, y, z, 0, r() * 6, 0));
  });
  // 一朵花的模板：5 瓣，每瓣 2 个三角（根 → 两侧 → 瓣尖），瓣尖上翘。只画朝外的一面（花朝外长，背面在花团芯里看不见；kit 材质是单面的）
  const tpl = [];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), px = -sa, pz = ca;
    const P = (rr, w, up) => [ca * rr + px * w, up, sa * rr + pz * w];
    const b = P(0.12, 0, 0.0), l = P(0.62, -0.3, 0.16), t = P(1.0, 0, 0.36), rt = P(0.62, 0.3, 0.16);
    tpl.push(b, l, t, b, t, rt);
  }
  const nPer = low ? 190 : 420;                        // 每平方单位花团表面多少朵
  const pos = [], nor = [], seeds = [];
  const up = V(0, 1, 0), q = new THREE.Quaternion(), qs = new THREE.Quaternion(), v = V(0, 0, 0), nn = V(0, 0, 0);
  const pushFlower = (cx, cy, cz, n, size, spin, sd) => {
    q.setFromUnitVectors(up, n); qs.setFromAxisAngle(up, spin); q.multiply(qs);
    nn.set(0, 1, 0).applyQuaternion(q);
    for (let f = 0; f < tpl.length; f += 3) {
      for (const flip of [false]) {
        const tri = [tpl[f], tpl[f + 2], tpl[f + 1]];   // 模板三角从上往下看是顺时针：反过来绕，正面朝外
        for (const [a, b, c] of tri) {
          v.set(a * size, b * size, c * size).applyQuaternion(q);
          pos.push(cx + v.x, cy + v.y, cz + v.z);
          nor.push(flip ? -nn.x : nn.x, flip ? -nn.y : nn.y, flip ? -nn.z : nn.z);
          seeds.push(sd);
        }
      }
    }
  };
  C.forEach(([x, y, z, R]) => {
    const cnt = Math.round(nPer * R * R * 1.6);
    for (let k = 0; k < cnt; k++) {
      const d = V(r() * 2 - 1, r() * 1.55 - 0.55, r() * 2 - 1);
      if (d.lengthSq() < 1e-3) continue;
      d.normalize();
      const edge = r() < 0.14, rr = R * (edge ? 0.98 + r() * 0.14 : 0.76 + r() * 0.2);
      const n = d.clone().add(V(r() - 0.5, r() - 0.3, r() - 0.5).multiplyScalar(0.7)).normalize();
      pushFlower(x + d.x * rr, y + d.y * rr * 0.82, z + d.z * rr, n, 0.045 + r() * 0.035, r() * 6.283, (edge ? 1 : 0) + r() * 0.999);
    }
  });
  // 地上落的花瓣：树冠投影一圈（单瓣，平贴地面）
  const nFall = low ? 40 : 90;
  for (let k = 0; k < nFall; k++) {
    const a = r() * Math.PI * 2, rr = 0.35 + Math.sqrt(r()) * 1.5;
    q.setFromAxisAngle(up, r() * 6.283);
    const sz = 0.06 + r() * 0.03, cx = Math.cos(a) * rr, cz = Math.sin(a) * rr;
    for (const flip of [false, true]) {
      const tri = flip ? [tpl[0], tpl[2], tpl[1], tpl[3], tpl[5], tpl[4]] : tpl.slice(0, 6);
      for (const [px, , pz] of tri) {
        v.set(px * sz * 1.4, 0, pz * sz * 1.4).applyQuaternion(q);
        pos.push(cx + v.x, 0.02, cz + v.z); nor.push(0, flip ? -1 : 1, 0); seeds.push(3 + r() * 0.999);
      }
    }
  }
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    // 每个顶点带它那朵花的种子（整数位：0 冠面、1 外沿、3 落瓣；小数位：随机）→ 明暗、偏白、透光逐朵不同
    //   kit.add 按顶点顺序逐个调 ofs / glow（各调一次），两个计数器各走各的
    let iO = 0, iG = 0;
    kit.add(g, {
      row: ROW.PINK, gloss: 0.05,
      ofs: () => { const s0 = seeds[iO++] ?? 0, f = s0 % 1, kind = Math.floor(s0); return kind === 3 ? 0.08 + 0.1 * f : (f > 0.8 ? 0.4 : 0.2 + 0.16 * f) + (kind === 1 ? 0.05 : 0); },
      glow: () => { const s0 = seeds[iG++] ?? 0; return Math.floor(s0) === 1 && (s0 % 1) < 0.5 ? 0.22 : 0; },
      snow: (pp, n) => (n.y > 0.75 ? 0.08 : 0),
    });
  }
  const geo = kit.merge();
  _geo.set(k, geo);
  return geo;
}

/** @param {{ seed?:number, low?:boolean }} [opts] */
export function buildPlum({ low = false } = {}) {
  const mat = propMaterial('m2', {
    instance: true, term: 0.7, floor: 0.12, gain: 1.4, mottle: 0.07, bands: 0.5, bandLv: [0.2, 0.42, 0.66], bandAt: [0.26, 0.46],
    // 花团是软材质（同雪）：横向短笔、干笔擦边让轮廓毛一点；受光偏暖、背光偏蓝紫
    brush: { tile: 1.1, ang: 0.4, jit: 0.32, stroke: 0.06, dry: 0.45, dryLift: 0.3, tintMot: 0.5, temper: [ROW.PATH, ROW.CLIFF, 0.25, 0.35] },
  });
  const mesh = new THREE.Mesh(plumGeometry(low), mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.customDepthMaterial = propDepthMaterial(mat);
  mesh.name = 'plum';
  const g = new THREE.Group();
  g.add(mesh);
  g.userData.type = 'plum';
  g.userData.height = PLUM.H;
  g.userData.lightY = 2.2;
  g.userData.bloomR = PLUM.BLOOM_R;
  g.userData.silent = true;
  g.addEventListener('added', () => BLOOM.add(g));
  g.addEventListener('removed', () => BLOOM.delete(g));
  return g;
}
