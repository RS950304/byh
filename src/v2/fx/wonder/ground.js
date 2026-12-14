// C2 的地面光层：一次绘制调用。一张贴着地面（和水面）的网格，加色混合，画：
//   - 光池（被点亮的植物脚下一小片、节日树脚下一大片暖光）：最多 POOLS 个
//   - 波前环（点亮首演时从光源脚下推开的一圈）：最多 RINGS 个
//   - 映亮的冰（极光：48×48 掩码贴图，冰先亮，再映光幕的颜色）
// 网格高度 = max(地面, 有水处的水面) + 一点点，地形改了（terrain.version 变）就重新贴一次。
import * as THREE from 'three';
import { GRID, GRID_EXT, CELLS } from '../../contract.js';
import { RI } from '../../../../lab/terrain.js';   // [fixlight]

export const POOLS = 12, RINGS = 4;
const RES = 120;                       // 网格分辨率（每格约 0.12）
const LIFT = 0.035;
// [fixlight] 12-03 罩左下伸出金色扇形光：这张网格是 [-7, 7]² 的正方形，四角离轴到 9.9（罩半径 7.8、岛半径 7.0），
//   贴在岛外的那几片落在底座 / 台面高度上；靠罩边的树荡开的光纹（半径到 6.9）和大光池一照到四角，就在罩外的底座上画出一片金光，
//   低机位看成一把扇子伸出玻璃。光只属于岛面：着色器按离轴距离在岛缘收掉，覆盖索引也不放岛外的格。
const CLIP_R = RI, CLIP_W = 0.35;

export class GroundGlow {
  constructor(terrain) {
    this.terrain = terrain;
    this.version = -1;
    const nv = RES + 1;
    const pos = new Float32Array(nv * nv * 3), nrm = new Float32Array(nv * nv);
    // 索引只放「有光的那几片」：每次光池 / 环 / 冰变了，按覆盖圆重排一次（整岛 1.4 万个四边形里通常只画几百个）
    this.idx = new Uint32Array(RES * RES * 6);
    this.idxAttr = new THREE.BufferAttribute(this.idx, 1).setUsage(THREE.DynamicDrawUsage);
    this.quadOn = new Uint8Array(RES * RES);
    this.coverKey = '';
    this.iceCells = null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aUp', new THREE.BufferAttribute(nrm, 1));
    g.setIndex(this.idxAttr);
    g.setDrawRange(0, 0);
    this.iceData = new Uint8Array(CELLS * 4);
    this.iceTex = new THREE.DataTexture(this.iceData, GRID, GRID, THREE.RGBAFormat);
    this.iceTex.magFilter = THREE.LinearFilter; this.iceTex.minFilter = THREE.LinearFilter;
    this.iceTex.needsUpdate = true;
    const U = this.U = {
      uPool: { value: Array.from({ length: POOLS }, () => new THREE.Vector4(0, 0, 1, 0)) },     // x, z, r, k
      uPoolC: { value: Array.from({ length: POOLS }, () => new THREE.Vector3()) },
      uRing: { value: Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, 0, 0)) },     // x, z, 半径, 强度
      uRingC: { value: Array.from({ length: RINGS }, () => new THREE.Vector3()) },
      uIce: { value: this.iceTex },
      uIceK: { value: 0 },              // 映冰总强度
      uIceWave: { value: new THREE.Vector4(0, 0, 99, 0) },   // 波前心 x, z, 半径, 宽
      uIceA: { value: new THREE.Color('#5cffc0') },
      uIceB: { value: new THREE.Color('#9a7bff') },
      uTime: { value: 0 },
    };
    const m = new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader: /* glsl */ `
        attribute float aUp;
        varying vec2 vXZ; varying float vUp;
        void main() {
          vXZ = position.xz; vUp = aUp;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        #define POOLS ${POOLS}
        #define RINGS ${RINGS}
        uniform vec4 uPool[POOLS]; uniform vec3 uPoolC[POOLS];
        uniform vec4 uRing[RINGS]; uniform vec3 uRingC[RINGS];
        uniform sampler2D uIce; uniform float uIceK; uniform vec4 uIceWave; uniform vec3 uIceA, uIceB;
        uniform float uTime;
        varying vec2 vXZ; varying float vUp;
        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          vec3 c = vec3(0.0);
          float grain = 0.82 + 0.36 * vn(vXZ * 3.1);
          for (int k = 0; k < POOLS; k++) {
            vec4 p = uPool[k];
            if (p.w <= 0.0) continue;
            float d = length(vXZ - p.xy) / p.z;
            if (d >= 1.0) continue;
            float f = 1.0 - d * d; f = f * f;
            c += uPoolC[k] * (p.w * f * grain);
          }
          for (int k = 0; k < RINGS; k++) {
            vec4 r = uRing[k];
            if (r.w <= 0.0) continue;
            float d = length(vXZ - r.xy);
            float e = (d - r.z) / 0.16;
            float band = exp(-e * e) + 0.35 * exp(-max(0.0, -e) * 0.9) * step(e, 0.0) * smoothstep(0.0, 0.4, r.z);   // 亮边 + 内侧余晖
            c += uRingC[k] * (r.w * band * grain);
          }
          if (uIceK > 0.0) {
            vec2 uv = (vXZ + ${GRID_EXT.toFixed(3)}) / ${(2 * GRID_EXT).toFixed(3)};
            float ice = texture2D(uIce, uv).r;
            if (ice > 0.01) {
              float wd = length(vXZ - uIceWave.xy);
              float wave = smoothstep(uIceWave.z, uIceWave.z - uIceWave.w, wd);           // 波前扫过才亮
              float we = (wd - uIceWave.z) / 0.25;
              float edge = exp(-we * we) * step(uIceWave.z, 30.0);
              float crack = vn(vXZ * 5.3) * vn(vXZ * 11.0 + 3.0);
              float sh = 0.6 + 0.4 * sin(uTime * 0.7 + vXZ.x * 1.3 - vXZ.y * 0.9 + vn(vXZ * 0.8) * 4.0);
              vec3 col = mix(uIceA, uIceB, clamp(0.5 + 0.5 * sin(uTime * 0.25 + vXZ.x * 0.35 + vXZ.y * 0.2), 0.0, 1.0) * 0.55);
              c += col * (ice * uIceK * (wave * (0.22 + 0.28 * sh + 0.5 * crack) + edge * 0.9));
            }
          }
          c *= smoothstep(0.35, 0.75, vUp);       // 台地陡壁上不画（网格在那里是斜面）
          c *= 1.0 - smoothstep(${(CLIP_R - CLIP_W).toFixed(3)}, ${CLIP_R.toFixed(3)}, length(vXZ));   // [fixlight] 只在岛面上：岛缘之外（底座、罩外）不画
          if (c.r + c.g + c.b < 0.002) discard;
          gl_FragColor = vec4(c, 1.0);
        }`,
      transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'wonder-ground';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;            // 在水面（renderOrder 2）之后画
    this.mesh.visible = false;
    this.pools = []; this.rings = [];
  }
  /** 贴地：地形改过才重算 */
  drape(force = false) {
    const T = this.terrain;
    if (!T || (!force && T.version === this.version)) return;
    this.version = T.version;
    const nv = RES + 1, P = this.mesh.geometry.attributes.position, U = this.mesh.geometry.attributes.aUp;
    const hs = new Float32Array(nv * nv);
    const water = T.L && T.L.water, surf = T.surf;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nv; i++) {
      const x = -GRID_EXT + (i / RES) * 2 * GRID_EXT, z = -GRID_EXT + (j / RES) * 2 * GRID_EXT;
      let h = T.height(x, z);
      if (water && surf && T.sample(water, x, z) > 0.3) h = Math.max(h, T.sample(surf, x, z));
      hs[j * nv + i] = h;
      P.setXYZ(j * nv + i, x, h + LIFT, z);
    }
    const step = (2 * GRID_EXT) / RES;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nv; i++) {
      const hx = hs[j * nv + Math.min(RES, i + 1)] - hs[j * nv + Math.max(0, i - 1)];
      const hz = hs[Math.min(RES, j + 1) * nv + i] - hs[Math.max(0, j - 1) * nv + i];
      const gx = hx / (2 * step), gz = hz / (2 * step);
      U.setX(j * nv + i, 1 / Math.sqrt(1 + gx * gx + gz * gz));
    }
    P.needsUpdate = true; U.needsUpdate = true;
  }
  /** 冰掩码：cells → 亮度（0..1） */
  setIce(cellsLit) {
    this.iceCells = cellsLit.size ? [...cellsLit.keys()] : null;
    this.coverKey = '';
    const d = this.iceData; d.fill(0);
    for (const [n, v] of cellsLit) d[n * 4] = Math.round(255 * Math.max(0, Math.min(1, v)));
    this.iceTex.needsUpdate = true;
  }
  begin() { this.pools.length = 0; this.rings.length = 0; }
  pool(x, z, r, k, color) { if (k > 0.002) this.pools.push({ x, z, r, k, color }); }
  ring(x, z, rad, k, color) { if (k > 0.002) this.rings.push({ x, z, rad, k, color }); }
  end(time) {
    const U = this.U;
    U.uTime.value = time;
    // 超出槽位时留最亮的
    if (this.pools.length > POOLS) this.pools.sort((a, b) => b.k * b.r - a.k * a.r);
    if (this.rings.length > RINGS) this.rings.sort((a, b) => b.k - a.k);
    for (let k = 0; k < POOLS; k++) {
      const p = this.pools[k];
      if (p) { U.uPool.value[k].set(p.x, p.z, p.r, p.k); U.uPoolC.value[k].set(p.color.r, p.color.g, p.color.b); } else U.uPool.value[k].w = 0;
    }
    for (let k = 0; k < RINGS; k++) {
      const r = this.rings[k];
      if (r) { U.uRing.value[k].set(r.x, r.z, r.rad, r.k); U.uRingC.value[k].set(r.color.r, r.color.g, r.color.b); } else U.uRing.value[k].w = 0;
    }
    this.mesh.visible = this.pools.length > 0 || this.rings.length > 0 || U.uIceK.value > 0.002;
    if (this.mesh.visible) { this.drape(); this.cover(U.uIceK.value > 0.002); }
  }
  /** 只把覆盖圆里的四边形放进索引 */
  cover(ice) {
    const circles = [];
    for (let k = 0; k < Math.min(POOLS, this.pools.length); k++) { const p = this.pools[k]; circles.push([p.x, p.z, p.r]); }
    for (let k = 0; k < Math.min(RINGS, this.rings.length); k++) { const r = this.rings[k]; circles.push([r.x, r.z, r.rad + 0.45]); }
    const key = circles.map((c) => c.map((v) => v.toFixed(1)).join(',')).join(';') + (ice ? '|ice' : '');
    if (key === this.coverKey) return;
    this.coverKey = key;
    const on = this.quadOn; on.fill(0);
    const st = (2 * GRID_EXT) / RES;
    for (const [cx, cz, r] of circles) {
      const i0 = Math.max(0, Math.floor((cx - r + GRID_EXT) / st)), i1 = Math.min(RES - 1, Math.floor((cx + r + GRID_EXT) / st));
      const j0 = Math.max(0, Math.floor((cz - r + GRID_EXT) / st)), j1 = Math.min(RES - 1, Math.floor((cz + r + GRID_EXT) / st));
      const rr = (r + st) * (r + st), RC = (CLIP_R + st) * (CLIP_R + st);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const qx = -GRID_EXT + (i + 0.5) * st, qz = -GRID_EXT + (j + 0.5) * st, x = qx - cx, z = qz - cz;
        if (x * x + z * z <= rr && qx * qx + qz * qz <= RC) on[j * RES + i] = 1;   // [fixlight] 岛外的格不进索引
      }
    }
    if (ice && this.iceCells) {
      const cs = (2 * GRID_EXT) / GRID;
      for (const n of this.iceCells) {
        const ci = n % GRID, cj = Math.floor(n / GRID);
        const i0 = Math.max(0, Math.floor(((ci - 0.6) * cs) / st)), i1 = Math.min(RES - 1, Math.floor(((ci + 1.6) * cs) / st));
        const j0 = Math.max(0, Math.floor(((cj - 0.6) * cs) / st)), j1 = Math.min(RES - 1, Math.floor(((cj + 1.6) * cs) / st));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) on[j * RES + i] = 1;
      }
    }
    const nv = RES + 1, idx = this.idx;
    let k = 0;
    for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
      if (!on[j * RES + i]) continue;
      const a = j * nv + i, b = a + 1, c = a + nv, d = c + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
    this.mesh.geometry.setDrawRange(0, k);
    this.idxAttr.clearUpdateRanges(); this.idxAttr.addUpdateRange(0, Math.max(6, k)); this.idxAttr.needsUpdate = true;
    this.quads = k / 6;
    if (!k) this.mesh.visible = false;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.iceTex.dispose(); }
}
