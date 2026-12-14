// D2 立件验收页（第六轮 M2）：铃兰、小住客、小松、雪人的各状态特写 + 合景 + 首帧卡顿 / 程序数 / 绘制调用实测
//   与 closeup.html 同一套着色（shade.js 色阶 + 月光阴影 + 灯池 + 泛光）。window.__d2 = { show, scene, grab, perf, stall, ... }
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SHADE, applyRamp, ROW } from '../shade.js';
import { makeGlowTexture, makeBackground } from '../textures.js';
import { makeLamp, makeSnowman, makeTree, makeMossStone } from '../props.js';
import { buildLily } from './lily.js';
import { buildGuest } from './guest.js';

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
scene.background = makeBackground();
const camera = new THREE.PerspectiveCamera(26, innerWidth / innerHeight, 0.1, 100);
const moon = new THREE.DirectionalLight('#c3d0f5', 2.4);
moon.position.set(-9, 15, 6);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 2, far: 40 });
moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.02; moon.shadow.radius = 3;
scene.add(moon, moon.target);
SHADE.setMoon(moon);
const ground = new THREE.Mesh(new THREE.CircleGeometry(16, 96).rotateX(-Math.PI / 2), applyRamp(new THREE.MeshLambertMaterial({ color: 0xffffff }), ROW.SNOW, { veg: 0, lumK: 0, ofs: -0.1 }));
ground.receiveShadow = true;
scene.add(ground);

const glowTex = makeGlowTexture();
const leafTex = await new THREE.TextureLoader().loadAsync('../tex/leaf_pine_1k.png');
leafTex.colorSpace = THREE.SRGBColorSpace; leafTex.anisotropy = 4;

// v2 的小松：缩 0.8、雪顶（F 给最终数；这里先用 0.75 出图）、灯串由 builder 画
export const TREE_OPTS = { scale: 0.8, snowTop: 0.75, ownBulbs: true };
const MAKERS = {
  tree: () => makeTree(leafTex, 3, { ...TREE_OPTS }),
  lily: () => buildLily({ seed: 1 }),
  guest: () => buildGuest({ seed: 1 }),
  snowman: () => makeSnowman(),
  lamp: () => makeLamp(glowTex),
  stone: () => makeMossStone(5),
};
const FRAME = { tree: [5.0, 4.6], lily: [0.95, 0.8], guest: [1.25, 1.2], snowman: [1.75, 1.3], lamp: [2.5, 1] };

const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.55, 1.02));
composer.addPass(new OutputPass());

const stage = new THREE.Group();
scene.add(stage);
const ELEV = THREE.MathUtils.degToRad(19);
function clearStage() {
  for (const o of [...stage.children]) stage.remove(o);
  SHADE.uniforms.uShadeLamps.value.forEach((q) => q.set(0, -10, 0, 0));
}
function frame(cx, cy, cz, h, w, az = 0.35, k = 1.18) {
  const hh = Math.max(h, (w / camera.aspect) * 1.1) * k;
  const dist = hh / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.set(cx + Math.sin(az) * Math.cos(ELEV) * dist, cy + Math.sin(ELEV) * dist, cz + Math.cos(az) * Math.cos(ELEV) * dist);
  camera.lookAt(cx, cy, cz);
  camera.updateMatrixWorld();
}
function lampPool(k, x, z, w = 1) { SHADE.uniforms.uShadeLamps.value[k].set(x, 0, z, w); }

/**
 * 单件特写：kind、状态、yaw；opts.lamp = [x, z] 在旁边放一盏灯（灯池开），opts.look = 'lamp' 让雪人 / 小住客看它
 * opts.cross = u：停在过线小动作的 u 处
 */
function show(kind, state = {}, opts = {}) {
  clearStage();
  const g = MAKERS[kind]();
  g.rotation.y = opts.yaw ?? 0;
  stage.add(g);
  let lamp = null;
  if (opts.lamp) {
    lamp = MAKERS.lamp();
    lamp.position.set(opts.lamp[0], 0, opts.lamp[1]);
    stage.add(lamp);
    lampPool(0, opts.lamp[0], opts.lamp[1], 1);
  }
  scene.updateMatrixWorld(true);
  g.userData.applyState?.(state);
  if (opts.look === 'lamp' && lamp) g.userData.lookAt(new THREE.Vector3(opts.lamp[0], lamp.userData.lightY, opts.lamp[1]));
  if (opts.lookAt) g.userData.lookAt(new THREE.Vector3(...opts.lookAt));
  if (opts.cross != null) g.userData.actions.cross(opts.cross);
  const [h, w] = FRAME[kind];
  const gs = state.grow ? 1 + 0.25 * state.grow : 1;
  if (opts.frame) frame(...opts.frame);
  else frame(lamp ? opts.lamp[0] * 0.5 : 0, h * gs * 0.5, lamp ? opts.lamp[1] * 0.5 : 0, h * gs, (lamp ? w + Math.abs(opts.lamp[0]) * 1.2 : w) * gs, opts.az ?? 0.35, opts.k ?? 1.18);
  window.__cur = g;
  return g;
}

/** 合景：一盏灯 + 长大并点亮的小松（暖）+ 点亮的铃兰（冷、星星色）+ 炉边雪人 + 坐起来看灯的小狐狸 + 挂霜铃兰 + 苔石 */
function all(variant = 0) {
  clearStage();
  const add = (kind, x, z, yaw, st = {}) => { const g = MAKERS[kind](); g.position.set(x, 0, z); g.rotation.y = yaw; stage.add(g); scene.updateMatrixWorld(true); g.userData.applyState?.(st); return g; };
  const lamp = add('lamp', 0.3, 0.6, 0.3);
  lampPool(0, 0.3, 0.6, 1);
  const L = new THREE.Vector3(0.3, lamp.userData.lightY, 0.6);
  add('tree', -2.6, -2.2, 0.4, { grow: 1, lit: 1, tone: 0, litProg: 1, litMode: 0 });
  const sm = add('snowman', 1.55, 0.2, -0.5, { hearth: 1 });
  sm.userData.lookAt(L);
  const fox = add('guest', -0.6, 1.6, 0.9, { pose: 1, ear: 1 });
  fox.userData.lookAt(L);
  add('lily', -1.75, 0.75, 0.6, { lit: 1, tone: 1, litProg: 1 });
  add('lily', 2.5, 1.6, -0.6, { frost: 1, grow: 1 });
  add('stone', 1.0, 2.2, 0.0);
  add('guest', 3.2, -1.2, -0.4, {}).visible = variant === 1;
  frame(0.0, 1.9, 0.0, 5.6, 8.6, 0.3, 1.0);
}

/** 本页一帧的绘制调用 / 三角面（不含后期） */
function count() {
  renderer.info.autoReset = false; renderer.info.reset();
  renderer.setRenderTarget(rt); renderer.render(scene, camera); renderer.setRenderTarget(null);
  renderer.info.autoReset = true;
  return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
}
/** 每种立件 × 状态：绘制调用（含阴影）、三角面（含阴影）、网格面数 */
function perf() {
  clearStage();
  frame(0, 2.5, 0, 6, 6);
  const base = count();
  const out = {};
  const cases = {
    tree: [{}, { grow: 1 }, { lit: 1 }, { grow: 1, lit: 1, frost: 1 }],
    lily: [{}, { grow: 1 }, { lit: 1 }],
    guest: [{}, { pose: 1 }],
    snowman: [{}, { hearth: 1 }],
  };
  for (const [k, list] of Object.entries(cases)) {
    out[k] = [];
    for (const st of list) {
      clearStage();
      const g = MAKERS[k]();
      stage.add(g); scene.updateMatrixWorld(true);
      g.userData.applyState?.(st);
      const [h, w] = FRAME[k];
      frame(0, h * 0.6, 0, h * 1.4, w * 1.6);
      const r = count();
      let meshTris = 0, meshes = 0;
      g.traverseVisible((o) => { if (o.isMesh) { meshes++; const gg = o.geometry; meshTris += (gg.index ? gg.index.count : gg.attributes.position.count) / 3; } });
      out[k].push({ state: st, callsInclShadow: r.calls - base.calls, trisInclShadow: r.tris - base.tris, meshes, meshTris });
    }
  }
  clearStage();
  return out;
}

const gl = renderer.getContext();
const px = new Uint8Array(4);
/** 真画一帧（后期全链）并等 GPU 做完：返回毫秒 */
function timedFrame() {
  const t0 = performance.now();
  composer.render(0.016);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return performance.now() - t0;
}
/** 照 src/v2/main.js 的 precompile：每种各造一件挂在 y = −60，对着后期 rt compileAsync，再真画一遍 */
async function precompile() {
  const warm = new THREE.Group();
  for (const make of Object.values(MAKERS)) { const g = make(); g.position.set(0, -60, 0); warm.add(g); }
  warm.traverse((o) => { o.frustumCulled = false; });
  scene.add(warm);
  const t0 = performance.now();
  renderer.setRenderTarget(rt);
  try { await renderer.compileAsync(scene, camera); } catch (e) { renderer.compile(scene, camera); }
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  scene.remove(warm);
  return Math.round(performance.now() - t0);
}
const programs = () => renderer.info.programs.length;
/**
 * 首帧卡顿实测：pre = 是否先预编译（main.js 的做法）。
 * 每种：加 1 件 → 首帧毫秒、程序数前后；加 N 件；然后逐个状态改一遍 → 每次改完的下一帧毫秒、程序数前后（必须 0 新增）
 */
async function stall({ pre = true, n = 12 } = {}) {
  clearStage();
  frame(0, 1.5, 0, 6, 8);
  const out = { pre, precompileMs: pre ? await precompile() : null, programsAfterPrecompile: programs(), kinds: {} };
  for (let i = 0; i < 6; i++) timedFrame();
  const base = []; for (let i = 0; i < 8; i++) base.push(timedFrame());
  out.baseFrameMs = +(base.reduce((a, b) => a + b) / base.length).toFixed(1);
  const STATES = {
    tree: [{ frost: 1 }, { grow: 1 }, { lit: 1, litProg: 0.5 }, { litProg: 1, tone: 1 }, { litMode: 1, fest: 1 }, { frost: 0, grow: 0, lit: 0 }],
    lily: [{ frost: 1 }, { grow: 1 }, { lit: 1, litProg: 0.5 }, { tone: 1, litProg: 1 }, { fest: 1 }, { frost: 0, grow: 0, lit: 0 }],
    guest: [{ pose: 1 }, { ear: 1 }, { headYaw: 1.2 }, { pose: 0 }],
    snowman: [{ hearth: 1 }, { frost: 1 }, { headYaw: -1 }, { hearth: 0, frost: 0 }],
  };
  for (const [k, list] of Object.entries(STATES)) {
    clearStage();
    for (let i = 0; i < 4; i++) timedFrame();
    const r = { add1: {}, addN: {}, states: [], cross: {} };
    let p0 = programs();
    const g = MAKERS[k](); g.position.set(0, 0, 0); stage.add(g);
    r.add1 = { firstFrameMs: +timedFrame().toFixed(1), second: +timedFrame().toFixed(1), programsBefore: p0, programsAfter: programs() };
    for (const st of list) {
      p0 = programs();
      g.userData.applyState(st);
      const ms = timedFrame();
      r.states.push({ state: st, frameMs: +ms.toFixed(1), newPrograms: programs() - p0 });
    }
    p0 = programs();
    const ct = [];
    for (const u of [0.2, 0.5, 0.8, 1]) { g.userData.actions.cross(u); ct.push(+timedFrame().toFixed(1)); }
    r.cross = { frameMs: ct, newPrograms: programs() - p0 };
    if (k === 'guest' || k === 'snowman') { p0 = programs(); g.userData.lookAt(new THREE.Vector3(2, 1, 1)); r.lookAt = { frameMs: +timedFrame().toFixed(1), newPrograms: programs() - p0 }; }
    // N 件一起加（整盒还原那种）
    clearStage(); for (let i = 0; i < 3; i++) timedFrame();
    p0 = programs();
    for (let i = 0; i < n; i++) { const q = MAKERS[k](); q.position.set((i % 4) * 1.4 - 2, 0, Math.floor(i / 4) * 1.4 - 1.5); stage.add(q); }
    r.addN = { n, firstFrameMs: +timedFrame().toFixed(1), second: +timedFrame().toFixed(1), newPrograms: programs() - p0 };
    out.kinds[k] = r;
  }
  clearStage();
  out.programsEnd = programs();
  return out;
}

const clock = new THREE.Clock();
let paused = false, fixedT = null;
renderer.setAnimationLoop(() => {
  if (paused) return;
  SHADE.uniforms.uShadeTime.value = fixedT ?? clock.elapsedTime;
  composer.render();
});
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); });

window.__d2 = {
  ready: true, show, all, perf, stall, precompile, programs, scene, camera, renderer, SHADE, MAKERS,
  setTime(t) { fixedT = t; },
  pause(v) { paused = v; },
  grab(q = 0.92) { SHADE.uniforms.uShadeTime.value = fixedT ?? clock.elapsedTime; composer.render(0.016); return renderer.domElement.toDataURL('image/jpeg', q); },
};
