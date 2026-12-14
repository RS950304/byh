// 礼物盒 gift：像「一块顶着兔耳蝴蝶结的方糖」。美术圣经 6 节 gift 条、7 节 N10。
// 平时合着；拆礼物（popped）后每次被触发：正拍闷跳 + 盖缝漏光，半拍后盖子向后弹开、蹦出物弹出、晃两下坐稳、盖子慢慢合上。
// 绘制调用：盒身与盒盖一个网格（盒盖靠部件矩阵翻开）；蹦出物与它的粒子一个网格；一张贴片（漏光或姜饼的热气，二选一）。
import * as THREE from 'three';
import { PAL } from '../shared.js';
import { createGlowSprite } from '../materials.js';
import {
  T3, d2r, clamp01, lerp, smooth01, easeOut, hump, ring, hash01,
  piece, mergeParts, partsMaterial, pivotMatrix, starGeo, loopGeo, chamferBox,
} from './_util-c.js';

// —— 色 ——
const K = {
  kraft: T3('#E6B47C', '#D9A066', '#A8743F'),
  lid: T3('#F2C690', '#E6B47C', '#A8743F'),
  mouth: T3('#A8743F', '#7A4F2C', '#4A2A22'),
  ribbon: PAL.red,
  knot: T3('#C8443A', '#9E2B2B', '#6E1E2A'),
  snow: PAL.snow,
  ink: T3('#4A4250', '#2E2A33', '#221D2C'),
  cream: T3('#F6EDDB', '#EEE4D0', '#C9D8F0'),     // 奶白类都压在后期柔光阈值以下
  leaf: T3('#B8E08C', '#8CC76A', '#4E8A4A'),
  stem: T3('#A2CF72', '#6FAF5A', '#3E7A48'),
  paper: T3('#F7EFE0', '#EFE7D8', '#C9D8F0'),
  water: T3('#8FD9C9', '#3C9A96', '#1D5A6C'),
  ginger: T3('#D68B45', '#B9722F', '#7A4520'),
  icing: T3('#F7EEDD', '#F2E8D4', '#E2D6BE'),
  hi: T3('#FFE6DE', '#FFD6CC', '#F2A898'),
  clay: T3('#DE8C55', '#C9743F', '#8E4A2A'),
  hole: T3('#5A2E1E', '#4A2418', '#2E1610'),
};

// —— 尺寸 ——
const BOX = 0.40, BODY_H = 0.38, LID_H = 0.10, LID_W = 0.44, RIB = 0.07;
const LID_Y0 = BODY_H - 0.04;                  // 盒盖下沿（套住盒身上沿 0.04）
const LID_TOP = LID_Y0 + LID_H;                // 0.44
const HINGE = [0, LID_Y0 + 0.02, -LID_W / 2];  // 合页在后沿
const SEAT = BODY_H - 0.08;                    // 蹦出物的底坐在盒口下 0.08 处
const MOUTH = [0, BODY_H + 0.03, 0];           // 粒子从这里喷出

function buildBox() {
  const parts = [];
  // 盒身：倒角立方体 + 四面竖向丝带 + 盒口（开盖时看到的深色内面）
  parts.push(piece(chamferBox(BOX, BODY_H, BOX, 0.028).translate(0, BODY_H / 2, 0), K.kraft, 0));
  parts.push(piece(new THREE.BoxGeometry(RIB, BODY_H - 0.004, BOX + 0.008).translate(0, BODY_H / 2, 0), K.ribbon, 0));
  parts.push(piece(new THREE.BoxGeometry(BOX + 0.008, BODY_H - 0.004, RIB).translate(0, BODY_H / 2, 0), K.ribbon, 0));
  parts.push(piece(new THREE.PlaneGeometry(BOX - 0.05, BOX - 0.05).rotateX(-Math.PI / 2).translate(0, BODY_H + 0.002, 0), K.mouth, 0));
  // 盒盖：略大一圈，十字丝带，顶上大蝴蝶结（两个水滴环，展开宽 0.34、高 0.16）
  const ly = LID_Y0 + LID_H / 2;
  parts.push(piece(chamferBox(LID_W, LID_H, LID_W, 0.024).translate(0, ly, 0), K.lid, 1));
  parts.push(piece(new THREE.BoxGeometry(RIB, LID_H + 0.006, LID_W + 0.008).translate(0, ly, 0), K.ribbon, 1));
  parts.push(piece(new THREE.BoxGeometry(LID_W + 0.008, LID_H + 0.006, RIB).translate(0, ly, 0), K.ribbon, 1));
  for (const s of [1, -1]) {
    const g = loopGeo(0.175, 0.13, 0.06, 8, 5).rotateZ(d2r(34));
    if (s < 0) g.rotateY(Math.PI);
    g.rotateY(d2r(s * 10)).translate(0, LID_TOP + 0.03, 0);
    parts.push(piece(g, K.ribbon, 1));
  }
  // 两根短的丝带尾，从结下垂到盖面
  for (const s of [1, -1]) {
    const g = new THREE.BoxGeometry(0.04, 0.012, 0.11).rotateY(d2r(s * 28)).translate(s * 0.03, LID_TOP + 0.004, 0.06);
    parts.push(piece(g, K.ribbon, 1));
  }
  parts.push(piece(new THREE.SphereGeometry(0.042, 6, 4).scale(1, 0.9, 0.85).translate(0, LID_TOP + 0.035, 0), K.knot, 1));
  return mergeParts(parts);
}

// —— 七种蹦出物。局部坐标：底在 y=0（= 盒口里的座位），正面 +z ——
const oct = (r) => new THREE.OctahedronGeometry(r, 0);
const KINDS = {
  snowman() {          // 两个雪球、黑点眼、朱红小锥鼻、头顶一小撮雪
    const p = [];
    p.push(piece(new THREE.SphereGeometry(0.12, 12, 8).scale(1, 0.94, 1).translate(0, 0.105, 0), K.snow, 0));
    p.push(piece(new THREE.SphereGeometry(0.082, 12, 8).translate(0, 0.275, 0), K.snow, 1));
    for (const s of [-1, 1]) p.push(piece(new THREE.SphereGeometry(0.014, 5, 3).translate(s * 0.032, 0.292, 0.074), K.ink, 1));
    p.push(piece(new THREE.ConeGeometry(0.017, 0.07, 5).rotateX(Math.PI / 2).translate(0, 0.27, 0.11), K.ribbon, 1));
    p.push(piece(new THREE.SphereGeometry(0.04, 7, 5).scale(1.1, 0.6, 1).translate(0.012, 0.352, -0.005), K.snow, 1));
    for (let i = 0; i < 6; i++) p.push(piece(oct(0.02), K.snow, 2 + i));
    return { geo: mergeParts(p), H: 0.38, nParticles: 6, p0: 2 };
  },
  confetti() {         // 7 片小纸星（金、朱红、薄荷、奶白，0.06 到 0.10），另 5 片喷出后飘落
    const p = [], cols = [PAL.gold, PAL.red, PAL.mint, K.cream];
    for (let i = 0; i < 12; i++) {
      const r = 0.03 + 0.02 * hash01(11, i);
      p.push(piece(starGeo(r, r * 0.46, 0.014), cols[i % 4], i));
    }
    return { geo: mergeParts(p), H: 0.4 };
  },
  sprout() {           // 嫩茎顶两片圆叶，茎上系一个朱红小蝴蝶结
    const p = [];
    p.push(piece(new THREE.CylinderGeometry(0.024, 0.03, 0.3, 6).translate(0, 0.15, 0), K.stem, 0));
    for (const s of [1, -1]) {
      const g = loopGeo(0.075, 0.055, 0.028, 6).rotateZ(d2r(22));
      if (s < 0) g.rotateY(Math.PI);
      p.push(piece(g.translate(0, 0.19, 0.022), K.ribbon, 0));
    }
    p.push(piece(new THREE.SphereGeometry(0.026, 6, 4).translate(0, 0.19, 0.026), K.knot, 0));
    for (const s of [1, -1]) {
      // 圆叶：一端略尖的扁椭球，叶面朝上
      const leaf = loopGeo(0.17, 0.035, 0.13, 8);
      if (s < 0) leaf.rotateY(Math.PI);
      p.push(piece(leaf, K.leaf, s > 0 ? 1 : 2));
    }
    return { geo: mergeParts(p), H: 0.36, leafPivot: [0, 0.295, 0] };
  },
  paperBoat() {        // 折纸船（长 0.34），盒口里一圈水色
    const p = [];
    p.push(piece(new THREE.PlaneGeometry(BOX - 0.05, BOX - 0.05).rotateX(-Math.PI / 2).translate(0, BODY_H - SEAT + 0.006, 0), K.water, 0));
    const hull = new THREE.Shape();
    hull.moveTo(-0.17, 0.09); hull.lineTo(-0.09, 0); hull.lineTo(0.09, 0); hull.lineTo(0.17, 0.09); hull.lineTo(-0.17, 0.09);
    p.push(piece(new THREE.ExtrudeGeometry(hull, { depth: 0.1, bevelEnabled: false }).translate(0, 0.06, -0.05), K.paper, 1));
    const sail = new THREE.Shape();
    sail.moveTo(-0.1, 0); sail.lineTo(0.1, 0); sail.lineTo(0, 0.17); sail.lineTo(-0.1, 0);
    p.push(piece(new THREE.ExtrudeGeometry(sail, { depth: 0.05, bevelEnabled: false }).translate(0, 0.15, -0.025), K.paper, 1));
    for (let i = 0; i < 4; i++) p.push(piece(oct(0.022), K.water, 2 + i));
    return { geo: mergeParts(p), H: 0.32, nParticles: 4, p0: 2 };
  },
  gingerbread() {      // 姜饼人扁片（厚 0.05，高 0.40），奶白糖霜笑脸和两粒扣子
    const p = [], D = 0.05;
    p.push(piece(new THREE.CylinderGeometry(0.075, 0.075, D, 12).rotateX(Math.PI / 2).translate(0, 0.32, 0), K.ginger, 0));
    p.push(piece(chamferBox(0.15, 0.17, D, 0.018).translate(0, 0.17, 0), K.ginger, 0));
    for (const s of [1, -1]) {
      p.push(piece(new THREE.CapsuleGeometry(0.034, 0.08, 1, 6).rotateZ(d2r(s * (90 - 25))).translate(s * 0.1, 0.2, 0), K.ginger, 0));
      p.push(piece(new THREE.CapsuleGeometry(0.038, 0.07, 1, 6).rotateZ(d2r(s * 18)).translate(s * 0.045, 0.06, 0), K.ginger, 0));
    }
    const z = D / 2 + 0.004;
    for (const s of [-1, 1]) p.push(piece(oct(0.012).translate(s * 0.026, 0.335, z), K.icing, 0));
    p.push(piece(new THREE.TorusGeometry(0.03, 0.008, 3, 7, Math.PI).rotateZ(Math.PI).translate(0, 0.308, z), K.icing, 0));
    for (const y of [0.2, 0.14]) p.push(piece(oct(0.014).translate(0, y, z), K.icing, 0));
    for (let i = 0; i < 3; i++) p.push(piece(oct(0.016), K.icing, 1 + i));
    return { geo: mergeParts(p), H: 0.4, nParticles: 3, p0: 1 };
  },
  balloon() {          // 朱红气球（直径 0.24，略长），一粒高光，细线拴在盒里
    const p = [];
    // 线要细而弯（直而粗的白杆会读成棒棒糖，和星星撞形）
    const curve = new THREE.CatmullRomCurve3([[0, 0, 0], [0.025, 0.1, 0], [-0.02, 0.2, 0], [0, 0.305, 0]].map((v) => new THREE.Vector3(...v)));
    p.push(piece(new THREE.TubeGeometry(curve, 8, 0.009, 4), T3('#D8CDB8', '#B9A27A', '#7E6A50'), 0));
    p.push(piece(new THREE.SphereGeometry(0.12, 12, 9).scale(0.95, 1.2, 0.95).translate(0, 0.45, 0), K.ribbon, 1));
    p.push(piece(new THREE.ConeGeometry(0.028, 0.035, 6).rotateX(Math.PI).translate(0, 0.318, 0), K.ribbon, 1));
    p.push(piece(new THREE.SphereGeometry(0.026, 6, 4).scale(1, 1.4, 0.6).rotateZ(d2r(25)).translate(-0.05, 0.5, 0.098), K.hi, 1));
    return { geo: mergeParts(p), H: 0.56, pivot: [0, 0.0, 0] };
  },
  clayBird() {         // 陶哨小鸟：一眼是只小鸟（圆头、黄喙、头顶一撮、两片小翅、扇形尾），哨的身份靠背上两个小圆孔和陶色
    const p = [];
    // 头朝 +x，再转 −55 度让脸朝镜头
    const yaw = d2r(-55);
    const add = (g, tone, part = 0) => p.push(piece(g.rotateY(yaw).translate(0, 0.05, 0), tone, part));
    const beak = T3('#FFD98A', '#F5B84B', '#B9772F');
    add(new THREE.SphereGeometry(0.5, 12, 8).scale(0.24, 0.2, 0.22).translate(-0.015, 0.1, 0), K.clay);          // 身
    add(new THREE.SphereGeometry(0.095, 10, 7).translate(0.05, 0.215, 0), K.clay);                                // 头
    add(new THREE.ConeGeometry(0.034, 0.08, 5).rotateZ(-Math.PI / 2).translate(0.168, 0.205, 0), beak);          // 喙
    add(new THREE.ConeGeometry(0.02, 0.06, 4).rotateZ(d2r(20)).translate(0.035, 0.325, 0), K.clay);              // 头顶一撮
    add(new THREE.SphereGeometry(0.5, 8, 5).scale(0.1, 0.1, 0.16).translate(0.04, 0.085, 0), K.cream);           // 奶白肚皮
    for (const dz of [-0.06, 0, 0.06]) add(new THREE.BoxGeometry(0.13, 0.02, 0.055).translate(-0.065, 0, 0).rotateY(dz * 4).rotateZ(d2r(-32)).translate(-0.1, 0.12, dz * 0.45), dz ? K.clay : K.cream);   // 扇形尾（扁片，不是管子）
    for (const z of [-1, 1]) {
      add(new THREE.SphereGeometry(0.5, 8, 5).scale(0.15, 0.085, 0.035).rotateZ(d2r(-18)).translate(-0.03, 0.115, z * 0.112), T3('#C9743F', '#A85C30', '#7A3F22'));   // 翅
      add(new THREE.SphereGeometry(0.018, 6, 4).translate(0.112, 0.235, z * 0.058), K.ink);
      add(new THREE.SphereGeometry(0.02, 5, 3).scale(0.4, 0.7, 1).rotateY(z * d2r(-38)).translate(0.115, 0.188, z * 0.07), T3('#F9C8B8', '#F0A898', '#C07A78'));
    }
    for (const x of [-0.03, -0.085]) add(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 6).translate(x, 0.198 - (x + 0.03) * -0.25, 0), K.hole);
    for (let i = 0; i < 4; i++) p.push(piece(oct(0.018), K.clay, 1 + i));
    for (let i = 0; i < 3; i++) p.push(piece(new THREE.TorusGeometry(0.03, 0.009, 3, 8).rotateX(Math.PI / 2), K.cream, 5 + i));
    return { geo: mergeParts(p), H: 0.33, nParticles: 4, p0: 1, hole: [-0.03 * Math.cos(yaw), 0.27, 0.03 * Math.sin(yaw)] };
  },
};
const POP_KINDS = Object.keys(KINDS);
const N_POP_PARTS = 12;
const _cache = {};
function kindDef(k) { return _cache[k] || (_cache[k] = KINDS[k]()); }
let _boxGeo = null;

// 粒子：一次喷发的轨迹（只依赖 seed 与编号）
function particle(M, i, seed, τ, opts = {}) {
  const dur = opts.dur ?? 0.7;
  if (τ < 0 || τ > dur) { M.makeScale(0, 0, 0); return; }
  const a = hash01(seed, i * 5) * Math.PI * 2, sp = 0.35 + 0.35 * hash01(seed, i * 5 + 1);
  const vy = (opts.vy ?? 1.2) * (0.8 + 0.4 * hash01(seed, i * 5 + 2));
  const x = Math.sin(a) * sp * τ, z = Math.cos(a) * sp * τ, y = MOUTH[1] + vy * τ - 2.8 * τ * τ;
  const s = 1 - smooth01((τ - dur * 0.6) / (dur * 0.4));
  M.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(τ * 7 + i, τ * 5, 0)), new THREE.Vector3(s, s, s));
}

const GIFT = {
  id: 'gift',
  /**
   * ctx: { quality, scale, seed, beatSeconds? }
   * 额外成员：setTempo(beatSeconds)（半拍延迟与盒盖回合要用拍长，默认 0.375 秒）
   * setState(derived, opts)：derived.states 含 'popped' 且 derived.pop 为七种之一时成为拆过的礼物；
   *   展示页可在 derived 里加 display: 'open'（或 opts.open = true）让它停在开盖状态，看得见蹦出物。
   * trigger(strength, { t?, first? })：被提灯或线触发。first = 第一次发现（开盖多停一拍）
   */
  create(ctx = {}) {
    const seed = ctx.seed ?? 1;
    const lowQ = ctx.quality === 'low';
    if (!_boxGeo) _boxGeo = buildBox();
    const boxMat = partsMaterial(2, {});
    const boxMesh = new THREE.Mesh(_boxGeo, boxMat);
    boxMesh.frustumCulled = false;
    const popMat = partsMaterial(N_POP_PARTS, { floor: 0.12 });
    const popMesh = new THREE.Mesh(kindDef('snowman').geo, popMat);
    popMesh.frustumCulled = false;
    popMesh.visible = false;
    const glow = createGlowSprite(PAL.lampCore.clone(), 0.5, 0.8);
    glow.visible = false;
    const inner = new THREE.Group();
    inner.add(boxMesh, popMesh, glow);
    const group = new THREE.Group(); group.name = 'gift';
    group.add(inner);
    group.scale.setScalar(ctx.scale ?? 1);

    const BM = boxMat.uniforms.uParts.value, PM = popMat.uniforms.uParts.value;
    let beat = ctx.beatSeconds ?? 0.375, lastT = 0;
    let popped = false, kind = null, display = false;
    let show = null;        // { t0, first, kind }
    let bump = null;        // { t0, strength } 没拆开的礼物被灯扫到
    let deflate = -99, deflateLid = 0;   // 拆掉邻居、退回合盖（从当时的开盖角度合上）
    let flashT = -99;
    const footprint = { r: 0.28, h: 0.62 };
    const tmp = new THREE.Matrix4(), base = new THREE.Matrix4();

    function lidTimeline(τ, first) {
      // 返回 { lid: 盖子翻开角度（弧度）, pop: 蹦出物进度 0..1（0 = 藏在盒里）, τo: 开盖后的秒数, done }
      const open = beat * 0.5;
      const τo = τ - open;
      const hold = 0.35 + (first ? beat : 0);
      const tClose = 0.4 + 0.55 + hold;       // 弹出 0.4 + 晃稳 0.55 + 停留
      let lid = 0, pop = 0;
      if (τo >= 0) {
        lid = d2r(110) * (τo < 0.14 ? easeOut(τo / 0.14) : 1 + 0.06 * ring((τo - 0.14) / 0.4, 1));
        pop = 1;
        if (τo > tClose) {
          const kc = (τo - tClose) / 0.55;
          lid = d2r(110) * (1 - smooth01(kc));
          pop = 1 - smooth01(kc / 0.62);
          if (kc > 1) lid = -d2r(3) * hump((kc - 1) / 0.25);   // 合上时「咔哒」一下
        }
      }
      return { lid, pop, τo, done: τo > tClose + 0.8 };
    }

    function poseBox(t) {
      let sx = 1, sy = 1, hop = 0, lid = 0, lidLift = 0, flash = 0;
      // 待机：每 3 到 5 秒自己轻轻跳一下 0.04，盒盖错开一条缝又合上
      const slot = 4, s = Math.floor(t / slot);
      for (const k of [s, s - 1]) {
        const te = k * slot + hash01(seed, k) * 1.0;
        const τ = t - te;
        if (τ >= 0 && τ < 0.5) {
          hop = Math.max(hop, 0.04 * hump(τ / 0.26));
          lid = Math.max(lid, d2r(7) * hump((τ - 0.08) / 0.3));
          lidLift = Math.max(lidLift, 0.015 * hump((τ - 0.05) / 0.28));
        }
      }
      // 没拆开时被灯扫到：通用压扁拉长 + 整体跳起 0.12，盒盖比盒身晚落 60 毫秒
      if (bump && t >= bump.t0) {
        const τ = t - bump.t0, a = bump.strength;
        if (τ < 0.5) {
          const sq = τ < 0.09 ? lerp(-0.18, 0.18, easeOut(τ / 0.09)) : 0.18 * ring((τ - 0.09) / 0.31, 1);
          sy *= 1 + sq * a; sx *= 1 - sq * 0.45 * a;
          hop = Math.max(hop, 0.12 * a * hump((τ - 0.05) / 0.32));
          lidLift = Math.max(lidLift, 0.12 * a * (hump((τ - 0.05) / 0.38) - hump((τ - 0.05) / 0.32)) + 0.01 * hump((τ - 0.05) / 0.38));
        }
      }
      // 拆掉邻居：一小口泄气
      const kd = t - deflate;
      if (kd >= 0 && kd < 0.3) lid = Math.max(lid, deflateLid * (1 - smooth01(kd / 0.28)));
      if (kd >= 0 && kd < 0.5) { const q = 0.12 * hump(kd / 0.25) - 0.04 * hump((kd - 0.25) / 0.25); sy -= q; sx += q * 0.4; }
      // 拆礼物的表演：正拍闷跳（只压扁不拉长）+ 漏光，半拍后弹开
      let pop = display ? 1 : 0, τo = display ? 9 : -1, leak = 0;
      if (show && t >= show.t0) {
        const τ = t - show.t0;
        const q = 0.12 * hump(τ / 0.16);
        sy -= q; sx += q * 0.45;
        leak = τ < 0.12 ? hump(τ / 0.12) : 0;
        const tl = lidTimeline(τ, show.first);
        if (!tl.done || display) { lid = Math.max(lid, display ? d2r(110) : tl.lid); pop = display ? 1 : tl.pop; τo = tl.τo; }
      } else if (display) lid = d2r(110);
      flash = Math.max(0, 1 - (t - flashT) / 0.5) * (t >= flashT ? 1 : 0);
      return { sx, sy, hop, lid, lidLift, pop, τo, leak, flash };
    }

    function posePop(t, st) {
      const k = kind;
      const def = kindDef(k);
      if (popMesh.geometry !== def.geo) popMesh.geometry = def.geo;
      popMesh.visible = st.pop > 0.001 || (show && st.τo >= 0 && st.τo < 1.4);
      const τo = st.τo, first = show?.first && !display;
      // 弹出：从盒里弹到 1.3 倍高再落回盒口（0.4 秒），晃两下坐稳
      let lift = 0, wob = 0, scl = 1;
      if (!display && τo >= 0) {
        const kr = τo / 0.4;
        lift = kr < 1 ? lerp(-0.22, 0, kr) + def.H * 0.3 * Math.sin(Math.PI * clamp01(kr)) * 1.25 : 0;
        scl = 0.55 + 0.45 * easeOut(kr * 1.4);
        wob = d2r(10) * ring((τo - 0.4) / 0.55, 2);
      }
      const hide = 1 - st.pop;
      lift -= 0.26 * hide; scl *= 1 - 0.45 * hide;
      if (st.pop <= 0.001) scl = 0;
      // base = 跳起 · 座位 · 晃（绕底） · 缩放
      base.makeTranslation(0, st.hop + SEAT + lift, 0)
        .multiply(tmp.makeRotationZ(wob))
        .multiply(new THREE.Matrix4().makeScale(scl, scl, scl));
      const ps = seed * 7 + (show ? Math.round(show.t0 * 10) : 0);
      const settle = display ? 9 : τo - 0.4;          // 落稳之后的秒数
      for (let i = 0; i < N_POP_PARTS; i++) PM[i].copy(base);
      const burst = (n, p0, opts) => {
        for (let i = 0; i < n; i++) {
          if (lowQ && i % 2) { PM[p0 + i].makeScale(0, 0, 0); continue; }
          particle(PM[p0 + i], i, ps, display ? -1 : τo, opts);
          PM[p0 + i].premultiply(tmp.makeTranslation(0, st.hop, 0));
        }
      };
      switch (k) {
        case 'snowman': {
          const nod = d2r(16) * hump(settle / 0.35);
          PM[1].multiply(pivotMatrix(tmp, [0, 0.2, 0], [nod, 0, 0]));
          burst(6, 2, { vy: 1.3 });
          break;
        }
        case 'confetti': {
          const spin = t * 0.5;
          for (let i = 0; i < 12; i++) {
            const stay = i < 7;
            // 松散球面上的落位
            const fy = 1 - (2 * (i % 7) + 1) / 7, fr = Math.sqrt(1 - fy * fy), fa = i * 2.4 + spin;
            const rest = [Math.cos(fa) * fr * 0.13, 0.2 + fy * 0.1, Math.sin(fa) * fr * 0.13];
            const rot = new THREE.Euler(0.4 * Math.sin(t * 0.7 + i), fa + t * 0.6, 0.3 * i);
            const m = PM[i];
            if (stay) {
              let pos = rest;
              if (first && τo >= 0 && τo < 1.0) {   // 第一次：先喷到 0.8 高再聚拢
                const up = [rest[0] * 2.4, 0.55 + 0.25 * hash01(seed, i), rest[2] * 2.4];
                const k1 = τo / 0.45, k2 = (τo - 0.45) / 0.55;
                pos = k1 < 1 ? up.map((v, j) => lerp(j === 1 ? 0 : 0, v, easeOut(k1))) : up.map((v, j) => lerp(v, rest[j], smooth01(k2)));
                m.makeTranslation(0, st.hop + SEAT, 0);
              } else m.copy(base);
              m.multiply(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(rot), new THREE.Vector3(1, 1, 1)));
            } else {
              // 5 片：第一次是大片喷出后飘落；之后每次是 5 片小的
              const j = i - 7, sm = first ? 1 : 0.6;
              const τ = display ? -1 : τo;
              if (τ < 0 || τ > 1.5 || (lowQ && j % 2)) { m.makeScale(0, 0, 0); continue; }
              const a = hash01(seed, 40 + j) * Math.PI * 2, r = 0.18 + 0.25 * hash01(seed, 50 + j);
              const yPeak = first ? 0.8 : 0.6;
              const y = τ < 0.4 ? yPeak * easeOut(τ / 0.4) : yPeak - (yPeak + 0.1) * easeIn01((τ - 0.4) / 1.1);
              const xz = r * easeOut(τ / 0.6) + 0.05 * Math.sin(τ * 6 + j);
              const s = sm * (1 - smooth01((τ - 1.15) / 0.35));
              m.compose(new THREE.Vector3(Math.cos(a) * xz, st.hop + SEAT + 0.1 + y, Math.sin(a) * xz),
                new THREE.Quaternion().setFromEuler(new THREE.Euler(τ * 4 + j, τ * 3, 0)), new THREE.Vector3(s, s, s));
            }
          }
          break;
        }
        case 'sprout': {
          // 第一次：两片叶先合着、到顶才张开；之后每次：叶子拍一下手
          let fold = 0;
          if (!display && τo >= 0) fold = first ? 1 - smooth01((τo - 0.18) / 0.18) : hump((settle - 0.02) / 0.3) * 0.8;
          const piv = def.leafPivot;
          for (const [pi, s] of [[1, 1], [2, -1]]) {
            const ang = s * (d2r(18) + d2r(62) * fold) + s * d2r(4) * Math.sin(t * 1.3 + s);
            PM[pi].multiply(pivotMatrix(tmp, [0, 0, 0], [0, 0, ang], 1, piv));
          }
          break;
        }
        case 'paperBoat': {
          const rock = display ? d2r(3) * Math.sin(t * 1.4) : d2r(12) * ring(settle / 0.8, 1.5) + d2r(3) * Math.sin(t * 1.4);
          PM[1].multiply(pivotMatrix(tmp, [0, 0.07, 0], [0, 0, rock]));
          PM[0].copy(new THREE.Matrix4().makeTranslation(0, st.hop + SEAT, 0)).multiply(new THREE.Matrix4().makeScale(st.pop > 0.001 ? 1 : 0, 1, st.pop > 0.001 ? 1 : 0));
          burst(4, 2, { vy: 1.1 });
          break;
        }
        case 'gingerbread': {
          const tilt = display ? d2r(4) * Math.sin(t * 0.9) : d2r(15) * hump(settle / 0.5);
          PM[0].multiply(pivotMatrix(tmp, [0, 0.0, 0], [0, 0, tilt]));
          burst(3, 1, { vy: 1.0 });
          break;
        }
        case 'balloon': {
          // 「啵」地鼓起来（20% → 110% → 100%），斜向背风侧 20 度飘一拍，被线拽回
          let inflate = 1, lean = d2r(3) * Math.sin(t * 1.1);
          if (!display && τo >= 0) {
            const ki = τo / 0.35;
            inflate = ki < 1 ? lerp(0.2, 1.1, easeOut(ki)) : 1 + 0.1 * ring((τo - 0.35) / 0.3, 1);
            lean += d2r(20) * hump((τo - 0.3) / (beat * 2));
          }
          const bm = pivotMatrix(new THREE.Matrix4(), [0, 0.31, 0], [0, 0, -lean], inflate, [Math.sin(lean) * 0.31, Math.cos(lean) * 0.31, 0]);
          PM[1].multiply(bm);
          PM[0].multiply(pivotMatrix(tmp, [0, 0, 0], [0, 0, -lean]));
          break;
        }
        case 'clayBird': {
          // 落稳后仰头「吹」一声：身体前后一挺，背上小孔吐出 3 个小圆圈，依次变大上升 0.3
          const kb = settle - 0.1;
          const blow = display ? 0 : d2r(-14) * hump(kb / 0.25) + d2r(8) * hump((kb - 0.25) / 0.25);
          PM[0].multiply(pivotMatrix(tmp, [0, 0, 0], [0, 0, blow]));
          burst(4, 1, { vy: 1.0 });
          for (let r = 0; r < 3; r++) {
            const kr = display ? -1 : (kb - 0.2 - r * 0.16) / 0.7;
            if (kr < 0 || kr > 1) { PM[5 + r].makeScale(0, 0, 0); continue; }
            const s = (0.5 + 1.2 * kr) * (1 - smooth01((kr - 0.7) / 0.3));
            PM[5 + r].copy(base).multiply(new THREE.Matrix4().compose(
              new THREE.Vector3(def.hole[0] + 0.03 * kr, def.hole[1] + 0.3 * easeOut(kr), def.hole[2]),
              new THREE.Quaternion(), new THREE.Vector3(s, s, s)));
          }
          break;
        }
      }
      popMat.uniforms.uFlash.value = st.flash * 0.6;
    }
    const easeIn01 = (x) => { const q = clamp01(x); return q * q; };

    function apply(t) {
      const st = poseBox(t);
      // 盒身绕底压扁；盒盖跟着压扁后的上沿走，自己绕后沿合页翻开
      base.makeTranslation(0, st.hop, 0).multiply(tmp.makeScale(st.sx, st.sy, st.sx));
      BM[0].copy(base);
      const at = [HINGE[0], st.hop + HINGE[1] * st.sy + st.lidLift, HINGE[2] * st.sx];
      pivotMatrix(BM[1], HINGE, [-st.lid, 0, 0], [st.sx, 1, st.sx], at);
      boxMat.uniforms.uFlash.value = st.flash * 0.6;
      if (popped && kind) posePop(t, st); else popMesh.visible = false;
      // 贴片：正拍时盖缝漏光；否则姜饼开盖时冒热气
      glow.visible = false;
      if (st.leak > 0.01) {
        glow.visible = true;
        glow.material.color.copy(PAL.lampCore);
        glow.material.opacity = 0.9 * st.leak;
        glow.position.set(0, st.hop + LID_Y0 * st.sy, BOX / 2 + 0.03);
        glow.scale.set(0.62, 0.14, 1);
      } else if (popped && kind === 'gingerbread' && st.pop > 0.6) {
        glow.visible = true;
        glow.material.color.set('#FFFFFF');
        const ph = (t * 0.5) % 1;
        glow.material.opacity = 0.22 * hump(ph);
        glow.position.set(0.02, st.hop + SEAT + 0.48 + 0.15 * ph, 0);
        glow.scale.set(0.2 + 0.1 * ph, 0.32 + 0.1 * ph, 1);
      }
      const open = st.pop > 0.5;
      footprint.h = open ? 0.95 : 0.62;
    }

    const api = {
      group,
      footprint,
      setTempo(beatSeconds) { beat = beatSeconds; },
      setState(derived = {}, opts = {}) {
        const st = derived.states || [];
        const isPop = (st.includes('popped') || !!derived.pop) && POP_KINDS.includes(derived.pop);
        const k = isPop ? derived.pop : null;
        const disp = isPop && (derived.display === 'open' || !!opts.open);
        const same = isPop === popped && k === kind && disp === display;
        if (!opts.animate) {            // 直接到位：没演完的表演也收掉
          popped = isPop; kind = k; display = disp;
          show = bump = null; deflate = flashT = -99;
          return;
        }
        if (same) return;               // 幂等
        const t0 = lastT + (opts.delay ?? 0);
        const wasPop = popped;
        if (wasPop && !isPop) { deflate = t0; deflateLid = poseBox(lastT).lid; show = null; }
        popped = isPop; kind = k; display = disp;
        if (isPop) { show = { t0, first: true }; flashT = t0; }
      },
      trigger(strength = 1, opts = {}) {
        const t = opts.t ?? lastT;
        flashT = t;
        if (!popped) { bump = { t0: t, strength }; return; }
        // 盖子还开着时又被触发（线、回声）：不重新合盖闷跳，直接再弹一次
        const isOpen = show && poseBox(t).lid > 1;
        show = { t0: isOpen ? t - beat * 0.5 - 0.14 : t, first: !!opts.first };
      },
      update(dt, t) {
        if (t < lastT - 0.001) {        // 时间倒退：丢掉还没发生的动作
          if (show && show.t0 > t) show = null;
          if (bump && bump.t0 > t) bump = null;
          if (deflate > t) deflate = -99;
          if (flashT > t) flashT = -99;
        }
        lastT = t; apply(t);
      },
      dispose() { boxMat.dispose(); popMat.dispose(); glow.material.dispose(); },
    };
    apply(0);
    return api;
  },
};
export default GIFT;

/** 展示页逐个排开的状态：基础 + 七种蹦出物（停在开盖状态） */
export const states = [
  { name: '基础', derived: { states: [], pop: null } },
  ...POP_KINDS.map((k) => ({ name: k, derived: { states: ['popped'], pop: k, display: 'open' } })),
];

/** 展示：在灯下摆一排（基础 + 七种开盖），接到 world.update 上（只供截图页用） */
export function demo(world, opts = {}) {
  const list = [];
  const n = states.length;
  const c = opts.center || [-3.4, 2.0];
  for (let i = 0; i < n; i++) {
    const g = GIFT.create({ quality: world.quality, seed: 3 + i });
    g.setState(states[i].derived, { animate: false });
    const x = c[0] + (i - (n - 1) / 2) * 0.62, z = c[1] + (i % 2 ? -0.25 : 0.25);
    g.group.position.set(x, 0, z);
    world.scene.add(g.group);
    list.push(g);
  }
  const up = world.update;
  world.update = (dt, t) => { up(dt, t); for (const g of list) g.update(dt, t ?? 0); };
  return { gifts: list };
}
