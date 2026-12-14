// 中央主角「啾啾」（银喉长尾山雀）。美术圣经第 9 节。
// 不绑骨：整只鸟一个网格、一个绘制调用。会动的部件（尾巴、双翅、头顶绒毛、围巾垂片、脚）用顶点上的部件号
// 在着色器里各乘一个矩阵；脸是一张程序画的小画布贴图（六格：平常、开心、惊奇、陶醉、眨眼、泡泡的闭眼），
// 按正面正投影贴在球上；喙是立体的（缩到很小时靠它和脚认出是鸟）。挂在 world.stage（不随转盘转），原点在脚底，正面朝 +z（镜头）。
// 全景里会自己仰头看镜头（docs/评审汇总.html 4.2）：渲染前读相机的俯角和远近，后仰、朝左 20 度、动作加大；推近时回到原样。
import * as THREE from 'three';
import { PAL, LIGHT, clockDir } from '../shared.js';
import {
  T3, d2r, clamp01, lerp, smooth01, easeOut, hump, ring, hash01,
  piece, meshGeo, mergeParts, partsMaterial, pivotMatrix, loopGeo,
} from './_util-c.js';

// —— 比例（以身高为 1；实际身高 SIZE u）——
const SIZE = 1.45;
export const BODY = {
  W: 1.05,          // 身宽
  lift: 0.04,       // 身体底离地（露出半粒脚）
  eyeY: 0.45,       // 眼线离身体底 45%（= 从顶往下 55%，中线以下）
  eyeDX: 0.231,     // 两眼间距 = 身宽 44%
  eyeR: 0.058,      // 眼径 = 身宽 11%
};
export const FACE_H = 0.525;   // 脸贴图一格覆盖的身高范围（与宽 1.05 同比例，格子 256×128 等比）

export const TONES = {
  // 身体：美术圣经给 #FFF0D2/#FFFAF2/#C9D8F0；中、亮两级略压一点，免得超过后期柔光阈值（0.93）整只发糊
  body: T3('#FBEFDA', '#F6F0E7', '#C9D8F0'),
  tail: T3('#5E5466', '#3A3340', '#29223F'),
  wing: T3('#665A66', '#463C46', '#2E2845'),
  rose: T3('#F0BDB6', '#D9A0A0', '#A8708E'),
  scarf: T3('#F0705A', '#E0483A', '#B4322E'),     // 暗级比色板提一点：全景里它是身上唯一的识别色，且主机位看到的多半是背灯一侧
  foot: T3('#F7B76E', '#E89A4A', '#B86430'),
  beak: T3('#FFC27A', '#F0963C', '#C06A2C'),      // 圣经 9.1 写深灰；深灰的喙在全景里和两只眼睛凑成小狗的鼻子，改成和脚同色的橙
  batherTail: T3('#8C7A72', '#6B5A55', '#463A4A'),
};

// —— 脸贴图 ——
export const EXPR = { normal: 0, happy: 1, surprised: 2, blissful: 3, blink: 4, sleepy: 5 };
let _faceTex = null;
export function faceTexture() {
  if (_faceTex) return _faceTex;
  const CW = 256, CH = 128;
  const cv = document.createElement('canvas'); cv.width = CW * 3; cv.height = CH * 2;
  const g = cv.getContext('2d');
  const S = CW / BODY.W;                    // 每 u 多少像素
  const INK = '#2E2A33';
  const cells = ['normal', 'happy', 'surprised', 'blissful', 'blink', 'sleepy'];
  cells.forEach((name, i) => {
    const cx = (i % 3) * CW + CW / 2, cy = Math.floor(i / 3) * CH + CH / 2;
    g.save();
    g.beginPath(); g.rect((i % 3) * CW, Math.floor(i / 3) * CH, CW, CH); g.clip();
    g.translate(cx, cy); g.scale(S, -S);   // 单位 u，原点在两眼连线中点，y 朝上
    g.lineCap = 'round'; g.lineJoin = 'round';
    const ex = BODY.eyeDX, r = BODY.eyeR;
    // 腮红（先画，眼睛压在上面）
    const deep = name === 'blissful' || name === 'sleepy';
    const big = name === 'sleepy' ? 1.25 : name === 'blissful' ? 1.12 : 1;
    g.fillStyle = deep ? 'rgba(240,142,132,0.95)' : 'rgba(247,185,168,0.8)';
    for (const s of [-1, 1]) {
      g.beginPath(); g.ellipse(s * (ex + 0.135), -0.09, 0.078 * big, 0.042 * big, 0, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = INK; g.strokeStyle = INK;
    for (const s of [-1, 1]) {
      const x = s * ex;
      if (name === 'normal' || name === 'surprised') {
        const rr = name === 'surprised' ? r * 1.4 : r;
        g.beginPath(); g.arc(x, 0, rr, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#FFFFFF';
        const hr = name === 'surprised' ? 0.027 : 0.019;
        g.beginPath(); g.arc(x + rr * 0.32, rr * 0.36, hr, 0, Math.PI * 2); g.fill();
        g.fillStyle = INK;
      } else if (name === 'happy') {          // 向上弯的弧
        g.lineWidth = 0.036;
        g.beginPath(); g.moveTo(x - 0.068, -0.02); g.quadraticCurveTo(x, 0.078, x + 0.068, -0.02); g.stroke();
      } else if (name === 'sleepy') {         // 向下弯的弧（更松弛）
        g.lineWidth = 0.036;
        g.beginPath(); g.moveTo(x - 0.068, 0.016); g.quadraticCurveTo(x, -0.07, x + 0.068, 0.016); g.stroke();
      } else {                                 // 陶醉、眨眼：横线
        g.lineWidth = name === 'blink' ? 0.03 : 0.036;
        g.beginPath(); g.moveTo(x - 0.06, 0); g.lineTo(x + 0.06, 0); g.stroke();
      }
    }
    g.restore();
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _faceTex = tex;
  return tex;
}

// —— 绒球身体（主角与泡泡共用）——
const bulgeAt = (yy) => 1 + 0.07 * Math.exp(-(((yy + 0.3) / 0.5) ** 2));   // 下半略鼓
/** 身体在高度 y（离身体底）处的水平半径（z 向；x 向再乘 1.05） */
export function bodyRadiusAt(y) {
  const yy = clamp01(y) * 2 - 1;
  return 0.5 * Math.sqrt(Math.max(0, 1 - yy * yy)) * bulgeAt(yy);
}

/** 身体球：带 fuv（脸贴图坐标 u, v, 正面权重）。eyeY 为眼线离身体底的高度（主角 0.45，泡泡更高） */
export function fluffBodyGeo({ eyeY = BODY.eyeY, lift = BODY.lift, seg = [20, 13] } = {}) {
  const g = new THREE.SphereGeometry(0.5, seg[0], seg[1]).rotateY(-Math.PI / 2);   // 接缝转到背后
  const p = g.attributes.position, nr = g.attributes.normal, n = p.count;
  const fuv = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const yy = y / 0.5, b = bulgeAt(yy);
    const X = x * BODY.W * b, Z = z * b, Y = y + 0.5 + lift;
    p.setXYZ(i, X, Y, Z);
    const nv = new THREE.Vector3(nr.getX(i) / (BODY.W * b), nr.getY(i), nr.getZ(i) / b).normalize();
    nr.setXYZ(i, nv.x, nv.y, nv.z);
    fuv[i * 3] = 0.5 + X / BODY.W;
    fuv[i * 3 + 1] = 0.5 + (Y - lift - eyeY) / FACE_H;
    fuv[i * 3 + 2] = smooth01((Z / 0.5 - 0.05) / 0.3);
  }
  const gi = piece(g, TONES.body, 0);
  // piece() 会去掉多余属性，fuv 在它之后按非索引顺序重排
  const idx = g.index.array, f2 = new Float32Array(idx.length * 3);
  for (let k = 0; k < idx.length; k++) f2.set(fuv.subarray(idx[k] * 3, idx[k] * 3 + 3), k * 3);
  gi.setAttribute('fuv', new THREE.BufferAttribute(f2, 3));
  return gi;
}

/**
 * 尾巴：短扇。根窄梢宽，梢部一个浅叉，两侧镶白边。
 * 评审汇总 4.2 写白边各占三分之一宽；实测两条白边比中间的黑还宽，缩小后像两只兔耳朵，改为各占一成半。
 * 从原点（尾根，埋在身体里）向后伸出，仰角从 e0 渐变到 e1，扁面朝上、中线略拱。len 全长，w0、w1 为根、梢的全宽。
 */
export function tailGeo(len, w0, w1, tones, part, { e0 = 12, e1 = 18, fork = 0.13, rim = true } = {}) {
  //             s     半宽          半厚
  const prof = [[0, w0 * 0.95, w0 * 0.8], [0.22, w0 * 0.62, w0 * 0.42], [0.36, w0 * 0.55, w0 * 0.22],
    [0.62, lerp(w0, w1, 0.5) * 0.5, w0 * 0.16], [0.85, w1 * 0.47, w0 * 0.14], [1, w1 * 0.5, w0 * 0.1]];
  const US = [-1, -0.86, -0.7, 0, 0.7, 0.86, 1], NU = US.length;
  const pos = [], tris = [], white = [];
  let y = 0, z = 0, s0 = 0;
  prof.forEach(([s, hw, ht], i) => {
    const e = d2r(lerp(e0, e1, (s + s0) / 2));
    y += Math.sin(e) * (s - s0) * len; z -= Math.cos(e) * (s - s0) * len; s0 = s;
    const en = d2r(lerp(e0, e1, s)), ex = [0, Math.cos(en), Math.sin(en)], al = [0, Math.sin(en), -Math.cos(en)];
    for (const side of [1, -1]) for (const u of US) {
      // 末一排：中间凹进去成浅叉，外侧两角收圆
      const back = i === prof.length - 1 ? -(fork * (1 - Math.abs(u)) ** 1.2 + 0.1 * Math.max(0, Math.abs(u) - 0.6) / 0.4) * len : 0;
      const th = side * ht * Math.max(0.12, 1 - u * u) - (i > 1 ? 0.1 * hw * u * u : 0);
      pos.push(u * hw, y + ex[1] * th + al[1] * back, z + ex[2] * th + al[2] * back);
    }
  });
  const id = (i, side, k) => i * NU * 2 + (side > 0 ? 0 : NU) + k;
  const add = (a, b, c, wh) => { tris.push([a, b, c]); white.push(wh); };
  const N = prof.length;
  for (let i = 0; i + 1 < N; i++) for (let k = 0; k + 1 < NU; k++) {
    const wh = rim && (k < 2 || k > NU - 4);
    const a = id(i, 1, k), b = id(i, 1, k + 1), c = id(i + 1, 1, k), d = id(i + 1, 1, k + 1);
    add(a, b, c, wh); add(b, d, c, wh);
    const a2 = id(i, -1, k), b2 = id(i, -1, k + 1), c2 = id(i + 1, -1, k), d2 = id(i + 1, -1, k + 1);
    add(a2, c2, b2, wh); add(b2, c2, d2, wh);
  }
  for (let k = 0; k + 1 < NU; k++) {           // 梢端收口
    const a = id(N - 1, 1, k), b = id(N - 1, 1, k + 1), c = id(N - 1, -1, k), d = id(N - 1, -1, k + 1);
    const wh = rim && (k < 2 || k > NU - 4);
    add(a, b, c, wh); add(b, d, c, wh);
  }
  return piece(meshGeo(pos, tris), (px, py, pz, f) => (white[f] ? TONES.body : tones), part);
}

/** 立体小喙：上下两片，尖朝 +z，根在原点。返回 [上, 下] */
export function beakGeo(w, len) {
  const up = new THREE.ConeGeometry(w / 2, len, 4, 1, true).rotateY(Math.PI / 4).rotateX(Math.PI / 2 + d2r(20)).scale(1, 0.85, 1).translate(0, 0, len / 2);
  const lo = new THREE.ConeGeometry(w * 0.4, len * 0.72, 4, 1, true).rotateY(Math.PI / 4).rotateX(Math.PI / 2 + d2r(20)).scale(1, 0.6, 1).translate(0, -w * 0.26, len * 0.34);
  return [up, lo];
}

/**
 * 翅膀：收拢的一片，按身体曲面弯，前圆后尖，下缘三片羽尖；越往后离身体越开，翅尖从轮廓里探出来一点。s = ±1 右/左。
 * az 为前缘肩点的方位角（0 = 正前），y 为肩高（离身体底）。
 */
const WING = { az: 64, y: 0.47, len: 0.55, tilt: -27 };   // 肩比眼线低一点：和眼睛齐平时，正面看像狗耳朵
const WING_OUT = [   // u 朝后 0..1（乘 len），v 朝上（以身高计）
  [0.0, 0.0], [0.05, 0.085], [0.18, 0.135], [0.36, 0.14], [0.58, 0.115], [0.82, 0.07], [0.97, 0.03],
  [1.0, -0.02], [0.86, -0.052], [0.88, -0.105], [0.72, -0.12], [0.5, -0.14], [0.22, -0.115], [0.05, -0.07],
];
export function wingGeo(s, part, { scale = 1, dy = 0, out = 0.1, over = 0.07 } = {}) {
  const N = WING_OUT.length, pos = [], tris = [], kind = [];
  const ct = Math.cos(d2r(WING.tilt)), st = Math.sin(d2r(WING.tilt));
  const mid = [0.4, 0.0];
  const put = (r, k, lift) => {
    const q = k < 0 ? mid : [lerp(mid[0], WING_OUT[k][0], r), lerp(mid[1], WING_OUT[k][1], r)];
    const u = q[0] * WING.len, v = q[1];
    const uu = u * ct - v * st, vv = u * st + v * ct;
    const y = clamp01(WING.y + dy + vv), az = s * (d2r(WING.az) + uu / 0.53);
    const R = bodyRadiusAt(y) + lift + over * smooth01((0.62 - y) / 0.2) + out * q[0] * q[0];
    pos.push(Math.sin(az) * R * BODY.W, y + BODY.lift, Math.cos(az) * R);
  };
  const add = (a, b, c, kd) => { tris.push(s > 0 ? [a, c, b] : [a, b, c]); kind.push(kd); };
  put(0, -1, 0.05);
  for (const [r, h] of [[0.8, 0.042], [1, 0.012]]) for (let k = 0; k < N; k++) put(r, k, h);
  for (let k = 0; k < N; k++) {
    const k2 = (k + 1) % N, kd = k <= 1 || k === N - 1 ? 1 : k >= 7 && k <= 11 ? 2 : 0;      // 前缘一抹蔷薇色，下缘羽尖镶白
    add(0, 1 + k2, 1 + k, 0);
    add(1 + k, 1 + k2, 1 + N + k, kd); add(1 + k2, 1 + N + k2, 1 + N + k, kd);
  }
  const base = pos.length / 3;                             // 底面（张开时看得到）
  put(0, -1, 0);
  for (let k = 0; k < N; k++) put(1, k, 0);
  for (let k = 0; k < N; k++) add(base, base + 1 + k, base + 1 + ((k + 1) % N), 0);
  const g = meshGeo(pos, tris);
  if (scale !== 1) g.scale(scale, scale, scale);
  return piece(g, (x, y, z, f) => [TONES.wing, TONES.rose, TONES.body][kind[f]], part);
}

/** 主角和泡泡共用的材质：多部件 + 脸贴图 */
export function fluffMaterial(nParts, opts = {}) {
  const [lx, lz] = clockDir(LIGHT.clock);
  const toLamp = new THREE.Vector3(lx * LIGHT.radius, LIGHT.wickY - 0.8, lz * LIGHT.radius).normalize();
  const mat = partsMaterial(nParts, { dirLight: toLamp, night: 0, floor: 0.1, rim: 1, ...opts }, {
    vDecl: 'attribute vec3 fuv; varying vec3 vFuv;',
    vBody: 'vFuv = fuv;',
    fDecl: 'uniform sampler2D uFace; uniform vec2 uCell; varying vec3 vFuv;',
    fBody: `
      if (vFuv.z > 0.001 && vFuv.x > 0.0 && vFuv.x < 1.0 && vFuv.y > 0.0 && vFuv.y < 1.0) {
        vec4 fc = texture2D(uFace, (uCell + vFuv.xy) * vec2(1.0 / 3.0, 0.5));
        col = mix(col, fc.rgb, fc.a * vFuv.z);
      }`,
  });
  // 定向泛光模式的明暗是给木盒外壁配的（朝上的面按灯光斑用 step 提亮，在球上会切出一道横线）。
  // 换成朝灯芯的一个连续的包裹光：站在盘心时是奶白与浅蓝两块，走进光斑时奶油色那块变大
  const a0 = 'float v = hl * hl * 0.62 * mix(0.3, 1.0, uLampLevel);', a1 = 'v = max(v, a * 0.9 * step(0.5, n.y));';
  if (mat.fragmentShader.includes(a0) && mat.fragmentShader.includes(a1)) {
    mat.fragmentShader = mat.fragmentShader.replace(a1, '').replace(a0, `
      float hw = dot(n, normalize(uLampPos - vWp)) * 0.5 + 0.5;
      float v = hw * hw * mix(0.6, 0.86, smoothstep(0.15, 0.9, a)) * mix(0.3, 1.0, uLampLevel);`);
  } else console.warn('[bird] materials.js 的明暗锚点变了，用默认明暗');
  mat.uniforms.uFace = { value: faceTexture() };
  mat.uniforms.uCell = { value: new THREE.Vector2(0, 1) };
  return mat;
}
export function setCell(mat, name) {
  const i = EXPR[name] ?? 0;
  mat.uniforms.uCell.value.set(i % 3, 1 - Math.floor(i / 3));
}

// —— 主角 ——
const P = { body: 0, tuft: 1, tail: 2, wingR: 3, wingL: 4, flaps: 5, feet: 6, beakU: 7, beakL: 8 };
const N_PARTS = 9;
const L = BODY.lift;
const MID = [0, L + 0.5, 0];                       // 球心：后仰、团球绕它转，不会陷进树桩
const TAIL_ROOT = [0, L + 0.5, -0.4];
const TAIL = { len: 0.76, w0: 0.12, w1: 0.3 };     // 埋在身体里的根约 0.14，露出来 0.6
const TUFT_PIV = [0, L + 0.985, 0.05];
const BEAK_PIV = [0, L + 0.372, bodyRadiusAt(0.372) - 0.02];
// 围巾：后高前低地搭着（后颈 45%，两侧 40%，正面让到喙下面 25%），平均在 4.2 要求的四成上下；正面不能更高，否则压住喙
const SCARF = { h: 0.115, th: 0.07 };
const scarfY = (a) => L + 0.36 - 0.1 * Math.cos(a) - 0.005 * Math.cos(2 * a);
const KNOT_A = d2r(-24);                           // 结打在右前方（看向镜头时在画面左侧）
const KNOT = (() => {
  const y = scarfY(KNOT_A) - 0.02, r = bodyRadiusAt(y - L) + SCARF.th + 0.012;
  return [Math.sin(KNOT_A) * r * BODY.W, y, Math.cos(KNOT_A) * r];
})();
const WING_SH = (() => { const az = d2r(WING.az + 4), R = bodyRadiusAt(WING.y) * 0.98; return [Math.sin(az) * R * BODY.W, L + WING.y, Math.cos(az) * R]; })();   // 右翅肩点（左翅 x 取负）

function buildBird() {
  const parts = [];
  parts.push(fluffBodyGeo());

  // 头顶一小撮绒毛：两片圆头小水滴，向前翘
  for (const [len, h, rz, rx] of [[0.17, 0.12, 72, 30], [0.1, 0.085, 122, 22]]) {   // 矮而圆，别凑成一对耳朵
    const f = loopGeo(len, h, 0.05, 5, 4).rotateZ(d2r(rz)).rotateX(d2r(rx)).translate(...TUFT_PIV);
    parts.push(piece(f, TONES.body, P.tuft));
  }

  parts.push(tailGeo(TAIL.len, TAIL.w0, TAIL.w1, TONES.tail, P.tail).translate(...TAIL_ROOT));
  for (const s of [1, -1]) parts.push(wingGeo(s, s > 0 ? P.wingR : P.wingL));

  const [bu, bl] = beakGeo(0.135, 0.17);
  parts.push(piece(bu.translate(...BEAK_PIV), TONES.beak, P.beakU), piece(bl.translate(...BEAK_PIV), TONES.beak, P.beakL));

  // 围巾：一条松的软带子，鼓在身体外面
  {
    const NA = 20, NK = 4, pos = [], tris = [];
    for (let i = 0; i <= NA; i++) {
      const a = Math.PI + (i / NA) * Math.PI * 2;     // 接缝在背后
      const yc = scarfY(a), fold = 1 + 0.14 * Math.sin(a * 3 + 1) + 0.08 * Math.sin(a * 5);
      for (let k = 0; k <= NK; k++) {
        const t = k / NK, bulge = Math.sin(Math.PI * t) ** 0.6;
        const y = yc - Math.cos(Math.PI * t) * SCARF.h * 0.5;
        // 上沿搭在身体上，其余按带子中线的半径撑开（松的，不贴着往里收）
        const r = k === NK ? bodyRadiusAt(y - L) + 0.002 : bodyRadiusAt(yc - L) + SCARF.th * fold * bulge;
        pos.push(Math.sin(a) * r * BODY.W, y, Math.cos(a) * r);
      }
    }
    for (let i = 0; i < NA; i++) for (let k = 0; k < NK; k++) {
      const a = i * (NK + 1) + k, b = a + NK + 1;
      tris.push([a, b, a + 1], [b, b + 1, a + 1]);
    }
    parts.push(piece(meshGeo(pos, tris), TONES.scarf, P.body));
    parts.push(piece(new THREE.SphereGeometry(0.062, 6, 4).scale(1, 0.95, 0.75).rotateY(KNOT_A).translate(...KNOT), TONES.scarf, P.body));
    // 两片可摆动的垂片：上窄下宽，一长一短，往镜头这边翘出来，俯视也看得到
    for (const [s, len] of [[-1, 0.3], [1, 0.24]]) {
      const f = new THREE.BoxGeometry(0.085, len, 0.034, 1, 3, 1).translate(0, -len / 2, 0);
      const p = f.attributes.position;
      for (let i = 0; i < p.count; i++) { const k = -p.getY(i) / len; p.setX(i, p.getX(i) * (1 + 0.55 * k)); p.setZ(i, p.getZ(i) + 0.06 * k * k); }
      f.computeVertexNormals();
      f.rotateX(-d2r(24)).rotateZ(d2r(s * 17)).translate(s * 0.02, -0.01, s < 0 ? 0.012 : 0).rotateY(KNOT_A).translate(...KNOT);
      parts.push(piece(f, TONES.scarf, P.flaps));
    }
  }

  // 脚：橙色小脚往前伸出身体，俯视也露得出来，每只三个趾头
  for (const s of [-1, 1]) {
    parts.push(piece(new THREE.SphereGeometry(0.07, 7, 4).scale(0.95, 0.6, 1.25).translate(s * 0.14, 0.042, 0.33), TONES.foot, P.feet));
    for (const k of [-1, 0, 1]) parts.push(piece(new THREE.SphereGeometry(0.036, 5, 3).scale(0.85, 0.75, 1.6).rotateY(k * d2r(30)).translate(s * 0.14 + k * 0.05, 0.034, 0.42 - Math.abs(k) * 0.012), TONES.foot, P.feet));
  }

  return mergeParts(parts, { fuv: 3 });
}
let _birdGeo = null;

// 待机小动作：每 5.5 秒一个时间槽，槽内随机偏移 0 到 1.5 秒 → 间隔 4 到 7 秒
const SHOW_BEAT = 12;          // 每圈第几拍做大动作（落在没人说话的弱处）
const SLOT = 5.5;
const IDLES = ['tilt', 'shake', 'blink', 'turn', 'tilt', 'stretch'];
function idleAct(seed, t) {
  for (const s of [Math.floor(t / SLOT), Math.floor(t / SLOT) - 1]) {
    if (s < 0) continue;
    const te = s * SLOT + 1 + hash01(seed, s * 3) * 1.5;
    const k = t - te;
    if (k < 0 || k > 1.2) continue;
    return { type: IDLES[Math.floor(hash01(seed, s * 3 + 1) * IDLES.length)], k, te, dir: hash01(seed, s * 3 + 2) < 0.5 ? -1 : 1 };
  }
  return null;
}

/** 角度回绕到 (−π, π] */
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** 平台：在 [a, b] 之间为 1，两头各用 e 秒淡入淡出 */
const plateau = (x, a, b, e) => smooth01((x - a) / e) * (1 - smooth01((x - b + e) / e));

// —— 底色情绪：四种天气（docs/评审汇总.html 4.4）。每种是一组只依赖 t 的持续小动作，m 为权重 0..1 ——
const MOODS = {
  /** 圣诞夜：指挥、跳舞。两翅轮流扬，左右摇，踩着拍子小跳 */
  dance(q, t, m, { phase, seed }) {
    const w = Math.sin(Math.PI * phase), u = Math.abs(w);
    q.roll += d2r(9) * w * m; q.yawAdd += d2r(14) * Math.sin(Math.PI * phase * 0.5) * m;
    q.hop += 0.075 * u * m; q.sy -= 0.05 * (1 - u) * m; q.sx += 0.025 * (1 - u) * m;
    q.wingR += d2r(34 + 26 * w) * m; q.wingL += d2r(34 - 26 * w) * m;
    q.fan += 0.25 * m;
    return Math.floor(t / 2.4 + seed) % 3 === 2 ? 'normal' : 'happy';
  },
  /** 雪化了：暖和，眯眼笑，头一会儿歪左一会儿歪右，绒毛鼓一点 */
  cozy(q, t, m, { seed }) {
    const c = ((t + seed) / 5.2) % 1;
    const side = plateau(c * 5.2, 0.2, 2.5, 0.4) - plateau(c * 5.2, 2.8, 5.1, 0.4);
    q.roll += d2r(13) * side * m; q.yawAdd += d2r(8) * side * m;
    q.sx += 0.035 * m; q.sy -= 0.015 * m;
    q.tailP += d2r(8) * m; q.tailS += d2r(8) * Math.sin(t * 2.4) * m;
    const f = hump(((t + seed * 0.7) % 4.1) / 0.5);
    q.wingR += d2r(22) * f * m; q.wingL += d2r(22) * f * m;
    return 'happy';
  },
  /** 一颗星：仰头看天看呆了；隔一会儿歪头想一想，再踮脚看 */
  curious(q, t, m, { seed }) {
    const c = (t + seed * 0.9) % 7.2;
    const up = plateau(c, 0, 4.2, 0.35), think = plateau(c, 4.2, 5.7, 0.3) - plateau(c, 5.7, 7.2, 0.3);
    q.up += d2r(20) * up * m; q.sy += 0.07 * up * m; q.sx -= 0.025 * up * m;
    q.tuftErect = Math.max(q.tuftErect, up * m);
    q.roll += d2r(15) * think * m; q.yawAdd += d2r(24) * think * m;
    q.tailP += d2r(16) * up * m;
    return c > 0.1 && c < 4.1 ? 'surprised' : 'normal';
  },
  /** 泉边：陶醉，慢慢左右晃；每九秒打个盹，点一下头又醒 */
  sleepy(q, t, m, { seed }) {
    const w = Math.sin((t / 4.2) * Math.PI * 2 + seed);
    q.roll += d2r(9) * w * m; q.yawAdd += d2r(7) * Math.sin((t / 4.2) * Math.PI * 2 + seed - 0.9) * m;
    q.sy -= 0.035 * m; q.sx += 0.025 * m; q.tailP -= d2r(8) * m;
    const c = (t + seed) % 9;
    const nod = c < 6 ? 0 : c < 8.2 ? smooth01((c - 6) / 2.2) : ring((c - 8.2) / 0.8, 1) * 0.9;
    q.up -= d2r(24) * nod * m; q.sy -= 0.05 * nod * m;
    q.hop += 0.07 * hump((c - 8.2) / 0.3) * m;
    return c > 6 && c < 8.2 ? 'sleepy' : 'blissful';
  },
};

const BIRD = {
  id: 'bird',
  /**
   * ctx: { quality, seed }。返回值除 props-api 的通用成员外（详见 docs/props-api.md「主角」）：
   *   play(name, opts)：'beat' | 'look' | 'gaze' | 'place' | 'react' | 'wonder' | 'idle' | 'curl' | 'wake'
   *   lookAt(x, z, opts)：x、z 为舞台本地坐标（= 世界 xz；转盘本地坐标要先按 turntable.rotation.y 转过来）
   *   setMood('dance' | 'cozy' | 'curious' | 'sleepy' | null)：盒子的底色情绪；'normal' | 'blissful' 只换当下的脸
   *   setViewPitch(deg, far)：强制按这个俯角与远近仰头；不调或传 null 时每帧自己读相机
   */
  create(ctx = {}) {
    const seed = ctx.seed ?? 7;
    if (!_birdGeo) _birdGeo = buildBird();
    const mat = fluffMaterial(N_PARTS);
    const mesh = new THREE.Mesh(_birdGeo, mat);
    mesh.frustumCulled = false;
    mesh.name = 'bird';
    mesh.scale.setScalar(SIZE);
    const group = new THREE.Group(); group.name = 'bird';
    group.add(mesh);

    const M = mat.uniforms.uParts.value;
    let lastT = 0, face = 'normal';
    let mood = null, moodPrev = null, moodT = -9;
    const ev = { look: null, gaze: null, show: null, beat: null, place: null, react: null, wonder: null, curl: null, wake: null, flash: -9, busy: -9, last: 0 };
    let exprs = [];          // [{ t0, name, dur }]
    let conduct = null;      // { t0, end, turns }
    let spring = null;       // { x, z }

    // —— 镜头：俯角决定仰多少；远近（转盘占画宽的比例）决定动作放大多少 ——
    const view = { pitch: 31, far: 1 };
    let forced = null;
    function readCamera(cam) {
      const e = cam.matrixWorld.elements;
      const pitch = THREE.MathUtils.radToDeg(Math.asin(Math.max(-1, Math.min(1, e[9]))));      // 视线俯角
      const d = Math.hypot(e[12], e[13] - 0.8, e[14]);
      const tan = Math.tan(d2r(cam.fov / 2)), land = cam.aspect >= 1;
      const fw = 14 / (2 * d * tan * (land ? Math.max(cam.aspect, 1.5) : cam.aspect));         // 转盘直径占画宽
      return { pitch, far: 1 - (land ? smooth01((fw - 0.5) / 0.09) : smooth01((fw - 1.15) / 0.6)) };
    }
    function syncView(v) {
      if (Math.abs(v.pitch - view.pitch) < 0.05 && Math.abs(v.far - view.far) < 0.004) return false;
      view.pitch = v.pitch; view.far = v.far;
      return true;
    }
    mesh.onBeforeRender = (r, s, cam) => { if (cam.isPerspectiveCamera && syncView(forced || readCamera(cam))) apply(pose(lastT)); };
    /**
     * 后仰角：全景取俯角的 0.6 倍（评审汇总 4.2 写 0.35，实测 52 度时脸还压在下沿、头顶一大块白，像雪人）；
     * 平视的近景回到 0。编辑机位虽近但俯角 50 到 60，也仰（0.45 倍），否则只剩一个头顶。
     */
    const steep = () => smooth01((view.pitch - 30) / 14);
    const showFace = () => Math.max(view.far, steep());          // 0..1：要不要把脸留在镜头这边
    const viewTilt = () => d2r(Math.min(62, Math.max(0, view.pitch)) * lerp(0.45 * steep(), 0.6, view.far));
    // 待机朝向：全景里略偏右（提灯在左边 8 点）。灯一扫到东西它就往左转过去，转头的幅度才看得出来
    const home = () => d2r(16) * view.far;

    // —— 时间函数 ——
    /** 尾巴的左右摆（−1..1）：从上一次的位置摆到这一拍的一侧；2 秒没有新的拍子就慢慢回正 */
    function swingAt(t) {
      const b = ev.beat;
      if (!b || t < b.t0) return 0;
      const k = t - b.t0;
      return lerp(b.tailFrom, b.tailTo, easeOut(k / 0.16)) * (1 - smooth01((k - 2) / 0.5));
    }
    /** 时间倒退（截图拨时间、拖回放）：丢掉还没发生的动作，免得到点重演 */
    function rewind(t) {
      for (const k of ['look', 'gaze', 'show', 'beat', 'place', 'react', 'wonder', 'curl', 'wake']) if (ev[k] && ev[k].t0 > t) ev[k] = null;
      for (const k of ['flash', 'busy']) if (ev[k] > t) ev[k] = -9;
      if (ev.last > t) ev.last = t;
      if (moodT > t) moodT = -9;
      exprs = exprs.filter((e) => e.t0 <= t);
      if (conduct) { if (conduct.t0 > t + 1.0) conduct = null; else if (conduct.jumpT > t) { conduct.jumpT = -99; conduct.turns = 0; } }
    }
    /** 看向：yaw 含回正（回到 home），lean 为前倾权重 */
    function lookYaw(t) {
      const e = ev.look, h = home();
      if (!e || t < e.t0) return { yaw: h, w: 0, lean: 0 };
      const aw = Math.abs(e.to), soft = d2r(52), to = lerp(e.to, aw < soft ? e.to : Math.sign(e.to) * (soft + (aw - soft) * 0.16), showFace());
      const k = t - e.t0, ov = d2r(10) * Math.sign(to - e.from || 1);
      let yaw, w;
      if (k < 0.18) { yaw = lerp(e.from, to + ov, easeOut(k / 0.18)); w = k / 0.18; }
      else if (k < 0.4) { yaw = to + ov * (1 - smooth01((k - 0.18) / 0.22)); w = 1; }
      else if (t < e.hold) { yaw = to; w = 1; }
      else { const r = smooth01((t - e.hold) / (e.back ?? 0.6)); yaw = lerp(to, h, r); w = 1 - r; }
      return { yaw, w, lean: d2r(e.lean ?? 8) * clamp01(w) };
    }
    function startLook(t, x, z, hold = 1.0, lean = 8, back = 0.6, hit = false) {
      const from = lookYaw(t).yaw;
      const to = Math.max(-d2r(150), Math.min(d2r(150), wrap(Math.atan2(x, z))));
      // 全景里转过头就只剩后脑勺：52 度以内照转，再多的压到 68 度为止（推近时照原样转到 150 度）
      ev.look = { t0: t, from, to, hold: t + hold, lean, back, hit };
    }
    /** 看向手指此刻的朝向与权重 */
    function gazeAt(t) {
      const g = ev.gaze;
      if (!g || t < g.t0) return { yaw: 0, up: 0, w: 0 };
      const k = easeOut((t - g.t0) / 0.22);
      const w = t < g.hold ? Math.min(1, g.w0 + (t - g.t0) / 0.2) : 1 - smooth01((t - g.hold) / 0.6);
      return { yaw: lerp(g.yaw0, g.yaw, k), up: lerp(g.up0, g.up, k), w };
    }
    function setExpr(t, name, dur = Infinity) {
      exprs = exprs.filter((e) => e.t0 > t - 30);
      exprs.push({ t0: t, name, dur });
    }
    function exprAt(t, idle, rest) {
      for (let i = exprs.length - 1; i >= 0; i--) {
        const e = exprs[i];
        if (t < e.t0) continue;
        if (t - e.t0 < 0.08) return 'blink';
        if (t < e.t0 + e.dur) return e.name;
        if (t - (e.t0 + e.dur) < 0.08) return 'blink';
        break;
      }
      if (idle && idle.type === 'blink' && idle.k < 0.1) return 'blink';
      return rest;
    }

    // —— 姿态合成 ——
    const S = new THREE.Matrix4(), base = new THREE.Matrix4(), tmp = new THREE.Matrix4(), hopM = new THREE.Matrix4(), yawM = new THREE.Matrix4();
    function sp(p, sx, sy) { return [p[0] * sx, p[1] * sy, p[2] * sx]; }

    function pose(t) {
      const far = view.far;          // 全景里动作放大到两三倍，推近回到原幅度
      // pitch：绕脚前后倾（正 = 前倾）；up：绕球心仰头（正 = 仰）；fan：尾扇张开倍数；beak：张嘴 0..1
      const q = { sx: 1, sy: 1, hop: 0, pitch: 0, roll: 0, up: 0, yaw: 0, yawAdd: 0, tailP: 0, tailS: 0, fan: 1,
        wingR: d2r(12) * far, wingL: d2r(12) * far, tuftRot: 0, tuftErect: 0, beak: 0, tiltK: 1, flapSway: 0, flash: 0, expr: 'normal' };
      const wings = (a) => { q.wingR = Math.max(q.wingR, a); q.wingL = Math.max(q.wingL, a); };
      const b = ev.beat && t >= ev.beat.t0 ? ev.beat : null;
      const wake = ev.wake && t >= ev.wake.t0 ? ev.wake : null;
      const asleep = !!ev.curl && t >= ev.curl.t0 && !wake;
      const kw = wake ? t - wake.t0 : 9;
      const waking = kw < 1.3;
      const busy = asleep || kw < 2.2 || t - ev.busy < 1.8 || (ev.show && t - ev.show.t0 < 1.1);

      // 呼吸：高度 ±2%，宽度反向，周期 3 秒。久没动静就打盹：呼吸更深更慢、头往下沉
      const nap = mood || asleep ? 0 : smooth01((t - Math.max(ev.last, ev.busy, b ? b.t0 : 0) - 12) / 2);
      const br = Math.sin((t / lerp(3, 4.2, nap)) * Math.PI * 2) * lerp(0.02, 0.035, Math.max(far * 0.6, nap));
      q.sy += br - 0.04 * nap; q.sx += -br + 0.02 * nap; q.up -= d2r(13) * nap * (1 + br * 8);
      q.tailP += d2r(5) * Math.sin((t / 4.3) * Math.PI * 2 + seed);
      const gust = Math.sin(t * 1.7 + seed) * 0.6 + Math.sin(t * 3.9 + seed * 2) * 0.4;
      q.flapSway = d2r(9) * gust * (0.6 + 0.4 * Math.sin(t * 0.37)) * lerp(1, 1.5, far);

      // 底色情绪（换情绪时 0.6 秒交叠）
      let rest = face;
      if (!asleep && !waking) {
        const k = smooth01((t - moodT) / 0.6), calm = busy ? 0.45 : 1;
        const phase = b && t - b.t0 < 2.5 ? b.n + clamp01((t - b.t0) / b.period) : t / 0.6;
        const info = { phase, seed };
        if (moodPrev && k < 1) MOODS[moodPrev](q, t, (1 - k) * calm, info);
        if (mood) { const e = MOODS[mood](q, t, k * calm, info); if (face === 'normal' && k > 0.5) rest = e; }
      }
      if (nap > 0.6) rest = 'sleepy';

      // 待机小动作
      const idle = busy || nap > 0 ? null : idleAct(seed, t);
      if (idle) {
        const k = idle.k;
        if (idle.type === 'tilt') q.roll += idle.dir * d2r(lerp(14, 20, far)) * smooth01(k / 0.18) * (1 - smooth01((k - 0.78) / 0.25));
        if (idle.type === 'shake' && k < 0.42) {
          const w = Math.sin((k / 0.14) * Math.PI * 2) * (1 - k / 0.42);
          q.sx += lerp(0.05, 0.09, far) * w; q.tuftRot += d2r(22) * w; wings(d2r(30) * hump(k / 0.42)); q.roll += d2r(7) * w * far;
        }
        if (idle.type === 'turn') {           // 两下蹦跳转一圈
          q.yawAdd += idle.dir * Math.PI * 2 * smooth01(k / 1.0);
          q.hop += lerp(0.07, 0.14, far) * (hump(k / 0.5) + hump((k - 0.5) / 0.5));
          wings(d2r(26) * hump(k / 1.0));
        }
        if (idle.type === 'stretch') {        // 伸个懒腰：张翅、翘尾、踮脚
          const h = hump(k / 1.1);
          wings(d2r(68) * h); q.tailP += d2r(26) * h; q.fan += 0.5 * h; q.sy += 0.07 * h; q.sx -= 0.02 * h;
        }
      }

      // 看向
      const lk = lookYaw(t);
      q.yaw = lk.yaw; q.pitch += lk.lean * (1 - showFace());          // 全景里不前倾，脸要留在镜头这边
      // 灯扫到东西：转过去的同时往那边歪一下头、踮一下、扬一下脸。连着扫到也一下一下看得见
      if (ev.look && ev.look.hit && t >= ev.look.t0 && !asleep) {
        const k = t - ev.look.t0, p = hump(k / 0.3);
        q.roll += d2r(lerp(5, 13, far)) * lk.w; q.sy += lerp(0.03, 0.07, far) * p; q.hop += 0.07 * far * p;
        q.up += d2r(lerp(-6, 9, far)) * hump((k - 0.1) / 0.34) + d2r(9) * far * lk.w; q.tuftErect = Math.max(q.tuftErect, 0.8 * p);
      }
      const gz = gazeAt(t);
      if (gz.w > 0 && !asleep) { q.yaw = lerp(q.yaw, gz.yaw, gz.w); q.up += gz.up * gz.w; q.roll -= gz.yaw * 0.12 * gz.w; }

      // 随拍：下压、尾巴左右摆、每 4 拍小跳、每 8 拍张一次翅
      if (b && !asleep) {
        const k = t - b.t0;
        const sq = lerp(0.07, 0.17, far) * b.amp * hump(k / lerp(0.14, 0.22, far));
        q.sy -= sq; q.sx += sq * 0.55;
        // 每拍一颠：压下去再弹起来，左右轮着歪
        const hp = hump((k - 0.1) / 0.26);
        q.hop += lerp(0.03, 0.13, far) * b.amp * hp; q.roll += b.side * d2r(lerp(2, 6, far)) * hp; q.sy += lerp(0.01, 0.05, far) * hp;
        if (b.accent) { q.hop += lerp(0.06, 0.16, far) * b.amp * hump((k - 0.06) / 0.3); q.beak = Math.max(q.beak, hump(k / 0.3)); }
        if (b.n % 8 === 0) wings(d2r(lerp(40, 70, far)) * hump(k / 0.55));
        q.tailS += swingAt(t) * d2r(lerp(18, 30, far) * (b.conducting ? 1.4 : 1)) * b.amp;
      }

      // 每圈的大动作：下蹲、跳起来转一圈、落地压扁；或者连张两下翅
      const sw = ev.show;
      if (sw && t >= sw.t0 && !asleep && !waking) {
        const k = t - sw.t0;
        if (sw.spin) {
          const a = (k - 0.14) / 0.56;
          q.sy -= 0.14 * hump(k / 0.2); q.sx += 0.07 * hump(k / 0.2);
          q.hop += lerp(0.2, 0.52, far) * hump(a); q.yawAdd += sw.spin * Math.PI * 2 * smooth01(a);
          wings(d2r(lerp(45, 85, far)) * hump(a)); q.fan += 0.5 * hump(a); q.beak = Math.max(q.beak, hump(a));
          const l = (k - 0.7) / 0.35;
          if (l > 0 && l < 1) { const z = 0.2 * ring(l, 1.3); q.sy -= z; q.sx += z * 0.5; }
        } else {
          const f = hump(k / 0.34) + hump((k - 0.34) / 0.34) + 0.8 * hump((k - 0.68) / 0.34);
          wings(d2r(lerp(55, 95, far)) * Math.min(1, f)); q.hop += lerp(0.08, 0.26, far) * f; q.sy += 0.07 * f; q.up += d2r(10) * hump(k / 1.0); q.fan += 0.5 * f; q.beak = Math.max(q.beak, f);
        }
      }

      // 指挥状态：双翅张开 60 度，随拍一上一下
      if (conduct && t >= conduct.t0 && t < conduct.end + 0.4) {
        const on = smooth01((t - conduct.t0) / 0.25) * (1 - smooth01((t - conduct.end) / 0.4));
        const side = b && b.t0 >= conduct.t0 ? b.side : 1;
        const kb = b ? easeOut((t - b.t0) / 0.18) : 1;
        const tw = side * d2r(22) * (2 * kb - 1);
        q.wingR = Math.max(q.wingR, on * (d2r(60) + tw)); q.wingL = Math.max(q.wingL, on * (d2r(60) - tw));
        q.fan += 0.4 * on;
        // 每小节起跳，空中转半圈（已落稳的半圈数 + 正在转的这半圈）；结束指挥时转回正面
        const j = (t - conduct.jumpT) / 0.55;
        q.hop += 0.25 * hump(j);
        if (j > 0.9 && j < 1.4) { const z = 0.1 * hump((j - 0.9) / 0.5); q.sy -= z; q.sx += z * 0.5; }
        q.yawAdd += Math.PI * ((conduct.turns > 0 ? ((conduct.turns - 1) % 2) + smooth01(j) : 0)) * on;
      }

      // 放下东西
      const pl = ev.place;
      if (pl && t >= pl.t0) {
        const k = t - pl.t0;
        if (pl.near) {
          q.pitch -= d2r(lerp(10, 16, far)) * hump(k / 0.7);
          wings(d2r(30) * hump(k / 0.35));
        } else {
          q.hop += lerp(0.15, 0.24, far) * hump((k - 0.1) / 0.34);
          const land = (k - 0.44) / 0.4;
          if (land > 0 && land < 1) { const z = 0.2 * ring(land, 1.5); q.sy -= z; q.sx += z * 0.5; }
          if (k > 0.05 && k < 0.1) q.sy -= 0.05;
          wings(d2r(lerp(40, 60, far)) * hump((k - 0.15) / 0.55));
        }
        q.beak = Math.max(q.beak, hump((k - 0.1) / 0.5));
      }

      // 反应发生：踮脚拉高、绒毛竖起，结束后原地蹦跳转一圈
      const rc = ev.react;
      if (rc && t >= rc.t0) {
        const k = t - rc.t0, e = t - rc.end;
        // 第一次见到：当场跳一下
        if (rc.first) { q.hop += lerp(0.2, 0.46, far) * hump(k / 0.46); wings(d2r(lerp(50, 80, far)) * hump(k / 0.5)); const l = (k - 0.46) / 0.3; if (l > 0 && l < 1) { const z = 0.16 * ring(l, 1.2); q.sy -= z; q.sx += z * 0.5; } }
        const up = smooth01(k / 0.15) * (e < 0 ? 1 : 1 - smooth01(e / 0.15));
        const rb = e >= 0 ? 0.04 * ring(e / 0.45, 1.5) : 0;
        q.sy += lerp(0.12, 0.17, far) * up - rb; q.sx -= 0.04 * up;
        q.tuftErect = Math.max(q.tuftErect, up); q.beak = Math.max(q.beak, up);
        wings(d2r(24) * up);
        if (e > 0) { q.yawAdd += Math.PI * 2 * smooth01((e - 0.1) / 0.5); q.hop += 0.14 * hump((e - 0.1) / 0.45); wings(d2r(50) * hump((e - 0.1) / 0.5)); }
      }

      // 奇观
      const wd = ev.wonder;
      if (wd && t >= wd.t0) {
        const k = t - wd.t0;
        q.hop += lerp(0.22, 0.5, far) * hump(k / 0.5); wings(d2r(lerp(50, 85, far)) * hump(k / 0.55));
        if (wd.kind === 'hotSpring') {
          wings(d2r(60) * (hump((k - 0.7) / 0.4) + hump((k - 1.1) / 0.4)));
          q.tuftErect = Math.max(q.tuftErect, hump(k / 0.9));
        } else {
          const up = smooth01(k / 0.25) * (1 - smooth01((k - 1.0) / 0.3));
          q.up += d2r(25) * up; q.sy += 0.06 * up;
          q.tuftErect = Math.max(q.tuftErect, up); q.beak = Math.max(q.beak, up);
        }
      }

      // 收礼开场：团球（脸埋着）→ 抖一下毛 → 伸直抬头 → 转过来看向你 → 眨眼笑着扇两下翅
      if (asleep || waking) {
        const curl = asleep ? 1 : (ev.curl ? 1 : smooth01(kw / 0.1)) * (1 - smooth01((kw - 0.28) / 0.28));
        const sh = wake ? Math.sin((kw / 0.11) * Math.PI * 2) * plateau(kw, 0.02, 0.36, 0.08) : 0;
        q.up -= d2r(34) * curl; q.sy -= 0.16 * curl; q.sx += 0.07 * curl + 0.06 * sh; q.tiltK = 1 - 0.75 * curl; q.roll += d2r(6) * sh; q.tuftRot += d2r(26) * sh;
        q.tailP += d2r(22) * curl; q.tailS += d2r(18) * curl;
        q.yaw = lerp(-d2r(40), 0, easeOut((kw - 0.5) / 0.26)) + d2r(9) * hump((kw - 0.68) / 0.3);
        if (asleep) { q.yaw = -d2r(40); q.sy += Math.sin((t / 2.6) * Math.PI * 2) * 0.03; }
        else {
          const st = hump((kw - 0.34) / 0.46);
          q.sy += 0.17 * st; q.sx -= 0.05 * st; q.up += d2r(15) * hump((kw - 0.42) / 0.5);
          q.tuftErect = Math.max(q.tuftErect, st);
          wings(d2r(62) * (hump((kw - 0.8) / 0.22) + hump((kw - 1.02) / 0.22)));
          q.hop += 0.14 * hump((kw - 0.82) / 0.36);
          q.beak = Math.max(q.beak, hump((kw - 0.82) / 0.4));
        }
        rest = kw < 0.44 || asleep ? 'sleepy' : kw < 0.52 ? 'blink' : kw < 0.84 ? 'normal' : 'happy';
      } else if (kw < 2.4) q.yaw = lerp(0, q.yaw, smooth01((kw - 1.7) / 0.6));        // 先正对着看你一会儿，再回到待机朝向

      q.flash = Math.max(0, 1 - (t - ev.flash) / 0.5) * (t >= ev.flash ? 1 : 0);
      q.expr = asleep || waking ? rest : exprAt(t, idle, kw < 1.9 ? 'happy' : rest);
      q.yaw += q.yawAdd;
      return q;
    }

    function apply(q) {
      hopM.makeTranslation(0, q.hop, 0);
      yawM.makeRotationY(q.yaw);
      // 仰头看镜头：按镜头的左右轴往后倒（侧着身也是脸朝上），背对镜头时不倒
      const tilt = viewTilt() * q.tiltK * (0.5 + 0.5 * Math.cos(q.yaw));
      base.copy(hopM).multiply(pivotMatrix(tmp, MID, [-tilt, 0, 0])).multiply(yawM);
      tmp.makeRotationFromEuler(new THREE.Euler(q.pitch, 0, q.roll, 'XZY'));           // 绕脚倾
      base.multiply(tmp).multiply(pivotMatrix(tmp, MID, [-q.up, 0, 0]));
      S.makeScale(q.sx, q.sy, q.sx);
      M[P.body].multiplyMatrices(base, S);
      M[P.feet].multiplyMatrices(hopM, yawM);
      pivotMatrix(tmp, TUFT_PIV, [-d2r(24) * q.tuftErect, 0, q.tuftRot], [1, 1 + 0.35 * q.tuftErect, 1], sp(TUFT_PIV, q.sx, q.sy));
      M[P.tuft].multiplyMatrices(base, tmp);
      // 尾巴：唯一的关节在尾根。左右摆 + 一点拧，上下摆绕左右轴；fan 把扇面撑宽
      pivotMatrix(tmp, TAIL_ROOT, [q.tailP + viewTilt() * q.tiltK * 0.55, q.tailS, q.tailS * 0.35], [q.fan, 1, 1], sp(TAIL_ROOT, q.sx, q.sy), 'YXZ');
      M[P.tail].multiplyMatrices(base, tmp);
      for (const s of [1, -1]) {
        const sh = [WING_SH[0] * s, WING_SH[1], WING_SH[2]], a = s > 0 ? q.wingR : q.wingL;
        // 翅膀长轴是前后向：绕竖轴把翅尖甩出去（像开门），再绕前后轴抬起
        pivotMatrix(tmp, sh, [0, -s * a * 0.85, s * a * 1.0], 1, sp(sh, q.sx, q.sy), 'ZYX');
        M[s > 0 ? P.wingR : P.wingL].multiplyMatrices(base, tmp);
      }
      pivotMatrix(tmp, KNOT, [-d2r(4) * Math.abs(q.flapSway), 0, q.flapSway], 1, sp(KNOT, q.sx, q.sy));
      M[P.flaps].multiplyMatrices(base, tmp);
      const open = Math.max(q.beak, q.expr === 'surprised' ? 0.8 : 0);
      pivotMatrix(tmp, BEAK_PIV, [-d2r(16) * open, 0, 0], 1, sp(BEAK_PIV, q.sx, q.sy));
      M[P.beakU].multiplyMatrices(base, tmp);
      pivotMatrix(tmp, BEAK_PIV, [d2r(30) * open, 0, 0], 1, sp(BEAK_PIV, q.sx, q.sy));
      M[P.beakL].multiplyMatrices(base, tmp);
      setCell(mat, q.expr);
      mat.uniforms.uFlash.value = q.flash * 0.6;
    }

    const api = {
      group,
      footprint: { r: 0.8, h: 1.7 },
      setState(derived) {
        if (derived && derived.expression) api.setMood(derived.expression);
      },
      /** 被拍子带一下（等同 play('beat')） */
      trigger(strength = 1) { api.play('beat', { amp: strength }); },
      setMood(name) {
        if (name && EXPR[name] !== undefined) { if (name !== 'sleepy') { face = name; return; } }
        const next = MOODS[name] ? name : null;
        if (!next && name) { face = 'normal'; return; }
        if (next === mood) return;
        moodPrev = mood; mood = next; moodT = lastT;
      },
      setViewPitch(deg = null, far = 1) { forced = deg === null ? null : { pitch: deg, far }; if (forced && syncView(forced)) apply(pose(lastT)); },
      lookAt(x, z, opts = {}) { api.play('look', { ...opts, x, z }); },
      /**
       * opts.t：动作开始的绝对秒（默认取最近一次 update 的 t）。
       * beat   { beat: 拍号（每 4 拍一个重拍小跳、每 8 拍张翅，指挥时每 8 拍起跳）, speed: 0|1|2 或 amp }
       * look   { x, z, hold=1, back=0.6, hit }  看向舞台本地 (x, z)；hit 为灯扫到：转过去歪头、踮一下、扬脸
       * gaze   { yaw, up, hold=0.8 }  看向手指（弧度），可每帧调；应用层用 act('lookAt') 换算
       * place  { x, z }               放下东西；离它 3u 以内改为被吓一小跳
       * react  { x, z, duration=1, first }   反应发生：惊奇、踮脚，结束后开心转一圈
       * wonder { kind?: 'hotSpring', x, z }  奇观：抬头看盖子后进入指挥；温泉改为转向温泉、张翅
       * idle   {}                     结束指挥
       * curl   {}                     团成球睡着（收礼合盖时先调，等 wake）；已醒着时 play('wake') 会先当场团起来再醒
       * wake   {}                     团球 → 抬头 → 看向你，约 1.2 秒
       */
      play(name, opts = {}) {
        const t = opts.t ?? lastT;
        if (name !== 'beat') { ev.busy = t; ev.last = t; }
        switch (name) {
          case 'beat': {
            const prev = ev.beat;
            const n = opts.beat ?? ((prev?.n ?? -1) + 1);
            const amp = opts.amp ?? [1, 0.85, 0.7][opts.speed ?? 1];
            const bar = n % 8 === 0;
            const conducting = !!conduct && t >= conduct.t0 && t < conduct.end;
            const side = n % 2 ? -1 : 1;
            const gap = prev ? t - prev.t0 : 0;
            ev.beat = { t0: t, n, side, accent: n % 4 === 0 && !(bar && conducting), amp, conducting, tailFrom: swingAt(t), tailTo: side,
              period: gap > 0.12 && gap < 1.5 ? gap : prev?.period ?? 0.5 };
            if (bar && conducting) { conduct.turns++; conduct.jumpT = t; }
            // 每圈必有一个大动作：这一圈跳起来转一圈，下一圈连张两下翅（指挥时本来就在跳，不加）
            if (!conducting && ((n % 32) + 32) % 32 === SHOW_BEAT) ev.show = { t0: t, spin: Math.floor(n / 32) % 2 === 0 ? (Math.floor(n / 64) % 2 ? -1 : 1) : 0 };
            if (spring && n % 16 === 0) { startLook(t, spring.x, spring.z, 0.8, 0); ev.busy = t; }
            break;
          }
          case 'look': startLook(t, opts.x, opts.z, opts.hold ?? 1.0, 8, opts.back ?? 0.6, !!opts.hit); break;
          case 'gaze': {                      // 看向手指：可以每帧调，从现在的朝向接着转
            const g = gazeAt(t);
            ev.gaze = { t0: t, yaw0: g.w > 0.01 ? g.yaw : lookYaw(t).yaw, up0: g.w > 0.01 ? g.up : 0, w0: g.w, yaw: Math.max(-d2r(80), Math.min(d2r(80), opts.yaw ?? 0)), up: opts.up ?? 0, hold: t + (opts.hold ?? 0.8) };
            break;
          }
          case 'place': {
            const near = Math.hypot(opts.x, opts.z) < 3;
            startLook(t, opts.x, opts.z, 1.2);
            ev.place = { t0: t, near };
            if (near) setExpr(t + 0.04, 'blink', 0.12);
            else setExpr(t + 0.1, 'happy', 0.8);
            break;
          }
          case 'react': {
            const dur = opts.duration ?? 1.0;
            startLook(t, opts.x, opts.z, dur + 0.7);
            ev.react = { t0: t, end: t + dur, first: !!opts.first };
            setExpr(t, 'surprised', dur);
            setExpr(t + dur, 'happy', 0.9);
            break;
          }
          case 'wonder': {
            ev.wonder = { t0: t, kind: opts.kind };
            if (opts.kind === 'hotSpring') {
              spring = { x: opts.x, z: opts.z };
              startLook(t, opts.x, opts.z, 2.5, 4);
              setExpr(t, 'surprised', 0.6);
              setExpr(t + 0.6, 'happy', 1.4);
            } else {
              setExpr(t, 'surprised', 1.0);
              conduct = { t0: t + 1.0, end: opts.until ?? Infinity, turns: 0, jumpT: -99 };
            }
            break;
          }
          case 'idle':
            if (conduct) conduct.end = Math.min(conduct.end, t);
            break;
          case 'curl': ev.curl = { t0: t }; ev.wake = null; ev.look = null; break;
          case 'wake': ev.wake = { t0: t }; ev.look = null; exprs = []; break;
        }
        ev.flash = name === 'react' || name === 'wonder' ? t : ev.flash;
      },
      /** 温泉被拆掉：不再朝它歪头，朝那边看 2 秒 */
      clearSpring(opts = {}) {
        const t = opts.t ?? lastT;
        if (spring) startLook(t, spring.x, spring.z, 2.0);
        spring = null;
      },
      update(dt, t) {
        if (t < lastT - 0.001) rewind(t);
        lastT = t;
        apply(pose(t));
      },
      /** 截图用：姿态数值 */
      _pose: pose,
      /** 截图用：from 之后第一次出现某种待机小动作的时刻 */
      _findIdle(type, from = 0) { for (let t = from; t < from + 900; t += 0.1) { const a = idleAct(seed, t); if (a && a.type === type && a.te >= from) return a.te; } return from; },
      dispose() { mat.dispose(); },
    };
    group.userData.prop = api;
    apply(pose(0));
    return api;
  },
};
export default BIRD;

/** 展示：把啾啾放在舞台上，并接到 world.update 上（只供截图页用）。返回 { bird } */
export function demo(world) {
  const b = BIRD.create({ quality: world.quality, seed: 7 });
  world.stage.add(b.group);
  const up = world.update;
  world.update = (dt, t) => { up(dt, t); b.update(dt, t ?? 0); };
  return { bird: b };
}
