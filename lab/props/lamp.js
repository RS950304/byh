// 路灯：方座 + 带凹槽的铸铁灯柱 + 梯架横担 + 上宽下窄的四面灯笼（磨砂暖光玻璃）+ 外翻檐顶 + 顶钮提环
// 一个网格（铁件 + 玻璃同一材质，玻璃走自发光属性）+ 一个光晕精灵 = 2 次绘制调用
// 部件拆分：灯笼（托盘以上）是摆动件，支点在托盘底 (0, LANT_Y, 0)
import * as THREE from 'three';
import { PropKit, propMaterial, lathe, sweep, squareMod, lumpSphere, TRS, ROW, groundAO, snowCapLathe } from './kit.js';

const S = 0.86;            // 整体缩放：总高 ≈ 2.77 × 0.86 = 2.38（岛直径 14 的 17%）
const LANT_Y = 1.70;       // 灯笼托盘底（未缩放）
const GLASS_C = 0.26;      // 玻璃中心离托盘底的高度（灯笼本地）
const KL = 1.22;           // 灯笼放大：24 像素剪影里灯笼要占 5 像素宽以上

// [globe·r12] 十字星芒（照用户参考图：路灯、星星带细长的十字光芒 + 柔泛光）：一张贴图，所有路灯共用；
//   画面上的星芒是镜头效果，所以用屏幕对齐的精灵（和光晕同一种 SpriteMaterial 程序，不多编程序），芒长约 1.4 个灯笼
let GLARE = null;
function glareTexture() {
  if (GLARE || typeof document === 'undefined') return GLARE;
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1, ax = Math.abs(u), ay = Math.abs(v), r2 = u * u + v * v;
    // 横竖两道芒：沿芒方向指数衰减、横截面很细（越往外越细）；中心一小团柔光
    const ray = Math.exp(-ax * 3.6) * Math.exp(-(v * v) / (0.00024 + 0.0009 * ax)) + Math.exp(-ay * 3.6) * Math.exp(-(u * u) / (0.00024 + 0.0009 * ay));
    const diag = 0.22 * (Math.exp(-Math.abs(u + v) * 40 - r2 * 9) + Math.exp(-Math.abs(u - v) * 40 - r2 * 9));   // 很淡的斜芒
    const a = Math.min(1, ray * 1.25 + diag + Math.exp(-r2 * 60) * 0.9 + Math.exp(-r2 * 9) * 0.12) * Math.max(0, 1 - r2 * r2);
    const i = (y * S + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  GLARE = new THREE.CanvasTexture(c);
  return GLARE;
}

/**
 * [p21·加载] 路灯的几何是固定的：建一次、之后各件共用（kit.merge 的约定：共用的几何不要 dispose）。
 *   以前每放一盏整套车削、铆钉重建一遍（手机 4× 降速一盏约 0.15 秒，示范盒三盏）。材质、光晕、挂点照旧每件一份
 */
let _lampGeo = null;
export function buildLamp(glowTex) {
  if (!_lampGeo) _lampGeo = lampGeo();
  return lampFrom(glowTex, _lampGeo.geo, _lampGeo.ry);
}
function lampGeo() {
  const kit = new PropKit();
  const IRON = { row: ROW.IRON, gloss: 0.7, ofs: 0.14 };
  const SNOWCAP = { row: ROW.SNOW, ofs: 0.04 };
  const sq = squareMod(0.22);

  // —— 方座：倒角方块 → 圆形线脚 ——
  const plinth = lathe([
    [0.0, 0.0], [0.2, 0.0], [0.222, 0.012], [0.228, 0.035], [0.226, 0.1], [0.218, 0.118], [0.2, 0.126],
    [0.175, 0.13], [0.165, 0.145], [0.165, 0.152],
  ], 40, { mod: (a, r, y) => (y < 0.135 ? sq(a) : 1), phase: Math.PI / 4 });
  kit.add(plinth, { ...IRON, ofs: 0.02, snow: 0.3, ao: groundAO(0.12, 0.1) });
  kit.add(snowCapLathe([[0.228, 0.118], [0.215, 0.127], [0.19, 0.13], [0.168, 0.135]], 0.022, { mod: (a, r, y) => (r > 0.18 ? sq(a) : 1), phase: Math.PI / 4, seed: 3, top: false }), SNOWCAP);
  const plinth2 = lathe([
    [0.165, 0.15], [0.17, 0.165], [0.165, 0.18], [0.14, 0.2], [0.122, 0.235], [0.118, 0.27], [0.128, 0.29], [0.132, 0.31],
    [0.12, 0.325], [0.1, 0.335], [0.09, 0.36], [0.094, 0.38], [0.097, 0.395], [0.088, 0.41], [0.078, 0.42],
  ], 32);
  kit.add(plinth2, { ...IRON, snow: 0.7 });

  // —— 灯柱：10 道凹槽，三道箍 ——
  const shaftProf = [];
  const y0 = 0.42, y1 = 1.46;
  for (let i = 0; i <= 26; i++) { const t = i / 26, y = y0 + (y1 - y0) * t; shaftProf.push([0.084 - 0.018 * t, y]); }
  const flute = (a, r, y) => (y > 0.47 && y < 1.43 ? 1 - 0.085 * Math.pow(0.5 + 0.5 * Math.cos(a * 10), 4) : 1);
  kit.add(lathe(shaftProf, 60, { mod: flute }), { ...IRON, ofs: -0.03 });
  const collar = (y, r, h) => lathe([[r * 0.8, y - h], [r, y - h * 0.6], [r * 1.03, y], [r, y + h * 0.6], [r * 0.8, y + h]], 28);
  kit.add(collar(0.46, 0.104, 0.03), { ...IRON, ofs: 0.04, snow: 0.6 });
  kit.add(collar(0.95, 0.086, 0.02), { ...IRON, ofs: 0.04, snow: 0.5 });
  // —— 柱头：箍 + 喇叭口托住灯笼 ——
  kit.add(lathe([
    [0.06, 1.43], [0.08, 1.445], [0.09, 1.46], [0.082, 1.48], [0.066, 1.5], [0.062, 1.54], [0.068, 1.57],
    [0.088, 1.6], [0.12, 1.635], [0.15, 1.665], [0.16, 1.685], [0.152, 1.7], [0.07, 1.705],
  ], 32), { ...IRON, ofs: 0.0, snow: 0.6 });

  // —— 梯架横担：一根横杆，两端向下卷成涡 ——
  for (const sgn of [-1, 1]) {
    const pts = [new THREE.Vector3(0, 1.52, 0), new THREE.Vector3(sgn * 0.24, 1.52, 0)];
    for (let k = 0; k <= 10; k++) {
      const a = (k / 10) * Math.PI * 1.55, rr = 0.055 * (1 - k / 10 * 0.55);
      pts.push(new THREE.Vector3(sgn * (0.26 + Math.sin(a) * rr), 1.52 - 0.055 + Math.cos(a) * rr, 0));
    }
    const c = new THREE.CatmullRomCurve3(pts);
    kit.add(sweep(c, { segs: 30, radial: 7, rw: (t) => 0.017 - t * 0.007, up: new THREE.Vector3(0, 0, 1) }), { ...IRON, ofs: 0.02, snow: 0.6 });
    kit.add(lumpSphere(0.02, { detail: 1, amp: 0 }), { ...IRON, ofs: 0.05 }, TRS(sgn * 0.265, 1.468, 0));
  }

  // —— 灯笼（摆动件）——
  const L = (geo, t, m = null) => kit.add(geo, { ...t, sway: 1, kind: 1, pivot: [0, LANT_Y, 0] }, m);
  const ML = TRS(0, LANT_Y, 0, 0, 0, 0, KL);                       // 灯笼本地 → 立件本地
  const at = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) => ML.clone().multiply(TRS(x, y, z, rx, ry, rz, s));
  const wB = 0.105, wT = 0.135, gy0 = 0.085, gy1 = 0.43;      // 玻璃：下沿半宽、上沿半宽、上下高度
  // 托盘 + 底下吊钮
  L(lathe([
    [0.0, -0.075], [0.025, -0.07], [0.035, -0.05], [0.03, -0.035], [0.05, -0.02], [0.09, 0.0], [0.14, 0.03],
    [0.165, 0.045], [0.17, 0.06], [0.165, 0.078], [0.15, 0.088], [0.11, 0.09],
  ], 40, { mod: (a, r, y) => (y > -0.02 ? sq(a) : 1), phase: Math.PI / 4 }), { ...IRON, ofs: 0.02, snow: 0.5 }, at());
  // 玻璃：四面梯形，3×6 细分，中下部最亮（磨砂玻璃后面有火）
  for (let f = 0; f < 4; f++) {
    const pos = [], idx = [];
    const NU = 4, NV = 7;
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const u = i / NU * 2 - 1, v = j / NV, w = wB + (wT - wB) * v - 0.004;
      pos.push(u * w, gy0 + (gy1 - gy0) * v, w * 0.97);
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const gl = g.toNonIndexed();
    // 把逐顶点亮度按位置还原（toNonIndexed 之后顶点顺序变了，用位置重新算）
    L(gl, {
      row: ROW.BRASS, ofs: 0.3,
      glow: (p) => { const v = ((p.y - LANT_Y) / KL - gy0) / (gy1 - gy0); const w = wB + (wT - wB) * v; const u = (f % 2 === 0 ? p.x : p.z) / KL / w; const d2 = u * u * 1.3 + Math.pow((v - 0.36) / 0.42, 2); return 0.9 + 1.55 * Math.exp(-d2 * 1.6) - 0.15 * v; },
    }, at(0, 0, 0, 0, f * Math.PI / 2));
  }
  // 四根角柱（上宽下窄，跟玻璃走）+ 每面一道横档
  for (let f = 0; f < 4; f++) {
    const a = f * Math.PI / 2 + Math.PI / 4, d0 = wB * Math.SQRT2 + 0.004, d1 = wT * Math.SQRT2 + 0.004;
    const c = new THREE.LineCurve3(new THREE.Vector3(Math.cos(a) * d0, gy0 - 0.01, Math.sin(a) * d0), new THREE.Vector3(Math.cos(a) * d1, gy1 + 0.01, Math.sin(a) * d1));
    L(sweep(c, { segs: 2, radial: 6, rw: 0.016 }), { ...IRON, ofs: 0.02 }, ML);
    const v = 0.66, w = wB + (wT - wB) * v;
    const fa = f * Math.PI / 2;
    const p0 = new THREE.Vector3(-w, gy0 + (gy1 - gy0) * v, w + 0.002).applyAxisAngle(new THREE.Vector3(0, 1, 0), fa);
    const p1 = new THREE.Vector3(w, gy0 + (gy1 - gy0) * v, w + 0.002).applyAxisAngle(new THREE.Vector3(0, 1, 0), fa);
    L(sweep(new THREE.LineCurve3(p0, p1), { segs: 1, radial: 5, rw: 0.008 }), { ...IRON, ofs: 0.0 }, ML);
  }
  // 顶箍
  L(lathe([[0.185, gy1 - 0.005], [0.205, gy1], [0.212, gy1 + 0.02], [0.207, gy1 + 0.04], [0.185, gy1 + 0.045]], 40, { mod: sq, phase: Math.PI / 4 }), { ...IRON, ofs: 0.03 }, at());
  // 檐顶：外沿下翻、四坡内凹，接烟囱帽
  const ry = gy1 + 0.04;
  L(lathe([
    [0.2, ry - 0.012], [0.248, ry - 0.004], [0.262, ry + 0.008], [0.255, ry + 0.02], [0.225, ry + 0.035],
    [0.18, ry + 0.06], [0.135, ry + 0.095], [0.1, ry + 0.13], [0.078, ry + 0.165], [0.07, ry + 0.185],
  ], 48, { mod: squareMod(0.1), phase: Math.PI / 4 }), { ...IRON, ofs: 0.1, snow: 0.25 }, at());
  L(snowCapLathe([[0.262, ry + 0.008], [0.25, ry + 0.022], [0.222, ry + 0.037], [0.18, ry + 0.062], [0.135, ry + 0.097], [0.1, ry + 0.13], [0.08, ry + 0.155]], 0.03, { segs: 48, mod: squareMod(0.1), phase: Math.PI / 4, seed: 5, top: false }), SNOWCAP, at());
  L(lathe([
    [0.07, ry + 0.18], [0.085, ry + 0.19], [0.09, ry + 0.205], [0.085, ry + 0.22], [0.06, ry + 0.232],
    [0.045, ry + 0.24], [0.05, ry + 0.25], [0.058, ry + 0.262], [0.05, ry + 0.275], [0.02, ry + 0.282], [0.0, ry + 0.284],
  ], 28), { ...IRON, ofs: 0.1, snow: 0.9 }, at());
  // 顶钮 + 提环
  L(lumpSphere(0.03, { detail: 2, amp: 0 }), { ...IRON, ofs: 0.08, snow: 0.8 }, at(0, ry + 0.3));
  L(new THREE.TorusGeometry(0.04, 0.009, 6, 18), { ...IRON, ofs: 0.06 }, at(0, ry + 0.365));
  // 铆钉：托盘、顶箍四角
  for (let f = 0; f < 4; f++) {
    const a = f * Math.PI / 2 + Math.PI / 4;
    for (const [d, y] of [[0.172, 0.068], [0.215, gy1 + 0.022]]) L(lumpSphere(0.011, { detail: 1, amp: 0 }), { ...IRON, ofs: 0.1 }, at(Math.cos(a) * d, y, Math.sin(a) * d));
  }
  // 灯芯：从玻璃缝里看得见的一点亮
  L(lumpSphere(0.035, { detail: 2, amp: 0, squashY: 1.6 }), { row: ROW.BRASS, glow: 3.2 }, at(0, 0.2));

  return { geo: kit.merge(), ry };
}
function lampFrom(glowTex, geo, ry) {
  const mat = propMaterial('lamp', {
    inner: [0, LANT_Y + GLASS_C * KL, 0, 0.32], poolSelf: 0.35, term: 0.75, gain: 1.45, mottle: 0.09, bands: 0.35, bandLv: [0.2, 0.36, 0.56], bandAt: [0.28, 0.46],
    // 笔触：竖向（顺灯杆）干笔擦边软化轮廓、受光面偶尔借铜的暖、背光面偶尔偏蓝紫
    brush: { tile: 0.9, ang: 1.57, jit: 0.25, stroke: 0.05, dry: 0.8, dryLift: 0.45, tintMot: 0, temper: [ROW.BRASS, ROW.CLIFF, 0.3, 0.45] },
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true;   // 同 kit.build
  mesh.scale.setScalar(S);
  const g = new THREE.Group();
  g.add(mesh);
  const LY = (LANT_Y + GLASS_C * KL) * S;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffb766', transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(1.5); halo.position.y = LY; halo.renderOrder = 5;
  g.add(halo);
  const gt = glareTexture();
  if (gt) {   // [globe·r12] 十字星芒（加在光晕之后：main.js 取第一个精灵当光晕做呼吸，舞台的「小灯一跳」两个精灵一起跳）
    const glare = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, color: '#ffd8a0', transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    glare.scale.setScalar(4.2); glare.position.y = LY; glare.renderOrder = 5; glare.name = 'lampGlare';
    // 星芒的平面往镜头挪 0.7（在灯笼前面）：不被灯笼自己挡掉，仍被真在灯前面的东西（树、雪人）挡
    const _c = new THREE.Vector3();
    glare.onBeforeRender = (r, sc, cam) => {
      _c.setFromMatrixPosition(cam.matrixWorld); g.worldToLocal(_c);
      _c.y -= LY; const L = _c.length() || 1;
      glare.position.set(_c.x / L * 0.7, LY + _c.y / L * 0.7, _c.z / L * 0.7);
      glare.updateMatrixWorld();
      glare.modelViewMatrix.multiplyMatrices(cam.matrixWorldInverse, glare.matrixWorld);
    };
    g.add(glare);
  }
  g.userData.lightY = LY;
  g.userData.height = (LANT_Y + (ry + 0.41) * KL) * S;
  g.userData.parts = { sway: { pivot: [0, LANT_Y * S, 0] } };
  // [xA] 12-02 挂点（立件规范 §13）：top = 灯笼顶上提环的最高点（小鸟落脚）。提环跟着灯笼一起小摆（kind 1，支点 LANT_Y），
  //   用的人（src/v2/ui/hang.js）按同一个公式把摆带上；mount.userData.sway = 支点（立件本地）
  const top = new THREE.Object3D();
  top.name = 'mount:top';
  top.position.set(0, (LANT_Y + (ry + 0.405) * KL) * S, 0);
  top.userData.sway = [0, LANT_Y * S, 0];
  g.add(top);
  g.userData.mounts = { top };
  return g;
}
