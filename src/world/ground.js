// 转盘地表：地面盘（土、积雪、浅水）+ 实例化的宽叶草 + 舞台树桩。全部挂在随转盘旋转的 Group 下。
// 规格见美术圣经 5 节与评审汇总 4.3；四种天气的布局与颜色在 themes.js。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  PAL, R, STAGE_R, SHARED, FIELD_E, mulberry32,
  GLSL_LAMP, GLSL_PULSE, GLSL_SHADOWFIELD, GLSL_HASH, GLSL_OUT, GLSL_EDIT,
} from './shared.js';
import { createToonMaterial, toneGeo } from './materials.js';
import { THEME_LOOKS } from './themes.js';

const FIELD_N = 320;                 // 雪与水的距离场贴图边长
const SD = 0.6;                      // 距离场截断（单位），内正外负
const SNOW_H = 0.12;                 // 雪的厚度；app/pieces.js 的 SNOW_LIFT 与它一致
const SHOULDER = 0.3;                // 雪边圆肩的宽度
const STUMP_R = 0.8, STUMP_H = 0.28;

// —— 雪与水的距离场：圆的并集（软合并），每种天气烘一张，转盘本地坐标 ——
const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };
const cellHash = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
function vnoise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j;
  const u = f * f * (3 - 2 * f), w = g * g * (3 - 2 * g);
  const a = cellHash(i, j), b = cellHash(i + 1, j), c = cellHash(i, j + 1), d = cellHash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
}
const px2u = (i) => ((i + 0.5) / FIELD_N * 2 - 1) * FIELD_E;
function rasterUnion(blobs, k) {
  const out = new Float32Array(FIELD_N * FIELD_N).fill(-2 * SD);
  const cell = (2 * FIELD_E) / FIELD_N;
  for (const [r, deg, cr] of blobs) {
    const a = THREE.MathUtils.degToRad(deg), cx = Math.sin(a) * r, cz = Math.cos(a) * r;
    const m = cr + 2 * SD;
    const i0 = Math.max(0, Math.floor((cx - m + FIELD_E) / cell)), i1 = Math.min(FIELD_N - 1, Math.ceil((cx + m + FIELD_E) / cell));
    const j0 = Math.max(0, Math.floor((cz - m + FIELD_E) / cell)), j1 = Math.min(FIELD_N - 1, Math.ceil((cz + m + FIELD_E) / cell));
    for (let j = j0; j <= j1; j++) {
      const dz = px2u(j) - cz;
      for (let i = i0; i <= i1; i++) {
        const dx = px2u(i) - cx, d = cr - Math.sqrt(dx * dx + dz * dz);
        if (d > -2 * SD) { const n = j * FIELD_N + i; out[n] = smax(out[n], d, k); }
      }
    }
  }
  return out;
}
const fields = new Map();            // 主题下标 → { tex, snow, water, coverage, blade }
function bakeField(index) {
  if (fields.has(index)) return fields.get(index);
  const L = THEME_LOOKS[index];
  const none = !L.snow.blobs.length && !L.snow.inverse;
  const snow = rasterUnion(L.snow.blobs, 0.35), water = rasterUnion(L.water, 0.4);
  const data = new Uint8Array(FIELD_N * FIELD_N * 2);
  let cover = 0, total = 0;
  for (let j = 0; j < FIELD_N; j++) {
    const z = px2u(j);
    for (let i = 0; i < FIELD_N; i++) {
      const x = px2u(i), n = j * FIELD_N + i, r = Math.sqrt(x * x + z * z);
      let d = none ? -2 * SD : (L.snow.inverse ? -snow[n] : snow[n]);
      if (d > -SD) {
        d += (vnoise(x * 1.35 + 3.1, z * 1.35 + 7.7) - 0.5) * 0.2;              // 边线起伏，去掉圆规味
        d = Math.min(d, r - (STAGE_R - 0.1), R - 0.03 - r);                    // 舞台内不积雪；到盘缘收口
      }
      snow[n] = d;
      let w = water[n];
      if (w > -SD) w = Math.min(w + (vnoise(x * 1.8, z * 1.8) - 0.5) * 0.16, r - 1.6, R + 0.2 - r);
      water[n] = w;
      data[n * 2] = THREE.MathUtils.clamp(d / SD * 0.5 + 0.5, 0, 1) * 255;
      data[n * 2 + 1] = THREE.MathUtils.clamp(w / SD * 0.5 + 0.5, 0, 1) * 255;
      if (r < R) { total++; if (d > 0) cover++; }
    }
  }
  const tex = new THREE.DataTexture(data, FIELD_N, FIELD_N, THREE.RGFormat);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const f = { tex, snow, water, coverage: cover / total, blade: null };
  fields.set(index, f);
  return f;
}
function sampleGrid(g, x, z) {
  const u = THREE.MathUtils.clamp((x / FIELD_E * 0.5 + 0.5) * FIELD_N - 0.5, 0, FIELD_N - 1.001), v = THREE.MathUtils.clamp((z / FIELD_E * 0.5 + 0.5) * FIELD_N - 0.5, 0, FIELD_N - 1.001);
  const i = u | 0, j = v | 0, f = u - i, h = v - j, n = j * FIELD_N + i;
  return (g[n] * (1 - f) + g[n + 1] * f) * (1 - h) + (g[n + FIELD_N] * (1 - f) + g[n + FIELD_N + 1] * f) * h;
}
let current = 0;
/** 雪的隆起 0..1（0 表示没有雪），按当前天气的雪场。转盘本地坐标 */
export function snowAt(x, z) {
  if (x * x + z * z > R * R) return 0;
  const d = sampleGrid(bakeField(current).snow, x, z);
  if (d <= 0) return 0;
  const k = 1 - Math.min(d / SHOULDER, 1);
  return 1 - k * k;
}

// 雪 / 水距离场（转盘本地 xz → 内正外负）。换天气时两张之间按噪声参差地过渡。用前先引 GLSL_HASH
const FIELD_U = {
  uFieldA: { value: null }, uFieldB: { value: null }, uFieldMix: { value: 0 },
};
const GLSL_FIELD = /* glsl */ `
uniform sampler2D uFieldA, uFieldB;
uniform float uFieldMix;
float fieldMixAt(vec2 p) { return smoothstep(0.0, 1.0, clamp(uFieldMix * 1.7 - vn(p * 0.9) * 0.7, 0.0, 1.0)); }
vec2 fieldRaw(vec2 p) {
  vec2 uv = p / ${FIELD_E.toFixed(1)} * 0.5 + 0.5;
  vec2 f = texture2D(uFieldA, uv).rg;
  if (uFieldMix > 0.001) f = mix(f, texture2D(uFieldB, uv).rg, fieldMixAt(p));
  return (f - 0.5) * ${(2 * SD).toFixed(2)};
}
float snowH(float d) { float k = 1.0 - clamp(d / ${SHOULDER.toFixed(2)}, 0.0, 1.0); return 1.0 - k * k; }
`;

// 地表颜色（按天气插值，见 themes.js）：键名同 THEME_LOOKS
const LOOK_U = {};
for (const k of ['gNT', 'gNB', 'gNR', 'gFT', 'gFB', 'gFR', 'soil', 'sTop', 'sEdge', 'sDeep', 'sLit', 'sMid']) LOOK_U[k] = { value: THEME_LOOKS[0][k].clone() };
LOOK_U.frostAll = { value: 0 };

// —— 地面盘 ——
function createDisc(quality) {
  const geo = new THREE.RingGeometry(0.001, R, quality === 'low' ? 72 : 144, quality === 'low' ? 24 : 48);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...SHARED, ...FIELD_U,
      uSoil: LOOK_U.soil, uNT: LOOK_U.gNT, uNB: LOOK_U.gNB, uDot: { value: PAL.snow[0] },
      uSTop: LOOK_U.sTop, uSEdge: LOOK_U.sEdge, uSDeep: LOOK_U.sDeep, uSLit: LOOK_U.sLit, uSMid: LOOK_U.sMid,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWp; varying vec2 vL;
      ${GLSL_HASH}
      ${GLSL_FIELD}
      void main() {
        vec3 p = position;
        vec2 f = fieldRaw(p.xz);
        p.y += snowH(f.x) * ${SNOW_H.toFixed(3)} * step(0.0, f.x);
        vL = p.xz;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWp = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSoil, uNT, uNB, uSTop, uSEdge, uSDeep, uSLit, uSMid, uDot;
      varying vec3 vWp; varying vec2 vL;
      ${GLSL_HASH}
      ${GLSL_LAMP}
      ${GLSL_PULSE}
      ${GLSL_SHADOWFIELD}
      ${GLSL_EDIT}
      ${GLSL_FIELD}
      void main() {
        float a = lampAtten(vWp.xz);
        vec4 pl = pointLights(vL);
        float ag = max(a, pl.a * 0.9);
        float k = 0.5 * smoothstep(0.0, 0.2, ag) + 0.5 * smoothstep(0.3, 0.72, ag);
        k = mix(k, 1.0, uAmbLift);
        vec2 F = fieldRaw(vL);
        float aa = max(length(vec2(dFdx(F.x), dFdy(F.x))), 0.004);
        // 土面：平涂，灯下跟着草一起亮起来
        vec3 col = mix(uSoil, mix(uNB, uNT, 0.2), k * 0.9);

        // 地形水：比能摆的水洼浅得多。看得见底下的泥，边缘软软地没进草里，没有亮边；细波纹往岸上推，光斑慢慢流
        float dW = F.y + (vn(vL * 3.1) - 0.5) * 0.12;
        if (dW > -0.3) {
          vec3 mud = mix(vec3(0.026, 0.092, 0.066), vec3(0.135, 0.235, 0.085), k);
          mud *= 0.86 + 0.28 * vn(vL * 6.3);
          col = mix(col, mud, smoothstep(-0.26, 0.02, dW) * 0.75);
          vec3 wat = mix(vec3(0.030, 0.205, 0.225), vec3(0.150, 0.520, 0.430), 0.15 + 0.85 * k);
          vec2 q = vec2(vL.x * 0.8 + vL.y * 0.6, vL.y * 0.8 - vL.x * 0.6);
          float st = vn(vec2(q.x * 1.0 + uTime * 0.16, q.y * 3.2 - uTime * 0.10 + vn(vL * 1.2) * 1.6));
          wat *= 0.90 + 0.22 * smoothstep(0.42, 0.62, st);
          // 一圈圈细波纹：沿岸线的等距线，断断续续，慢慢往岸边走
          float rp = fract(dW * 6.5 + uTime * 0.16 + (vn(vL * 1.7) - 0.5) * 0.9);
          float rl = smoothstep(0.0, 0.10, rp) * (1.0 - smoothstep(0.10, 0.34, rp)) * smoothstep(0.46, 0.60, vn(vL * 2.3 + vec2(uTime * 0.10, 4.0)));
          wat = mix(wat, wat * 1.45 + vec3(0.02, 0.045, 0.04), rl * 0.55);
          wat = mix(wat, uLampCol * 0.85, smoothstep(0.35, 0.95, a) * smoothstep(0.56, 0.74, st) * 0.30);
          wat += pl.rgb * pl.a * 0.10;
          col = mix(col, wat, smoothstep(-0.09, 0.02, dW) * 0.42 + smoothstep(0.0, 0.30, dW) * 0.46);      // 越往中间越像水，最深处也透着底
        }

        // 雪：一层有厚度的板，圆肩，朝灯一侧亮边、背灯一侧暗边
        float d = F.x + (vn(vL * 5.2) - 0.5) * 0.045 + (vn(vL * 13.0) - 0.5) * 0.018;
        float snow = smoothstep(-aa, aa, d);
        if (d > -0.35) {
          float e = 0.07;
          vec2 gd = vec2(fieldRaw(vL + vec2(e, 0.0)).x - fieldRaw(vL - vec2(e, 0.0)).x, fieldRaw(vL + vec2(0.0, e)).x - fieldRaw(vL - vec2(0.0, e)).x) / (2.0 * e);
          float slope = 1.0 - clamp(d / ${SHOULDER.toFixed(2)}, 0.0, 1.0);
          vec2 bg = vec2(vn(vL * 1.5 + vec2(0.25, 0.0)) - vn(vL * 1.5 - vec2(0.25, 0.0)), vn(vL * 1.5 + vec2(0.0, 0.25)) - vn(vL * 1.5 - vec2(0.0, 0.25)));
          // 落位浅坑：草窝场（G 通道）在雪上压出一圈浅坑，坑沿稍鼓
          vec2 uv = vL / ${FIELD_E.toFixed(1)} * 0.5 + 0.5;
          float fe = 3.0 / 512.0;
          float pit = texture2D(uShadowField, uv).g;
          vec2 pg = vec2(texture2D(uShadowField, uv + vec2(fe, 0.0)).g - texture2D(uShadowField, uv - vec2(fe, 0.0)).g,
                         texture2D(uShadowField, uv + vec2(0.0, fe)).g - texture2D(uShadowField, uv - vec2(0.0, fe)).g);
          vec3 nL = normalize(vec3(-gd.x * slope * 1.5 - bg.x * 0.55 + pg.x * 1.2, 1.0, -gd.y * slope * 1.5 - bg.y * 0.55 + pg.y * 1.2));
          float cs = cos(uSpin), sn = sin(uSpin);
          vec3 n = vec3(nL.x * cs + nL.z * sn, nL.y, -nL.x * sn + nL.z * cs);
          vec3 Lv = normalize(uLampPos - vWp);
          vec2 lampL = toLocal(normalize(uLampPos.xz - vWp.xz + vec2(1e-4)));
          float lampTo = dot(-gd, lampL);
          // 月光下的雪：顶面近白，只有边缘一窄条过渡到蓝；背月的坡再深一点；中间几道很淡的风痕
          float mf = dot(n, uMoonDir);
          vec3 sc = mix(uSTop, uSEdge, (1.0 - smoothstep(0.03, 0.22, d)) * 0.8);
          sc = mix(sc, uSDeep, (1.0 - smoothstep(0.18, 0.46, mf)) * 0.70);
          sc = mix(sc, uSEdge, smoothstep(0.56, 0.66, vn(vL * vec2(0.55, 1.5) + 4.0)) * 0.22);
          sc = mix(sc, vec3(1.0), smoothstep(0.62, 0.74, mf) * 0.22);
          // 灯下：两级奶油色。受光取值封在 0.92，多盏灯叠着也不糊成一片白
          float f = clamp((dot(n, Lv) + 0.3) / 1.3, 0.0, 1.0);
          float lit = max(a, pl.a * 0.5);
          float v = min(lit, 0.92) * (0.35 + 0.65 * f);
          sc = mix(sc, uSMid, smoothstep(0.05, 0.30, v));
          sc = mix(sc, uSLit, smoothstep(0.32, 0.72, v));
          sc *= mix(vec3(1.0), vec3(0.95, 0.925, 0.89), smoothstep(0.50, 0.95, max(a, pl.a * 0.8)));
          sc = mix(sc, sc * mix(vec3(1.0), pl.rgb * 1.2, 0.35), pl.a * 0.45);
          // 厚度：圆肩在灯下也分明暗，朝灯一侧一条亮边，背灯一侧一条暗边，贴地一线最暗
          vec3 side = mix(uSDeep, mix(uSDeep, uSLit, 0.45) * vec3(0.95, 0.84, 0.80), smoothstep(0.05, 0.5, lit));
          float sh2 = 1.0 - smoothstep(0.02, 0.17, d);
          sc = mix(sc, side, sh2 * smoothstep(0.25, -0.45, lampTo) * 0.72);
          sc = mix(sc, mix(vec3(0.96, 0.98, 1.0), vec3(1.0, 0.97, 0.88), smoothstep(0.02, 0.3, lit)), (smoothstep(0.02, 0.05, d) - smoothstep(0.07, 0.13, d)) * smoothstep(0.0, 0.5, lampTo) * (0.45 + 0.45 * lit));
          sc = mix(sc, side * 0.86, (1.0 - smoothstep(0.012, 0.045, d)) * 0.62);
          // 针尖闪光：灯扫过时依次亮
          vec2 cell = floor(vL * 11.0);
          float hsh = h21(cell);
          float sp = step(0.955, hsh) * (1.0 - smoothstep(0.0, 0.16, length(fract(vL * 11.0) - 0.5)));
          sp *= smoothstep(0.35, 0.8, a) * smoothstep(0.1, 0.25, d) * (0.5 + 0.5 * sin(uTime * 5.0 + hsh * 90.0));
          sc = mix(sc, vec3(1.0), sp);
          sc = mix(sc, uSEdge, pit * 0.30);
          // 雪边在土上的接触影
          col *= 1.0 - 0.4 * smoothstep(-0.22, 0.0, d);
          col = mix(col, sc, snow);
        }
        float sh = blobShadow(vL);
        col = mix(col, mix(uShadowCol, uSDeep * 1.05, snow * 0.85), sh * mix(0.6, 0.5, snow));
        vec3 pf = pulseField(vL);
        col = mix(col, uSLit, clamp(pf.z, 0.0, 1.0) * 0.35 * (0.3 + 0.7 * snow));
        col *= mix(uAmbTint, uLitTint, smoothstep(0.05, 0.6, ag));
        col = mix(col, uDot, editDot(vL, 0.075));
        gl_FragColor = vec4(col, 1.0);
        ${GLSL_OUT}
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

// —— 草 ——
function bladeGeometry() {
  // 三段六个三角面。x 横向 -0.5..0.5，y 沿叶 0..1，顶端是钝尖（一条短边）
  const rows = [0, 0.34, 0.7, 1.0];
  const pos = [];
  for (const t of rows) pos.push(-0.5, t, 0, 0.5, t, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6, 5, 7, 6]);
  return g;
}

/** 全盘撒草（与天气无关），顺序打乱；哪些叶片在雪里、水里由 bladeStates 按天气算 */
function scatterBlades(target) {
  const rnd = mulberry32(20261125);
  const PER = 5;
  const aRoot = [], aLean = [], aMisc = [];
  const rimArea = Math.PI * (R * R - 7.0 * 7.0);
  const gridArea = Math.PI * 7.0 * 7.0;
  const dens = target / PER / (gridArea + rimArea * 2.2);   // 每平方单位的丛数
  const tries = Math.ceil(dens * 2.2 * Math.PI * R * R);
  for (let i = 0; i < tries; i++) {
    const r = Math.sqrt(rnd()) * (R - 0.02);
    const ang = rnd() * Math.PI * 2;
    const cx = Math.sin(ang) * r, cz = Math.cos(ang) * r;
    const rim = r > 7.0;
    if (!rim && rnd() > 1 / 2.2) continue;
    if (r < STUMP_R + 0.05) continue;
    // 高草只在盘缘最外一圈窄边；其余是修剪过的厚草坪，树桩周围再矮一截（高不过桩面，别遮主角的脚）。盘缘再有十来处高出一截的大丛，打破轮廓
    const tall = rim;
    const clump = rim && vnoise(ang * 3.4 + 11, 2.5) > 0.70;
    let hBase;
    if (rim) hBase = (0.44 + rnd() * 0.22) * (clump ? 1.75 : 1);
    else hBase = (0.255 + rnd() * 0.06) * (0.5 + 0.5 * THREE.MathUtils.smoothstep(r, STUMP_R + 0.1, STUMP_R + 0.75));
    const hue = (rnd() - 0.5) * 2;
    const phase = rnd();
    const n = tall ? PER + 2 : PER;
    for (let b = 0; b < n; b++) {
      const oa = rnd() * Math.PI * 2, od = Math.sqrt(rnd()) * (tall ? 0.16 : 0.13);
      const x = cx + Math.cos(oa) * od, z = cz + Math.sin(oa) * od;
      const rr = Math.hypot(x, z);
      if (rr > R - 0.01 || rr < STUMP_R) continue;
      const tilt = Math.tan(THREE.MathUtils.degToRad(10 + rnd() * 20));   // 向丛外倾 10 到 30 度
      let lx = Math.cos(oa) * tilt, lz = Math.sin(oa) * tilt;
      if (rr < STUMP_R + 0.35) { lx = lx * 0.4 + (x / rr) * 0.6; lz = lz * 0.4 + (z / rr) * 0.6; }      // 桩边的草朝外倒
      if (rim) {                                   // 盘缘：整体朝外探出去，盖住黄铜圈形成毛边
        const k = (clump ? 0.35 : 0.55) + rnd() * 0.5;
        lx = lx * 0.5 + (x / rr) * k; lz = lz * 0.5 + (z / rr) * k;
      }
      const h = hBase * (tall ? 0.68 + rnd() * 0.36 : 0.86 + rnd() * 0.2);
      const w = (0.10 + rnd() * 0.04) * (clump ? 1.25 : 1);
      const yaw = rnd() * Math.PI * 2;
      const bend = (0.2 + rnd() * 0.15) * (rnd() < 0.5 ? -1 : 1);
      const odd = rnd();                           // 少量明显偏黄、偏蓝的叶片
      const hueB = odd < 0.04 ? 2.2 : (odd < 0.08 ? -2.2 : hue + (rnd() - 0.5) * 0.4);
      aRoot.push(x, z, h, w);
      aLean.push(lx, lz, yaw, bend);
      aMisc.push(hueB, rnd(), tall ? 1 : 0, phase + (rnd() - 0.5) * 0.08);
    }
  }
  const n = aRoot.length / 4;
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  for (let i = n - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; const t = order[i]; order[i] = order[j]; order[j] = t; }
  const shuf = (src) => { const o = new Float32Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) o[i * 4 + k] = src[order[i] * 4 + k]; return o; };
  return { root: shuf(aRoot), lean: shuf(aLean), misc: shuf(aMisc), n };
}

/** 一种天气下每片叶子的 [高度倍数, 霜]。0 高度表示不画 */
function bladeStates(master, index) {
  const f = bakeField(index);
  if (f.blade) return f.blade;
  const { root, misc, n } = master;
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = root[i * 4], z = root[i * 4 + 1], rnd = misc[i * 4 + 1], tall = misc[i * 4 + 2] > 0.5;
    const dS = sampleGrid(f.snow, x, z), dW = sampleGrid(f.water, x, z);
    const cl = vnoise(x * 2.6 + 5.3, z * 2.6 + 1.9);          // 成簇用的噪声
    let h = 1, fr = rnd < 0.02 ? 0.5 : 0;
    const rr = Math.hypot(x, z), dIn = rr > 6.9 ? sampleGrid(f.snow, x * 6.85 / rr, z * 6.85 / rr) : -1;
    if (dS > 0.03 || dIn > 0.05) {
      // 雪里只零星戳出几丛；盘缘的高草压掉大半，露出雪的厚边
      h = (cl > 0.89 && dS < 0.3) ? (tall ? 0.6 : 1.1) : 0;
      fr = 0.9;
    } else if (dS > -0.5) {
      const near = 1 - Math.min(1, Math.max(0, (-dS - 0.02) / 0.42));
      if (rnd < 0.2 + 0.75 * near) fr = Math.max(fr, (0.15 + 0.8 * near * near) * (0.75 + 0.4 * rnd));
      if (dS > -0.16) h = tall ? 0.8 : 0.66;                  // 贴着雪边的草矮一截，露出雪的侧面
      if (!tall && dS < -0.10 && cl > 0.74) h = 1.35 + 0.5 * rnd;   // 几簇高草
    }
    if (dW > 0.11) h = 0;
    else if (dW > -0.04) h = rnd < 0.3 - 2.4 * dW ? (tall ? 0.55 : 0.5 + 0.35 * rnd) : 0;      // 浅水里还零星立着草，越深越少：岸是没进去的，不是一条边
    else if (dW > -0.42) { if (cl > 0.70) h *= tall ? 1.2 : 1.5 + 0.6 * rnd; else if (dW > -0.14) h *= 0.7; }
    out[i * 2] = h; out[i * 2 + 1] = fr;
  }
  f.blade = out;
  return out;
}

const BUDGET = { high: 33574, low: 15500 };       // 叶片上限不超过改天气前的实际数量（33574 / 15904）

function createGrass(quality, opts) {
  const cap = opts.blades ?? BUDGET[quality === 'low' ? 'low' : 'high'];
  const master = scatterBlades(cap * 1.22);
  const geo = bladeGeometry();
  const mk = (name, size) => { const at = new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size); at.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, at); return at; };
  const atRoot = mk('aRoot', 4), atLean = mk('aLean', 4), atMisc = mk('aMisc', 4), atSt = mk('aSt', 4);
  let count = 0;
  const uCount = { value: 1 }, uFarView = { value: 0 }, uThin = { value: 1 };      // uThin：低端机降档后留下几成叶片
  let thinTo = 1, thinT = null;
  function applyLod() { geo.instanceCount = Math.ceil(count * Math.min(1, (1.1 - 0.5 * uFarView.value) * uThin.value + 0.1 * (1 - uThin.value))); }
  /** 把天气 a、b 里要画的叶片压紧写进实例缓冲（保持打乱后的顺序，截断前段就是均匀抽稀） */
  function fill(a, b) {
    const A = bladeStates(master, a), B = bladeStates(master, b);
    let m = 0;
    for (let i = 0; i < master.n && m < cap; i++) {
      if (A[i * 2] <= 0 && B[i * 2] <= 0) continue;
      const s4 = i * 4, d4 = m * 4;
      for (let k = 0; k < 4; k++) { atRoot.array[d4 + k] = master.root[s4 + k]; atLean.array[d4 + k] = master.lean[s4 + k]; atMisc.array[d4 + k] = master.misc[s4 + k]; }
      atSt.array[d4] = A[i * 2]; atSt.array[d4 + 1] = A[i * 2 + 1]; atSt.array[d4 + 2] = B[i * 2]; atSt.array[d4 + 3] = B[i * 2 + 1];
      m++;
    }
    count = m;
    uCount.value = Math.max(1, m);
    for (const at of [atRoot, atLean, atMisc, atSt]) { at.clearUpdateRanges(); at.addUpdateRange(0, m * 4); at.needsUpdate = true; }
    applyLod();
  }
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      ...SHARED, ...FIELD_U,
      uNT: LOOK_U.gNT, uNB: LOOK_U.gNB, uNR: LOOK_U.gNR, uFT: LOOK_U.gFT, uFB: LOOK_U.gFB, uFR: LOOK_U.gFR, uFrostAll: LOOK_U.frostAll,
      uFrost: { value: PAL.frost.clone().lerp(new THREE.Color('#ffffff'), 0.45) }, uGlow: { value: PAL.lampCore }, uDot: { value: PAL.snow[0] },
      uWake: { value: 1 },       // 入场时草从伏倒立起：0 伏倒，1 正常
      uCount, uFarView, uThin,
    },
    vertexShader: /* glsl */ `
      attribute vec4 aRoot; attribute vec4 aLean; attribute vec4 aMisc; attribute vec4 aSt;
      uniform float uWake, uCount, uFarView, uFrostAll, uThin;
      varying float vT; varying float vX; varying float vLit; varying vec3 vMisc; varying float vGlow; varying float vSh; varying float vFar; varying float vDark; varying float vEdit; varying vec4 vPL; varying float vPatch; varying float vCon;
      ${GLSL_HASH}
      ${GLSL_LAMP}
      ${GLSL_PULSE}
      ${GLSL_SHADOWFIELD}
      ${GLSL_EDIT}
      ${GLSL_FIELD}
      void main() {
        float t = position.y, x = position.x;
        // 换天气：两种状态之间按噪声参差地长高 / 矮下去
        vec2 st = mix(aSt.xy, aSt.zw, uFieldMix > 0.001 ? fieldMixAt(aRoot.xy) : 0.0);
        float h = aRoot.z * st.x, w = aRoot.w * mix(1.0, 1.6, uFarView) * mix(1.4, 1.0, (uThin - 0.6) / 0.4);
        // 全景抽稀：后四成叶片收掉，宽度补 1.6 倍
        float cut = (1.1 - 0.5 * uFarView) * uThin + 0.1 * (1.0 - uThin);
        h *= 1.0 - smoothstep(cut - 0.1, cut, float(gl_InstanceID) / uCount);
        vec3 rootL = vec3(aRoot.x, 0.0, aRoot.y);
        vec3 rootW = (modelMatrix * vec4(rootL, 1.0)).xyz;
        vec4 fld = texture2D(uShadowField, aRoot.xy / ${FIELD_E.toFixed(1)} * 0.5 + 0.5);
        // 草窝：占地加 0.15 以内压到贴地并向外倒伏，占地以内完全收掉
        vec2 fuv = aRoot.xy / ${FIELD_E.toFixed(1)} * 0.5 + 0.5;
        vec2 ng = vec2(texture2D(uShadowField, fuv + vec2(0.004, 0.0)).g, texture2D(uShadowField, fuv + vec2(0.0, 0.004)).g) - fld.g;
        h = mix(h, min(h, 0.045), smoothstep(0.0, 0.7, fld.g)) * (1.0 - smoothstep(0.8, 0.95, fld.g));
        // 编辑模式：圆点处的草自动压低；高亮格位压出一个落点
        float ed = editDot(aRoot.xy, 0.2);
        float hc = uHiCell.z * (1.0 - smoothstep(0.2, 0.36, distance(aRoot.xy, uHiCell.xy)));
        h *= 1.0 - 0.6 * min(1.0, ed * 4.0) - 0.6 * hc * (1.0 - min(1.0, ed * 4.0));
        vEdit = editDot(aRoot.xy, 0.11);
        float ld = lampDist(rootW.xz);
        vPL = pointLights(aRoot.xy);
        vec2 nl = -ng * 7.0;
        vec2 lean = aLean.xy + nl * min(1.0, 1.3 / max(length(nl), 0.001));
        vec3 pf = pulseField(aRoot.xy);
        lean += pf.xy;                                    // 倒伏波：向外倒约 25 度
        // 风。固定在世界里，从 2 点吹向 8 点；转盘转动时草会依次迎风、背风
        vec2 wd = vec2(-0.866, 0.5);
        float tall = aMisc.z;
        float own = sin(uTime * 2.244 + aMisc.w * 6.283);                     // 周期 2.8 秒，按丛错相位
        float gustPh = (dot(rootW.xz, wd) - uTime * 1.2) * 2.094;              // 波长 3u，速度 1.2u/s
        float gust = 0.5 + 0.5 * sin(gustPh);
        gust *= gust * (0.6 + 0.4 * vn(rootW.xz * 0.35 + vec2(0.0, uTime * 0.1)));
        float amp = (0.08 * own + 0.18 * gust) * (1.0 + 0.5 * tall);
        vec3 windL = transpose(mat3(modelMatrix)) * vec3(wd.x, 0.0, wd.y) * amp;
        // 入场：伏倒
        lean = mix(lean * 2.2 + vec2(0.9, 0.3), lean, uWake);
        h *= mix(0.55, 1.0, uWake);
        vec2 sd = vec2(cos(aLean.z), sin(aLean.z));
        vec2 bd = vec2(-sd.y, sd.x);
        // 叶形：根宽 1，三分之二高度处最宽 1.15，顶端钝尖
        float prof = mix(1.0, 1.15, smoothstep(0.0, 0.6, t)) * (1.0 - 0.88 * smoothstep(0.4, 1.0, t));
        prof *= step(0.02, h);                            // 收掉的叶片不留三角面
        vec3 p = rootL;
        p.xz += sd * x * w * prof;
        p.xz += lean * h * t + bd * aLean.w * h * t * t + windL.xz * h * t * t;
        float lm = min(length(lean), 1.6);
        p.y += h * t * (1.0 - 0.28 * lm * t) + 0.01;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vT = t; vX = x;
        vMisc = vec3(aMisc.x, max(st.y, uFrostAll * (0.35 + 0.65 * h21(aRoot.xy * 5.1))), tall);
        vGlow = pf.z;
        vSh = fld.r;
        // 大色块：周期约 2.2 的低频噪声，一片偏暖黄绿、一片偏冷墨绿
        float pn = vn(aRoot.xy * 0.78 + vec2(3.7, 9.2)) * 0.72 + vn(aRoot.xy * 1.7 + vec2(1.3, 4.4)) * 0.28;
        vPatch = smoothstep(0.34, 0.66, pn);
        // 雪的接触影：贴着雪边暗一圈，背灯的一侧投得更远
        vec2 toLamp = toLocal(normalize(uLampPos.xz - rootW.xz + vec2(1e-4)));
        float dHere = fieldRaw(aRoot.xy).x, dUp = fieldRaw(aRoot.xy + toLamp * 0.24).x;
        vCon = max(smoothstep(-0.16, -0.01, dHere) * 0.45, smoothstep(-0.04, 0.12, dUp)) * (1.0 - smoothstep(0.0, 0.06, dHere));
        // 每片叶子在根部取一次光，再抖一点，让光斑的边被叶片「咬」成手绘的色块边
        vLit = max(lampAttenD(ld) * uLampLevel, vPL.a * 0.9) + (h21(aRoot.xy * 7.3) - 0.5) * 0.10 * (1.0 - 0.5 * uFarView);
        // 触发线：盘心指向提灯的那条半径上一条很淡的亮带，告诉人「这里是唱针」
        float al = dot(rootW.xz, uSpot.zw), pe = dot(rootW.xz, vec2(-uSpot.w, uSpot.z));
        vLit += (1.0 - smoothstep(0.06, 0.26, abs(pe))) * smoothstep(2.0, 2.5, al) * (1.0 - smoothstep(6.9, 7.2, al)) * 0.10 * uLampLevel;
        vFar = smoothstep(1.9, 3.6, ld + (h21(aRoot.yx * 3.1) - 0.5) * 0.8);
        vFar *= (1.0 - vPL.a) * (1.0 - uAmbLift * 2.5);
        vDark = h21(aRoot.xy * 13.7);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uNT, uNB, uNR, uFT, uFB, uFR, uFrost, uGlow, uShadowCol, uAmbTint, uLitTint;
      uniform float uFarView, uAmbLift;
      varying float vT; varying float vX; varying float vLit; varying vec3 vMisc; varying float vGlow; varying float vSh; varying float vFar; varying float vDark; varying float vEdit; varying vec4 vPL; varying float vPatch; varying float vCon;
      uniform vec3 uDot;
      void main() {
        float t = clamp(vT, 0.0, 1.0);
        float far = clamp(vFar, 0.0, 1.0);
        float k = 0.5 * smoothstep(0.0, 0.2, vLit) + 0.5 * smoothstep(0.3, 0.72, vLit);
        k = mix(k, 1.0, uAmbLift);
        vec3 root = mix(uFR, uNR, k), body = mix(uFB, uNB, k), tip = mix(uFT, uNT, k);
        // 灯芯正下方：叶身也亮起来，整片草被照透
        float core = smoothstep(0.72, 0.98, vLit);
        body = mix(body, tip, core * 0.32); root = mix(root, uNB, core * 0.25);
        // 离灯越远亮尖越少，盘面远端沉下去
        tip = mix(tip, body, far * 0.8); body = mix(body, root, far * 0.55);
        // 全景：叶尖高光降到三成、根部不再那么黑，叶片之间的差异收窄，让位给大色块
        tip = mix(tip, body, uFarView * mix(0.70, 0.30, k));
        root = mix(root, body, uFarView * 0.65);
        // 每丛的色相抖动：一些偏黄、一些偏青
        float hue = vMisc.x;
        vec3 warm = vec3(1.16, 1.03, 0.66), cool = vec3(0.74, 0.98, 1.22);
        vec3 jit = mix(vec3(1.0), hue > 0.0 ? warm : cool, min(abs(hue) * 0.42, 0.95) * (1.0 - 0.75 * uFarView));
        // 远处只留很小的亮尖，灯下亮尖占到叶片上半截
        float tipStart = mix(0.62, 0.12, k);
        vec3 col = mix(root, body, smoothstep(0.05, 0.62, t) * (1.0 - 0.4 * vDark * (1.0 - 0.8 * uFarView)));
        col = mix(col, tip, smoothstep(tipStart, 0.98, t));
        col *= jit;
        // 大色块
        vec3 pw = vec3(1.62, 1.28, 0.60), pc = vec3(0.56, 0.78, 1.0);
        col *= mix(vec3(1.0), mix(pc, pw, vPatch), mix(0.95, 0.38, k));
        col = mix(col, uFrost * mix(vec3(0.72, 0.82, 0.98), vec3(1.0), k), clamp(vMisc.y, 0.0, 1.0) * smoothstep(0.52, 0.92, t) * (1.0 - 0.15 * uFarView));
        col = mix(col, mix(col, root, 0.5), 0.22 * step(0.0, vX) * (1.0 - 0.7 * uFarView));     // 叶片对折的两色
        col += vPL.rgb * vPL.a * 0.10 * (0.3 + 0.7 * t);
        col = mix(col, uShadowCol * 0.9, vCon * (0.62 - 0.3 * t));
        col = mix(col, uShadowCol, vSh * 0.66);
        // 草波：暗处往亮的草尖色走（混奶油色会发灰褐），灯下才带暖
        vec3 wave = mix(tip * 1.35 + vec3(0.02, 0.05, 0.03), uGlow, 0.15 + 0.6 * smoothstep(0.1, 0.6, vLit));
        col = mix(col, wave, clamp(vGlow, 0.0, 1.0) * (0.2 + 0.8 * t) * 0.42);
        col *= mix(uAmbTint, uLitTint, smoothstep(0.05, 0.6, vLit));
        col = mix(col, uDot, min(1.0, vEdit) * 0.5);
        gl_FragColor = vec4(col, 1.0);
        ${GLSL_OUT}
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return {
    mesh, fill,
    thin(k) { thinTo = k; thinT = null; },
    /** 每帧：0.8 秒里慢慢收到位 */
    stepThin(t) {
      if (uThin.value === thinTo) return;
      const dt = thinT === null ? 0.016 : Math.min(0.1, Math.max(0, t - thinT)); thinT = t;
      uThin.value = Math.max(thinTo, uThin.value - (dt / 0.8) * 0.4);
      applyLod();
    },
    /** 全景程度 0..1（按镜头距离，world.js 每帧给） */
    setFarView(k) { if (Math.abs(k - uFarView.value) > 1e-3) { uFarView.value = k; applyLod(); } },
  };
}

// —— 舞台树桩 ——
function createStump() {
  const top = [PAL.wood[0], PAL.wood[0].clone().lerp(PAL.wood[1], 0.35), PAL.wood[1]];
  const ringTone = [PAL.wood[1], PAL.wood[1], PAL.wood[2]];
  const side = [PAL.wood[1], PAL.wood[1].clone().lerp(PAL.wood[2], 0.5), PAL.wood[2]];
  const parts = [
    toneGeo(new THREE.CylinderGeometry(STUMP_R * 0.94, STUMP_R * 1.06, STUMP_H, 14, 1, true).translate(0, STUMP_H / 2, 0), side),
    toneGeo(new THREE.CircleGeometry(STUMP_R * 0.94, 14).rotateX(-Math.PI / 2).translate(0, STUMP_H, 0), top),
    toneGeo(new THREE.RingGeometry(STUMP_R * 0.56, STUMP_R * 0.64, 14).rotateX(-Math.PI / 2).translate(0, STUMP_H + 0.004, 0), ringTone),
    toneGeo(new THREE.RingGeometry(STUMP_R * 0.24, STUMP_R * 0.31, 12).rotateX(-Math.PI / 2).translate(0, STUMP_H + 0.004, 0), ringTone),
    // 两条小树根
    toneGeo(new THREE.SphereGeometry(0.2, 7, 5).scale(1.5, 0.6, 0.8).translate(-STUMP_R * 0.95, 0.03, STUMP_R * 0.3), side),
    toneGeo(new THREE.SphereGeometry(0.18, 7, 5).scale(0.8, 0.6, 1.5).translate(STUMP_R * 0.3, 0.03, STUMP_R * 0.98), side),
  ].map((g) => { const ng = g.index ? g.toNonIndexed() : g; ng.deleteAttribute('uv'); return ng; });
  const mesh = new THREE.Mesh(mergeGeometries(parts), createToonMaterial({ night: 0.35 }));
  mesh.name = 'stump';
  return mesh;
}

export const STAGE_TOP_Y = STUMP_H;

export function createGround({ quality, blades }) {
  const group = new THREE.Group();
  group.name = 'ground';
  const disc = createDisc(quality);
  const g = createGrass(quality, { blades });
  const grass = g.mesh;
  const stump = createStump();
  group.add(disc, grass, stump);
  const ground = {
    group, disc, grass, stump,
    get snowCoverage() { return bakeField(current).coverage; },
    setWake(k) { grass.material.uniforms.uWake.value = k; },
    setFarView: g.setFarView,
    /** 低端机降档：草只留 k 成，0.8 秒里收掉 */
    thin: g.thin, stepThin: g.stepThin,
    /** 换天气的雪场：from → to 两张场就位，过渡量由 setFieldMix 推；from === to 表示直接到位 */
    setField(from, to) {
      FIELD_U.uFieldA.value = bakeField(from).tex;
      FIELD_U.uFieldB.value = bakeField(to).tex;
      FIELD_U.uFieldMix.value = 0;
      current = to;
      g.fill(from, to);
    },
    setFieldMix(k) { FIELD_U.uFieldMix.value = k; },
    /** 按天气插值后的颜色（themes.js 的键） */
    setLook(look) { for (const k in LOOK_U) { const v = LOOK_U[k]; if (typeof look[k] === 'number') v.value = look[k]; else v.value.copy(look[k]); } },
    /** 提前烘好一张雪场（空闲时调），换天气就不卡 */
    prebake(i) { bakeField(i); },
    heightAt: () => 0,
  };
  ground.setField(0, 0);
  return ground;
}
