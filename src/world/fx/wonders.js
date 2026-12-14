// 四个奇观（W1 节日树、W2 极光、W3 流星雨、W4 温泉）与「首次发现」的通用表演。接口见 docs/world-api.md「奇观」。
// 画法：三级软阶的平涂色块加手绘笔触边，不用默认粒子的圆点糊。全部只依赖传入的时间 t，截图可复现。
// 绘制调用：地面光层 1、极光帘 1、贴片批次 1、压暗层 1（只在首次发现时），四个奇观同时成立最多 4 次；
// 盖子上的极光和星闪做在盖子夜空自己的着色器里（box.lidFx），不增加绘制调用。
import * as THREE from 'three';
import { PAL, R, SHARED, MAX_POINT_LIGHTS, FIELD_E, GLSL_LAMP, GLSL_HASH, GLSL_OUT, mulberry32, smooth, clamp01 } from '../shared.js';
import { cellToLocal, RINGS } from '../../core/grid.js';
import { GLSL_AURORA, AURORA } from './aurora.js';

const C = (h) => new THREE.Color(h);
const V3 = THREE.Vector3;
const lerp = THREE.MathUtils.lerp;
const TAU = Math.PI * 2;
const easeOut = (x) => 1 - (1 - clamp01(x)) ** 3;
const easeInOut = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const hump = (x) => (x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x));

const WARM = C('#000000').setRGB(1, 0, 0), COOL = C('#000000').setRGB(0.15, 0, 0);   // 汽团：颜色的 r 通道表示暖的程度
const COL = {
  gold: PAL.gold[0], goldMid: PAL.gold[1], core: PAL.lampCore, lamp: PAL.lamp,
  mint: AURORA.mint, cyan: AURORA.cyan, rose: AURORA.rose,
  steam: C('#FBF6EA'), steamCold: C('#A9BEE6'), spring: C('#FFB27A'),
  meteorTail: C('#8FC4F2'),
};

// 首次发现：压暗、停一拍、亮起
const REVEAL = { fall: 0.16, rise: 0.55, sweep: 1.15 };
const IN = { W1: 2.4, W2: 2.0, W3: 0.1, W4: 2.2 };
const OUT = { W1: 1.0, W2: 1.2, W3: 0.1, W4: 1.1 };
const POND_Y = 0.015;                // 水面高度（乘道具尺度，与 app/pieces.js 放泡泡的高度一致）
const SCALE = (ring) => 1.8 - 0.6 * (ring / (RINGS - 1));   // 道具尺度，默认与 app/pieces.js 的 propScale 相同，可用 set 的 opts.scaleOf(圈, 派生状态) 覆盖
const MAX_ENTRY = 2;                 // 每种奇观最多同时画两处
const MIST_R = 0.5 * R;              // 薄汽半径

// ————————————————————————— 贴片批次 —————————————————————————
const SH = { dot: 0, spark: 1, meteor: 2, pillar: 3, puff: 4, flare: 5 };
const QUADS = 150;

function createQuads(low) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const mk = (n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(QUADS * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
  const aP = mk(3), aQ = mk(3), aC = mk(4), aM = mk(4), aS = mk(3);
  g.setAttribute('aP', aP); g.setAttribute('aQ', aQ); g.setAttribute('aC', aC); g.setAttribute('aM', aM); g.setAttribute('aS', aS);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...SHARED, uAdd: { value: low ? 0.6 : 1 } },      // 低档没有线性混合，纯加色会发白，改成半遮半加
    vertexShader: /* glsl */ `
      attribute vec3 aP, aQ, aS; attribute vec4 aC, aM;
      varying vec2 vQ; varying vec4 vC; varying vec4 vM; varying vec3 vWp;
      void main() {
        vQ = position.xy; vC = aC; vM = aM;
        float shape = aM.x;
        vec4 mv;
        if (shape > 1.5 && shape < 3.5) {
          // 线段：aP 尾，aQ 头；永远把宽面朝向镜头
          vec3 a = (viewMatrix * vec4(aP, 1.0)).xyz, b = (viewMatrix * vec4(aQ, 1.0)).xyz;
          vec3 d = b - a; float len = max(length(d), 1e-4); d /= len;
          vec3 m = mix(a, b, 0.5);
          vec3 side = normalize(cross(d, normalize(-m)));
          float k = position.y * 0.5 + 0.5;
          vec3 p = mix(a, b + d * aS.y, k) + side * position.x * aS.x;
          mv = vec4(p, 1.0);
        } else {
          mv = viewMatrix * vec4(aP, 1.0);
          float cr = cos(aM.z), sr = sin(aM.z);
          vec2 q = mat2(cr, sr, -sr, cr) * position.xy;
          mv.xy += q * aS.xy;
          mv.z += aS.z;
        }
        vWp = aP;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vQ; varying vec4 vC; varying vec4 vM; varying vec3 vWp;
      ${GLSL_HASH}
      ${GLSL_LAMP}
      uniform float uTime, uAdd;
      vec3 outc(vec3 c) { return linearToOutputTexel(vec4(c, 1.0)).rgb; }
      void main() {
        float s = vM.x, seed = vM.w;
        vec3 col = vC.rgb; float a = 0.0; float add = vM.y;
        if (s < 0.5) {                                   // 光点：实心小核 + 光晕
          float d = length(vQ);
          a = (1.0 - smoothstep(0.16, 0.26, d)) + pow(clamp(1.0 - d, 0.0, 1.0), 2.2) * 0.5;
          col = mix(col, vec3(1.0, 0.96, 0.82), 1.0 - smoothstep(0.05, 0.2, d));
        } else if (s < 1.5) {                            // 四角星：手剪的尖
          vec2 q = abs(vQ);
          float d = pow(q.x, 0.56) + pow(q.y, 0.56);
          a = (1.0 - smoothstep(0.8, 0.94, d)) + pow(max(1.0 - length(vQ), 0.0), 3.0) * 0.35;
          col = mix(col, vec3(1.0, 0.97, 0.86), 1.0 - smoothstep(0.15, 0.6, d));
        } else if (s < 2.5) {                            // 流星：一笔扫出来的笔触，头实尾散
          float x = clamp(vQ.y * 0.5 + 0.5, 0.0, 1.0), y = vQ.x;
          float w = (0.06 + 0.94 * pow(x, 1.9)) * (1.0 - smoothstep(0.965, 1.0, x) * 0.8);
          w *= 0.92 + 0.16 * (vn(vec2(x * 9.0, seed)) - 0.5);
          float body = 1.0 - smoothstep(w * 0.78, w, abs(y));
          float br = vn(vec2(y * 5.5 + seed * 7.0, x * 2.2 + seed));      // 笔毛：尾部一丝一丝散开
          float br2 = vn(vec2(y * 13.0 + seed * 3.0, x * 4.0));
          float frayed = smoothstep(0.0, 0.16, x * 1.25 - (0.75 * br + 0.35 * br2) * (1.0 - x) * 1.25);
          a = body * frayed;
          float inner = 1.0 - smoothstep(w * 0.18, w * 0.34, abs(y));
          vec3 tail = vec3(0.275, 0.552, 0.888);
          col = mix(tail, col, smoothstep(0.40, 0.82, x));
          col = mix(col, vec3(1.0, 0.95, 0.78), inner * smoothstep(0.62, 0.92, x));
          a *= mix(0.22, 1.0, smoothstep(0.1, 0.8, x));
          a += exp(-y * y * 3.5) * 0.12 * x;
        } else if (s < 3.5) {                            // 光柱：几道长短不一的竖笔触
          float x = clamp(vQ.y * 0.5 + 0.5, 0.0, 1.0), y = vQ.x;
          // 三层平涂的光：芯最窄最高，往外一层比一层矮，顶上收成尖；里面有几道慢慢上升的亮丝
          float wob = (vn(vec2(x * 2.2 - uTime * 0.35, seed)) - 0.5) * 0.16 * x;
          float yy = abs(y + wob);
          float br = vn(vec2(y * 7.0 + seed, x * 0.8 - uTime * 0.22));
          float w1 = 0.12 * (1.0 - x), w2 = 0.34 * (1.0 - x / 0.80), w3 = 0.82 * (1.0 - x / 0.56);
          float l1 = 1.0 - smoothstep(w1 * 0.4, w1 + 0.03, yy);
          float l2 = 1.0 - smoothstep(max(w2, 0.0) * 0.7, max(w2, 0.0) + 0.05, yy);
          float l3 = 1.0 - smoothstep(max(w3, 0.0) * 0.65, max(w3, 0.0) + 0.08, yy);
          a = l1 * 0.45 * step(0.001, w1) + l2 * 0.30 * step(0.001, w2) * (0.7 + 0.6 * br) + l3 * 0.16 * step(0.001, w3) * (0.6 + 0.8 * br);
          a *= smoothstep(0.0, 0.02, x) * (1.0 - smoothstep(0.35, 1.0, x));
          col = mix(vec3(1.0, 0.80, 0.42), vec3(1.0, 0.95, 0.74), clamp(l1 + l2 * 0.5, 0.0, 1.0));
        } else if (s < 4.5) {                            // 一团汽：几个圆叠出来的云，两级色、边缘软一点
          vec2 q = vQ * vec2(1.0, 1.12) + vec2(0.0, 0.12);
          q += (vec2(vn(vQ * 2.1 + seed * 5.0 + uTime * 0.12), vn(vQ * 2.1 + seed * 9.0 - uTime * 0.10)) - 0.5) * 0.22;
          float d = length(q * vec2(0.62, 1.15) + vec2(0.0, 0.22)) - 0.34;
          for (int i = 0; i < 5; i++) {
            float fi = float(i);
            float hx = fract(sin((seed + fi) * 37.7) * 91.3), hr = fract(sin((seed + fi) * 17.3) * 47.1);
            vec2 c = vec2((fi - 2.0) * 0.23 + (hx - 0.5) * 0.12, 0.10 + 0.22 * hr - 0.07 * abs(fi - 2.0));
            d = min(d, length(q - c) - (0.19 + 0.13 * hr));
          }
          float body = (1.0 - smoothstep(-0.07, 0.09, d)) * (1.0 - smoothstep(0.82, 0.98, max(abs(vQ.x), abs(vQ.y))));
          float lit = smoothstep(-0.20, -0.02, vQ.y * 0.55 - d * 0.2 + (vn(vQ * 3.0 + seed * 3.0) - 0.5) * 0.3);
          float warm = max(smoothstep(0.02, 0.5, lampAtten(vWp.xz)), vC.r);
          vec3 hi = mix(vec3(0.66, 0.77, 0.97), vec3(1.0, 0.90, 0.72), warm);
          vec3 lo = mix(vec3(0.33, 0.45, 0.74), vec3(0.93, 0.70, 0.52), warm);
          col = mix(lo, hi, lit);
          a = body * mix(0.70, 1.0, lit);
        } else {                                         // 十字芒：细长的两笔加一圈软光
          vec2 q = min(abs(vQ), 1.0);
          float v1 = (1.0 - smoothstep(0.0, 1.0, q.y)) * (1.0 - smoothstep(0.0, 0.055 * (1.0 - q.y) + 0.004, q.x));
          float v2 = (1.0 - smoothstep(0.0, 0.62, q.x)) * (1.0 - smoothstep(0.0, 0.055 * max(0.0, 1.0 - q.x / 0.62) + 0.004, q.y));
          float d = length(vQ);
          float ring = pow(max(1.0 - d, 0.0), 3.0) * 0.36;
          a = max(v1, v2) + ring;
          col = mix(col, vec3(1.0, 0.97, 0.85), smoothstep(0.35, 0.9, max(v1, v2)));
        }
        a *= vC.a;
        if (a < 0.003) discard;
        gl_FragColor = vec4(outc(col) * a, min(1.0, a) * (1.0 - add * uAdd));
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 14; mesh.visible = false;
  let n = 0;
  return {
    mesh, get count() { return n; },
    begin() { n = 0; },
    /** p 中心（世界），size [半宽, 半高]，push 朝镜头推近的量 */
    add(p, size, color, alpha, shape, { add = 1, rot = 0, seed = 0, push = 0 } = {}) {
      if (n >= QUADS || alpha <= 0.003) return;
      aP.setXYZ(n, p.x, p.y, p.z); aQ.setXYZ(n, 0, 0, 0); aS.setXYZ(n, size[0], size[1], push);
      aC.setXYZW(n, color.r, color.g, color.b, alpha); aM.setXYZW(n, shape, add, rot, seed); n++;
    },
    seg(a, b, halfW, color, alpha, shape, { add = 1, seed = 0, over = 0 } = {}) {
      if (n >= QUADS || alpha <= 0.003) return;
      aP.setXYZ(n, a.x, a.y, a.z); aQ.setXYZ(n, b.x, b.y, b.z); aS.setXYZ(n, halfW, over, 0);
      aC.setXYZW(n, color.r, color.g, color.b, alpha); aM.setXYZW(n, shape, add, 0, seed); n++;
    },
    end() {
      g.instanceCount = n; mesh.visible = n > 0;
      if (n) for (const a of [aP, aQ, aC, aM, aS]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    },
    dispose() { g.dispose(); mat.dispose(); },
  };
}

// ————————————————————————— 地面光层 —————————————————————————
// 两层平面（雪面高度一层、草尖高度一层），一次绘制：金光圈与光波、雪面极光反光、贴地薄汽
function createGroundLayer(world, low) {
  const base = new THREE.CircleGeometry(R - 0.02, low ? 40 : 72).rotateX(-Math.PI / 2);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', base.attributes.position);
  g.setIndex(base.index);
  g.setAttribute('aY', new THREE.InstancedBufferAttribute(new Float32Array([0.17, 0.335]), 1));
  g.instanceCount = 2;
  const u = {
    ...SHARED,
    uSnowTex: world.ground.disc.material.uniforms.uFieldB,       // 当前天气的雪场（距离场：R 大于 0.5 是雪），换天气时跟着换
    uTree: { value: [new THREE.Vector4(), new THREE.Vector4()] },          // x z k 闪
    uWave: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },   // x z 半径 强度
    uWaveCol: { value: [COL.gold.clone(), COL.gold.clone(), COL.gold.clone()] },
    uSpring: { value: [new THREE.Vector4(), new THREE.Vector4()] },        // x z k 半径
    uAur: { value: new THREE.Vector3() },                                  // k、脉动、世界横移
    uMint: { value: COL.mint }, uCyan: { value: COL.cyan }, uRose: { value: COL.rose }, uGold: { value: COL.gold }, uWarm: { value: COL.spring },
    uMistMax: { value: 0.16 },
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: u,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute float aY; varying vec2 vL; varying vec3 vWp; varying float vY;
      void main() {
        vL = position.xz; vY = step(0.25, aY);
        vec4 wp = modelMatrix * vec4(position.x, aY, position.z, 1.0);
        vWp = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vL; varying vec3 vWp; varying float vY;
      uniform sampler2D uSnowTex;
      uniform vec4 uTree[2], uWave[3], uSpring[2]; uniform vec3 uWaveCol[3];
      uniform vec3 uAur, uMint, uCyan, uRose, uGold, uWarm;
      uniform float uMistMax, uTime;
      ${GLSL_HASH}
      ${GLSL_LAMP}
      vec3 outc(vec3 c) { return linearToOutputTexel(vec4(c, 1.0)).rgb; }
      void main() {
        vec3 prem = vec3(0.0); float al = 0.0;
        float r = length(vL);
        float edge = 1.0 - smoothstep(${(R - 0.45).toFixed(2)}, ${(R - 0.05).toFixed(2)}, r);
        float wob = vn(vL * 1.7 + 3.1);
        float snw = smoothstep(0.5, 0.55, texture2D(uSnowTex, vL / ${FIELD_E.toFixed(1)} * 0.5 + 0.5).r);
        float soft = 1.0 - 0.7 * snw;                     // 雪面本来就亮，金光落上去收七成，不许烧成一片白
        // 节日树脚下的暖金光圈：中心一块、外面一道花边似的亮圈
        for (int i = 0; i < 2; i++) {
          vec4 T = uTree[i]; if (T.z < 0.004) continue;
          float d = distance(vL, T.xy) + (wob - 0.5) * 0.28;
          float pool = (1.0 - smoothstep(0.6, 2.3, d)) * 0.15;
          float band = smoothstep(1.46, 1.60, d) * (1.0 - smoothstep(1.64, 1.84, d));
          float seg = smoothstep(0.30, 0.42, vn(vec2(atan(vL.x - T.x, vL.y - T.y) * 4.0, uTime * 0.12)));
          float v = (pool + band * seg * 0.28) * (1.0 + 1.0 * T.w);
          prem += outc(uGold) * v * T.z * mix(0.55, 1.0, vY) * edge * soft * (1.0 - 0.8 * smoothstep(0.15, 0.7, lampAtten(vWp.xz)));
        }
        // 光波：外沿硬、后面拖一截软尾
        for (int i = 0; i < 3; i++) {
          vec4 W = uWave[i]; if (W.w < 0.004) continue;
          float e = W.z - distance(vL, W.xy) + (vn(vL * 2.6) - 0.5) * 0.4;
          float f = smoothstep(0.0, 0.10, e) * (1.0 - smoothstep(0.05, 0.42, e)) * 0.62 + smoothstep(0.0, 0.3, e) * (1.0 - smoothstep(0.1, 2.2, e)) * 0.26;
          prem += outc(uWaveCol[i]) * f * W.w * mix(0.5, 1.0, vY) * edge * soft;
        }
        // 雪面上的极光反光：噪声固定在世界里，雪转过去颜色才会流
        if (uAur.x > 0.004 && vY < 0.5) {
          float sn = snw;
          vec2 q = vWp.xz;
          float fl = vn(vec2(q.x * 0.85 + uTime * 0.22 + uAur.z, q.y * 0.42 - uTime * 0.07)) * 0.7 + vn(vec2(q.x * 2.3 - uTime * 0.16, q.y * 0.9)) * 0.3;
          float b = smoothstep(0.36, 0.44, fl) * 0.5 + smoothstep(0.54, 0.62, fl) * 0.5;
          float hue = vn(vec2(q.x * 0.5 - uTime * 0.11, q.y * 0.36 + 4.0));
          vec3 c = mix(uMint, uCyan, smoothstep(0.42, 0.56, hue)); c = mix(c, uRose, smoothstep(0.62, 0.72, hue));
          float keep = 1.0 - 0.75 * smoothstep(0.1, 0.5, lampAtten(vWp.xz));        // 灯下仍是奶油色
          float a = b * sn * keep * uAur.x * (0.30 + 0.16 * uAur.y) * edge;
          prem = outc(c) * a + prem * (1.0 - a); al = a;
        }
        // 温泉：水边暖光与贴地薄汽
        for (int i = 0; i < 2; i++) {
          vec4 S = uSpring[i]; if (S.z < 0.004) continue;
          vec2 dv = vL - S.xy; float d = length(dv);
          float glow = smoothstep(0.62, 0.92, d) * (1.0 - smoothstep(0.8, 2.0, d + (wob - 0.5) * 0.3)) * 0.26;
          prem += outc(uWarm) * glow * S.z * mix(0.6, 1.0, vY) * soft * (1.0 - 0.85 * smoothstep(0.1, 0.6, lampAtten(vWp.xz)));
          float ang = atan(dv.x, dv.y);
          // 向外缓慢爬的云絮：沿半径方向流动，圈上有缺口，边是一朵一朵的
          vec2 q = dv / max(d, 0.01);
          vec2 wq = dv + 0.5 * (vec2(vn(dv * 0.8 + uTime * 0.05), vn(dv * 0.8 + 9.0 - uTime * 0.04)) - 0.5);
          float n1 = vn(wq * 1.15 - q * uTime * 0.20 + vec2(0.0, vY * 5.0));
          float n2 = vn(wq * 2.9 - q * uTime * 0.30 + 7.0 + vY * 3.0);
          float n = n1 * 0.70 + n2 * 0.30;
          float reach = S.w * (0.62 + 0.85 * vn(vec2(ang * 1.35 + 2.0, uTime * 0.05)));
          float fall = 1.0 - smoothstep(reach * 0.35, reach * 1.1, d);
          float v = n + fall * 0.50 - 0.52;
          float m = 0.50 * smoothstep(0.0, 0.05, v) + 0.50 * smoothstep(0.17, 0.23, v);      // 两级平涂，边是一朵一朵的
          m *= smoothstep(0.85, 1.35, d) * smoothstep(0.0, 0.5, fall) * edge;                // 水面上空留白，看得清泡泡
          float lamp = max(smoothstep(0.02, 0.5, lampAtten(vWp.xz)), 1.0 - smoothstep(0.9, 2.2, d));
          vec3 hi = mix(vec3(0.62, 0.76, 1.0), vec3(1.0, 0.93, 0.78), lamp);
          vec3 lo = mix(vec3(0.42, 0.58, 0.92), vec3(1.0, 0.80, 0.58), lamp);
          vec3 c = mix(lo, hi, smoothstep(0.15, 0.24, v));
          float a = m * S.z * uMistMax * mix(0.62, 0.72, vY);                 // 两层叠加处约到上限
          prem = outc(c) * a + prem * (1.0 - a); al = a + al * (1.0 - a);
        }
        if (max(max(prem.r, prem.g), max(prem.b, al)) < 0.002) discard;
        gl_FragColor = vec4(prem, al);
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 8; mesh.visible = false;
  return { mesh, u, dispose() { g.dispose(); base.dispose(); mat.dispose(); } };
}

// ————————————————————————— 盘面上的极光帘 —————————————————————————
const AN = 96, AM = 8;
function createCurtain(low) {
  const nx = low ? 56 : AN, ny = low ? 5 : AM;
  const count = (nx + 1) * (ny + 1) * MAX_ENTRY;
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3), uvh = new Float32Array(count * 4), idx = [];
  for (let e = 0; e < MAX_ENTRY; e++) {
    const off = e * (nx + 1) * (ny + 1);
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
      const k = off + i * (ny + 1) + j;
      uvh[k * 4] = i / nx; uvh[k * 4 + 1] = j / ny; uvh[k * 4 + 2] = 0; uvh[k * 4 + 3] = e;
      if (i < nx && j < ny) { const a = k, b = k + ny + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aUv', new THREE.BufferAttribute(uvh, 4));       // u、h、沿线弧长、第几处
  g.setIndex(idx);
  const u = {
    ...SHARED,
    uK: { value: [new THREE.Vector4(), new THREE.Vector4()] },                        // 亮线、升起、亮度、种子
    uHit: { value: Array.from({ length: 8 }, () => new THREE.Vector3(0, 0, 0)) },     // 弧长、强度、第几处
    uMint: { value: COL.mint }, uCyan: { value: COL.cyan }, uRose: { value: COL.rose },
    uGain: { value: low ? 0.85 : 1 },
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: u,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    defines: low ? { LOW: 1 } : {},
    vertexShader: /* glsl */ `
      attribute vec4 aUv; uniform vec4 uK[2]; uniform float uTime;
      varying vec4 vU; varying float vFade;
      ${GLSL_LAMP}
      void main() {
        vec4 K = aUv.w < 0.5 ? uK[0] : uK[1];
        float u = aUv.x, h = aUv.y, s = aUv.z;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        // 帘子底边停在冰上，越往上越飘：横向摆、整体向盖子那边倒
        float sway = sin(s * 0.9 + uTime * 0.45) * 0.55 + sin(s * 2.1 - uTime * 0.31) * 0.22;
        vec2 rad = normalize(wp.xz + vec2(1e-4));
        float back = smoothstep(2.5, -5.0, wp.z);                 // 0 靠镜头，1 靠盖子
        float H = mix(2.7, 4.4, back) * K.y;
        wp.xz += rad * sway * h * 0.9;
        wp.z -= h * h * mix(0.4, 1.3, back);
        wp.y += h * H;
        vU = vec4(u, h, s, aUv.w);
        vFade = smoothstep(0.0, 0.14, u) * smoothstep(1.0, 0.86, u) * mix(0.62, 1.0, back) * K.z;
        vFade *= 1.0 - 0.55 * smoothstep(0.1, 0.8, lampAtten((modelMatrix * vec4(position, 1.0)).xz));      // 灯下让位，提灯永远最亮
        if (K.z < 0.003) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 vU; varying float vFade;
      uniform vec4 uK[2]; uniform vec3 uHit[8]; uniform float uTime, uGain;
      ${GLSL_HASH}
      ${GLSL_AURORA}
      vec3 outc(vec3 c) { return linearToOutputTexel(vec4(c, 1.0)).rgb; }
      void main() {
        vec4 K = vU.w < 0.5 ? uK[0] : uK[1];
        float hit = 0.0;
        for (int i = 0; i < 8; i++) {
          vec3 p = uHit[i]; if (p.y < 0.004 || abs(p.z - vU.w) > 0.5) continue;
          float d = (vU.z - p.x) / 0.75; hit += p.y * exp(-d * d);
        }
        vec2 A = auroraBody(vU.z * 0.80 + K.w, vU.y * 0.72, uTime, K.w);
        float a = A.x * vFade;
        // 底边那条亮线：冰上的光条首尾接成一条
        float line = (1.0 - smoothstep(0.0, 0.045, vU.y)) * K.x;
        vec3 c = auroraColor(vU.y * 0.72 / max(A.y, 0.2));
        a *= (0.82 + 0.5 * hit) * uGain;
        a = clamp(a + line * vFade * 0.45, 0.0, 0.9);
        c = mix(c, vec3(0.86, 1.0, 0.94), clamp(hit * 0.35 + line * 0.6, 0.0, 0.75));
        if (a < 0.004) discard;
        gl_FragColor = vec4(outc(c) * a, a * 0.28);             // 大半加色、少半遮盖：不发灰也不糊成一片
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 12; mesh.visible = false;
  /** path：[{x,z}]（转盘本地），写入第 e 段。返回总弧长和每个成员的弧长 */
  function setPath(e, pts) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new V3(p.x, 0.16, p.z)), false, 'centripetal');
    const L = curve.getLength();
    const off = e * (nx + 1) * (ny + 1);
    const p = new V3();
    for (let i = 0; i <= nx; i++) {
      curve.getPointAt(i / nx, p);
      for (let j = 0; j <= ny; j++) {
        const k = off + i * (ny + 1) + j;
        pos[k * 3] = p.x; pos[k * 3 + 1] = p.y; pos[k * 3 + 2] = p.z;
        uvh[k * 4 + 2] = (i / nx) * L;
      }
    }
    g.attributes.position.needsUpdate = true; g.attributes.aUv.needsUpdate = true;
    return L;
  }
  return { mesh, u, setPath, dispose() { g.dispose(); mat.dispose(); } };
}

// ————————————————————————— 首次发现：压暗层 —————————————————————————
function createDimmer() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const u = { uA: { value: 0 }, uC: { value: new THREE.Vector4(0, 0, 0.3, 1) }, uCol: { value: PAL.bg[2].clone().multiplyScalar(0.55) } };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, uniforms: u,
    vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vP; uniform float uA; uniform vec4 uC; uniform vec3 uCol;
      void main() {
        vec2 d = vP - uC.xy; d.x *= uC.w;
        float hole = 1.0 - smoothstep(uC.z * 0.35, uC.z, length(d));
        gl_FragColor = vec4(uCol, uA * (1.0 - 0.95 * hole));
        ${GLSL_OUT}
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 900; mesh.visible = false;
  return { mesh, u, dispose() { geo.dispose(); mat.dispose(); } };
}

// ————————————————————————— 主体 —————————————————————————
/** 从派生状态里挑出带光的东西（节日树每圈带着它们闪一轮） */
export function lightsOf(items) {
  const out = [];
  items.forEach((d, i) => {
    const st = d.states || [];
    const lit = (d.attrs || []).includes('light') || st.includes('lit') || st.includes('litIce') || st.includes('reflection');
    if (!lit && d.kind !== 'lamp' && d.kind !== 'star') return;
    const { x, z } = cellToLocal(d.ring, d.step);
    const ice = st.includes('litIce') || st.includes('reflection');
    out.push({ i, x, z, y: (d.kind === 'star' ? 0.8 : d.kind === 'pine' ? 0.7 : ice ? 0.2 : 0.45) * SCALE(d.ring), s: (d.kind === 'pine' ? 0.9 : 0.62) * SCALE(d.ring), color: ice ? COL.mint : d.kind === 'lamp' ? COL.lamp : COL.gold });
  });
  return out;
}

export function createWonders(world) {
  const low = world.quality === 'low';
  const quads = createQuads(low);
  const layer = createGroundLayer(world, low);
  const curtain = createCurtain(low);
  const dimmer = createDimmer();
  const anchors = { W4: [0, 1].map((i) => { const g = new THREE.Group(); g.name = 'bather-mount-' + i; g.visible = false; world.turntable.add(g); return g; }) };
  world.scene.add(quads.mesh, dimmer.mesh);
  world.turntable.add(layer.mesh, curtain.mesh);

  // 奇观自己的地光占小光源表的末尾几格（最多 3 盏），不动应用层传的那些
  let baseLights = 0;
  const setPL = world.setPointLights;
  let extra = [];
  function applyLights() {
    let n = baseLights;
    for (const [x, z, r, k, col] of extra) {
      if (n >= MAX_POINT_LIGHTS || n - baseLights >= 3) break;
      SHARED.uPL.value[n].set(x, z, r, k); SHARED.uPLCol.value[n].copy(col); n++;
    }
    SHARED.uPLCount.value = n;
  }
  world.setPointLights = (list = []) => { setPL(list); baseLights = Math.min(MAX_POINT_LIGHTS, list.length); applyLights(); };

  let entries = [];                 // { id, key, members:[{x,z,step,ring}], on, tOn, tOff, kOff, ... }
  let lights = [];
  let showers = [];                 // { t, first, seed, stars:[V3 本地] }
  let flashes = [];                 // { t, entry, strength }
  let hits = [];                    // { t, entry, s }
  let rev = null;                   // { id, t0, hold }
  let now = 0, prevT = 0;
  const A = new V3(), B = new V3(), Cc = new V3(), D = new V3();

  // —— 时间曲线 ——
  function kIn(e, t) { return e.instant ? 99 : t - e.tOn; }                       // 登场后过了多少秒
  function gate(e, t) {                                                           // 退场系数
    if (e.on) return 1;
    return 1 - easeInOut((t - e.tOff) / OUT[e.id]);
  }
  const part = (e, t, a, b) => smooth(a, b, kIn(e, t)) * gate(e, t);

  // —— 成员 ——
  let scaleOf = SCALE, topOf = null;
  function memberOf(i, items) {
    const d = typeof items === 'function' ? items(i) : items[i];
    if (!d) return null;
    const { x, z } = cellToLocal(d.ring, d.step);
    return { x, z, ring: d.ring, step: d.step, kind: d.kind, topper: d.links && d.links.topper !== undefined && d.links.topper !== null, scale: scaleOf(d.ring, d) };
  }
  function buildChain(e) {
    // 按拍排成一条：从最大的空档之后起头；同拍取平均半径
    const bySt = new Map();
    for (const m of e.members) { if (!bySt.has(m.step)) bySt.set(m.step, []); bySt.get(m.step).push(m); }
    const steps = [...bySt.keys()].sort((a, b) => a - b);
    let start = 0, gap = -1;
    steps.forEach((s, i) => { const nx = steps[(i + 1) % steps.length]; const d = (nx - s + 32) % 32 || 32; if (d > gap) { gap = d; start = (i + 1) % steps.length; } });
    const order = steps.map((_, i) => steps[(start + i) % steps.length]);
    const nodes = order.map((s) => { const ms = bySt.get(s); const r = ms.reduce((a, m) => a + Math.hypot(m.x, m.z), 0) / ms.length; return { step: s, r, lo: Math.min(...ms.map((m) => Math.hypot(m.x, m.z))), hi: Math.max(...ms.map((m) => Math.hypot(m.x, m.z))) }; });
    const at = (s, r) => { const a = (s / 32) * TAU; return { x: Math.sin(a) * r, z: Math.cos(a) * r }; };
    let pts;
    const span = nodes.length > 1 ? ((nodes[nodes.length - 1].step - nodes[0].step + 32) % 32) : 0;
    if (nodes.length < 3) {                                    // 沿半径方向的一段：从内到外
      const ms = [...e.members].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
      pts = [at(ms[0].step, Math.max(0.9, Math.hypot(ms[0].x, ms[0].z) - 0.7)), ...ms.map((m) => ({ x: m.x, z: m.z })), at(ms[ms.length - 1].step, Math.min(7.0, Math.hypot(ms[ms.length - 1].x, ms[ms.length - 1].z) + 0.7))];
    } else {
      const f = nodes[0], l = nodes[nodes.length - 1];
      pts = [at(f.step - 1.1, f.r), ...nodes.map((n) => at(n.step, n.r)), at(l.step + 1.1, l.r)];
    }
    e.pts = pts; e.span = span;
    // 盖子上的宽度：四块约三分之一，八块以上占满
    e.width = clamp01(lerp(0.42, 1, (e.members.length - 4) / 4));
    const mid = e.members.reduce((a, m) => { a.x += m.x; a.z += m.z; return a; }, { x: 0, z: 0 });
    e.cx = mid.x / e.members.length; e.cz = mid.z / e.members.length;
    e.dirty = true;
  }
  const centerOf = (e) => {
    let x = 0, z = 0;
    const n = e.id === 'W1' || e.id === 'W4' ? 1 : e.members.length;
    for (let i = 0; i < n; i++) { x += e.members[i].x / n; z += e.members[i].z / n; }
    return { x, z };
  };
  function refreshSlots() {
    for (const id of ['W1', 'W2', 'W3', 'W4']) entries.filter((e) => e.id === id).forEach((e, i) => { if (e.slot !== i) { e.slot = i; e.dirty = true; } });
    for (const e of entries) if (e.id === 'W2' && e.dirty && e.slot < MAX_ENTRY) { e.len = curtain.setPath(e.slot, e.pts); e.dirty = false; mapHits(e); }
  }
  function mapHits(e) {
    // 每块冰在帘子上的弧长（找路径上最近的点）
    const curve = new THREE.CatmullRomCurve3(e.pts.map((p) => new V3(p.x, 0, p.z)), false, 'centripetal');
    e.hitAt = e.members.map((m) => {
      let best = 0, bd = 1e9;
      for (let i = 0; i <= 40; i++) { curve.getPointAt(i / 40, A); const d = (A.x - m.x) ** 2 + (A.z - m.z) ** 2; if (d < bd) { bd = d; best = i / 40; } }
      return best * e.len;
    });
  }

  function set(list, items, opts = {}) {
    const t = (opts.t ?? now) + (opts.delay || 0);
    const animate = !!opts.animate;
    if (opts.scaleOf) scaleOf = opts.scaleOf;
    if (opts.topOf) topOf = opts.topOf;
    const want = list.map((w) => {
      const members = w.members.map((i) => memberOf(i, items)).filter(Boolean);
      return { id: w.id, step: w.step, members, key: w.id + ':' + members.map((m) => m.ring + '-' + m.step).sort().join(',') };
    });
    lights = Array.isArray(items) ? lightsOf(items) : (opts.lights || []);
    if (!animate) { entries = entries.filter((e) => e.on && want.some((w) => w.key === e.key)); showers = []; flashes = []; hits = []; }
    const used = new Set();
    for (const w of want) {
      // 同一处（成员有重叠）的同种奇观视为同一个：只更新成员，不重播
      let e = entries.find((x) => x.on && !used.has(x) && x.key === w.key)
        || entries.find((x) => x.on && !used.has(x) && x.id === w.id && x.members.some((a) => w.members.some((b) => a.ring === b.ring && a.step === b.step)));
      if (!e) {
        e = { id: w.id, on: true, tOn: t, tOff: 0, instant: !animate, slot: -1 };
        entries.push(e);
        if (animate && w.id === 'W3') showers.push({ t: t + 0.2, first: true, seed: 7 + w.step * 13, entry: e });
        if (animate && w.id === 'W1') flashes.push({ t: t + 1.45, entry: e, s: 1 });
      } else if (!animate) e.instant = true;
      used.add(e);
      e.step = w.step; e.members = w.members;
      if (e.key !== w.key) { e.key = w.key; if (w.id === 'W2') buildChain(e); }
    }
    for (const e of entries) if (e.on && !used.has(e)) { e.on = false; e.tOff = t; }
    if (!animate) entries = entries.filter((e) => e.on);
    refreshSlots();
  }

  /** 首次发现：全盒暗一拍，再亮起来，亮起时一圈光波扫过转盘。返回表演真正开始的时刻 */
  function reveal(id, t0 = now, opts = {}) {
    const hold = Math.max(0.3, opts.beatSeconds ?? 0.42);
    const e = [...entries].reverse().find((x) => x.id === id && x.on);
    rev = { id, t0, hold, entry: e || null, made: now };       // t0 可以在将来（排在传导走完之后），made 用来认时间回拨
    const start = t0 + REVEAL.fall + hold * 0.55;
    if (e) {
      e.instant = false; e.tOn = start;
      showers = showers.filter((s) => s.entry !== e); flashes = flashes.filter((f) => f.entry !== e);
      if (id === 'W3') showers.push({ t: start + 0.2, first: true, seed: 7 + e.step * 13, entry: e });
      if (id === 'W1') flashes.push({ t: start + 1.45, entry: e, s: 1 });
    }
    return start;
  }

  /** 每拍一次：{ beat, step?, t? }。step 缺省为 beat % 32 */
  function onBeat(info) {
    const t = info.t ?? now;
    const step = info.step ?? (((info.beat % 32) + 32) % 32);
    for (const e of entries) {
      if (!e.on) continue;
      if (e.id === 'W1' && step === 0 && kIn(e, t) > IN.W1) flashes.push({ t, entry: e, s: 0.7 });
      if (e.id === 'W3' && step === e.step && kIn(e, t) > 0.5) showers.push({ t, first: false, seed: 31 + (info.beat | 0), entry: e });
      if (e.id === 'W2') e.members.forEach((m, i) => { if (m.step === step && e.hitAt) hits.push({ t, entry: e, s: e.hitAt[i] }); });
    }
    if (hits.length > 24) hits.splice(0, hits.length - 24);
    if (flashes.length > 8) flashes.splice(0, flashes.length - 8);
    if (showers.length > 6) showers.splice(0, showers.length - 6);
  }

  // —— 亮度系数 ——
  function dimAt(t) {                        // 1 = 正常，0 = 全暗；亮起时略过冲
    if (!rev) return 1;
    const a = t - rev.t0;
    if (a < 0 || a > REVEAL.fall + rev.hold + REVEAL.rise + 0.4) return 1;
    if (a < REVEAL.fall) return 1 - easeInOut(a / REVEAL.fall);
    const b = a - REVEAL.fall - rev.hold;
    if (b < 0) return 0;
    return easeInOut(b / REVEAL.rise) + 0.1 * hump(b / (REVEAL.rise + 0.35) * 1.0) * (b > REVEAL.rise * 0.5 ? 1 : 0);
  }
  const waveR = (a) => 15.5 * easeOut(a / 1.0) * 0.75 + 15.5 * 0.25 * clamp01(a / 1.0);
  /** 转盘本地 (x,z) 处带光的东西此刻的亮度系数：平时 1；节日树的光波经过时最高 1.9；首次发现压暗时最低 0.15 */
  function glowAt(x, z, t = now) {
    let g = 1;
    for (const f of flashes) {
      const m = f.entry.members[0];
      const d = Math.hypot(x - m.x, z - m.z);
      const a = t - f.t - d / 14;                          // 由近到远：全盘约 0.8 秒
      if (a > 0 && a < 0.55) g += f.s * 0.9 * (a < 0.07 ? a / 0.07 : 1 - easeInOut((a - 0.07) / 0.48));
    }
    const dim = dimAt(t);
    return Math.min(g, 1.9) * (dim >= 1 ? dim : 0.15 + 0.85 * dim);
  }

  // ——————————————— 每帧 ———————————————
  /** 灯光对转盘本地某点的照度 0..1（与 GLSL 的 lampAtten 同一条曲线），灯下的地光要收一点免得过曝 */
  function lampAt(x, z) {
    toWorld(x, 0, z, D);
    const S = SHARED.uSpot.value, dx = D.x - S.x, dz = D.z - S.y;
    const q = Math.hypot((dx * S.z + dz * S.w) / 3.4, (-dx * S.w + dz * S.z) / 2.4);
    return (1 - smooth(0.25, 2.0, q)) * SHARED.uLampLevel.value;
  }
  const toWorld = (x, y, z, out) => world.turntable.localToWorld(out.set(x, y, z));
  const lidPt = (x, up, out, off = -0.16) => world.box.lid.localToWorld(out.set(x, off, up));   // up：离合页的距离

  function meteor(a, b, t, t0, dur, w, seed, alpha = 1) {
    const x = (t - t0) / dur;
    if (x <= 0 || x > 2.6) return;
    const hp = Math.min(1, x), tp = clamp01(x < 1 ? x - 0.8 : 0.2 + (x - 1) * 0.5);
    const fade = x < 1 ? 1 : 1 - smooth(1, 2.5, x);
    A.copy(a).lerp(b, tp); B.copy(a).lerp(b, hp);
    const drop = A.distanceTo(B);
    if (drop < 0.05) return;
    quads.seg(A, B, w, COL.gold, alpha * fade * Math.min(1, x * 6), SH.meteor, { seed, over: w * 0.6 });
    if (x < 1.15) quads.add(B, [w * 2.7, w * 2.7], COL.core, alpha * (x < 1 ? 1 : 1 - (x - 1) / 0.15), SH.spark, { rot: seed + x * 0.8 });
    // 沿途抖落的星屑
    const rnd = mulberry32((seed * 1000) | 0);
    for (let i = 0; i < (low ? 2 : 4); i++) {
      const q = 0.25 + rnd() * 0.7, born = q * 0.95;
      const age = (x - born) * dur;
      if (age <= 0 || age > 0.75) continue;
      D.copy(a).lerp(b, q); D.y -= age * age * 1.6; D.x += (rnd() - 0.5) * 0.5 * age; D.z += (rnd() - 0.5) * 0.5 * age;
      const s = (0.07 + rnd() * 0.07) * (1 - age / 0.75);
      quads.add(D, [s, s], i % 2 ? COL.gold : COL.core, alpha * 0.95, SH.spark, { rot: rnd() * 3 + age * 2 });
    }
  }
  function drawShower(sh, t) {
    const age = t - sh.t;
    if (age < 0 || age > 3.2) return;
    const rnd = mulberry32(sh.seed * 2654435761);
    const ms = [...sh.entry.members].sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z));
    // 四颗星连成一条亮线，再射向盖子
    const k = age / 0.5;
    if (k < 1.6) {
      const inn = ms[ms.length - 1], out = ms[0];
      toWorld(out.x, 0.82 * out.scale, out.z, A); toWorld(inn.x, 0.82 * inn.scale, inn.z, B);
      const a0 = k < 0.2 ? k / 0.2 : 1 - smooth(0.4, 1.2, k);
      D.copy(A).lerp(B, easeOut(k * 2.2));
      quads.seg(A.clone(), D.clone(), 0.10, COL.goldMid, 0.5 * a0, SH.meteor, { seed: 3.3, over: 0.1 });
      for (const m of ms) { toWorld(m.x, 0.82 * m.scale, m.z, D); quads.add(D, [0.6, 0.6], COL.goldMid, 0.42 * a0, SH.flare, { push: 0.15 }); }
      const kk = (k - 0.35) / 0.9;
      if (kk > 0 && kk < 1.3) {
        lidPt(2.6, 10.5, Cc);
        D.copy(B).lerp(Cc, easeOut(kk)); A.copy(B).lerp(Cc, Math.max(0, easeOut(kk) - 0.4));
        quads.seg(A.clone(), D.clone(), 0.09, COL.gold, 0.8 * (1 - smooth(0.8, 1.3, kk)), SH.meteor, { seed: 5.1 });
      }
    }
    // 盖子夜空里的流星：右上到左下；后两三颗越过盒沿落到前景
    const port = world.camera.aspect < 1;            // 竖屏：画得粗一点、铺到夜空中上部；越过盒沿的几颗落在画面里
    const nLid = sh.first ? 7 : 4, nOut = sh.first ? 3 : 2;
    const t1 = sh.t + 0.42;
    for (let i = 0; i < nLid; i++) {
      // 一半落在横屏也看得到的下半幅，一半在上半幅（竖屏和礼物机位看得到）
      const hi = i % 2, x0 = -0.2 + rnd() * 5.6, up0 = (hi ? 9.0 + rnd() * 4.6 : 5.6 + rnd() * 2.8) + (port ? 1.2 : 0), len = (4.6 + rnd() * 2.8) * (port ? 1.25 : 1);
      const ux = -0.9, uy = -0.34 - rnd() * 0.14;
      lidPt(x0, up0, A); const a = A.clone();
      let x1 = x0 + ux * len, up1 = up0 + uy * len;
      lidPt(x1, Math.max(1.0, up1), A); const b = A.clone();
      meteor(a, b, t, t1 + i * 0.075 + rnd() * 0.1, 0.5, (0.10 + rnd() * 0.05) * (port ? 1.7 : 1), i + 1.7 + rnd(), 0.95);
    }
    const outs = port ? [
      [[2.2, 9.4], [-5.6, -2.2, 8.4]],             // 从夜空斜着越过转盘，落到左前盒沿外
      [[5.2, 10.6], [6.2, -2.4, 8.2]],
      [[-1.6, 9.0], [-7.6, 1.4, -2.2]],
    ] : [
      [[2.6, 8.6], [-11.6, 0.2, 3.4]],            // 掠过提灯外侧，落到左前方
      [[6.2, 10.4], [9.2, -2.4, 8.6]],             // 贴着右侧盒沿落到右前方
      [[-2.0, 8.4], [-13.2, 2.8, -4.2]],           // 从左缘飞出盖子，划进背景
    ];
    for (let i = 0; i < nOut; i++) {
      const [[sx, su], e] = outs[(i + (sh.first ? 0 : sh.seed % 3)) % 3];
      lidPt(sx + (rnd() - 0.5) * 1.6, su, A); const a = A.clone();
      const b = new V3(e[0] + (rnd() - 0.5) * 1.2, e[1], e[2] + (rnd() - 0.5) * 1.2);
      const st = t1 + 0.3 + i * 0.26, dur = 0.62;
      meteor(a, b, t, st, dur, port ? 0.2 : 0.15, 20 + i * 1.7 + (sh.seed % 7), 1);
      // 落点散开的一把星屑
      const la = t - st - dur;
      if (la > 0 && la < 1.0) {
        for (let j = 0; j < (low ? 4 : 7); j++) {
          const an = (j / 7) * TAU + i, v = 0.8 + rnd() * 1.1;
          D.set(b.x + Math.cos(an) * v * easeOut(la) * 0.9, b.y + 0.5 * v * easeOut(la) - la * la * 1.3, b.z + Math.sin(an) * 0.4);
          const s = (0.1 + rnd() * 0.1) * (1 - la);
          quads.add(D, [s, s], j % 2 ? COL.gold : COL.core, 1, SH.spark, { rot: an + la * 3 });
        }
        quads.add(b, [1.3, 1.3], COL.gold, 0.55 * (1 - la) ** 2, SH.dot);
      }
    }
  }

  function drawTree(e, t) {
    const m = e.members[0], s = m.scale;
    const topY = 2.2 * s;
    const gone = e.on ? 1 : 1 - smooth(0, 0.35, t - e.tOff);        // 退场时树先缩回，光柱与十字芒要收得更快
    const kBeam = part(e, t, 1.0, 1.9) * gone, g = gate(e, t);
    let flash = 0;
    for (const f of flashes) if (f.entry === e) { const a = t - f.t; if (a >= 0 && a < 0.9) flash = Math.max(flash, f.s * (a < 0.08 ? a / 0.08 : 1 - easeInOut((a - 0.08) / 0.8))); }
    toWorld(m.x, topY + 0.1, m.z, Cc);
    const tp = topOf && topOf(m.ring, m.step, D);              // 有真树尖就跟着真树尖（树摇、星星都对得上）
    if (tp && Math.abs(tp.y - Cc.y) < 1.2) Cc.copy(tp);
    // 光柱：从树尖往上散开的几笔
    if (kBeam > 0.01) {
      A.copy(Cc); B.copy(Cc); B.y += 4.6 * easeOut(kIn(e, t) > 50 ? 1 : (kIn(e, t) - 1.0) / 0.9);
      quads.seg(A.clone(), B.clone(), 0.8, COL.gold, (0.75 + 0.3 * flash) * kBeam, SH.pillar, { seed: e.slot * 3.7 });
    }
    // 树尖十字芒
    const kf = part(e, t, 1.1, 1.35) * gone;
    const pop = kIn(e, t) < 50 ? hump((kIn(e, t) - 1.1) / 0.5) : 0;
    const tw = 0.9 + 0.1 * Math.sin(t * 2.3);
    if (kf > 0.01) quads.add(Cc, [1.25 * tw * (1 + 0.5 * flash + 0.7 * pop), 1.55 * tw * (1 + 0.5 * flash + 0.7 * pop)], COL.gold, (0.62 - 0.34 * lampAt(m.x, m.z)) * kf, SH.flare, { push: 0.5 });
    // 星屑：绕树螺旋落下的一把
    const n = low ? 12 : 22;
    const rnd = mulberry32(404 + e.slot);
    const kd = part(e, t, 0.9, 1.8);
    for (let i = 0; i < n; i++) {
      const P = 3.4 + rnd() * 2.2, ph = rnd(), a0 = rnd() * TAU, r1 = 0.35 + rnd() * 0.75;
      const k = ((t / P + ph) % 1);
      const y = topY + 0.5 + 1.5 * (1 - k) * 0.9 - 2.4 * k;
      const a = a0 + k * 3.2 + t * 0.15;
      const rr = (0.12 + r1 * Math.sqrt(k)) * s;
      toWorld(m.x, 0, m.z, D); D.x += Math.sin(a) * rr; D.z += Math.cos(a) * rr; D.y = Math.max(0.2, y * 1.0);
      const al = hump(k) * kd * (0.6 + 0.4 * Math.sin(t * 5 + i * 1.9));
      const sz = (0.07 + 0.08 * rnd()) * (1 + 0.8 * flash);
      quads.add(D, [sz, sz], i % 3 ? COL.gold : COL.core, al, SH.spark, { rot: a });
    }
    // 窜高时每一节的草浪
    if (!e.instant && e.on) for (let i = 0; i < 5; i++) { const tn = e.tOn + 0.2 + i * 0.18; if (prevT < tn && t >= tn && t - prevT < 0.2) world.pulseAt(m.x, m.z, 0.5 + 0.12 * i); }
    return { k: part(e, t, 0.2, 1.4), flash, g };
  }

  function drawSpring(e, t) {
    const m = e.members[0];
    const a = kIn(e, t), g = gate(e, t);
    toWorld(m.x, 0.2, m.z, Cc);
    const sc = m.scale, under = lampAt(m.x, m.z);
    // 登场：一大团白汽腾起，先鼓起来再向两边翻开
    if (!e.instant && a > 0.35 && a < 2.6) {
      for (let i = 0; i < 11; i++) {
        const born = 0.35 + (i % 4) * 0.09 + i * 0.012, k = (a - born) / (1.25 + (i % 4) * 0.14);
        if (k <= 0 || k >= 1) continue;
        const an = (i / 11) * TAU + 0.6, rr = (0.12 + 0.85 * easeOut(k)) * sc;
        D.set(Cc.x + Math.sin(an) * rr, 0.25 + (0.35 + 0.75 * ((i * 0.37) % 1)) * easeOut(k) * sc, Cc.z + Math.cos(an) * rr * 0.8);
        const s = (0.34 + 0.50 * easeOut(k)) * sc;
        quads.add(D, [s * 1.25, s], i % 3 ? WARM : COOL, 0.5 * Math.min(1, k * 6) * (1 - smooth(0.45, 1, k)) * g, SH.puff, { add: 0, seed: 0.13 + i * 0.217, rot: (i % 2 ? 1 : -1) * 0.12 });
      }
    }
    // 常驻：水面上方一柱慢慢升的汽，贴地的几大团往外爬
    const kp = part(e, t, 1.2, 2.2);
    const n = low ? 7 : 12;
    for (let i = 0; i < n; i++) {
      const P = 8.5 + (i % 4) * 1.3, k = (t / P + i * 0.6180) % 1;
      const an = i * 2.3999 + Math.floor(t / P + i * 0.618) * 1.1;
      const rr = 1.15 + (MIST_R * 0.74) * k;
      D.set(m.x + Math.sin(an) * rr, 0, m.z + Math.cos(an) * rr);
      if (Math.hypot(D.x, D.z) > R - 0.7) continue;
      toWorld(D.x, 0.36, D.z, D);
      const s = 0.55 + 0.65 * Math.sqrt(k);
      quads.add(D, [s * 1.55, s * 0.60], k < 0.3 ? WARM : COOL, 0.15 * Math.min(1, k * 5) * (1 - smooth(0.6, 1, k)) * kp, SH.puff, { add: 0, seed: 0.31 + i * 0.173 });
    }
    for (let i = 0; i < 6; i++) {
      const P = 3.4 + (i % 3) * 0.4, k = (t / P + i * 0.1667) % 1;
      D.set(Cc.x + (Math.sin(i * 2.1 + t * 0.2) * 0.2 + 0.25 * k) * sc, 0.52 + 1.3 * k * sc, Cc.z - 0.42 * sc + Math.cos(i * 1.7) * 0.12);
      const s = (0.24 + 0.46 * k) * sc;
      quads.add(D, [s * 1.2, s], WARM, (0.22 - 0.07 * under) * Math.min(1, k * 5) * (1 - smooth(0.45, 1, k)) * kp, SH.puff, { add: 0, seed: 0.71 + i * 0.29 });
    }
    const spread = e.instant ? 1 : easeOut((a - 0.6) / 1.6);
    return { k: part(e, t, 0.3, 1.2), r: MIST_R * spread };
  }

  function update(dt, t) {
    now = t !== undefined ? t : now + dt;
    t = now;
    world.turntable.updateMatrixWorld(true);
    world.box.lid.updateWorldMatrix(true, false);
    entries = entries.filter((e) => e.on || t - e.tOff < OUT[e.id] + 0.05);
    refreshSlots();
    flashes = flashes.filter((f) => t - f.t < 1.6); showers = showers.filter((s) => t - s.t < 3.4); hits = hits.filter((h) => t - h.t < 1.6);
    const vis = world.turntable.visible;

    quads.begin();
    const L = layer.u;
    for (const a of [L.uTree.value, L.uSpring.value]) for (const v of a) v.set(0, 0, 0, 0);
    for (const v of L.uWave.value) v.set(0, 0, 0, 0);
    L.uAur.value.set(0, 0, 0);
    for (const v of curtain.u.uK.value) v.set(0, 0, 0, 0);
    for (const g of anchors.W4) g.visible = false;
    extra = [];
    const lidFx = world.box.lidFx;
    if (lidFx) { lidFx.aur.value[0].set(0, 0, 0, 0); lidFx.aur.value[1].set(0, 0, 0, 0); lidFx.star.value = 0; if (lidFx.port) lidFx.port.value = world.camera.aspect < 1 ? 1 : 0; }
    let layerOn = false, curtainOn = false, waves = 0, aurK = 0;

    // 汽先画（遮盖混合），再画加色的光
    for (const e of entries) if (e.id === 'W4' && e.slot < MAX_ENTRY) {
      const r = drawSpring(e, t), m = e.members[0];
      L.uSpring.value[e.slot].set(m.x, m.z, r.k, r.r); layerOn ||= r.k > 0;
      if (r.k > 0.01) extra.push([m.x, m.z, 1.8, 0.30 * r.k * (1 - 0.8 * lampAt(m.x, m.z)), COL.spring]);
      const mt = anchors.W4[e.slot];
      mt.visible = true; mt.position.set(m.x, POND_Y * m.scale, m.z); mt.rotation.y = Math.atan2(m.x, m.z);
      mt.userData.k = r.k; mt.userData.entry = e.key;
    }
    for (const e of entries) {
      if (e.slot >= MAX_ENTRY) continue;
      if (e.id === 'W1') {
        const r = drawTree(e, t), m = e.members[0];
        L.uTree.value[e.slot].set(m.x, m.z, r.k, r.flash); layerOn ||= r.k > 0;
        if (r.k > 0.01) extra.push([m.x, m.z, 2.6 + 0.5 * r.flash, (0.5 + 0.15 * r.flash) * r.k * (1 - 0.8 * lampAt(m.x, m.z)), COL.gold]);
      } else if (e.id === 'W2') {
        const a = e.instant ? 99 : t - e.tOn, g = gate(e, t);
        let pulse = 0;
        for (const h of hits) if (h.entry === e) { const q = t - h.t; if (q >= 0) pulse = Math.max(pulse, q < 0.06 ? q / 0.06 : 1 - easeInOut((q - 0.06) / 0.8)); }
        const breath = 0.9 + 0.1 * Math.sin(t * 0.9 + e.slot);
        const line = smooth(0, 0.4, a) * (1 - 0.65 * smooth(0.9, 1.8, a)) * g;
        const up = easeOut((a - 0.35) / 1.2) * (0.35 + 0.65 * g);
        curtain.u.uK.value[e.slot].set(line, Math.max(0.02, up), smooth(0, 0.5, a) * g * breath, 1.7 + e.slot * 9.1);
        curtainOn = true;
        const kl = smooth(0.8, 2.0, a) * g;
        toWorld(e.cx, 0, e.cz, D);
        if (lidFx) lidFx.aur.value[e.slot].set(kl * breath, e.width * (0.25 + 0.75 * easeOut((a - 0.8) / 1.2)), (D.x / R) * 0.20, pulse);
        aurK = Math.max(aurK, kl);
        L.uAur.value.set(aurK, Math.max(L.uAur.value.y, pulse), D.x * 0.12); layerOn ||= kl > 0;
      }
    }
    // 极光随冰所在的拍脉动
    for (let i = 0; i < 8; i++) {
      const h = hits[hits.length - 1 - i], v = curtain.u.uHit.value[i];
      if (!h || h.entry.slot >= MAX_ENTRY) { v.set(0, 0, 0); continue; }
      const q = t - h.t;
      v.set(h.s, q < 0 ? 0 : (q < 0.06 ? q / 0.06 : 1 - easeInOut((q - 0.06) / 0.95)), h.entry.slot);
    }
    for (const s of showers) drawShower(s, t);
    if (lidFx) for (const s of showers) { const q = t - s.t - 0.3; if (q > 0 && q < 1.8) lidFx.star.value = Math.max(lidFx.star.value, q < 0.1 ? q / 0.1 : 1 - easeInOut((q - 0.1) / 1.6)); }
    // 节日树的光波：地面一道，经过带光的东西时闪一下
    for (const f of flashes) {
      const q = t - f.t;
      if (q < 0 || q > 1.1) continue;
      const m = f.entry.members[0];
      if (waves < 3) { L.uWave.value[waves].set(m.x, m.z, q * 14, f.s * (1 - smooth(0.55, 1.1, q))); L.uWaveCol.value[waves].copy(COL.gold); waves++; layerOn = true; }
      for (const li of lights) {
        const d = Math.hypot(li.x - m.x, li.z - m.z), a = q - d / 14;
        if (a <= 0 || a > 0.55) continue;
        const k = f.s * (a < 0.07 ? a / 0.07 : 1 - easeInOut((a - 0.07) / 0.48));
        toWorld(li.x, li.y, li.z, D);
        quads.add(D, [li.s * (0.7 + 0.5 * k), li.s * (0.7 + 0.5 * k)], li.color, 0.75 * k, SH.flare, { push: 0.3 });
      }
    }
    // 首次发现
    const dim = dimAt(t);
    if (world.box.setDim) world.box.setDim(dim);
    if (world.sky.setWonderDim) world.sky.setWonderDim(dim);
    dimmer.u.uA.value = 0.62 * (1 - Math.min(1, dim));
    dimmer.mesh.visible = dimmer.u.uA.value > 0.01;
    if (rev) {
      const e = rev.entry, m = e && e.members[0] ? centerOf(e) : { x: 0, z: 0 };
      if (dimmer.mesh.visible) {
        // 在主角周围留一块软边的亮区
        toWorld(m.x, rev.id === 'W1' ? 1.1 : 0.4, m.z, D).project(world.camera);
        const px = D.x, py = D.y;
        toWorld(m.x, 0.4, m.z, D); D.addScaledVector(A.setFromMatrixColumn(world.camera.matrixWorld, 1), rev.id === 'W1' ? 3.4 : rev.id === 'W4' ? 2.6 : 3.6).project(world.camera);
        dimmer.u.uC.value.set(px, py, Math.max(0.12, Math.abs(D.y - py)), world.camera.aspect);
      }
      const q = t - rev.t0 - REVEAL.fall - rev.hold;
      if (q > 0 && q < REVEAL.sweep && waves < 3) {
        L.uWave.value[waves].set(m.x, m.z, waveR(q / REVEAL.sweep), 1.0 * (1 - smooth(0.6, 1, q / REVEAL.sweep)));
        L.uWaveCol.value[waves].copy(rev.id === 'W2' ? COL.mint : COL.core); waves++; layerOn = true;
      }
      if (t - rev.t0 > 6 || t < rev.made - 0.01) rev = null;
    }
    quads.end();
    if (!vis) quads.mesh.visible = false;
    layer.mesh.visible = layerOn && vis;
    curtain.mesh.visible = curtainOn && vis;
    // 奇观的地光（压暗时跟着暗）
    for (const e of extra) e[3] *= dim >= 1 ? 1 : 0.4 + 0.6 * dim;
    if (dim < 1 && rev && rev.entry && rev.entry.members[0]) { const c = centerOf(rev.entry); extra.unshift([c.x, c.z, rev.id === 'W2' || rev.id === 'W3' ? 2.6 : 1.9, 0.62 * (1 - dim), rev.id === 'W2' ? COL.mint : COL.core]); }   // 只剩主角亮着
    applyLights();
    prevT = t;
  }

  return {
    set, onBeat, reveal, update, glowAt,
    /** 全盒压暗系数：1 正常，0 全暗（首次发现时） */
    dim: () => dimAt(now),
    /** 泡泡的挂点（转盘本地，y 在水面）：第 i 眼温泉。visible=false 表示没有温泉；userData.k 是登场进度 0..1 */
    batherMount: (i = 0) => anchors.W4[i],
    /** 回到没有任何奇观的状态（拨时间、载入盒子前用） */
    reset() { entries = []; showers = []; flashes = []; hits = []; rev = null; lights = []; },
    active: () => entries.map((e) => ({ id: e.id, on: e.on, key: e.key })),
    stats: () => ({ quads: quads.count, draws: [quads.mesh, layer.mesh, curtain.mesh, dimmer.mesh].filter((m) => m.visible).length }),
    durations: { in: IN, out: OUT, reveal: REVEAL },
    dispose() {
      world.setPointLights = setPL;
      for (const m of [quads.mesh, dimmer.mesh]) world.scene.remove(m);
      for (const m of [layer.mesh, curtain.mesh, ...anchors.W4]) world.turntable.remove(m);
      quads.dispose(); layer.dispose(); curtain.dispose(); dimmer.dispose();
    },
  };
}
