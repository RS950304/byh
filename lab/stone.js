// 石头：圆润带切面的几何 + 苔石材质（顶面苔绿渐变、暗面偏冷、笔触、顶上薄雪）
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeVertices } from './mergeVerts.js';   // [p24·加载] three 原版的同式快算（逐位相同）
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { rng, vnoise, PAL, GLSL_NOISE, u3 } from './util.js';
import { applyRamp, ROW } from './shade.js';

/** 小样 B 共用开关：grey=1 时岩壁、地面、水全部出纯灰（灰模检查） */
export const LABB = { grey: { value: 0 } };

/** 一块石头：球体 + 低频起伏 + 几刀平切面 + 压扁 + 平底 */
export function rockGeo(seed, detail = 3, squash = 0.72, cuts = 4, cutD = 0.7) {
  const r = rng(seed);
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const planes = [];
  for (let k = 0; k < cuts; k++) {
    const th = (k / cuts + r() * 0.3) * Math.PI * 2, ph = k === 0 ? 0 : (0.35 + r() * 0.5) * Math.PI * 0.55;
    planes.push([new THREE.Vector3(Math.sin(ph) * Math.cos(th), Math.cos(ph) * 0.8 + 0.2, Math.sin(ph) * Math.sin(th)).normalize(), cutD + r() * 0.15]);
  }
  const p = g.attributes.position, v = new THREE.Vector3();
  const o1 = r() * 10, o2 = r() * 10, sx = 0.85 + r() * 0.35, sz = 0.85 + r() * 0.3;
  for (let k = 0; k < p.count; k++) {
    v.fromBufferAttribute(p, k);
    const n = vnoise(v.x * 1.3 + o1, v.z * 1.3 + v.y * 0.7 + o2);
    v.multiplyScalar(0.86 + n * 0.28);
    for (const [pn, d] of planes) { const e = v.dot(pn) - d; if (e > 0) v.addScaledVector(pn, -e * 0.97); }
    v.x *= sx; v.z *= sz; v.y *= squash;
    if (v.y < -0.32) v.y = -0.32 + (v.y + 0.32) * 0.15;
    p.setXYZ(k, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * 苔石材质。moss/snow 是全局默认；实例化时可带 aMoss 每实例苔量（0..1）
 * 颜色：受光面暖灰白，背光面偏冷蓝紫；顶面苔绿渐变，边缘碎；笔触条纹
 */
export function stoneMaterial({ moss = 1, snow = 0.6, instanced = false, tint = 1 } = {}) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const U = {
    uLit: u3(PAL.stoneLit), uShade: u3(PAL.stoneShade), uCool: u3(PAL.stoneCool),
    uMossL: u3(PAL.mossL), uMossD: u3(PAL.mossD), uSnow: u3(PAL.snowA),
    uMoss: { value: moss }, uSnowAmt: { value: snow }, uTint: { value: tint },
  };
  m.userData.U = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vOP; varying vec3 vWN; varying float vMossI;
        ${instanced ? 'attribute float aMoss;' : ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        {
          mat3 im = mat3(modelMatrix);
          #ifdef USE_INSTANCING
            im = mat3(modelMatrix) * mat3(instanceMatrix);
            vOP = position + instanceMatrix[3].xyz * 1.7;
          #else
            vOP = position + modelMatrix[3].xyz * 1.7;
            im = transpose(inverse(im));   // [resize·r12] 苔石调了宽 / 高（不等比）：朝上的苔、雪按逆转置后的法线算；等比时方向不变
          #endif
          vWN = normalize(im * objectNormal);
          vMossI = ${instanced ? 'aMoss' : '1.0'};
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vOP; varying vec3 vWN; varying float vMossI;
        uniform vec3 uLit, uShade, uCool, uMossL, uMossD, uSnow; uniform float uMoss, uSnowAmt, uTint;
        ${GLSL_NOISE}`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec3 wn = normalize(vWN);
        float up = wn.y;
        float n = fbm(vOP.xz * 1.8 + vOP.y * 1.3);
        float st = vnoise(rot2(vOP.xz + vOP.zy * 0.7, 0.8) * vec2(2.5, 11.0)) * 0.6 + vnoise(rot2(vOP.xy, -0.5) * vec2(3.0, 13.0)) * 0.4;
        vec3 c = mix(uShade, uLit, smoothstep(-0.2, 0.55, up + (st - 0.5) * 0.35));
        c = mix(c, uCool, smoothstep(0.1, -0.7, up) * 0.7);
        c *= 0.88 + 0.22 * st;
        float mossAmt = uMoss * vMossI;
        float mn = fbm(vOP.xz * 2.6 + vOP.y * 1.3);
        float moss = smoothstep(0.5, 0.68, up + (mn - 0.5) * 0.75 - (1.0 - mossAmt) * 0.45) * step(0.01, mossAmt);
        vec3 mc = mix(uMossD, uMossL, smoothstep(0.3, 0.9, up) * (0.55 + 0.45 * mn));
        c = mix(c, mc, moss);
        float sn = smoothstep(0.8, 0.9, up + (n - 0.5) * 0.3) * uSnowAmt;
        c = mix(c, uSnow, sn);
        diffuseColor.rgb = c * uTint;
      `);
  };
  m.customProgramCacheKey = () => 'stone' + (instanced ? 'i' : '');
  return m;
}

// ———————————————————— 岩壁石块 / 池边圆枕石（第二轮：软多面体 + 三级明暗 + 水彩斑驳） ————————————————————
//
// 造型：「软多面体」——若干切平面 (n, h) 的 p-范数并：f(d) = (Σ max(0, n·d/h)^p)^(1/p)，表面点 = d / f(d)。
// p 大 → 平切面 + 窄倒角（岩壁石块，p≈7）；p 小 → 圆枕（池边石，p≈3）。切平面就是「大切面」，p 控制倒角宽。
// 着色：光量先压成三级（暗 / 中 / 亮，交界偏硬），再叠水彩斑驳（只调明度 ±半档）、石脚压暗、顶面软边苔斑。

/** 软多面体：planes = [[nx,ny,nz,h], …]（n 不必归一），p 指数，seg 细分，lump 低频起伏幅度 */
function softPoly(planes, p, seg, lump, seed) {
  const r = rng(seed);
  const P = planes.map(([x, y, z, h]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l, h]; });
  let g = new THREE.BoxGeometry(2, 2, 2, seg, seg, seg);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.attributes.position, v = new THREE.Vector3(), o1 = r() * 10, o2 = r() * 10;
  for (let k = 0; k < pos.count; k++) {
    v.fromBufferAttribute(pos, k).normalize();
    let s = 0;
    for (const [x, y, z, h] of P) { const d = (x * v.x + y * v.y + z * v.z) / h; if (d > 0) s += Math.pow(d, p); }
    const f = Math.pow(s, 1 / p);
    const n = 1 + lump * (vnoise(v.x * 1.7 + o1, v.z * 1.7 + v.y * 1.3 + o2) - 0.5);
    v.multiplyScalar(n / f);
    pos.setXYZ(k, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}
/** 盒子支撑距离：半尺寸 (a,b,d) 的盒在方向 n 上的支撑，减 cut 得到倒角切平面 */
const chamf = (a, b, d, x, y, z, cut) => { const l = Math.hypot(x, y, z); return [x, y, z, (a * Math.abs(x) + b * Math.abs(y) + d * Math.abs(z)) / l - cut]; };

/**
 * 岩壁石块模块：单位尺寸 x∈[-.5,.5]（沿墙）、y∈[0,1]（底边对齐）、z 前方 = 朝外
 * 五种：0 方块、1 前倾斜顶（顶切面朝前上，最亮一块大）、2 圆钝、3 高瘦尖肩、4 侧斜顶
 */
const BLOCK_KINDS = [
  { d: 0.34, lean: 0.16, p: 22, top: [0, 1, 0], ch: [[0, 1, 1, 0.13], [-1, 1, 0, 0.07], [1, 1, 0, 0.1], [-1, 0, 1, 0.09], [1, 0, 1, 0.06], [0, 1, -1, 0.06], [1, 1, 1, 0.12]] },
  { d: 0.34, lean: 0.1, p: 22, top: [0, 1, 0.45], ch: [[-1, 1, 0, 0.08], [1, 1, 0, 0.06], [-1, 0, 1, 0.12], [1, 0, 1, 0.08], [-1, 1, 1, 0.1]] },
  { d: 0.36, lean: 0.12, p: 11, top: [0, 1, 0.1], ch: [[0, 1, 1, 0.16], [-1, 1, 0, 0.14], [1, 1, 0, 0.12], [-1, 0, 1, 0.14], [1, 0, 1, 0.12]] },
  { d: 0.32, lean: 0.2, p: 22, top: [0, 1, 0], ch: [[0, 1, 1, 0.2], [-1, 1, 0, 0.2], [1, 1, 0, 0.16], [-1, 0, 1, 0.08], [1, 0, 1, 0.1], [0, 1, -1, 0.1]] },
  { d: 0.34, lean: 0.14, p: 16, top: [0.38, 1, 0.12], ch: [[0, 1, 1, 0.1], [-1, 1, 0, 0.12], [1, 0, 1, 0.13], [-1, 0, 1, 0.06], [-1, -0.4, 1, 0.08]] },
];
export const BLOCK_N = BLOCK_KINDS.length;
function blockGeo(kind, seed) {
  const K = BLOCK_KINDS[kind], a = 0.5, b = 0.5, d = K.d, r = rng(seed);
  const j = () => (r() - 0.5) * 0.04;
  const planes = [
    [K.top[0], K.top[1], K.top[2], chamf(a, b, d, ...K.top, 0)[3]],
    [0, -1, 0, b],
    [0, -K.lean, 1, d * 0.98],          // 正面下缘内收：上宽下窄，整体略向外倾
    [0, 0, -1, d],
    [-1, 0, 0, a + j()], [1, 0, 0, a + j()],
  ];
  for (const [x, y, z, c] of K.ch) planes.push(chamf(a, b, d, x, y, z, c + j()));
  // 再加两刀随机斜切（朝上 / 朝前半球），切面大小不一
  for (let k = 0; k < 2; k++) {
    const th = r() * Math.PI * 2, el = 0.2 + r() * 0.9;
    planes.push(chamf(a, b, d, Math.cos(th) * Math.cos(el), Math.sin(el), Math.abs(Math.sin(th)) * Math.cos(el) + 0.2, 0.06 + r() * 0.1));
  }
  const g = softPoly(planes, K.p, 12, 0.025, seed);
  g.computeBoundingBox();
  const bb = g.boundingBox, p = g.attributes.position;
  const sx = 1 / (bb.max.x - bb.min.x), cx = (bb.max.x + bb.min.x) / 2, sy = 1 / (bb.max.y - bb.min.y);
  for (let k = 0; k < p.count; k++) { p.setX(k, (p.getX(k) - cx) * sx); p.setY(k, (p.getY(k) - bb.min.y) * sy); }
  g.computeVertexNormals();
  return g;
}
/** 五种模块（各自一个几何，按模块分批画） */
export function blockGeos(seed = 5) {
  const gs = [];
  for (let k = 0; k < BLOCK_N; k++) gs.push(blockGeo(k, seed + k * 17));
  return gs;
}

/** 池边圆枕石：三种，各自一个几何；x≈±1.1、z≈±0.95、y∈[0,≈0.72] */
export const PILLOW_N = 3;
export function pillowGeos(seed = 3) {
  const out = [];
  for (let v = 0; v < PILLOW_N; v++) {
    const r = rng(seed + v * 31), a = 1.0 + r() * 0.15, b = 0.36 + r() * 0.06, d = 0.85 + r() * 0.12;
    const tx = (r() - 0.5) * 0.3, tz = (r() - 0.5) * 0.3;
    const planes = [
      [tx, 1, tz, chamf(a, b, d, tx, 1, tz, 0)[3]], [0, -1, 0, b],
      [1, 0, 0, a], [-1, 0, 0, a], [0, 0, 1, d], [0, 0, -1, d],
      chamf(a, b, d, 1, 0, 1, 0.25 + r() * 0.15), chamf(a, b, d, -1, 0, 1, 0.2 + r() * 0.15),
      chamf(a, b, d, 1, 0, -1, 0.2 + r() * 0.15), chamf(a, b, d, -1, 0, -1, 0.25 + r() * 0.15),
      chamf(a, b, d, 0, 1, 1, 0.1 + r() * 0.08), chamf(a, b, d, 1, 1, 0, 0.08 + r() * 0.08),
    ];
    const g = softPoly(planes, 2.6 + r() * 0.6, 10, 0.07, seed + v * 31);
    g.computeBoundingBox();
    const y0 = g.boundingBox.min.y, p = g.attributes.position;
    for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) - y0);
    g.computeVertexNormals();
    out.push(g);
  }
  return out;
}

// —— 水彩斑驳：canvas 生成一张可平铺的灰度图（中灰 0.5 上叠深浅色块，色块边缘略深，像颜料在边上积起来） ——
let _mottle = null;
export function mottleTexture() {
  if (_mottle) return _mottle;
  const S = 256, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, S, S);
  const r = rng(77);
  const blob = (x, y, rad, light, a) => {
    const pts = [], M = 14, o = r() * 10;
    for (let k = 0; k < M; k++) { const t = (k / M) * Math.PI * 2; const rr = rad * (0.72 + 0.5 * vnoise(Math.cos(t) * 1.3 + o, Math.sin(t) * 1.3)); pts.push([Math.cos(t) * rr * (0.8 + r() * 0.1), Math.sin(t) * rr]); }
    const v = light ? 255 : 0;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const cx = x + ox, cy = y + oy;
      if (cx + rad * 1.4 < 0 || cx - rad * 1.4 > S || cy + rad * 1.4 < 0 || cy - rad * 1.4 > S) continue;
      g.beginPath();
      pts.forEach(([px, py], k) => { const X = cx + px, Y = cy + py; if (k) g.lineTo(X, Y); else g.moveTo(X, Y); });
      g.closePath();
      g.fillStyle = `rgba(${v},${v},${v},${a})`; g.fill();
      g.strokeStyle = `rgba(0,0,0,${a * 0.6})`; g.lineWidth = 1.5 + rad * 0.04; g.stroke();
    }
  };
  g.filter = 'blur(3px)';
  for (let k = 0; k < 26; k++) blob(r() * S, r() * S, 30 + r() * 40, r() < 0.55, 0.1 + r() * 0.08);
  g.filter = 'blur(1.5px)';
  for (let k = 0; k < 70; k++) blob(r() * S, r() * S, 8 + r() * 16, r() < 0.5, 0.08 + r() * 0.08);
  g.filter = 'none';
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  _mottle = tex;
  return tex;
}
const MOTTLE_GLSL = /* glsl */ `
  uniform sampler2D uMottle;
  float mottleAt(vec3 p, vec3 n, float s){
    vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z);
    return texture2D(uMottle, p.zy * s).r * w.x + texture2D(uMottle, p.xz * s + 0.37).r * w.y + texture2D(uMottle, p.xy * s + 0.61).r * w.z;
  }`;

// 共用：世界坐标、世界法线
const WORLD_VERT = /* glsl */ `
  {
    vec4 wp = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      wp = instanceMatrix * wp;
    #endif
    wp = modelMatrix * wp; vWP = wp.xyz;
    vWN = normalize((vec4(transformedNormal, 0.0) * viewMatrix).xyz);
  }`;

/** 灰模：关贴图、关苔，只剩光照（需在 applyRamp 之后，片元里有 vShadeW/vShadeN） */
export const GREY_POST = /* glsl */ `
  #ifdef ROW_SOIL
  if (uGrey > 0.5) {
    float gL = uAmb + shadeMoon(normalize(vShadeN), 0.0) - uShadowDrop * (1.0 - shadeShadow());
    gl_FragColor.rgb = vec3(clamp(0.06 + 0.85 * gL, 0.0, 1.0));
  }
  #endif`;

/** 三级明暗：t = 受光量（0..1，含阴影），返回色阶上的位置；交界偏硬但不锯齿 */
const BANDS_GLSL = /* glsl */ `
  float band3(float t, float l0, float l1, float l2, float t1, float t2){
    float l = mix(l0, l1, smoothstep(t1 - 0.03, t1 + 0.03, t));
    return mix(l, l2, smoothstep(t2 - 0.03, t2 + 0.03, t));
  }`;

function stoneShell(m, U, vertExtra, varyings) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 aInst; varying vec3 vWP; varying vec3 vWN; varying vec4 vInst; ${varyings}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvInst = aInst; ${vertExtra}`)
      .replace('#include <project_vertex>', '#include <project_vertex>' + WORLD_VERT);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWP; varying vec3 vWN; varying vec4 vInst; ${varyings}
        uniform float uGrey;
        ${GLSL_NOISE}
        ${MOTTLE_GLSL}
        ${BANDS_GLSL}`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vec3(0.5);')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' + GREY_POST);
  };
}

/**
 * 岩壁 / 岛缘石块材质（岩壁行 ROW.CLIFF）：
 *  三级明暗（背光深紫 / 侧光中紫 / 顶切面亮），水彩斑驳 ±半档，石脚压暗，顶面软边苔斑（冬夜偏青），雪区顶面换雪行
 *  aInst = (模块号, 随机, 苔量, 雪量)
 */
export function blockMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const U = { uGrey: LABB.grey, uMottle: { value: mottleTexture() } };
  m.userData.U = U;
  stoneShell(m, U, 'vY = position.y;', 'varying float vY;');
  m.customProgramCacheKey = () => 'block2';
  applyRamp(m, ROW.STONE, { veg: 0, lumK: 0, noPatch: true, surface: /* glsl */ `
    {
      float up = nW.y;
      float shw = shadeShadow();
      vec3 kd = normalize(vec3(uMoonDir.x * 1.5, uMoonDir.y * 0.75, uMoonDir.z * 1.5));
      float t = (0.5 + 0.5 * dot(nW, kd)) * mix(0.55, 1.0, shw) + 0.14 * smoothstep(0.6, 0.92, up) * shw;
      float mt = mottleAt(vWP, nW, 0.85) - 0.5;
      float lv = band3(t + mt * 0.14, 0.2, 0.4, 0.7, 0.5, 0.8) + (t - 0.6) * 0.14;
      lv += mt * 0.34 + (vInst.y - 0.5) * 0.07;
      lv -= (1.0 - smoothstep(0.0, 0.32, vY)) * 0.11 * (1.0 - smoothstep(0.4, 0.8, up));
      lv += shadePools(vShadeW);
      sc = shadeRamp(ROW_STONE, lv);
      // 顶面软边苔斑：只长在朝上的切面，边缘一圈软过渡；冬夜取苔行偏青的低段
      float mn = fbm(vWP.xz * 4.2 + vWP.y * 2.3 + vInst.y * 9.0) + mt * 0.7;
      float moss = smoothstep(0.52, 0.64, mn + smoothstep(0.6, 0.95, up) * 0.35 - 0.22 - (1.0 - vInst.z) * 0.5) * smoothstep(0.55, 0.8, up);
      sc = mix(sc, shadeRamp(ROW_MOSS, 0.46 + (lv - 0.5) * 0.5 + mt * 0.12), moss * 0.75);
      float sn = vInst.w * smoothstep(0.5, 0.75, up + mt * 0.5);
      sc = mix(sc, shadeRamp(ROW_SNOW, 0.1 + t * 0.35 + mt * 0.2 + shadePools(vShadeW)), sn);
    }` });
  return m;
}

/**
 * 冬夜石材质（第三轮：岛缘、台地石、池边石、跌水石同一家族）：
 * 三色块（受光暖灰 / 过渡中灰 / 背光冷蓝灰），交界偏硬；水彩斑驳只调明度；顶上软边苔斑（偏青的黄绿）；雪区顶面雪帽；石脚压暗。
 * aInst = (随机, 模块号, 苔量, 雪量)
 */
export function pillowMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const U = { uGrey: LABB.grey, uMottle: { value: mottleTexture() } };
  m.userData.U = U;
  stoneShell(m, U, 'vLY = position.y;', 'varying float vLY;');
  m.customProgramCacheKey = () => 'stone3';
  applyRamp(m, ROW.STONE, { veg: 0, lumK: 0, noPatch: true, surface: /* glsl */ `
    {
      float up = nW.y;
      float shw = shadeShadow();
      vec3 kd = normalize(vec3(uMoonDir.x * 1.6, uMoonDir.y * 0.6, uMoonDir.z * 1.6));
      float t = (0.5 + 0.5 * dot(nW, kd)) * mix(0.5, 1.0, shw) + 0.08 * smoothstep(0.4, 0.9, up) * shw;
      float mt = mottleAt(vWP, nW, 1.1) - 0.5;
      float tt = t + mt * 0.1;
      float pool = shadePools(vShadeW);
      float ri = (vInst.x - 0.5) * 0.05;
      vec3 cD = shadeRamp(ROW_STONE, 0.22 + (tt - 0.3) * 0.16 + mt * 0.2 + pool + ri);
      vec3 cM = shadeRamp(ROW_STONE, 0.49 + (tt - 0.5) * 0.16 + mt * 0.22 + pool + ri);
      vec3 cL = shadeRamp(ROW_STONE, 0.71 + (tt - 0.8) * 0.2 + mt * 0.2 + pool + ri);
      sc = mix(cD, cM, smoothstep(0.46, 0.52, tt));
      sc = mix(sc, cL, smoothstep(0.76, 0.82, tt));
      // 石脚压暗（局部 y 低处、朝侧面的面）
      sc *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.22, vLY)) * (1.0 - smoothstep(0.3, 0.8, up));
      float mn = fbm(vWP.xz * 3.6 + 5.0 + vInst.x * 7.0) + mt * 0.8;
      float moss = smoothstep(0.55, 0.67, mn + smoothstep(0.3, 0.9, up) * 0.3 - 0.1 - (1.0 - vInst.z) * 0.45) * smoothstep(0.2, 0.55, up);
      sc = mix(sc, shadeRamp(ROW_STONEMOSS, 0.5 + (tt - 0.7) * 0.3 + mt * 0.2 + pool), moss * 0.72 * (1.0 - vInst.w));
      float sn = vInst.w * smoothstep(0.45, 0.7, up + mt * 0.5);
      sc = mix(sc, shadeRamp(ROW_SNOW, 0.12 + t * 0.35 + mt * 0.2 + pool), sn);
    }` });
  return m;
}

/**
 * 圆钝大石（台地边、岛缘、跌水台阶）：与池边圆枕石同一造型法（软多面体 p≈3），六种比例。
 * 单位尺寸：x∈[-.5,.5]（沿墙）、y∈[0,1]、z∈[-.5,.5]（+z 朝外）。4、5 号是平顶石板（跌水台阶用）。
 */
export const BOULDER_N = 6;
export const BOULDER_SLABS = [4, 5];
export function boulderGeos(seed = 11) {
  const SH = [
    { a: 1.0, b: 0.7, d: 0.85, p: 4.6, lump: 0.07 },      // 敦实
    { a: 1.05, b: 0.55, d: 0.9, p: 3.2, lump: 0.08 },     // 矮枕
    { a: 0.82, b: 0.86, d: 0.8, p: 5.0, lump: 0.06 },     // 高圆块
    { a: 1.0, b: 0.75, d: 0.82, p: 6.5, lump: 0.05 },     // 带切面的方圆
    { a: 1.1, b: 0.62, d: 0.95, p: 4.6, lump: 0.04, flat: true },   // 平顶石板
    { a: 1.0, b: 0.7, d: 1.0, p: 4.2, lump: 0.05, flat: true },
  ];
  const out = [];
  for (let v = 0; v < SH.length; v++) {
    const S = SH[v], r = rng(seed + v * 53), { a, b, d } = S;
    const tx = S.flat ? (r() - 0.5) * 0.06 : (r() - 0.5) * 0.35, tz = S.flat ? 0.04 : (r() - 0.5) * 0.3;
    const planes = [
      [tx, 1, tz, chamf(a, b, d, tx, 1, tz, 0)[3]], [0, -1, 0, b],
      [1, 0, 0, a], [-1, 0, 0, a], [0, 0, 1, d], [0, 0, -1, d],
      chamf(a, b, d, 1, 0, 1, 0.22 + r() * 0.18), chamf(a, b, d, -1, 0, 1, 0.2 + r() * 0.18),
      chamf(a, b, d, 1, 0, -1, 0.2 + r() * 0.15), chamf(a, b, d, -1, 0, -1, 0.22 + r() * 0.15),
      chamf(a, b, d, 0, 1, 1, (S.flat ? 0.05 : 0.1) + r() * 0.1), chamf(a, b, d, 1, 1, 0, 0.06 + r() * 0.1), chamf(a, b, d, -1, 1, 0, 0.05 + r() * 0.1),
    ];
    // 一两刀随机斜切：大切面，让圆石有「一块受光平面」
    for (let k = 0; k < (S.flat ? 1 : 3); k++) {
      const th = r() * Math.PI * 2, el = 0.35 + r() * 0.7;
      planes.push(chamf(a, b, d, Math.cos(th) * Math.cos(el), Math.sin(el), Math.abs(Math.sin(th)) * Math.cos(el) * 0.8 + 0.2, 0.08 + r() * 0.1));
    }
    const g = softPoly(planes, S.p + r() * 0.4, 12, S.lump, seed + v * 53);
    // 圆身上削出两三个大平切面（受光的那一块平面就是参考石头的「亮面」）：切面平、边只软一格
    {
      const pos = g.attributes.position, q = new THREE.Vector3();
      const cutN = S.flat
        ? [[0, 1, 0.05, 0.14]]
        : [[(r() - 0.5) * 0.6, 1, 0.35 + r() * 0.4, 0.2 + r() * 0.1], [r() < 0.5 ? -1 : 1, 0.35 + r() * 0.3, 0.7 + r() * 0.3, 0.15 + r() * 0.08], [(r() - 0.5) * 2, 0.2 + r() * 0.5, 1, 0.1 + r() * 0.08], [r() < 0.5 ? -1 : 1, 0.1, -0.2 + r() * 0.4, 0.08 + r() * 0.06]];
      for (const [x, y, z, frac] of cutN) {
        const n = new THREE.Vector3(x, y, z).normalize();
        let sup = -1e9;
        for (let k = 0; k < pos.count; k++) sup = Math.max(sup, q.fromBufferAttribute(pos, k).dot(n));
        const d = sup * (1 - frac);
        for (let k = 0; k < pos.count; k++) {
          q.fromBufferAttribute(pos, k);
          const e = q.dot(n) - d;
          if (e > 0) { q.addScaledVector(n, -e * 0.97); pos.setXYZ(k, q.x, q.y, q.z); }
        }
      }
      g.computeVertexNormals();
    }
    g.computeBoundingBox();
    const bb = g.boundingBox, p = g.attributes.position;
    const sx = 1 / (bb.max.x - bb.min.x), cx = (bb.max.x + bb.min.x) / 2, sy = 1 / (bb.max.y - bb.min.y), sz = 1 / (bb.max.z - bb.min.z), cz = (bb.max.z + bb.min.z) / 2;
    for (let k = 0; k < p.count; k++) p.setXYZ(k, (p.getX(k) - cx) * sx, (p.getY(k) - bb.min.y) * sy, (p.getZ(k) - cz) * sz);
    g.computeVertexNormals();
    out.push(g);
  }
  return out;
}
