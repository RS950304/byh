// 《八音盒》笔刷地形验证样板：刷地形 + 摆立件 + 半球玻璃罩
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { Terrain, RI, BASE_TOP } from './terrain.js';
import { GrowField, Grass, Flowers, Bushes } from './foliage.js';
import { BankStones, CliffRocks, RimStones } from './cliff.js';
import { makeTree, makeMossStone, makeLamp, makeSnowman, PropPreview } from './props.js';
import { initCaseEnv } from './pedestal.js';
import { makeBase, makeDome, makeSnowRing, makeSnowfall, makeLampMotes, setDomeShape } from './dome.js';
import { CameraRig, propBounds } from './camera.js';
import { makeLeafTexture, makeFlowerAtlas, makeWoodTexture, makeGlowTexture, makeBackground } from './textures.js';
import { PAL, GLSL_NOISE, easeOutBack, clamp } from './util.js';
import { runDemo, runRandom } from './demo.js';
import { AutoDeco } from './autodeco.js';
import { SHADE, rampGround } from './shade.js';

const qs = new URLSearchParams(location.search);
const CAPTURE = qs.has('capture');
const coarse = matchMedia('(pointer: coarse)').matches;
const LOW = qs.get('q') === 'low' || (qs.get('q') !== 'high' && (coarse || Math.min(innerWidth, innerHeight) < 600 || (navigator.hardwareConcurrency || 8) <= 4));
const DENS = LOW ? 0.42 : 1;

// —— 渲染器 ——
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE });
renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// 色阶即屏幕颜色：不做色调映射（亮于 1 的只有灯、灯尘、雪闪点，交给泛光）
renderer.toneMapping = THREE.NoToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.info.autoReset = false;

const scene = new THREE.Scene();
scene.background = makeBackground();
const camera = new THREE.PerspectiveCamera(26, innerWidth / innerHeight, 0.5, 200);

// —— 光：冷夜环境 + 月光（投影）+ 灯池（最多 4 盏暖灯） ——
const hemi = new THREE.HemisphereLight('#8a9ad6', '#3a3450', 2.3);
scene.add(hemi);
const moon = new THREE.DirectionalLight('#c3d0f5', 2.4);
moon.position.set(-9, 15, 6);
moon.castShadow = true;
moon.shadow.mapSize.set(LOW ? 1024 : 2048, LOW ? 1024 : 2048);
const sc = moon.shadow.camera; sc.left = -9.5; sc.right = 9.5; sc.top = 9.5; sc.bottom = -9.5; sc.near = 2; sc.far = 40;
moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.03; moon.shadow.radius = 3;
scene.add(moon);
SHADE.setMoon(moon);
const lampLights = [0, 1, 2, 3].map(() => {
  const l = new THREE.PointLight(PAL.lamp, 0, 6.5, 1.5);
  l.position.set(0, -20, 0);
  scene.add(l);
  return l;
});

// —— 贴图 ——
const atlas = makeFlowerAtlas(), woodTex = makeWoodTexture(), glowTex = makeGlowTexture();
// 手绘叶片 / 草丛卡（AI 出图后去背，见 lab/tex/generation-prompts.txt）
const texLoader = new THREE.TextureLoader();
const loadTex = (name) => texLoader.loadAsync(`./tex/${name}_${LOW ? 512 : '1k'}.png`).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; });
const [pineTex, bushTex] = await Promise.all([loadTex('leaf_pine'), loadTex('leaf_bush')]);
const leafTex = pineTex;


// —— 地形与散布层 ——
const terrain = new Terrain();
scene.add(terrain.ground, terrain.water, terrain.skirt);
rampGround(terrain.ground.material);
// 草与花：生长场在 GPU 里按丛根采样（一次绘制，实例数据不再更新）；整丛草卡那一层已删
const field = new GrowField(terrain);
const grass = new Grass(terrain, field, LOW ? 0.42 : 1, LOW ? { blades: 8, segments: 2, widthMul: 1.6 } : {});
const flowers = new Flowers(terrain, field, atlas, LOW ? 0.6 : 1);
const bank = new BankStones(terrain, LOW ? 0.6 : 1);
const cliff = new CliffRocks(terrain, LOW ? 0.6 : 1);
const rim = new RimStones(terrain);
const bushes = new Bushes(terrain, bushTex, LOW ? 0.6 : 1);
const deco = new AutoDeco(terrain);   // 自动修饰（显示层，排最前：先于草花算）
const layers = [deco, grass, flowers, bank, cliff, rim, bushes];
for (const l of layers) scene.add(l.mesh);

// —— 底座、罩子、雪 ——
initCaseEnv(renderer);
const base = makeBase(woodTex); scene.add(base);
const snowRing = makeSnowRing(); scene.add(snowRing);
const dome = makeDome(); scene.add(dome);
const snowfall = makeSnowfall(LOW ? 90 : 200); scene.add(snowfall);
// 暖灯旁的光尘（dome.js，每盏灯一团，范围随灯池半径）
const motes = makeLampMotes(LOW ? 40 : 72); scene.add(motes);

// —— 立件 ——
const PROP_MAKERS = {
  tree: () => makeTree(leafTex, 3, { density: LOW ? 0.6 : 1 }),
  stone: () => makeMossStone(5),
  lamp: () => makeLamp(glowTex),
  snowman: () => makeSnowman(),
};
const props = [];
function addProp(type, x, z, yaw = null, pop = true) {
  const g = PROP_MAKERS[type]();
  g.userData.type = type;
  g.rotation.y = yaw ?? (type === 'snowman' ? Math.atan2(camera.position.x - x, camera.position.z - z) : Math.random() * 6.28);
  g.position.set(x, terrain.height(x, z), z);
  const p = { type, g, x, z, yaw: g.rotation.y, t: pop ? 0 : 1, dying: false };
  g.scale.setScalar(pop ? 0.001 : 1);
  scene.add(g);
  props.push(p);
  syncLamps();
  return p;
}
function removeProp(p, anim = true) {
  if (!anim) { scene.remove(p.g); props.splice(props.indexOf(p), 1); syncLamps(); return; }
  p.dying = true; p.t = 1;
}
function syncLamps() {
  const lamps = props.filter((p) => p.type === 'lamp' && !p.dying);
  lampLights.forEach((l, k) => {
    const p = lamps[k];
    if (!p) { l.intensity = 0; terrain.lampU.value[k].set(0, -10, 0, 0); return; }
    l.userData.p = p;
  });
}
function updateProps(dt) {
  const lamps = [];
  for (const p of [...props]) {
    p.g.position.y = terrain.height(p.x, p.z);
    if (p.dying) {
      p.t -= dt / 0.22;
      p.g.scale.setScalar(Math.max(0.001, p.t));
      if (p.t <= 0) { scene.remove(p.g); props.splice(props.indexOf(p), 1); syncLamps(); }
    } else if (p.t < 1) {
      p.t = Math.min(1, p.t + dt / 0.45);
      p.g.scale.setScalar(Math.max(0.001, easeOutBack(p.t)));
    }
    if (p.type === 'lamp' && !p.dying) lamps.push(p);
  }
  lampLights.forEach((l, k) => {
    const p = lamps[k];
    if (!p) { l.intensity = 0; terrain.lampU.value[k].set(0, -10, 0, 0); SHADE.uniforms.uShadeLamps.value[k].w = 0; return; }
    const s = p.g.scale.x;
    l.position.set(p.x, p.g.position.y + p.g.userData.lightY * s, p.z);
    const flick = 1 + Math.sin(clock.elapsedTime * 7.3 + k) * 0.015 + Math.sin(clock.elapsedTime * 13.1) * 0.01;
    l.intensity = 9.5 * Math.min(1, s) * flick;
    terrain.lampU.value[k].set(p.x, p.g.position.y, p.z, Math.min(1, s));
    SHADE.uniforms.uShadeLamps.value[k].set(p.x, p.g.position.y, p.z, Math.min(1, s) * flick);
  });
}

// —— 后期：桌面与手机同一条链 = 渲染（多重采样）→ 泛光（只让 >1 的灯、灯尘、雪闪点过线）→ 输出 → 轻暗角 ——
// 画意滤镜与颗粒已删：笔触感在形状和色阶里，不在后期里
const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: LOW ? 2 : 4 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(renderer.getPixelRatio());
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.55, 1.02);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(innerWidth, innerHeight) }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTime; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec2 d = vUv - 0.5; d.x *= uRes.x / uRes.y;
      c *= mix(0.86, 1.0, smoothstep(1.05, 0.35, length(d)));
      gl_FragColor = vec4(c, 1.0);
    }`,
});
composer.addPass(grade);

// —— 相机：见 camera.js（全景按底座 + 罩子 + 立件包围点适配；编辑不动镜头） ——
const rig = new CameraRig(camera, { extraBounds: () => propBounds(props) });
const { cam, goal: camGoal } = rig;
const applyCam = (c) => rig.apply(c);
const setShot = (name) => rig.setShot(name);
const preview = new PropPreview(scene, PROP_MAKERS);

// —— 工具与 UI ——
const TOOLS = {
  grass: { kind: 'brush', rate: 1.1, move: 0.34 },
  flower: { kind: 'brush', rate: 0.9, move: 0.3 },
  snow: { kind: 'brush', rate: 1.1, move: 0.34 },
  water: { kind: 'brush', rate: 0.8, move: 0.3, rmul: 0.75 },
  path: { kind: 'brush', rate: 1.0, move: 0.32, rmul: 0.65 },
  raise: { kind: 'brush', rate: 0.75, move: 0.04 },
  dig: { kind: 'brush', rate: 0.6, move: 0.04 },
  erase: { kind: 'brush', rate: 1.2, move: 0.4 },
  tree: { kind: 'prop' }, stone: { kind: 'prop' }, lamp: { kind: 'prop' }, snowman: { kind: 'prop' },
};
const state = { tool: 'grass', size: 1.0, holding: null };
const brushR = () => state.size * (TOOLS[state.tool].rmul ?? 1);

const ui = document.getElementById('ui');
function selectTool(t) {
  state.tool = t;
  for (const b of ui.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === t);
  ring.visible = false;
}
ui.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tool) selectTool(b.dataset.tool);
  if (b.dataset.act === 'undo') undo();
  if (b.dataset.act === 'demo') { pushUndo(); doDemo(true); }
  if (b.dataset.act === 'clear') { pushUndo(); clearAll(); }
});
const sizeEl = document.getElementById('size');
sizeEl.addEventListener('input', () => { state.size = +sizeEl.value; });
state.size = +sizeEl.value;

// —— 撤销 ——
const undoStack = [];
function pushUndo() {
  undoStack.push({ t: terrain.snapshot(), props: props.filter((p) => !p.dying).map((p) => ({ type: p.type, x: p.x, z: p.z, yaw: p.yaw })) });
  if (undoStack.length > 40) undoStack.shift();
}
function undo() {
  const s = undoStack.pop();
  if (!s) return;
  terrain.restore(s.t);
  for (const p of [...props]) removeProp(p, false);
  for (const q of s.props) addProp(q.type, q.x, q.z, q.yaw, false);
}
function clearAll() {
  terrain.clear();
  for (const p of [...props]) removeProp(p, true);
}

// —— 笔刷光圈：贴地的环 + 十字，始终画在最上层 ——
const RING_N = 72;
const ringGeo = new THREE.BufferGeometry();
ringGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RING_N + 1) * 2 * 3 + 12 * 3), 3));
const ringIdx = [];
for (let k = 0; k < RING_N; k++) { const a = k * 2; ringIdx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
const cb = (RING_N + 1) * 2;
ringIdx.push(cb, cb + 1, cb + 2, cb + 2, cb + 1, cb + 3, cb + 4, cb + 5, cb + 6, cb + 6, cb + 5, cb + 7);
ringGeo.setIndex(ringIdx);
const ringMat = new THREE.MeshBasicMaterial({ color: '#fff6e6', transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
const ring = new THREE.Mesh(ringGeo, ringMat);
ring.renderOrder = 999; ring.frustumCulled = false; ring.visible = false;
scene.add(ring);
function updateRing(p, r) {
  const a = ringGeo.attributes.position.array;
  const w = Math.max(0.025, r * 0.022) * (camera.position.distanceTo(p) / 14);
  for (let k = 0; k <= RING_N; k++) {
    const t = (k / RING_N) * Math.PI * 2, cx = Math.cos(t), cz = Math.sin(t);
    for (const [s, rr] of [[0, r - w], [1, r + w]]) {
      const x = p.x + cx * rr, z = p.z + cz * rr;
      a.set([x, terrain.height(x, z) + 0.04, z], (k * 2 + s) * 3);
    }
  }
  const L = Math.min(0.22, r * 0.22), y = terrain.height(p.x, p.z) + 0.05;
  const o = cb * 3;
  a.set([p.x - L, y, p.z - w, p.x - L, y, p.z + w, p.x + L, y, p.z - w, p.x + L, y, p.z + w,
    p.x - w, y, p.z - L, p.x + w, y, p.z - L, p.x - w, y, p.z + L, p.x + w, y, p.z + L], o);
  ringGeo.attributes.position.needsUpdate = true;
  ringMat.color.set(terrain.capHit > 0 && state.tool === 'raise' ? '#ffb15a' : '#fff6e6');
  ring.visible = true;
}

// —— 输入 ——
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const pointers = new Map();
let mode = null, last = null, hover = null, gesture = null;
function pick(cx, cy) {
  ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return terrain.raycast(ray.ray);
}
function pickProp(cx, cy) {
  ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(props.filter((p) => !p.dying).map((p) => p.g), true);
  if (!hits.length) return null;
  let o = hits[0].object;
  while (o && !o.userData.type) o = o.parent;
  return props.find((p) => p.g === o) || null;
}
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    // 双指：捏合缩放 + 拖动旋转；中断正在画的笔
    if (mode === 'paint') terrain.endStroke();
    mode = 'gesture';
    const [a, b] = [...pointers.values()];
    gesture = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    ring.visible = false;
    return;
  }
  if (pointers.size > 2) return;
  const T = TOOLS[state.tool];
  if (T.kind === 'prop') {
    const hitProp = pickProp(e.clientX, e.clientY);
    if (hitProp) { pushUndo(); removeProp(hitProp); selectTool(hitProp.type); mode = 'none'; return; }
    const p = pick(e.clientX, e.clientY);
    if (p) { if (preview.fits(state.tool, p.x, p.z, terrain.height(p.x, p.z))) { pushUndo(); addProp(state.tool, p.x, p.z); } else preview.reject(state.tool, p, terrain); mode = 'none'; return; }
  } else {
    const p = pick(e.clientX, e.clientY);
    if (p) { pushUndo(); mode = 'paint'; last = p; hover = p; return; }
  }
  mode = 'orbit'; last = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointermove', (e) => {
  const pt = pointers.get(e.pointerId);
  if (pt) { pt.px = pt.x; pt.py = pt.y; pt.x = e.clientX; pt.y = e.clientY; }
  if (mode === 'gesture' && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    camGoal.dist = rig.clampDist(camGoal.dist * gesture.d / Math.max(10, d));
    camGoal.az -= (mx - gesture.mx) * 0.006; camGoal.pol = clamp(camGoal.pol - (my - gesture.my) * 0.004, 0.25, 1.32);
    gesture = { d, mx, my };
    return;
  }
  if (mode === 'orbit') {
    camGoal.az -= (e.clientX - last.x) * 0.006;
    camGoal.pol = clamp(camGoal.pol - (e.clientY - last.y) * 0.004, 0.25, 1.32);
    last = { x: e.clientX, y: e.clientY };
    return;
  }
  if (e.pointerType !== 'touch' && mode !== 'orbit' || mode === 'paint') {
    hover = pick(e.clientX, e.clientY);
  }
});
const endPointer = (e) => {
  pointers.delete(e.pointerId);
  if (mode === 'paint') terrain.endStroke();
  if (pointers.size === 0) { mode = null; if (e.pointerType === 'touch') { hover = null; ring.visible = false; } }
  else if (mode === 'gesture' && pointers.size === 1) mode = 'none';
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch' && !pointers.size) { hover = null; ring.visible = false; } });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); camGoal.dist = rig.clampDist(camGoal.dist * Math.exp(e.deltaY * 0.0012)); }, { passive: false });

function applyBrush(dt) {
  if (mode !== 'paint' || !hover) return;
  const T = TOOLS[state.tool], r = brushR();
  const from = last || hover, to = hover;
  const dist = Math.hypot(to.x - from.x, to.z - from.z);
  const sp = r * 0.25, n = Math.max(1, Math.ceil(dist / sp));
  for (let k = 1; k <= n; k++) {
    const t = k / n;
    terrain.stamp(state.tool, from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t, r, (T.rate * dt) / n + (dist > 0.001 ? T.move * Math.min(sp, dist) / r : 0));
  }
  last = to;
}

// —— 示范场景（脚本刷） ——
function doDemo(animate = false) {
  clearAll();
  for (const p of [...props]) removeProp(p, false);
  return runDemo({ terrain, addProp, settle, animate });
}
function settle() {
  terrain.update(0, true);
  for (let k = 0; k < 3; k++) terrain.update(0, true);
  for (const l of layers) l.update(0, true);
  for (const p of props) { if (!p.dying) { p.t = 1; p.g.scale.setScalar(1); } }
  updateProps(0);
}

// —— 主循环 ——
const clock = new THREE.Clock();
let frames = 0, fpsT = 0, fps = 0, ftAcc = 0;
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  renderer.info.reset();
  applyBrush(dt);
  { // 笔刷经过把草和花推开（参考片里光标扫过时植物会让开）
    const ub = field.uniforms.uBrush.value, on = hover && TOOLS[state.tool].kind === 'brush';
    const goal = on ? (mode === 'paint' ? 1 : 0.3) : 0;
    if (on) { ub.x += (hover.x - ub.x) * (ub.w > 0.02 ? 0.5 : 1); ub.y += (hover.z - ub.y) * (ub.w > 0.02 ? 0.5 : 1); ub.z = brushR(); }
    ub.w += (goal - ub.w) * (1 - Math.exp(-dt * 10));
  }
  terrain.update(dt);
  for (const l of layers) l.update(dt);
  updateProps(dt);
  // 相机缓动
  const k = 1 - Math.exp(-dt * 12);
  cam.az += (camGoal.az - cam.az) * k; cam.pol += (camGoal.pol - cam.pol) * k; cam.dist += (camGoal.dist - cam.dist) * k;
  cam.target.lerp(camGoal.target, k);
  applyCam();
  if (hover && TOOLS[state.tool].kind === 'brush') updateRing(hover, brushR()); else ring.visible = false;
  preview.update(TOOLS[state.tool].kind === 'prop' && mode !== 'orbit' && mode !== 'gesture' ? state.tool : null, hover, terrain, dt);
  terrain.uTime.value = clock.elapsedTime;
  snowfall.userData.uTime.value = clock.elapsedTime;
  motes.userData.update(clock.elapsedTime, snowfall.material.uniforms.uScale.value, terrain.lampU.value);
  snowfall.material.uniforms.uScale.value = innerHeight * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  grade.uniforms.uTime.value = clock.elapsedTime;
  SHADE.uniforms.uShadeTime.value = clock.elapsedTime;
  const t0 = performance.now();
  composer.render(dt);
  ftAcc += performance.now() - t0;
  frames++; fpsT += dt;
  if (fpsT > 1) { fps = frames / fpsT; frames = 0; fpsT = 0; }
}
renderer.setAnimationLoop(frame);

function resize() {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  rig.onResize();
  grade.uniforms.uRes.value.set(innerWidth, innerHeight);
}
addEventListener('resize', resize);

// —— 启动：示范场景 ——
setShot('wide');
doDemo(false);
settle();

window.__lab = {
  ready: true,
  LOW,
  setShot(name) { setShot(name); },
  setDome(name) { const n = setDomeShape(name, { base, dome, snowfall, snowRing }); doDemo(false); settle(); setShot('wide'); return n; },
  grab(q = 0.92) { composer.render(0.016); return renderer.domElement.toDataURL('image/jpeg', q); },
  stats() {
    renderer.info.reset();
    renderer.setRenderTarget(rt); renderer.render(scene, camera); renderer.setRenderTarget(null);
    const calls = renderer.info.render.calls, tris = renderer.info.render.triangles;
    let inst = 0;
    return { fps: +fps.toFixed(1), cpuRenderMs: +(ftAcc / Math.max(1, frames)).toFixed(2), calls, triangles: tris, grassInstances: grass.n, flowerInstances: flowers.n, low: LOW, pixelRatio: renderer.getPixelRatio(), size: [innerWidth, innerHeight] };
  },
  paintDemo(animate = false) { return doDemo(animate); },
  paintRandom(kind, seed) { clearAll(); for (const p of [...props]) removeProp(p, false); runRandom({ terrain, addProp, settle, fits: (t, x, z) => preview.fits(t, x, z, terrain.height(x, z)), kind, seed }); },
  settle,
  clear() { clearAll(); for (const p of [...props]) removeProp(p, false); settle(); },
  selectTool,
  setSize(s) { state.size = s; sizeEl.value = s; },
  terrain, props, grass, flowers, field, renderer, composer, bloom, scene, deco,
  cam, camGoal, rig, camera, scene, dome, base, snowfall, motes, preview,
};
