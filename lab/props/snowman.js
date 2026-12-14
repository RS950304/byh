// 雪人：三段手捏雪球（噪声起伏 + 手拍凹痕 + 底面压平）+ 脚下雪堆与散雪团 + 条纹围巾（绕颈、结、两条尾巴带流苏）
//      + 微卷檐礼帽（帽带、冬青叶与浆果、帽顶帽檐积雪）+ 分叉树枝手臂 + 煤块眼/嘴/扣 + 带环纹的弯胡萝卜鼻
// 一个网格、一个材质 = 1 次绘制调用；接触暗部按球间距离烘进顶点
// 部件拆分：围巾尾巴是布料摆动件（支点在结），其余静止；生长弹出由 main.js 整体缩放
// 第六轮 M2（D2）状态：头（头球、煤眼、嘴、鼻、帽）是虚拟子件 head=1，着色器里绕颈转（炉边转头看灯）；
//   hearth 脸红 + 围巾飘起；frost 挂霜从下往上爬。全是 uniform，不换材质/几何（stateFx.js）
import * as THREE from 'three';
import { PropKit, lathe, sweep, lumpSphere, TRS, ROW, contactAO, groundAO, snowCapLathe, noise3 } from './kit.js';
import { stateMaterial, tag, finishTags, ST_OP, setHead, localAim, wrapA, clamp01 } from './stateFx.js';
import { rng } from '../util.js';

/**
 * [p21·加载] 雪人的几何只跟种子有关：同一个种子建一次、之后各件共用（kit.merge 的约定：共用的几何不要 dispose）。
 *   以前每放一个雪人整套手捏雪球、围巾、帽子重建一遍（手机 4× 降速一件约 0.3 秒，示范盒三个）。材质、状态、挂点照旧每件一份
 */
const _geo = new Map();
export function buildSnowman(seed = 7) {
  if (!_geo.has(seed)) _geo.set(seed, snowmanGeo(seed));
  const { geo, knot, neckY, hatTop } = _geo.get(seed);
  return snowmanFrom(geo, knot, neckY, hatTop);
}
function snowmanGeo(seed) {
  const r = rng(seed);
  const kit = new PropKit();
  const HEAD = { head: 1 };
  // 三球：中心、半径、压扁（与地面接触压平）
  const B = [
    { c: new THREE.Vector3(0, 0.36, 0), R: 0.42, sy: 0.88, fb: -0.3 },
    { c: new THREE.Vector3(0.012, 0.975, 0.012), R: 0.3, sy: 0.95 },
    { c: new THREE.Vector3(-0.006, 1.41, 0.028), R: 0.218, sy: 0.97 },
  ];
  const sph = B.map((b) => [b.c.x, b.c.y, b.c.z, b.R * (0.9 + 0.1 * b.sy)]);
  B.forEach((b, i) => {
    const dents = [];
    for (let k = 0; k < 6; k++) dents.push([new THREE.Vector3(r() - 0.5, (r() - 0.4) * 0.9, r() - 0.5).normalize(), 0.3 + r() * 0.22, 0.04 + r() * 0.04]);
    // 手掌拍出的小平面：小半径、浅，成片分布（雪球表面一块一块的，不是车床球）
    for (let k = 0; k < 16; k++) dents.push([new THREE.Vector3(r() - 0.5, (r() - 0.45) * 1.1, r() - 0.5).normalize(), 0.16 + r() * 0.12, 0.018 + r() * 0.02]);
    const g = lumpSphere(b.R, { detail: 5, amp: 0.075, freq: 1.7, seed: seed * 3 + i, dents, squashY: b.sy, flatBottom: b.fb ?? null });
    const others = sph.filter((_, j) => j !== i);
    const aoC = contactAO(others, 0.26, 0.16), aoG = groundAO(0.16, 0.22);
    const part = kit.add(g, { row: ROW.SNOW, ofs: 0.04, ao: (p, n) => aoC(p, n) + (i === 0 ? aoG(p, n) : 0) }, TRS(b.c.x, b.c.y, b.c.z, (r() - 0.5) * 0.12, r() * 6, (r() - 0.5) * 0.12));
    // 头球：脸颊红晕权重（炉边），两团软边圆斑在眼下外侧
    if (i === 2) {
      const cheeks = [-1, 1].map((sx) => b.c.clone().addScaledVector(new THREE.Vector3(sx * 0.6, -0.2, 0.78).normalize(), b.R * 0.97));
      tag(part, { head: 1, op: ST_OP.CHEEK, seq: (p) => { let w = 0; for (const c of cheeks) w = Math.max(w, 1 - p.distanceTo(c) / 0.075); return Math.max(0, Math.min(1, w * 1.6)); } });
    }
  });

  // —— 脚下：底球周围一圈压实的雪裙（不超出底球太多，保 24 像素剪影）+ 三团散雪 ——
  {
    // 底球脚下：缓坡雪裙（坡缓才不出亮边），半径带起伏
    const o1 = r() * 10;
    const skirt = lathe([[0.64, -0.03], [0.58, 0.0], [0.5, 0.03], [0.43, 0.058], [0.37, 0.078], [0.32, 0.09]], 64, {
      mod: (a) => 1 + 0.09 * Math.sin(a * 3 + o1) + 0.05 * Math.sin(a * 7 + o1 * 1.7) + 0.06 * (noise3(Math.cos(a) * 2 + o1, Math.sin(a) * 2, 0.5) - 0.5),
    });
    kit.add(skirt, { row: ROW.SNOW, ofs: -0.08, ao: contactAO([sph[0]], 0.26, 0.14) });
    for (let k = 0; k < 3; k++) {
      const a = 2.2 + k * 1.7 + r() * 0.6, d = 0.52 + r() * 0.12, s = 0.035 + r() * 0.035;
      kit.add(lumpSphere(s, { detail: 2, amp: 0.12, seed: k + 20, squashY: 0.7 }), { row: ROW.SNOW, ofs: 0.0, ao: groundAO(0.12, s) }, TRS(Math.cos(a) * d, s * 0.2, Math.sin(a) * d));
    }
  }

  // —— 树枝手臂：一臂扬起、一臂下垂；两指分叉 + 一根小侧枝；朝上的面落一点雪 ——
  const ARM = { row: ROW.BARK, ofs: -0.06, gloss: 0.1, snow: 0.55 };
  const twig = (pts, r0, r1) => sweep(new THREE.CatmullRomCurve3(pts), { segs: 14, radial: 6, rw: (t) => r0 + (r1 - r0) * t });
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  // 两臂不在同一平面：扬起的一臂往前伸、下垂的一臂往后撇（绕竖轴各转约 40°），侧面看也能读出两根伸出的枝
  for (const [sgn, lift, yaw] of [[1, 1, -0.75], [-1, 0, -0.7]]) {
    const yE = lift ? 1.37 : 1.08, x = (v) => sgn * v;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const Vr = (px, py, pz) => V(px * cy + pz * sy, py, -px * sy + pz * cy);   // 绕 y 轴转
    const main = [Vr(x(0.18), 1.04, 0.0), Vr(x(0.36), 1.08 + lift * 0.06, 0.02), Vr(x(0.5), 1.14 + lift * 0.12, 0.03), Vr(x(0.66), yE, 0.05)];
    kit.add(twig(main, 0.032, 0.014), ARM);
    const tip = main[3];
    kit.add(twig([tip.clone(), Vr(x(0.72), yE + 0.07, 0.06), Vr(x(0.75), yE + 0.14, 0.08)], 0.012, 0.005), ARM);
    kit.add(twig([tip.clone(), Vr(x(0.75), yE + 0.0, 0.04), Vr(x(0.83), yE - 0.03, 0.03)], 0.011, 0.005), ARM);
    const mid = main[2];
    kit.add(twig([mid.clone(), Vr(x(0.53), 1.14 + lift * 0.12 + 0.08, 0.0), Vr(x(0.55), 1.14 + lift * 0.12 + 0.14, -0.03)], 0.01, 0.004), ARM);
  }

  // —— 煤块：眼、嘴、扣（有棱的小块，亮高光）——
  const COAL = { row: ROW.IRON, ofs: -0.12, gloss: 1.0 };
  const head = B[2], body = B[1];
  const onSurf = (b, dir, k = 0.97) => b.c.clone().addScaledVector(dir.clone().normalize(), b.R * k);
  for (const sx of [-1, 1]) {
    const p = onSurf(head, V(sx * 0.36, 0.26, 0.9), 0.96);
    tag(kit.add(lumpSphere(0.025, { detail: 1, amp: 0.22, seed: 30 + sx, squashY: 1.2 }), COAL, TRS(p.x, p.y, p.z, 0, 0, 0, 1, 1, 0.75)), HEAD);
  }
  for (let k = 0; k < 5; k++) {
    const a = (k - 2) * 0.28;
    const p = onSurf(head, V(Math.sin(a) * 0.62, -0.32 - Math.cos(a * 1.4) * 0.05 + 0.05, 0.78), 0.97);
    tag(kit.add(lumpSphere(0.015, { detail: 1, amp: 0.2, seed: 40 + k }), COAL, TRS(p.x, p.y, p.z)), HEAD);
  }
  for (const [y, s] of [[0.42, 0.036], [0.06, 0.038], [-0.3, 0.034]]) {
    const p = onSurf(body, V(0.02, y, 1), 0.97);
    kit.add(lumpSphere(s, { detail: 1, amp: 0.16, seed: 50 + y * 10 }), COAL, TRS(p.x, p.y, p.z, 0, 0, 0, 1, 1, 0.7));
  }

  // —— 胡萝卜鼻：环纹 + 末端略下弯 ——
  {
    const prof = [];
    const Ln = 0.23;
    for (let i = 0; i <= 16; i++) {
      const t = i / 16, y = t * Ln;
      let rr = 0.036 * Math.pow(1 - t, 0.85) + 0.003;
      if (i % 4 === 2 && i < 15) rr *= 0.86;            // 环纹
      prof.push([rr, y]);
    }
    prof.push([0.0, Ln + 0.004]);
    let g = lathe([[0, 0], ...prof], 12);
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) { const y = P.getY(i); P.setZ(i, P.getZ(i) + 0.35 * y * y); }   // 弯（转正后朝下）
    g.computeVertexNormals();
    const p = onSurf(head, V(0.0, 0.08, 1), 0.86);
    tag(kit.add(g, { row: ROW.FABRIC, ofs: 0.3, gloss: 0.3 }, TRS(p.x, p.y, p.z, Math.PI / 2 + 0.1, 0, 0)), HEAD);
  }

  // —— 围巾：绕颈一圈（有褶）、结、两条尾巴（一条垂、一条被风扬起），条纹、流苏 ——
  const SC = { row: ROW.FABRIC, ofs: -0.02, gloss: 0.05 };
  const neckY = 1.22;
  {
    const pts = [];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const rr = 0.2 + 0.01 * Math.sin(a * 5 + 1.0);
      pts.push(V(Math.cos(a) * rr, neckY + 0.018 * Math.sin(a + 0.6), Math.sin(a) * rr + 0.012));
    }
    const c = new THREE.CatmullRomCurve3(pts, true);
    const g = sweep(c, { segs: 72, radial: 10, closed: true, rw: 0.036, rh: (t) => 0.06 + 0.01 * Math.sin(t * Math.PI * 2 * 6), caps: false });
    kit.add(g, { ...SC, stripe: (p) => (Math.atan2(p.x, p.z) / (Math.PI * 2) + 0.5) * 14 + 0.01, ao: contactAO([sph[1], sph[2]], 0.12, 0.05) });
  }
  const knot = V(0.135, neckY - 0.015, 0.175);
  kit.add(lumpSphere(1, { detail: 2, amp: 0.12, seed: 61 }), { ...SC, ofs: 0.0 }, TRS(knot.x, knot.y, knot.z, 0.2, -0.7, 0.3, 0.06, 0.058, 0.045));
  const tail = (pts, len, wid, out) => {
    const c = new THREE.CatmullRomCurve3(pts);
    const g = sweep(c, { segs: 20, radial: 8, rw: (t) => wid * (1 - 0.15 * t), rh: 0.011, up: out, twist: (t) => 0.25 * Math.sin(t * 5) });
    kit.add(g, { ...SC, stripe: (p) => p.distanceTo(knot) * 11 + 0.01, sway: (p) => Math.min(1, p.distanceTo(knot) / len), kind: 2, pivot: knot.toArray() });
    // 流苏
    const end = c.getPointAt(1), T = c.getTangentAt(1), side = new THREE.Vector3().crossVectors(T, out).normalize();
    for (let k = 0; k < 5; k++) {
      const o = end.clone().addScaledVector(side, (k / 4 - 0.5) * wid * 1.6);
      const e = o.clone().addScaledVector(T, 0.05 + r() * 0.015).add(V(0, -0.01, 0));
      kit.add(sweep(new THREE.LineCurve3(o, e), { segs: 1, radial: 4, rw: 0.0055 }), { ...SC, ofs: -0.06, sway: 1, kind: 2, pivot: knot.toArray() });
    }
  };
  tail([knot.clone().add(V(0.0, -0.02, 0.02)), V(0.155, 1.09, 0.255), V(0.17, 0.97, 0.29), V(0.175, 0.86, 0.275)], 0.38, 0.048, V(0.45, 0, 0.9).normalize());
  tail([knot.clone().add(V(0.02, -0.01, 0.0)), V(0.23, 1.15, 0.225), V(0.31, 1.09, 0.2), V(0.37, 1.04, 0.16)], 0.3, 0.044, V(0.3, 0.6, 0.75).normalize());

  // —— 礼帽：卷檐（两侧上翘）、略外张的帽筒、帽带、冬青；帽顶和帽檐积雪 ——
  let hatTop = null;   // [xA] 帽顶积雪上沿（挂点 hat 的静止位置）
  {
    const hatM = TRS(-0.03, head.c.y + head.R * 0.86, head.c.z - 0.01, -0.07, 0.3, -0.15);
    hatTop = new THREE.Vector3(0, 0.262, 0).applyMatrix4(hatM);
    let g = lathe([
      [0.0, 0.004], [0.11, 0.004], [0.2, 0.0], [0.222, 0.008], [0.226, 0.02], [0.214, 0.029], [0.19, 0.027], [0.145, 0.03],
      [0.128, 0.036], [0.124, 0.09], [0.127, 0.16], [0.135, 0.222], [0.131, 0.236], [0.11, 0.244], [0.0, 0.247],
    ], 40);
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), z = P.getZ(i), rr = Math.hypot(x, z);
      if (rr > 0.15) { const c = x / rr; P.setY(i, P.getY(i) + 0.05 * c * c * (rr - 0.15) / 0.075); }
    }
    g.computeVertexNormals();
    const topY = new THREE.Vector3(0, 0.2, 0).applyMatrix4(hatM).y;
    tag(kit.add(g, { row: ROW.IRON, ofs: -0.02, gloss: 0.15, snow: (p) => (p.y > topY ? 1.0 : 0.45) }, hatM), HEAD);
    tag(kit.add(snowCapLathe([[0.135, 0.236], [0.12, 0.244], [0.07, 0.247]], 0.028, { seed: 9 }), { row: ROW.SNOW, ofs: 0.0 }, hatM), HEAD);
    tag(kit.add(lathe([[0.125, 0.034], [0.132, 0.038], [0.133, 0.078], [0.127, 0.082]], 40), { row: ROW.FABRIC, ofs: -0.08, gloss: 0.1 }, hatM), HEAD);
    // 冬青：两片叶 + 三颗浆果（帽带左前）
    const hp = (x, y, z, rx, ry, rz, sx, sy, sz) => hatM.clone().multiply(TRS(x, y, z, rx, ry, rz, sx, sy, sz));
    tag(kit.add(lumpSphere(1, { detail: 1, amp: 0.1, seed: 71 }), { row: ROW.PINE, ofs: 0.12, gloss: 0.5 }, hp(-0.07, 0.06, 0.12, 0.3, 0.9, 0.5, 0.05, 0.009, 0.022)), HEAD);
    tag(kit.add(lumpSphere(1, { detail: 1, amp: 0.1, seed: 72 }), { row: ROW.PINE, ofs: 0.1, gloss: 0.5 }, hp(-0.11, 0.075, 0.08, -0.2, 1.9, -0.4, 0.05, 0.009, 0.022)), HEAD);
    for (const [x, y, z] of [[-0.095, 0.075, 0.12], [-0.108, 0.064, 0.112], [-0.088, 0.062, 0.128]]) tag(kit.add(lumpSphere(0.014, { detail: 1, amp: 0 }), { row: ROW.RED, ofs: 0.08, gloss: 0.9 }, hp(x, y, z)), HEAD);
  }

  finishTags(kit);
  return { geo: kit.merge(), knot, neckY, hatTop };
}
function snowmanFrom(geo, knot, neckY, hatTop) {
  const mat = stateMaterial('snowman', {
    term: 0.85, floor: 0.0, gain: 1.6, mottle: 0.14, bands: 0.75, shadeTint: [ROW.ROCK, 0.58, 0.14],
    // 笔触：斜向短笔（ang 0.9）、交界推移 0.35、暗面紫影随斑驳起伏、受光偶暖（PATH）背光偶冷（CLIFF）、轮廓轻擦边
    brush: { tile: 1.7, ang: 0.9, jit: 0.3, stroke: 0.05, dry: 0.22, dryLift: 0.12, tintMot: 0.85, temper: [ROW.PATH, ROW.CLIFF, 0.2, 0.4] },
  });
  const SU = mat.userData.SU;
  SU.uSt3.value.set(0, 1.66, 0, 0);
  // 围巾飘起的转轴：让下垂的尾巴往「结的外侧」扬（轴 = 下 × 外）
  const out = new THREE.Vector3(knot.x, 0, knot.z).normalize();
  SU.uLiftAx.value.crossVectors(new THREE.Vector3(0, -1, 0), out).normalize();
  const NECK = new THREE.Vector3(0, neckY, 0.012);
  const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true;   // 同 kit.build
  const g = new THREE.Group();
  g.add(mesh);
  // [xA] 12-02 挂点（立件规范 §13）：hat = 帽顶（小鸟落脚）。头在着色器里绕颈转，挂点每次 apply 照同一个变换 p' = NECK + R (p − NECK) 摆好
  const hat = new THREE.Object3D();
  hat.name = 'mount:hat';
  g.add(hat);
  g.userData.mounts = { hat };
  const _hq = new THREE.Quaternion(), _hm = new THREE.Matrix4();
  const state = { hearth: 0, frost: 0, headYaw: 0, headPitch: 0, tilt: 0 };   // [xB] tilt −1..1：歪头 / 帽子一斜（雪人对望的回应）
  let nod = 0;
  const apply = () => {
    const h = clamp01(state.hearth);
    const yaw = Math.max(-1.3, Math.min(1.3, state.headYaw));
    const tl = Math.max(-1, Math.min(1, state.tilt || 0));
    // 炉边：头转向灯、略歪（像在烤火），过线时点一下头；[xB] tilt 再歪一点（帽子跟着斜）、略低头
    setHead(SU, { yaw, pitch: Math.max(-0.4, Math.min(0.4, state.headPitch)) + nod * 0.18 + 0.06 * Math.abs(tl), roll: -0.1 * h * Math.sign(yaw || 1) + 0.24 * tl, T: NECK, P: NECK });
    SU.uSt0.value.y = clamp01(state.frost);
    SU.uSt1.value.w = h;
    SU.uSt2.value.w = 0.85 * h;
    _hm.setFromMatrix3(SU.uHeadR.value); _hq.setFromRotationMatrix(_hm);   // [xA] 帽顶挂点跟着头转
    hat.position.copy(hatTop).sub(NECK).applyQuaternion(_hq).add(NECK); hat.quaternion.copy(_hq);
  };
  g.userData.height = 1.6;
  g.userData.parts = { cloth: { pivot: knot.toArray() }, head: null };   // head：虚拟件（着色器里绕颈 NECK 转），用 applyState({ headYaw }) 或 lookAt()
  g.userData.neck = NECK.toArray();
  g.userData.state = state;
  g.userData.applyState = (partial = {}) => { for (const k in partial) if (k in state) state[k] = partial[k]; apply(); return state; };
  /** 转头看世界坐标里的一点（炉边看灯）；null = 回正。k = 这一帧往目标靠多少 */
  g.userData.lookAt = (target, k = 1) => {
    let yaw = 0, pitch = 0;
    if (target) ({ yaw, pitch } = localAim(g, target, NECK.clone().add(new THREE.Vector3(0, 0.15, 0))));
    state.headYaw += wrapA(yaw - state.headYaw) * k;
    state.headPitch += (pitch * 0.5 - state.headPitch) * k;
    apply();
    return { yaw: state.headYaw, pitch: state.headPitch };
  };
  g.userData.actions = { cross(u) { nod = u >= 1 ? 0 : Math.sin(Math.PI * Math.min(1, u * 1.7)); apply(); } };
  apply();
  return g;
}
