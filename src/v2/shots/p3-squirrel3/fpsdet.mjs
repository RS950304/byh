// [sq3] 帧率无关：同一个随机种子、同一串动作，按 1/30 s 和 1/60 s 两种步长推，比较最后的姿态（所有蒙皮顶点、头 / 身 / 臀的变换、离地）
//   node src/v2/shots/p3-squirrel3/fpsdet.mjs        （纯 Node：THREE 不画，只算）
import * as THREE from 'three';
globalThis.innerWidth = 1280; globalThis.innerHeight = 960;
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, getContext: () => null, style: {} });
globalThis.document = { createElementNS: el, createElement: el };   // 立件笔触贴图在 import 时发起加载：给个空壳（这里不画）
const { createCompanion } = await import('../../companion/index.js');
function seeded(s) { return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
function make() {
  const scene = new THREE.Scene(), caseRig = new THREE.Group(), base = new THREE.Group(), key = new THREE.Object3D();
  scene.add(caseRig); caseRig.add(base, key);
  const ground = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 0.2, 48), new THREE.MeshBasicMaterial()); ground.position.y = -0.48; base.add(ground);
  const camera = new THREE.PerspectiveCamera(40, 4 / 3, 0.1, 100); camera.position.set(3, 4, 16); scene.add(camera);
  const bus = { on() {} };
  return createCompanion({ THREE, caseRig, base, key, camera, LOW: false, bus, BUS: { SONG_START: 's', LAP: 'l', GIFT_OPEN: 'g', MUSIC: 'm', TAP_PROP: 't' }, music: () => null, props: { list: () => [], byId: () => null }, BASE_TOP: -0.38 });
}
const PLAN = [[0, 'glance'], [2.0, 'hop'], [3.8, 'flick'], [5.6, 'wash'], [8.6, 'cue:startle'], [9.8, 'nibble']];
function run(dt, T = 12) {
  Math.random = seeded(12345);
  const c = make();
  let t = 0, k = 0;
  const lifts = [];
  while (t < T - 1e-9) {
    while (k < PLAN.length && PLAN[k][0] <= t + 1e-9) { const w = PLAN[k][1]; if (w.startsWith('cue:')) c.play(w.slice(4)); else c.doAct(w); k++; }
    c.update(dt, 0, 0); t += dt;
    if (Math.abs(t * 60 - Math.round(t * 60)) < 1e-6 && Math.round(t * 60) % 2 === 0) lifts.push(c.hop.lift);
  }
  const sq = c.squirrel, P = sq.skin.P.array;
  return { c, P: Float32Array.from(P), lifts, head: sq.parts.head.matrixWorld.clone(), hip: sq.parts.hip.matrixWorld.clone() };
}
const a = run(1 / 30), b = run(1 / 60);
let maxV = 0; for (let i = 0; i < a.P.length; i++) maxV = Math.max(maxV, Math.abs(a.P[i] - b.P[i]));
const md = (m, n) => Math.max(...m.elements.map((v, i) => Math.abs(v - n.elements[i])));
let maxL = 0; for (let i = 0; i < Math.min(a.lifts.length, b.lifts.length); i++) maxL = Math.max(maxL, Math.abs(a.lifts[i] - b.lifts[i]));
console.log(JSON.stringify({ verts: a.P.length / 3, maxVertexDiff_model: +maxV.toExponential(2), headMatDiff: +md(a.head, b.head).toExponential(2), hipMatDiff: +md(a.hip, b.hip).toExponential(2), liftSamples: a.lifts.length, maxLiftDiff: +maxL.toExponential(2), peakLift: Math.max(...a.lifts) }));
