// 陪伴角色：底座上摇把手的小田鼠（12-02 用户新四条之二；设计 docs/陪伴与封存仪式设计.html §A）。
//
// 和小狐狸、小鸟同一路「胖、圆、头大」的可爱比例，同一套笔触着色（kit.js propMaterial('m2', { instance: true })：
// 缓存键与礼物盒 / 星星 / 灯串 / 小桥相同 → 不新增着色程序）。颜色不用饱和红：
//   毛 = SOIL 行（栗褐，比小狐狸的橘红暗、淡；PATH 暖沙在月光下发灰紫，试过弃用）、肚和脸 = WHITE（奶白）、耳内和爪 = ROCK 亮端（淡粉米）、
//   鼻头 = BARK 亮端（灰玫瑰）、眼 = IRON 亮黑 + 一粒暖白高光、小围巾 = PINE（墨绿）+ DRY 米白条纹。
// 不用形变、不在着色器里转：几个部件各是一个网格（共用一个材质），动作全是 Object3D 变换 → 阴影用默认深度材质，跟着动作走。
//   root（站在台面上，+z = 面朝方向）
//     feet（脚，贴台面不动）
//     hip（臀部支点：蹲 / 站、前倾、上下颠）
//       torso（身子 + 肚 + 围巾）、tail（尾巴，绕根部摆）
//       neck → head（头 + 吻 + 耳 + 颊）、eyes（睁眼）、shut（闭眼 / 笑眼）
//       armL / armR（肩支点：网格沿 −y 长 ARM，转向目标、按距离伸缩）
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PropKit, lathe, sweep, lumpSphere, TRS, ROW, groundAO, propMaterial } from '../../../lab/props/kit.js';

export const ARM = 0.2;                  // 手臂建模长度（肩 → 爪心）
export const MOUSE_H = 0.98;
export const WHEEL_R = 0.165;           // 手轮半径（曲柄机本地）             // 站直到耳尖的高（建模单位）
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const FUR = { row: ROW.SOIL, ofs: 0.06 };
const CREAM = { row: ROW.WHITE, ofs: 0.02 };
const PINK = { row: ROW.ROCK, ofs: 0.32 };

function mesh(kit, mat, name) {
  const m = kit.build(mat);
  m.name = name;
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** 建一只（几何每次新建：全页只有一只）。返回 { root, parts, mats } */
export function buildMouse({ low = false } = {}) {
  const D = low ? 2 : 3;
  const mat = propMaterial('m2', {
    instance: true, term: 0.8, floor: 0.07, gain: 1.45, mottle: 0.04, bands: 0.5,
    brush: { tile: 0.45, ang: 0.6, jit: 0.3, stroke: 0.06, dry: 0.24, dryLift: 0.16, tintMot: 0, temper: [ROW.BRASS, ROW.CLIFF, 0.14, 0.3] },
  });
  const ball = (r, seed, o = {}) => lumpSphere(r, { detail: D, amp: 0.025, freq: 1.4, seed, ...o });

  // —— 脚：两只长圆脚掌，脚趾朝前 ——
  const kf = new PropKit();
  for (const sx of [-1, 1]) kf.add(ball(1, 3 + sx, { detail: 2 }), { ...PINK, ofs: 0.18, ao: groundAO(0.12, 0.05) }, TRS(sx * 0.085, 0.032, 0.05, 0, sx * 0.12, 0, 0.062, 0.034, 0.12));
  // —— 身子：梨形（上收下鼓）、奶白肚皮、墨绿小围巾 ——
  const kt = new PropKit();
  const body = ball(1, 11, { detail: D + 1 });
  { const P = body.attributes.position; for (let i = 0; i < P.count; i++) { const y = P.getY(i), k = 1 - 0.16 * y; P.setX(i, P.getX(i) * k); P.setZ(i, P.getZ(i) * k); } body.computeVertexNormals(); }
  kt.add(body, { ...FUR, ao: groundAO(0.14, 0.12, -0.18) }, TRS(0, 0.17, -0.01, 0, 0, 0, 0.2, 0.245, 0.185));
  kt.add(ball(1, 12), { ...CREAM }, TRS(0, 0.14, 0.085, -0.08, 0, 0, 0.145, 0.19, 0.11));
  // 后腿的大腿（蹲时鼓在两侧）
  for (const sx of [-1, 1]) kt.add(ball(1, 14 + sx), { ...FUR, ofs: -0.1 }, TRS(sx * 0.13, 0.06, 0.01, 0, 0, 0, 0.085, 0.095, 0.12));
  // 围巾：一圈软管 + 前面垂下的一截（条纹）
  const scarfRing = new THREE.CatmullRomCurve3([0, 1, 2, 3, 4, 5, 6, 7].map((k) => { const a = (k / 8) * Math.PI * 2; return V(Math.sin(a) * 0.118, 0.385 + 0.012 * Math.cos(a * 2), Math.cos(a) * 0.112); }), true);
  kt.add(sweep(scarfRing, { segs: 32, radial: 7, rw: 0.036, rh: 0.028, closed: true }), { row: ROW.PINE, ofs: 0.18, stripe: (p) => (Math.atan2(p.x, p.z) / (Math.PI * 2) + 1) * 7 });
  const tailEnd = new THREE.CatmullRomCurve3([V(0.05, 0.38, 0.1), V(0.075, 0.3, 0.13), V(0.085, 0.21, 0.125)]);
  kt.add(sweep(tailEnd, { segs: 8, radial: 6, rw: (t) => 0.032 - 0.006 * t, rh: 0.012 }), { row: ROW.PINE, ofs: 0.16, stripe: (p) => 0.3 + (0.4 - p.y) * 18 });
  // —— 尾巴：细长、淡粉 ——
  const kl = new PropKit();
  // 尾巴往身侧（空手那边，+x）绕到脚前、尖再翘起一点：不往身后伸（身后就是玻璃罩）
  const tc = new THREE.CatmullRomCurve3([V(0.02, 0.06, -0.14), V(0.13, 0.03, -0.2), V(0.25, 0.03, -0.08), V(0.27, 0.035, 0.08), V(0.18, 0.05, 0.2), V(0.1, 0.09, 0.24)]);
  kl.add(sweep(tc, { segs: low ? 14 : 22, radial: 6, rw: (t) => 0.022 - 0.014 * t }), { ...PINK, ofs: 0.14 });
  // —— 头（头本地：支点 = 颈，朝 +z）：大圆头、短吻、两只大圆耳 ——
  const kh = new PropKit();
  kh.add(ball(1, 21, { detail: D + 1 }), { ...FUR, ofs: -0.02 }, TRS(0, 0.15, 0.0, 0, 0, 0, 0.175, 0.16, 0.17));
  // 奶白的脸下半（吻、两颊）
  kh.add(ball(1, 22), { ...CREAM }, TRS(0, 0.1, 0.075, 0.2, 0, 0, 0.13, 0.1, 0.11));
  // 吻：短锥朝前
  const snP = [[0.07, 0], [0.064, 0.035], [0.05, 0.07], [0.032, 0.1], [0.014, 0.12], [0, 0.126]];
  kh.add(lathe(snP, 12), { ...CREAM, ofs: 0.0 }, TRS(0, 0.1, 0.1, Math.PI / 2 + 0.12, 0, 0, 1, 1, 0.8));
  kh.add(ball(0.022, 0, { detail: 2, amp: 0 }), { row: ROW.BARK, ofs: 0.28, gloss: 0.6 }, TRS(0, 0.087, 0.225, 0, 0, 0, 1.2, 0.95, 1));
  // 胡须：两侧各两根细线（很淡，近看才有）
  for (const sx of [-1, 1]) for (const [dy, a] of [[0.0, 0.05], [-0.012, -0.12]]) {
    const w = new THREE.CatmullRomCurve3([V(sx * 0.045, 0.092 + dy, 0.18), V(sx * 0.13, 0.1 + dy + a * 0.3, 0.17), V(sx * 0.2, 0.105 + dy + a, 0.15)]);
    kh.add(sweep(w, { segs: 5, radial: 3, rw: 0.0035 }), { row: ROW.WHITE, ofs: 0.35 });
  }
  // 耳：大圆片（外沿毛色、里面淡粉），往外后斜
  for (const sx of [-1, 1]) {
    const M = TRS(sx * 0.135, 0.29, -0.03, -0.15, sx * 0.35, sx * -0.38, 1, 1, 1);
    kh.add(ball(1, 31 + sx, { detail: 2, amp: 0.03 }), { ...FUR, ofs: 0.0 }, M.clone().multiply(TRS(0, 0, 0, 0, 0, 0, 0.12, 0.125, 0.035)));
    kh.add(ball(1, 33 + sx, { detail: 2, amp: 0.02 }), { ...PINK, ofs: 0.2 }, M.clone().multiply(TRS(0, -0.008, 0.02, 0, 0, 0, 0.085, 0.09, 0.02)));
  }
  // 眼：亮黑椭圆 + 暖白高光（睁）；两道向上弯的细线（笑眼 / 闭眼）
  const ke = new PropKit(), ks = new PropKit();
  for (const sx of [-1, 1]) {
    const c = V(sx * 0.068, 0.168, 0.148);
    ke.add(ball(1, 0, { detail: 2, amp: 0 }), { row: ROW.IRON, ofs: -0.1, gloss: 1.0 }, TRS(c.x, c.y, c.z, -0.05, sx * 0.42, 0, 0.03, 0.036, 0.016));
    ke.add(ball(1, 0, { detail: 1, amp: 0 }), { row: ROW.WHITE, ofs: 0.7 }, TRS(c.x - sx * 0.008, c.y + 0.012, c.z + 0.013, 0, 0, 0, 0.0085, 0.0085, 0.006));
    const arc = new THREE.QuadraticBezierCurve3(V(-0.026, -0.004, 0), V(0, 0.016, 0.004), V(0.026, -0.004, 0));
    ks.add(sweep(arc, { segs: 7, radial: 4, rw: 0.0055 }), { row: ROW.IRON, ofs: -0.02 }, TRS(c.x, c.y, c.z + 0.006, -0.05, sx * 0.42, 0));
  }
  // —— 手臂：肩 → 爪一根短管 + 粉色小爪（建模朝 −y，长 ARM） ——
  const arm = () => {
    const k = new PropKit();
    k.add(lathe([[0.0, -ARM - 0.005], [0.034, -ARM + 0.02], [0.04, -ARM * 0.55], [0.047, -0.02], [0.034, 0.012], [0.0, 0.022]], 9), { ...FUR, ofs: 0.04 });
    k.add(ball(1, 41, { detail: 2, amp: 0.04 }), { ...PINK, ofs: 0.2 }, TRS(0, -ARM, 0.006, 0, 0, 0, 0.04, 0.036, 0.042));
    return k;
  };

  const root = new THREE.Group(); root.name = 'companion-mouse';
  const feet = mesh(kf, mat, 'feet');
  const hip = new THREE.Group(); hip.position.set(0, 0.2, 0);
  const torso = mesh(kt, mat, 'torso'); torso.position.set(0, -0.2, 0);
  const tail = mesh(kl, mat, 'tail'); tail.position.set(0, -0.12, 0);
  const neck = new THREE.Group(); neck.position.set(0, 0.2, 0.02);
  const head = mesh(kh, mat, 'head');
  const eyes = mesh(ke, mat, 'eyes'); eyes.castShadow = false;
  const shut = mesh(ks, mat, 'shut'); shut.castShadow = false; shut.visible = false;
  neck.add(head, eyes, shut);
  const armL = new THREE.Group(), armR = new THREE.Group();
  armL.position.set(0.14, 0.13, 0.04); armR.position.set(-0.14, 0.13, 0.04);
  armL.add(mesh(arm(), mat, 'armL')); armR.add(mesh(arm(), mat, 'armR'));
  hip.add(torso, tail, neck, armL, armR);
  root.add(feet, hip);
  return { root, parts: { feet, hip, torso, tail, neck, head, eyes, shut, armL, armR }, mat };
}

/** 曲柄机：小黄铜座 + 横轴（沿 +x）+ 六辐手轮 + 轮缘把手。材质用底座的黄铜（同一个材质对象 = 同一份程序、同一套环境图）。
 *  静止的座、转动的轮各合成一个网格（2 次绘制 + 2 次阴影） */
export function buildCrank(brass, { low = false } = {}) {
  const seg = low ? 14 : 22;
  const g = new THREE.Group(); g.name = 'companion-crank';
  const at = (geo, M) => { geo.applyMatrix4(M); return geo; };
  const fixed = [], spin = [];
  // 座：一只小圆鼓（像钥匙座的缩小版），上面一个轴承盒，轴朝 +x 伸出
  fixed.push(new THREE.LatheGeometry([[0, 0], [0.1, 0], [0.11, 0.02], [0.09, 0.04], [0.055, 0.06], [0.045, 0.3], [0.065, 0.33], [0.07, 0.38], [0.06, 0.43], [0, 0.44]].map(([x, y]) => new THREE.Vector2(x, y)), seg));
  fixed.push(at(new THREE.CylinderGeometry(0.05, 0.05, 0.1, seg), new THREE.Matrix4().compose(V(0.05, 0.38, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)), V(1, 1, 1))));
  // 转子（绕 +x 转）：手轮（辐条转起来一眼看得出在转、转得多快）+ 轮缘上一颗把手
  spin.push(at(new THREE.TorusGeometry(WHEEL_R, 0.02, 8, low ? 28 : 40), new THREE.Matrix4().makeRotationY(Math.PI / 2)));
  spin.push(at(new THREE.CylinderGeometry(0.04, 0.04, 0.05, seg), new THREE.Matrix4().makeRotationZ(Math.PI / 2)));
  for (let k = 0; k < 6; k++) spin.push(at(new THREE.BoxGeometry(0.016, WHEEL_R, 0.022), new THREE.Matrix4().makeRotationX((k / 6) * Math.PI * 2).multiply(new THREE.Matrix4().makeTranslation(0, WHEEL_R / 2, 0))));
  spin.push(at(new THREE.LatheGeometry([[0, 0], [0.024, 0.0], [0.03, 0.025], [0.026, 0.07], [0.032, 0.095], [0, 0.105]].map(([x, y]) => new THREE.Vector2(x, y)), seg), new THREE.Matrix4().compose(V(0.0, WHEEL_R, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -Math.PI / 2)), V(1, 1, 1))));
  const mk = (list) => { const m = new THREE.Mesh(mergeGeometries(list), brass); m.castShadow = true; m.receiveShadow = true; return m; };
  const post = mk(fixed); g.add(post);
  const rotor = mk(spin); rotor.position.set(0.11, 0.38, 0); g.add(rotor);
  /** 把手中心（转子本地）：轮缘 (0, WHEEL_R)，把手沿 +x 伸出 */
  const HANDLE = V(0.055, WHEEL_R, 0);
  return { group: g, rotor, HANDLE, parts: [post, rotor] };
}
