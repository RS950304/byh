// 小样 B · 一级台地石堆岸 + 岛缘 + 池边石（第三轮：台地边改用池边石家族的圆钝大石堆，不再是连续岩壁）
//  - 台地边线：对原始高度场做行进方格（iso = H_ON），交点挂在网格边上（世界固定），按相邻关系平滑两遍
//  - 台地石：世界格子固定候选点（每格 0.52）吸附边线，摆圆钝大石（大小约 1:3，前后错落、偶尔叠两层、墙脚小石）；只重算改动范围，石头出现/消失带缩放动画
//  - 墙顶：一排外垂短草尖；雪区换雪檐
//  - 跌水：出水口按 water.js 的 cascadeSteps 摆平顶台阶石 + 一侧压石，水沿台阶一级级跌落 → water.js 的 Waterfalls
//  - 岛缘：同一家族圆钝大石，单层、高度不齐，偶尔前面蹲一块小的
//  - 池边石：圆枕形另一家族，数量少、个头大、成弧形叠放，石脚湿土圈
import * as THREE from 'three';
import { rng, smooth, clamp, easeOutBack, fbm2 } from './util.js';
import { E, N, NV, C, RI, BASE_TOP, LV, H_ON } from './terrain.js';
import { boulderGeos, pillowGeos, pillowMaterial, LABB, BOULDER_N, BOULDER_SLABS, PILLOW_N, GREY_POST } from './stone.js';
import { applyRamp, ROW } from './shade.js';
import { Waterfalls, cascadeSteps } from './water.js';

const TAU = Math.PI * 2;
// 雪量：有自动修饰（任务三）时取它的显示雪量（未刷的地 = 薄雪），否则取用户刷的雪遮罩
const snowOf = (t) => (t.deco && t.deco.enabled && t.deco.snowDisp ? t.deco.snowDisp : t.L.snow);

// —————————————————— 台地边线（行进方格） ——————————————————
/** 返回 { x, z, nx, nz, a, b, n }：交点坐标、朝外法线、两侧邻点下标（-1 为无）、点数 */
function extractContour(t) {
  const H = t.H, iso = H_ON;
  const id2k = new Map();
  const X = [], Z = [], A = [], B = [];
  const pt = (id, x0, z0, x1, z1, v0, v1) => {
    let k = id2k.get(id);
    if (k !== undefined) return k;
    const f = (iso - v0) / (v1 - v0);
    k = X.length; id2k.set(id, k);
    X.push(x0 + (x1 - x0) * f); Z.push(z0 + (z1 - z0) * f); A.push(-1); B.push(-1);
    return k;
  };
  const link = (p, q) => { if (A[p] < 0) A[p] = q; else B[p] = q; if (A[q] < 0) A[q] = p; else B[q] = p; };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const n0 = j * NV + i;
    const v0 = H[n0], v1 = H[n0 + 1], v2 = H[n0 + NV + 1], v3 = H[n0 + NV];
    const code = (v0 > iso) | ((v1 > iso) << 1) | ((v2 > iso) << 2) | ((v3 > iso) << 3);
    if (code === 0 || code === 15) continue;
    const x0 = -E + i * C, z0 = -E + j * C, x1 = x0 + C, z1 = z0 + C;
    // 四条边：0 下 (0-1)、1 右 (1-2)、2 上 (3-2)、3 左 (0-3)
    const e = [
      (v0 > iso) !== (v1 > iso) ? () => pt(n0 * 2, x0, z0, x1, z0, v0, v1) : null,
      (v1 > iso) !== (v2 > iso) ? () => pt((n0 + 1) * 2 + 1, x1, z0, x1, z1, v1, v2) : null,
      (v3 > iso) !== (v2 > iso) ? () => pt((n0 + NV) * 2, x0, z1, x1, z1, v3, v2) : null,
      (v0 > iso) !== (v3 > iso) ? () => pt(n0 * 2 + 1, x0, z0, x0, z1, v0, v3) : null,
    ];
    const on = [0, 1, 2, 3].filter((k) => e[k]);
    if (on.length === 2) { link(e[on[0]](), e[on[1]]()); continue; }
    // 鞍点：按中心值固定判定
    const mid = (v0 + v1 + v2 + v3) / 4 > iso;
    const p = e.map((f) => f());
    if (code === 5) { if (mid) { link(p[0], p[1]); link(p[2], p[3]); } else { link(p[3], p[0]); link(p[1], p[2]); } }
    else { if (mid) { link(p[3], p[0]); link(p[1], p[2]); } else { link(p[0], p[1]); link(p[2], p[3]); } }
  }
  const n = X.length;
  // 平滑两遍（只看相邻两点，改动只在局部传播）
  let x = Float32Array.from(X), z = Float32Array.from(Z);
  for (let pass = 0; pass < 2; pass++) {
    const x2 = x.slice(), z2 = z.slice();
    for (let k = 0; k < n; k++) {
      const a = A[k], b = B[k];
      if (a < 0 || b < 0) continue;
      x2[k] = x[k] * 0.5 + (x[a] + x[b]) * 0.25; z2[k] = z[k] * 0.5 + (z[a] + z[b]) * 0.25;
    }
    x = x2; z = z2;
  }
  // 朝外法线 = 原始高度下降方向
  const nx = new Float32Array(n), nz = new Float32Array(n), d = 0.12;
  for (let k = 0; k < n; k++) {
    const gx = t.sample(H, x[k] + d, z[k]) - t.sample(H, x[k] - d, z[k]);
    const gz = t.sample(H, x[k], z[k] + d) - t.sample(H, x[k], z[k] - d);
    const l = Math.hypot(gx, gz) || 1;
    nx[k] = -gx / l; nz[k] = -gz / l;
  }
  return { x, z, nx, nz, a: A, b: B, n };
}

// —————————————————— 石块批：圆钝大石六种比例各一个实例化网格（台地、岛缘、跌水共用一个冬夜石材质） ——————————————————
let sharedStoneMat = null, sharedBoulders = null;
class BlockBatch {
  constructor(cap) {
    const mat = sharedStoneMat || (sharedStoneMat = pillowMaterial());
    this.mesh = new THREE.Group();
    this.mesh.userData.labB = true;
    this.parts = (sharedBoulders || (sharedBoulders = boulderGeos(11))).map((g0) => {
      const geo = g0.clone();
      const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aInst', a);
      const m = new THREE.InstancedMesh(geo, mat, cap);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.count = 0;
      this.mesh.add(m);
      return { mesh: m, a, n: 0 };
    });
    this.cap = cap; this.count = 0;
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.e = new THREE.Euler();
  }
  begin() { for (const P of this.parts) P.n = 0; }
  put(x, y, z, yaw, tilt, sx, sy, sz, mod, rnd, snow, moss = 0.5) {
    const P = this.parts[mod];
    if (P.n >= this.cap || sx < 0.003) return;
    this.e.set(tilt, yaw, tilt * 0.5, 'YXZ');
    this.q.setFromEuler(this.e);
    this.m4.compose(this.v.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    P.mesh.setMatrixAt(P.n, this.m4);
    P.a.array.set([rnd, mod, snow > 0.3 ? 0 : moss, snow], P.n * 4);
    P.n++;
  }
  end() {
    let n = 0;
    for (const P of this.parts) { P.mesh.count = P.n; n += P.n; P.mesh.instanceMatrix.needsUpdate = true; P.a.needsUpdate = true; }
    this.count = n;
  }
}

// —————————————————— 墙顶草尖 / 雪檐 ——————————————————
function tipGeo() {
  const r = rng(91), pos = [], nor = [], at = [], idx = [];
  const B = 5;
  for (let b = 0; b < B; b++) {
    const x = (b / (B - 1) - 0.5) * 0.11 + (r() - 0.5) * 0.02, len = 0.11 + r() * 0.08, w = 0.022 + r() * 0.01;
    const spread = (r() - 0.5) * 0.5 + x * 2.5, droop = 0.02 + r() * 0.06;
    const base = pos.length / 3, S = 3;
    for (let s = 0; s <= S; s++) {
      const u = s / S, hw = w * 0.5 * (1 - u) + 0.001;
      const cx = x + spread * len * u * 0.5, cz = -0.01 + len * u, cy = 0.03 * u - droop * u * u * 1.4;
      pos.push(cx - hw, cy, cz, cx + hw, cy, cz);
      nor.push(0, 1, 0.35, 0, 1, 0.35); at.push(u, u);
      if (s < S) { const a = base + s * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(at, 1));
  g.setIndex(idx);
  return g;
}
function tipMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const U = { uGrey: LABB.grey };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aT; varying float vT;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvT = aT;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vT; uniform float uGrey;')
      .replace('#include <color_fragment>', 'if (uGrey > 0.5) discard; diffuseColor.rgb = vec3(0.5); sOfs = -0.16 + 0.3 * smoothstep(0.1, 1.0, vT);');
  };
  m.customProgramCacheKey = () => 'cliftip';
  return applyRamp(m, ROW.GRASS, { veg: 1, lumK: 0 });
}
function eaveMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const U = { uGrey: LABB.grey };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvUp = normal.y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vUp; uniform float uGrey;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vec3(0.5); sOfs = 0.04 + 0.1 * smoothstep(-0.4, 0.7, vUp);')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' + GREY_POST);
  };
  m.customProgramCacheKey = () => 'clifeave';
  return applyRamp(m, ROW.SNOW, { veg: 0.3, lumK: 0 });
}
class EdgeDeco {
  constructor(cap) {
    this.tips = new THREE.InstancedMesh(tipGeo(), tipMaterial(), cap);
    const eg = new THREE.SphereGeometry(1, 10, 6);
    this.eaves = new THREE.InstancedMesh(eg, eaveMaterial(), cap);
    for (const m of [this.tips, this.eaves]) { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; m.userData.labB = true; }
    this.eaves.castShadow = true; this.eaves.receiveShadow = true; this.tips.receiveShadow = true;
    this.cap = cap;
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.up = new THREE.Vector3(0, 1, 0);
  }
  begin() { this.a = 0; this.b = 0; }
  tip(x, y, z, yaw, s) {
    if (this.a >= this.cap || s < 0.01) return;
    this.q.setFromAxisAngle(this.up, yaw);
    this.m4.compose(this.v.set(x, y, z), this.q, this.s.set(s, s, s));
    this.tips.setMatrixAt(this.a++, this.m4);
  }
  eave(x, y, z, yaw, s) {
    if (this.b >= this.cap || s < 0.01) return;
    this.q.setFromAxisAngle(this.up, yaw);
    this.m4.compose(this.v.set(x, y, z), this.q, this.s.set(0.17 * s, 0.075 * s, 0.12 * s));
    this.eaves.setMatrixAt(this.b++, this.m4);
  }
  end() { this.tips.count = this.a; this.eaves.count = this.b; this.tips.instanceMatrix.needsUpdate = true; this.eaves.instanceMatrix.needsUpdate = true; }
}

// —————————————————— 台地岩壁 ——————————————————
const BS = 0.52;                         // 候选格边长（世界固定）
const NB = Math.ceil((2 * E) / BS);

export class CliffRocks {
  constructor(terrain, density = 1) {
    this.t = terrain;
    this.cells = [];
    for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
      const r = rng(1000 + j * 131 + i * 7);
      // 圆钝大石，大小约 1:3：两成大石（几乎齐墙顶）、四成中石、四成小石（多在墙脚、往外凸）；
      // 前后错落（so），偶尔在中/大石的后上方叠一块（two），墙顶线高低不齐
      const sc = r(), big = sc < 0.32, small = false;
      const w = big ? 1.0 + r() * 0.28 : 0.7 + r() * 0.26;
      const hf = big ? 0.86 + r() * 0.1 : 0.55 + r() * 0.2;
      this.cells.push({
        ax: -E + (i + 0.2 + r() * 0.6) * BS, az: -E + (j + 0.2 + r() * 0.6) * BS,
        mod: Math.floor(r() * 4), w, hf, dz: w * (0.72 + r() * 0.25), so: (r() - 0.5) * 0.22 + (big ? -0.03 : 0.03), rnd: r(), yj: (r() - 0.5) * 0.9, tilt: (r() - 0.5) * 0.22,
        two: r() < (big ? 0.12 : 0.62), ft: r() < 0.42, ftS: r() - 0.5, ftW: 0.3 + r() * 0.1, ftM: Math.floor(r() * 4), two2: r(), twoM: Math.floor(r() * 4), delay: r() * 0.12, moss: 0.15 + r() * 0.85, big, small,
        on: 0, g: 0, x: 0, z: 0, y: 0, yaw: 0, sx: 0, sy: 0, sz: 0, snow: 0, has: false,
        tx: 0, tz: 0, ty: 0, tyaw: 0, tsx: 0, tsy: 0, tsz: 0,
      });
    }
    this.blocks = new BlockBatch(NB * NB * 2);
    this.deco = new EdgeDeco(4000);
    this.falls = new Waterfalls();
    // 墙脚湿土带：每块石头脚下一片软边椭圆（土行暗档）
    this.foot = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20), ringMaterial(), NB * NB * 2);
    this.foot.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.foot.frustumCulled = false; this.foot.count = 0;
    this.foot.receiveShadow = true; this.foot.renderOrder = 1; this.foot.userData.labB = true;
    this.mesh = new THREE.Group();
    this.mesh.add(this.blocks.mesh, this.foot, this.deco.tips, this.deco.eaves, this.falls.mesh);
    this.fq = new THREE.Quaternion(); this.fq0 = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)); this.fy = new THREE.Quaternion(); this.up = new THREE.Vector3(0, 1, 0);
    this.ver = -1; this.hv = -1; this.ct = null; this.anim = true;
    this.perf = { contourMs: 0, cellsMs: 0, cells: 0 };
    // 灰模开关挂在 window 上（测试脚本用）
    if (typeof window !== 'undefined') {
      window.__labB = Object.assign(window.__labB || {}, {
        cliff: this,
        grey(on = true) {
          LABB.grey.value = on ? 1 : 0;
          const scene = terrain.ground.parent;
          if (!scene) return;
          scene.traverse((o) => {
            if (o === scene || !(o.isMesh || o.isPoints || o.isInstancedMesh)) return;
            let keep = false; for (let p = o; p; p = p.parent) if (p.userData.labB) keep = true;
            if (on) { if (!keep) { o.userData._vis = o.visible; o.visible = false; } }
            else if (o.userData._vis !== undefined) { o.visible = o.userData._vis; delete o.userData._vis; }
          });
        },
      });
    }
  }

  update(dt, instant = false) {
    const t = this.t;
    if (t.version !== this.ver || instant) {
      this.ver = t.version;
      const box = t.takeDirty();
      if (t.hVersion !== this.hv || !this.ct) {
        this.hv = t.hVersion;
        const t0 = performance.now();
        this.ct = extractContour(t);
        this.perf.contourMs = performance.now() - t0;
        this._bucket();
      }
      const t1 = performance.now();
      this._outlets();
      this._evalCells(instant ? null : box);
      this.perf.cellsMs = performance.now() - t1;
      this.anim = true;
    }
    if (this.falls.update(dt, instant)) this.anim = true;
    if (this.anim || t.lvBusy || instant) this._write(dt, instant);
    this._deco();
  }

  _bucket() {
    const ct = this.ct, bk = new Map();
    for (let k = 0; k < ct.n; k++) {
      const ci = Math.floor((ct.x[k] + E) / BS), cj = Math.floor((ct.z[k] + E) / BS);
      if (ci < 0 || cj < 0 || ci >= NB || cj >= NB) continue;
      const c = cj * NB + ci;
      let a = bk.get(c); if (!a) bk.set(c, (a = [])); a.push(k);
    }
    this.bk = bk;
  }

  /** 出水段：边线上台地一侧有水的连续一段 */
  _outlets() {
    const t = this.t, ct = this.ct, W = t.L.water;
    const wet = new Uint8Array(ct.n);
    for (let k = 0; k < ct.n; k++) wet[k] = t.sample(W, ct.x[k] - ct.nx[k] * 0.22, ct.z[k] - ct.nz[k] * 0.22) > 0.3 ? 1 : 0;
    this.wet = wet;
    const seen = new Uint8Array(ct.n), outs = [];
    for (let k = 0; k < ct.n; k++) {
      if (!wet[k] || seen[k]) continue;
      const q = [k]; seen[k] = 1; let sx = 0, sz = 0, snx = 0, snz = 0, len = 0, m = 0;
      while (q.length) {
        const p = q.pop(); m++;
        sx += ct.x[p]; sz += ct.z[p]; snx += ct.nx[p]; snz += ct.nz[p];
        for (const o of [ct.a[p], ct.b[p]]) {
          if (o < 0 || !wet[o]) continue;
          if (!seen[o]) { seen[o] = 1; q.push(o); len += Math.hypot(ct.x[o] - ct.x[p], ct.z[o] - ct.z[p]); }
        }
      }
      const x = sx / m, z = sz / m, nl = Math.hypot(snx, snz) || 1, nx = snx / nl, nz = snz / nl;
      const w = len + 0.12;
      if (w < 0.2) continue;
      const top = t.sample(t.surf, x - nx * 0.25, z - nz * 0.25);
      const fx = x + nx * 0.45, fz = z + nz * 0.45;
      const bot = t.sample(W, fx, fz) > 0.2 ? t.sample(t.surf, fx, fz) : t.sample(t.disp, fx, fz);
      if (top - bot < 0.35) continue;
      // 台上要有成片的来水（擦断水道后只剩水唇一小截就不再出瀑布）
      if (this._wetArea(x - nx * 0.25, z - nz * 0.25, 60) < 60) continue;
      outs.push({ x, z, nx, nz, w, top, bot });
    }
    this.outs = outs;
    this.falls.setOutlets(outs);
  }

  /** 从 (x,z) 起在台上有水的格子里泛洪，数到 cap 为止 */
  _wetArea(x, z, cap) {
    const t = this.t, W = t.L.water, H = t.H;
    const i0 = Math.round((x + E) / C), j0 = Math.round((z + E) / C);
    if (i0 < 1 || j0 < 1 || i0 >= N || j0 >= N) return 0;
    const seen = new Set([j0 * NV + i0]), q = [j0 * NV + i0];
    let n = 0;
    while (q.length && n < cap) {
      const c = q.pop();
      if (W[c] < 0.3 || H[c] < H_ON - 0.05) continue;
      n++;
      for (const d of [1, -1, NV, -NV]) { const m = c + d; if (!seen.has(m) && m > 0 && m < NV * NV) { seen.add(m); q.push(m); } }
    }
    return n;
  }

  /** 重算候选格（box 为空 = 全部） */
  _evalCells(box) {
    const t = this.t, ct = this.ct;
    let i0 = 0, i1 = NB - 1, j0 = 0, j1 = NB - 1;
    if (box) {
      i0 = Math.max(0, Math.floor((box[0] + E) / BS) - 1); i1 = Math.min(NB - 1, Math.floor((box[2] + E) / BS) + 1);
      j0 = Math.max(0, Math.floor((box[1] + E) / BS) - 1); j1 = Math.min(NB - 1, Math.floor((box[3] + E) / BS) + 1);
    }
    // 出水口附近不放石块（瀑布两侧露暗岩壁）
    const outs = this.outs || [];
    let cnt = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = this.cells[j * NB + i], pts = this.bk.get(j * NB + i);
      cnt++;
      if (!pts) { c.on = 0; continue; }
      let best = -1, bd = 1e9;
      for (const k of pts) { const d = (ct.x[k] - c.ax) ** 2 + (ct.z[k] - c.az) ** 2; if (d < bd) { bd = d; best = k; } }
      const px = ct.x[best], pz = ct.z[best], nx = ct.nx[best], nz = ct.nz[best];
      let w = c.w;
      for (const o of outs) {
        const dx = px - o.x, dz = pz - o.z, along = Math.abs(dx * -o.nz + dz * o.nx), across = Math.abs(dx * o.nx + dz * o.nz);
        if (across > 0.6) continue;
        const room = along - o.w * 0.3;
        if (room < w / 2) w = Math.min(w, room * 2);
      }
      if (w < 0.3) { c.on = 0; continue; }
      // 对面也是墙（窄沟）：石块变薄，太窄就不放
      let opp = 9;
      for (let d = 0.15; d <= 1.3; d += 0.15) if (t.sample(t.H, px + nx * d, pz + nz * d) > H_ON) { opp = d; break; }
      if (opp < 0.5) { c.on = 0; continue; }
      const dz = Math.min(c.dz, opp * 0.55);
      const foot = t.sample(t.disp, px + nx * 0.5, pz + nz * 0.5);
      const top = LV + t.sample(t.topN, px - nx * 0.3, pz - nz * 0.3);
      const drop = Math.max(0.3, top - foot);
      c.on = 1;
      const so = Math.min(c.so, opp * 0.2), off = 0.16 * dz + 0.04 + so;
      c.tx = px + nx * off; c.tz = pz + nz * off;
      c.ty = foot - 0.06 - 0.04 * drop;
      c.tyaw = Math.atan2(nx, nz) + c.yj;
      c.tsx = w; c.tsy = drop * c.hf; c.tsz = dz;
      c.nx = nx; c.nz = nz; c.drop = drop; c.foot = foot;
      c.snow = smooth(0.35, 0.6, t.sample(snowOf(t), px - nx * 0.3, pz - nz * 0.3));
      if (!c.has) { c.x = c.tx; c.z = c.tz; c.y = c.ty; c.yaw = c.tyaw; c.sx = c.tsx; c.sy = c.tsy; c.sz = c.tsz; c.has = true; }
    }
    // 相邻格互相挤（窄沟、凹角）：对面墙相向、或靠得太近的，留随机数大的那块
    for (let j = Math.max(0, j0 - 1); j <= Math.min(NB - 1, j1 + 1); j++) for (let i = Math.max(0, i0 - 1); i <= Math.min(NB - 1, i1 + 1); i++) {
      const c = this.cells[j * NB + i];
      if (!c.on) continue;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= NB || jj >= NB) continue;
        const o = this.cells[jj * NB + ii];
        if (!o.on || o.rnd < c.rnd) continue;
        const d = Math.hypot(o.tx - c.tx, o.tz - c.tz), facing = c.nx * o.nx + c.nz * o.nz;
        if (d < 0.26 || (facing < -0.2 && d < 0.75)) { c.on = 0; break; }
      }
    }
    this.perf.cells = cnt;
  }

  _write(dt, instant) {
    const B = this.blocks, k = instant ? 1 : 1 - Math.exp(-dt * 10);
    let moving = false, nf = 0;
    const F = this.foot, m4 = B.m4, sv = B.s, pv = B.v;
    B.begin();
    for (const c of this.cells) {
      if (!c.has) continue;
      const g0 = c.g;
      if (instant) c.g = c.on;
      else if (c.on) c.g = Math.min(1, c.g + dt / 0.42);
      else c.g = Math.max(0, c.g - dt / 0.28);
      if (c.g !== g0) moving = true;
      if (c.g <= 0 && !c.on) continue;
      // 位置随边线平滑跟过去
      for (const [a, b] of [['x', 'tx'], ['z', 'tz'], ['y', 'ty'], ['sx', 'tsx'], ['sy', 'tsy'], ['sz', 'tsz']]) {
        const d = c[b] - c[a]; if (Math.abs(d) > 1e-4) { c[a] += d * k; moving = true; } else c[a] = c[b];
      }
      let dy = c.tyaw - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += dy * k;
      const gg = c.g <= c.delay ? 0 : easeOutBack(Math.min(1, (c.g - c.delay) / (1 - c.delay)));
      const sg = Math.max(0, gg);
      B.put(c.x, c.y, c.z, c.yaw, c.tilt, c.sx * sg, c.sy * sg, c.sz * sg, c.mod, c.rnd, c.snow, c.moss);
      if (sg > 0.01 && c.snow < 0.5) {
        const nx = Math.sin(c.yaw), nz = Math.cos(c.yaw);
        this.fq.multiplyQuaternions(this.fy.setFromAxisAngle(this.up, c.yaw), this.fq0);
        m4.compose(pv.set(c.x + nx * 0.16 * c.sz, c.foot + 0.014, c.z + nz * 0.16 * c.sz), this.fq, sv.set(c.sx * 0.62 * sg, c.sz * 0.42 * sg, 1));
        F.setMatrixAt(nf++, m4);
      }
      if (c.two) {
        // 偶尔叠两层：在后上方压一块小一号的（偏到一侧，和下面那块咬着）
        const tx = Math.cos(c.yaw), tz = -Math.sin(c.yaw), side = (c.two2 - 0.5) > 0 ? 1 : -1, off = c.sx * 0.2 * side;
        const nx = Math.sin(c.yaw), nz = Math.cos(c.yaw), s2 = 0.5 + c.two2 * 0.12;
        const g2 = Math.max(0, c.g <= 0.35 ? 0 : easeOutBack(Math.min(1, (c.g - 0.35) / 0.65)));
        B.put(c.x + tx * off - nx * c.sz * 0.16, c.y + c.sy * 0.7 * sg, c.z + tz * off - nz * c.sz * 0.16, c.yaw + 0.6 * side, -c.tilt, c.sx * s2 * g2, c.sy * 0.62 * g2, c.sz * 0.62 * g2, c.twoM, 1 - c.rnd, c.snow, Math.min(1, c.moss + 0.3));
      }
      if (c.ft) {
        // 墙脚小石（约大石的 1/3）：蹲在前面一侧，压住石脚
        const tx = Math.cos(c.yaw), tz = -Math.sin(c.yaw), nx = Math.sin(c.yaw), nz = Math.cos(c.yaw);
        const off = c.sx * 0.5 * c.ftS * 1.4, fw = c.ftW * Math.min(1, c.drop / 0.8);
        const g3 = Math.max(0, c.g <= 0.2 ? 0 : easeOutBack(Math.min(1, (c.g - 0.2) / 0.8)));
        B.put(c.x + tx * off + nx * c.sz * 0.42, c.foot - 0.04, c.z + tz * off + nz * c.sz * 0.42, c.yaw + c.ftS * 2.0, c.tilt * 0.5, fw * g3, fw * 0.72 * g3, fw * 0.95 * g3, c.ftM, c.two2, c.snow, Math.min(1, c.moss + 0.2));
      }
    }
    this._steps(B);
    B.end();
    F.count = nf; F.instanceMatrix.needsUpdate = true;
    this.count = B.count;
    this.anim = moving;
  }

  /** 跌水台阶：每个出水口按 water.js 的 cascadeSteps 摆平顶石板（一级一块），两侧各夹一块圆石成石缝；随瀑布一起长出 */
  _steps(B) {
    for (const o of this.falls.outs) {
      if (o.g <= 0) continue;
      const cs = cascadeSteps(o), r = rng(o.seed * 61 + 5);
      const tx = -o.nz, tz = o.nx, yaw0 = Math.atan2(o.nx, o.nz);
      const at = (out, lat) => [o.x + o.nx * out + tx * lat, o.z + o.nz * out + tz * lat];
      const bottom = o.bot - 0.1;
      cs.steps.forEach((s, k) => {
        const gk = Math.max(0, easeOutBack(clamp((o.g - k * 0.12) / 0.7, 0, 1)));
        if (gk <= 0) return;
        const back = k === 0 ? -0.14 : cs.steps[k - 1].out1 - 0.14, front = s.out1 + 0.05 + Math.abs(s.sk);
        const [x, z] = at((back + front) / 2, s.lat);
        const sy = s.y - bottom;
        const sw = s.w + 0.62 + r() * 0.18;
        B.put(x, bottom, z, yaw0 + (r() - 0.5) * 0.12, 0, sw * gk, sy * gk, (front - back) * gk, BOULDER_SLABS[k % 2], r(), 0, 0.8);
        // 石缝：只在一侧压一块圆石在台阶石边上（把水挤向另一侧），另一侧露出台阶石面
        const side = s.side, bw = 0.32 + r() * 0.16;
        const [bx, bz] = at((s.out0 + s.out1) / 2 + (r() - 0.5) * 0.08, s.lat + side * (s.w / 2 + bw * 0.36));
        const bh = 0.16 + r() * 0.1;
        B.put(bx, s.y - 0.07, bz, yaw0 + (r() - 0.5) * 0.8, (r() - 0.5) * 0.2, bw * gk, bh * gk, bw * 0.85 * gk, Math.floor(r() * 4), r(), 0, 0.7);
      });
      // 落水小池两侧各一块小圆石
      const gp = Math.max(0, easeOutBack(clamp((o.g - 0.4) / 0.6, 0, 1)));
      for (const side of [-1, 1]) {
        const [bx, bz] = at(cs.poolOut + (r() - 0.2) * cs.poolB, cs.latEnd + side * (cs.poolA + 0.06));
        const bw = 0.22 + r() * 0.14;
        B.put(bx, o.bot - 0.07, bz, r() * 6.28, 0, bw * gp, bw * 0.75 * gp, bw * 0.9 * gp, Math.floor(r() * 4), r(), 0, 0.9);
      }
    }
  }

  /** 墙顶草尖与雪檐：挂在边线交点上（世界固定），随台地升起一起长出来 */
  _deco() {
    const t = this.t, ct = this.ct, D = this.deco;
    if (!ct) return;
    if (this._decoVer === t.version && !t.lvBusy) return;
    this._decoVer = t.version;
    const L = t.L;
    D.begin();
    for (let k = 0; k < ct.n; k++) {
      const x = ct.x[k], z = ct.z[k], nx = ct.nx[k], nz = ct.nz[k];
      if (this.wet[k]) continue;
      const bx = x - nx * 0.14, bz = z - nz * 0.14;
      if (t.sample(L.water, bx, bz) > 0.12) continue;
      const lv = t.sample(t.lv, bx, bz);
      if (lv < 0.05) continue;
      const y = t.sample(t.disp, bx, bz), yaw = Math.atan2(nx, nz);
      const h = Math.sin(k * 12.9898 + x * 78.233) * 43758.5453, rr = h - Math.floor(h);
      const sn = t.sample(snowOf(t), bx, bz), gr = Math.max(t.sample(L.grass, bx, bz), t.sample(L.flower, bx, bz));
      if (sn > 0.45) { if (rr > 0.12) D.eave(x - nx * 0.04, y - 0.01, z - nz * 0.04, yaw + (rr - 0.5), lv * (0.62 + rr * 0.75)); }
      else if (gr > 0.2) D.tip(x - nx * 0.08, y - 0.015, z - nz * 0.08, yaw + (rr - 0.5) * 0.5, lv * (0.85 + rr * 0.5) * smooth(0.2, 0.5, gr));
    }
    D.end();
  }
}

// —————————————————— 岛缘：同一套石块，单层、高度不齐 ——————————————————
export class RimStones {
  constructor(terrain) {
    this.t = terrain;
    // 沿周长排，宽度有节奏（大:中:小），下一块紧接上一块
    this.cells = [];
    const per = TAU * RI;
    let s = 0, k = 0;
    while (s < per - 0.3) {
      const r = rng(7000 + k * 13); k++;
      const sc = r(), big = sc < 0.22, small = sc > 0.7;
      const w = big ? 0.7 + r() * 0.16 : small ? 0.3 + r() * 0.08 : 0.45 + r() * 0.15;
      const hf = big ? 1.05 + r() * 0.2 : small ? 0.55 + r() * 0.15 : 0.78 + r() * 0.22;
      this.cells.push({ a: (s + w * 0.5) / per * TAU, mod: [0, 3, 3, 2, 0][Math.floor(r() * 5)], w: w * 1.12, hf, dz: 0.42 + r() * 0.2, ro: (r() - 0.5) * 0.18 + (small ? 0.07 : 0), rnd: r(), yj: (r() - 0.5) * 0.9, tilt: (r() - 0.5) * 0.3, two: r() < 0.22, two2: r(), moss: r() * 0.7 });
      s += w * 0.9;
    }
    const M = this.cells.length;
    this.blocks = new BlockBatch(M * 2);
    this.deco = new EdgeDeco(800);
    this.mesh = new THREE.Group();
    this.mesh.add(this.blocks.mesh, this.deco.tips, this.deco.eaves);
    this.ver = -1;
  }
  update(dt, instant = false) {
    const t = this.t;
    if (t.version === this.ver && !instant) return;
    this.ver = t.version;
    const B = this.blocks, L = t.L;
    B.begin();
    for (const c of this.cells) {
      const nx = Math.cos(c.a), nz = Math.sin(c.a);
      const top = t.sample(t.disp, nx * (RI - 0.12), nz * (RI - 0.12));
      const drop = Math.max(0.3, top - BASE_TOP);
      const sn = smooth(0.35, 0.6, t.sample(snowOf(t), nx * (RI - 0.2), nz * (RI - 0.2)));
      const r = RI + 0.1 + 0.12 * c.dz + c.ro;
      const yaw = Math.atan2(nx, nz) + c.yj;
      B.put(nx * r, BASE_TOP - 0.03, nz * r, yaw, c.tilt, c.w, drop * c.hf * 0.9, c.dz, c.mod, c.rnd, sn, c.moss);
      if (c.two) {
        const side = c.two2 > 0.5 ? 1 : -1, tx = -nz, tz = nx, off = c.w * 0.45 * side;
        B.put(nx * (r + 0.2) + tx * off, BASE_TOP - 0.02, nz * (r + 0.2) + tz * off, yaw + 0.4 * side, 0, c.w * 0.5, drop * 0.5, c.dz * 0.7, (c.mod + 2) % 4, 1 - c.rnd, sn);
      }
    }
    B.end();
    // 沿边草尖 / 雪檐
    const D = this.deco, S = Math.round((TAU * RI) / 0.075);
    D.begin();
    for (let k = 0; k < S; k++) {
      const h = Math.sin(k * 12.9898) * 43758.5453, rr = h - Math.floor(h);
      const a = (k + rr * 0.5) / S * TAU, nx = Math.cos(a), nz = Math.sin(a);
      const bx = nx * (RI - 0.1), bz = nz * (RI - 0.1);
      const y = t.sample(t.disp, bx, bz), yaw = Math.atan2(nx, nz);
      if (t.sample(L.water, bx, bz) > 0.15) continue;
      const sn = t.sample(snowOf(t), bx, bz), gr = Math.max(t.sample(L.grass, bx, bz), t.sample(L.flower, bx, bz));
      if (sn > 0.45) { if (rr > 0.12) D.eave(nx * (RI - 0.03), y - 0.01, nz * (RI - 0.03), yaw + (rr - 0.5), 0.62 + rr * 0.75); }
      else if (gr > 0.2) D.tip(nx * (RI - 0.06), y - 0.015, nz * (RI - 0.06), yaw + (rr - 0.5) * 0.5, (0.85 + rr * 0.5) * smooth(0.2, 0.5, gr));
    }
    D.end();
    this.count = B.count;
  }
}

// —————————————————— 池边石：圆枕形，少、大、成弧形叠放；石脚湿土圈 ——————————————————
const PS = 0.78;
const NP = Math.ceil((2 * E) / PS);
function ringMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const U = { uGrey: LABB.grey };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = position.xy;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ; uniform float uGrey;')
      .replace('#include <color_fragment>', 'if (uGrey > 0.5) discard; float r = length(vQ); diffuseColor = vec4(0.5, 0.5, 0.5, smoothstep(1.0, 0.7, r + (fract(sin(dot(floor(vQ * 9.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.12) * 0.7);');
  };
  m.customProgramCacheKey = () => 'wetring';
  return applyRamp(m, ROW.SOIL, { veg: 0.5, lumK: 0, ofs: -0.1 });
}
export class BankStones {
  constructor(terrain, density = 1) {
    this.t = terrain;
    this.cands = [];
    for (let j = 0; j < NP; j++) for (let i = 0; i < NP; i++) {
      const r = rng(5000 + j * 97 + i * 3);
      const ax = -E + (i + 0.15 + r() * 0.7) * PS, az = -E + (j + 0.15 + r() * 0.7) * PS;
      if (Math.hypot(ax, az) > RI - 0.4) continue;
      this.cands.push({ ax, az, rr: 0.25 + r() * 0.1, keep: r(), stack: r(), yaw: r() * TAU, moss: 0.3 + r() * 0.7, rnd: r(), on: 0, g: 0, x: 0, z: 0, y: 0, sx: 0, sz: 0, sy: 0, ox: 0, oz: 0 });
    }
    this.density = density;
    const cap = this.cands.length * 2, pm = pillowMaterial();
    this.parts = pillowGeos(3).map((geo) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aInst', a);
      const m = new THREE.InstancedMesh(geo, pm, cap);
      return { mesh: m, a, n: 0 };
    });
    this.rings = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20), ringMaterial(), this.cands.length);
    for (const m of [...this.parts.map((P) => P.mesh), this.rings]) { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; m.userData.labB = true; }
    for (const P of this.parts) { P.mesh.castShadow = true; P.mesh.receiveShadow = true; }
    this.rings.receiveShadow = true;
    this.rings.renderOrder = 1;
    this.mesh = new THREE.Group();
    this.mesh.add(this.rings, ...this.parts.map((P) => P.mesh));
    this.ver = -1; this.anim = true;
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.up = new THREE.Vector3(0, 1, 0);
    this.flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  }
  update(dt, instant = false) {
    const t = this.t;
    if (t.version !== this.ver || instant) { this.ver = t.version; this._eval(); this.anim = true; }
    if (!this.anim && !instant) return;
    let moving = false, b = 0;
    for (const P of this.parts) P.n = 0;
    const put = (vi, moss, rnd) => { const P = this.parts[vi % PILLOW_N]; P.mesh.setMatrixAt(P.n, this.m4); P.a.array.set([rnd, vi % PILLOW_N, moss, 0], P.n * 4); P.n++; };
    for (const c of this.cands) {
      const g0 = c.g;
      if (instant) c.g = c.on; else c.g = c.on ? Math.min(1, c.g + dt / 0.4) : Math.max(0, c.g - dt / 0.25);
      if (c.g !== g0) moving = true;
      if (c.g <= 0) continue;
      const s = Math.max(0, easeOutBack(c.g)) * c.rr;
      this.q.setFromAxisAngle(this.up, c.yaw);
      this.m4.compose(this.v.set(c.x, c.y, c.z), this.q, this.s.set(s, s * c.sy, s * 0.92));
      const vi = Math.floor(c.rnd * 97) % PILLOW_N;
      put(vi, c.moss, c.rnd);
      if (c.stack > 0.68) {
        const s2 = s * 0.68;
        this.q.setFromAxisAngle(this.up, c.yaw + 1.3);
        this.m4.compose(this.v.set(c.x + c.ox * 0.2, c.y + s * c.sy * 0.42, c.z + c.oz * 0.2), this.q, this.s.set(s2, s2 * c.sy * 1.1, s2 * 0.9));
        put(vi + 1, Math.min(1, c.moss + 0.3), 1 - c.rnd);
      }
      this.m4.compose(this.v.set(c.x - c.ox * 0.08, c.y0 + 0.012, c.z - c.oz * 0.08), this.flat, this.s.set(s * 1.3, s * 1.08, 1));
      this.rings.setMatrixAt(b++, this.m4);
    }
    let a = 0;
    for (const P of this.parts) { P.mesh.count = P.n; a += P.n; P.mesh.instanceMatrix.needsUpdate = true; P.a.needsUpdate = true; }
    this.rings.count = b; this.count = a;
    this.rings.instanceMatrix.needsUpdate = true;
    this.anim = moving;
  }
  _eval() {
    const t = this.t, W = t.L.water;
    for (const c of this.cands) {
      c.on = 0;
      if (c.keep > 0.8 * this.density + 0.05) continue;
      // 成弧：低频场挑出一段段岸
      if (fbm2(c.ax * 0.42 + 3.3, c.az * 0.42 + 1.1) < 0.47) continue;
      let x = c.ax, z = c.az;
      const w0 = t.sample(W, x, z);
      if (w0 > 0.35) continue;
      // 附近要有成片的水（池塘，不是细溪）
      let wf = 0;
      for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; wf += t.sample(W, x + Math.cos(a) * 1.0, z + Math.sin(a) * 1.0) > 0.4 ? 1 : 0; }
      if (wf < 4) continue;
      // 吸到岸线上：沿水遮罩梯度走到 W≈0.12
      let gx = 0, gz = 0;
      for (let it = 0; it < 4; it++) {
        const w = t.sample(W, x, z);
        gx = t.sample(W, x + 0.1, z) - t.sample(W, x - 0.1, z); gz = t.sample(W, x, z + 0.1) - t.sample(W, x, z - 0.1);
        const gl = Math.hypot(gx, gz);
        if (gl < 1e-3) break;
        const st = clamp((0.1 - w) / (gl / 0.2), -0.3, 0.3);
        x += (gx / gl) * st; z += (gz / gl) * st;
      }
      const gl = Math.hypot(gx, gz);
      if (gl < 1e-3) continue;
      if (t.sample(t.slope, x, z) > 1.6) continue;
      // 不压台地边：周围一圈与中心同在台上或同在台下
      const up0 = t.sample(t.H, x, z) > H_ON;
      let mixd = false;
      for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; if ((t.sample(t.H, x + Math.cos(a) * 0.55, z + Math.sin(a) * 0.55) > H_ON) !== up0) { mixd = true; break; } }
      if (mixd) continue;
      c.on = 1;
      // 朝岸外（背水）的方向
      c.ox = -gx / gl; c.oz = -gz / gl;
      c.x = x + c.ox * 0.06; c.z = z + c.oz * 0.06;
      c.y0 = t.sample(t.disp, c.x + c.ox * 0.25, c.z + c.oz * 0.25);
      c.y = Math.min(c.y0, t.sample(t.disp, c.x, c.z)) - 0.04;
      c.sy = 0.95 + c.rnd * 0.25;
    }
  }
}
