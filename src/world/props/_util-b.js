// 建模乙的公共小工具：合批、带自发光标记的三段软阶材质、单批次特效贴片、补间与方向换算。
// 只被 lamp / snow / pond / mill / star 使用。没有 default 的 id，所以不会被当成道具注册。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createToonMaterial, toneGeo } from '../materials.js';
import { mulberry32, SHARED, LIGHT } from '../shared.js';

// —— 几何体 ——

/** 去索引、删 uv、刷三级顶点色和自发光标记，准备合并。glow=1 的部件不受光，直接显示「中」级色 × uGlowGain */
export function bake(geo, tones, glow = 0) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (g.attributes.uv1) g.deleteAttribute('uv1');
  if (!g.attributes.normal) g.computeVertexNormals();
  toneGeo(g, tones);
  const n = g.attributes.position.count;
  g.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(n).fill(glow), 1));
  return g;
}

/** 平直着色：每个三角形用自己的面法线（保留可见的大切面） */
export function flatten(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  const p = g.attributes.position, nrm = g.attributes.normal;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    const n = b.sub(a).cross(c.sub(a)).normalize();
    for (let k = 0; k < 3; k++) nrm.setXYZ(i + k, n.x, n.y, n.z);
  }
  return g;
}

export function merge(list) {
  const g = mergeGeometries(list, false);
  list.forEach((x) => x.dispose());
  return g;
}

export const triCount = (geo) => (geo.index ? geo.index.count : geo.attributes.position.count) / 3;

// —— 材质 ——

/**
 * 三段软阶材质（与 createToonMaterial 同一套光），另加：
 *  - 顶点属性 aGlow：1 的部件不受光，显示「中」级色 × uGlowGain（灯身、星星这种自发光体）
 *  - uTint：rgb + 量，整体向某色偏（雪化前变橙）
 */
export function createPropMaterial(o = {}) {
  const m = createToonMaterial(o);
  m.uniforms.uGlowGain = { value: 1 };
  m.uniforms.uTint = { value: new THREE.Vector4(1, 1, 1, 0) };
  m.vertexShader = m.vertexShader.replace('void main() {', 'attribute float aGlow;\nvarying float vGlow;\nvoid main() {\n vGlow = aGlow;');
  // 背光面对比：lo 为背光面的明暗底（原材质 0.42），gam > 1 时背光面更快落到「中/暗」级。
  // 雪堆在灯下也要有一块明确的蓝色暗面，才和地上的雪斑分得开（美术圣经 6 节 snow）
  m.uniforms.uLo = { value: o.lo ?? 0.42 };
  m.uniforms.uGam = { value: o.gam ?? 1 };
  // sky：朝上的面在离灯很远时也停在「中」级（月光下的本色），侧面落到「暗」级，鼓起来的东西才和平铺的雪斑分得开
  m.uniforms.uSky = { value: o.sky ?? 0 };
  m.fragmentShader = 'varying float vGlow;\nuniform float uGlowGain;\nuniform vec4 uTint;\nuniform float uLo, uGam, uSky;\n' + m.fragmentShader.replace(
    'float v = a * (0.42 + 0.58 * f);',
    'float v = a * (uLo + (1.0 - uLo) * pow(f, uGam));',
  ).replace(
    'v = max(v, uFloor);',
    'v = max(v, uFloor);\n        v = max(v, uSky * smoothstep(0.35, 0.95, n.y));',
  ).replace(
    '#include <colorspace_fragment>',
    `gl_FragColor.rgb = mix(gl_FragColor.rgb, uTint.rgb, uTint.a);
     gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(md, lt, uFlash * 0.5) * uGlowGain, vGlow);
     #include <colorspace_fragment>`,
  );
  return m;
}

// —— GLSL 片段 ——

export const GLSL_STAR5 = /* glsl */ `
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
`;

// —— 特效贴片批次：一个道具的全部粒子、光晕、地面光圈、风线共用一个绘制调用 ——

export const SHAPE = { glow: 0, dot: 1, sparkle: 2, star: 3, puff: 4, flame: 5, ring: 6, arc: 7, line: 8, petal: 9, disc: 10, stream: 11, cloud: 12 };
export const MODE = { billboard: 0, flat: 1, segment: 2 };

const _c = new THREE.Color();

export class FxBatch {
  constructor(cap = 48) {
    this.cap = cap;
    this.n = 0;
    this.sizeScale = 1;
    const g = new THREE.BufferGeometry();
    const corner = new Float32Array(cap * 8);
    const idx = [];
    for (let i = 0; i < cap; i++) {
      corner.set([-1, -1, 1, -1, 1, 1, -1, 1], i * 8);
      const b = i * 4;
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    g.setIndex(idx);
    const dyn = (k, size) => {
      const a = new THREE.BufferAttribute(new Float32Array(cap * 4 * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(k, a);
      return a;
    };
    g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
    // position 只用来满足 three 的包围盒；真正的位置在 aA
    this.aPos = dyn('position', 3);
    this.aA = dyn('aA', 3);
    this.aB = dyn('aB', 3);
    this.aSize = dyn('aSize', 2);
    this.aCol = dyn('aCol', 4);
    this.aMisc = dyn('aMisc', 4);
    this.aBias = dyn('aBias', 1);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 3);
    this.geometry = g;
    this.material = new THREE.ShaderMaterial({
      uniforms: { uCore: { value: new THREE.Color('#FFF2C4') } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        attribute vec2 aCorner; attribute vec3 aA; attribute vec3 aB; attribute vec2 aSize;
        attribute vec4 aCol; attribute vec4 aMisc; attribute float aBias;
        varying vec2 vUv; varying vec4 vCol; varying vec2 vShape;
        void main() {
          vUv = aCorner; vCol = aCol; vShape = aMisc.xy;
          float cr = cos(aMisc.z), sr = sin(aMisc.z);
          vec2 c = aCorner * aSize * 0.5;
          vec2 o = vec2(c.x * cr - c.y * sr, c.x * sr + c.y * cr);
          vec4 mv;
          if (aMisc.w < 0.5) {
            mv = modelViewMatrix * vec4(aA, 1.0); mv.xy += o;
          } else if (aMisc.w < 1.5) {
            mv = modelViewMatrix * vec4(aA + vec3(o.x, 0.0, o.y), 1.0);
          } else {
            vec4 a = modelViewMatrix * vec4(aA, 1.0), b = modelViewMatrix * vec4(aB, 1.0);
            vec2 d = b.xy - a.xy; d = d / max(length(d), 1e-5);
            mv = mix(a, b, aCorner.y * 0.5 + 0.5);
            mv.xy += vec2(-d.y, d.x) * aCorner.x * aSize.x * 0.5;
          }
          mv.z += aBias;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uCore;
        varying vec2 vUv; varying vec4 vCol; varying vec2 vShape;
        ${GLSL_STAR5}
        void main() {
          vec2 p = vUv; float d = length(p); float a = 0.0;
          vec3 col = vCol.rgb;
          int s = int(vShape.x + 0.5);
          if (s == 0) {            // 光晕：与 materials.glowTexture 同一条曲线
            a = d < 0.2 ? mix(1.0, 0.5, d / 0.2) : d < 0.5 ? mix(0.5, 0.13, (d - 0.2) / 0.3) : mix(0.13, 0.0, clamp((d - 0.5) / 0.5, 0.0, 1.0));
          } else if (s == 1) {     // 实心小圆
            a = 1.0 - smoothstep(0.7, 1.0, d);
          } else if (s == 2) {     // 十字闪光
            float ax = abs(p.x), ay = abs(p.y);
            float h = (1.0 - smoothstep(0.0, 0.16 * (1.0 - ay) + 0.01, ax)) * (1.0 - ay);
            float v = (1.0 - smoothstep(0.0, 0.16 * (1.0 - ax) + 0.01, ay)) * (1.0 - ax);
            a = clamp(max(max(h, v), exp(-d * d * 18.0)), 0.0, 1.0);
          } else if (s == 3) {     // 五角星
            a = 1.0 - smoothstep(-0.03, 0.05, sdStar5(p, 0.95, 0.45));
          } else if (s == 4) {     // 汽团
            a = smoothstep(1.0, 0.15, d); a *= a;
          } else if (s == 5) {     // 火苗（下圆上尖），芯是奶油色
            float y = p.y + 0.35;
            float w = y < 0.0 ? sqrt(max(0.0, 0.36 - y * y)) : 0.6 * pow(max(0.0, 1.0 - y / 1.3), 1.3);
            float e = abs(p.x) / max(w, 1e-3);
            a = (1.0 - smoothstep(0.75, 1.0, e)) * step(-0.95, p.y);
            col = mix(uCore, vCol.rgb, smoothstep(0.05, 0.5, e * 0.8 + max(p.y + 0.3, 0.0) * 0.5));
          } else if (s == 6) {     // 圆环
            a = 1.0 - smoothstep(0.0, 0.1, abs(d - 0.86));
          } else if (s == 7) {     // 弧形风线
            float r = length(p - vec2(0.0, -1.2));
            float th = 0.09 * max(0.0, 1.0 - pow(abs(p.x) / 0.95, 2.0));
            a = (1.0 - smoothstep(th * 0.5, th, abs(r - 1.6))) * step(abs(p.x), 0.95);
          } else if (s == 8) {     // 细线段
            a = (1.0 - smoothstep(0.2, 1.0, abs(p.x))) * (1.0 - smoothstep(0.75, 1.0, abs(p.y)));
          } else if (s == 9) {     // 花瓣 / 针叶：细长的叶形
            float w = 0.42 * (1.0 - p.y * p.y);
            a = 1.0 - smoothstep(w * 0.75, w, abs(p.x));
          } else if (s == 11) {    // 一段水流：两侧硬边、两头不收（首尾相接成一条）
            a = 1.0 - smoothstep(0.82, 1.0, abs(p.x));
          } else if (s == 12) {    // 云团：一团三瓣的平涂
            float an = atan(p.y, p.x);
            float rr = 0.84 + 0.10 * sin(an * 3.0) + 0.05 * sin(an * 5.0 + 1.0);
            a = 1.0 - smoothstep(rr - 0.06, rr, d);
          } else {                 // 软边圆片（地面光）
            a = 1.0 - smoothstep(0.0, 1.0, d); a = a * a * (3.0 - 2.0 * a);
          }
          a *= vCol.a;
          if (a < 0.004) discard;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
          gl_FragColor.rgb *= a;
          gl_FragColor.a = a * (1.0 - vShape.y);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  begin() { this.n = 0; }

  /**
   * p：道具本地坐标 [x,y,z]；s：直径（或 [宽, 高]）；col：THREE.Color 或 '#hex'；a：不透明度；
   * add：1 为加色混合（光），0 为普通透明（汽、雪粉）；rot：贴片自身旋转；mode：billboard/flat/segment；
   * b：线段终点；bias：朝镜头推近的距离（把灯里的火苗画到灯罩前面）
   */
  add({ p, s = 0.1, col = '#ffffff', a = 1, shape = SHAPE.dot, add = 1, rot = 0, mode = MODE.billboard, b = null, bias = 0 }) {
    if (this.n >= this.cap || a <= 0.002) return;
    const i = this.n++;
    const sw = (Array.isArray(s) ? s[0] : s) * this.sizeScale, sh = (Array.isArray(s) ? s[1] : s) * this.sizeScale;
    const c = col.isColor ? col : _c.set(col);
    const B = b || p;
    for (let k = 0; k < 4; k++) {
      const j = i * 4 + k;
      this.aA.setXYZ(j, p[0], p[1], p[2]);
      this.aPos.setXYZ(j, p[0], p[1], p[2]);
      this.aB.setXYZ(j, B[0], B[1], B[2]);
      this.aSize.setXY(j, sw, sh);
      this.aCol.setXYZW(j, c.r, c.g, c.b, Math.min(1, a));
      this.aMisc.setXYZW(j, shape, add, rot, mode);
      this.aBias.setX(j, bias);
    }
  }

  end() {
    for (const a of [this.aA, this.aPos, this.aB, this.aSize, this.aCol, this.aMisc, this.aBias]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * 4 * a.itemSize);
      a.needsUpdate = true;
    }
    this.geometry.setDrawRange(0, this.n * 6);
    this.mesh.visible = this.n > 0;
  }

  dispose() { this.geometry.dispose(); this.material.dispose(); }
}

// —— 时间与补间：一切只依赖传入的 t ——

export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const easeOut = (x) => 1 - Math.pow(1 - clamp01(x), 3);
export const easeIn = (x) => Math.pow(clamp01(x), 2);
export const easeInOut = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
/** 0→1 过冲回弹（换形「从 30% 弹到 115% 再落回 100%」这类） */
export const backOut = (x, s = 2.2) => { x = clamp01(x) - 1; return 1 + x * x * ((s + 1) * x + s); };
/** 阻尼回弹：触发后 age 秒时的偏移（1 → 0 摆动衰减） */
export const springBack = (age, freq = 2.6, damp = 7) => (age < 0 ? 0 : Math.exp(-damp * age) * Math.cos(freq * Math.PI * 2 * age));
/** 一次闪亮：0 时刻起 rise 秒升到 1，再 fall 秒落回 0 */
export const pulse = (age, rise, fall) => (age < 0 ? 0 : age < rise ? age / rise : Math.max(0, 1 - (age - rise) / fall));

/** 标量补间。set() 时从「当前值」出发，所以中途改目标也连续 */
export class Tween {
  constructor(v = 0) { this.a = v; this.b = v; this.t0 = -1e9; this.d = 1e-3; this.ease = easeInOut; }
  at(t) { const k = (t - this.t0) / this.d; return k >= 1 ? this.b : k <= 0 ? this.a : lerp(this.a, this.b, this.ease(k)); }
  set(to, now, t0, dur, ease = easeInOut) {
    if (to === this.b) return false;
    this.a = this.at(now); this.b = to; this.t0 = t0; this.d = Math.max(1e-3, dur); this.ease = ease;
    return true;
  }
  jump(v) { this.a = this.b = v; this.t0 = -1e9; }
  /** 0 到 1 的进度（不缓动），未开始为 0 */
  k(t) { return clamp01((t - this.t0) / this.d); }
}

/** 由种子派生的稳定随机数 */
export function rng(seed, salt = 0) { return mulberry32((seed * 2654435761 + salt * 97 + 1) >>> 0); }

/** 转盘本地的方向 [x,z] → 道具本地（道具 group 可能被应用层绕 y 转过） */
export function toLocalDir(group, d) {
  const r = -group.rotation.y;
  const c = Math.cos(r), s = Math.sin(r);
  const len = Math.hypot(d[0], d[1]) || 1;
  const x = d[0] / len, z = d[1] / len;
  // three 绕 y 旋转：x' = x cos + z sin, z' = -x sin + z cos
  return [x * c + z * s, -x * s + z * c];
}
/** 转盘本地的点 → 道具本地（考虑 group 的位置、绕 y 转角与缩放） */
export function toLocalPoint(group, p, scale = 1) {
  const dx = p[0] - group.position.x, dz = p[2] - group.position.z, dy = p[1] - group.position.y;
  const [x, z] = toLocalDir(group, [dx, dz]);
  const len = Math.hypot(dx, dz);
  return [(x * len) / scale, dy / scale, (z * len) / scale];
}

/** 读方向扩展：opts.partnerDirs 或 derived.partnerDirs（转盘本地，从本物指向邻居） */
export function partnerDir(derived, opts, rule, seed, salt) {
  const src = (opts && opts.partnerDirs) || (derived && derived.partnerDirs) || {};
  if (src[rule]) return src[rule];
  const r = rng(seed, salt)();
  const a = r * Math.PI * 2;
  return [Math.cos(a), Math.sin(a)];
}

const _wp = new THREE.Vector3();
/** 这样东西此刻受提灯照到多少（0 到 1，与 GLSL 的 lampAtten 同一条曲线）。灯下自己的光晕要让一让，免得叠成一团白 */
export function lampShade(group) {
  group.updateWorldMatrix(true, false);
  _wp.setFromMatrixPosition(group.matrixWorld);
  const S = SHARED.uSpot.value, dx = _wp.x - S.x, dz = _wp.z - S.y;
  const q = Math.hypot((dx * S.z + dz * S.w) / LIGHT.spotA, (-dx * S.w + dz * S.z) / LIGHT.spotB);
  const x = clamp01((q - 0.25) / 1.75);
  return (1 - x * x * (3 - 2 * x)) * SHARED.uLampLevel.value;
}

export const hasState = (d, s) => !!(d && d.states && d.states.includes(s));
