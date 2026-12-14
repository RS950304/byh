// 小鸟（12-02 扩展线 A；docs/m2-contract-changes/X-A.md、立件规范 §2 / §13）：一只圆滚滚的冬天小鸟。
//
// 和小狐狸同一路「胖、圆、头大」的可爱比例；颜色不用饱和红（美术规矩）：背和翅膀蓝灰（STONE 行），脸和肚子奶白（WHITE），
// 胸侧一抹浅杏（PATH 亮端），尾巴、喙、脚深色（IRON），黑眼睛 + 一粒暖白高光。
// 落在小松（树顶，树顶有星时落枝头）、小灯灯顶的提环、雪人帽顶上（同 (step, rq) = 挂上，求值器 hang 一步）；没有宿主就站在地上。
// 不参加任何反应（KIND_ATTRS.bird = []），只当一个活物。
//
// 一个网格、一个材质：stateFx.js 的 stateMaterial('snowman')（和雪人同一个缓存键 → 不新增着色程序），阴影用 stateDepthMaterial（小住客那份）。
//   头：head = 1 的顶点在着色器里绕颈转（setHead）；眼：op 2 睁眼（uSt2.x = 1 睁开，眨眼时短暂掉下去）；
//   翅膀：op 4「耳朵」的那条铰链（uSt2.y：1 = 收拢的建模姿态，> 1 往上、往外扬起 = 扇一下）。
// 子件：g → seat（挂上时的落脚点，壳 hang.js 摆）→ body（网格；跳、飞、整只转身都改它的变换）
//
// userData.applyState({ seat:[x,y,z]（立件本地）, headYaw, headPitch, blink 0..1, flap 0..1, hop 高度, yaw 转身, tilt 前倾, fly 0..1 })
import * as THREE from 'three';
import { PropKit, lathe, lumpSphere, TRS, ROW, groundAO } from './kit.js';
import { stateMaterial, stateDepthMaterial, tag, finishTags, ST_OP, setHead, clamp01 } from './stateFx.js';

export const BIRD = Object.freeze({ H: 0.42, L: 0.45 });   // 总高（到头顶）、身长（喙尖到尾尖）

/** 几何每档只建一次（所有小鸟共用，上传一次；不 dispose）。建一只约 20 ms，放第二只起不再建 */
const GEO = new Map();
export function buildBird({ seed = 1, low = false } = {}) {
  void seed;
  const geo = GEO.get(low) || GEO.set(low, birdGeometry(low)).get(low);
  return assemble(geo);
}
const NECK = new THREE.Vector3(0, 0.235, 0.035);
const SCALE = 1.25;   // 12-02 复审：整只放大到和小狐狸的头一个量级（高约 0.42），默认机位读得出
function birdGeometry(low) {
  const kit = new PropKit();
  const D = low ? 1 : 2;
  const HEAD = { head: 1 };
  const add = (geo, t, m, st = null, pivot = [0, 0, 0]) => { const p = kit.add(geo, t, m); if (st) tag(p, st, pivot); return p; };
  const ao = groundAO(0.12, 0.08);
  const ball = (seed, amp = 0.02, d = D + 1) => lumpSphere(1, { detail: d, amp, seed });
  // 12-02 协调人复审：照「冬天的山雀」做——石板蓝的背和头顶、奶白的脸、浅杏到奶白的胸腹；脸和胸朝前（壳让它四分之三侧对着镜头），
  //   一眼读出：圆身子、大圆头、亮眼睛、暖色小喙、收拢的翅膀、往上翘一下的小尾巴。不用饱和红。

  // —— 身体：石板蓝的背（往暗端压，受光面才不发灰发暖）+ 浅杏的胸 + 奶白的肚子（球交叠，交线就是分色线） ——
  add(ball(11, 0.025), { row: ROW.STONE, ofs: -0.17, ao }, TRS(0, 0.165, -0.015, -0.18, 0, 0, 0.13, 0.12, 0.145));
  add(ball(12, 0.02), { row: ROW.PATH, ofs: 0.16, ao }, TRS(0, 0.15, 0.04, -0.12, 0, 0, 0.115, 0.108, 0.12));
  add(ball(13, 0.015, D), { row: ROW.WHITE, ofs: 0.02, ao }, TRS(0, 0.11, 0.05, 0, 0, 0, 0.088, 0.07, 0.095));
  // —— 头：大圆头（可爱比例），头顶和后颈石板蓝，整张脸奶白，两颊一点杏色 ——
  add(ball(21), { row: ROW.STONE, ofs: -0.12 }, TRS(0, 0.29, 0.045, 0, 0, 0, 0.102, 0.098, 0.102), HEAD);
  add(ball(22), { row: ROW.WHITE, ofs: 0.04 }, TRS(0, 0.275, 0.07, 0.15, 0, 0, 0.096, 0.086, 0.094), HEAD);
  for (const sx of [-1, 1]) add(ball(23 + sx, 0, D), { row: ROW.PATH, ofs: 0.24 }, TRS(sx * 0.062, 0.255, 0.122, 0, sx * 0.6, 0, 0.02, 0.016, 0.01), HEAD);
  // 喙：短、钝、暖色（BRASS），略往下
  add(lathe([[0.0, 0.0], [0.019, 0.002], [0.017, 0.012], [0.009, 0.026], [0.0, 0.034]], 10), { row: ROW.BRASS, ofs: 0.05, gloss: 0.6 }, TRS(0, 0.27, 0.158, Math.PI / 2 + 0.12, 0, 0), HEAD);
  // 眼：大一点的黑圆 + 左上一粒暖白高光（不发光）；贴在脸两侧略朝前；op 2 睁眼（支点 = 眼心）
  for (const sx of [-1, 1]) {
    const c = new THREE.Vector3(sx * 0.054, 0.292, 0.128);
    add(ball(0, 0, D), { row: ROW.IRON, ofs: -0.1, gloss: 0.9 }, TRS(c.x, c.y, c.z, 0, sx * 0.5, 0, 0.021, 0.024, 0.014), { head: 1, op: ST_OP.EYE_OPEN }, c.toArray());
    add(ball(0, 0, 0), { row: ROW.WHITE, ofs: 0.55 }, TRS(c.x + sx * 0.003, c.y + 0.009, c.z + 0.011, 0, 0, 0, 0.0075, 0.0075, 0.005), { head: 1, op: ST_OP.EYE_OPEN }, c.toArray());
  }
  // —— 翅膀：贴着身侧收拢（深一档的石板蓝 + 一道细的奶白翅斑）；op 4 铰链（支点在肩，seq = 左右 ±1），扬起 = 往上往外 ——
  for (const sx of [-1, 1]) {
    const sh = [sx * 0.09, 0.205, 0.035];
    add(ball(31 + sx, 0.025, D), { row: ROW.STONE, ofs: -0.2, gloss: 0.1 }, TRS(sx * 0.097, 0.158, -0.04, -0.22, sx * 0.03, sx * 0.04, 0.02, 0.062, 0.112), { op: ST_OP.EAR, seq: sx }, sh);
    add(ball(33 + sx, 0, 0), { row: ROW.WHITE, ofs: 0.05 }, TRS(sx * 0.112, 0.18, -0.01, -0.22, sx * 0.03, sx * 0.04, 0.005, 0.012, 0.045), { op: ST_OP.EAR, seq: sx }, sh);
  }
  // —— 尾巴：一小片往后上翘的扇形（深石板蓝），尖上再翘一点 ——
  add(ball(41, 0.02, D), { row: ROW.STONE, ofs: -0.3 }, TRS(0, 0.185, -0.175, 0.38, 0, 0, 0.046, 0.012, 0.09));
  add(ball(42, 0.02, D), { row: ROW.STONE, ofs: -0.34 }, TRS(0, 0.215, -0.235, 0.62, 0, 0, 0.036, 0.01, 0.04));
  // —— 脚：两根细腿 + 三趾（深色） ——
  for (const sx of [-1, 1]) {
    add(lathe([[0.007, 0.0], [0.006, 0.07], [0.0, 0.072]], 6), { row: ROW.IRON, ofs: 0.1 }, TRS(sx * 0.035, 0.0, 0.025));
    for (const a of [-0.45, 0, 0.45]) add(lathe([[0.004, 0.0], [0.003, 0.03], [0.0, 0.032]], 5), { row: ROW.IRON, ofs: 0.1 }, TRS(sx * 0.035, 0.004, 0.025, Math.PI / 2, 0, a));
  }

  finishTags(kit);
  return kit.merge();
}
function assemble(geo) {
  const mat = stateMaterial('snowman', {
    term: 0.8, floor: 0.06, gain: 1.45, mottle: 0.05, bands: 0.55,
    // 笔触：tile ≈ 身宽 × 2；软羽毛：交界推移 0.3、块内短笔、轮廓轻擦边；受光偶暖（PATH）、背光偶冷（CLIFF）
    brush: { tile: 0.5, ang: 0.6, jit: 0.3, stroke: 0.05, dry: 0.25, dryLift: 0.16, tintMot: 0, temper: [ROW.PATH, ROW.CLIFF, 0.18, 0.35] },
  });
  const SU = mat.userData.SU;
  const body = new THREE.Mesh(geo, mat);
  body.castShadow = true; body.receiveShadow = true;
  body.name = 'bird';
  body.scale.setScalar(SCALE);
  body.customDepthMaterial = stateDepthMaterial(SU);
  const seat = new THREE.Object3D();
  seat.name = 'seat';
  seat.add(body);
  const g = new THREE.Group();
  g.add(seat);

  const state = { seat: null, headYaw: 0, headPitch: 0, blink: 0, flap: 0, hop: 0, yaw: 0, tilt: 0, fly: 0 };
  let nod = 0;
  const apply = () => {
    const s = state.seat;
    if (s) seat.position.set(s[0], s[1], s[2]); else seat.position.set(0, 0, 0);
    setHead(SU, { yaw: Math.max(-1.6, Math.min(1.6, state.headYaw)), pitch: Math.max(-0.6, Math.min(0.5, state.headPitch)) + nod * 0.35, T: NECK, P: NECK });
    SU.uSt2.value.x = 1 - clamp01(state.blink) * 0.9;            // 眼：1 睁开
    SU.uSt2.value.y = 1 + 1.25 * clamp01(state.flap);              // 翅：1 收拢 → 2.25 扬起
    body.position.set(0, Math.max(0, state.hop), 0); body.scale.setScalar(SCALE);
    body.rotation.set(state.tilt, state.yaw, 0);
  };
  g.userData.type = 'bird';
  g.userData.height = BIRD.H;
  g.userData.neck = NECK.toArray();
  g.userData.parts = { head: null, wings: null, seat, body };   // head / wings 是虚拟件（着色器里转）
  g.userData.state = state;
  g.userData.applyState = (partial = {}) => { for (const k in partial) if (k in state) state[k] = partial[k]; apply(); return state; };
  // 过线（被点 / 歌经过）：点一下头、扇一下翅
  g.userData.actions = { cross(u) { nod = u >= 1 ? 0 : Math.sin(Math.PI * Math.min(1, u * 2)); state.flap = u >= 1 ? 0 : Math.max(0, Math.sin(u * Math.PI * 4)) * (1 - u); apply(); } };
  apply();
  return g;
}
