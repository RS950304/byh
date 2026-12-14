// 立件特写页（任务二）：与 brush.html 同一套着色（shade.js 色阶 + 月光阴影 + 灯池 + 泛光），单独看立件
//   ?v=lamp|snowman|pair   window.__props = { setView(v, yaw), grab(), silhouette(v, yaw, H, scale), perf() }
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SHADE, applyRamp, addBrush, ROW } from '../shade.js';
import { makeGlowTexture, makeBackground } from '../textures.js';
import { makeLamp, makeSnowman, makeTree, makeMossStone } from '../props.js';
import { stoneMaterial } from '../stone.js';

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
if (new URLSearchParams(location.search).has('capture')) document.body.classList.add('capture');

const scene = new THREE.Scene();
const bg = makeBackground();
scene.background = bg;
const camera = new THREE.PerspectiveCamera(26, innerWidth / innerHeight, 0.1, 100);

const moon = new THREE.DirectionalLight('#c3d0f5', 2.4);
moon.position.set(-9, 15, 6);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 2, far: 40 });
moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.02; moon.shadow.radius = 3;
scene.add(moon, moon.target);
SHADE.setMoon(moon);

// 地面：雪（环境光下蓝紫，灯池里暖白），和场景雪地同一行色阶
const ground = new THREE.Mesh(new THREE.CircleGeometry(12, 96).rotateX(-Math.PI / 2), applyRamp(new THREE.MeshLambertMaterial({ color: 0xffffff }), ROW.SNOW, { veg: 0, lumK: 0, ofs: -0.1 }));
ground.receiveShadow = true;
scene.add(ground);

const glowTex = makeGlowTexture();
const lamp = makeLamp(glowTex), snowman = makeSnowman();
scene.add(lamp, snowman);

// —— 笔触前后对比（第三轮）：已有的树（冷杉）与苔石，左 = 现状，右 = 加 shade.js addBrush；只在本页，不改它们本身 ——
const cmp = { tree: new THREE.Group(), stone: new THREE.Group() };
{
  const leafTex = await new THREE.TextureLoader().loadAsync('../tex/leaf_pine_1k.png');
  leafTex.colorSpace = THREE.SRGBColorSpace; leafTex.anisotropy = 4;
  const tA = makeTree(leafTex, 3), tB = makeTree(leafTex, 3);
  // 树：树皮世界空间竖笔；叶团（植被，交界不用笔）只要大块斑驳 + 冷暖
  addBrush(tB.children[0].material, { tile: 1.2, ang: 1.57, term: 0.6, jit: 0.3, blotch: 0.12, stroke: 0.06, temper: [ROW.BARK, ROW.CLIFF, 0.3, 0.3], dry: 0.4, dryLift: 0.2 });
  addBrush(tB.children[1].material, { tile: 2.4, ang: 0.4, term: 0, blotch: 0.16, stroke: 0.08, temper: [ROW.GRASS, ROW.WATER, 0.2, 0.3] });
  tA.position.x = -1.9; tB.position.x = 1.9; tB.rotation.y = tA.rotation.y = 0.4;
  cmp.tree.add(tA, tB);
  // 苔石：现状（stoneMaterial，旧 PAL 色）| 接色阶（ROCK + 苔 MOSS + 雪）| 接色阶 + 笔触
  const rampStone = (brush) => {
    const m = applyRamp(stoneMaterial({ moss: 1, snow: 0.45 }), ROW.ROCK, {
      noPatch: true, lumK: 0.5, lumRef: 0.62,
      surface: 'sc = mix(sc, shadeRamp(ROW_MOSS, L0 + sOfs + 0.04), moss); sc = mix(sc, shadeRamp(ROW_SNOW, L0 + 0.1), sn);',
    });
    m.customProgramCacheKey = ((k) => () => k() + (brush ? 'b' : 'n'))(m.customProgramCacheKey);
    if (brush) addBrush(m, { tile: 1.2, ang: 0.5, term: 0.8, jit: 0.35, blotch: 0.12, stroke: 0.06, temper: [ROW.PATH, ROW.CLIFF, 0.12, 0.4], dry: 0.3 });
    return m;
  };
  const mats = [null, rampStone(false), rampStone(true)];
  mats.forEach((m, i) => {
    const s = makeMossStone(5);
    if (m) s.traverse((o) => { if (o.isMesh) o.material = m; });
    s.position.x = (i - 1) * 1.45; s.rotation.y = 0.5;
    cmp.stone.add(s);
  });
  for (const g of Object.values(cmp)) { g.visible = false; scene.add(g); }
}
function setCompare(k) {
  lamp.visible = snowman.visible = false;
  for (const [n, g] of Object.entries(cmp)) g.visible = n === k;
  SHADE.uniforms.uShadeLamps.value.forEach((q) => q.set(0, -10, 0, 0));
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(cmp[k]);
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const h = Math.max(s.y, s.x / camera.aspect) * 1.15;
  const dist = h / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.set(c.x + Math.sin(0) * dist, c.y + Math.sin(ELEV) * dist, c.z + Math.cos(ELEV) * dist);
  camera.lookAt(c);
}

const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.55, 1.02));
composer.addPass(new OutputPass());

const ELEV = THREE.MathUtils.degToRad(19), AZ = 0.35;
let view = 'pair';
function place(v, yaw) {
  view = v;
  lamp.visible = v !== 'snowman'; snowman.visible = v !== 'lamp';
  for (const g of Object.values(cmp)) g.visible = false;
  lamp.position.set(v === 'pair' ? -1.0 : 0, 0, v === 'pair' ? 0.1 : 0);
  snowman.position.set(v === 'pair' ? 0.9 : 0, 0, 0);
  lamp.rotation.y = 0.3 + yaw; snowman.rotation.y = AZ + yaw;
  const L = SHADE.uniforms.uShadeLamps.value;
  L.forEach((q) => q.set(0, -10, 0, 0));
  if (lamp.visible) L[0].set(lamp.position.x, 0, lamp.position.z, 1);
  scene.updateMatrixWorld(true);
}
function frameCam() {
  const box = new THREE.Box3();
  for (const o of [lamp, snowman]) if (o.visible) box.expandByObject(o.children[0]);
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const h = Math.max(s.y, s.x / camera.aspect * 1.1) * 1.18;
  const dist = h / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.set(c.x + Math.sin(AZ) * Math.cos(ELEV) * dist, c.y + Math.sin(ELEV) * dist, c.z + Math.cos(AZ) * Math.cos(ELEV) * dist);
  camera.lookAt(c);
}
function setView(v, yaw = 0) { place(v, yaw); frameCam(); }

/** 24 像素剪影：黑剪影、白底、与特写同一视角；返回放大 scale 倍（最近邻）的 PNG */
function silhouette(v, yaw = 0, H = 24, scale = 8) {
  place(v, yaw);
  const obj = v === 'lamp' ? lamp : snowman;
  const halo = obj.children.find((o) => o.isSprite); if (halo) halo.visible = false;
  const mesh = obj.children[0];
  const cam = new THREE.OrthographicCamera();
  const dir = new THREE.Vector3(Math.sin(AZ) * Math.cos(ELEV), Math.sin(ELEV), Math.cos(AZ) * Math.cos(ELEV));
  const box = new THREE.Box3().setFromObject(mesh), c = box.getCenter(new THREE.Vector3());
  cam.position.copy(c).addScaledVector(dir, 20); cam.lookAt(c); cam.updateMatrixWorld();
  // 视空间包围（按顶点）
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  const P = mesh.geometry.attributes.position, p = new THREE.Vector3();
  for (let i = 0; i < P.count; i += 3) { p.fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld).applyMatrix4(cam.matrixWorldInverse); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  const ph = (y1 - y0) / H;                      // 每像素世界尺寸
  const RH = H + 4, RW = Math.ceil((x1 - x0) / ph) + 4;
  Object.assign(cam, { left: (x0 + x1) / 2 - RW * ph / 2, right: (x0 + x1) / 2 + RW * ph / 2, bottom: (y0 + y1) / 2 - RH * ph / 2, top: (y0 + y1) / 2 + RH * ph / 2, near: 0.1, far: 60 });
  cam.updateProjectionMatrix();
  const srt = new THREE.WebGLRenderTarget(RW, RH, { samples: 4 });
  const hide = [ground, lamp, snowman].filter((o) => o !== obj && o.visible);
  hide.forEach((o) => (o.visible = false));
  const ov = scene.overrideMaterial, bgo = scene.background;
  scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0x000000 });
  scene.background = new THREE.Color(0xffffff);
  renderer.setRenderTarget(srt); renderer.render(scene, cam); renderer.setRenderTarget(null);
  scene.overrideMaterial = ov; scene.background = bgo;
  hide.forEach((o) => (o.visible = true));
  if (halo) halo.visible = true;
  const px = new Uint8Array(RW * RH * 4);
  renderer.readRenderTargetPixels(srt, 0, 0, RW, RH, px);
  srt.dispose();
  const cv = document.createElement('canvas'); cv.width = RW * scale; cv.height = RH * scale;
  const g = cv.getContext('2d');
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
    const o = ((RH - 1 - y) * RW + x) * 4, l = px[o];
    g.fillStyle = `rgb(${l},${l},${l})`; g.fillRect(x * scale, y * scale, scale, scale);
  }
  setView(view, yaw);
  return cv.toDataURL('image/png');
}

function perf() {
  const out = {};
  const count = (vis) => {
    lamp.visible = vis.includes('lamp'); snowman.visible = vis.includes('snowman');
    renderer.info.autoReset = false; renderer.info.reset();
    renderer.setRenderTarget(rt); renderer.render(scene, camera); renderer.setRenderTarget(null);
    renderer.info.autoReset = true;
    return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
  };
  const base = count([]);
  for (const k of ['lamp', 'snowman']) {
    const r = count([k]);
    const o = k === 'lamp' ? lamp : snowman, m = o.children[0];
    out[k] = { callsInclShadow: r.calls - base.calls, trisInclShadow: r.tris - base.tris, meshTris: m.geometry.attributes.position.count / 3, verts: m.geometry.attributes.position.count, sprites: o.children.filter((c) => c.isSprite).length };
  }
  setView(view);
  return out;
}

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  SHADE.uniforms.uShadeTime.value = clock.elapsedTime;
  composer.render();
});
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); frameCam(); });

let yaw = 0;
document.getElementById('bar').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.v) setView(b.dataset.v, yaw);
  if (b.dataset.a === 'turn') { yaw += Math.PI / 2; setView(view, yaw); }
  if (b.dataset.a === 'sil') { const w = window.open(); w.document.write(`<img src="${silhouette(view === 'pair' ? 'lamp' : view, yaw)}">`); }
});
setView(new URLSearchParams(location.search).get('v') || 'pair');
document.getElementById('info').textContent = JSON.stringify(perf());

window.__props = {
  ready: true, setView, setCompare, silhouette, perf, lamp, snowman, scene, camera, renderer, SHADE,
  grab(q = 0.92) { composer.render(0.016); return renderer.domElement.toDataURL('image/jpeg', q); },
};
