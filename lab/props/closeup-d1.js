// 立件特写页 D1（第六轮 M2）：礼物盒、蹦出物、星星，与已有四样（小松、苔石、小灯、雪人）同一套着色并排看。
// 与 closeup.js 同一灯光 / 后期链。window.__d1 = { views, setView(v), grab(), perf(), stall(kind, n), precompileMs }
//   ?capture=1 隐藏按钮；?noprecompile=1 不做启动预编译（测最坏情况）
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SHADE, applyRamp, ROW } from '../shade.js';
import { makeGlowTexture, makeBackground } from '../textures.js';
import { makeLamp, makeSnowman, makeTree, makeMossStone } from '../props.js';
import { buildGift } from './gift.js';
import { buildPopout } from './popout.js';
import { buildStar } from './star.js';

const Q = new URLSearchParams(location.search);
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
if (Q.has('capture')) document.body.classList.add('capture');

const scene = new THREE.Scene();
scene.background = makeBackground();
const camera = new THREE.PerspectiveCamera(26, innerWidth / innerHeight, 0.1, 200);
const moon = new THREE.DirectionalLight('#c3d0f5', 2.4);
moon.position.set(-9, 15, 6);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 2, far: 50 });
moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.02; moon.shadow.radius = 3;
scene.add(moon, moon.target);
SHADE.setMoon(moon);
const ground = new THREE.Mesh(new THREE.CircleGeometry(16, 96).rotateX(-Math.PI / 2), applyRamp(new THREE.MeshLambertMaterial({ color: 0xffffff }), ROW.SNOW, { veg: 0, lumK: 0, ofs: -0.1 }));
ground.receiveShadow = true;
scene.add(ground);

const glowTex = makeGlowTexture();
const leafTex = await new THREE.TextureLoader().loadAsync('../tex/leaf_pine_1k.png');
leafTex.colorSpace = THREE.SRGBColorSpace; leafTex.anisotropy = 4;

// 与 v2 的 PROP_MAKERS 同签名（新三样按 contract §7）
const MAKERS = {
  tree: () => { const t = makeTree(leafTex, 3); t.scale.setScalar(0.8); return t; },   // 小松按约定缩 0.8（F/D2 定稿前的示意）
  stone: () => makeMossStone(5),
  lamp: () => makeLamp(glowTex),
  snowman: () => makeSnowman(),
  gift: (palette = 0) => buildGift({ palette, glowTex }),
  star: () => buildStar({ glowTex }),
  popout: (c = 'boat') => buildPopout(c),
};

const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.55, 1.02));
composer.addPass(new OutputPass());

// —— 启动预编译（照 src/v2/main.js precompile）：每种造一件放到地下，对着后期 rt compileAsync，再真画一遍 ——
let precompileMs = -1;
if (!Q.has('noprecompile')) {
  const warm = new THREE.Group();
  for (const k of ['tree', 'stone', 'lamp', 'snowman', 'gift', 'star']) { const g = MAKERS[k](); g.position.set(0, -60, 0); warm.add(g); }
  // 礼物盒的蹦出物默认不显示：预热时打开一件，让它的几何也上传
  const gw = warm.children[4]; gw.userData.applyState({ open: 1, content: 'boat', appear: 1 });
  warm.traverse((o) => { o.frustumCulled = false; });
  scene.add(warm);
  const t0 = performance.now();
  renderer.setRenderTarget(rt);
  try { await renderer.compileAsync(scene, camera); } catch (e) { renderer.compile(scene, camera); }
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  scene.remove(warm);
  precompileMs = Math.round(performance.now() - t0);
}

const ELEV = THREE.MathUtils.degToRad(19), AZ = 0.35;
const stageGroup = new THREE.Group();
scene.add(stageGroup);
let shown = [];
function clear() { for (const o of shown) stageGroup.remove(o); shown = []; SHADE.uniforms.uShadeLamps.value.forEach((q) => q.set(0, -10, 0, 0)); }
function put(o, x, z = 0, yaw = 0) { o.position.set(x, 0, z); o.rotation.y = yaw; stageGroup.add(o); shown.push(o); return o; }
function frame(objs = shown, pad = 1.18, az = AZ, elev = ELEV) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const o of objs) o.traverse((c) => { if (c.isMesh && c.visible && c.name !== 'starLight') box.expandByObject(c); });
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const h = Math.max(s.y, (s.x / camera.aspect) * 1.1) * pad;
  const dist = h / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) + s.z * 0.5;
  camera.position.set(c.x + Math.sin(az) * Math.cos(elev) * dist, c.y + Math.sin(elev) * dist, c.z + Math.cos(az) * Math.cos(elev) * dist);
  camera.lookAt(c);
}
const lampPool = (o) => SHADE.uniforms.uShadeLamps.value[0].set(o.position.x, 0, o.position.z, 1);
const faceCam = 0.35;   // 立件朝相机（与 AZ 一致）

const views = {
  /** 7 样并排：小松（0.8 倍）、小灯、雪人、苔石、礼物盒、星星、四样蹦出物 */
  lineup() {
    put(MAKERS.tree(), -5.2, -0.4, 0.4);
    const l = put(MAKERS.lamp(), -2.9, 0, 0.3); lampPool(l);
    put(MAKERS.snowman(), -1.55, 0, faceCam);
    put(MAKERS.stone(), -0.35, 0.1, 0.5);
    put(MAKERS.gift(0), 0.75, 0, faceCam + 0.25);
    put(MAKERS.star(), 2.0, 0, faceCam);
    ['boat', 'sprout', 'snowman', 'confetti'].forEach((c, i) => put(MAKERS.popout(c), 3.05 + i * 0.62, 0.1, faceCam));
    frame(shown, 1.12);
  },
  /** 新三样同尺度近看（左起：礼物盒、星星、四样蹦出物；右边放雪人作尺度参照） */
  lineup_new() {
    put(MAKERS.gift(0), -1.9, 0, faceCam + 0.25);
    put(MAKERS.star(), -0.7, 0, faceCam);
    ['boat', 'sprout', 'snowman', 'confetti'].forEach((c, i) => put(MAKERS.popout(c), 0.3 + i * 0.62, 0.1, faceCam));
    put(MAKERS.snowman(), 3.15, 0, faceCam);
    frame(shown, 1.1);
  },
  /** 三款配色（按位置自动取：palette = (step + band) % 3） */
  gift_palettes() { [0, 1, 2].forEach((p, i) => put(MAKERS.gift(p), (i - 1) * 1.15, 0, faceCam + 0.25)); frame(); },
  /** 礼物盒各状态：盖着 | 过线掀一指 | 拆开中 | 拆开（纸船）| 换装中 */
  gift_states() {
    const at = (i, f) => { const g = put(MAKERS.gift(0), (i - 2) * 1.5, 0, faceCam + 0.3); f(g.userData); return g; };
    at(0, () => {});
    at(1, (u) => u.actions.cross(0.32));
    at(2, (u) => u.actions.unwrap(0.55, 'boat'));
    at(3, (u) => u.applyState({ open: 1, content: 'boat', appear: 1 }));
    at(4, (u) => { u.applyState({ open: 1, content: 'boat', appear: 1 }); u.actions.redress(0.3, 'sprout'); });
    frame(shown, 1.15);
  },
  /** 拆开后的四种：纸船、嫩芽、小雪人、彩纸（三款配色轮着用） */
  gift_open() {
    ['boat', 'sprout', 'snowman', 'confetti'].forEach((c, i) => { const g = put(MAKERS.gift(i % 3), (i - 1.5) * 1.7, 0, faceCam + 0.3); g.userData.applyState({ open: 1, content: c, appear: 1 }); });
    frame(shown, 1.1);
  },
  /** 蹦出物特写：四样 + 彩纸迸散中（appear 0.45） */
  popouts() {
    ['boat', 'sprout', 'snowman', 'confetti'].forEach((c, i) => put(MAKERS.popout(c), (i - 2) * 0.72, 0, faceCam));
    const b = put(MAKERS.popout('confetti'), 2 * 0.72, 0, faceCam); b.userData.applyState({ appear: 0.45 });
    frame(shown, 1.25);
  },
  /** 星星：平常 | 接力（点亮中）| 过线闪 + 自转 | 飞上树顶时（不浮、不投地光） */
  star_states() {
    const s = (i) => put(MAKERS.star(), (i - 1.5) * 1.25, 0, faceCam);
    s(0);
    s(1).userData.applyState({ glow: 1 });
    s(2).userData.actions.cross(0.18);
    s(3).userData.applyState({ float: 0, proj: 0 });
    frame(shown, 1.15);
  },
  /** 星星侧面（转 90°）：厚度与棱 */
  star_side() { put(MAKERS.star(), -0.6, 0, faceCam + Math.PI / 2); put(MAKERS.star(), 0.6, 0, faceCam + 0.8); frame(shown, 1.3); },
};
let view = 'lineup';
function setView(v) { clear(); view = v; views[v](); }

/** 每件的绘制调用（含阴影）与三角面 */
function perf() {
  const out = {};
  const count = () => {
    renderer.info.autoReset = false; renderer.info.reset();
    renderer.setRenderTarget(rt); renderer.render(scene, camera); renderer.setRenderTarget(null);
    renderer.info.autoReset = true;
    return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
  };
  clear(); camera.position.set(0, 3, 9); camera.lookAt(0, 0.6, 0);
  const base = count();
  const cases = {
    tree: () => MAKERS.tree(), stone: () => MAKERS.stone(), lamp: () => MAKERS.lamp(), snowman: () => MAKERS.snowman(),
    gift_closed: () => MAKERS.gift(0),
    gift_open_boat: () => { const g = MAKERS.gift(1); g.userData.applyState({ open: 1, content: 'boat', appear: 1 }); return g; },
    gift_open_confetti: () => { const g = MAKERS.gift(2); g.userData.applyState({ open: 1, content: 'confetti', appear: 1 }); return g; },
    star: () => MAKERS.star(),
    popout_boat: () => MAKERS.popout('boat'), popout_sprout: () => MAKERS.popout('sprout'), popout_snowman: () => MAKERS.popout('snowman'), popout_confetti: () => MAKERS.popout('confetti'),
  };
  for (const [k, f] of Object.entries(cases)) {
    const o = put(f(), 0, 0);
    scene.updateMatrixWorld(true);
    const r = count();
    let meshTris = 0, meshes = 0;
    o.traverse((c) => { if (c.isMesh && c.visible) { meshes++; const g = c.geometry; const n = g.index ? g.index.count : Math.min(g.drawRange.count, g.attributes.position.count); meshTris += Math.round(n / 3); } });
    out[k] = { callsInclShadow: r.calls - base.calls, trisInclShadow: r.tris - base.tris, drawnTris: meshTris, meshes };
    clear();
  }
  setView(view);
  return out;
}

/** 首帧卡顿：一次加 n 件 kind（在画面里），量接下来几帧的帧时长（毫秒） */
async function stall(kind, n = 1) {
  const raf = () => new Promise((r) => requestAnimationFrame(r));
  for (let k = 0; k < 6; k++) await raf();
  const t0 = performance.now();
  const add = [];
  for (let i = 0; i < n; i++) {
    const a = (i / Math.max(1, n)) * Math.PI * 2, r = 1.2 + (i % 3) * 0.9;
    const o = kind === 'gift_open'
      ? (() => { const g = MAKERS.gift(i % 3); g.userData.applyState({ open: 1, content: ['boat', 'sprout', 'snowman', 'confetti'][i % 4], appear: 1 }); return g; })()
      : kind === 'gift' ? MAKERS.gift(i % 3) : MAKERS[kind]();
    o.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    stageGroup.add(o); add.push(o);
  }
  const buildMs = +(performance.now() - t0).toFixed(1);
  const ft = []; let last = performance.now();
  for (let k = 0; k < 6; k++) { await raf(); const t = performance.now(); ft.push(+(t - last).toFixed(1)); last = t; }
  for (const o of add) stageGroup.remove(o);
  return { kind, n, buildMs, frameMs: ft, first: +(ft[0] + buildMs).toFixed(1) };
}

/** 24 像素剪影（立件规范 §7）：黑剪影白底，与特写同一仰角，正交，立件高 = H 像素；返回最近邻放大 scale 倍的 PNG */
function silhouette(kind, yaw = 0, H = 24, scale = 8) {
  clear();
  const o = kind === 'gift_open' ? (() => { const g = MAKERS.gift(0); g.userData.applyState({ open: 1, content: 'boat', appear: 1 }); return g; })() : MAKERS[kind]();
  put(o, 0, 0, AZ + yaw);
  scene.updateMatrixWorld(true);
  const meshes = []; o.traverse((c) => { if (c.isMesh && c.visible && c.name !== 'starLight') meshes.push(c); });
  const cam = new THREE.OrthographicCamera();
  const dir = new THREE.Vector3(Math.sin(AZ) * Math.cos(ELEV), Math.sin(ELEV), Math.cos(AZ) * Math.cos(ELEV));
  const box = new THREE.Box3(); meshes.forEach((m) => box.expandByObject(m));
  const c = box.getCenter(new THREE.Vector3());
  cam.position.copy(c).addScaledVector(dir, 20); cam.lookAt(c); cam.updateMatrixWorld();
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; const p = new THREE.Vector3();
  for (const m of meshes) {
    const P = m.geometry.attributes.position, dr = m.geometry.drawRange, n0 = dr.start, n1 = Math.min(P.count, dr.start + dr.count);
    for (let i = n0; i < n1; i += 2) { p.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld).applyMatrix4(cam.matrixWorldInverse); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  }
  // 地面以上（星星悬空：按「离地 0 → 顶」算高，脚下留白就是悬浮）
  const g0 = new THREE.Vector3(o.position.x, 0, o.position.z).applyMatrix4(cam.matrixWorldInverse).y;
  y0 = Math.min(y0, g0);
  const ph = (y1 - y0) / H, RH = H + 4, RW = Math.ceil((x1 - x0) / ph) + 4;
  Object.assign(cam, { left: (x0 + x1) / 2 - RW * ph / 2, right: (x0 + x1) / 2 + RW * ph / 2, bottom: (y0 + y1) / 2 - RH * ph / 2, top: (y0 + y1) / 2 + RH * ph / 2, near: 0.1, far: 60 });
  cam.updateProjectionMatrix();
  const srt = new THREE.WebGLRenderTarget(RW, RH, { samples: 4 });
  const hidden = [ground]; o.traverse((q) => { if (q.name === 'starLight') hidden.push(q); });
  hidden.forEach((q) => (q.visible = false));
  const ov = scene.overrideMaterial, bgo = scene.background;
  scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0x000000 }); scene.background = new THREE.Color(0xffffff);
  renderer.setRenderTarget(srt); renderer.render(scene, cam); renderer.setRenderTarget(null);
  scene.overrideMaterial = ov; scene.background = bgo; hidden.forEach((q) => (q.visible = true));
  const px = new Uint8Array(RW * RH * 4); renderer.readRenderTargetPixels(srt, 0, 0, RW, RH, px); srt.dispose();
  const cv = document.createElement('canvas'); cv.width = RW * scale; cv.height = RH * scale;
  const g = cv.getContext('2d');
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) { const l = px[((RH - 1 - y) * RW + x) * 4]; g.fillStyle = `rgb(${l},${l},${l})`; g.fillRect(x * scale, y * scale, scale, scale); }
  setView(view);
  return cv.toDataURL('image/png');
}

const clock = new THREE.Clock();
let frozen = null;
renderer.setAnimationLoop(() => {
  SHADE.uniforms.uShadeTime.value = frozen ?? clock.elapsedTime;
  composer.render();
});
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); });

const bar = document.getElementById('bar');
for (const v of Object.keys(views)) { const b = document.createElement('button'); b.textContent = v; b.onclick = () => setView(v); bar.appendChild(b); }
setView(Q.get('v') || 'lineup');
document.getElementById('info').textContent = `precompile ${precompileMs} ms`;

window.__d1 = {
  ready: true, views: Object.keys(views), setView, perf, stall, silhouette, precompileMs, scene, camera, renderer, SHADE, MAKERS, stageGroup,
  freeze(t) { frozen = t; },
  frame, put, clear,
  grab(q = 0.92) { composer.render(0.016); return renderer.domElement.toDataURL('image/jpeg', q); },
};
