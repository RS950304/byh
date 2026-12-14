// stage 自测页：借 lab/brush.html 的样板场景（地形 + 4 样立件 + 底座 + 罩子），用定时器假装音乐事件。
// 打开：http://127.0.0.1:5210/src/v2/stage/test.html   点钥匙附近任意处或按空格 = 拧钥匙；P = 暂停/继续；1/2/3/4 = 预亮第 1–4 带
import * as THREE from 'three';
import { createStage, BANDS } from './index.js';

// 1) 把 brush.html 的界面骨架搬进来（lab/main.js 要它的 #c、#ui 等元素），再跑 lab/main.js
const html = await (await fetch('/lab/brush.html')).text();
const doc = new DOMParser().parseFromString(html, 'text/html');
for (const st of doc.querySelectorAll('style')) document.head.append(st.cloneNode(true));
for (const el of [...doc.body.children]) if (el.tagName !== 'SCRIPT') document.body.prepend(document.importNode(el, true));
if (location.search.includes('capture')) document.body.classList.add('capture');
await import('/lab/main.js');
await new Promise((r) => { const f = () => (window.__lab?.ready ? r() : setTimeout(f, 50)); f(); });
const L = window.__lab;

// 2) 跟着转的那组：底座（含钥匙）+ 罩子
const rig = new THREE.Group(); rig.name = 'rig';
L.scene.add(rig); rig.add(L.base); rig.add(L.dome);
const T = L.terrain;
// 按覆盖优先级从低到高排，并列取后者：刷雪不会减草（terrain.stamp），草雪同为 1 时必须判成雪
const LAYERS = ['grass', 'flower', 'path', 'snow', 'water'];
function groundAtWorld(x, z) {
  let type = 'none', best = 0.5;
  for (const k of LAYERS) { const v = T.sample(T.L[k], x, z); if (v >= best && v > 0.5) { best = v; type = k; } }
  return { type, terrace: T.sample(T.lv, x, z) > 0.5 };
}
const stage = createStage({ scene: L.scene, camera: L.camera, renderer: L.renderer, rig, groundAtWorld, BASE_TOP: -0.38, RD: 7.8 });
const A = 1.09;                                    // 钥匙方位（dome.js：0.32 + 0.77）

// 3) 假音乐：一圈 32 拍、12 秒；pos 单位为拍；rig 与相机一起转 φ = −pos·2π/32（等效岛 +方向转，前景左→右走向经线）
const STEP = (2 * Math.PI) / 32, BPS = 32 / 12;
const bandOf = (r) => Math.max(0, Math.min(7, Math.floor(((6.6 - r) / 5.6) * 8)));
const now = () => performance.now() / 1000;
let pos = 0, speed = 0, target = 0, phiPrev = 0, lastSeg = -1, running = false;
const scheduled = new Set();
const log = []; window.__stageLog = log;
function frame(dt) {
  speed += (target - speed) * (1 - Math.exp(-dt / 0.5));       // 起步缓入 / 停下缓出
  if (running) pos += speed * BPS * dt;
  const phi = -pos * STEP;
  rig.rotation.y = phi;
  const d = phi - phiPrev; phiPrev = phi;
  L.cam.az += d; L.camGoal.az += d;                             // 保留用户拖动的偏移
  L.rig.apply(L.cam);
  if (running && speed > 0.05) {
    const t0 = now(), ahead = 0.12 * BPS * speed;
    for (const p of L.props) {
      if (p.dying) continue;
      const ap = Math.atan2(p.x, p.z);
      let pc = (((A - ap) / STEP) % 32 + 32) % 32;
      const lap = Math.floor((pos - pc) / 32) + 1; pc += lap * 32;   // 下一次过线
      if (pc - pos > ahead) continue;
      const key = p.type + ':' + p.x.toFixed(2) + ':' + lap;
      if (scheduled.has(key)) continue;
      scheduled.add(key);
      const when = t0 + (pc - pos) / (BPS * speed);
      const band = bandOf(Math.hypot(p.x, p.z));
      stage.hit({ obj: p.g, kind: p.type, band, when });
      log.push({ type: 'prop', kind: p.type, band, when: +when.toFixed(3) });
    }
    const seg = Math.floor(pos / 4);
    if (seg !== lastSeg) { lastSeg = seg; stage.segment({ ground: null, when: t0 }); log.push({ type: 'seg', seg, when: +t0.toFixed(3) }); }
  }
  stage.update(dt, now(), L.camera);
}
let tPrev = now();
const comp = L.composer, render = comp.render.bind(comp);
comp.render = (dt) => { const t = now(); frame(Math.min(0.05, t - tPrev)); tPrev = t; render(dt); };

// 4) 仪式：上弦（8 下）→ 光流 → 起转
async function windAndPlay() {
  if (running || stage.state === 'playing') { running = false; target = 0; stage.setState('idle'); return; }
  for (let i = 0; i < 8; i++) { stage.windTick(i, 8); log.push({ type: 'windTick', i, when: +now().toFixed(3) }); await sleep(150); }
  stage.windDone(); log.push({ type: 'windDone', when: +now().toFixed(3) });
  await sleep(400);
  stage.setState('playing'); running = true; target = 1;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
addEventListener('keydown', (e) => {
  if (e.code === 'Space') windAndPlay();
  if (e.code === 'KeyP') { if (stage.state === 'editing') { stage.setState('playing'); target = 1; } else if (running) { stage.setState('editing'); target = 0; } }
  if (/^Digit[1-8]$/.test(e.code)) stage.preview(+e.code.slice(5) - 1);
  if (e.code === 'Digit0') stage.preview(null);
});

// 5) 截图钩子（tools/shoot-test.mjs 用）
window.__stageTest = {
  stage, rig, L,
  reset() { running = false; target = speed = 0; pos = 0; stage.setState('idle'); stage.preview(null); L.setShot('wide'); phiPrev = 0; rig.rotation.y = 0; },
  wind(k) { for (let i = 0; i < k; i++) stage.windTick(i, 8); },
  windAndPlay,
  /** 把某样立件停在经线正下方并打一下（画面静止，便于截图） */
  poseHit(type) {
    const p = L.props.find((q) => q.type === type);
    const ap = Math.atan2(p.x, p.z);
    running = false; target = speed = 0;
    pos = ((((A - ap) / STEP) % 32) + 32) % 32;
    stage.windDone(); stage.setState('playing');
    const band = bandOf(Math.hypot(p.x, p.z));
    setTimeout(() => stage.hit({ obj: p.g, kind: p.type, band, when: now() }), 700);   // 等珠子换好地面色
    return { band, pos };
  },
  /** 镜头正对经线 */
  face() { const p = L.rig.fitWide(A + rig.rotation.y, L.cam.pol); for (const c of [L.cam, L.camGoal]) { c.az = p.az; c.dist = p.dist; c.target.copy(p.target); } },
  /** 绘制调用：stage 全关 vs 当前 */
  calls() {
    const a = L.stats().calls;
    stage.group.visible = false; stage.world.visible = false;
    const b = L.stats().calls;
    stage.group.visible = true; stage.world.visible = true;
    return { withStage: a, without: b, extra: a - b, active: stage.stats() };
  },
};

// 6) 角落里的状态
const logEl = document.getElementById('log');
setInterval(() => { const s = L.stats(); logEl.textContent = `空格 拧钥匙/停  P 编辑暂停  1–8 预亮  0 取消\nstate ${stage.state}  pos ${pos.toFixed(2)}  fps ${s.fps}  calls ${s.calls}\n${JSON.stringify(stage.stats())}`; }, 500);
export { BANDS };
