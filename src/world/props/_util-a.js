// 道具建模甲的公共小工具（bell / pine / shroom / stone 共用）。以下划线开头，不会被当成道具注册。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createToonMaterial, toneGeo } from '../materials.js';
import { GLSL_OUT, mulberry32, smooth, clamp01 } from '../shared.js';
// three 不从这里整个转手：export { THREE } 会让打包器以为全部都用到，主包平白多出四成

export { mergeGeometries, toneGeo, mulberry32, smooth, clamp01 };
export const C = (hex) => new THREE.Color(hex);
/** 三级色 [亮, 中, 暗] */
export const T3 = (a, b, c) => [C(a), C(b), C(c)];

/** 合并前的统一处理：非索引、删 uv、平面法线（保留切面感） */
export function prep(geo, { smoothNormals = false } = {}) {
  let g = geo;
  if (smoothNormals && g.index) g.computeVertexNormals();
  if (g.index) g = g.toNonIndexed();
  g.deleteAttribute('uv');
  if (!smoothNormals) g.computeVertexNormals();
  return g;
}

/** 逐顶点刷三级色：fn(x, y, z, i) → [亮, 中, 暗]（THREE.Color） */
export function toneBy(geo, fn) {
  const p = geo.attributes.position;
  const n = p.count;
  const a = new Float32Array(n * 3), b = new Float32Array(n * 3), c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const t = fn(p.getX(i), p.getY(i), p.getZ(i), i);
    a.set([t[0].r, t[0].g, t[0].b], i * 3); b.set([t[1].r, t[1].g, t[1].b], i * 3); c.set([t[2].r, t[2].g, t[2].b], i * 3);
  }
  geo.setAttribute('colorL', new THREE.BufferAttribute(a, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(b, 3));
  geo.setAttribute('colorD', new THREE.BufferAttribute(c, 3));
  return geo;
}

/** 按三角面刷三级色：fn(cx, cy, cz, nx, ny, nz, faceIndex) → [亮, 中, 暗]。要求非索引 */
export function toneFaces(geo, fn) {
  const p = geo.attributes.position, nrm = geo.attributes.normal;
  const n = p.count;
  const a = new Float32Array(n * 3), b = new Float32Array(n * 3), c = new Float32Array(n * 3);
  for (let f = 0; f < n / 3; f++) {
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < 3; k++) { cx += p.getX(f * 3 + k) / 3; cy += p.getY(f * 3 + k) / 3; cz += p.getZ(f * 3 + k) / 3; }
    const t = fn(cx, cy, cz, nrm.getX(f * 3), nrm.getY(f * 3), nrm.getZ(f * 3), f);
    for (let k = 0; k < 3; k++) {
      const i = (f * 3 + k) * 3;
      a.set([t[0].r, t[0].g, t[0].b], i); b.set([t[1].r, t[1].g, t[1].b], i); c.set([t[2].r, t[2].g, t[2].b], i);
    }
  }
  geo.setAttribute('colorL', new THREE.BufferAttribute(a, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(b, 3));
  geo.setAttribute('colorD', new THREE.BufferAttribute(c, 3));
  return geo;
}

/** 合并若干已刷色的几何体（只保留 position / normal / 三级色） */
export function merge(list) {
  const keep = ['position', 'normal', 'color', 'colorL', 'colorD'];
  const gs = list.filter(Boolean).map((g) => {
    for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k);
    return g;
  });
  return mergeGeometries(gs);
}

/**
 * 三段软阶材质的实例化版本：在顶点三级色上再乘 instanceColor（给每个实例一个明暗/色相倍率）。
 * 只改本材质实例的着色器字符串，不动 materials.js。
 */
export function createToonInst(o = {}) {
  const m = createToonMaterial(o);
  m.vertexShader = m.vertexShader.replace(
    'vLt = colorL; vMd = color; vDk = colorD;',
    'vLt = colorL; vMd = color; vDk = colorD;\n#ifdef USE_INSTANCING_COLOR\n vLt *= instanceColor; vMd *= instanceColor; vDk *= instanceColor;\n#endif',
  );
  return m;
}

// ———————————————————————— 发光点批次 ————————————————————————
// 一个绘制调用画一样东西身上所有的小光点：彩珠、灯屑、发光圆点、水珠、孢子、尘粒、缝光、热气。
// 每点 = 实心圆核（可带左上高光，读成小珠/水珠）+ 加色光晕。混合用预乘 alpha：核心盖住背后、光晕只加亮。
const _v2 = new THREE.Vector2();
export class PointBatch {
  constructor(max = 48) {
    this.max = max; this.n = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);   // rgb + 高光
    this.prm = new Float32Array(max * 4);   // 直径(世界单位), 核心占比, 光晕强度, 整体亮度
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aPrm', new THREE.BufferAttribute(this.prm, 4).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uViewH: { value: 900 } },
      vertexShader: /* glsl */ `
        attribute vec4 aCol; attribute vec4 aPrm;
        uniform float uViewH;
        varying vec4 vCol; varying vec4 vPrm;
        void main() {
          vCol = aCol; vPrm = aPrm;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          // 点的大小跟着道具的尺度走（盘上放大 1.2 到 1.8 倍），否则珠子、缝光、水珠全比造型小一圈
          gl_PointSize = max(aPrm.x * length(modelMatrix[1].xyz) * projectionMatrix[1][1] * uViewH * 0.5 / -mv.z, 1.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vCol; varying vec4 vPrm;
        void main() {
          vec2 pc = (gl_PointCoord - 0.5) * 2.0;
          float d = length(pc);
          if (d > 1.0) discard;
          float c = vPrm.y;
          float coreM = c > 0.001 ? 1.0 - smoothstep(c * 0.86, c, d) : 0.0;
          vec3 cc = vCol.rgb * (vCol.a < -0.5 ? 1.0 : mix(1.08, 0.78, smoothstep(0.0, c, d)));      // 高光给 -1：平涂（云团）
          float hl = 1.0 - smoothstep(0.0, 0.42 * c, length(pc - vec2(-0.32, -0.32) * c));
          cc = mix(cc, vec3(1.0), hl * max(0.0, vCol.a));
          float h = vPrm.z * pow(max(0.0, 1.0 - d), 2.2);
          vec3 hl3 = vCol.rgb * h * (1.0 - coreM) * vPrm.w;
          gl_FragColor = vec4(cc * coreM * vPrm.w, coreM * vPrm.w);
          ${GLSL_OUT}
          // 光晕在色彩空间转换之后再加：按「中等亮度背景上加这么多线性光」折算成输出空间的增量。
          // 高档（先画进线性缓冲再后期）这一步等于直接加 h；低档（直接输出 sRGB）不会因为在 sRGB 里相加而发白发胀。
          vec3 bg = vec3(0.25);
          gl_FragColor.rgb += linearToOutputTexel(vec4(bg + hl3, 1.0)).rgb - linearToOutputTexel(vec4(bg, 1.0)).rgb;
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.points.visible = false;
    this.points.onBeforeRender = (renderer) => {
      const rt = renderer.getRenderTarget();
      mat.uniforms.uViewH.value = rt ? rt.height : renderer.getDrawingBufferSize(_v2).y;
    };
  }
  begin() { this.n = 0; }
  /** 加一点。color: THREE.Color；size: 整点直径（含光晕）；core: 实心核占直径比例(0 = 只有光晕)；halo: 光晕强度；amp: 整体亮度(0 不画)；spec: 左上白高光 */
  add(x, y, z, color, size, core, halo, amp = 1, spec = 0) {
    if (this.n >= this.max || amp <= 0.002) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.col[i * 4] = color.r; this.col[i * 4 + 1] = color.g; this.col[i * 4 + 2] = color.b; this.col[i * 4 + 3] = spec;
    this.prm[i * 4] = size; this.prm[i * 4 + 1] = core; this.prm[i * 4 + 2] = halo; this.prm[i * 4 + 3] = amp;
  }
  end() {
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    if (this.n) {
      g.attributes.position.needsUpdate = true; g.attributes.aCol.needsUpdate = true; g.attributes.aPrm.needsUpdate = true;
    }
    this.points.visible = this.n > 0;
  }
  dispose() { this.points.geometry.dispose(); this.points.material.dispose(); }
}

// ———————————————————————— 时间与表演 ————————————————————————
/**
 * 一个开关层的过渡：set() 时若 animate，起点要等到下一次 update(t) 才定（= t + delay），保证只依赖传入的 t。
 * k(t) 0..1：0 = 关，1 = 开。
 */
export class Tween {
  constructor(dur = 0.5) { this.on = false; this.t0 = -1e9; this.dur = dur; this.pending = false; this.delay = 0; }
  set(on, animate, delay = 0, dur) {
    on = !!on;
    if (on === this.on) return false;
    this.on = on;
    if (dur) this.dur = dur;
    if (animate) { this.pending = true; this.delay = delay; } else { this.pending = false; this.t0 = -1e9; }
    return true;
  }
  tick(t) { if (this.pending) { this.pending = false; this.t0 = t + this.delay; } }
  /** 过渡进度 0..1（与方向无关） */
  p(t) { return this.pending ? 0 : clamp01((t - this.t0) / this.dur); }
  k(t) { const x = this.p(t); return this.on ? x : 1 - x; }
}

/**
 * 换形：显示的形态 key 在「变」的中点才换。env(t) 给整体缩放（美术圣经 6.0 换形三步：蓄 0.15、变 0.25、落 0.35）。
 */
export class Morph {
  constructor(key) { this.shown = key; this.target = key; this.t0 = -1e9; this.pending = false; this.delay = 0; this.swapAt = 0.25; }
  /** kind: 'form' 换形（缩没再弹出）| 'press' 只换表面层（压一沉，0.15 秒处换） */
  set(key, animate, delay = 0, kind = 'form') {
    if (key === this.target) return false;
    this.target = key;
    this.kind = kind;
    this.swapAt = kind === 'press' ? 0.15 : 0.25;
    if (animate) { this.pending = true; this.delay = delay; } else { this.pending = false; this.t0 = -1e9; this.shown = key; }
    return true;
  }
  /** 返回 true 表示这一帧要换几何体 */
  tick(t) {
    if (this.pending) { this.pending = false; this.t0 = t + this.delay; }
    if (this.shown !== this.target && t - this.t0 >= this.swapAt) { this.shown = this.target; return true; }
    return false;
  }
  age(t) { return this.pending ? -1 : t - this.t0; }
  /** 整体缩放倍率 [xz, y] */
  env(t) {
    const a = this.age(t);
    if (this.kind === 'press') return a < 0 || a > 0.45 ? 1 : 1 - 0.1 * Math.sin((a / 0.45) * Math.PI) * Math.exp(-a * 2);
    if (a < 0 || a > 0.75) return 1;
    if (a < 0.15) return 1 - 0.15 * smooth(0, 0.15, a) + Math.sin(a * 140) * 0.015;
    if (a < 0.25) return 0.85 - 0.55 * smooth(0.15, 0.25, a);
    if (a < 0.40) return 0.3 + 0.85 * smooth(0.25, 0.40, a);
    return 1.15 - 0.15 * smooth(0.40, 0.75, a);
  }
}

/** 灯扫到的通用压扁拉长（美术圣经 6.0）：返回高度倍率。age 为触发后秒数 */
export function squashY(age, depth = 0.18) {
  if (age < 0 || age > 0.6) return 1;
  if (age < 0.09) return 1 - depth + 2 * depth * smooth(0, 0.09, age);
  const u = age - 0.09;
  return 1 + depth * Math.exp(-u * 10) * Math.cos(u * Math.PI * 2 / 0.22);
}
/** 自身提亮：500 毫秒衰减 */
export function flashK(age) { return age < 0 || age > 0.5 ? 0 : (1 - age / 0.5) ** 2; }

/** 把缩放与剪切（随高度横移）写进一个物体的矩阵。sx/sy 为横、竖缩放，kx/kz 为每单位高度的横移 */
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4();
export function setRig(obj, sxz, sy, kx = 0, kz = 0, tx = 0, ty = 0, tz = 0) {
  obj.matrixAutoUpdate = false;
  _m.set(
    sxz, kx * sy, 0, tx,
    0, sy, 0, ty,
    0, kz * sy, sxz, tz,
    0, 0, 0, 1,
  );
  obj.matrix.copy(_m);
  // 保留物体自身的朝向（rotation.y）：剪切和缩放在外层，朝向在里层
  if (obj.rotation.y) obj.matrix.multiply(_r.makeRotationY(obj.rotation.y));
  obj.matrixWorldNeedsUpdate = true;
}

/** 由 derived 读出植物的三层（形态 / 表面 / 亮灯），暖压冷 */
export function plantLayers(d) {
  const s = (d && d.states) || [];
  const fire = s.includes('fireflies');
  return {
    grown: s.includes('grown'),
    frost: s.includes('frosted') && !fire,
    fire,
    lit: s.includes('lit'),
    festive: s.includes('festiveTree'),
  };
}

/** 灯屑绕飞（N6）：n 颗，半径 r，返回 [x, y, z, 亮度] 列表。k 为飞来进度 0..1 */
export function fireflyPositions(n, r, yLo, yHi, t, seed, k) {
  const out = [];
  const rnd = mulberry32(seed * 31 + 7);
  for (let i = 0; i < n; i++) {
    const sp = 0.5 + rnd() * 0.35, ph = rnd() * 6.283 + (i / n) * 6.283, hy = yLo + (yHi - yLo) * ((i + rnd() * 0.6) / n);
    const a = ph + t * sp * (i % 2 ? -1 : 1);
    // 飞来：从外侧高处螺旋收进轨道
    const rr = r + (1 - k) * 1.6, yy = hy + (1 - k) * 1.2 + Math.sin(t * 1.3 + ph) * 0.05;
    const br = 0.65 + 0.35 * Math.sin(t * (2.2 + rnd()) + ph * 3);
    out.push([Math.sin(a) * rr, yy, Math.cos(a) * rr, br * smooth(0, 0.25, k)]);
  }
  return out;
}

const FIRE_EDGE = new THREE.Color('#C4502A'), FIRE_MID = new THREE.Color('#F08A3C'), FIRE_CORE = new THREE.Color('#FFC566');
/**
 * 画一群灯屑（N6）：深橙边、橙身、奶油芯三层平涂加一条小尾巴。亮草上加色光晕看不见，靠深边读出来。
 * n、r、yLo、yHi 同 fireflyPositions；boost 为灯扫到时的放大（0 到 1）
 */
export function drawFireflies(pts, n, r, yLo, yHi, t, seed, k, boost = 0) {
  for (let j = 3; j >= 0; j--) {
    const list = fireflyPositions(n, r, yLo, yHi, t - j * 0.09, seed, k);
    for (const [x, y, z, b] of list) {
      const m = Math.min(1, b * (1 + 0.8 * boost)), sz = 1 + 0.35 * boost;
      if (j) { pts.add(x, y, z, FIRE_MID, (0.085 - 0.018 * j) * sz, 0.9, 0, m * (0.75 - 0.16 * j)); continue; }
      pts.add(x, y, z, FIRE_EDGE, 0.13 * sz, 0.95, 0, m, -1);
      pts.add(x, y, z, FIRE_MID, 0.6 * sz, 0.18, 1.1, m);
      pts.add(x - 0.012, y + 0.014, z, FIRE_CORE, 0.05 * sz, 0.9, 0, m, -1);
    }
  }
}

const POWDER = [new THREE.Color('#8FA8E0'), new THREE.Color('#F4F7FF')];
/** 挂霜那一下：一蓬雪粉从脚到尖绕着植物扑上去（N4）。age 为换形后秒数 */
export function drawPowder(pts, age, r, H, seed, n = 8) {
  if (age < 0 || age > 0.95) return;
  for (const pass of [0, 1]) {
  const rnd = mulberry32(seed * 17 + 3);
  for (let i = 0; i < n; i++) {
    const a0 = rnd() * 6.283, lag = rnd() * 0.25, sp = 2.2 + rnd() * 1.6, k = clamp01((age - lag) / 0.7), rs = rnd();
    if (k <= 0 || k >= 1) continue;
    const a = a0 + sp * k, rr = r * (1.15 - 0.35 * k) + 0.06, y = 0.06 + H * 0.95 * k;
    const s = (0.06 + 0.05 * rs) * (1 - 0.4 * k), al = Math.min(1, (1 - k) * 2.2);
    pts.add(Math.sin(a) * rr, y, Math.cos(a) * rr, POWDER[pass], pass ? s : s * 1.35, 0.95, 0, pass ? al : al * 0.8, -1);
  }
  }
}
const DROP = [new THREE.Color('#1D5A6C'), new THREE.Color('#8FD9C9')];
/** 滋长那一下：水珠向上弹（N3），深青边加高光 */
export function drawDrops(pts, u, seed, n = 6, vy0 = 1.4, dur = 0.75) {
  if (u < 0 || u > dur) return;
  const rnd = mulberry32(seed + 3);
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.283, sp = 0.5 + rnd() * 0.5, vy = vy0 + rnd() * 0.6;
    const y = 0.1 + vy * u - 4.2 * u * u;
    if (y <= 0) continue;
    const x = Math.sin(a) * sp * u, z = Math.cos(a) * sp * u, al = 1 - (u / dur) ** 3;
    pts.add(x, y, z, DROP[0], 0.125, 0.95, 0, al);
    pts.add(x, y, z, DROP[1], 0.095, 0.95, 0, al, 0.95);
  }
}

/** 统计一个 Group 的可见三角面与绘制调用（汇报用） */
export function countDraw(group) {
  let tris = 0, calls = 0;
  group.traverseVisible((o) => {
    if (o.isPoints) { if (o.geometry.drawRange.count > 0) calls++; return; }
    if (!o.isMesh) return;
    const g = o.geometry;
    const n = g.index ? g.index.count : g.attributes.position.count;
    const k = o.isInstancedMesh ? o.count : 1;
    if (!k) return;
    calls++; tris += (n / 3) * k;
  });
  return { tris, calls };
}
