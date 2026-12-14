// 礼物盒蹦出物（第六轮 M2 · D1，W7）：纸船、嫩芽、小雪人、彩纸
// 四样预先建在同一份几何里（各占一段顶点），一件蹦出物 = 1 个网格、1 次绘制：换内容只改画范围（drawRange）和 uniform，
// 不换材质、不换几何（顶点缓冲四样共用、只上传一次；每件实例自己一个 BufferGeometry 外壳指向同一组属性，只为了各自的画范围）。
// 状态：content（boat / sprout / snowman / confetti）、appear 0 → 1（从 from 抛物线落到原位、弹一下；彩纸是整团迸开再落定）。
// 尺寸（岛直径 14）：纸船长 0.46、嫩芽高 0.32、小雪人高 0.46、彩纸散开直径 ≈ 0.64；都 ≤ 1.6k 面。
import * as THREE from 'three';
import { PropKit, propMaterial, propDepthMaterial, sweep, lathe, lumpSphere, TRS, ROW, contactAO, groundAO } from './kit.js';
import { rng } from '../util.js';
import { GIFT_CONTENTS } from '../../src/v2/contract.js';

// —— 三角面工具：按离参考点朝外定向，面法线（折纸要棱角）——
function facets(list, ref) {
  const pos = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
  for (const t of list) {
    a.set(...t[0]); b.set(...t[1]); c.set(...t[2]);
    n.subVectors(b, a).cross(m.subVectors(c, a));
    const ctr = new THREE.Vector3().add(a).add(b).add(c).multiplyScalar(1 / 3);
    const out = ctr.sub(new THREE.Vector3(...ref));
    if (n.dot(out) < 0) pos.push(...t[0], ...t[2], ...t[1]); else pos.push(...t[0], ...t[1], ...t[2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
const quad = (a, b, c, d) => [[a, b, c], [a, c, d]];

// —— 纸船：经典折纸船，船身 6 面 + 两侧船舱凹槽 + 中间三角帆（双层楔形，中线一道折痕）——
function boat(kit) {
  const S = 1.35;   // 船长 0.65
  const kl = 0.12 * S, kw = 0.03 * S, ry = 0.1 * S, rl = 0.13 * S, rw = 0.085 * S, tip = [0.24 * S, 0.115 * S, 0];
  const T = [tip[0], tip[1], 0], Tm = [-tip[0], tip[1], 0];
  const PAPER = { row: ROW.WHITE, ofs: 0.06, gloss: 0.05, sway: 1, kind: 1, pivot: [0, 0, 0] };
  const hull = [];
  hull.push(...quad([-kl, 0, -kw], [kl, 0, -kw], [kl, 0, kw], [-kl, 0, kw]));
  for (const s of [1, -1]) {
    hull.push(...quad([-kl, 0, s * kw], [kl, 0, s * kw], [rl, ry, s * rw], [-rl, ry, s * rw]));
    hull.push([[kl, 0, s * kw], [rl, ry, s * rw], T], [[-kl, 0, s * kw], [-rl, ry, s * rw], Tm]);
  }
  hull.push([[kl, 0, kw], [kl, 0, -kw], T], [[-kl, 0, kw], [-kl, 0, -kw], Tm]);
  kit.add(facets(hull, [0, 0.13 * S, 0]), { ...PAPER, ao: groundAO(0.12, 0.06 * S) });
  // 船舱：船沿往里、往下折到帆脚，从上面看是两道凹槽
  const dy = 0.065 * S, dz = 0.014 * S, dl = 0.12 * S;
  const deck = [];
  for (const s of [1, -1]) {
    deck.push(...quad([-rl, ry, s * rw], [rl, ry, s * rw], [dl, dy, s * dz], [-dl, dy, s * dz]));
    deck.push([[rl, ry, s * rw], T, [dl, dy, s * dz]], [[-rl, ry, s * rw], Tm, [-dl, dy, s * dz]]);
  }
  kit.add(facets(deck, [0, -1, 0]), { ...PAPER, ofs: -0.06 });
  // 帆：楔形双层，帆面中线外鼓一点（折痕），顶尖略偏
  const ap = [0.01 * S, 0.31 * S, 0];
  const sail = [];
  for (const s of [1, -1]) {
    const mid = [0, dy, s * (dz + 0.006)];
    sail.push([[-dl, dy, s * dz], mid, [ap[0], ap[1], s * 0.003]], [mid, [dl, dy, s * dz], [ap[0], ap[1], s * 0.003]]);
  }
  for (const sx of [1, -1]) sail.push(...quad([sx * dl, dy, dz], [ap[0], ap[1], 0.003], [ap[0], ap[1], -0.003], [sx * dl, dy, -dz]));
  kit.add(facets(sail, [0, 0.15 * S, 0]), { ...PAPER, ofs: 0.1 });
}

// —— 嫩芽：一小撮土 + 弯茎 + 两片子叶 + 一个芽尖（布料摆，根部不动）——
function sprout(kit, low) {
  const S = 1.15;
  const sw = (p) => Math.min(1, Math.max(0, p.y / (0.3 * S)));
  const LEAF = { row: ROW.GRASS, gloss: 0.25, sway: sw, kind: 2, pivot: [0, 0, 0] };
  kit.add(lumpSphere(0.11 * S, { detail: low ? 1 : 2, amp: 0.16, seed: 3, squashY: 0.42, flatBottom: -0.015 }), { row: ROW.SOIL, ofs: 0.04, snow: 0.35, ao: groundAO(0.14, 0.05) });
  // 土上两粒雪团（土是第二颜色，雪把它压回冬天）
  for (const [x, z, s] of [[0.07, 0.05, 0.03], [-0.06, -0.06, 0.024]]) kit.add(lumpSphere(s * S, { detail: 1, amp: 0.1, seed: 9 + x * 10, squashY: 0.6 }), { row: ROW.SNOW, ofs: 0.02 }, TRS(x * S, 0.02 * S, z * S));
  const V = (x, y, z) => new THREE.Vector3(x * S, y * S, z * S);
  const stem = new THREE.CatmullRomCurve3([V(0, 0.02, 0), V(0.014, 0.1, 0.008), V(-0.01, 0.18, 0), V(0.002, 0.245, 0.004)]);
  kit.add(sweep(stem, { segs: low ? 8 : 14, radial: low ? 5 : 7, rw: (t) => (0.014 - 0.005 * t) * S }), { ...LEAF, ofs: 0.02 });
  for (const sx of [1, -1]) {
    const g = lumpSphere(1, { detail: low ? 1 : 2, amp: 0.06, seed: 5 + sx, flatBottom: -0.45 });
    // 子叶：扁椭球，外端上翘，叶面微凹（往下压中线）
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i); P.setY(i, y + 0.6 * x * x - 0.12); }
    g.computeVertexNormals();
    kit.add(g, { ...LEAF, ofs: 0.2 }, TRS(sx * 0.072 * S, 0.258 * S, 0.004 * S, 0, sx > 0 ? 0.25 : 0.25 + Math.PI, 0.32, 0.075 * S, 0.016 * S, 0.042 * S));
  }
  kit.add(lumpSphere(0.017 * S, { detail: 1, amp: 0.1, seed: 13, squashY: 1.5 }), { ...LEAF, ofs: 0.3 }, TRS(0.004 * S, 0.265 * S, 0.004 * S));
}

// —— 小雪人：两球（不是大雪人的三球）+ 红毛线帽（翻边 + 毛球）+ 绿围巾 + 煤眼 + 胡萝卜鼻 + 两根小枝手 ——
function snowman(kit, low) {
  const d = low ? 1 : 2;
  const B = [{ c: [0, 0.115, 0], R: 0.13 }, { c: [0.004, 0.296, 0.006], R: 0.092 }];
  const sph = B.map((b) => [...b.c, b.R]);
  B.forEach((b, i) => {
    const g = lumpSphere(b.R, { detail: d, amp: 0.07, seed: 31 + i, squashY: i ? 0.97 : 0.9, flatBottom: i ? null : -0.1 });
    const aoC = contactAO([sph[1 - i]], 0.24, 0.06), aoG = groundAO(0.14, 0.08);
    kit.add(g, { row: ROW.SNOW, ofs: 0.05, ao: (p, n) => aoC(p, n) + (i ? 0 : aoG(p, n)) }, TRS(...b.c, 0, i * 2, 0));
  });
  const head = B[1];
  const on = (dir, k = 0.96) => { const v = new THREE.Vector3(...dir).normalize().multiplyScalar(head.R * k); return [head.c[0] + v.x, head.c[1] + v.y, head.c[2] + v.z]; };
  const COAL = { row: ROW.IRON, ofs: -0.12, gloss: 1.0 };
  for (const sx of [-1, 1]) kit.add(lumpSphere(0.012, { detail: 0, amp: 0.15, seed: 40 + sx }), COAL, TRS(...on([sx * 0.38, 0.2, 0.9])));
  for (const y of [0.42, 0.05]) {
    const v = new THREE.Vector3(0.02, y, 1).normalize().multiplyScalar(B[0].R * 0.95);
    kit.add(lumpSphere(0.013, { detail: 0, amp: 0.15, seed: 44 + y * 10 }), COAL, TRS(B[0].c[0] + v.x, B[0].c[1] + v.y * 0.9, B[0].c[2] + v.z));
  }
  {
    const nose = lathe([[0.0, 0], [0.017, 0.0], [0.012, 0.03], [0.006, 0.055], [0.0, 0.065]], low ? 6 : 8);
    const p = on([0, 0.02, 1], 0.86);
    kit.add(nose, { row: ROW.FABRIC, ofs: 0.3, gloss: 0.3 }, TRS(...p, Math.PI / 2 + 0.1, 0, 0));
  }
  // 红毛线帽：圆顶 + 翻边（米白行）+ 顶上毛球；帽子歪一点
  const hat = TRS(head.c[0] - 0.006, head.c[1] + head.R * 0.52, head.c[2] - 0.004, -0.12, 0, 0.18);
  const hp = (x, y, z) => hat.clone().multiply(TRS(x, y, z));
  kit.add(lathe([[0.084, 0.0], [0.088, 0.03], [0.08, 0.06], [0.062, 0.092], [0.036, 0.116], [0.012, 0.128], [0, 0.13]], low ? 10 : 16), { row: ROW.FABRIC, ofs: -0.04, gloss: 0.05, snow: 0.5 }, hat);
  kit.add(new THREE.TorusGeometry(0.087, 0.016, low ? 5 : 6, low ? 12 : 18).rotateX(Math.PI / 2), { row: ROW.DRY, ofs: 0.0, gloss: 0.05 }, hp(0, 0.006, 0));
  kit.add(lumpSphere(0.028, { detail: 1, amp: 0.2, seed: 51 }), { row: ROW.DRY, ofs: 0.06, snow: 0.4 }, hp(0, 0.14, 0));
  // 围巾：脖子一圈 + 一条尾巴（布料摆）
  const neck = [0.002, 0.212, 0.003];
  kit.add(new THREE.TorusGeometry(0.083, 0.02, low ? 5 : 6, low ? 14 : 20).rotateX(Math.PI / 2), { row: ROW.PINE, ofs: 0.14, gloss: 0.05, ao: contactAO(sph, 0.1, 0.03) }, TRS(...neck, 0, 0, 0, 1, 1.15, 1));
  {
    const knot = new THREE.Vector3(0.05, 0.2, 0.065);
    const c = new THREE.CatmullRomCurve3([knot.clone(), new THREE.Vector3(0.07, 0.16, 0.1), new THREE.Vector3(0.08, 0.11, 0.115)]);
    kit.add(sweep(c, { segs: 6, radial: 5, rw: 0.022, rh: 0.006, up: new THREE.Vector3(0.5, 0, 0.85).normalize() }), { row: ROW.PINE, ofs: 0.1, sway: (p) => Math.min(1, p.distanceTo(knot) / 0.1), kind: 2, pivot: knot.toArray() });
  }
  for (const sx of [-1, 1]) {
    const pts = [new THREE.Vector3(sx * 0.1, 0.16, 0), new THREE.Vector3(sx * 0.17, 0.2 + (sx > 0 ? 0.03 : -0.01), 0.01), new THREE.Vector3(sx * 0.22, 0.23 + (sx > 0 ? 0.05 : -0.02), 0.02)];
    kit.add(sweep(new THREE.CatmullRomCurve3(pts), { segs: 4, radial: 4, rw: (t) => 0.008 - 0.004 * t }), { row: ROW.BARK, ofs: -0.04, snow: 0.4 });
  }
}

// —— 彩纸：一团纸片 + 三条卷曲彩带，散在地上（迸散件 kind 4，每片绕自己中心；uBurst 0 → 1 = 从中心迸出再落定）——
const CONFETTI_ROWS = [[ROW.RED, 0.12, 0.3], [ROW.BRASS, 0.12, 0.85], [ROW.WHITE, 0.08, 0.2], [ROW.FABRIC, 0.18, 0.3], [ROW.MOSS, 0.12, 0.3], [ROW.CLIFF, 0.3, 0.4]];
function confetti(kit, low) {
  const r = rng(77);
  const N = low ? 20 : 48;
  for (let k = 0; k < N; k++) {
    // 三成堆在中间成一小撮（有高度，远看是一团彩色），其余散开
    const heap = k % 10 < 3;
    const a = r() * Math.PI * 2, d = heap ? Math.sqrt(r()) * 0.1 : 0.06 + Math.sqrt(r()) * 0.3;
    const x = Math.cos(a) * d, z = Math.sin(a) * d * 0.9, y = 0.005 + (heap ? (1 - d / 0.1) * 0.05 * r() + 0.01 : r() * 0.006);
    const [row, ofs, gloss] = CONFETTI_ROWS[k % CONFETTI_ROWS.length];
    const w = 0.038 + r() * 0.02, h = 0.024 + r() * 0.014;
    const tilt = heap ? 0.9 : 0.4;
    kit.add(new THREE.BoxGeometry(w, 0.005, h), { row, ofs: ofs + (r() - 0.5) * 0.08, gloss, kind: 4, pivot: [x, y, z] }, TRS(x, y, z, (r() - 0.5) * tilt, r() * 6.28, (r() - 0.5) * tilt));
  }
  // 卷曲彩带：沿地面一条弧，绕着弧心卷三四圈（扁带）
  const NS = low ? 2 : 3;
  for (let k = 0; k < NS; k++) {
    const a0 = k * 2.1 + 0.4, L = 0.26 + r() * 0.08, coil = 0.03 + r() * 0.01, turns = 3 + k;
    const c0 = new THREE.Vector3(Math.cos(a0) * 0.16, 0, Math.sin(a0) * 0.16);
    const dir = new THREE.Vector3(Math.cos(a0 + 1.3), 0, Math.sin(a0 + 1.3));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24, th = t * turns * Math.PI * 2;
      pts.push(c0.clone().addScaledVector(dir, (t - 0.5) * L).addScaledVector(side, Math.cos(th) * coil * (1 - 0.3 * t)).add(new THREE.Vector3(0, coil + Math.sin(th) * coil * 0.9, 0)));
    }
    const [row, ofs, gloss] = CONFETTI_ROWS[(k * 2 + 1) % CONFETTI_ROWS.length];
    kit.add(sweep(new THREE.CatmullRomCurve3(pts), { segs: low ? 24 : 40, radial: 4, rw: 0.016, rh: 0.0022, up: new THREE.Vector3(0, 1, 0) }), { row, ofs, gloss, kind: 4, pivot: [c0.x, coil, c0.z] });
  }
}

const BUILDERS = { boat, sprout, snowman, confetti };
// 建完整体放大（位置和支点一起放）：嫩芽高 0.42、小雪人高 0.55、彩纸散开 ≈ 0.75——在全景里比盒子小一圈、仍看得清
const SCALE = { boat: 1, sprout: 1.3, snowman: 1.2, confetti: 1.15 };
// 每样内容的着色预设（都是 uniform：换内容时一起改，不换材质）
const LOOKS = {
  boat: { term: 0.85, floor: 0.12, gain: 1.4, mottle: 0.05, bands: 0.5, shadeTint: [ROW.ROCK, 0.3, 0.1], brush: { tile: 0.7, ang: 0.2, jit: 0.2, stroke: 0.04, dry: 0.2, dryLift: 0.15, tintMot: 0.4, temper: [ROW.PATH, ROW.CLIFF, 0.15, 0.35] } },
  sprout: { term: 0.75, floor: 0.12, gain: 1.4, mottle: 0.07, bands: 0.4, shadeTint: null, brush: { tile: 0.6, ang: 1.2, jit: 0.25, stroke: 0.04, dry: 0.15, dryLift: 0.15, tintMot: 0, temper: [ROW.GRASS, ROW.WATER, 0.2, 0.3] } },
  snowman: { term: 0.85, floor: 0.0, gain: 1.6, mottle: 0.12, bands: 0.7, shadeTint: [ROW.ROCK, 0.55, 0.14], brush: { tile: 0.6, ang: 0.9, jit: 0.3, stroke: 0.05, dry: 0.2, dryLift: 0.12, tintMot: 0.85, temper: [ROW.PATH, ROW.CLIFF, 0.2, 0.4] } },
  confetti: { term: 0.7, floor: 0.15, gain: 1.4, mottle: 0.04, bands: 0.25, shadeTint: null, brush: { tile: 0.8, ang: 0.5, jit: 0.2, stroke: 0.03, dry: 0, dryLift: 0.2, tintMot: 0, temper: [ROW.PATH, ROW.CLIFF, 0.1, 0.2] } },
};
const BRUSH_DEF = { tile: 1.2, ang: 0.5, jit: 0.3, stroke: 0.05, dry: 0, dryLift: 0.2, tintMot: 0.6, temper: [ROW.PATH, ROW.CLIFF, 0.3, 0.3] };
function applyLook(U, content) {
  const L = LOOKS[content];
  U.uTerm.value = L.term; U.uFloor.value = L.floor; U.uGain.value = L.gain; U.uMottle.value = L.mottle; U.uBands.value = L.bands;
  U.uShadeTint.value.set(...(L.shadeTint || [0, 0, 0]));
  const B = { ...BRUSH_DEF, ...L.brush };
  U.uBrushTile.value = B.tile; U.uBrushAng.value = B.ang; U.uBrushJit.value = B.jit; U.uBrushStroke.value = B.stroke;
  U.uBrushDry.value = B.dry; U.uBrushDryLift.value = B.dryLift; U.uBrushTintMot.value = B.tintMot; U.uBrushTemper.value.set(...B.temper);
}

const _base = new Map();
function popGeometry(low) {
  const k = low ? 'L' : 'H';
  if (_base.has(k)) return _base.get(k);
  const geos = [], ranges = {};
  let start = 0;
  for (const c of GIFT_CONTENTS) {
    const kit = new PropKit();
    BUILDERS[c](kit, low);
    const g = kit.merge();
    const s = SCALE[c];
    if (s !== 1) {
      g.scale(s, s, s);
      const pv = g.attributes.aPivot; for (let i = 0; i < pv.array.length; i++) pv.array[i] *= s;
      g.computeBoundingSphere(); g.computeBoundingBox();
    }
    const n = g.attributes.position.count;
    ranges[c] = { start, count: n, sphere: g.boundingSphere.clone(), tris: n / 3 };
    start += n;
    geos.push(g);
  }
  const kit = new PropKit(); kit.parts = geos;
  const geo = kit.merge();
  const out = { geo, ranges };
  _base.set(k, out);
  return out;
}

/** 每件蹦出物自己的 BufferGeometry 外壳（属性共用 → 顶点缓冲只上传一次），只为各自的 drawRange / 包围球 */
function shell(base) {
  const g = new THREE.BufferGeometry();
  for (const [n, a] of Object.entries(base.attributes)) g.setAttribute(n, a);
  g.boundingBox = base.boundingBox;
  g.boundingSphere = base.boundingSphere.clone();
  return g;
}

/**
 * @param {'boat'|'sprout'|'snowman'|'confetti'} content
 * @param {{ seed?:number, low?:boolean }} [opts]
 * 返回 Group；userData.applyState({ content, appear, from })：from = [x,y,z]（父坐标系里的抛出点，null = 原地弹出）
 */
export function buildPopout(content = 'boat', { low = false } = {}) {
  const base = popGeometry(low);
  const mat = propMaterial('m2', { instance: true, ...LOOKS.boat });
  const geo = shell(base.geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.customDepthMaterial = propDepthMaterial(mat);
  mesh.name = 'popout';
  const g = new THREE.Group();
  g.add(mesh);
  const U = mat.userData.U;
  const state = { content: null, appear: 1, from: null };
  let hopV = 0;
  const backOut = (t) => { const c = 2.2; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
  function sync() {
    const e = state.appear;
    mesh.visible = e > 0.001;
    const conf = state.content === 'confetti';
    U.uBurst.value = conf ? e : 1;
    if (state.from) {
      const t = 1 - (1 - e) * (1 - e);          // 抛物线：水平匀减速，竖直一个弧
      const [fx, fy, fz] = state.from;
      mesh.position.set(fx * (1 - t), fy * (1 - t) + 0.34 * Math.sin(Math.PI * Math.min(1, e * 1.05)), fz * (1 - t));
    } else mesh.position.set(0, 0, 0);
    mesh.position.y += 0.07 * hopV;
    const s = conf ? 1 : Math.max(0.001, 0.3 + 0.7 * backOut(e));
    mesh.scale.set(s, s * (1 - 0.12 * hopV), s);
  }
  function applyState(partial = {}) {
    const prev = state.content;
    Object.assign(state, partial);
    if (!GIFT_CONTENTS.includes(state.content)) state.content = 'boat';
    state.appear = THREE.MathUtils.clamp(state.appear, 0, 1);
    if (state.content !== prev) {
      const R = base.ranges[state.content];
      geo.setDrawRange(R.start, R.count);
      geo.boundingSphere.copy(R.sphere);
      applyLook(U, state.content);
    }
    sync();
  }
  /** 小跳（礼物盒过线时调，h 0..1..0） */
  function hop(h) { hopV = h; sync(); }
  applyState({ content });
  g.userData.type = 'popout';
  g.userData.height = 0.55;
  g.userData.parts = {};
  g.userData.state = state;
  g.userData.applyState = applyState;
  g.userData.hop = hop;
  g.userData.actions = { cross: (u) => hop(Math.sin(Math.PI * THREE.MathUtils.clamp(u, 0, 1))) };
  g.userData.tris = Object.fromEntries(Object.entries(base.ranges).map(([k, v]) => [k, v.tris]));
  return g;
}
