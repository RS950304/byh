// 定妆入口。网址参数：?quality=low|high  &shot=wide  &t=秒  &intro=0..1  &blades=数量  &empty=1（不放占位体）
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createWorld } from '../world/world.js';
import { createToonMaterial } from '../world/materials.js';
import { PAL } from '../world/shared.js';
import { cellToLocal } from '../core/grid.js';

// 定妆页不需要站点图标，避免无界面截图时多一条 404
{ const l = document.createElement('link'); l.rel = 'icon'; l.href = 'data:,'; document.head.appendChild(l); }
const q = new URLSearchParams(location.search);
const quality = q.get('quality') === 'low' ? 'low' : 'high';
const LAP = 16;                         // 一圈 16 秒

const canvas = document.createElement('canvas');
canvas.style.cssText = 'width:100vw;height:100vh;display:block';
document.body.appendChild(canvas);

const world = createWorld({ canvas, quality, blades: q.get('blades') ? +q.get('blades') : undefined });

// —— 灰白占位体：只为判断道具的尺度和受光 ——
if (!q.get('empty')) {
  const spec = [
    // [圈, 拍, 形状, 高]
    [0, 0, 'cone', 1.2], [2, 1, 'ball', 0.6], [4, 0, 'box', 0.7], [6, 31, 'cone', 0.8], [7, 2, 'ball', 0.5],
    [1, 4, 'box', 0.9], [3, 6, 'cone', 1.0], [5, 9, 'ball', 0.7], [0, 12, 'box', 0.6], [2, 15, 'cone', 1.1],
    [6, 18, 'ball', 0.55], [4, 21, 'box', 1.0], [1, 24, 'cone', 0.9], [7, 26, 'box', 0.5], [3, 28, 'ball', 0.8], [5, 30, 'cone', 0.6],
  ];
  const parts = [], casters = [];
  for (const [ring, step, shape, h] of spec) {
    const { x, z } = cellToLocal(ring, step);
    let g, r;
    if (shape === 'cone') { r = 0.26; g = new THREE.ConeGeometry(r, h, 10).translate(0, h / 2, 0); }
    else if (shape === 'ball') { r = h / 2; g = new THREE.SphereGeometry(r, 12, 8).translate(0, r, 0); r = Math.min(r, 0.28); }
    else { r = 0.24; g = new THREE.BoxGeometry(0.42, h, 0.42).translate(0, h / 2, 0); }
    g = g.toNonIndexed(); g.deleteAttribute('uv');
    g.translate(x, 0, z);
    parts.push(g);
    casters.push({ x, z, r, h });
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), createToonMaterial({ colors: PAL.placeholder }));
  mesh.name = 'placeholders';
  world.turntable.add(mesh);
  world.setShadowCasters(casters);
}

let manualTime = null;
const clock = new THREE.Clock();
let pulseTimer = 0;

function frame(t) {
  world.setSpin((-Math.PI * 2 * t) / LAP);
  world.update(0, t);
  world.render();
}
function loop() {
  requestAnimationFrame(loop);
  if (manualTime !== null) return;
  const t = clock.getElapsedTime();
  // 自由运行时每两秒在灯下打一个脉冲，方便肉眼看倒伏波
  if (t - pulseTimer > 2) {
    pulseTimer = t;
    const a = -world.turntable.rotation.y + world.lanternWorldAngle;
    world.pulseAt(Math.sin(a) * 4.6, Math.cos(a) * 4.6, 1);
    world.kickLantern(1);
  }
  frame(t);
}
function onResize() { world.resize(window.innerWidth, window.innerHeight); }
window.addEventListener('resize', onResize);
onResize();

if (q.get('intro') !== null) world.setTimeOfIntro(+q.get('intro'));
if (q.get('shot')) world.setShot(q.get('shot'));
if (q.get('t') !== null) { manualTime = +q.get('t'); frame(manualTime); }
// ?edit=1 打开编辑模式；?cell=圈,拍 高亮一个格位
if (q.get('edit')) world.setEditMode(true);
if (q.get('cell')) { const [r, st] = q.get('cell').split(',').map(Number); world.setEditMode(true); world.highlightCell(r, st); }
// ?pulses=16：在灯下一带同时打 16 个脉冲（间隔 40 毫秒），用来看倒伏波和压力测试
if (q.get('pulses')) {
  const n = +q.get('pulses');
  const t = manualTime ?? 0;
  for (let i = 0; i < n; i++) {
    const { x, z } = cellToLocal(i % 8, (Math.round((t / LAP) * 32) + (i >> 3) * 2) % 32);
    world.update(0, t - 0.04 * i - 0.05);
    world.pulseAt(x, z, 1);
  }
  frame(t);
}

window.__mb = {
  ready: false,
  world,
  setShot(name) { world.setShot(name); if (manualTime !== null) frame(manualTime); },
  /** 把动画时间拨到指定秒并停住（截图可复现，不依赖真实时钟） */
  setTime(seconds) { manualTime = seconds; frame(seconds); },
  resume() { manualTime = null; },
  setIntro(k) { world.setTimeOfIntro(k); if (manualTime !== null) frame(manualTime); },
  /** 在转盘本地坐标打一个脉冲；age 可让它「已经过了多少秒」，便于截到波的中段 */
  pulse(x, z, strength = 1, age = 0) {
    const t = manualTime ?? clock.getElapsedTime();
    world.update(0, t - age); world.pulseAt(x, z, strength); frame(t);
  },
  grab() {
    frame(manualTime ?? clock.getElapsedTime());
    return canvas.toDataURL('image/jpeg', 0.92);
  },
  stats() {
    // 连续渲染几帧并等 GPU 完成，取平均帧耗时
    const gl = world.renderer.getContext();
    const t = manualTime ?? clock.getElapsedTime();
    const n = 20;
    frame(t); gl.finish();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) frame(t + i * 0.016);
    gl.finish();
    const ms = (performance.now() - t0) / n;
    if (manualTime !== null) frame(manualTime);
    return { ...world.stats(), frameMs: +ms.toFixed(2), quality, size: [canvas.width, canvas.height] };
  },
};
loop();
window.__mb.ready = true;
