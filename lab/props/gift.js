// 礼物盒（第六轮 M2 · D1）：倒角方盒 + 盖 + 十字丝带 + 蝴蝶结（两耳一结两尾）+ 盖顶四块积雪 + 蹦出物挂点
// 一个网格、一个材质 = 1 次绘制调用（拆开后蹦出物另 +1，见 popout.js）
// 部件（立件规范 §4）：
//   lid    盖、盖上丝带、蝴蝶结、盖顶雪 —— 铰链件（kind 3），支点 = 盖底后沿；由 uniform uHinge 驱动（虚拟件，parts.lid = null）
//   ribbon 盒身丝带（静止，跟盒身走）——虚拟件，parts.ribbon = null；颜色随配色
//   slot   蹦出物挂点（Object3D，盒子旁边的地面上），蹦出物网格已预建好挂在上面，appear 0 → 1 才显示
// 配色：palette = (step + band) % 3，由 G 传；0 酒红 + 金带、1 奶白 + 红带、2 墨绿 + 金带（art.md §3）。只换色阶行，不加颜色常量。
// 状态只改参数：open（盖子掀开）、content（蹦出物种类，换画范围）、appear（蹦出物从盒口抛到旁边）。不换材质、不换几何。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { PropKit, propMaterial, propDepthMaterial, sweep, lumpSphere, TRS, ROW, groundAO } from './kit.js';
import { buildPopout } from './popout.js';

// 尺寸（岛直径 14）：总高 ≈ 0.95（6.8%），盒宽 0.66（4.7%），盖宽 0.72（5.1%），蝴蝶结宽 0.62
export const GIFT = { W: 0.66, H: 0.6, LW: 0.72, LH: 0.14, RW: 0.13 };
const LID_Y0 = GIFT.H - 0.03;                       // 盖底（盖压住盒口 3 cm）
const LID_TOP = LID_Y0 + GIFT.LH;
const HINGE = [0, LID_Y0, -GIFT.LW / 2];            // 盖底后沿
const OPEN_ANGLE = 2.2;                             // 全开 ≈ 126°：盖子往后仰、里衬朝前上方（≈ 112° 时盖子竖在后面像椅背）
const SLOT = [0.74, 0, 0.26];                       // 蹦出物站的位置（盒子右前方地面）

// 三款配色：盒身行 / 偏移 / 高光，丝带行 / 偏移 / 高光
const PALETTES = [
  { box: [ROW.FABRIC, -0.14, 0.18], rib: [ROW.BRASS, 0.08, 0.75] },   // 酒红 + 金带
  { box: [ROW.WHITE, -0.02, 0.12], rib: [ROW.RED, 0.02, 0.45], look: { mottle: 0.025, bands: 0.45, temper: [ROW.PATH, ROW.CLIFF, 0.15, 0.08] } },   // 奶白 + 红带（白面斑驳和冷偏都收小，不然像脏雪）
  { box: [ROW.PINE, 0.1, 0.15], rib: [ROW.BRASS, 0.08, 0.75] },       // 墨绿 + 金带
];

const _geo = new Map();
function giftGeometry(palette, low) {
  const k = palette + (low ? 'L' : 'H');
  if (_geo.has(k)) return _geo.get(k);
  const P = PALETTES[palette];
  const { W, H, LW, LH, RW } = GIFT;
  const kit = new PropKit();
  const seg = low ? 1 : 2;
  const BOX = { row: P.box[0], ofs: P.box[1], gloss: P.box[2] };
  const RIB = { row: P.rib[0], ofs: P.rib[1], gloss: P.rib[2] };
  const LID = { kind: 3, pivot: HINGE };
  const boxAO = (p) => groundAO(0.16, 0.16)(p) + (p.y > H - 0.09 ? -0.1 * Math.min(1, (p.y - (H - 0.09)) / 0.06) : 0);   // 贴地 + 盖檐下的暗缝
  const rbox = (w, h, d, r, s = seg) => new RoundedBoxGeometry(w, h, d, s, r);

  // —— 盒身 + 盒身丝带（十字两条，各绕盒身一圈）——
  kit.add(rbox(W, H, W, 0.05), { ...BOX, ao: boxAO }, TRS(0, H / 2, 0));
  kit.add(rbox(RW, H - 0.012, W + 0.024, 0.03, 1), { ...RIB, ao: boxAO }, TRS(0, H / 2, 0));
  kit.add(rbox(W + 0.026, H - 0.014, RW, 0.03, 1), { ...RIB, ao: boxAO }, TRS(0, H / 2, 0));
  // 盒口内侧：一块深色的「里面」，盖着时藏在盖子里，掀开就看得见空腔
  {
    const q = new THREE.PlaneGeometry(W - 0.07, W - 0.07).rotateX(-Math.PI / 2);
    kit.add(q, { row: ROW.IRON, ofs: -0.12 }, TRS(0, H + 0.002, 0));
  }

  // —— 盖（铰链件）+ 盖上丝带 ——
  const lidC = LID_Y0 + LH / 2;
  const lidSnow = (p) => (p.y > LID_TOP - 0.01 ? 0.45 : 0);
  kit.add(rbox(LW, LH, LW, 0.04), { ...BOX, ...LID, ofs: P.box[1] + 0.03, snow: lidSnow, ao: (p) => (p.y < LID_Y0 + 0.03 ? -0.08 : 0) }, TRS(0, lidC, 0));
  // 盖上丝带只包顶面和四个侧面（底面在盖子里，掀开时看到的是里衬，不是丝带十字）
  const rb0 = LID_Y0 + 0.012, rh1 = LID_TOP + 0.007 - rb0, rh2 = LID_TOP + 0.009 - rb0;
  kit.add(rbox(RW, rh1, LW + 0.022, 0.025, 1), { ...RIB, ...LID, snow: lidSnow }, TRS(0, rb0 + rh1 / 2, 0));
  kit.add(rbox(LW + 0.024, rh2, RW, 0.025, 1), { ...RIB, ...LID, snow: lidSnow }, TRS(0, rb0 + rh2 / 2, 0));
  // 盖子里衬：米白纸（盖着时藏在盒口里）——掀开后朝前上方，一眼读出「盒子开了」
  kit.add(new THREE.PlaneGeometry(LW - 0.06, LW - 0.06).rotateX(Math.PI / 2), { row: ROW.DRY, ofs: 0.02, ...LID }, TRS(0, LID_Y0 - 0.002, 0));

  // —— 蝴蝶结：两耳（扁带扫掠成水滴环，耳朵往外上翘）+ 结 + 两条尾巴贴着盖顶垂过盖沿 ——
  const top = LID_TOP + 0.012;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const segs = low ? 12 : 26, radial = low ? 5 : 8;
  for (const sx of [-1, 1]) {
    const loop = new THREE.CatmullRomCurve3([
      // 耳朵放大到 24 像素剪影里看得出两个凸起（规范 §7：主识别形 ≥ 4 像素）
      V(0, 0.02, 0), V(sx * 0.09, 0.13, 0.04), V(sx * 0.22, 0.225, 0.035), V(sx * 0.305, 0.17, 0.0),
      V(sx * 0.285, 0.07, -0.035), V(sx * 0.13, 0.035, -0.035), V(0, 0.02, 0),
    ].map((v) => v.add(V(0, top, 0))));
    // 带宽沿环面法线（≈ z），厚度在环面内
    kit.add(sweep(loop, { segs, radial, rw: 0.009, rh: (t) => 0.06 - 0.014 * Math.sin(t * Math.PI), up: V(0.15 * sx, 0.25, 1).normalize(), caps: false }), { ...RIB, ...LID, snow: (p) => (p.y > top + 0.19 ? 0.35 : 0) });
  }
  kit.add(lumpSphere(1, { detail: low ? 1 : 2, amp: 0.1, seed: 11 }), { ...RIB, ...LID, ofs: RIB.ofs - 0.02 }, TRS(0, top + 0.04, 0.0, 0.2, 0, 0, 0.072, 0.06, 0.075));
  for (const [sx, sz, len] of [[1, 1, 1], [-1, 0.8, 0.85]]) {
    const tail = new THREE.CatmullRomCurve3([
      V(sx * 0.02, top + 0.02, 0.03), V(sx * 0.09, top + 0.004, 0.12 * sz), V(sx * 0.15, top - 0.002, 0.24 * sz * len),
      V(sx * 0.19, top - 0.03, LW / 2 + 0.01), V(sx * 0.2, top - 0.09, LW / 2 + 0.018),
    ]);
    kit.add(sweep(tail, { segs: low ? 8 : 16, radial: low ? 4 : 6, rw: (t) => 0.042 + 0.008 * t, rh: 0.006, up: V(0, 1, 0), twist: (t) => 0.25 * Math.sin(t * 4) }), { ...RIB, ...LID });
  }

  // —— 盖顶积雪：丝带隔开的四块，压扁的手捏雪团（有厚度，全景里读出冬天）——
  for (const [qx, qz, k] of [[1, 1, 0], [-1, 1, 1], [1, -1, 2], [-1, -1, 3]]) {
    const s = 0.13 + 0.02 * ((k * 7) % 3) / 2;
    const g = lumpSphere(1, { detail: low ? 1 : 2, amp: 0.22, freq: 2.2, seed: 20 + k, flatBottom: -0.1 });
    kit.add(g, { row: ROW.SNOW, ofs: 0.06, ...LID }, TRS(qx * 0.19, LID_TOP + 0.004, qz * 0.19, 0, k * 1.3, 0, s, 0.045, s * 0.92));
  }

  const geo = kit.merge();
  _geo.set(k, geo);
  return geo;
}

/**
 * @param {{ seed?:number, low?:boolean, palette?:number, glowTex?:THREE.Texture }} [opts]
 * palette = (step + band) % 3（G 传）；glowTex 不用（礼物盒不发光）
 */
export function buildGift({ seed = 1, low = false, palette = 0 } = {}) {
  void seed;
  const pal = ((palette % 3) + 3) % 3;
  const mat = propMaterial('m2', {
    instance: true, term: 0.8, floor: 0.08, gain: 1.45, mottle: 0.05, bands: 0.55, bandLv: [0.16, 0.38, 0.62], bandAt: [0.27, 0.47],
    // 立件规范 §5.1「礼物盒（布/漆木）」：jit .25、stroke .05、temper [PATH, CLIFF, .25, .35]、盒棱 dry .3；tile ≈ 盒宽 × 2
    brush: { tile: 1.3, ang: 0.2, jit: 0.25, stroke: 0.05, dry: 0.3, dryLift: 0.22, tintMot: 0, temper: [ROW.PATH, ROW.CLIFF, 0.2, 0.22] },
  });
  const mesh = new THREE.Mesh(giftGeometry(pal, low), mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.customDepthMaterial = propDepthMaterial(mat);
  mesh.name = 'gift';

  const g = new THREE.Group();
  g.add(mesh);
  const slot = new THREE.Object3D();
  slot.name = 'slot';
  slot.position.set(...SLOT);
  g.add(slot);
  const pop = buildPopout('boat', { low });
  slot.add(pop);
  // 抛出点：盒口中心（slot 坐标系）
  const from = [-SLOT[0], GIFT.H - 0.04, -SLOT[2]];

  const U = mat.userData.U;
  const LK = PALETTES[pal].look;
  if (LK) { U.uMottle.value = LK.mottle; U.uBands.value = LK.bands; U.uBrushTemper.value.set(...LK.temper); }
  const state = { open: 0, content: null, appear: 0 };
  let lift = 0;   // 过线小动作叠加的盖角（不进 state）
  const sync = () => { U.uHinge.value = -(state.open * OPEN_ANGLE + lift); };
  function applyState(partial = {}) {
    Object.assign(state, partial);
    state.open = THREE.MathUtils.clamp(state.open, 0, 1);
    state.appear = THREE.MathUtils.clamp(state.appear, 0, 1);
    sync();
    pop.userData.applyState({ content: state.content || 'boat', appear: state.content ? state.appear : 0, from });
  }
  const easeOut = (t) => 1 - (1 - t) * (1 - t);
  const backOut = (t) => { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
  const actions = {
    /** 过线（≤ 0.6 秒，u 0 → 1，u = 1 复原）：没拆时盖子掀一指再落下（落地前小弹一下）；拆开了则盖子轻颤、蹦出物小跳 */
    cross(u) {
      u = THREE.MathUtils.clamp(u, 0, 1);
      if (state.open < 0.5) lift = 0.24 * Math.sin(Math.PI * Math.min(1, u / 0.7)) + (u > 0.7 ? 0.05 * Math.sin(Math.PI * (u - 0.7) / 0.3) : 0);
      else lift = -0.12 * Math.sin(Math.PI * 2 * u) * (1 - u);
      if (u >= 1) lift = 0;
      sync();
      pop.userData.hop(state.open >= 0.5 && state.content ? Math.sin(Math.PI * u) : 0);
    },
    /** 拆开（C2 首次过线时演，u 0 → 1，建议 0.9–1.2 秒）：盖子后沿掀开带回弹 → 蹦出物从盒口抛到旁边 */
    unwrap(u, content) {
      u = THREE.MathUtils.clamp(u, 0, 1);
      applyState({ content: content ?? state.content ?? 'confetti', open: Math.min(1.04, backOut(Math.min(1, u / 0.45))), appear: easeOut(THREE.MathUtils.clamp((u - 0.3) / 0.7, 0, 1)) });
    },
    /** 换装（邻居变了，TIMING.giftSwap = 0.3 秒，u 0 → 1）：蹦出物缩回、盖子合上一半 → 换内容 → 再开、再蹦出 */
    redress(u, to) {
      u = THREE.MathUtils.clamp(u, 0, 1);
      const h = u < 0.5 ? 1 - u / 0.5 : (u - 0.5) / 0.5;    // 1 → 0 → 1
      applyState({ content: u < 0.5 ? state.content : to, open: 0.3 + 0.7 * h, appear: h });
    },
  };
  applyState();

  g.userData.type = 'gift';
  g.userData.palette = pal;
  g.userData.height = LID_TOP + 0.25;
  g.userData.parts = { lid: null, ribbon: null, slot };
  g.userData.pivots = { lid: HINGE.slice(), slot: SLOT.slice() };
  g.userData.state = state;
  g.userData.applyState = applyState;
  g.userData.actions = actions;
  g.userData.popout = pop;
  return g;
}
