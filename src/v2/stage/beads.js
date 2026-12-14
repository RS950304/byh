// 经线珠子 → 小铜铃（第六轮 F 线；由 C1 在 stage 里换上，见 docs/m2-contract.md §8）
//
// 一颗铃 = 铃身（金属，跟礼盒款）+ 铃舌（一颗会发光的小珠，颜色就是原来珠子的颜色：铜 / 暖金 / 脚下地面色）。
// 8 颗铃一个实例化网格、一次绘制（铃身和铃舌同一份几何，用顶点属性分部位）。
// 发声时：铃身闪一下白金（进泛光）+ 真的摆起来（阻尼摆，余振慢慢衰减）+ 一层细颤的余辉。
//
// 用法（C1）：
//   const beads = createBeads({ positions, sizes, dir, metal });   // positions：经线上的挂点（stage group 本地坐标）
//   group.add(beads.group);
//   每帧：beads.setColor(b, color)（原来 setColorAt 的那个颜色，可 >1）；beads.update(dt, audioNow)
//   过线：beads.flash(b, k, when)（when 省略 = 立刻；k 0..1 力度）——会同时 swing
//   发条走完最后一拍：beads.chord(when)（8 颗齐亮，再退回铜色）
//   换礼盒款：beads.setMetal(METALS[...])（look.js 也会通过 pedestal 的 METAL_MATS 统一改，二选一即可）
import * as THREE from 'three';
import { caseMetal, registerMetal, initCaseEnv } from '../../../lab/pedestal.js';

export const BEAD_BANDS = 8;
const TAU = Math.PI * 2;

/** 铃的形状（单位：铃高 ≈ 1，挂点在原点，向 −y 垂下） */
function bellGeometry() {
  // 外轮廓：挂环颈 → 铃肩 → 铃腰 → 外撇的铃口；再从铃口内侧回到顶（有厚度，看得见铃口）
  const outer = [[0.0, -0.1], [0.07, -0.1], [0.09, -0.16], [0.2, -0.2], [0.27, -0.27], [0.3, -0.38], [0.31, -0.52], [0.34, -0.66], [0.42, -0.78], [0.5, -0.85], [0.5, -0.88]];
  const inner = [[0.44, -0.86], [0.36, -0.8], [0.29, -0.68], [0.26, -0.52], [0.24, -0.36], [0.16, -0.27], [0.0, -0.25]];
  const prof = outer.concat(inner).map(([x, y]) => new THREE.Vector2(x, y));
  const body = new THREE.LatheGeometry(prof, 28);
  // 挂环：竖着的一个小圆环（铃顶）
  const loop = new THREE.TorusGeometry(0.075, 0.028, 8, 20);
  loop.translate(0, -0.045, 0);
  // 铃舌：铃口下面露出半颗的小珠
  const clap = new THREE.SphereGeometry(0.15, 18, 12);
  clap.translate(0, -0.84, 0);
  const parts = [[body, 0], [loop, 0], [clap, 1]];
  const out = new THREE.BufferGeometry();
  const pos = [], nor = [], part = [], idx = [];
  let base = 0;
  for (const [g0, p] of parts) {
    const g = g0;
    const P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); part.push(p); }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base);
    else for (let i = 0; i < P.count; i++) idx.push(i + base);
    base += P.count;
    g.dispose();
  }
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

/**
 * @param {object} o
 *   positions  Vector3[8]：挂点（经线上，stage group 本地坐标）。省略时按 RM / BASE_TOP / dir 用 stage 的同一公式算
 *   sizes      number[8]：原来珠子的半径（0.09…0.174）；铃高 = size × heightK
 *   dir        Vector3：经线所在的径向（本地，水平单位向量）。铃绕它摆（铃在切向来回）
 *   metal      { color, dark, rough, roughDark, env }（contract.js METALS 一项）；省略 = 跟底座共享黄铜当前值
 *   heightK    铃高 / 珠半径，默认 3.0
 */
export function createBeads({ positions = null, sizes = null, dir = new THREE.Vector3(1, 0, 0), metal = null, heightK = 3.4, RM = 7.7, BASE_TOP = -0.38 } = {}) {
  const N = BEAD_BANDS;
  const bandR = (b) => 6.6 - (b + 0.5) * (5.6 / N);
  const P = positions || Array.from({ length: N }, (_, b) => { const r = bandR(b); return new THREE.Vector3(dir.x * r, BASE_TOP + Math.sqrt(RM * RM - r * r), dir.z * r); });
  const S = sizes || Array.from({ length: N }, (_, b) => 0.09 + 0.012 * (N - 1 - b));
  const axis = new THREE.Vector3(dir.x, 0, dir.z).normalize();       // 摆轴 = 径向：铃在切向（顺着岛转的方向）摆

  // —— 材质：共享黄铜的克隆（带「不吃点光」与环境图），加铃舌发光 / 铃身闪光 ——
  const src = caseMetal();
  const mat = src.clone();
  const env = initCaseEnv();
  if (env) mat.envMap = env;
  const prevOBC = src.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prevOBC) prevOBC.call(mat, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPart; attribute vec3 aGlow; attribute float aFlash;\nvarying float vPart; varying vec3 vGlow; varying float vFlash;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = aPart; vGlow = aGlow; vFlash = aFlash;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPart; varying vec3 vGlow; varying float vFlash;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vPart > 0.5) {
          // 铃舌：一颗自己发光的小珠（原来珠子的颜色），保留一点金属高光当体积感
          diffuseColor.rgb *= 0.25;
          totalEmissiveRadiance += vGlow * 0.8 + vec3(1.0, 0.95, 0.82) * vFlash * 0.9;   // [p17] 泛光收一点
        } else {
          // 铃身：发声时整颗闪白金（进泛光），平时边缘带一丝铃舌的色光
          float rimo = 1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
          float rimg = rimo * rimo;
          totalEmissiveRadiance += vec3(1.0, 0.86, 0.6) * vFlash * 1.15 + vGlow * rimg * 0.1;   // [p17] 1.6 → 1.15
        }`);
  };
  mat.customProgramCacheKey = () => 'beadBell1|' + (src.customProgramCacheKey ? src.customProgramCacheKey() : '');
  registerMetal(mat, 'main');
  if (metal) { mat.color.set(metal.color); mat.roughness = metal.rough; mat.envMapIntensity = metal.env; }

  const geo = bellGeometry();
  const aGlow = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const aFlash = new THREE.InstancedBufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aGlow', aGlow);
  geo.setAttribute('aFlash', aFlash);
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.name = 'beadBells';
  mesh.renderOrder = 9; mesh.frustumCulled = false; mesh.castShadow = false;
  const group = new THREE.Group(); group.name = 'beadBells'; group.add(mesh);

  const B = Array.from({ length: N }, (_, b) => ({
    p: P[b].clone(), h: S[b] * heightK, scale: 1,
    glow: new THREE.Color('#ffc874').multiplyScalar(0.55),
    // 摆：θ = A·e^(−t/τ)·sin(ωt)；颤光：e^(−t/τr)
    swingAt: -99, swingA: 0, flashAt: -99, flashK: 0, ringK: 0,
    w: TAU * (2.1 + 0.18 * b), tau: 0.9 + 0.05 * (N - 1 - b),        // 小铃摆得快一点
    phase: b * 1.7,
  }));
  const queue = [];
  let now = 0, audio = 0;          // now = 本模块自己的时钟（dt 累加）；audio = 最近一次给的音频时钟（只用来把 when 换算成延时）
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

  const api = {
    group, mesh, material: mat,
    /** 第 b 颗的颜色（原来珠子 setColorAt 的颜色；线性、可 >1） */
    setColor(b, c, k = 1) { const d = B[b]; if (d) d.glow.copy(c).multiplyScalar(k); },
    /** 第 b 颗的额外缩放（C1 原来击中时放大 1.7 倍；铃不必放大，给 1–1.15 即可） */
    setScale(b, s) { const d = B[b]; if (d) d.scale = s; },
    /** 发声：闪 + 摆 + 余辉。when 是音频时钟（省略 = 立刻） */
    flash(b, k = 1, when = null) {
      if (when != null && when > audio + 1e-3) { queue.push({ b, k, at: now + (when - audio) }); return; }
      const d = B[b]; if (!d) return;
      d.flashAt = now; d.flashK = Math.max(0.35, Math.min(1, k));
      api.swing(b, 0.3 + 0.22 * d.flashK);
    },
    /** 只摆不闪（比如相邻铃被带动、摇一摇） */
    swing(b, amp = 0.3) {
      const d = B[b]; if (!d) return;
      // 正在摆的铃再被敲：在当前角度上叠一个新的冲量（取较大幅度，相位接上），不从 0 重来
      const t = now - d.swingAt, cur = d.swingA * Math.exp(-Math.max(0, t) / d.tau);
      d.swingA = Math.min(0.6, Math.max(amp, cur * 0.6 + amp * 0.7));
      d.swingAt = now;
    },
    /** 发条走完最后一拍：8 颗从下往上 60 ms 一颗齐亮，再慢慢退回 */
    chord(when = null) { for (let b = 0; b < N; b++) api.flash(N - 1 - b, 0.85, (when ?? audio) + b * 0.06); },
    setMetal(m) { mat.color.set(m.color); mat.roughness = m.rough; mat.envMapIntensity = m.env; },
    /** 每帧：audioNow = 音频时钟（只用来换算 flash 的 when；包络按 dt 走，音频上下文没解锁时也照常衰减）；envYaw = 盒子组当前绕 y 的转角（让铃身反射跟底座同一个环境） */
    update(dt, audioNow = null, envYaw = null) {
      now += dt; audio = audioNow ?? now;
      if (queue.length) for (let i = queue.length - 1; i >= 0; i--) if (queue[i].at <= now + 1e-3) { const e = queue.splice(i, 1)[0]; api.flash(e.b, e.k); }
      if (envYaw != null) mat.envMapRotation.set(0, envYaw, 0);
      for (let b = 0; b < N; b++) {
        const d = B[b];
        const ts = now - d.swingAt;
        // 阻尼摆 + 一点点常在的微晃（像挂在会转的盒子里）
        let th = ts >= 0 ? d.swingA * Math.exp(-ts / d.tau) * Math.sin(d.w * ts) : 0;
        th += 0.025 * Math.sin(now * 1.3 + d.phase);
        _q.setFromAxisAngle(axis, th);
        const sc = d.h * d.scale;
        _s.setScalar(sc);
        _m.compose(d.p, _q, _s);
        mesh.setMatrixAt(b, _m);
        // 闪：0.04 秒冲上去，约 0.5 秒落下；余辉：叮——的细颤，约 1.2 秒散完
        const tf = now - d.flashAt;
        let f = 0;
        if (tf >= 0) {
          const hit = tf < 0.04 ? tf / 0.04 : Math.exp(-(tf - 0.04) / 0.18);
          const ring = Math.exp(-tf / 0.55) * (0.55 + 0.45 * Math.sin(tf * TAU * 11.0)) * 0.2;
          f = d.flashK * (hit + ring);
        }
        aFlash.array[b] = f;
        aGlow.array[b * 3] = d.glow.r; aGlow.array[b * 3 + 1] = d.glow.g; aGlow.array[b * 3 + 2] = d.glow.b;
      }
      mesh.instanceMatrix.needsUpdate = true; aGlow.needsUpdate = true; aFlash.needsUpdate = true;
    },
    /** 第 b 颗铃舌的本地位置（落光的起点用） */
    tip(b, out = new THREE.Vector3()) { const d = B[b]; return out.set(0, -0.84 * d.h * d.scale, 0).add(d.p); },
    dispose() { group.remove(mesh); geo.dispose(); mat.dispose(); },
  };
  api.update(0);
  return api;
}

/**
 * 经线（有粗细的版本，给 C1 换进 stage 用）：罩脚粗、往上渐细，像一根弯出来的铜条。
 * curve = stage 里的 arcCurve（罩脚 → 罩顶）；返回 BufferGeometry（只有 position / normal / uv，和原来的 TubeGeometry 同一套属性）
 */
export function meridianGeometry(curve, { r0 = 0.058, r1 = 0.03, segs = 160, radial = 10 } = {}) {
  const geo = new THREE.TubeGeometry(curve, segs, 1, radial);
  const P = geo.attributes.position, N = geo.attributes.normal, uv = geo.attributes.uv;
  const c = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    const u = uv.getX(i);                                  // 0 罩脚 … 1 罩顶
    curve.getPointAt(u, c);
    n.fromBufferAttribute(N, i);
    const r = r0 + (r1 - r0) * Math.pow(u, 0.7);
    v.copy(c).addScaledVector(n, r);
    P.setXYZ(i, v.x, v.y, v.z);
  }
  P.needsUpdate = true;
  return geo;
}

/**
 * 过渡垫片（C1 正式接入前，F 线拍图 / G 线联调用；C1 接好后删掉这段调用即可）：
 * 不改 stage 源码，把 stage 的 8 颗平涂珠子藏起来，换成铜铃；颜色每帧从 stage 的实例色抄过来，过线时间从 stage.hit 抄。
 * 返回 beads（多一个 unadopt()）。
 */
export function adoptStage(stage, { metal = null, arcThick = true } = {}) {
  const old = stage.beads, grp = stage.group;
  if (!old || !grp) return null;
  grp.updateMatrixWorld(true);
  const pos = [], sizes = [];
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (let b = 0; b < BEAD_BANDS; b++) {
    old.getMatrixAt(b, m); m.decompose(p, q, s);
    sizes.push(0.09 + 0.012 * (BEAD_BANDS - 1 - b));
    pos.push(p.clone().setY(p.y + 0.05));               // 原来珠心在经线下 0.05；铃挂在经线上
  }
  const dir = new THREE.Vector3(pos[0].x, 0, pos[0].z).normalize();
  const beads = createBeads({ positions: pos, sizes, dir, metal });
  grp.add(beads.group);
  old.visible = false;
  // 经线换成有粗细的
  let oldArcGeo = null;
  if (arcThick && stage.arc) {
    const pts = [];
    oldArcGeo = stage.arc.geometry;
    // 从原几何里量出罩脚点和半径：经线是 r = RM·cos t、y = BASE_TOP + RM·sin t 的四分之一圆
    const bt = (() => { const a = pos[0], ra = Math.hypot(a.x, a.z), b = pos[1], rb = Math.hypot(b.x, b.z);
      // 两点在同一个圆 r² + (y − y0)² = R² 上：解 y0
      const y0 = ((ra * ra + a.y * a.y) - (rb * rb + b.y * b.y)) / (2 * (a.y - b.y)); return { y0, R: Math.hypot(ra, a.y - y0) }; })();
    for (let k = 0; k <= 64; k++) { const t = (k / 64) * Math.PI / 2; pts.push(new THREE.Vector3(dir.x * bt.R * Math.cos(t), bt.y0 + bt.R * Math.sin(t), dir.z * bt.R * Math.cos(t))); }
    const tube = meridianGeometry(new THREE.CatmullRomCurve3(pts));
    const foot = new THREE.CylinderGeometry(0.2, 0.26, 0.16, 24); foot.translate(dir.x * bt.R, bt.y0 + 0.08, dir.z * bt.R);
    stage.arc.geometry = mergeTwo(tube, foot);
  }
  const _c = new THREE.Color();
  const origHit = stage.hit, origUpdate = stage.update;
  stage.hit = (ev) => { origHit(ev); beads.flash(Math.max(0, Math.min(7, ev.band | 0)), 1, ev.when ?? null); };
  stage.update = (dt, audioNow, cam) => {
    origUpdate(dt, audioNow, cam);
    if (old.instanceColor) for (let b = 0; b < BEAD_BANDS; b++) { old.getColorAt(b, _c); beads.setColor(b, _c); }
    const e = new THREE.Euler().setFromRotationMatrix(grp.parent ? grp.parent.matrixWorld : grp.matrixWorld, 'YXZ');
    beads.update(dt, audioNow, e.y);
  };
  beads.unadopt = () => { stage.hit = origHit; stage.update = origUpdate; old.visible = true; grp.remove(beads.group); if (oldArcGeo) stage.arc.geometry = oldArcGeo; beads.dispose(); };
  return beads;
}

function mergeTwo(a, b) {
  const ga = a.index ? a.toNonIndexed() : a, gb = b.index ? b.toNonIndexed() : b;
  const out = new THREE.BufferGeometry();
  for (const n of ['position', 'normal', 'uv']) {
    const x = ga.attributes[n], y = gb.attributes[n];
    const arr = new Float32Array(x.array.length + y.array.length); arr.set(x.array, 0); arr.set(y.array, x.array.length);
    out.setAttribute(n, new THREE.BufferAttribute(arr, x.itemSize));
  }
  return out;
}
