// v2 stage：铜经线 + 8 颗音高珠 + 过线反馈（落光 / 亮池 / 立件小动作 / 粒子）+ 上弦与光流
// 规格：lab/review/round5-线与音/art.md 第 2–5 节；接口：docs/m1-brief.md「stage 接口」；说明见同目录 README.md
import * as THREE from 'three';
import { SHADE } from '../../../lab/shade.js';
import { buildKey } from '../../../lab/pedestal.js';
import { DOME, domeInset } from '../../../lab/dome.js';   // [globe·r12] 经线、铃铛沿真实罩形走
import { createBeads, meridianGeometry } from './beads.js';   // F 的铜铃（docs/m2-contract-changes/F.md §3）

// —— 常量 ——
export const BANDS = 8;
/** 音高带 b（0 最外/最低 … 7 最内/最高）的中心半径，与 m1-brief 的 band 公式一致 */
export const bandR = (b) => 6.6 - (b + 0.5) * (5.6 / BANDS);
export const GROUND_COL = { grass: '#bfe58a', snow: '#cfe4ff', water: '#7fe0ff', flower: '#ffb0d0', path: '#ffc98a', none: '#ffc874', ice: '#e4fdff' };   // ice（M2）：淡青白，和雪的蓝白、水的青分开
const GOLD = new THREE.Color('#ffc874');
const FLASH = new THREE.Color('#fff2d0');
const BEAM_COL = new THREE.Color('#ffd89a');      // 落光默认色；过线时按 tint 染 25%（contract CROSS_TINT）
const LIM = { beams: 2, pools: 3, particles: 96, perHit: 12 };
const T_BEAM = { fall: 0.1, hold: 0.15, fade: 0.45 };
const T_BEAD = { attack: 0.06, decay: 0.6 };
const T_POOL = { attack: 0.06, decay: 0.7 };
const FLOW_S = 0.4;              // 光从罩顶流到罩脚
const XFADE = 0.35;              // 珠子换色
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const env = (t, a, d) => (t < 0 ? 0 : t < a ? t / a : Math.exp(-(t - a) / (d * 0.4)));   // 冲击 a 秒、约 d 秒衰减完

/**
 * @param {object} o
 *   scene, camera, renderer
 *   rig            跟着「转动」的那组 Object3D（底座、罩子、钥匙所在组）；经线、珠子挂在它下面，本地位置固定
 *   keyAzimuth     钥匙在 rig 本地的方位角，dome.js 约定：方向 = (sin a, 0, cos a)。省略时从 rig 里 userData.key 的位置推出
 *   groundAtWorld  (x, z) -> { type, terrace }（岛坐标 = 世界坐标，岛本身不动）
 *   BASE_TOP, RD   底座顶面高度、玻璃罩半径（lab/terrain.js）
 */
export function createStage({ scene, camera, renderer, rig, keyAzimuth, groundAtWorld: groundAtWorld0, BASE_TOP = -0.38, RD = 7.8, DB = 1 }) {   // DB：罩高 / 罩半径（lab/dome.js 的 DOME.b；12-04 罩子加高对比，经线跟着罩形走）
  let groundAtWorld = groundAtWorld0;
  if (keyAzimuth == null) {
    let key = null; rig.traverse((o) => { if (!key && o.userData.key) key = o.userData.key; });
    keyAzimuth = key ? Math.atan2(key.position.x, key.position.z) : 1.09;
  }
  const A = keyAzimuth, RM = RD - 0.1;
  const dir = new THREE.Vector3(Math.sin(A), 0, Math.cos(A));
  const local = (r, y) => new THREE.Vector3(dir.x * r, y, dir.z * r);
  const group = new THREE.Group(); group.name = 'stage-meridian'; rig.add(group);
  const world = new THREE.Group(); world.name = 'stage-fx'; scene.add(world);

  // —— 经线 + 罩脚铜座：一个网格（黄铜，克隆底座的材质并保留「不吃点光」）——
  // [globe·r12] 经线 = 罩面往里收的一条弧（lab/dome.js domeInset），从罩脚到罩顶。水晶球赤道附近多收一点：铃挂在经线下面，
  //   球的下半截往里收，铃口（最大一颗半宽 ~0.3）不能碰玻璃；往上球面渐平，收回到 0.1
  const GLOBE = !!DOME.globe;
  const inset = GLOBE ? domeInset((t) => 0.1 + 0.34 * Math.pow(Math.max(0, Math.cos(t)), 6), 64) : null;
  const arcPts = [];
  if (GLOBE) for (const [r, y] of inset.pts) arcPts.push(local(r, BASE_TOP + y));
  else for (let k = 0; k <= 64; k++) { const t = (k / 64) * Math.PI / 2; arcPts.push(local(RM * Math.cos(t), BASE_TOP + DB * RM * Math.sin(t))); }
  const footR = GLOBE ? inset.pts[0][0] : RM;
  const arcCurve = new THREE.CatmullRomCurve3(arcPts);
  const tube = meridianGeometry(arcCurve, { r0: 0.046, r1: 0.024 });   // 有粗细的经线：罩脚粗、往上渐细（F）；[p17] 细两成，金线收一点
  const foot = new THREE.CylinderGeometry(0.2, 0.26, 0.16, 24); foot.translate(dir.x * footR, BASE_TOP + 0.08, dir.z * footR);
  const keyTmp = buildKey();
  const brass = keyTmp.children[0].material;
  keyTmp.traverse((o) => o.geometry?.dispose());
  const arcMat = brass.clone();
  arcMat.onBeforeCompile = brass.onBeforeCompile;          // clone 不带 onBeforeCompile（底座的「屏蔽点光」）
  arcMat.transparent = true;
  const arc = new THREE.Mesh(mergeTwo(tube, foot), arcMat);
  arc.renderOrder = 9;                                     // 玻璃罩是 10
  group.add(arc);

  // 经线光：叠加的稍粗管，uBase 常亮量、uFlow 流动光头位置（沿管 0 = 罩脚 … 1 = 罩顶，<0 关）
  const glowU = { uC: { value: GOLD.clone() }, uBase: { value: 0 }, uFlow: { value: -1 }, uFade: { value: 1 } };
  const arcGlow = new THREE.Mesh(new THREE.TubeGeometry(arcCurve, 160, 0.048, 8), new THREE.ShaderMaterial({   // [p17] 跟经线一起细一点（0.055 → 0.048）
    uniforms: glowU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: 'varying float vU; void main(){ vU = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `uniform vec3 uC; uniform float uBase, uFlow, uFade; varying float vU;
      void main(){
        float k = uBase;
        if (uFlow > -0.5) {
          float d = (vU - uFlow) / 0.045;
          k += 2.4 * exp(-d * d);                                         // 光头（进泛光；[p17] 3.2 → 2.4）
          float tr = vU - uFlow;                                          // 光头上方（来路）一段拖尾
          if (tr > 0.0) k += 0.6 * exp(-tr / 0.12);
        }
        k *= uFade;
        gl_FragColor = vec4(uC * k, 1.0);
      }`,
  }));
  arcGlow.renderOrder = 9; arcGlow.visible = false;
  group.add(arcGlow);

  // —— 8 颗珠（一次绘制）——
  // [p17] 铃排做成一套乐器（R2 工匠：「九只铃一样大，音高不同大小就该不同」）：低音在下、大，高音在上、小，
  //   按等比渐变（相邻一颗 ×0.905，最小 = 最大的一半：原来等差 0.09 → 0.174，透视下几乎看不出；再陡（×0.86）顶上几颗远看只剩一个点）。
  //   间距跟着铃的大小走（大铃之间空得多），像一排编钟由大到小收向罩顶钮。位置只是外观：flow / 击中仍按序号对应，数量不变
  const BELL_S = Array.from({ length: BANDS }, (_, b) => 0.19 * Math.pow(0.905, b));
  const BELL_F = (() => { const c = [0]; for (let b = 1; b < BANDS; b++) c.push(c[b - 1] + BELL_S[b - 1] + BELL_S[b]); return c.map((x) => 0.29 + 0.64 * x / c[BANDS - 1]); })();
  const B = [];
  for (let b = 0; b < BANDS; b++) {
    const r = bandR(b);
    // [globe·r12] 水晶球：8 颗铃沿经线排开（f = 沿经线 0 罩脚 … 1 罩顶；外圈低音在下），从赤道略上到近顶，照参考那样挂满右半边
    const f = GLOBE ? BELL_F[b] : Math.acos(Math.min(1, r / RM)) / (Math.PI / 2);
    const hp = GLOBE ? inset.at(f) : null;
    B.push({
      r, f, size: GLOBE ? BELL_S[b] : 0.09 + 0.012 * (BANDS - 1 - b),   // 外圈（低音）大
      pos: GLOBE ? local(hp[0], BASE_TOP + hp[1] - 0.05) : local(r, BASE_TOP + DB * Math.sqrt(RM * RM - r * r) - 0.05),
      col: GOLD.clone().multiplyScalar(0.55), target: new THREE.Color(), ground: 'none',
      wound: false, woundAt: -9, hitAt: -9, swellAt: -9,
    });
  }
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _c = new THREE.Color();
  // —— 8 颗铜铃（F 的 createBeads，一次绘制）：挂点 = 原珠位往上 0.05（挂在经线上）——
  const bells = createBeads({ positions: B.map((d) => d.pos.clone().add(new THREE.Vector3(0, 0.05, 0))), sizes: B.map((d) => d.size), dir, RM, BASE_TOP });
  group.add(bells.group);
  const beads = bells.mesh;                                // 旧名保留（stats / 调试用）
  const beadWorld = (b, out = new THREE.Vector3()) => out.copy(B[b].pos).applyMatrix4(group.matrixWorld);
  const bellTipWorld = (b, out = new THREE.Vector3()) => bells.tip(b, out).applyMatrix4(group.matrixWorld);

  // —— 落光（2 束）——
  const beamGeo = new THREE.CylinderGeometry(0.03, 0.7, 1, 24, 1, true); beamGeo.translate(0, 0.5, 0);
  const beams = [0, 1].map(() => {
    const U = { uC: { value: new THREE.Color('#ffd89a') }, uA: { value: 0 }, uReveal: { value: 0 } };
    const m = new THREE.Mesh(beamGeo, new THREE.ShaderMaterial({
      uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: 'varying float vY; varying float vF; void main(){ vY = uv.y; vec3 n = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vF = abs(dot(n, normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
      // 注意：ANGLE/D3D 上 pow(0, 非整数) 会出 NaN，经泛光放大成黑块，所以用 vF*vF
      fragmentShader: 'uniform vec3 uC; uniform float uA, uReveal; varying float vY; varying float vF; void main(){ if (vY < 1.0 - uReveal) discard; float a = uA * 0.55 * vF * vF * smoothstep(0.0, 0.15, vY) * mix(1.0, 0.35, vY); gl_FragColor = vec4(uC * a, a); }',
    }));
    m.visible = false; m.renderOrder = 9; m.frustumCulled = false;
    world.add(m);
    return { m, U, ev: null };
  });

  // —— 粒子（一次绘制，池化）——
  const P = LIM.particles;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(P * 3), pCol = new Float32Array(P * 3), pSize = new Float32Array(P), pA = new Float32Array(P);
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('aCol', new THREE.BufferAttribute(pCol, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('aA', new THREE.BufferAttribute(pA, 1).setUsage(THREE.DynamicDrawUsage));
  const pU = { uScale: { value: 600 } };
  const points = new THREE.Points(pGeo, new THREE.ShaderMaterial({
    uniforms: pU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: 'attribute vec3 aCol; attribute float aSize, aA; uniform float uScale; varying vec3 vC; varying float vA; void main(){ vC = aCol; vA = aA; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aA > 0.0 ? uScale * aSize / -mv.z : 0.0; }',
    fragmentShader: 'varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA; gl_FragColor = vec4(vC * a, a); }',
  }));
  points.frustumCulled = false; points.renderOrder = 8; points.visible = false;
  world.add(points);
  const parts = Array.from({ length: P }, () => ({ life: 0, age: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), g: 0, drag: 0, c: new THREE.Color(), s: 0.05, a0: 1 }));
  let pCursor = 0;
  function emit(n, fn) {
    for (let i = 0; i < n; i++) {
      const q = parts[pCursor]; pCursor = (pCursor + 1) % P;
      q.age = 0; fn(q, i);
    }
  }

  // —— 亮池（uShadeHits 3 槽）——
  const H = SHADE.uniforms.uShadeHits.value;
  const pools = [0, 1, 2].map(() => ({ at: -9, obj: null, p: new THREE.Vector3() }));
  let poolCursor = 0;

  // —— 状态 ——
  let state = 'idle', clock = 0, audioClock = 0, previewBand = null, previewAt = 0;
  let flowAt = -9, flowDone = true, sampleT = 0, wound = 0;
  const queue = [];                    // 待到点的 { type:'hit'|'seg'|'flash', ... }
  let tintOf = null;                   // (ev) → { color, k } | '#rrggbb' | null（fx 装上：按立件状态取过线色）
  const actions = new Map();           // obj → 动作

  // —— 立件小动作：只动立件的子节点（立件根节点的位置/缩放归主程序管）——
  function startAction(obj, kind) {
    const prev = actions.get(obj);
    const base = prev ? prev.base : obj.children.map((o) => ({ o, p: o.position.clone(), r: o.rotation.clone(), s: o.scale.clone(), op: o.material?.opacity }));
    actions.set(obj, { kind: ACTIONS[kind] ? kind : 'generic', t: 0, base, seed: Math.random() * 6.28 });
  }
  function endAction(obj, a) {
    for (const b of a.base) { b.o.position.copy(b.p); b.o.rotation.copy(b.r); b.o.scale.copy(b.s); if (b.op != null) b.o.material.opacity = b.op; }
    actions.delete(obj);
  }
  const ACTIONS = {
    // 小松：整棵一抖（以树根为轴的阻尼摆），枝头抖落雪粉
    tree: { dur: 0.9, step(a, t) { const k = 0.06 * Math.sin(t * 2 * Math.PI * 5.5) * Math.exp(-t * 4.5); for (const b of a.base) { b.o.rotation.set(b.r.x + k * Math.cos(a.seed), b.r.y, b.r.z + k * Math.sin(a.seed)); } } },
    // 苔石：大石原地一顿（下沉 0.04 回弹），两块小石先后轻跳
    stone: { dur: 0.6, step(a, t) {
      a.base.forEach((b, i) => {
        if (i === 0) b.o.position.y = b.p.y - 0.04 * Math.sin(Math.min(1, t / 0.25) * Math.PI) * (t < 0.25 ? 1 : 0);
        else { const t2 = t - 0.06 * i; b.o.position.y = b.p.y + (t2 > 0 && t2 < 0.28 ? 0.06 * Math.sin(t2 / 0.28 * Math.PI) : 0); }
      });
    } },
    // 小灯：光晕一跳（×1.6、放大 1.25），灯身微摆
    lamp: { dur: 0.6, step(a, t) {
      const f = env(t, 0.05, 0.35);
      for (const b of a.base) {
        if (b.o.isSprite) { b.o.material.opacity = b.op * (1 + 0.6 * f); b.o.scale.copy(b.s).multiplyScalar(1 + 0.25 * f); }
        else b.o.rotation.set(b.r.x + 0.025 * Math.sin(t * 14) * Math.exp(-t * 6), b.r.y, b.r.z);
      }
    } },
    // 雪人：原地一蹦（0.12），落地压扁再回弹，身子扭一下
    snowman: { dur: 0.65, step(a, t) {
      const b = a.base[0]; if (!b) return;
      const up = t < 0.32 ? Math.sin(t / 0.32 * Math.PI) : 0;
      const sq = t >= 0.32 && t < 0.6 ? Math.sin((t - 0.32) / 0.28 * Math.PI) : 0;
      b.o.position.y = b.p.y + 0.12 * up * b.s.y;
      b.o.scale.set(b.s.x * (1 + 0.05 * sq - 0.03 * up), b.s.y * (1 - 0.09 * sq + 0.05 * up), b.s.z * (1 + 0.05 * sq - 0.03 * up));
      b.o.rotation.y = b.r.y + 0.18 * Math.sin(Math.min(1, t / 0.6) * Math.PI * 2) * (1 - t / 0.65);
    } },
    // 找不到子件时：整体弹一下
    generic: { dur: 0.45, step(a, t) { const k = 1 + 0.08 * Math.sin(Math.min(1, t / 0.45) * Math.PI); for (const b of a.base) b.o.scale.copy(b.s).multiplyScalar(k); } },
  };
  const _w = new THREE.Vector3();
  const BURST = {
    tree: (obj, s) => { const h = (obj.userData.height || 6) * s; emit(10, (q) => { const a = Math.random() * 6.28, r = Math.random() * 1.1 * s; q.p.set(_w.x + Math.cos(a) * r, _w.y + h * (0.45 + Math.random() * 0.45), _w.z + Math.sin(a) * r); q.v.set(Math.cos(a) * 0.3, 0.2, Math.sin(a) * 0.3); q.g = -1.2; q.drag = 1.5; q.life = 1.0 + Math.random() * 0.3; q.c.set('#eef4ff').multiplyScalar(0.8); q.s = 0.07; q.a0 = 0.9; }); },
    stone: (obj, s) => emit(10, (q, i) => { const a = (i / 10) * 6.28; q.p.set(_w.x + Math.cos(a) * 0.35 * s, _w.y + 0.05, _w.z + Math.sin(a) * 0.35 * s); q.v.set(Math.cos(a) * 1.1, 0.15, Math.sin(a) * 1.1); q.g = -0.3; q.drag = 4; q.life = 0.6; q.c.set('#d9c9a8').multiplyScalar(0.45); q.s = 0.09; q.a0 = 0.8; }),
    lamp: (obj, s) => { const y = (obj.userData.lightY || 1.8) * s; emit(8, (q) => { const a = Math.random() * 6.28; q.p.set(_w.x + Math.cos(a) * 0.2, _w.y + y, _w.z + Math.sin(a) * 0.2); q.v.set(Math.cos(a) * 0.35, 0.5 + Math.random() * 0.4, Math.sin(a) * 0.35); q.g = 0; q.drag = 1.2; q.life = 1.1; q.c.set('#ffc27a').multiplyScalar(1.6); q.s = 0.05; q.a0 = 1; }); },
    snowman: (obj, s) => emit(6, (q) => { const a = Math.random() * 6.28; q.p.set(_w.x + Math.cos(a) * 0.2 * s, _w.y + 1.62 * s, _w.z + Math.sin(a) * 0.2 * s); q.v.set(Math.cos(a) * 0.5, 0.6, Math.sin(a) * 0.5); q.g = -2.4; q.drag = 0.8; q.life = 0.8; q.c.set('#f2f6ff').multiplyScalar(0.8); q.s = 0.06; q.a0 = 0.9; }),
  };

  // —— 到点触发 ——
  function fireHits(evs) {
    // 同一帧到点的多件：落光给离镜头最近的两件（小灯本身是光源，不落光）
    const cam = camera.position;
    evs.sort((a, b) => a.obj.getWorldPosition(_w).distanceToSquared(cam) - b.obj.getWorldPosition(new THREE.Vector3()).distanceToSquared(cam));
    let beamsGiven = 0;
    for (const ev of evs) {
      const { obj, kind } = ev;
      const band = Math.max(0, Math.min(BANDS - 1, ev.band | 0));
      B[band].hitAt = ev.when;
      bells.flash(band, 1);                                // 铃：闪 + 摆（到点时调，不放大）
      obj.getWorldPosition(_w);
      const s = obj.scale.x || 1;
      // 亮池
      if (kind !== 'lamp') {
        const pl = pools[poolCursor]; poolCursor = (poolCursor + 1) % LIM.pools;
        pl.at = ev.when; pl.local = false; pl.obj = obj; pl.p.set(_w.x, _w.y + 0.5, _w.z);
      }
      // 落光
      if (kind !== 'lamp' && beamsGiven < LIM.beams) {
        let bm = beams.find((x) => !x.ev) || beams.reduce((o, x) => (x.ev.when < o.ev.when ? x : o));
        bm.ev = { ...ev, band }; beamsGiven++;
        const tn = ev.tint ?? (tintOf ? tintOf(ev) : null);
        bm.U.uC.value.copy(BEAM_COL);
        if (tn) { const c = typeof tn === 'object' && tn.color != null ? tn.color : tn; _c.set(c); bm.U.uC.value.lerp(_c, typeof tn === 'object' && tn.k != null ? tn.k : 0.25); }
      }
      startAction(obj, kind);
      (BURST[kind] || (() => {}))(obj, s);
    }
  }

  // —— 同拍闪（C1）：只做小动作 + 一小撮光点，不闪珠子、不落光、不占亮池 ——
  const _fc = new THREE.Color();
  function fireFlash(ev) {
    const { obj, kind } = ev;
    obj.getWorldPosition(_w);
    const s = obj.scale.x || 1;
    startAction(obj, kind);
    if (ev.pulse) {                                         // 首演起点：脚下亮池一跳（借过线的亮池槽，不加光）
      const pl = pools[poolCursor]; poolCursor = (poolCursor + 1) % LIM.pools;
      pl.at = clock; pl.local = true; pl.obj = obj; pl.p.set(_w.x, _w.y + 0.5, _w.z);   // 按 stage 自己的时钟走（音频没解锁也亮）
    }
    if (kind === 'lamp') { BURST.lamp(obj, s); if (!ev.pulse) return; }
    const h = (obj.userData.height || 1.2) * s, n = ev.pulse ? 14 : 10;
    _fc.set(ev.color || '#fff2d0');
    emit(n, (q, i) => { const a = ev.pulse ? (i / n) * 6.28 : Math.random() * 6.28, r = 0.25 * s; q.p.set(_w.x + Math.cos(a) * r, _w.y + (ev.pulse ? 0.12 : h * (0.3 + 0.5 * Math.random())), _w.z + Math.sin(a) * r); q.v.set(Math.cos(a) * (ev.pulse ? 0.9 : 0.3), ev.pulse ? 0.12 : 0.28, Math.sin(a) * (ev.pulse ? 0.9 : 0.3)); q.g = 0; q.drag = 2.2; q.life = ev.pulse ? 0.7 : 0.65; q.c.copy(_fc).multiplyScalar(1.6); q.s = 0.06; q.a0 = 1; });
  }

  // —— 接口 ——
  const api = {
    group, world, beads, arc, bells,
    windTick(i, n = BANDS) {
      const k = Math.max(1, Math.min(BANDS, Math.ceil(((i + 1) / Math.max(1, n)) * BANDS)));
      for (let b = 0; b < k; b++) if (!B[b].wound) { B[b].wound = true; B[b].woundAt = clock; }
      wound = k;
    },
    windDone() {
      for (const b of B) if (!b.wound) { b.wound = true; b.woundAt = clock; }
      flowAt = clock; flowDone = false;
    },
    setState(s) {
      if (s === state) return;
      if (s === 'idle') { for (const b of B) b.wound = false; wound = 0; }
      state = s;
    },
    /** ev = { obj, kind, band, when, tint? }；tint = 状态色（'#rrggbb' 或 { color, k }），落光按它染 k（默认 25%）。不传时问 setTintResolver 装的函数 */
    hit(ev) { queue.push({ type: 'hit', ...ev, when: ev.when ?? audioClock }); },
    /** 同拍闪（C1）：{ obj, kind, when?, color?, pulse? }。立件小动作 + 光点，不闪铃、不落光；pulse = 首演起点：脚下亮池一跳 + 一圈光点 */
    flash(ev) { queue.push({ type: 'flash', ...ev, when: ev.when ?? audioClock }); },
    /** 发条走完最后一拍（music 的 end 事件）：8 颗铃从下往上 60 ms 一颗齐亮，再退回铜色 */
    chord(when) { bells.chord(when); },
    /** fx 装：过线时按立件取状态色（返回 null = 不染） */
    setTintResolver(fn) { tintOf = fn || null; },
    /** 换珠子（铃舌）脚下的地面采样：(x, z) → { type }。fx 装上求值结果的有效地面（含 'ice'，融水报 'water'） */
    setGroundSampler(fn) { if (fn) { groundAtWorld = fn; sampleT = 0; } },
    /** 共用粒子池（叠加发光）：emit(n, (q, i) => { q.p, q.v, q.g, q.drag, q.life, q.c, q.s, q.a0 }) */
    emit(n, fn) { emit(n, fn); },
    segment(ev = {}) { queue.push({ type: 'seg', ...ev, when: ev.when ?? audioClock }); },
    preview(band) { const nb = band == null ? null : Math.max(0, Math.min(BANDS - 1, band | 0)); if (nb !== previewBand) previewAt = clock; previewBand = nb; },
    get state() { return state; },
    update(dt, audioNow, cam = camera) {
      clock += dt;
      audioClock = audioNow ?? clock;
      group.updateMatrixWorld(true);

      // 事件到点
      if (queue.length) {
        const due = [];
        for (let i = queue.length - 1; i >= 0; i--) if (queue[i].when <= audioClock) due.push(queue.splice(i, 1)[0]);
        const hits = due.filter((e) => e.type === 'hit' && e.obj);
        if (hits.length) fireHits(hits);
        for (const e of due) if (e.type === 'seg') { for (const b of B) b.swellAt = e.when; sampleT = 0; }
        for (const e of due) if (e.type === 'flash' && e.obj && e.obj.parent) fireFlash(e);
      }

      // 珠子脚下的地面（10 Hz）
      sampleT -= dt;
      if (sampleT <= 0 && groundAtWorld) {
        sampleT = 0.1;
        for (let b = 0; b < BANDS; b++) {
          const w = beadWorld(b, _w);
          const rr = Math.hypot(w.x, w.z) || 1, k = B[b].r / rr;      // 珠子在经线上，正下方 = 同方向、半径 r
          B[b].ground = groundAtWorld(w.x * k, w.z * k)?.type || 'none';
        }
      }

      // 光流
      let flow = -1;
      if (!flowDone) {
        const t = (clock - flowAt) / FLOW_S;
        if (t >= 1) {
          flowDone = true;
          const f = local(footR, BASE_TOP + 0.12).applyMatrix4(group.matrixWorld);   // 罩脚一闪
          emit(10, (q, i) => { const a = (i / 10) * 6.28; q.p.copy(f); q.v.set(Math.cos(a) * 0.9, 0.3 + Math.random() * 0.3, Math.sin(a) * 0.9); q.g = -0.6; q.drag = 3; q.life = 0.55; q.c.set('#ffe2a8').multiplyScalar(1.5); q.s = 0.06; q.a0 = 1; });
        } else flow = 1 - t;
      }

      // 珠子颜色与大小
      const playing = state === 'playing' || state === 'editing';
      for (let b = 0; b < BANDS; b++) {
        const d = B[b];
        // 目标色：停止=铜，上弦后=暖金（光流经过之前），播放=脚下地面色（编辑时暗一半）
        const flowPassed = flowDone || (flow >= 0 && flow < d.f);   // [globe·r12] 光头（沿经线的弧长比例）过了这颗铃
        if (playing && flowPassed) d.target.set(GROUND_COL[d.ground] || GROUND_COL.none).multiplyScalar(d.ground === 'none' ? 0.7 : 1.0);
        else if (d.wound) d.target.copy(GOLD).multiplyScalar(1.1);
        else d.target.copy(GOLD).multiplyScalar(0.55);
        if (state === 'editing') d.target.multiplyScalar(0.5);
        d.col.lerp(d.target, 1 - Math.exp(-dt / (XFADE / 3)));
        _c.copy(d.col);
        let sc = 1;
        // 上弦那一下：冒一点
        const wt = clock - d.woundAt; if (wt >= 0 && wt < 0.35) { const k = Math.sin(wt / 0.35 * Math.PI); _c.lerp(FLASH, 0.5 * k).multiplyScalar(1 + 0.8 * k); sc += 0.35 * k; }
        // 换段：亮度鼓一下 +30%
        const st = audioClock - d.swellAt; if (playing && st >= 0 && st < 0.5) _c.multiplyScalar(1 + 0.3 * Math.sin(st / 0.5 * Math.PI));
        // 预亮
        if (previewBand === b) { const k = 0.75 + 0.25 * Math.sin((clock - previewAt) * Math.PI * 4); _c.lerp(FLASH, 0.4).multiplyScalar(1 + 0.6 * k); sc += 0.3; }
        // 击中
        const h = env(audioClock - d.hitAt, T_BEAD.attack, T_BEAD.decay);
        if (h > 0.001) _c.lerp(FLASH, h).multiplyScalar(1 + 1.4 * h);   // [p17] 泛光收一点（2.0 → 1.4）   // 击中不再放大（铃靠摆和闪，放大会穿模）
        bells.setColor(b, _c);
        bells.setScale(b, Math.min(1.15, 1 + (sc - 1) * 0.3));          // 上弦、预亮只微微鼓一下
      }
      bells.update(dt, audioClock, rig.rotation.y);

      // 经线光与淡出（正对经线时经线淡到 0.25，珠子不淡）
      const md = _w.copy(dir).transformDirection(group.matrixWorld); md.y = 0; md.normalize();
      const cx = cam.position.x, cz = cam.position.z, cl = Math.hypot(cx, cz) || 1;
      const face = smooth(0.75, 0.95, (cx * md.x + cz * md.z) / cl);
      arcMat.opacity = 1 - 0.75 * face;
      glowU.uFade.value = 1 - 0.75 * face;
      glowU.uBase.value = playing ? (state === 'editing' ? 0.15 : 0.3) : (wound ? 0.22 : 0);   // [p17] 经线常亮收四成（第八轮美术：金线偏多偏亮）
      glowU.uFlow.value = flow;
      arcGlow.visible = glowU.uBase.value > 0 || flow >= 0;

      // 落光
      for (const bm of beams) {
        const ev = bm.ev;
        if (!ev) { bm.m.visible = false; continue; }
        const t = audioClock - ev.when;
        const total = T_BEAM.fall + T_BEAM.hold + T_BEAM.fade;
        if (t > total || !ev.obj.parent) { bm.ev = null; bm.m.visible = false; continue; }
        const top = bellTipWorld(ev.band, new THREE.Vector3());
        const bot = ev.obj.getWorldPosition(new THREE.Vector3());
        const v = top.clone().sub(bot), len = v.length();
        bm.m.position.copy(bot);
        bm.m.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, v.divideScalar(len || 1));
        bm.m.scale.set(1, len, 1);
        bm.U.uReveal.value = Math.min(1, Math.max(0, t / T_BEAM.fall));
        bm.U.uA.value = t < 0 ? 0 : t < T_BEAM.fall + T_BEAM.hold ? 1 : Math.max(0, 1 - (t - T_BEAM.fall - T_BEAM.hold) / T_BEAM.fade);
        bm.m.visible = t >= 0;
      }

      // 亮池
      for (let k = 0; k < LIM.pools; k++) {
        const pl = pools[k];
        const e = pl.obj ? env((pl.local ? clock : audioClock) - pl.at, T_POOL.attack, T_POOL.decay) : 0;
        if (e < 0.003) { H[k].set(0, -10, 0, 0); pl.obj = null; continue; }
        if (pl.obj.parent) { pl.obj.getWorldPosition(pl.p); pl.p.y += 0.5; }
        H[k].set(pl.p.x, pl.p.y, pl.p.z, e);
      }

      // 立件小动作
      for (const [obj, a] of actions) {
        a.t += dt;
        const A2 = ACTIONS[a.kind];
        if (a.t >= A2.dur || !obj.parent) endAction(obj, a); else A2.step(a, a.t);
      }

      // 粒子
      let alive = 0;
      for (let i = 0; i < P; i++) {
        const q = parts[i];
        if (q.age >= q.life) { pA[i] = 0; continue; }
        q.age += dt; alive++;
        q.v.y += q.g * dt; q.v.multiplyScalar(Math.exp(-q.drag * dt)); q.p.addScaledVector(q.v, dt);
        const f = q.age / q.life;
        pPos[i * 3] = q.p.x; pPos[i * 3 + 1] = q.p.y; pPos[i * 3 + 2] = q.p.z;
        pCol[i * 3] = q.c.r; pCol[i * 3 + 1] = q.c.g; pCol[i * 3 + 2] = q.c.b;
        pSize[i] = q.s; pA[i] = q.a0 * Math.min(1, f * 8) * (1 - f) * (1 - f);
      }
      points.visible = alive > 0;
      if (alive) {
        for (const n of ['position', 'aCol', 'aSize', 'aA']) pGeo.attributes[n].needsUpdate = true;
        pU.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad((cam.fov ?? 26) / 2)));   // 与 lab 飞雪同口径
      }
    },
    /** 当前活动量（调试/自测） */
    stats() { return { beams: beams.filter((b) => b.ev).length, pools: pools.filter((p) => p.obj).length, particles: parts.filter((q) => q.age < q.life).length, actions: actions.size, queue: queue.length }; },
    dispose() {
      rig.remove(group); scene.remove(world);
      for (const o of [arc, arcGlow, points, ...beams.map((b) => b.m)]) { o.geometry?.dispose(); o.material?.dispose(); }
      bells.dispose();
      for (const v of H) v.set(0, -10, 0, 0);
    },
  };
  return api;
}

/** 合并两份几何（只要 position / normal / uv，供经线管 + 铜座合成一次绘制） */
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
