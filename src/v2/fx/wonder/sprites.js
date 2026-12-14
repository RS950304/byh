// C2 的光点层：一次绘制调用（THREE.Points）画所有灯串灯珠、树梢星芒、玻璃回光、金粉、火花。
// 每帧由 index.js 重新填：push(x, y, z, r, g, b, size, shape) —— 颜色是线性 HDR（>1 进泛光），加色混合。
// shape：0 圆点（灯珠、粉尘）；1 四芒星（树梢、玻璃回光）；2 软大光斑（光源一闪）
import * as THREE from 'three';
import { BASE_TOP } from '../../../../lab/terrain.js';   // [fixlight]
import { DOME } from '../../../../lab/dome.js';
// [globe·r12] 裁剪球 = 装得下整只罩子的球（水晶球就是那颗球本身：球心在底座顶面上方 DOME.sphere.cy；老罩形 = 原来的 RD 半球）
const GS = DOME.sphere || { cy: 0, R: 7.8 }, RD = GS.R, GCY = BASE_TOP + GS.cy;

// [fixlight] 12-03 罩外右侧的黄色光晕：靠罩边的树顶金星常驻柔光（直径 2.4）、光纹时星的一闪（到 2.8）、树梢光点、灯珠……
//   中心在罩里，光斑一半画到了玻璃外面。罩里的光就留在罩里：每个片元按它在光斑平面上的世界位置算离罩心多远，贴近玻璃淡掉、出了玻璃不画。
//   中心本来就在玻璃上 / 玻璃外的点（玻璃回光 glassGlint，R = RD + 0.03）不裁：它就是玻璃上的光。
const CLIP_IN = 0.06, CLIP_W = 0.45;

export class SpriteLayer {
  constructor(cap = 3072) {
    this.cap = cap;
    this.n = 0;
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.siz = new Float32Array(cap * 2);   // size, shape
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSiz = new THREE.BufferAttribute(this.siz, 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('aCol', this.aCol);
    g.setAttribute('aSiz', this.aSiz);
    g.setDrawRange(0, 0);
    this.uScale = { value: 800 };
    const m = new THREE.ShaderMaterial({
      uniforms: { uScale: this.uScale },
      vertexShader: /* glsl */ `
        attribute vec3 aCol; attribute vec2 aSiz;
        uniform float uScale;
        varying vec3 vCol; varying float vShape;
        varying vec3 vCen; varying vec3 vDome; varying float vRad; varying float vClip;   // [fixlight]
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float px = aSiz.x * uScale / max(0.1, -mv.z);
          gl_PointSize = clamp(px, 0.0, 160.0);
          // 小于 2 像素的点按面积折算亮度，免得远处闪烁
          vCol = aCol * min(1.0, px * px / 4.0);
          vShape = aSiz.y;
          // [fixlight] 罩心（视空间）、光斑的世界半径（按夹过的像素大小）、中心在不在罩里
          vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
          vCen = mv.xyz; vDome = (viewMatrix * vec4(0.0, ${GCY.toFixed(3)}, 0.0, 1.0)).xyz;
          vRad = 0.5 * gl_PointSize * max(0.1, -mv.z) / uScale;
          vClip = step(length(wp - vec3(0.0, ${GCY.toFixed(3)}, 0.0)), ${(RD - CLIP_IN).toFixed(3)});
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol; varying float vShape;
        varying vec3 vCen; varying vec3 vDome; varying float vRad; varying float vClip;   // [fixlight]
        void main() {
          vec2 d = gl_PointCoord * 2.0 - 1.0;
          float r2 = dot(d, d);
          if (r2 > 1.0) discard;
          // [fixlight] 光斑平面上这一点离罩心的距离：贴近玻璃淡掉，出了玻璃不画（中心在玻璃上的回光不裁）
          float dome = 1.0;
          if (vClip > 0.5) {
            float dr = length(vCen + vec3(d.x, -d.y, 0.0) * vRad - vDome);
            dome = 1.0 - smoothstep(${(RD - CLIP_W).toFixed(3)}, ${(RD - CLIP_IN).toFixed(3)}, dr);
            if (dome <= 0.0) discard;
          }
          float a;
          if (vShape < 0.5) {
            a = exp(-r2 * 10.0) * 1.0 + exp(-r2 * 3.0) * 0.3;              // 灯珠：亮芯 + 一圈柔光
          } else if (vShape < 1.5) {
            float ax = abs(d.x), ay = abs(d.y);
            float rays = exp(-ax * 5.5 - ay * ay * 120.0) + exp(-ay * 5.5 - ax * ax * 120.0);   // 四芒
            a = rays * 0.9 + exp(-r2 * 30.0) * 1.2 + exp(-r2 * 4.0) * 0.12;
          } else {
            a = exp(-r2 * 3.2) * (1.0 - r2) * 0.8;                        // 大光斑
          }
          gl_FragColor = vec4(vCol * a * dome, 1.0);
        }`,
      transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    });
    this.mesh = new THREE.Points(g, m);
    this.mesh.name = 'wonder-sprites';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }
  begin() { this.n = 0; }
  push(x, y, z, r, g, b, size, shape = 0) {
    if (this.n >= this.cap) return;
    if (r + g + b < 0.004) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b;
    this.siz[i * 2] = size; this.siz[i * 2 + 1] = shape;
  }
  end() {
    const n = this.n;
    this.mesh.geometry.setDrawRange(0, n);
    this.mesh.visible = n > 0;
    if (n) {
      for (const a of [this.aPos, this.aCol, this.aSiz]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    }
  }
  /** 像素/世界单位（距离 1 处）= 画布高 · 像素比 / (2 tan(fov/2)) */
  setScale(heightPx, fovDeg) { this.uScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360)); }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

/** 粒子（金粉、火花）：模拟在 CPU 上，画进 SpriteLayer，不另开池 */
export class Sparks {
  constructor(cap = 384) { this.cap = cap; this.list = []; }
  emit(n, fn) {
    for (let k = 0; k < n; k++) {
      if (this.list.length >= this.cap) this.list.shift();
      const q = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: -1, drag: 1, life: 1, age: 0, r: 1, gg: 1, b: 1, s: 0.05, shape: 0, tw: Math.random() * 6.28, delay: 0 };
      fn(q, k);
      this.list.push(q);
    }
  }
  update(dt) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const q = L[i];
      if (q.delay > 0) { q.delay -= dt; continue; }
      q.age += dt;
      if (q.age >= q.life) { L.splice(i, 1); continue; }
      const dr = Math.exp(-q.drag * dt);
      q.vx *= dr; q.vz *= dr; q.vy = q.vy * dr + q.g * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
    }
  }
  draw(layer, t) {
    for (const q of this.list) {
      if (q.delay > 0) continue;
      const u = q.age / q.life;
      const a = Math.min(1, q.age / 0.06) * (1 - u) * (1 - u) * (0.7 + 0.3 * Math.sin(t * 23 + q.tw));
      layer.push(q.x, q.y, q.z, q.r * a, q.gg * a, q.b * a, q.s, q.shape);
    }
  }
  get count() { return this.list.length; }
}
