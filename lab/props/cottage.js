// [scene·r2] 小木屋（「炉边小夜」主题的主角大件）：石基 + 原木墙 + 积雪的红瓦双坡顶 + 石砌烟囱 + 亮着炉火的窗和门上的冬青花环。
//   一个网格、一个材质 = 1 次绘制调用（阴影另 1 次），着色走 kit 的 'm2' 程序；窗光是 kit 的自发光（过泛光阈值），
//   门前一团暖光晕和路灯同一种精灵材质（不多编程序）。正面 = 本地 +z（门、两扇窗）。
//   不唱、不参加规则（main.js 的 DECOR）：它是「炉边」那一团暖光的来处。
//   尺寸（1×）：宽 1.5、深 1.15、屋脊 1.95、烟囱顶 2.25；主题里 1.4–1.5 倍。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { PropKit, propMaterial, propDepthMaterial, lumpSphere, sweep, TRS, ROW, groundAO } from './kit.js';
import { rng } from '../util.js';

export const COTTAGE = { W: 1.5, D: 1.15, WALL: 1.12, RIDGE: 1.95, H: 2.3 };
const _geo = new Map();

function cottageGeometry(low) {
  const k = low ? 'L' : 'H';
  if (_geo.has(k)) return _geo.get(k);
  const r = rng(53);
  const kit = new PropKit();
  const { W, D, WALL, RIDGE } = COTTAGE;
  const rb = (w, h, d, rad, s = 1) => new RoundedBoxGeometry(w, h, d, low ? 1 : s, rad);
  const STONE = { row: ROW.STONE, ofs: 0.02 };
  const WOOD = { row: ROW.WOOD, gloss: 0.05 };
  const SNOW = { row: ROW.SNOW, ofs: 0.07 };
  // —— 石基：一圈略外挑的石块（每块一点高低、明暗）——
  kit.add(rb(W + 0.1, 0.2, D + 0.1, 0.04), { ...STONE, ao: groundAO(0.18, 0.14) }, TRS(0, 0.1, 0));
  for (let i = 0; i < 10; i++) {
    const side = i % 4, t = (Math.floor(i / 4) + 0.5 + r() * 0.3) / 3;
    const x = side < 2 ? (t - 0.5) * W : (side === 2 ? -1 : 1) * (W / 2 + 0.06), z = side < 2 ? (side === 0 ? 1 : -1) * (D / 2 + 0.06) : (t - 0.5) * D;
    kit.add(rb(0.26 + r() * 0.1, 0.12, 0.08, 0.035), { ...STONE, ofs: -0.04 + r() * 0.12, ao: groundAO(0.16, 0.12) }, TRS(x, 0.09 + r() * 0.04, z, 0, side < 2 ? 0 : Math.PI / 2, 0));
  }
  // —— 原木墙：一层层圆角木条（墙角出头），明暗交替 ——
  const NL = 7, lh = (WALL - 0.2) / NL;
  for (let i = 0; i < NL; i++) {
    const y = 0.2 + lh * (i + 0.5), o = (i % 2 ? -0.04 : 0.02) + r() * 0.03;
    kit.add(rb(W + 0.12, lh * 1.02, D - 0.04, lh * 0.45, 2), { ...WOOD, ofs: o }, TRS(0, y, 0));
    kit.add(rb(W - 0.04, lh * 1.02, D + 0.12, lh * 0.45, 2), { ...WOOD, ofs: o - 0.03 }, TRS(0, y, 0));
  }
  // —— 山墙（前后两片三角，木板竖拼）——
  {
    const s = new THREE.Shape(); s.moveTo(-W / 2, 0); s.lineTo(W / 2, 0); s.lineTo(0, RIDGE - WALL); s.closePath();
    const gg = new THREE.ExtrudeGeometry(s, { depth: D - 0.06, bevelEnabled: false });
    kit.add(gg, { ...WOOD, ofs: 0.06 }, TRS(0, WALL, -(D - 0.06) / 2));
  }
  // —— 屋顶：两坡深红瓦（出檐），上面压一层厚雪（檐口露一道红）——
  const pitch = Math.atan2(RIDGE - WALL, W / 2), slope = Math.hypot(W / 2, RIDGE - WALL) + 0.22;
  for (const sx of [-1, 1]) {
    const cx = sx * (W / 4 + 0.06), cy = (WALL + RIDGE) / 2 + 0.02;
    kit.add(rb(slope, 0.08, D + 0.34, 0.03), { row: ROW.FABRIC, ofs: -0.18, gloss: 0.2 }, TRS(cx, cy, 0, 0, 0, -sx * pitch));
    // 雪：比瓦窄一点、厚、边缘圆（檐口往下垂一点）
    const sn = lumpSphere(1, { detail: low ? 2 : 3, amp: 0.05, freq: 2.5, seed: 7 + sx, flatBottom: -0.2 });
    kit.add(sn, { ...SNOW, ofs: (p) => 0.04 + 0.05 * Math.min(1, Math.max(0, p.y - WALL) / (RIDGE - WALL)) }, TRS(cx - sx * 0.02, cy + 0.1, 0, 0, 0, -sx * pitch, slope * 0.5, 0.12, (D + 0.28) * 0.5));
  }
  // 屋脊上一道雪棱
  kit.add(lumpSphere(1, { detail: 2, amp: 0.1, seed: 11 }), SNOW, TRS(0, RIDGE + 0.11, 0, 0, 0, 0, 0.16, 0.09, (D + 0.3) * 0.5));
  // —— 烟囱（右后方穿出屋面）+ 雪帽 ——
  const chx = W * 0.24, chz = -D * 0.18;
  kit.add(rb(0.26, 0.78, 0.26, 0.03), { ...STONE, ofs: 0.0 }, TRS(chx, RIDGE - 0.05, chz));
  kit.add(rb(0.32, 0.07, 0.32, 0.025), { ...STONE, ofs: 0.06 }, TRS(chx, RIDGE + 0.35, chz));
  kit.add(lumpSphere(1, { detail: 2, amp: 0.12, seed: 19, flatBottom: -0.3 }), SNOW, TRS(chx, RIDGE + 0.41, chz, 0, 0, 0, 0.17, 0.07, 0.17));
  // —— 正面：门（门板 + 门框 + 门上冬青花环）——
  const fz = D / 2 + 0.035;
  kit.add(rb(0.36, 0.62, 0.05, 0.02), { row: ROW.BARK, ofs: 0.04, gloss: 0.15 }, TRS(0, 0.2 + 0.31, fz));
  kit.add(rb(0.46, 0.07, 0.07, 0.02), { ...WOOD, ofs: 0.12, snow: 0.6 }, TRS(0, 0.86, fz + 0.01));
  kit.add(lumpSphere(1, { detail: 1, amp: 0 }), { row: ROW.BRASS, ofs: 0.2, gloss: 0.9 }, TRS(0.12, 0.5, fz + 0.035, 0, 0, 0, 0.025));
  {
    const ring = new THREE.TorusGeometry(0.1, 0.035, low ? 5 : 7, low ? 12 : 18);
    kit.add(ring, { row: ROW.PINE, ofs: 0.08, snow: 0.25 }, TRS(0, 0.66, fz + 0.04));
    for (let i = 0; i < 5; i++) { const a = i * 1.26 + 0.3; kit.add(lumpSphere(1, { detail: 1, amp: 0 }), { row: ROW.RED, ofs: 0.08, gloss: 0.6 }, TRS(Math.cos(a) * 0.1, 0.66 + Math.sin(a) * 0.1, fz + 0.075, 0, 0, 0, 0.022)); }
  }
  // —— 窗：前两扇、两侧各一扇；窗玻璃发炉火的暖光（中下最亮），十字窗棂 + 窗台积雪 ——
  const win = (x, y, z, ry) => {
    const M = TRS(x, y, z, 0, ry, 0);
    const glass = new THREE.PlaneGeometry(0.3, 0.3, 3, 3);
    kit.add(glass, { row: ROW.BRASS, ofs: 0.3, glow: (p) => { const q = p.clone().sub(new THREE.Vector3(x, y, z)); return 1.5 + 1.3 * Math.exp(-(q.lengthSq()) * 60); } }, M.clone().multiply(TRS(0, 0, 0.012)));
    kit.add(rb(0.38, 0.05, 0.06, 0.015), { ...WOOD, ofs: 0.14 }, M.clone().multiply(TRS(0, 0.17, 0.02)));
    kit.add(rb(0.4, 0.05, 0.1, 0.015), { ...WOOD, ofs: 0.12 }, M.clone().multiply(TRS(0, -0.17, 0.035)));
    kit.add(lumpSphere(1, { detail: 1, amp: 0.15, seed: 31 }), SNOW, M.clone().multiply(TRS(0, -0.135, 0.045, 0, 0, 0, 0.2, 0.035, 0.05)));
    for (const sx of [-1, 1]) kit.add(rb(0.05, 0.38, 0.05, 0.015), { ...WOOD, ofs: 0.1 }, M.clone().multiply(TRS(sx * 0.17, 0, 0.02)));
    kit.add(rb(0.025, 0.3, 0.03, 0.01), { ...WOOD, ofs: 0.04 }, M.clone().multiply(TRS(0, 0, 0.025)));
    kit.add(rb(0.3, 0.025, 0.03, 0.01), { ...WOOD, ofs: 0.04 }, M.clone().multiply(TRS(0, 0, 0.025)));
  };
  win(-0.44, 0.62, D / 2 + 0.03, 0); win(0.44, 0.62, D / 2 + 0.03, 0);
  win(W / 2 + 0.03, 0.62, 0.05, Math.PI / 2); win(-W / 2 - 0.03, 0.62, 0.05, -Math.PI / 2);
  // —— 门前台阶两级 + 墙脚一圈堆雪 ——
  kit.add(rb(0.6, 0.08, 0.3, 0.02), { ...STONE, ofs: 0.06, snow: 0.5, ao: groundAO(0.12, 0.08) }, TRS(0, 0.04, D / 2 + 0.2));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + r() * 0.4, ca = Math.cos(a), sa = Math.sin(a);
    const x = Math.max(-1, Math.min(1, ca * 1.4)) * (W / 2 + 0.08), z = Math.max(-1, Math.min(1, sa * 1.4)) * (D / 2 + 0.08);
    if (z > D / 2 && Math.abs(x) < 0.4) continue;   // 门前扫开了
    const s = 0.16 + r() * 0.1;
    kit.add(lumpSphere(1, { detail: 1, amp: 0.2, seed: 60 + i, flatBottom: -0.1 }), { ...SNOW, ao: groundAO(0.1, 0.1) }, TRS(x, 0.0, z, 0, r() * 6, 0, s * 1.4, s * 0.7, s));
  }
  // 烟囱旁一小截柴堆（侧面，原木截面朝外）
  for (let i = 0; i < 5; i++) {
    const c = new THREE.LineCurve3(new THREE.Vector3(-0.16, 0, 0), new THREE.Vector3(0.16, 0, 0));
    const lg = sweep(c, { segs: 1, radial: 7, rw: 0.055 });
    kit.add(lg, { row: ROW.BARK, ofs: 0.05 + r() * 0.08, snow: i > 2 ? 0.6 : 0 }, TRS(-W / 2 - 0.16, 0.06 + (i > 2 ? 0.1 : 0), -0.25 + (i % 3) * 0.12 + (i > 2 ? 0.06 : 0), 0, Math.PI / 2, 0));
  }
  const geo = kit.merge();
  _geo.set(k, geo);
  return geo;
}

/** @param {{ seed?:number, low?:boolean, glowTex?:THREE.Texture }} [opts] */
export function buildCottage({ low = false, glowTex = null } = {}) {
  const mat = propMaterial('m2', {
    instance: true, term: 0.8, floor: 0.09, gain: 1.45, mottle: 0.06, bands: 0.5, bandLv: [0.16, 0.38, 0.62], bandAt: [0.27, 0.47],
    // 木 / 石：竖向短笔、棱上干笔；受光偏暖（灯）、背光偏蓝紫（夜）。屋里炉火从窗往外照：内部暖光放在屋子正面中下
    inner: [0, 0.62, COTTAGE.D / 2 + 0.3, 0.3],
    brush: { tile: 1.2, ang: 1.2, jit: 0.25, stroke: 0.05, dry: 0.35, dryLift: 0.25, tintMot: 0.3, temper: [ROW.PATH, ROW.CLIFF, 0.3, 0.35] },
  });
  const mesh = new THREE.Mesh(cottageGeometry(low), mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.customDepthMaterial = propDepthMaterial(mat);
  mesh.name = 'cottage';
  const g = new THREE.Group();
  g.add(mesh);
  if (glowTex) {   // 门前一团炉火的暖光（和路灯光晕同一种精灵材质）
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffb766', transparent: true, opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.setScalar(1.9); halo.position.set(0, 0.62, COTTAGE.D / 2 + 0.25); halo.renderOrder = 5;
    g.add(halo);
    // [scene·r2·二轮] 烟囱里一缕往上飘的细烟：8 团软烟（和光晕同一种精灵材质，只是普通混合、灰白色），循环上升、变大、变淡、往一边飘
    //   自己在 onBeforeRender 里按时间摆位置（不占壳的粒子池，也不需要每帧有人调 update）；罩内上半截因此有了一点会动的东西
    const top = new THREE.Vector3(COTTAGE.W * 0.24, COTTAGE.RIDGE + 0.5, -COTTAGE.D * 0.18), N = 8;
    for (let i = 0; i < N; i++) {
      const m = new THREE.SpriteMaterial({ map: glowTex, color: '#e4dfda', transparent: true, opacity: 0, depthWrite: false });
      const puff = new THREE.Sprite(m); puff.renderOrder = 6; puff.name = 'cottageSmoke';
      const ph = i / N;
      puff.onBeforeRender = () => {
        const t = ((performance.now() / 1000) * 0.085 + ph) % 1, e = Math.sin(Math.PI * t);
        puff.position.set(top.x + 0.55 * t * t + 0.06 * Math.sin(t * 9 + i), top.y + 2.4 * t, top.z - 0.15 * t * t);
        puff.scale.setScalar(0.22 + 0.85 * t);
        m.opacity = 0.3 * Math.pow(e, 0.7) * (1 - 0.35 * t) * Math.min(1, t * 6);
        puff.updateMatrixWorld();
      };
      g.add(puff);
    }
  }
  g.userData.type = 'cottage';
  g.userData.height = COTTAGE.H;
  g.userData.lightY = 0.62;
  g.userData.lightFwd = COTTAGE.D / 2 + 0.45;   // 壳把它当灯池用时，光心在门前这么远（本地，乘组缩放）
  g.userData.silent = true;
  return g;
}
