// 地面贴花层：所有「贴地」的演出痕迹画在一个网格上（1 次绘制），网格顶点照地形（水面处取水面高），
// 光照走 lab/shade.js 的色阶（applyRamp：月光、阴影、灯池、亮池都和地面一致），所以贴花的明暗跟着场景走，不自带光。
//
// 画什么（全部由 uniform 驱动，无演出时整层不画）：
//   波前 wave（6 槽）：MELT 融雪退开的湿边 + 琥珀亮线；FERN 霜花蕨叶前沿；ECHO 声纹圈；FLASH 同拍闪。
//   常驻 disc（16 槽）：SPRING 暖意的一小圈春天（亮草 + 小花）；NEAR_MELT 圈边的雪时融时冻；WEDGE 霜花停在半路（扇形蕨叶）；
//                      RIME 植物脚下的霜；ROOT 根旁的草半亮。
//   台地边缘细亮线（N18 常驻）：顶点属性里的台地程度取等值线，只在站了立件的那片台地上。
//   冰、融水、倒影光带本身归 B（terrain.setDerived / setWave / setReflections），这里只画演出的痕迹。
import * as THREE from 'three';
import { E, C, NV, LV } from '../../../lab/terrain.js';
import { applyRamp, ROW } from '../../../lab/shade.js';
import { GRID, GRID_EXT, CELL } from '../contract.js';

export const WAVE = { OFF: 0, MELT: 1, FERN: 2, ECHO: 3, FLASH: 4 };
export const DISC = { OFF: 0, SPRING: 1, NEAR_MELT: 2, WEDGE: 3, RIME: 4, ROOT: 5 };
const NW = 6, ND = 16;

const GLSL = /* glsl */ `
uniform vec4 uW[${NW}]; uniform vec4 uWP[${NW}]; uniform vec3 uWC[${NW}];
uniform vec4 uD[${ND}]; uniform vec4 uDP[${ND}]; uniform vec3 uDC[${ND}];
uniform vec4 uEcho; uniform float uFxT; uniform float uFxFade;
uniform sampler2D uIceTex; uniform float uIceK;
varying vec3 vDW; varying vec2 vDA; varying float vWat;
vec3 fxP = vec3(0.0); float fxA = 0.0; vec3 fxG = vec3(0.0);
float fxSq(float x){ return x * x; }
void fxLay(vec3 c, float a){ a = clamp(a, 0.0, 1.0); fxP = c * a + fxP * (1.0 - a); fxA = a + fxA * (1.0 - a); }
float fxVor(vec2 p){
  vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)); vec2 o = vec2(sh_h12(i + g), sh_h12(i + g + 17.1));
    vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return sqrt(d2) - sqrt(d1);
}
// 蕨叶霜花：以 o 为心往外放射的主脉 + 斜出的羽枝（世界坐标）
float fxFern(vec2 d, float seed){
  float r = length(d) + 1e-4, a = atan(d.y, d.x);
  float n = 11.0;
  float wob = 0.35 * (sh_fbm(d * 1.7 + seed) - 0.5);
  float aa = a * n / 6.28318 + seed + wob;
  float w = abs(fract(aa) - 0.5) * 6.28318 / n * r;           // 到最近主脉的弧距
  float spine = 1.0 - smoothstep(0.008, 0.022, w);
  float lenk = 0.55 + 0.45 * sh_vn(vec2(floor(aa) * 3.1, seed));
  float barb = abs(fract(r * 11.0 - w * 9.0 + seed) - 0.5);    // 羽枝：沿主脉斜出
  float bw = 0.16 * lenk * (0.6 + 0.4 * sh_vn(d * 6.0));
  float b = (1.0 - smoothstep(0.06, 0.16, barb)) * (1.0 - smoothstep(bw * 0.6, bw, w));
  float fine = (1.0 - smoothstep(0.0, 0.05, fxVor(d * 9.0 + seed))) * (1.0 - smoothstep(bw * 0.3, bw * 1.3, w));
  return clamp(max(spine, max(b * 0.85, fine * 0.5)), 0.0, 1.0);
}
void fxPaint(float L0){
  vec2 p = vDW.xz;
  float wat = smoothstep(0.12, 0.45, vWat);
  // 只跟像素位置有关、跟槽无关的噪声提到循环外（同样的表达式，结果不变）；同一槽里的蕨叶只算一次。
  // 原因（P2 启动线实测）：Windows 上 ANGLE 把着色器交给 D3D 编译器，循环体里每多一个分支、多一段内联的噪声，编译时间都超线性地涨：
  // 这一个程序以前要 15–22 秒（整个冷启动的瓶颈），这样写之后约 4.5 秒，画面逐像素不变。
  float n5 = sh_fbm(p * 5.0), n6 = sh_fbm(p * 6.0), n7 = sh_fbm(p * 7.0), n8 = sh_fbm(p * 8.0), n9 = sh_fbm(p * 9.0);
  vec2 fc = floor(p * 9.0); vec2 fo = vec2(sh_h12(fc + 3.3), sh_h12(fc + 7.7)) * 0.7 + 0.15;
  float fDot = 1.0 - smoothstep(0.08, 0.13, length(fract(p * 9.0) - fo));
  float fCtr = 1.0 - smoothstep(0.03, 0.06, length(fract(p * 9.0) - fo));
  float glNear = step(0.985, sh_h12(floor(p * 40.0))) * (0.5 + 0.5 * sin(uFxT * 5.0 + sh_h12(floor(p * 40.0) + 2.0) * 30.0));
  float glMelt = step(0.97, sh_h12(floor(p * 34.0)));
  // —— 常驻 disc ——
  for (int k = 0; k < ${ND}; k++) {
    vec4 D = uD[k]; float kind = D.w;
    if (kind < 0.5) continue;
    vec4 Q = uDP[k]; vec3 col = uDC[k];
    vec2 d = p - D.xy; float r = length(d);
    if (r > D.z * 3.0 + 1.5) continue;
    float amp = Q.x;
    if (kind < 1.5) {                       // SPRING：一小圈春天
      float a = atan(d.y, d.x);
      float edge = D.z * (1.0 + 0.22 * (sh_vn(vec2(a * 2.2, 1.7)) - 0.5) + 0.12 * (n7 - 0.5));
      float m = (1.0 - smoothstep(edge * 0.72, edge, r)) * amp;
      if (m <= 0.0) continue;
      fxLay(shadeRamp(ROW_GRASS, L0 + 0.16 + (n9 - 0.5) * 0.18), m * 0.9);
      float fl = step(0.86, sh_h12(fc + Q.w)) * fDot;
      fxLay(mix(col, shadeRamp(ROW_BRASS, L0 + 0.35), fCtr) * (0.55 + 0.6 * clamp(L0 + 0.3, 0.0, 1.0)), fl * m);
      fxG += col * fl * m * 0.05;
    } else if (kind < 2.5) {                // NEAR_MELT：圈边的雪时融时冻
      float m = (1.0 - smoothstep(D.z * 0.45, D.z, r + (n5 - 0.5) * 0.18)) * amp;
      fxLay(shadeRamp(ROW_WATER, L0 * 0.75 + 0.06), m * 0.62);
      fxLay(shadeRamp(ROW_SOIL, L0 * 0.5), m * 0.25 * smoothstep(D.z * 0.5, D.z, r));
      fxG += vec3(1.0, 0.85, 0.6) * glNear * m * 0.6;
    } else if (kind < 4.5) {                // WEDGE / RIME：蕨叶各算一次（种子按种类）
      float fern = fxFern(d, kind < 3.5 ? 1.3 : 4.1);
      if (kind < 3.5) {                     // WEDGE：霜花停在半路（Q.yz 方向，Q.w 长度）
        vec2 dir = normalize(Q.yz + 1e-5);
        float along = dot(d, dir), ac = acos(clamp(along / max(r, 1e-4), -1.0, 1.0));
        float jag = 0.16 * sh_vn(vec2(atan(d.y, d.x) * 6.0, 2.0));
        float wedge = (1.0 - smoothstep(0.55, 0.95, ac)) * (1.0 - smoothstep(Q.w - 0.05, Q.w + jag, r)) * smoothstep(0.12, 0.3, r);
        float f = fern * wedge * amp;
        fxLay(shadeRamp(ROW_SNOW, L0 + 0.22), f * 0.9);
        fxG += vec3(0.7, 0.85, 1.0) * f * 0.06;
      } else {                              // RIME：植物脚下的霜
        float m = (1.0 - smoothstep(D.z * 0.5, D.z, r)) * amp;
        float f = max(fern * 0.8, smoothstep(0.5, 0.75, n8) * 0.6);
        fxLay(shadeRamp(ROW_SNOW, L0 + 0.18), m * f);
      }
    } else if (kind < 5.5) {                // ROOT：根旁的草半亮
      float m = (1.0 - smoothstep(0.0, D.z, r)) * amp;
      fxLay(shadeRamp(ROW_GRASS, L0 + 0.2 + (n8 - 0.5) * 0.15), m * 0.55);
    }
  }
  // —— 波前 wave ——
  for (int k = 0; k < ${NW}; k++) {
    vec4 W = uW[k]; float kind = W.w;
    if (kind < 0.5) continue;
    vec4 Q = uWP[k]; vec3 col = uWC[k];
    vec2 d = p - W.xy; float r = length(d), R = W.z, amp = Q.x;
    if (r > R + 1.0) continue;
    if (kind < 1.5) {                       // MELT：雪从灯脚一圈圈退开，湿边 + 亮线
      float a = atan(d.y, d.x);
      float rr = r + 0.09 * (sh_fbm(vec2(a * 2.5, R * 0.7) + Q.z) - 0.5) + 0.05 * (n6 - 0.5);
      float wet = smoothstep(R - Q.y, R - 0.04, rr) * (1.0 - smoothstep(R - 0.02, R + 0.03, rr));
      fxLay(shadeRamp(ROW_SOIL, L0 * 0.42 - 0.02), wet * 0.72 * min(amp, 1.0));
      float lip = exp(-fxSq((rr - R) / 0.034));
      fxG += col * lip * amp * 0.95;
      fxG += col * 0.05 * amp * (1.0 - smoothstep(0.0, R, r));
      float gl = glMelt * wet;
      fxG += vec3(1.0, 0.9, 0.7) * gl * amp * 0.5;
    } else if (kind < 2.5) {                // FERN：霜花蕨叶前沿
      float jag = 0.18 * sh_fbm(d * 2.2 + Q.z);
      float band = smoothstep(R - Q.y, R - Q.y * 0.4, r) * (1.0 - smoothstep(R - 0.04, R + jag, r));
      float fern = fxFern(d, Q.z);
      float f = fern * band * amp;
      float onw = mix(0.55, 1.0, wat);
      fxLay(shadeRamp(ROW_SNOW, L0 + 0.24), f * 0.92 * onw);
      float tip = exp(-fxSq((r - R - jag * 0.5) / 0.05)) * fern;
      fxG += col * (f * 0.1 + tip * 0.6) * amp;
    } else if (kind < 3.5) {                // ECHO：声纹圈（两道细环）
      float e = exp(-fxSq((r - R) / 0.022)) + 0.55 * exp(-fxSq((r - R * 0.7) / 0.02));
      fxG += col * e * amp;
    } else {                                // FLASH：同拍闪（软圆，Q.y 偏向冰 / 水）
      float m = (1.0 - smoothstep(R * 0.55, R, r)) * amp;
      fxG += col * m * mix(1.0, wat, Q.y) * 0.5;
    }
  }
  // —— 冰边霜（N2 常驻）：沿冰片轮廓一圈蕨叶状的霜，接触边的痕，顺带盖住格子台阶 ——
  if (uIceK > 0.0) {
    float im = texture2D(uIceTex, (p + ${GRID_EXT.toFixed(2)}) / ${(GRID * CELL).toFixed(5)}).r;
    if (im > 0.02 && im < 0.98) {
      float e = abs(im - 0.5 + (sh_fbm(p * 3.1 + 5.0) - 0.5) * 0.42);
      float band = (1.0 - smoothstep(0.05, 0.2, e)) * uIceK;
      float f = max(fxFern(p * 1.0 - floor(p * 1.0) - 0.5, 2.7) * 0.9, smoothstep(0.45, 0.7, sh_fbm(p * 9.0)));
      fxLay(shadeRamp(ROW_SNOW, L0 + 0.2), band * (0.55 + 0.4 * f));
      fxG += vec3(0.75, 0.88, 1.0) * band * f * 0.05;
    }
  }
  // —— 台地边缘细亮线（N18 常驻）——
  if (uEcho.w > 0.0 && vDA.y > 0.01) {
    float e = abs(vDA.x - 0.86) / max(fwidth(vDA.x), 1e-4);
    float line = 1.0 - smoothstep(0.5, 1.6, e);
    fxG += uEcho.rgb * uEcho.w * line * vDA.y;
  }
}
`;

export function createDecal({ scene, terrain }) {
  const M = NV * NV;
  const pos = new Float32Array(M * 3), nor = new Float32Array(M * 3), da = new Float32Array(M * 2), wat = new Float32Array(M);
  for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) { const n = j * NV + i; pos[n * 3] = -E + i * C; pos[n * 3 + 2] = -E + j * C; nor[n * 3 + 1] = 1; }
  const geo = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(pos, 3), aNor = new THREE.BufferAttribute(nor, 3), aDA = new THREE.BufferAttribute(da, 2), aWat = new THREE.BufferAttribute(wat, 1);
  for (const a of [aPos, aNor, aDA, aWat]) a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', aPos); geo.setAttribute('normal', aNor); geo.setAttribute('aDA', aDA); geo.setAttribute('aWat', aWat);
  geo.setIndex(terrain.ground.geometry.index);          // 与地面同一份三角（只含岛内）
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 11);

  const iceData = new Uint8Array(GRID * GRID);
  const iceTex = new THREE.DataTexture(iceData, GRID, GRID, THREE.RedFormat);
  iceTex.magFilter = iceTex.minFilter = THREE.LinearFilter; iceTex.needsUpdate = true;
  const U = {
    uW: { value: Array.from({ length: NW }, () => new THREE.Vector4()) }, uWP: { value: Array.from({ length: NW }, () => new THREE.Vector4()) }, uWC: { value: Array.from({ length: NW }, () => new THREE.Color()) },
    uD: { value: Array.from({ length: ND }, () => new THREE.Vector4()) }, uDP: { value: Array.from({ length: ND }, () => new THREE.Vector4()) }, uDC: { value: Array.from({ length: ND }, () => new THREE.Color()) },
    uEcho: { value: new THREE.Vector4(1, 0.85, 0.55, 0) }, uFxT: { value: 0 },
    uFxFade: { value: 1 },                             // [p21·加载] 整层淡入：预乘输出整体乘它（平时 1，乘 1 结果不变）
    uIceTex: { value: iceTex }, uIceK: { value: 0 },
  };
  const mat = new THREE.MeshLambertMaterial({
    color: 0xffffff, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aDA; attribute float aWat; varying vec3 vDW; varying vec2 vDA; varying float vWat;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvDW = (modelMatrix * vec4(transformed, 1.0)).xyz; vDA = aDA; vWat = aWat;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor = vec4(fxP + fxG, fxA) * uFxFade;\n#include <dithering_fragment>');
  };
  mat.customProgramCacheKey = () => 'fx-decal-v1';
  applyRamp(mat, ROW.SNOW, { veg: 0, lumK: 0, noPatch: true, fragPars: GLSL, surface: 'fxPaint(L0); sc = vec3(0.0);' });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'fx-decal'; mesh.renderOrder = 3; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.visible = false;
  // [p21·加载] 启动一律不等它编（P2 启动线原来只在没在演时不等）：这一个程序在电脑上要编 5–8 秒，是首帧那批里最长的一根。
  //   拆成几个小程序做不到逐像素相同（前一段的辉光会被后一段的透明度压暗），改写表达式也省不下来（p21-load 逐段二分：编译时间摊在整个函数里）。
  //   示范盒 / 礼物盒开着反应时：揭开后先没有这层痕迹，编好后整层 0.8 秒淡入（warmup 放开门控时调 onUngate），淡完和原来一模一样
  mesh.userData.deferCompile = true;
  let fadeT = -1;
  mesh.userData.onUngate = () => { fadeT = 0; U.uFxFade.value = 0; };
  scene.add(mesh);

  // —— 高度跟地形（地形版本变了才拷；水面处取水面高）——
  let ver = -1;
  const echoCell = new Uint8Array(GRID * GRID);
  function syncHeights() {
    const { disp, surf, L, lv, gNor } = terrain;
    const W = L.water, Nn = gNor.array;
    for (let n = 0; n < M; n++) {
      const w = W[n];
      pos[n * 3 + 1] = (w > 0.15 ? Math.max(disp[n], surf[n]) : disp[n]) + 0.012;
      nor[n * 3] = Nn[n * 3]; nor[n * 3 + 1] = Nn[n * 3 + 1]; nor[n * 3 + 2] = Nn[n * 3 + 2];
      wat[n] = w;
      da[n * 2] = lv[n];
    }
    syncEcho();
    aPos.needsUpdate = aNor.needsUpdate = aWat.needsUpdate = true;
    ver = terrain.version;
  }
  function syncEcho() {
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
      const x = -E + i * C, z = -E + j * C;
      const ci = Math.floor((x + GRID_EXT) / CELL), cj = Math.floor((z + GRID_EXT) / CELL);
      const n = j * NV + i;
      da[n * 2 + 1] = ci >= 0 && cj >= 0 && ci < GRID && cj < GRID ? echoCell[cj * GRID + ci] : 0;
    }
    aDA.needsUpdate = true;
  }

  // —— 槽 ——
  const waves = Array.from({ length: NW }, (_, k) => ({ k, on: false, at: 0 }));
  const discs = Array.from({ length: ND }, (_, k) => ({ k, on: false, at: 0 }));
  let tick = 0;
  function take(pool) { let s = pool.find((x) => !x.on); if (!s) s = pool.reduce((a, b) => (b.at < a.at ? b : a)); s.on = true; s.at = ++tick; return s; }
  function handle(slot, Us, kind, o) {
    const [A, B, Cc] = Us;
    const h = {
      slot, alive: true,
      set(q) {
        if (!h.alive || !slot.on) return h;
        if (q.x != null) A[slot.k].x = q.x; if (q.z != null) A[slot.k].y = q.z; if (q.R != null) A[slot.k].z = q.R;
        if (q.amp != null) B[slot.k].x = q.amp; if (q.a != null) B[slot.k].y = q.a; if (q.b != null) B[slot.k].z = q.b; if (q.c != null) B[slot.k].w = q.c;
        if (q.color != null) Cc[slot.k].set(q.color);
        return h;
      },
      free() { if (!h.alive) return; h.alive = false; if (slot.at === h.at) { slot.on = false; A[slot.k].w = 0; } },
    };
    h.at = slot.at;
    A[slot.k].set(o.x ?? 0, o.z ?? 0, o.R ?? 0, kind); B[slot.k].set(o.amp ?? 1, o.a ?? 0, o.b ?? 0, o.c ?? 0); Cc[slot.k].set(o.color ?? '#ffffff');
    return h;
  }

  const api = {
    mesh,
    /** 波前：kind = WAVE.*；o = { x, z, R, amp, a(宽度/偏向), b(种子), c, color }。返回 handle.set(partial) / free() */
    wave(kind, o = {}) { return handle(take(waves), [U.uW.value, U.uWP.value, U.uWC.value], kind, o); },
    /** 常驻：kind = DISC.*；o = { x, z, R, amp, a, b, c, color }（WEDGE / REFLECT：a, b = 方向，c = 长度） */
    disc(kind, o = {}) { return handle(take(discs), [U.uD.value, U.uDP.value, U.uDC.value], kind, o); },
    /** 台地亮线：cells = 要亮的台地格（粗网格格号数组），k 强度 */
    setEcho(cells, k = 0.5, color = '#ffd99a') {
      echoCell.fill(0); for (const n of cells || []) echoCell[n] = 1;
      U.uEcho.value.set(...new THREE.Color(color).toArray(), cells && cells.length ? k : 0);
      syncEcho();
    },
    echoK(k) { if (U.uEcho.value.w > 0 || k === 0) U.uEcho.value.w = k; },
    /** 冰边霜：ice = 每格 0/1（已落定的冰），k = 强度 0..1 */
    setIceEdge(ice, k = 1) {
      let any = false;
      for (let n = 0; n < GRID * GRID; n++) { const v = ice && ice[n] ? 255 : 0; iceData[n] = v; if (v) any = true; }
      iceTex.needsUpdate = true;
      U.uIceK.value = any ? k : 0;
    },
    iceK(k) { if (U.uIceK.value > 0 || k === 0) U.uIceK.value = k; },
    active() { return waves.some((s) => s.on) || discs.some((s) => s.on) || U.uEcho.value.w > 0 || U.uIceK.value > 0; },
    update(dt, t) {
      if (terrain.version !== ver) syncHeights();
      U.uFxT.value = t;
      if (fadeT >= 0) { fadeT += dt; const u = Math.min(1, fadeT / 0.8); U.uFxFade.value = u * u * (3 - 2 * u); if (u >= 1) { fadeT = -1; U.uFxFade.value = 1; } }   // [p21·加载] 门控放开后淡入
      mesh.visible = api.active();
    },
    stats() { return { waves: waves.filter((s) => s.on).length, discs: discs.filter((s) => s.on).length, visible: mesh.visible }; },
    dispose() { scene.remove(mesh); geo.dispose(); mat.dispose(); iceTex.dispose(); },
  };
  syncHeights();
  return api;
}
