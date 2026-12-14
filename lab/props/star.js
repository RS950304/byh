// 星星（第六轮 M2 · D1）：悬浮在离地 1.2 处的五角厚星（每个角两道棱、面微鼓），冷白自发光，缓慢上下浮；
// 地上一圈冷光是它的「投影」，演出的波前从这里推开（userData.groundPoint）。
// 2 次绘制调用（与小灯同）：星体网格（色阶材质，1 个）+ 光（光晕和地上冷光圈合在一个网格里，1 个加色混合）。
// 尺寸（岛直径 14）：星宽 0.84（6%，art.md / 设计稿 §5；立件规范 §2 的 3–4% 是挂件，不是这件）、厚 0.2、星心离地 1.2。
// 状态只改参数：glow（0 平常 → 1 正在点亮/接力：更亮、光晕更大、地上光圈更亮）、float（浮动幅度系数，挂上树顶时 0）、
//              proj（地上光圈 0..1）、lift（星心离地，默认 1.2）。星体始终转向相机（uFace），过线自转一圈 = uFace.y；parts.spin 为虚拟件。
// 12-02 S-p1（R6 / R8，round8 art：冷灰紫哑光的悬浮星是全场最弱的立件）：
//   颜色：平常 = 暖白金（WHITE 顶端 × BRASS 顶端）；silver 1 = 挂上树顶的银白（SNOW 亮段）；gold 1 = 平安夜成立的金（BRASS）。gold 压过 silver。
//   闪烁：光网格里多 3 个十字闪点（同一次绘制），各自错相一闪一闪；twinkle 0..1 = 闪点强度。
//   挂上：ox / oz / lift = 星心在立件本地的位置（由 src/v2/ui/hang.js 每帧按小松的 mounts.top 给），size = 星体缩放（树顶 0.75）。
//   颜色都取色阶行（立件规范 §5.1），着色器扩展的缓存键 '|star:3'，所有星同一份程序（启动预编译覆盖）。
import * as THREE from 'three';
import { PropKit, propMaterial, propDepthMaterial, ROW } from './kit.js';
import { SHADE, rampColor } from '../shade.js';
import { BASE_TOP } from '../terrain.js';   // [fixlight]
import { DOME } from '../dome.js';
// [globe·r12] 光晕按真实罩子裁：水晶球 = 那颗球（球心 DOME.sphere.cy）；老罩形 = 原来的 RD 半球
const GS = DOME.sphere || { cy: 0, R: 7.8 }, RD = GS.R, GCY = BASE_TOP + GS.cy;

export const STAR = { Ro: 0.42, Ri: 0.18, T: 0.1, rim: 0.024, LIFT: 1.2 };
const BOB = { amp: 0.045, speed: 1.1 };
const GLOW_K = [0.85, 1.12];         // 星体自发光倍率：平常 / 接力（平常时星心略进泛光；接力时星心更亮，但角尖不过线，五角形不糊）
const HALO = { size: [0.78, 1.0], k: [0.5, 0.68] };
const DISC = { size: 0.7, k: [0.34, 0.6] };

const _geo = new Map();
function starGeometry(low) {
  const key = low ? 'L' : 'H';
  if (_geo.has(key)) return _geo.get(key);
  const { Ro, Ri, T, rim } = STAR;
  const n = low ? 2 : 4;                      // 每个三角棱面细分
  const out = [];
  for (let k = 0; k < 10; k++) {
    const a = Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? Ri : Ro;
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const kit = new PropKit();
  // 自发光按「星形归一半径」渐变（到外沿的比例，不是圆半径）：亮区是一颗内缩的小星，不是星里一团圆光
  const starR = (x, y) => {
    let a = Math.atan2(y, x) - Math.PI / 2; a = ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const seg = a / (Math.PI / 5), k = Math.floor(seg), f = seg - k;
    const p0 = out[k % 10], p1 = out[(k + 1) % 10];
    // 射线与外沿线段 p0–p1 的交点距离
    const dx = Math.cos(a + Math.PI / 2), dy = Math.sin(a + Math.PI / 2);
    const ex = p1[0] - p0[0], ey = p1[1] - p0[1];
    const den = dx * ey - dy * ex;
    void f;
    return Math.abs(den) < 1e-9 ? Ro : (p0[0] * ey - p0[1] * ex) / den;
  };
  const glow = (p) => { const s = Math.min(1, Math.hypot(p.x, p.y) / starR(p.x, p.y)); return 0.55 + 1.25 * Math.pow(1 - s, 0.9); };   // 外沿 0.55（留受光读棱），星心 1.8
  const BODY = { row: ROW.WHITE, ofs: 0.08, gloss: 0.8, glow };
  // 正反两面：每个棱面（中心—外沿两点）细分成网格、面内平滑、面间硬棱；面中略鼓（手作木星的饱满感）
  for (const sz of [1, -1]) {
    for (let k = 0; k < 10; k++) {
      const A = [0, 0, sz * T], B = [...out[k], sz * rim], C = [...out[(k + 1) % 10], sz * rim];
      const pos = [], idx = [];
      const id = (i, j) => (i * (i + 1)) / 2 + j;
      for (let i = 0; i <= n; i++) for (let j = 0; j <= i; j++) {
        const u = i / n, v = i ? j / i : 0;                 // u: 中心 → 外沿，v: B → C
        const p = [0, 1, 2].map((q) => A[q] + (B[q] + (C[q] - B[q]) * v - A[q]) * u);
        const puff = 0.012 * Math.sin(Math.PI * u) * Math.sin(Math.PI * (i ? j / i : 0.5));
        p[2] += sz * puff;
        pos.push(...p);
      }
      for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
        idx.push(id(i, j), id(i + 1, j), id(i + 1, j + 1));
        if (j < i) idx.push(id(i, j), id(i + 1, j + 1), id(i, j + 1));
      }
      if (sz < 0) for (let q = 0; q < idx.length; q += 3) { const t = idx[q + 1]; idx[q + 1] = idx[q + 2]; idx[q + 2] = t; }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      // 法线朝外校正（正面 +z、反面 −z）
      const N = g.attributes.normal;
      let s = 0; for (let q = 0; q < N.count; q++) s += N.getZ(q);
      if (s * sz < 0) { for (let q = 0; q < idx.length; q += 3) { const t = idx[q + 1]; idx[q + 1] = idx[q + 2]; idx[q + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
      kit.add(g, BODY);
    }
  }
  // 侧边：一圈窄条（星的厚边，暗一档，外沿高光读出厚度）
  {
    const pos = [];
    for (let k = 0; k < 10; k++) {
      const p = out[k], q = out[(k + 1) % 10];
      const a = [p[0], p[1], rim], b = [q[0], q[1], rim], c = [q[0], q[1], -rim], d = [p[0], p[1], -rim];
      pos.push(...a, ...d, ...c, ...a, ...c, ...b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    // 统一朝外
    const P = g.attributes.position, N = g.attributes.normal;
    for (let t = 0; t < P.count; t += 3) {
      const cx = (P.getX(t) + P.getX(t + 1) + P.getX(t + 2)) / 3, cy = (P.getY(t) + P.getY(t + 1) + P.getY(t + 2)) / 3;
      if (N.getX(t) * cx + N.getY(t) * cy < 0) {
        for (const ax of ['X', 'Y', 'Z']) { const v1 = P['get' + ax](t + 1); P['set' + ax](t + 1, P['get' + ax](t + 2)); P['set' + ax](t + 2, v1); }
      }
    }
    g.computeVertexNormals();
    kit.add(g, { ...BODY, ofs: -0.04, glow: (p) => 0.6 * glow(p) });
  }
  const geo = kit.merge();
  _geo.set(key, geo);
  return geo;
}

// —— 光：光晕（面向相机的方片，跟着星浮动）+ 地上冷光圈（平放的方片）合在一个网格里，加色混合 ——
const GLOW_VERT = /* glsl */ `
uniform float uShadeTime, uHaloSize, uDiscSize, uSize, uTwinkle, uSparkSize, uCore; uniform vec3 uFloat, uAt;
attribute vec2 aCorner; attribute float aKind; attribute vec3 aSpark;
varying vec2 vUv; varying float vKind, vTw;
varying vec3 vMv, vDomeC;   // [fixlight] 光晕片元的视空间位置、罩心（视空间）
void main() {
  vUv = aCorner * 0.5 + 0.5; vKind = aKind; vTw = 0.0;
  vDomeC = (viewMatrix * vec4(0.0, ${GCY.toFixed(3)}, 0.0, 1.0)).xyz; vMv = vDomeC;
  float sc = length(modelMatrix[0].xyz);
  if (aKind < 0.5 || aKind > 1.5) {
    vec3 c = uAt;
    c.y += uFloat.x * sin(uShadeTime * uFloat.y + uFloat.z + modelMatrix[3].x * 1.3 + modelMatrix[3].z * 0.7);
    vec4 mv = modelViewMatrix * vec4(c, 1.0);
    if (aKind < 0.5) mv.xy += aCorner * uHaloSize * uSize * sc;
    else if (aKind > 2.5) { mv.xy += aCorner * ${(STAR.Ro * 1.18).toFixed(3)} * uSize * sc * step(0.001, uCore); mv.z += ${(STAR.T * 2.5).toFixed(3)} * uSize * sc; }   // 金星芯：不亮时缩成点；往相机挪过星体前表面（否则被星体自己的深度挡住，只剩一圈边）
    else {
      // 十字闪点：星面上的固定点（星的外半径为单位），各自错相；sin^8 一闪一闪，大部分时间暗着
      float w = max(0.0, sin(uShadeTime * (1.3 + 0.37 * aSpark.z) + aSpark.z * 2.4 + modelMatrix[3].x * 0.9));
      w *= w; w *= w; w *= w;
      vTw = w * uTwinkle;
      mv.xy += (aSpark.xy * ${STAR.Ro.toFixed(3)} + aCorner * (0.16 + 0.22 * w) * uSparkSize) * uSize * sc;
    }
    gl_Position = projectionMatrix * mv;
    vMv = mv.xyz;
  } else {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(uAt.x + aCorner.x * uDiscSize, 0.03, uAt.z + aCorner.y * uDiscSize, 1.0);
  }
}`;
const GLOW_FRAG = /* glsl */ `
uniform sampler2D map; uniform vec3 uColor, uDiscColor, uSparkColor, uCoreColor; uniform float uHaloK, uDiscK, uCore;
varying vec2 vUv; varying float vKind, vTw;
varying vec3 vMv, vDomeC;   // [fixlight]
float sdStar5(vec2 p, float r, float rf) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292);
  const vec2 k2 = vec2(-0.809016994375, -0.587785252292);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
void main() {
  if (vKind > 2.5) {
    // 金星芯（平安夜）：画在罩子玻璃之后（renderOrder 11），不被罩顶的掠射反光洗白；加色叠在星体上 = 实心发亮的金星
    float d = sdStar5((vUv * 2.0 - 1.0) * 1.18, 1.0, ${(STAR.Ri / STAR.Ro).toFixed(3)});
    float a = smoothstep(0.05, -0.05, d) * 0.85 + exp(-max(d, 0.0) * 9.0) * 0.35;
    gl_FragColor = vec4(uCoreColor * uCore, clamp(a, 0.0, 1.0));
    return;
  }
  if (vKind > 1.5) {
    vec2 q = abs(vUv * 2.0 - 1.0);
    float cr = exp(-q.x * 16.0) * (1.0 - q.y) + exp(-q.y * 16.0) * (1.0 - q.x) + 0.6 * exp(-dot(q, q) * 18.0);
    gl_FragColor = vec4(uSparkColor * vTw, clamp(cr, 0.0, 1.0));
    return;
  }
  float a = texture2D(map, vUv).a;
  // [fixlight] 12-03 罩外的黄色光晕之一：挂在靠罩边树顶的星（平安夜金星光晕放大到 ~1.9 倍），面向镜头的光晕片一半伸出玻璃。
  //   光晕是罩里的光：片元离罩心超过玻璃就不画，贴近玻璃淡掉（地上的冷光圈 vKind = 1 不受影响：vMv 取罩心）
  if (vKind < 0.5) a *= 1.0 - smoothstep(${(RD - 0.45).toFixed(3)}, ${(RD - 0.06).toFixed(3)}, length(vMv - vDomeC));
  vec3 c = vKind < 0.5 ? uColor * uHaloK : uDiscColor * uDiscK;
  gl_FragColor = vec4(c, a);
}`;
// 星体着色扩展：颜色从色阶行取（暖白金 / 银白 / 金），替换 kit 的底色与自发光色两处。uStarMix = (silver, gold, 金的自发光增益)
//   金要进泛光（和灯笼玻璃同一档 HDR），否则在默认机位只是一颗米色哑光星（协调人 12-02）
const STAR_FRAG = /* glsl */ `
uniform vec3 uStarMix;
vec3 starBase(float L) {
  vec3 warm = mix(shadeRamp(ROW_WHITE, L + 0.04), shadeRamp(ROW_BRASS, L + 0.1), 0.42);
  vec3 silver = mix(shadeRamp(ROW_SNOW, L + 0.06), shadeRamp(ROW_WHITE, L + 0.1), 0.5);
  vec3 gold = mix(shadeRamp(ROW_BRASS, L + 0.12), shadeRamp(ROW_FABRIC, L + 0.1), 0.18);   // 实心暖金：受光面亮金、暗面仍是金（不发灰）
  return mix(mix(warm, silver, uStarMix.x), gold, uStarMix.y);
}
vec3 starGlow() {
  vec3 warm = mix(shadeRamp(ROW_WHITE, 1.0), shadeRamp(ROW_BRASS, 1.0), 0.5);
  vec3 silver = mix(shadeRamp(ROW_SNOW, 0.7), shadeRamp(ROW_WHITE, 0.96), 0.5);
  vec3 gold = mix(shadeRamp(ROW_BRASS, 0.68), shadeRamp(ROW_FABRIC, 0.96), 0.22);   // 饱和的暖金（自发光 > 1 进泛光）
  return mix(mix(warm, silver, uStarMix.x), gold, uStarMix.y) * (1.0 + uStarMix.z);
}
`;
function starShader(mat) {
  const SU = { uStarMix: { value: new THREE.Vector3(0, 0, 0) } };
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  const must = (str, a, b) => { if (!str.includes(a)) throw new Error('star shader: 找不到 ' + a.slice(0, 50)); return str.replace(a, b); };
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, SU);
    let f = sh.fragmentShader;
    f = must(f, 'void main() {', STAR_FRAG + '\nvoid main() {');
    f = must(f, 'sc = shadeRamp(row, L);', 'sc = starBase(L);');
    f = must(f, 'gc = mix(gc, shadeRamp(ROW_SNOW, 0.6), uGlowTone);', 'gc = starGlow();');
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => prevKey.call(mat) + '|star:3';
  mat.userData.SU = SU;
  return mat;
}
// 三个十字闪点的位置（星面上，星外半径为单位）+ 相位种子：左上角尖、右角尖内侧、星心偏下
const SPARKS = [[-0.62, 0.42, 0.0], [0.7, 0.12, 1.7], [0.08, -0.22, 3.1]];
// 三种颜色（色阶行取，CPU 端给光晕、地上光圈、闪点）
const TINTS = {
  warm: () => rampColor(ROW.WHITE, 1.0).lerp(rampColor(ROW.BRASS, 1.0), 0.5),
  silver: () => rampColor(ROW.SNOW, 0.7).lerp(rampColor(ROW.WHITE, 0.96), 0.5),
  gold: () => rampColor(ROW.BRASS, 0.7).lerp(rampColor(ROW.FABRIC, 0.96), 0.22),
};
let _glowGeo = null;
function glowGeometry() {
  if (_glowGeo) return _glowGeo;
  const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const pos = [], cor = [], kind = [], spk = [], idx = [];
  const R = STAR.Ro;
  // position 只给剪影 / 放置预览 / 包围用（预览把材质换成带 map 的基础材质，看到的是两团柔光，不是方块）
  C.forEach(([x, y]) => { pos.push(x * R, STAR.LIFT + y * R, 0); cor.push(x, y); kind.push(0); spk.push(0, 0, 0); });
  C.forEach(([x, y]) => { pos.push(x * R, 0.03, -y * R); cor.push(x, y); kind.push(1); spk.push(0, 0, 0); });
  idx.push(0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6);
  C.forEach(([x, y]) => { pos.push(x * R, STAR.LIFT + y * R, 0); cor.push(x, y); kind.push(3); spk.push(0, 0, 0); });   // 金星芯（aKind 3）
  idx.push(8, 9, 10, 8, 10, 11);
  SPARKS.forEach((sp, j) => {                  // 十字闪点：面向相机的小方片（aKind 2）
    C.forEach(([x, y]) => { pos.push(sp[0] * R, STAR.LIFT + sp[1] * R, 0); cor.push(x, y); kind.push(2); spk.push(...sp); });
    const o = 12 + j * 4;
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute(cor, 2));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.setAttribute('aSpark', new THREE.Float32BufferAttribute(spk, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  _glowGeo = g;
  return g;
}

/**
 * @param {{ seed?:number, low?:boolean, palette?:number, glowTex:THREE.Texture }} opts  glowTex 必须给（与小灯同一张）
 */
export function buildStar({ seed = 1, low = false, glowTex } = {}) {
  void seed;
  const mat = propMaterial('m2', {
    instance: true, term: 0.8, floor: 0.1, gain: 1.5, mottle: 0.05, bands: 0.45, bandLv: [0.2, 0.4, 0.66], bandAt: [0.28, 0.5],
    // 立件规范 §5.1「星星」：jit .2、dry .4，不再加暖
    brush: { tile: 0.9, ang: 0.5, jit: 0.2, stroke: 0.04, dry: 0.4, dryLift: 0.3, tintMot: 0, temper: [ROW.PATH, ROW.CLIFF, 0.0, 0.35] },
  });
  starShader(mat);
  const U = mat.userData.U, SU = mat.userData.SU;
  U.uGlowTone.value = 1;              // 只用它的「慢呼吸」闪烁（颜色由 starGlow 给，不再往冷灰偏）
  U.uFloat.value.set(BOB.amp, BOB.speed, 0);
  U.uFace.value.set(1, 0);            // 始终正面朝相机（绕自身竖轴），带 ±16° 的慢摆读出厚度；过线自转叠在上面
  const body = new THREE.Mesh(starGeometry(low), mat);
  body.castShadow = true; body.receiveShadow = true;
  body.customDepthMaterial = propDepthMaterial(mat);   // 阴影跟着浮动；阴影里星星朝月光（地上是完整的五角影）
  body.name = 'star';
  body.position.y = STAR.LIFT;

  const gmat = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: glowTex }, uShadeTime: SHADE.uniforms.uShadeTime, uFloat: U.uFloat,
      uAt: { value: new THREE.Vector3(0, STAR.LIFT, 0) }, uHaloSize: { value: HALO.size[0] }, uDiscSize: { value: DISC.size },
      uSize: { value: 1 }, uTwinkle: { value: 1 }, uSparkSize: { value: 1 }, uCore: { value: 0 }, uCoreColor: { value: rampColor(ROW.BRASS, 0.6).lerp(rampColor(ROW.FABRIC, 0.9), 0.2).multiplyScalar(1.25) },   // 星芯取更深一档的金，叠在发光星体上不冲成白
      uColor: { value: new THREE.Color() }, uDiscColor: { value: new THREE.Color() }, uSparkColor: { value: new THREE.Color() },
      uHaloK: { value: HALO.k[0] }, uDiscK: { value: DISC.k[0] },
    },
    vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  gmat.map = glowTex;            // 不参与着色；放置预览（PropPreview._ghost）换基础材质时会拿它当贴图
  const light = new THREE.Mesh(glowGeometry(), gmat);
  light.frustumCulled = false; light.renderOrder = 5; light.name = 'starLight';
  light.castShadow = false; light.receiveShadow = false;

  const g = new THREE.Group();
  g.add(body, light);
  const GU = gmat.uniforms;
  const state = { glow: 0, float: 1, proj: 1, lift: STAR.LIFT, ox: 0, oz: 0, size: 1, silver: 0, gold: 0, twinkle: 1 };
  let flash = 0;
  const mix = (a, b, t) => a + (b - a) * t;
  const T0 = TINTS.warm(), T1 = TINTS.silver(), T2 = TINTS.gold(), _t = new THREE.Color();
  function sync() {
    const t = state.glow, f = flash;
    // 层级（协调人 12-02）：金 = 全盒最亮的焦点（自发光、光晕、闪点都明显加强），银 = 挂上的次一档（略收），平常的暖白金在中间
    const G = state.gold, Sv = state.silver * (1 - G);
    U.uGlowK.value = (mix(GLOW_K[0], GLOW_K[1], t) + 0.35 * f) * (1 - 0.1 * Sv + 0.3 * G);
    GU.uHaloSize.value = mix(HALO.size[0], HALO.size[1], t) * (1 + 0.3 * f) * (1 - 0.1 * Sv + 0.9 * G);
    GU.uHaloK.value = (mix(HALO.k[0], HALO.k[1], t) + 0.35 * f) * (1 - 0.2 * Sv + 1.5 * G);
    GU.uSparkSize.value = 1 + 0.9 * G;
    GU.uCore.value = G;
    light.renderOrder = G > 0.001 ? 11 : 5;          // 金：光晕、闪点、星芯都在罩子（renderOrder 10）之后，透过玻璃仍是全盒最亮的点
    GU.uDiscK.value = mix(DISC.k[0], DISC.k[1], t) * state.proj + 0.12 * f * state.proj;
    U.uFloat.value.x = BOB.amp * state.float;
    body.position.set(state.ox, state.lift, state.oz); body.scale.setScalar(state.size);
    GU.uAt.value.set(state.ox, state.lift, state.oz); GU.uSize.value = state.size;
    GU.uTwinkle.value = state.twinkle * (1.6 - 0.5 * Sv + 2.6 * G + 1.2 * f);
    SU.uStarMix.value.set(state.silver, state.gold, 0.95 * G);
    _t.copy(T0).lerp(T1, state.silver).lerp(T2, state.gold);
    GU.uColor.value.copy(_t); GU.uDiscColor.value.copy(_t); GU.uSparkColor.value.copy(_t).lerp(T1, 0.35 * (1 - G));
    g.userData.lightY = state.lift;
    g.userData.height = state.lift + STAR.Ro * state.size;
  }
  function applyState(partial = {}) {
    Object.assign(state, partial);
    for (const k of ['glow', 'float', 'proj', 'silver', 'gold', 'twinkle']) state[k] = THREE.MathUtils.clamp(state[k], 0, 1);
    sync();
  }
  const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  const actions = {
    /** 过线（≤ 0.6 秒，u 0 → 1，u = 1 复原）：自转一圈 + 闪一下（闪在前 40%，转贯穿全程） */
    cross(u) {
      u = THREE.MathUtils.clamp(u, 0, 1);
      U.uFace.value.y = u >= 1 ? 0 : Math.PI * 2 * ease(u);
      flash = u < 0.4 ? Math.sin(Math.PI * u / 0.4) : 0;
      if (u >= 1) flash = 0;
      sync();
    },
  };
  applyState();

  g.userData.type = 'star';
  g.userData.height = STAR.LIFT + STAR.Ro;
  g.userData.lightY = STAR.LIFT;
  g.userData.groundPoint = [0, 0, 0];          // 波前圆心（立件本地，地面）
  g.userData.parts = { spin: null, proj: null, body };   // spin、proj 是虚拟件：自转 = uFace.y（actions.cross 驱动），地上光圈 = state.proj；body = 星体网格（要整颗挪走时用）
  g.userData.state = state;
  g.userData.applyState = applyState;
  g.userData.actions = actions;
  return g;
}
