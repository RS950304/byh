// 立件构件库：程序化部件 → 一个网格、一个材质（规范见 立件规范.md）
//
// 一件立件 = 若干部件，每个部件带「着色属性」，最后合成一个 BufferGeometry、一次绘制。
//   aTone = (色阶行 row, 光量偏移 ofs, 积雪接收 snow 0..1, 高光 gloss 0..1)
//   aFx   = (自发光 glow ≥0, 条纹坐标 stripe（0 = 无）, 摆动权重 sway 0..1, 摆动类型 1 摆锤 / 2 布料 / 3 铰链 / 4 迸散)
//   aPivot= 摆动支点（立件本地坐标）；铰链 = 转轴上一点（绕本地 x 轴）；迸散 = 这一片的中心
// 第六轮 M2（D1）：状态只改参数——每件实例可以有自己的材质对象（propMaterial 的 instance 选项），缓存键相同、共用一份程序。
//   uHinge 铰链角（kind 3，礼物盒盖）、uBurst 迸散进度 0..1（kind 4，彩纸；1 = 静止原位）、uFloat = (幅度, 角速度, 相位)（整件上下浮，星星）、
//   uFace = (开, 附加角)（整件绕本地 y 轴转向相机，阴影里朝月光；星星）、uGlowK 自发光倍率（默认 1）、uGlowTone 自发光色调 0 暖 → 1 冷白（星星、冷光点亮的植物）。默认值下画面与原来逐像素相同。
// 颜色全部来自 shade.js 的色阶：部件只给「行 + 偏移」，不写颜色常量。
// 接触暗部（球与球相接、贴地）在建模时按距离烘进 ofs（顶点插值即软边 AO）。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeVertices } from '../mergeVerts.js';   // [p24·加载] three 原版的同式快算（逐位相同）
import { applyRamp, ROW, BRUSH, BRUSH_GLSL, SHADE } from '../shade.js';

export { ROW };

// —— 着色：硬一点的明暗交界 + 硬表面高光 + 积雪帽 + 条纹 + 内部暖光 + 自发光 ——
const PROP_VERT_PARS = /* glsl */ `
attribute vec4 aTone; attribute vec4 aFx; attribute vec3 aPivot;
varying vec4 vTone; varying vec4 vFx; varying vec3 vObj; varying vec3 vObjN; varying vec3 vInnerW;
uniform float uShadeTime; uniform vec4 uInner;
uniform float uHinge, uBurst; uniform vec3 uFloat; uniform vec2 uFace;
`;
// 顶点运动（主着色和阴影深度共用）：摆锤 / 布料 / 铰链 / 迸散 / 整件浮动。改 transformed，铰链与迸散也转 objectNormal
const PROP_MOVE = /* glsl */ `
if (aFx.z > 0.0) {
  float ph = modelMatrix[3].x * 1.7 + modelMatrix[3].z * 2.3;
  float t = uShadeTime;
  vec2 ang = aFx.w < 1.5
    ? vec2(sin(t * 1.55 + ph), sin(t * 1.13 + ph * 1.3)) * 0.035                       // 摆锤：整体刚性小摆
    : vec2(sin(t * 2.9 + ph + position.y * 5.0), 0.6 * sin(t * 2.1 + ph * 0.7)) * 0.16; // 布料：越远越飘
  ang *= aFx.z;
  vec3 d = transformed - aPivot;
  float cx = cos(ang.x), sx = sin(ang.x); d = vec3(d.x, cx * d.y - sx * d.z, sx * d.y + cx * d.z);
  float cz = cos(ang.y), sz = sin(ang.y); d = vec3(cz * d.x - sz * d.y, sz * d.x + cz * d.y, d.z);
  transformed = aPivot + d;
}
if (aFx.w > 2.5 && aFx.w < 3.5) {          // 铰链（礼物盒盖）：绕过 aPivot 的本地 x 轴转 uHinge（负 = 前沿抬起）
  float ch = cos(uHinge), shh = sin(uHinge);
  vec3 d = transformed - aPivot;
  transformed = aPivot + vec3(d.x, ch * d.y - shh * d.z, shh * d.y + ch * d.z);
  objectNormal = vec3(objectNormal.x, ch * objectNormal.y - shh * objectNormal.z, shh * objectNormal.y + ch * objectNormal.z);
}
if (aFx.w > 3.5 && uBurst < 0.999) {      // 迸散（彩纸）：每片从原点抛出、边飞边翻，uBurst = 1 时正好落在原位
  float b = clamp(uBurst, 0.0, 1.0);
  float h = fract(sin(dot(aPivot, vec3(12.99, 78.23, 37.71))) * 43758.55);
  vec3 ax = normalize(vec3(h - 0.5, 0.6, fract(h * 7.13) - 0.5));
  float a = (1.0 - b) * (8.0 + 6.0 * h), ca = cos(a), sa = sin(a);
  vec3 d = transformed - aPivot;
  d = d * ca + cross(ax, d) * sa + ax * dot(ax, d) * (1.0 - ca);
  objectNormal = objectNormal * ca + cross(ax, objectNormal) * sa + ax * dot(ax, objectNormal) * (1.0 - ca);
  vec3 c = aPivot * b;
  c.y = aPivot.y * b + 4.0 * b * (1.0 - b) * (0.3 + 0.35 * h);
  transformed = c + d * (0.35 + 0.65 * b);
}
if (uFace.x > 0.5) {                       // 整件绕本地 y 轴转向相机（星星：怎么摆都不侧身）+ uFace.y（过线自转）+ 缓慢左右摆
  vec3 co = transpose(mat3(modelMatrix)) * (cameraPosition - modelMatrix[3].xyz);
  float fa = atan(co.x, co.z) + uFace.y + 0.28 * sin(uShadeTime * 0.7 + modelMatrix[3].x * 2.1 + modelMatrix[3].z);
  float cf = cos(fa), sf = sin(fa);
  transformed = vec3(cf * transformed.x + sf * transformed.z, transformed.y, -sf * transformed.x + cf * transformed.z);
  objectNormal = vec3(cf * objectNormal.x + sf * objectNormal.z, objectNormal.y, -sf * objectNormal.x + cf * objectNormal.z);
}
if (uFloat.x > 0.0) {                      // 整件浮动（星星）：相位取世界位置，同屏几颗不同步
  transformed.y += uFloat.x * sin(uShadeTime * uFloat.y + uFloat.z + modelMatrix[3].x * 1.3 + modelMatrix[3].z * 0.7);
}
`;
const PROP_VERT = /* glsl */ `
vTone = aTone; vFx = aFx; vObj = position; vObjN = objectNormal;
vInnerW = (modelMatrix * vec4(uInner.xyz, 1.0)).xyz;
` + PROP_MOVE;
const PROP_FRAG_PARS = /* glsl */ `
varying vec4 vTone; varying vec4 vFx; varying vec3 vObj; varying vec3 vObjN; varying vec3 vInnerW;
uniform vec4 uInner; uniform float uGlowK, uGlowTone; uniform float uPoolSelf, uTerm, uFloor, uGain, uMottle, uBands; uniform vec3 uBandLv; uniform vec2 uBandAt; uniform vec3 uShadeTint;
uniform float uBrushTile, uBrushAng, uBrushJit, uBrushStroke, uBrushDry, uBrushDryLift, uBrushTintMot; uniform vec4 uBrushTemper;
`;
// 片元：接在 applyRamp 的 L0 之后（L0 已含 环境 + 月光 + 阴影 + 灯池）
const PROP_SURFACE = /* glsl */ `
{
  float row = floor(vTone.x + 0.5);
  float nd = dot(nW, uMoonDir);
  // 笔触（物体空间三平面，见 shade.js BRUSH_GLSL）：R 大块水彩、G 短笔触、B 干笔
  vec3 bb = brushTri(vObj, normalize(vObjN), uBrushTile, uBrushAng);
  // 明暗交界收硬，且交界线由笔触决定（参考片的交界是一笔一笔画出来的，不是平滑渐变）
  // 受光面 = 一档平台 + 一点连续（读形），背光面 = 低平台（色阶暗端，蓝紫）
  float lit = brushTerm(nd - 0.02, bb, uBrushJit, 0.045);
  float band = mix(uFloor, 0.62 + 0.38 * clamp(nd, 0.0, 1.0), lit);
  float moonH = uMoonK * uGain * mix(clamp((nd + 0.45) / 1.45, 0.0, 1.0), band, uTerm);
  float L = L0 - shadeMoon(nW, 0.0) + moonH - shadePools(vShadeW) * (1.0 - uPoolSelf) + vTone.y;
  // 大块水彩斑驳只调明度（在色块化之前加：斑驳把三色块的分界推得不规则，块内仍平）
  L += brushMottle(bb, uMottle, 0.0);
  // 内部暖光（灯笼里的光照到框、顶盖内侧）：只照朝向光源的面
  float inner = 0.0;
  if (uInner.w > 0.0) {
    vec3 dl = vInnerW - vShadeW; float di = length(dl);
    inner = uInner.w * (1.0 - smoothstep(0.0, 0.55, di)) * clamp(dot(nW, dl / max(di, 1e-3)) * 0.8 + 0.3, 0.0, 1.0);
  }
  L += inner;
  // 色块化：把连续光量压成 暗/中/亮 三块（交界软而清楚），参考片石头的「三色块」做法
  if (uBands > 0.0) {
    float Lb = uBandLv.x + (uBandLv.y - uBandLv.x) * smoothstep(uBandAt.x - 0.025, uBandAt.x + 0.025, L)
                         + (uBandLv.z - uBandLv.y) * smoothstep(uBandAt.y - 0.025, uBandAt.y + 0.025, L);
    L = mix(L, Lb + (L - (uBandAt.x + uBandAt.y) * 0.5) * 0.25, uBands);
  }
  // 块内的短笔触（方向性，幅度小：看得见笔，不成噪点）
  L += (bb.g - 0.5) * uBrushStroke;
  sc = shadeRamp(row, L);
  // 背光面染色：暗面往另一行（如 ROCK 的深紫）偏，参考片暗面是紫不是灰
  // 染色量随大块斑驳起伏（暗部里一块紫、一块蓝，像水彩叠色）
  float tintM = clamp(1.0 + (bb.r - 0.5) * 2.0 * uBrushTintMot, 0.0, 1.6);
  if (uShadeTint.y > 0.0) sc = mix(sc, shadeRamp(uShadeTint.x, L + uShadeTint.z), clamp(uShadeTint.y * tintM, 0.0, 1.0) * (1.0 - lit) * step(abs(row - ROW_SNOW), 0.1));
  // 冷暖交替：受光面偶尔借暖行色相、背光面偶尔借冷行（明度不变）
  sc = brushTemper(sc, L, lit, bb, uBrushTemper);
  // 条纹（围巾）：第二行 DRY（米白，比 WHITE 暖，不跳）
  if (vFx.y > 0.001) {
    float f = fract(vFx.y);
    float st = smoothstep(0.0, 0.07, f) * (1.0 - smoothstep(0.43, 0.5, f));
    sc = mix(sc, shadeRamp(ROW_DRY, L + 0.06), st);   // 米白条
  }
  // 积雪帽：朝上的面 + 软边噪声，雪行偏亮一档
  if (vTone.z > 0.001) {
    float cap = vTone.z * smoothstep(0.5, 0.78, nW.y + (sh_fbm(vObj.xz * 11.0 + vObj.y * 4.0) - 0.5) * 0.3 + (bb.g - 0.5) * 0.5);
    sc = mix(sc, shadeRamp(ROW_SNOW, L + 0.16 - inner * 0.3), cap);
  }
  // 硬表面高光：月光半程向量，颜色取本行亮端；灯笼里的光也给一个暖高光
  if (vTone.w > 0.001) {
    vec3 vv = normalize(cameraPosition - vShadeW);
    vec3 hv = normalize(vv + uMoonDir);
    sc += shadeRamp(row, 0.97) * pow(max(dot(nW, hv), 0.0), 34.0) * 0.30 * vTone.w;
    // 金属/漆面的掠射光泽：只在受光侧的轮廓边上，提一档
    // 掠射光泽被干笔打断（不是一条干净的 CG 轮廓光）
    sc = mix(sc, shadeRamp(row, L + 0.22), pow(1.0 - max(dot(nW, vv), 0.0), 3.0) * 0.55 * vTone.w * (0.3 + 0.7 * lit) * clamp(0.25 + 1.3 * bb.b, 0.0, 1.2));
    if (uInner.w > 0.0) {
      vec3 hl = normalize(vv + normalize(vInnerW - vShadeW));
      sc += shadeRamp(ROW_BRASS, 1.0) * pow(max(dot(nW, hl), 0.0), 18.0) * 0.5 * vTone.w * smoothstep(1.2, 0.2, length(vInnerW - vShadeW));
    }
  }
  // 干笔擦边：轮廓带断续地往亮一档拖，软化硬边（铁件 0.4–0.6；雪 ≤0.3）
  if (uBrushDry > 0.0) {
    float ndv = abs(dot(nW, normalize(cameraPosition - vShadeW)));
    sc = brushDry(sc, shadeRamp(row, L + uBrushDryLift + 0.1 * lit), ndv, bb, uBrushDry * (1.0 - smoothstep(0.55, 0.85, nW.y)), 0.42);
  }
  // 自发光（灯笼玻璃、火苗）：暖色取 BRASS/FABRIC 行顶端，>1 进泛光；uGlowK 倍率、uGlowTone 往冷白（SNOW 行冷端）偏
  float gx = vFx.x * uGlowK;
  if (gx > 0.001) {
    float fl = mix(1.0 + 0.03 * sin(uShadeTime * 7.3) + 0.02 * sin(uShadeTime * 13.1 + 1.7), 1.0 + 0.05 * sin(uShadeTime * 2.1 + vObj.y * 4.0), uGlowTone);
    vec3 gc = mix(shadeRamp(ROW_FABRIC, 1.0), shadeRamp(ROW_BRASS, 1.0), smoothstep(0.8, 2.2, gx));
    gc = mix(gc, shadeRamp(ROW_SNOW, 0.6), uGlowTone);
    sc = mix(sc, gc * gx * fl, clamp(gx, 0.0, 1.0));
  }
}`;

const _mats = new Map();
/**
 * 立件材质（每种立件一份，所有实例共用一个着色程序）。
 * opts.inner = [x, y, z, 强度]：立件本地坐标的内部暖光（灯笼）
 * opts.poolSelf：自己身上的灯池光保留多少（灯自己的杆子不该被自己的灯池照亮，0.35 左右）
 * opts.term：明暗交界硬度 0..1；opts.floor：背光面月光底（越小背光越暗）；opts.gain：月光增益（拉开受光/背光两档，立件 1.3–1.6）；opts.mottle：大块斑驳幅度（雪 0.08–0.1，铁 0.04）
 * opts.shadeTint = [行, 量, L偏移]：雪的背光面往该行偏（雪人用 ROCK 行 → 紫影）
 * opts.bands：三色块强度 0..1（bandLv 三档光量、bandAt 两个分界），软材质（雪、石）0.5–0.7，铁件 0
 * opts.brush（第三轮·笔触，见 立件规范.md 第 5 节）：
 *   tile 一张笔触贴图覆盖的物体空间尺寸（默认 1.2 ≈ 世界）、ang 竖直面笔向（0 横、1.57 竖）、
 *   jit 交界被笔触推移的幅度（0.2–0.4）、stroke 块内短笔触幅度、dry 干笔擦边量（朝上的面不擦）、dryLift 擦边往亮拖几档、tintMot 暗面染色随斑驳起伏、
 *   temper [暖行, 冷行, 暖量, 冷量]（受光面偶尔偏暖、背光面偶尔偏冷）
 */
export function propMaterial(key, { instance = false, inner = null, poolSelf = 1, term = 0.8, floor = 0.1, gain = 1.3, mottle = 0.04, bands = 0, bandLv = [0.14, 0.36, 0.62], bandAt = [0.25, 0.48], shadeTint = null, brush = {} } = {}) {
  // instance = true：每次返回一个新材质（自己的 uniform，可逐件改状态），程序缓存键与同 key 的共享材质相同 → 共用一份着色程序。
  // 所有 opts 都是 uniform（不烘进着色器），所以同 key 不同 opts 也共用程序。
  if (!instance && _mats.has(key)) return _mats.get(key);
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const U = { uHinge: { value: 0 }, uBurst: { value: 1 }, uFloat: { value: new THREE.Vector3(0, 1, 0) }, uFace: { value: new THREE.Vector2(0, 0) }, uGlowK: { value: 1 }, uGlowTone: { value: 0 }, uInner: { value: new THREE.Vector4(...(inner || [0, 0, 0, 0])) }, uPoolSelf: { value: poolSelf }, uTerm: { value: term }, uFloor: { value: floor }, uGain: { value: gain }, uMottle: { value: mottle }, uBands: { value: bands }, uBandLv: { value: new THREE.Vector3(...bandLv) }, uBandAt: { value: new THREE.Vector2(...bandAt) }, uShadeTint: { value: new THREE.Vector3(...(shadeTint || [0, 0, 0])) } };
  const B = { tile: 1.2, ang: 0.5, jit: 0.3, stroke: 0.05, dry: 0, dryLift: 0.2, tintMot: 0.6, temper: [ROW.PATH, ROW.CLIFF, 0.3, 0.3], ...brush };
  Object.assign(U, BRUSH.uniforms, { uBrushTile: { value: B.tile }, uBrushAng: { value: B.ang }, uBrushJit: { value: B.jit }, uBrushStroke: { value: B.stroke }, uBrushDry: { value: B.dry }, uBrushDryLift: { value: B.dryLift }, uBrushTintMot: { value: B.tintMot }, uBrushTemper: { value: new THREE.Vector4(...B.temper) } });
  m.shadowSide = THREE.DoubleSide;
  m.userData.U = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + PROP_VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + PROP_VERT);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PROP_FRAG_PARS);
  };
  m.customProgramCacheKey = () => 'prop-' + key;
  applyRamp(m, ROW.SNOW, { veg: 0, lumK: 0, noPatch: true, surface: PROP_SURFACE, fragPars: BRUSH_GLSL });
  if (!instance) _mats.set(key, m);
  return m;
}

/**
 * 与 propMaterial 配套的阴影深度材质：阴影跟着铰链、迸散、浮动一起动（摆锤/布料的小摆幅也带上）。
 * 共用 mat 的 uniform 对象（改 mat 的状态，阴影同步）。所有实例同一缓存键 → 一份深度程序。
 */
export function propDepthMaterial(mat) {
  const U = mat.userData.U;
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  d.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uShadeTime: SHADE.uniforms.uShadeTime, uHinge: U.uHinge, uBurst: U.uBurst, uFloat: U.uFloat, uFace: U.uFace });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aFx; attribute vec3 aPivot;
uniform float uShadeTime, uHinge, uBurst; uniform vec3 uFloat; uniform vec2 uFace;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec3 objectNormal = vec3(0.0, 1.0, 0.0);
` + PROP_MOVE);
  };
  d.customProgramCacheKey = () => 'prop-depth-m2';
  return d;
}

// —— 部件收集 ——
export class PropKit {
  constructor() { this.parts = []; }
  /**
   * geo：任意 BufferGeometry（会被转成非索引、去掉 uv）
   * t：{ row, ofs=0, snow=0, gloss=0, glow=0|fn(p), stripe=null|fn(p), sway=0|fn(p), kind=1, pivot=[0,0,0], ao=null|fn(p,n)→ofs增量 }
   * m：可选 Matrix4，把部件摆到立件本地坐标
   */
  add(geo, t, m = null) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (m) g.applyMatrix4(m);
    const P = g.attributes.position, Nn = g.attributes.normal, n = P.count;
    const tone = new Float32Array(n * 4), fx = new Float32Array(n * 4), piv = new Float32Array(n * 3);
    const p = new THREE.Vector3(), nv = new THREE.Vector3();
    const val = (x, d) => (typeof x === 'function' ? x(p, nv) : x ?? d);
    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(P, i); nv.fromBufferAttribute(Nn, i);
      tone[i * 4] = t.row; tone[i * 4 + 1] = val(t.ofs, 0) + (t.ao ? t.ao(p, nv) : 0); tone[i * 4 + 2] = val(t.snow, 0); tone[i * 4 + 3] = val(t.gloss, 0);
      fx[i * 4] = val(t.glow, 0); fx[i * 4 + 1] = val(t.stripe, 0); fx[i * 4 + 2] = val(t.sway, 0); fx[i * 4 + 3] = t.kind ?? 1;
      const pv = t.pivot || [0, 0, 0]; piv[i * 3] = pv[0]; piv[i * 3 + 1] = pv[1]; piv[i * 3 + 2] = pv[2];
    }
    g.setAttribute('aTone', new THREE.BufferAttribute(tone, 4));
    g.setAttribute('aFx', new THREE.BufferAttribute(fx, 4));
    g.setAttribute('aPivot', new THREE.BufferAttribute(piv, 3));
    this.parts.push(g);
    return g;
  }
  /** 只合成几何（同种立件多件共用一份几何时用：上传一次，第二件起不再建模、不再上传。共用的几何不要 dispose） */
  merge() {
    const geo = mergeGeometries(this.parts);
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    return geo;
  }
  /** 合成：一个网格、一个材质 */
  build(material, { cast = true } = {}) {
    const geo = this.merge();
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = cast; mesh.receiveShadow = true;
    return mesh;
  }
}

// —— 几何工具 ——
export const M4 = () => new THREE.Matrix4();
export const TRS = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

/** 平滑法线（去掉接缝重复顶点再算） */
export function smoothNormals(g) {
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  const m = mergeVertices(g, 1e-5);
  m.computeVertexNormals();
  return m;
}

/**
 * 车削：profile = [[r, y], ...]（自下而上），segs 圈数，phase 起始角；
 * mod(theta, r, y) → 半径系数（做凹槽、方截面等）；flat=true 用面法线（铸铁棱面）
 */
export function lathe(profile, segs = 24, { phase = 0, mod = null, flat = false } = {}) {
  const pos = [], idx = [];
  const rows = profile.length;
  for (let i = 0; i < rows; i++) {
    const [r, y] = profile[i];
    for (let k = 0; k < segs; k++) {
      const a = phase + (k / segs) * Math.PI * 2;
      const rr = r * (mod ? mod(a, r, y) : 1);
      pos.push(Math.cos(a) * rr, y, Math.sin(a) * rr);
    }
  }
  for (let i = 0; i < rows - 1; i++) for (let k = 0; k < segs; k++) {
    const a = i * segs + k, b = i * segs + ((k + 1) % segs), c = a + segs, d = b + segs;
    idx.push(a, c, b, b, c, d);
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  if (flat) { g = g.toNonIndexed(); g.computeVertexNormals(); } else g.computeVertexNormals();
  return g;
}

/** 方截面车削的半径系数：segs 取 4 的倍数，r 当作中心到「棱」的距离时用 squareMod */
export const squareMod = (round = 0.15) => (a) => {
  // 超椭圆：round 0 = 正方，1 = 圆
  const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const n = 2 + (1 - round) * 14;
  return 1 / Math.pow(Math.pow(c, n) + Math.pow(s, n), 1 / n) / Math.SQRT2 * (1 + round * 0.414);
};

/** 沿曲线扫掠：截面 = 椭圆（rw 宽、rh 厚，可随 t 变化），扭转 twist(t)；返回带平滑法线的几何 */
export function sweep(curve, { segs = 24, radial = 8, rw = 0.02, rh = null, closed = false, up = new THREE.Vector3(0, 1, 0), twist = null, caps = true } = {}) {
  const pos = [], idx = [];
  const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), c = new THREE.Vector3();
  const prevN = new THREE.Vector3().copy(up);
  const fw = (t) => (typeof rw === 'function' ? rw(t) : rw);
  const fh = (t) => (rh == null ? fw(t) : typeof rh === 'function' ? rh(t) : rh);
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    curve.getPointAt(closed ? t % 1 : t, c); curve.getTangentAt(closed ? t % 1 : t, T);
    // 平行移动坐标系：从上一帧的 N 投影
    N.copy(prevN).addScaledVector(T, -prevN.dot(T));
    if (N.lengthSq() < 1e-6) N.set(1, 0, 0).addScaledVector(T, -T.x);
    N.normalize(); prevN.copy(N);
    B.crossVectors(T, N).normalize();
    const tw = twist ? twist(t) : 0;
    const w = fw(t), h = fh(t);
    for (let k = 0; k < radial; k++) {
      const a = (k / radial) * Math.PI * 2 + tw;
      const x = Math.cos(a) * w, y = Math.sin(a) * h;
      pos.push(c.x + B.x * x + N.x * y, c.y + B.y * x + N.y * y, c.z + B.z * x + N.z * y);
    }
  }
  const ring = segs + 1;
  for (let s = 0; s < segs; s++) for (let k = 0; k < radial; k++) {
    const a = s * radial + k, b = s * radial + ((k + 1) % radial), cc = a + radial, d = b + radial;
    idx.push(a, cc, b, b, cc, d);
  }
  if (caps && !closed) {
    for (const [s, flip] of [[0, true], [segs, false]]) {
      const t = s / segs; curve.getPointAt(t, c);
      const ci = pos.length / 3; pos.push(c.x, c.y, c.z);
      for (let k = 0; k < radial; k++) {
        const a = s * radial + k, b = s * radial + ((k + 1) % radial);
        if (flip) idx.push(ci, a, b); else idx.push(ci, b, a);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  void ring;
  return g;
}

/** 噪声扰动的球（手捏雪球、煤块）：detail 细分级，amp 低频幅度，dents=[[dir, 半径, 深]] 手拍凹痕 */
export function lumpSphere(r, { detail = 4, amp = 0.04, freq = 1.6, seed = 1, dents = [], squashY = 1, flatBottom = null, rand = Math.random } = {}) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const P = g.attributes.position, v = new THREE.Vector3();
  const o = [seed * 1.37, seed * 2.11, seed * 0.73];
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).normalize();
    let k = 1 + amp * (noise3(v.x * freq + o[0], v.y * freq + o[1], v.z * freq + o[2]) * 2 - 1)
      + amp * 0.35 * (noise3(v.x * freq * 3.1 + o[1], v.y * freq * 3.1 + o[2], v.z * freq * 3.1 + o[0]) * 2 - 1);
    for (const [dir, dr, dd] of dents) { const d = v.distanceTo(dir); if (d < dr) { const q = 1 - d / dr; k -= dd * q * q * (3 - 2 * q); } }
    v.multiplyScalar(r * k); v.y *= squashY;
    if (flatBottom != null && v.y < flatBottom) v.y = flatBottom + (v.y - flatBottom) * 0.15;
    P.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  void rand;
  return g;
}

// 3D 值噪声（CPU 建模用）
function h3(x, y, z) { let h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); }
export function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(h3(ix, iy, iz), h3(ix + 1, iy, iz), u), l(h3(ix, iy + 1, iz), h3(ix + 1, iy + 1, iz), u), v),
    l(l(h3(ix, iy, iz + 1), h3(ix + 1, iy, iz + 1), u), l(h3(ix, iy + 1, iz + 1), h3(ix + 1, iy + 1, iz + 1), u), v), w);
}

/** 平滑接触暗部：离一组球面越近越暗。spheres = [[cx,cy,cz,r]]，k 最大压暗，w 过渡宽度 */
export const contactAO = (spheres, k = 0.2, w = 0.18) => (p) => {
  let a = 0;
  for (const [x, y, z, r] of spheres) {
    const d = Math.hypot(p.x - x, p.y - y, p.z - z) - r;
    if (d < w) a = Math.max(a, 1 - Math.max(0, d) / w);
  }
  return -k * a * a;
};
/** 贴地暗部：离地 h 以内逐渐压暗 */
export const groundAO = (k = 0.15, h = 0.22, y0 = 0) => (p) => { const q = Math.max(0, 1 - (p.y - y0) / h); return -k * q * q; };

/**
 * 几何雪帽：沿车削件朝上的表面（profile 外→内，[r, y]）往上加厚 thick，外沿下垂、半径带噪声起伏。
 * 用于屋顶、帽顶、底座这类大面积朝上的平面（有厚度、有剪影）；细碎朝上面仍用着色遮罩 snow。
 */
export function snowCapLathe(profile, thick, { segs = 40, mod = null, phase = 0, seed = 1, droop = 0.6, top = true } = {}) {
  const [r0, y0] = profile[0];
  const pts = [[r0 + thick * 0.25, y0 - thick * droop], [r0 + thick * 0.35, y0 + thick * 0.15]];
  for (let i = 0; i < profile.length; i++) {
    const [r, y] = profile[i], t = i / Math.max(1, profile.length - 1);
    pts.push([r, y + thick * (0.75 + 0.35 * Math.sin(t * Math.PI))]);
  }
  if (top) { const [rl, yl] = profile[profile.length - 1]; pts.push([rl * 0.5, yl + thick * 1.05], [0, yl + thick * 1.1]); }
  const g = lathe(pts, segs, {
    phase,
    mod: (a, r, y) => (mod ? mod(a, r, y) : 1) * (1 + 0.06 * (noise3(Math.cos(a) * 2.2 + seed, Math.sin(a) * 2.2, y * 6) - 0.5) + 0.03 * Math.sin(a * 7 + seed)),
  });
  return g;
}
