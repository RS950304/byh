// 小样 B · 水：平地水面（不透明、波浪岸线 + 深色描边 + 浮叶碎点）与石间跌水（台阶石面上的深青水 + 短落差 + 石唇白沫 + 落水小池）
// 水面网格本身仍由 terrain.js 按高度场生成（在台地边断开）；这里只给材质和瀑布。
import * as THREE from 'three';
import { PAL, GLSL_NOISE, u3, rng, clamp } from './util.js';
import { LABB } from './stone.js';
import { SHADE, SHADE_GLSL } from './shade.js';

const WCOL = {
  deep: new THREE.Color('#163f4f'), mid: new THREE.Color('#2b6670'), light: new THREE.Color('#6aa3a0'),
  line: new THREE.Color('#0f2a33'), foam: new THREE.Color('#d6e6df'), leaf: new THREE.Color('#9cc48a'),
};

/**
 * 平地水面材质。vFlow.xy = 流向×速度，vFlow.z = 静水程度（池 = 1）
 * derU（第六轮 B）：terrain.derU，派生层 / 波前 / 倒影光带的 uniform；GLSL_MASK 里的 maskAt、derAt 已按它合成。
 *   冰（派生层 ICE）：水面换成冰白，带冰纹冰裂，流水停住；岸边一圈霜。倒影光带：uRefl / uReflC（terrain.setReflections）。
 */
export function waterSurfaceMaterial({ maskU, GLSL_MASK, uTime, lampU, RI, derU = {} }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...SHADE.uniforms, ...derU, uMask: maskU, uTime, uGrey: LABB.grey,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aFlow; varying vec3 vFlow; varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){ vFlow = aFlow; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uGrey;
      varying vec3 vFlow; varying vec3 vW;
      ${GLSL_NOISE}
      ${GLSL_MASK}
      ${SHADE_GLSL}
      uniform float uReflOn; uniform vec4 uRefl[4]; uniform vec3 uReflC[4];
      // 冰裂：Voronoi 最近两点距离
      vec2 iceVor(vec2 q){
        vec2 i = floor(q), f = fract(q); float d1 = 8.0, d2 = 8.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(float(x), float(y));
          vec2 o = vec2(h12(i + g), h12(i + g + 17.3));
          float d = length(g + o - f);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
        return vec2(d1, d2);
      }
      void main(){
        vec2 p = vW.xz;
        if (dot(p, p) > ${(RI * RI).toFixed(3)}) discard;
        // 遮罩、派生层同一次 waveMix 一起取（与 terrain.js 地面同理：少内联一份波前合成，D3D 编译快；结果不变）
        vec4 wMask = maskAt0(p), wDer = derAt0(p);
        if (uWaveOn > 0.5) waveMix(p, wMask, wDer);
        float wm = wMask.g;
        // 波浪岸线：两档噪声把遮罩边缘推成圆鼓鼓的小波
        float edgeN = (vnoise(p * 5.5 + vec2(uTime * 0.12, 0.0)) - 0.5) * 0.09 + (vnoise(p * 1.6) - 0.5) * 0.12;
        float w = wm + edgeN;
        if (w < 0.2) discard;
        if (uGrey > 0.5) { gl_FragColor = vec4(vec3(0.3), 1.0); return; }
        float still = vFlow.z;
        float fs = length(vFlow.xy);
        vec2 dir = fs > 0.02 ? vFlow.xy / fs : normalize(vec2(1.0, 0.22));
        dir = normalize(mix(dir, normalize(vec2(1.0, 0.22)), still));
        float spd = mix(0.32, 0.035, still);
        vec2 warp = vec2(fbm(p * 0.7 + uTime * 0.03), fbm(p * 0.7 + 4.0 - uTime * 0.025)) - 0.5;
        // 光量：环境 + 月光（水面朝上）+ 灯池 + 半份大块起伏
        float pool = shadePools(vW);
        float L = uAmb + shadeMoon(vec3(0.0, 1.0, 0.0), 0.0) + pool + shadePatch(p) * 0.5;
        // 笔触带：横贯流向的细长色块，三档（只动光量）
        // 两相交替的流向位移：图案本身固定朝向（世界横向的长笔触），只被流向推着走
        vec2 fl = dir * spd * 1.6;
        float ph0 = fract(uTime * 0.22), ph1 = fract(uTime * 0.22 + 0.5);
        float wA = abs(ph0 * 2.0 - 1.0);
        vec2 p0 = p - fl * ph0 * 4.0, p1 = p - fl * ph1 * 4.0 + vec2(0.37, 0.71);
        vec2 sq = vec2(2.6, 0.75);
        float wv = mix(fbm(p0 * sq + warp * 1.4), fbm(p1 * sq + warp * 1.4), wA);
        float wv2 = mix(vnoise(p0 * sq * 2.8 + warp * 2.5), vnoise(p1 * sq * 2.8 + warp * 2.5), wA);
        float deep = smoothstep(0.3, 0.85, wm);
        float o = -0.1 - deep * 0.1;
        o -= smoothstep(0.38, 0.41, wv) * (1.0 - smoothstep(0.49, 0.52, wv)) * 0.09;
        o += smoothstep(0.6, 0.63, wv) * 0.08;
        o += smoothstep(0.8, 0.82, wv2) * 0.14 * (1.0 - still * 0.5);
        // 静水：稀疏的圆环涟漪
        {
          vec2 cell = floor(p * 0.9); vec2 f = fract(p * 0.9) - 0.5;
          float h = h12(cell + 7.0);
          vec2 c = (vec2(h12(cell + 1.3), h12(cell + 2.9)) - 0.5) * 0.4;
          float ph = fract(uTime * 0.18 + h);
          float d = length(f - c);
          o += smoothstep(0.03, 0.0, abs(d - ph * 0.42)) * (1.0 - ph) * step(0.6, h) * 0.1 * smoothstep(0.5, 0.9, still);
        }
        // 岸边：描边内一圈浅色
        float edge = w - 0.2;
        o += (1.0 - smoothstep(0.03, 0.09, edge)) * 0.07;
        // 灯池里的波峰再亮一点（暖色在色阶顶档）
        o += pool * (0.3 * smoothstep(0.6, 0.63, wv) + 0.5 * smoothstep(0.8, 0.82, wv2));
        vec3 col = shadeRamp(ROW_WATER, L + o);
        // 浮叶碎点：靠岸多
        {
          vec2 cell = floor(p * 7.0); vec2 f = fract(p * 7.0) - 0.5;
          float h = h12(cell + 3.7);
          vec2 c = (vec2(h12(cell + 5.1), h12(cell + 8.3)) - 0.5) * 0.5;
          float near = 1.0 - smoothstep(0.3, 0.7, wm);
          float dot1 = smoothstep(0.16, 0.08, length((f - c) * vec2(1.0, 1.7)));
          col = mix(col, shadeRamp(ROW_MOSS, L + 0.02), dot1 * step(1.0 - (0.06 + 0.22 * near), h) * 0.9);
        }
        // —— 第六轮 B：冰（派生层）与倒影光带；全关时不走 ——
        float ice = 0.0;
        if (uDerOn + uWaveOn > 0.5) {
          vec4 dv = wDer;
          // 冰的边在水面上要利落：原值加一点蕨叶噪声后窄过渡（软边像糊了一层白膜）
          float fernE = fbm(rot2(p, 0.8) * vec2(4.0, 12.0) + vnoise(p * 2.0) * 1.5);
          ice = smoothstep(0.42, 0.5, dv.g + (fernE - 0.5) * 0.22);
          if (ice > 0.001 || dv.a > 0.001) {
            // 冰面（冷色，不走暖白）：水青与雪行的蓝紫之间，长条的冰面反光；深水处透出暗色；
            // 几道长裂纹（冰里的白边 + 细黑芯，随机断开）；岸边与冰外沿一圈蕨叶霜。不随时间动（流水停住）
            vec2 qs = rot2(p, 0.6);
            float sheen = fbm(qs * vec2(0.6, 2.4) + 2.0);
            float Li = L + 0.05 + (sheen - 0.5) * 0.26;
            vec3 iceC = mix(shadeRamp(ROW_WATER, Li + 0.2), shadeRamp(ROW_SNOW, Li - 0.1), 0.42);
            // 透出底下的暗水（深处多、成片），冰才不像一块白板
            iceC = mix(iceC, shadeRamp(ROW_WATER, L + 0.02), smoothstep(0.35, 0.85, wm) * smoothstep(0.42, 0.68, fbm(p * 1.4 + 7.0)) * 0.6);
            vec2 cq = p * 1.2 + 3.0, c1 = iceVor(cq);
            float e1 = c1.y - c1.x, keep = smoothstep(0.35, 0.6, vnoise(p * 2.3 + 1.7));
            iceC = mix(iceC, shadeRamp(ROW_SNOW, min(Li + 0.16, 0.6)), (1.0 - smoothstep(0.0, 0.045, e1)) * 0.6 * keep);
            iceC = mix(iceC, shadeRamp(ROW_WATER, L - 0.08), (1.0 - smoothstep(0.0, 0.012, e1)) * 0.7 * keep);
            float fern = smoothstep(0.45, 0.65, fernE);
            float rimI = max(1.0 - smoothstep(0.0, 0.25, edge), 1.0 - smoothstep(0.45, 0.8, dv.g));
            iceC = mix(iceC, shadeRamp(ROW_SNOW, min(Li + 0.12 + fern * 0.05, 0.58)), rimI * (0.3 + 0.6 * fern));   // 霜边封顶在冷白档，不进暖白、不进泛光
            col = mix(col, iceC, ice);
            // 结冰波前：一线霜白（蕨叶手指的边）
            col = mix(col, shadeRamp(ROW_SNOW, min(L + 0.3, 0.6)), dv.a * 0.85);
          }
        }
        // 倒影光带（N12）：光源脚下朝相机方向的一条竖向光带，随水波抖动、断成几截；冰上更直、更整
        if (uReflOn > 0.5) {
          for (int k = 0; k < 4; k++) {
            vec4 R = uRefl[k];
            if (R.w <= 0.0) continue;
            // R.xz = 锚点（光源脚下最近的水，terrain._reflAnchors），R.y = 光源高度：越高光带越长
            vec2 toC = cameraPosition.xz - R.xz;
            float lc = max(length(toC), 1e-3);
            vec2 u = toC / lc, v = vec2(-u.y, u.x);
            float hL = max(0.05, R.y - vW.y), hC = max(0.5, cameraPosition.y - vW.y);
            float len = clamp(lc * hL / (hL + hC) * 1.6 + 0.45, 0.6, 1.6);
            vec2 dp = p - R.xz;
            float a = dot(dp, u), b = dot(dp, v);
            float still = max(ice, 0.0);
            // 水波把光带横向推来推去、切成一截一截（冰上几乎不动、更整）
            float jit = (vnoise(vec2(a * 5.0 - uTime * 2.0, float(k) * 3.1)) - 0.5) * 0.07 * (1.0 - still);
            float dash = vnoise(vec2(a * 8.0 - uTime * 2.6, float(k) * 7.0));
            float wid = (0.035 + 0.05 * smoothstep(0.0, len, a)) * mix(0.55 + 0.9 * dash, 1.0, still * 0.8);
            float bb = abs(b + jit);
            float core = 1.0 - smoothstep(wid * 0.25, wid * 0.6, bb);
            float glow = 1.0 - smoothstep(wid * 0.4, wid * 1.8, bb);
            float along = smoothstep(-len * 0.4, -len * 0.15, a) * (1.0 - smoothstep(len * 0.45, len, a));
            float brk = mix(smoothstep(0.28, 0.55, dash), 1.0, still * 0.7);
            float fall = 1.0 - 0.55 * smoothstep(0.0, len, abs(a));
            vec3 rc = uReflC[k];
            col = mix(col, mix(col, rc, 0.55), glow * along * fall * R.w * 0.8);
            col = mix(col, mix(rc, shadeRamp(ROW_WHITE, 1.0), 0.35), core * along * brk * fall * R.w);
            col += rc * core * along * brk * fall * R.w * 0.18;
          }
        }
        // 深色描边
        col = mix(col, shadeRamp(ROW_WATER, L - 0.34), 1.0 - smoothstep(0.012, 0.03, edge));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

// —————————————————— 石间跌水（第三轮） ——————————————————
// 水从台地边的石缝出口流出，沿 2–3 块平顶台阶石一级级跌落：每级短落差，石唇处白沫，台阶石面上是深青水体；
// 落到下方成一汪小池（深青 + 涟漪 + 落点泡沫）。台阶石由 cliff.js 按 cascadeSteps() 摆放，两边共用同一份几何。
const MAXF = 10;

/**
 * 跌水台阶（世界尺寸，以出水口为原点：out 沿朝外法线，lat 沿墙切向）：
 * steps[k] = { y 石面高, out0 落点, out1 石唇, lat 横向中心, w 水宽 }；poolOut/poolA/poolB 小池中心与半轴；latEnd 小池横向中心
 */
export function cascadeSteps(o) {
  const r = rng(o.seed * 131 + 7);
  const drop = Math.max(0.05, o.top - o.bot);
  const n = drop > 1.25 ? 3 : drop > 0.4 ? 2 : 1;
  const parts = []; let sum = 0;
  for (let k = 0; k <= n; k++) { const v = 0.7 + r() * 0.6; parts.push(v); sum += v; }
  const steps = []; let y = o.top, out = 0.0, lat = 0;
  for (let k = 0; k < n; k++) {
    y -= drop * parts[k] / sum;
    const out0 = out + 0.08 + r() * 0.04, run = 0.2 + r() * 0.16, sk = (r() - 0.5) * 0.24;
    lat += (r() - 0.5) * 0.28;
    steps.push({ y, out0, out1: out0 + run, lat, sk, w: o.w * (0.46 - k * 0.04) * (0.9 + r() * 0.2), side: r() < 0.5 ? -1 : 1 });
    out = out0 + run;
  }
  const latEnd = lat + (r() - 0.5) * 0.1, wEnd = o.w * (0.46 - n * 0.04);
  return { steps, drop, n, latEnd, poolOut: out + 0.3, poolA: wEnd * 0.6 + 0.2, poolB: 0.34 };
}
const FALL_VERT = /* glsl */ `
  attribute vec4 aF;   // 横向 0..1, 沿程 0..1, 沿程弧长, 生长
  attribute vec3 aK;   // 种类 (0 唇, 1 下落带), 带宽（世界）, 带种子
  varying vec4 vF; varying vec3 vK; varying vec3 vW;
  void main(){ vF = aF; vK = aK; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

export class Waterfalls {
  constructor() {
    this.outs = [];
    this.uTime = { value: 0 };
    this.mesh = new THREE.Group();
    this.mesh.userData.labB = true;
    const common = { ...SHADE.uniforms, uTime: this.uTime, uGrey: LABB.grey };
    this.fallGeo = new THREE.BufferGeometry();
    this.fall = new THREE.Mesh(this.fallGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: common,
      vertexShader: FALL_VERT,
      fragmentShader: /* glsl */ `
        uniform float uTime, uGrey;
        varying vec4 vF; varying vec3 vK; varying vec3 vW;
        ${GLSL_NOISE}
        ${SHADE_GLSL}
        float brkN(float flow, float x, float sd){ return smoothstep(0.42, 0.55, vnoise(vec2(flow * 1.3, x * 3.0 + sd * 5.0))); }
        void main(){
          float x = vF.x, t = vF.y, s = vF.z, g = vF.w;
          float wd = vK.y, sd = vK.z;
          float seg = floor(vK.x + 0.001), u = fract(vK.x) / 0.98;   // seg 0 = 石面上的水，1 = 短落差
          if (t > g * 1.25) discard;
          if (uGrey > 0.5) { gl_FragColor = vec4(vec3(0.3), 1.0); return; }
          float flow = s * 1.7 - uTime * (seg > 0.5 ? 2.2 : 1.3);
          float eN = vnoise(vec2(flow * 2.2, x * 2.0 + sd * 7.0)) - 0.5;
          float side = min(x, 1.0 - x) * wd;
          float L = uAmb + shadeMoon(normalize(vec3(0.0, mix(1.0, 0.4, seg), mix(0.2, 1.0, seg))), 0.0) + shadePools(vW);
          float lane = x * (2.0 + wd * 6.0) + sd * 13.0;
          float st1 = vnoise(vec2(lane * 1.0, flow * 0.9));
          float st2 = vnoise(vec2(lane * 3.1 + 4.0, flow * 3.4 + 2.0));
          float o, cream, a;
          if (seg < 0.5) {
            // 石面上的水：和池水同一套笔触（深浅两档的横向色块，被流向推着走），靠石唇变浅；落点一小团碎沫
            vec2 fp = vec2(flow * 0.55, lane * 0.32);
            float wv = fbm(fp * vec2(1.0, 1.6) + vec2(sd * 5.0, 0.0));
            o = -0.15;
            o -= smoothstep(0.38, 0.41, wv) * (1.0 - smoothstep(0.5, 0.53, wv)) * 0.09;
            o += smoothstep(0.62, 0.65, wv) * 0.08;
            o += smoothstep(0.8, 0.83, st2) * 0.1;
            o += smoothstep(0.6, 1.0, u) * 0.1;
            float lipF = smoothstep(0.9, 1.0, u + eN * 0.2) * smoothstep(0.5, 0.62, vnoise(vec2(lane * 2.0, flow * 1.4)));
            float land = (1.0 - smoothstep(0.0, 0.16, u + eN * 0.3)) * smoothstep(0.5, 0.62, vnoise(vW.xz * 13.0 + vec2(0.0, -uTime * 0.8)));
            cream = max(lipF * 0.85, land * 0.7);
            // 岸：贴着石头的一圈碎白（水撞石边），没有硬描边
            cream = max(cream, (1.0 - smoothstep(0.0, 0.035, side + eN * 0.03)) * 0.6 * brkN(flow, x, sd));
            a = smoothstep(0.0, 0.012, side + eN * 0.035);
          } else {
            // 短落差：比石面上的水亮一档，竖向条纹；顶上一条白唇，底下溅白
            o = 0.02 + 0.07 * sin(x * 3.14159) - smoothstep(0.55, 0.75, st1) * 0.1 + smoothstep(0.66, 0.72, st2) * 0.16;
            cream = (1.0 - smoothstep(0.02, 0.12, u + eN * 0.15)) * 0.8 * smoothstep(0.3, 0.5, vnoise(vec2(lane * 2.3, flow * 0.7)));
            cream = max(cream, smoothstep(0.72, 0.96, u + eN * 0.3) * smoothstep(0.35, 0.55, vnoise(vec2(lane * 1.7, flow * 1.1))));
            cream = max(cream, smoothstep(0.84, 0.88, st2) * 0.5);
            cream = max(cream, (1.0 - smoothstep(0.008, 0.024 + eN * 0.01, side)) * brkN(flow, x, sd));
            a = smoothstep(0.0, 0.01, side + eN * 0.02);
          }
          vec3 col = shadeRamp(ROW_WATER, L + o);
          col = mix(col, shadeRamp(ROW_WHITE, L + 0.36 + eN * 0.08), clamp(cream, 0.0, 1.0));
          // 台上头一段淡入（接台上溪水）
          float al = a * smoothstep(g * 1.25, g * 1.25 - 0.06, t) * smoothstep(0.0, 0.06, t);
          gl_FragColor = vec4(col, al);
          #include <colorspace_fragment>
        }`,
    }));
    this.fall.renderOrder = 4; this.fall.frustumCulled = false;
    // 落点泡沫环（团块状奶白）
    this.foamGeo = new THREE.BufferGeometry();
    this.foam = new THREE.Mesh(this.foamGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: common,
      vertexShader: FALL_VERT,
      fragmentShader: /* glsl */ `
        uniform float uTime, uGrey;
        varying vec4 vF; varying vec3 vK; varying vec3 vW;
        ${GLSL_NOISE}
        ${SHADE_GLSL}
        void main(){
          if (uGrey > 0.5) discard;
          float r = vF.y, ang = vF.x;
          float blob = vnoise(vec2(ang * 11.0, r * 3.0 - uTime * 0.9)) * 0.55 + vnoise(vW.xz * 11.0 + vec2(uTime * 0.3, -uTime * 0.2)) * 0.45;
          float ring = 1.0 - smoothstep(0.62, 0.7, r + (blob - 0.5) * 0.5);
          float core = smoothstep(0.5, 0.56, blob + (1.0 - r) * 0.25);
          float a = ring * mix(0.55, 1.0, core) * vF.w;
          if (a < 0.03) discard;
          float L = uAmb + shadeMoon(vec3(0.0, 1.0, 0.0), 0.0) + shadePools(vW);
          vec3 col = mix(shadeRamp(ROW_WATER, L + 0.22), shadeRamp(ROW_WHITE, L + 0.36), core);
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }`,
    }));
    this.foam.renderOrder = 3; this.foam.frustumCulled = false;
    // 落水小池：深青不透明圆池（波浪岸线 + 深色描边 + 由落点往外的涟漪）
    this.basinGeo = new THREE.BufferGeometry();
    this.basin = new THREE.Mesh(this.basinGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      uniforms: common,
      vertexShader: FALL_VERT,
      fragmentShader: /* glsl */ `
        uniform float uTime, uGrey;
        varying vec4 vF; varying vec3 vK; varying vec3 vW;
        ${GLSL_NOISE}
        ${SHADE_GLSL}
        void main(){
          float r = vF.y, ang = vF.x;
          float edgeN = (vnoise(vec2(ang * 9.0, 0.5) + vW.xz * 2.0) - 0.5) * 0.16;
          float rr = r + edgeN;
          if (rr > 0.95 * vF.w) discard;
          if (uGrey > 0.5) { gl_FragColor = vec4(vec3(0.3), 1.0); return; }
          float L = uAmb + shadeMoon(vec3(0.0, 1.0, 0.0), 0.0) + shadePools(vW);
          float wv = fbm(vW.xz * vec2(2.4, 1.1) + vec2(uTime * 0.05, 0.0));
          float o = -0.16 - smoothstep(0.38, 0.41, wv) * (1.0 - smoothstep(0.49, 0.52, wv)) * 0.08 + smoothstep(0.62, 0.65, wv) * 0.08;
          // 落点往外的涟漪（vK.x：到落点的距离，世界）
          float d = vK.x;
          float rip = smoothstep(0.03, 0.0, abs(fract(d * 3.2 - uTime * 0.6) - 0.5) - 0.44) * (1.0 - smoothstep(0.2, 0.8, d));
          o += rip * 0.1;
          o += (1.0 - smoothstep(0.03, 0.09, 0.95 - rr)) * 0.07;
          vec3 col = shadeRamp(ROW_WATER, L + o);
          float core = smoothstep(0.32, 0.12, d + (vnoise(vW.xz * 12.0 + vec2(uTime * 0.4, -uTime * 0.3)) - 0.5) * 0.18);
          col = mix(col, shadeRamp(ROW_WHITE, L + 0.34), core * 0.9);
          col = mix(col, shadeRamp(ROW_WATER, L - 0.34), 1.0 - smoothstep(0.012, 0.04, 0.95 - rr));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.basin.renderOrder = 2.5; this.basin.frustumCulled = false;
    // 水花 + 淡雾：点精灵
    const ptsMat = (fs, frag) => new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { ...common, uScale: { value: 800 } },
      vertexShader: /* glsl */ `
        attribute vec4 aP; uniform float uTime, uScale; varying float vA; varying vec3 vPW;
        void main(){
          vec3 p = position;
          ${fs}
          vPW = p;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = uScale * size / -mv.z;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uGrey; varying float vA; varying vec3 vPW;
        ${SHADE_GLSL}
        void main(){
          if (uGrey > 0.5) discard;
          float d = length(gl_PointCoord - 0.5);
          float L = uAmb + uMoonK * 0.8 + shadePools(vPW);
          ${frag}
          #include <colorspace_fragment>
        }`,
    });
    this.splashGeo = new THREE.BufferGeometry();
    this.splash = new THREE.Points(this.splashGeo, ptsMat(
      `float ph = fract(uTime * (1.1 + aP.y * 0.9) + aP.x);
       p.y += sin(ph * 3.14159) * (0.1 + 0.18 * aP.z);
       p.xz += vec2(cos(aP.x * 40.0), sin(aP.x * 40.0)) * ph * 0.14;
       float size = (0.028 + 0.028 * aP.z) * (1.0 - ph * 0.5);
       vA = aP.w * (1.0 - ph) * step(aP.z, 0.75);`,
      `gl_FragColor = vec4(shadeRamp(ROW_WHITE, L + 0.3), smoothstep(0.5, 0.3, d) * vA);`));
    this.mist = new THREE.Points(this.splashGeo, ptsMat(
      `float ph = fract(uTime * 0.12 + aP.x);
       p.y += 0.1 + ph * 0.3; float size = 0.8 + 0.4 * aP.z; vA = aP.w * step(0.6, aP.z) * sin(ph * 3.14159) * 0.07;`,
      `gl_FragColor = vec4(shadeRamp(ROW_WHITE, L + 0.15), smoothstep(0.5, 0.0, d) * vA);`));
    for (const o of [this.splash, this.mist]) {
      o.frustumCulled = false; o.renderOrder = 5;
      o.onBeforeRender = (renderer, scene, camera) => {
        renderer.getDrawingBufferSize(this._v2 || (this._v2 = new THREE.Vector2()));
        o.material.uniforms.uScale.value = this._v2.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
      };
    }
    this.mesh.add(this.basin, this.fall, this.foam, this.splash, this.mist);
    this._seed = 1;
    this.count = 0;
  }

  /**
   * outlets: [{x,z,nx,nz,w,top,bot}] —— 出水口中心（在台地边线上）、朝外法线、溪宽、水唇高、落点高
   * 与上一帧按距离配对，新出现的从 0 长出来，消失的缩回去（擦断水道时旧瀑布同步回收）
   */
  setOutlets(outlets) {
    const used = new Set();
    for (const o of this.outs) o.target = 0;
    for (const n of outlets) {
      let best = null, bd = 0.7;
      for (const o of this.outs) {
        if (used.has(o)) continue;
        const d = Math.hypot(o.x - n.x, o.z - n.z);
        if (d < bd) { bd = d; best = o; }
      }
      if (best) { used.add(best); Object.assign(best, n, { target: 1 }); this.dirty = true; }
      else if (this.outs.length < MAXF) { const o = { ...n, g: 0, target: 1, seed: this._seed++ }; this.outs.push(o); used.add(o); this.dirty = true; }
    }
  }

  update(dt, instant = false) {
    this.uTime.value += dt;
    let ch = this.dirty; this.dirty = false;
    for (const o of this.outs) {
      const g0 = o.g;
      if (instant) o.g = o.target; else o.g = o.target ? Math.min(1, o.g + dt / 0.55) : Math.max(0, o.g - dt / 0.35);
      if (o.g !== g0) ch = true;
    }
    const n0 = this.outs.length;
    this.outs = this.outs.filter((o) => o.target || o.g > 0);
    if (this.outs.length !== n0) ch = true;
    if (ch) this._build();
    return !!ch;
  }

  _build() {
    const P = [], F = [], K = [], I = [];
    const FP = [], FF = [], FK = [], FI = [];
    const BP = [], BF = [], BK = [], BI = [];
    const SP = [], SA = [];
    const NX = 6;
    // 一段水带：pts 每行 [out, lat, y, 宽]（以出水口为原点）；seg 0 = 石面上的水、1 = 短落差
    const strip = (o, pts, seg, sd, ts, arcs, bulge) => {
      const tx = -o.nz, tz = o.nx, base = P.length / 3, S = pts.length - 1;
      for (let s = 0; s <= S; s++) {
        const [out, lat, y, w, sk = 0] = pts[s], u = s / S;
        for (let i = 0; i <= NX; i++) {
          const v = i / NX, b = bulge ? Math.sin(v * Math.PI) * w * 0.24 * Math.sin(u * Math.PI) : 0;
          const ey = seg ? 0 : -Math.pow(Math.abs(v - 0.5) * 2, 4) * 0.014;   // 石面上的水两边贴下去一点
          const wob = 1 + (seg ? 0.05 : 0.14) * Math.sin(arcs[s] * 9.0 + o.seed * 1.7 + (v > 0.5 ? 2.1 : 0)) * Math.abs(v - 0.5) * 2;
          const ol = out + b + sk * (v - 0.5) * 2, ll = lat + (v - 0.5) * w * wob;
          P.push(o.x + o.nx * ol + tx * ll, y + ey, o.z + o.nz * ol + tz * ll);
          F.push(v, ts[s], arcs[s], o.g); K.push(seg + u * 0.98, w, sd);
        }
      }
      for (let s = 0; s < S; s++) for (let i = 0; i < NX; i++) {
        const a = base + s * (NX + 1) + i, b = a + NX + 1;
        I.push(a, a + 1, b, b, a + 1, b + 1);
      }
    };
    // 椭圆扇（泡沫 / 小池）：中心 (out,lat,y)，半轴 ra（横）rb（外）
    const fan = (o, out, lat, y, ra, rb, g, Pp, Ff, Kk, Ii, dOut, dLat) => {
      const tx = -o.nz, tz = o.nx, SEG = 28, R = 3, b0 = Pp.length / 3;
      const pt = (rr, a) => {
        const ol = out + Math.sin(a) * rb * rr, ll = lat + Math.cos(a) * ra * rr;
        Pp.push(o.x + o.nx * ol + tx * ll, y, o.z + o.nz * ol + tz * ll);
        Kk.push(Math.hypot(ol - dOut, ll - dLat), 0, 0);
      };
      pt(0, 0); Ff.push(0, 0, 0, g);
      for (let q = 1; q <= R; q++) for (let s = 0; s <= SEG; s++) { pt(q / R, (s / SEG) * Math.PI * 2); Ff.push(s / SEG, q / R, 0, g); }
      for (let s = 0; s < SEG; s++) Ii.push(b0, b0 + 1 + s, b0 + 2 + s);
      for (let q = 1; q < R; q++) for (let s = 0; s < SEG; s++) {
        const a = b0 + 1 + (q - 1) * (SEG + 1) + s, b = a + SEG + 1;
        Ii.push(a, b, a + 1, a + 1, b, b + 1);
      }
    };
    for (const o of this.outs) {
      const r = rng(o.seed * 97 + 3), cs = cascadeSteps(o);
      const tx = -o.nz, tz = o.nx;
      const wp = (out, lat, y) => [o.x + o.nx * out + tx * lat, y, o.z + o.nz * out + tz * lat];
      // 整条水路：台上一段 → (落差 → 石面) × 级数 → 落入小池
      const segs = [];
      const run = (a, b, lat0, lat1, y0, y1, w0, w1, sk0 = 0, sk1 = 0, n = 6) => {
        const pts = [];
        for (let s = 0; s <= n; s++) { const u = s / n; pts.push([a + (b - a) * u, lat0 + (lat1 - lat0) * u, y0 + (y1 - y0) * u, w0 + (w1 - w0) * u, sk0 + (sk1 - sk0) * u]); }
        segs.push({ seg: 0, pts });
      };
      const fall = (a, b, lat0, lat1, y0, y1, w0, w1, sk0 = 0, n = 9) => {
        const pts = [];
        for (let s = 0; s <= n; s++) {
          const u = s / n, fo = 1 - (1 - u) * (1 - u);
          pts.push([a + (b - a) * fo, lat0 + (lat1 - lat0) * u, y0 - (y0 - y1) * Math.pow(u, 1.6), (w0 + (w1 - w0) * u) * (1 - 0.2 * Math.sin(u * Math.PI)), sk0 * (1 - u)]);
        }
        segs.push({ seg: 1, pts });
      };
      const w0 = o.w * 0.86;
      run(-0.26, 0.0, 0, 0, o.top + 0.016, o.top + 0.01, w0, cs.steps.length ? cs.steps[0].w * 1.05 : w0);
      let lo = 0.0, ll = 0, ly = o.top + 0.01, lw = cs.steps.length ? cs.steps[0].w * 1.05 : w0, lsk = 0;
      for (const s of cs.steps) {
        fall(lo, s.out0, ll, s.lat, ly, s.y + 0.024, lw, s.w, lsk);
        run(s.out0, s.out1, s.lat, s.lat, s.y + 0.024, s.y + 0.016, s.w, s.w * 0.96, 0, s.sk);
        lo = s.out1; ll = s.lat; ly = s.y + 0.016; lw = s.w * 0.96; lsk = s.sk;
      }
      const hitOut = cs.poolOut - 0.14;
      fall(lo, hitOut, ll, cs.latEnd, ly, o.bot + 0.014, lw, lw * 1.05, lsk, 10);
      // 全程进度（生长）与弧长（条纹流动）
      let tot = 0;
      for (const sg of segs) { sg.arcs = [tot]; for (let s = 1; s < sg.pts.length; s++) { const a = sg.pts[s], b = sg.pts[s - 1]; tot += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); sg.arcs.push(tot); } }
      segs.forEach((sg, k) => strip(o, sg.pts, sg.seg, (o.seed * 0.37 + k * 0.21) % 1, sg.arcs.map((a) => a / tot), sg.arcs, sg.seg === 1));
      // 每级落点：一小团白沫 + 几点水花
      cs.steps.forEach((s, k) => {
        const gk = clamp((o.g * 1.25 - (k + 1) / (cs.n + 1)) * 4, 0, 1);
        fan(o, s.out0 + 0.03, s.lat, s.y + 0.03, s.w * 0.5, 0.075, gk, FP, FF, FK, FI, s.out0, s.lat);
        for (let q = 0; q < 4; q++) { const p = wp(s.out0 + r() * 0.06, s.lat + (r() - 0.5) * s.w * 0.8, s.y + 0.03); SP.push(...p); SA.push(r(), r(), r() * 0.7, gk); }
      });
      // 小池 + 落点泡沫 + 水花
      const gp = clamp((o.g * 1.25 - 0.9) * 4, 0, 1);
      fan(o, cs.poolOut, cs.latEnd, o.bot + 0.009, cs.poolA * 1.05, cs.poolB * 1.05, gp, BP, BF, BK, BI, hitOut, cs.latEnd);
      fan(o, hitOut + 0.02, cs.latEnd, o.bot + 0.03, lw * 0.62 + 0.04, 0.13, gp, FP, FF, FK, FI, hitOut, cs.latEnd);
      for (let k = 0; k < 9; k++) { const p = wp(hitOut + (r() - 0.3) * 0.12, cs.latEnd + (r() - 0.5) * lw, o.bot + 0.025); SP.push(...p); SA.push(r(), r(), r(), gp); }
    }
    const set = (g, P, A, name, idx, Kk) => {
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute(name, new THREE.Float32BufferAttribute(A, 4));
      if (Kk) g.setAttribute('aK', new THREE.Float32BufferAttribute(Kk, 3));
      if (idx) g.setIndex(idx);
      g.computeBoundingSphere();
    };
    set(this.fallGeo, P, F, 'aF', I, K);
    set(this.foamGeo, FP, FF, 'aF', FI, FK);
    set(this.basinGeo, BP, BF, 'aF', BI, BK);
    set(this.splashGeo, SP, SA, 'aP');
    const any = this.outs.length > 0;
    this.fall.visible = this.foam.visible = this.basin.visible = this.splash.visible = this.mist.visible = any;
    this.count = this.outs.length;
  }
}
