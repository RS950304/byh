// [glass·p26] 玻璃罩质感对比（只截图，不改源码）：在 5210 真实页面里运行时改罩子着色器（字符串替换 + 加 uniform + needsUpdate），
//   背景用二轮选定的候选图（运行时换图，同 p25-bg2/cand.mjs）。
//   node src/v2/shots/p26-glass/glass.mjs [--phone] [--bg=warm_b,window_a,studio_a] [--vars=cur,A,B,C] [--views=wide,near,top] [--bench]
//   产出：docs/玻璃罩质感/raw/<dev>_<bg>_<view>_<var>.jpg + report_<dev>.json（程序数、换着色器的编译耗时、渲染耗时）
//   方案：
//     cur 现状
//     A   物理边缘（不换反射源）：厚玻璃边带（压暗偏青）+ 罩脚厚玻璃（青绿、强折射、上沿一道亮线）+ 顶左亮点换成窗格形 + 极淡污迹
//     B   背景即房间：反射改采当前背景图（视空间：背后半球 = 原图，镜头身后半球 = 同图镜像、压暗），亮处提成 HDR 高光（窗、灯、炉火自己的形状）；
//         手画弧光收到 35%。手机（没有折射的那条分支）也有真反射
//     C   B + A 的厚度 / 罩脚 / 污迹 + 背面内壁反射（远侧内壁再映一次房间，只在罩子上半截、后面暗的地方）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from '../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const OUT = path.join(ROOT, 'docs/玻璃罩质感/raw'); fs.mkdirSync(OUT, { recursive: true });
const PREV = path.join(ROOT, 'assets-src/bg2/prev');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3).split(',').filter(Boolean) : d; };
const phone = process.argv.includes('--phone');
const BGS = arg('bg', ['warm_b', 'window_a', 'studio_a']);
const VARS = arg('vars', ['cur', 'A', 'B', 'C']);
const VIEWS = arg('views', ['wide', 'near', 'top']);
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const SLOTS = ['warm', 'snowfield', 'town', 'table', 'window', 'studio'];
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box; delete demo.codecV;
const PP = (kind, step, rq) => ({ kind, step, rq, yaw: 0 });
const DEMO = encodeBox3({ ...demo, persona: null, props: [...demo.props, PP('lamp', 5, 110), PP('lamp', 13, 100), PP('lamp', 21, 120), PP('guest', 5, 118)] });

// —— 光源卡（方案 C）：每张背景手标的光源 [中心 x, y（0–1，左上原点）, 半宽, 半高, sRGB r, g, b, 强度, 窗格?]
//   自动提取（最亮 1–3% 连通块）在这批手绘背景上不可靠：针织毯、被照亮的墙面和烛火一样亮、炉火反而偏暗（见 docs/玻璃罩质感.html）。合入时放进 look.js BG_CONF.lights
const LIGHTS = {
  warm_b: [[0.895, 0.57, 0.075, 0.04, 255, 150, 60, 6, 0], [0.77, 0.25, 0.012, 0.025, 255, 210, 140, 5, 0], [0.12, 0.17, 0.07, 0.12, 150, 180, 230, 1.2, 1]],
  window_a: [[0.145, 0.55, 0.05, 0.11, 255, 200, 130, 5, 0], [0.805, 0.19, 0.015, 0.02, 230, 235, 255, 4, 0]],
  studio_a: [[0.03, 0.3, 0.05, 0.2, 255, 245, 225, 3, 1], [0.89, 0.37, 0.012, 0.02, 255, 220, 160, 5, 0], [0.25, 0.35, 0.1, 0.2, 255, 240, 215, 0.8, 1]],
  warm_b_v2: [[0.3, 0.15, 0.1, 0.07, 150, 180, 230, 1.2, 1], [0.59, 0.13, 0.012, 0.02, 255, 210, 140, 5, 0], [0.83, 0.42, 0.12, 0.06, 255, 150, 60, 6, 0], [0.88, 0.64, 0.012, 0.02, 255, 210, 140, 4, 0]],
  window_a_v2: [[0.24, 0.73, 0.09, 0.07, 255, 200, 130, 5, 0], [0.79, 0.78, 0.03, 0.04, 255, 190, 120, 3, 0], [0.73, 0.16, 0.012, 0.01, 230, 235, 255, 3, 0]],
  studio_a_v2: [[0.07, 0.37, 0.07, 0.17, 255, 245, 225, 3, 1], [0.78, 0.68, 0.012, 0.02, 255, 220, 160, 5, 0]],
};
// —— 方案参数 ——
const P = {
  cur: null,
  A: { uRoomOn: 0, uHandK: 1, uThick: 1, uFootK: 1, uSmudge: 1, uPane: 1, uInner: 0 },
  B: { uRoomOn: 1, uHandK: 0.6, uThick: 0, uFootK: 0, uSmudge: 0, uPane: 0, uInner: 0 },
  dbg: { uRoomOn: 1, uHandK: 0, uThick: 0, uFootK: 0, uSmudge: 0, uPane: 0, uInner: 0 },
  C: { uCardK: 1, uRoomOn: 1, uHandK: 0.6, uThick: 1, uFootK: 1, uSmudge: 1, uPane: 0, uInner: 1 },
};
// 编译耗时拆分（只量编译，不截图）：在 C 上把某一块改成常量 false（编译器会整块删掉），看省多少
const STRIP = {
  'C-nocard': [['if (uCardK > 0.0) {', 'if (false) {']],
  'C-noinner': [['if (uInner > 0.0) {', 'if (false) {']],
  'C-nosmudge': [['float smr = vnoise(vec2(atan(vOP.z, vOP.x) * 2.2, vOP.y * 0.55)) * 0.65 + vnoise(vec2(atan(vOP.z, vOP.x) * 7.0 + 3.1, vOP.y * 1.9)) * 0.35;', 'float smr = 0.5;']],
  'C-rec': [['if (uInner > 0.0) {', 'if (false) {'], ['float smr = vnoise(vec2(atan(vOP.z, vOP.x) * 2.2, vOP.y * 0.55)) * 0.65 + vnoise(vec2(atan(vOP.z, vOP.x) * 7.0 + 3.1, vOP.y * 1.9)) * 0.35;', 'float smr = 0.5;'], ['if (uPane > 0.0) {', 'if (false) {']],   // 推荐的精简版：去内壁、去污迹
  'C-lean': [['if (uCardK > 0.0) {', 'if (false) {'], ['if (uInner > 0.0) {', 'if (false) {'], ['float smr = vnoise(vec2(atan(vOP.z, vOP.x) * 2.2, vOP.y * 0.55)) * 0.65 + vnoise(vec2(atan(vOP.z, vOP.x) * 7.0 + 3.1, vOP.y * 1.9)) * 0.35;', 'float smr = 0.5;'], ['if (uPane > 0.0) {', 'if (false) {']],
};
for (const k of Object.keys(STRIP)) P[k] = P.C;

// —— 着色器补丁（对原 fragmentShader 做字符串替换；每处都断言命中一次） ——
const DECL = /* glsl */ `
uniform sampler2D uRoom; uniform float uRoomOn, uRoomK, uHotK, uHotT, uHandK, uThick, uFootK, uSmudge, uInner, uPane, uCardK; uniform vec4 uSphW;
uniform vec4 uL[4]; uniform vec4 uLC[4];   // 光源卡：uL = 背景图里的中心 uv、半宽半高；uLC = 颜色（线性）、形状（0 圆 / 1 窗格）
float sdBox2(vec2 p, vec2 b, float r);
// 背景即房间：视空间方向 → 背景图。背后半球（rv.z < 0）= 原图；镜头身后半球 = 同一张图（等于以镜头平面镜像），压暗。
//   只按 rv.xy 取：掠射方向落到图边，左边的窗映在罩子左侧、右边的灯映在右侧。亮处提成 HDR（窗格、灯罩、炉火的形状自己带出来）
vec3 roomAt(vec3 rv){
  vec2 uv = clamp(0.5 + 0.5 * rv.xy * 1.25, 0.0, 1.0);
  vec3 c = texture2D(uRoom, uv).rgb;
  c *= mix(1.0, 0.6, smoothstep(-0.25, 0.25, rv.z));
  float l = max(c.r, max(c.g, c.b));
  float h = max(0.0, l - uHotT) / (1.0 - uHotT);
  vec3 o = (c + c * h * h * uHotK) * uRoomK;
  if (uCardK > 0.0) {
    vec2 u0 = 0.5 + 0.5 * rv.xy * 1.25;
    float side = mix(1.0, 0.2, smoothstep(-0.25, 0.25, rv.z));   // 镜头身后那一份弱一些
    for (int i = 0; i < 4; i++) {
      vec4 L = uL[i]; if (L.z <= 0.0) continue;
      vec2 d = (u0 - L.xy) / L.zw;
      float m;
      if (uLC[i].w > 0.5) {                                   // 窗格：圆角矩形 + 十字窗棂
        float bx = smoothstep(0.12, -0.05, sdBox2(d, vec2(1.0), 0.25));
        float mull = max(smoothstep(0.1, 0.04, abs(d.x)), smoothstep(0.1, 0.04, abs(d.y)));
        m = bx * (1.0 - mull * 0.85);
      } else m = smoothstep(1.0, 0.35, length(d)) + 0.25 * exp(-dot(d, d) * 0.6);   // 灯 / 烛：实心一点 + 一圈柔晕
      o += uLC[i].rgb * m * side * uCardK;
    }
  }
  return o;
}
float sdBox2(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
`;
const PATCHES = [
  ['uniform vec3 uTint, uW, uWR, uWU; uniform float uK, uFrost, uSTime; uniform vec4 uFootWarm;', (s) => s + DECL],
  ['float rr = length(nv.xy), ang = atan(nv.y, nv.x);', (s) => s + `
        vec3 vv = normalize((viewMatrix * vec4(v, 0.0)).xyz);
        vec3 rvv = reflect(-vv, nv);
        float smr = vnoise(vec2(atan(vOP.z, vOP.x) * 2.2, vOP.y * 0.55)) * 0.65 + vnoise(vec2(atan(vOP.z, vOP.x) * 7.0 + 3.1, vOP.y * 1.9)) * 0.35;
        float smg = 1.0 + uSmudge * (smr - 0.5) * 0.7;                       // 污迹：反射强弱一片片不均（±25%）
        float band = smoothstep(0.80, 0.965, rr) * (1.0 - smoothstep(0.978, 0.998, rr)) * uThick;   // 厚玻璃边带
        float footB = smoothstep(0.075, 0.0, vH) * uFootK;                  // 罩脚厚玻璃
        float fl0 = (vH - 0.07) / 0.007; float footLine = exp(-fl0 * fl0) * uFootK;`],
  // 窗格形亮点（只 A 用）
  ['float spot = exp(-ds / 0.0005) + 0.3 * exp(-ds / 0.005);', (s) => s + `
          if (uPane > 0.0) {
            vec2 rad = normalize(vec2(cos(2.02), sin(2.02))), tan2 = vec2(-rad.y, rad.x);
            vec2 q = vec2(dot(sp, tan2), dot(sp, rad));
            float box = smoothstep(0.004, -0.002, sdBox2(q, vec2(0.06, 0.042), 0.008));
            float mull = smoothstep(0.004, 0.0018, abs(q.x)) + smoothstep(0.004, 0.0018, abs(q.y));
            float pane = box * (1.0 - clamp(mull, 0.0, 1.0) * 0.85);
            spot = mix(spot, pane * 1.1 + 0.25 * exp(-ds / 0.006), uPane);
          }`],
  ['vec3 col = mix(uTint, vec3(1.0, 0.96, 0.9), clamp(hl * 2.0 + rimO * 0.7 + foot, 0.0, 1.0));', (s) => `
        a *= mix(1.0, uHandK, uRoomOn);
        a = a * mix(1.0, smg, 0.6) + footLine * 0.22;
        hl += footLine * 0.4;
        ` + s],
  // 精装（电脑）：折射里加厚度边带、罩脚青绿与强压缩
  ['refr *= mix(vec3(1.0), uFootC, clamp(smoothstep(0.05, 0.0, vH) * 0.5 + smoothstep(0.9, 1.0, rr) * 0.25, 0.0, 1.0));', (s) => s + `
          refr *= mix(vec3(1.0), vec3(0.6, 0.74, 0.69), band * 0.75);
          refr *= mix(vec3(1.0), vec3(0.5, 0.7, 0.6), footB * 0.75);`],
  ['vec2 off = -nv.xy * asp * (e * e * uRefr + smoothstep(0.8, 1.0, rr) * uRim) * lat * min(uDomeR, 0.45);', (s) => s + `
          off *= 1.0 + footB * 1.5;`],
  ['vec3 refl = min(textureCubeUV(envMap, uEnvRot * reflect(-v, n), 0.1).rgb * uEnvK * 0.38, vec3(1.2));', (s) => s + `
          if (uRoomOn > 0.5) refl = roomAt(rvv) * uEnvK;
          refl *= smg;`],
  ['refl *= mix(0.06, 1.0, smoothstep(0.3, 0.85, e));', () => 'refl *= mix(uRoomOn > 0.5 ? 0.6 : 0.06, 1.0, smoothstep(0.3, 0.85, e));'],
  ['vec3 g = mix(refr, refl, F) + refl * 0.03;', () => `
          float F2 = 2.0 * F / (1.0 + F);                                     // 薄壳两层面
          vec3 g = uRoomOn > 0.5 ? refr * (1.0 - F2) + refl * F2 : mix(refr, refl, F) + refl * 0.03;
          if (uInner > 0.0) {                                                 // 背面内壁：穿过球心那条弦的出射点再反一次
            vec3 dd = -v, C0 = uSphW.xyz; float tq = 2.0 * dot(C0 - vWP, dd);
            vec3 Q = vWP + dd * tq, nIn = normalize(C0 - Q);
            float c2 = clamp(dot(-dd, nIn), 0.0, 1.0), Fi = 0.04 + 0.96 * pow(1.0 - c2, 5.0);
            float up = smoothstep(0.15, 0.6, (Q.y - C0.y) / uSphW.w);
            float dark = 1.0 - smoothstep(0.04, 0.2, dot(refr, vec3(0.2126, 0.7152, 0.0722)));
            g += roomAt((viewMatrix * vec4(reflect(dd, nIn), 0.0)).xyz) * uEnvK * Fi * (1.0 - F2) * up * dark * uInner;
          }`],
  // 手机（没有折射）：反射按 F 混合（颜色 = 房间、alpha = F），厚度边带 / 罩脚 = 一层压暗的青绿
  ['gl_FragColor = vec4(col, clamp(a * uK, 0.0, 0.82));\n        #endif', () => `
        if (uRoomOn > 0.5 || uThick > 0.0 || uFootK > 0.0) {
          float e2 = 1.0 - ndv, Fm = 0.04 + 0.96 * pow(e2, 5.0); Fm = 2.0 * Fm / (1.0 + Fm);
          vec3 refl = uRoomOn > 0.5 ? roomAt(rvv) * smg * mix(0.6, 1.0, smoothstep(0.3, 0.85, e2)) : vec3(0.0);
          float Fr = Fm * uRoomOn;
          float aB = band * 0.32 + footB * 0.4;
          vec3 cB = vec3(0.035, 0.06, 0.05);
          float A = clamp(a, 0.0, 0.82);
          float At = 1.0 - (1.0 - A) * (1.0 - Fr) * (1.0 - aB);
          vec3 Ct = (col * A + refl * Fr + cB * aB * (1.0 - A)) / max(At, 1e-3);
          if (uInner > 0.0) {
            vec3 dd = -v, C0 = uSphW.xyz; float tq = 2.0 * dot(C0 - vWP, dd);
            vec3 Q = vWP + dd * tq, nIn = normalize(C0 - Q);
            float c2 = clamp(dot(-dd, nIn), 0.0, 1.0), Fi = 0.04 + 0.96 * pow(1.0 - c2, 5.0);
            float up = smoothstep(0.35, 0.75, (Q.y - C0.y) / uSphW.w);
            vec3 ri = roomAt((viewMatrix * vec4(reflect(dd, nIn), 0.0)).xyz) * Fi * up * uInner;
            float ai = clamp(dot(ri, vec3(0.333)), 0.0, 0.5);
            Ct = (Ct * At + ri) / max(At + ai * (1.0 - At), 1e-3); At = At + ai * (1.0 - At);
          }
          gl_FragColor = vec4(Ct, clamp(At * uK, 0.0, 0.95));
        } else gl_FragColor = vec4(col, clamp(a * uK, 0.0, 0.82));
        #endif`],
];
function patchShader(src) {
  let s = src;
  for (const [find, fn] of PATCHES) {
    const n = s.split(find).length - 1;
    if (n !== 1) throw new Error(`patch miss (${n}): ${find.slice(0, 60)}`);
    s = s.replace(find, fn(find));
  }
  return s;
}

const browser = await launch(W, H);
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 400)); });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/v2.html?capture', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 });
const ev = (fn, a) => page.evaluate(fn, a);
await ev(() => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
await ev((c) => window.__v2.applyCode(c), DEMO); await sleep(2600);
await ev(() => { document.getElementById('ui').style.visibility = 'hidden'; });
const report = { dev: D, LOW: await ev(() => window.__v2.LOW), progs0: await ev(() => window.__v2.ctx.renderer.info.programs.length), runs: [] };

// 罩子材质准备：记原着色器、加 uniform、每帧更新球心（世界）
await ev(async () => {
  const v = window.__v2, THREE = v.ctx.THREE;
  const { DOME } = await import('/lab/dome.js');
  let dome = null; v.caseRig.traverse((o) => { if (!dome && o.isMesh && o.material && o.material.uniforms && o.material.uniforms.uFrost) dome = o; });
  const m = dome.material, U = m.uniforms;
  window.__glass = { dome, m, orig: m.fragmentShader };
  Object.assign(U, {
    uRoom: { value: new THREE.Texture() }, uRoomOn: { value: 0 }, uRoomK: { value: 1.5 }, uHotK: { value: 6 }, uHotT: { value: 0.35 }, uHandK: { value: 1 },
    uThick: { value: 0 }, uFootK: { value: 0 }, uSmudge: { value: 0 }, uInner: { value: 0 }, uPane: { value: 0 }, uSphW: { value: new THREE.Vector4() }, uCardK: { value: 0 }, uL: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uLC: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
  });
  const ob = dome.onBeforeRender, c = new THREE.Vector3();
  dome.onBeforeRender = function (r, s, cam, ...rest) {
    c.set(0, DOME.globe ? DOME.c : DOME.H * 0.4, 0).applyMatrix4(dome.matrixWorld);
    const sc = new THREE.Vector3().setFromMatrixScale(dome.matrixWorld).x;
    U.uSphW.value.set(c.x, c.y, c.z, (DOME.Rs || 7.8) * sc);
    if (ob) return ob.call(this, r, s, cam, ...rest);
  };
});

async function setBg(n) {
  const file = path.join(PREV, phone ? `${n}_v2.webp` : `${n}.webp`);
  const url = 'data:image/webp;base64,' + fs.readFileSync(file).toString('base64');
  await ev((bg) => { const v = window.__v2; v.setLook({ ...v.look, bg }, false); }, SLOTS.indexOf(n.split('_')[0]));
  await sleep(1200);
  const put = () => ev(async ({ url, lights }) => {
    const v = window.__v2, THREE = v.ctx.THREE;
    if (!window.__bg2 || window.__bg2.src !== url) {
      const img = new Image(); img.src = url; await img.decode();
      const mats = []; v.scene.traverse((o) => { const u = o.material && o.material.uniforms; if (u && u.uBgTex && !mats.includes(o.material)) mats.push(o.material); });
      const T0 = mats[0].uniforms.uBgTex.value, nt = new T0.constructor(img);
      nt.colorSpace = T0.colorSpace; nt.minFilter = T0.minFilter; nt.magFilter = T0.magFilter; nt.generateMipmaps = false; nt.needsUpdate = true;
      // 反射用的房间图：缩到 320 宽、轻模糊（canvas 2D，一次 < 2 ms）
      const cw = 320, ch = Math.round(320 * img.height / img.width), cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
      const g = cv.getContext('2d'); g.filter = 'blur(1.5px)'; g.drawImage(img, 0, 0, cw, ch);
      const rt = new THREE.CanvasTexture(cv); rt.colorSpace = THREE.SRGBColorSpace; rt.minFilter = THREE.LinearMipmapLinearFilter; rt.generateMipmaps = true;
      window.__bg2 = { src: url, tex: nt, room: rt };
    }
    const nt = window.__bg2.tex;
    v.scene.traverse((o) => { const u = o.material && o.material.uniforms; if (u && u.uBgTex) { u.uBgTex.value = nt; u.uTexAspect.value = nt.image.width / nt.image.height; u.uBgCx.value = 0.5; } });
    const U = window.__glass.m.uniforms; U.uRoom.value = window.__bg2.room;
    const lin = (c) => Math.pow(c / 255, 2.2);
    for (let i = 0; i < 4; i++) { const L = lights[i]; if (L) { const [cx, cy, hw, hh, r, g, b, k, win] = L; U.uL.value[i].set(cx, 1 - cy, hw, hh); U.uLC.value[i].set(lin(r) * k, lin(g) * k, lin(b) * k, win); } else U.uL.value[i].set(0, 0, 0, 0); }
    return lights;
  }, { url, lights: LIGHTS[phone ? `${n}_v2` : n] || [] });
  const L = await put(); await sleep(1500); await put(); await sleep(300);
  report.lights = report.lights || {}; report.lights[n] = L; console.log(n, JSON.stringify(L));
}
async function setVar(k, tag = '') {
  let src = k === 'cur' ? null : patchShader(await ev(() => window.__glass.orig));
  if (STRIP[k]) for (const [a, b] of STRIP[k]) src = src.split(a).join(b);
  if (k === 'dbg') src = src.replace('gl_FragColor = vec4(g, uK);', 'gl_FragColor = vec4(refl / (1.0 + refl), 1.0);');
  return ev(({ src, p, k, tag }) => {
    const v = window.__v2, G = window.__glass, U = G.m.uniforms, r = v.ctx.renderer;
    const base = { uCardK: 0, uRoomOn: 0, uHandK: 1, uThick: 0, uFootK: 0, uSmudge: 0, uPane: 0, uInner: 0 };
    for (const [q, x] of Object.entries({ ...base, ...(p || {}) })) U[q].value = x;
    G.m.fragmentShader = (src || G.orig) + `\n// v=${k}${tag}`;   // 每次都换一个程序（量编译耗时；现状也重编一次作对照）
    G.m.needsUpdate = true;
    const gl = r.getContext(), t0 = performance.now();
    v.ctx.composer ? v.ctx.composer.render(0.016) : window.__v2.composer.render(0.016);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    return { compileMs: +(performance.now() - t0).toFixed(1), progs: r.info.programs.length };
  }, { src, p: P[k], k, tag });
}
async function bench() {
  return ev(() => {
    const v = window.__v2, r = v.ctx.renderer, gl = r.getContext(), px = new Uint8Array(4);
    const run = () => { v.composer.render(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    for (let i = 0; i < 5; i++) run();
    const t0 = performance.now(); for (let i = 0; i < 40; i++) run();
    return +((performance.now() - t0) / 40).toFixed(2);
  });
}
async function setView(view) {
  if (view === 'wide') { await ev(() => window.__v2.resetView()); await sleep(1800); return; }
  await ev((view) => { const v = window.__v2, s = v.camDir.shots(); v.camDir.go(view === 'near' ? s.meridian : s.overhead, 0.05); }, view);
  await sleep(1500);
}

for (const bg of BGS) {
  await setBg(bg);
  for (const k of VARS) {
    const c = await setVar(k);
    await sleep(500);
    const run = { bg, v: k, ...c };
    if (process.argv.includes('--bench')) run.frameMs = await bench();
    for (const view of VIEWS) {
      await setView(view);
      await page.screenshot({ path: path.join(OUT, `${D}_${bg}_${view}_${k}.jpg`), type: 'jpeg', quality: 88 });
    }
    report.runs.push(run); console.log(JSON.stringify(run));
  }
}
if (process.argv.includes('--compile')) {   // 编译耗时：每个方案换 3 次（每次都是新程序），取中位数
  report.compile = {};
  for (const k of VARS) { const a = []; for (let i = 0; i < 3; i++) { a.push((await setVar(k, `#${i}`)).compileMs); await sleep(300); } a.sort((x, y) => x - y); report.compile[k] = { all: a, med: a[1] }; console.log('compile', k, a); }
}
report.errs = errs.slice(0, 10);
fs.writeFileSync(path.join(ROOT, `docs/玻璃罩质感/report_${D}.json`), JSON.stringify(report, null, 1));
console.log('errs', errs.slice(0, 5));
await browser.close();
