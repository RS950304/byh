// 奇观展示页。网址参数：
//   ?w=W1|W2|W3|W4|all|none   哪个奇观
//   &t=秒  &shot=wide|close|...  &quality=low|high
//   &at=秒（奇观成立的时刻，默认 2）  &off=秒（拿走的时刻，默认不拿走）  &reveal=0（不做首次发现的压暗）
//   &still=1（不做登场，直接到位）  &intro=0..1（合盖、开盖）  &tag=文字（钥匙上的小卡片）  &spin=拍（转盘起始相位偏移）
// window.__mb 与定妆页相同，另有 setWonder({ w, at, off })。任意时刻都从头重放，截图可复现。
import { createWorld } from '../world/world.js';
import { createProp } from '../world/props/index.js';
import { createBox } from '../core/state.js';
import { evaluate } from '../core/reactions.js';
import { lapSeconds, beatSeconds, turntableAngle } from '../core/sequencer.js';
import { cellKey } from '../core/grid.js';
import { createPieces } from './pieces.js';

{ const l = document.createElement('link'); l.rel = 'icon'; l.href = 'data:,'; document.head.appendChild(l); }
const q = new URLSearchParams(location.search);
const quality = q.get('quality') === 'low' ? 'low' : 'high';
const SPEED = 1, LAP = lapSeconds(SPEED), BEAT = beatSeconds(SPEED);
const opt = {
  w: q.get('w') || 'W1', at: q.get('at') ? +q.get('at') : 2, off: q.get('off') ? +q.get('off') : Infinity,
  reveal: q.get('reveal') !== '0', still: q.get('still') === '1', phase: q.get('spin') ? +q.get('spin') : 0,
};

// —— 各奇观的盒子：key 是最后放下的那一样（先没有它，at 时刻放上，奇观成立）——
const N = (kind, ring, step) => ({ kind, ring, step });
const DECOR = {
  W1: [N('bell', 1, 8), N('shroom', 3, 6), N('lamp', 2, 13), N('stone', 5, 10), N('star', 1, 26), N('bell', 5, 27), N('gift', 2, 2), N('mill', 1, 20), N('lamp', 5, 22), N('bell', 6, 13), N('shroom', 1, 30)],
  W2: [N('bell', 1, 4), N('lamp', 2, 10), N('shroom', 5, 8), N('pine', 1, 13), N('bell', 4, 12), N('gift', 1, 7), N('stone', 5, 2), N('mill', 3, 30)],
  W3: [N('bell', 1, 11), N('pine', 1, 20), N('shroom', 5, 22), N('lamp', 3, 9), N('snow', 2, 28), N('gift', 6, 27), N('bell', 4, 25), N('stone', 1, 3), N('pine', 4, 30)],
  W4: [N('bell', 1, 16), N('pine', 1, 20), N('shroom', 5, 7), N('star', 1, 8), N('bell', 4, 12), N('gift', 2, 4), N('snow', 1, 30), N('mill', 2, 11)],
};
const SETS = {
  W1: { items: [N('pond', 4, 16), N('shroom', 4, 17), N('pine', 4, 18), N('snow', 6, 18)], key: N('star', 4, 19) },
  W2: { items: [...[20, 21, 22, 23, 24].flatMap((s) => [N('pond', 3, s), N('snow', 1, s)])], key: N('star', 3, 19) },
  W3: { items: [N('star', 0, 16), N('star', 2, 16), N('star', 4, 16)], key: N('star', 6, 16) },
  W4: { items: [N('lamp', 3, 24), N('stone', 3, 25), N('pond', 3, 26), N('stone', 3, 27)], key: N('lamp', 3, 28) },
};
// 四个同时成立（查性能）：互不相邻
const ALL = [
  N('pond', 4, 2), N('shroom', 4, 3), N('pine', 4, 4), N('snow', 6, 4), N('star', 4, 5),
  ...[10, 11, 12, 13].flatMap((s) => [N('pond', 3, s), N('snow', 1, s)]), N('star', 3, 9),
  N('star', 0, 18), N('star', 2, 18), N('star', 4, 18), N('star', 6, 18),
  N('lamp', 3, 24), N('stone', 3, 25), N('pond', 3, 26), N('stone', 3, 27), N('lamp', 3, 28),
];
function boxOf(w, withKey) {
  const b = createBox();
  if (w === 'none') { b.items = DECOR.W1.map((x) => ({ ...x })); return b; }
  if (w === 'all') { b.items = withKey ? ALL.map((x) => ({ ...x })) : ALL.filter((x) => x.kind !== 'star' && x.kind !== 'lamp').map((x) => ({ ...x })); return b; }
  b.items = [...SETS[w].items, ...(withKey ? [SETS[w].key] : []), ...DECOR[w]].map((x) => ({ ...x }));
  return b;
}

const canvas = document.createElement('canvas');
canvas.style.cssText = 'width:100vw;height:100vh;display:block';
document.body.appendChild(canvas);
const world = createWorld({ canvas, quality });
let bird = null;
try { bird = createProp('bird', { quality, scale: 1, seed: 7 }); world.stage.add(bird.group); } catch (e) { console.warn('主角创建失败', e); }
let pieces = null;

function applyDerived(d, animate, delay = 0) {
  d.items.forEach((it) => {
    const topperOf = it.links && it.links.topperOf;
    if (topperOf !== undefined && topperOf !== null) {
      const pine = d.items[topperOf];
      it.links.topperKey = cellKey(pine.ring, pine.step);
      pine.links.topper = it.index;
    }
  });
  for (const pass of ['pine', null]) for (const it of d.items) {
    if ((it.kind === 'pine') !== (pass === 'pine')) continue;
    // 与相邻一方的方向（水洼、苔石用）
    pieces.setState(it.ring, it.step, it, { animate, delay });
  }
  pieces.syncBathers?.(d.items.filter((x) => x.states.includes('hotSpring')), { animate });
}

// —— 状态机：载入前 → 成立 → 拿走 ——
let phase = -1, curT = -1, lastBeat = -1, derived = null;
function hardReset() {
  if (pieces) { pieces.syncItems(createBox()); pieces.settle?.(); pieces.syncBathers?.([], { animate: false }); }
  pieces = pieces || createPieces(world, { quality });
  world.wonders.reset();
  phase = -1; curT = -1; lastBeat = -1;
}
function enter(p, t) {
  phase = p;
  const withKey = p === 1;
  const b = boxOf(opt.w, withKey);
  derived = evaluate(b);
  const animate = t > 0 && !(opt.still && p === 1);
  pieces.syncItems(b, { drop: animate });
  applyDerived(derived, animate, animate && p === 1 ? (opt.reveal ? 0.5 : 0.2) : 0);
  world.setShadowCasters(pieces.casters());
  world.wonders.set(derived.wonders, derived.items, { animate, t, topOf: (r, s, out) => pieces.get(r, s)?.prop.anchors?.top?.getWorldPosition(out) });
  if (p === 1 && animate && opt.reveal && derived.wonderIds.length) world.wonders.reveal(derived.wonderIds[0], t, { beatSeconds: BEAT });
}
function tick(t) {
  // 一小步：状态切换、拍事件、各部件更新
  if (phase < 0) enter(opt.at <= 0 ? 1 : 0, 0);
  if (phase === 0 && t >= opt.at) enter(1, Math.max(opt.at, curT < 0 ? opt.at : opt.at));
  if (phase === 1 && t >= opt.off) enter(2, opt.off);
  const nb = Math.floor(t / BEAT + 1e-6) + opt.phase;
  if (lastBeat < 0) lastBeat = nb - 1;
  for (let n = lastBeat + 1; n <= nb; n++) {
    const step = ((n % 32) + 32) % 32, bt = (n - opt.phase) * BEAT;
    for (const it of derived.items) if (it.step === step) { pieces.trigger(it.ring, it.step, 1); const p = pieces.get(it.ring, it.step); if (p) world.pulseAt(p.x, p.z, 0.9); }
    if (derived.items.some((i) => i.step === step)) world.kickLantern(1);
    world.wonders.onBeat({ beat: n, step, t: bt });
  }
  lastBeat = nb;
  const dt = curT < 0 ? 0 : Math.max(0, t - curT);
  world.setSpin(turntableAngle(t, SPEED) - (opt.phase / 32) * Math.PI * 2);
  world.update(dt, t);
  pieces.update(dt, t);
  bird?.update?.(dt, t);
  world.setPointLights(pieces.pointLights(t));
  curT = t;
}
let cTick = 0;
function frame(t) {
  if (t < curT - 1e-6 || curT < 0) {
    hardReset();
    for (let x = Math.max(0, Math.min(t, opt.at) - 1.5); x < t; x += 1 / 20) tick(x);
  } else if (t - curT > 0.1) for (let x = curT + 1 / 20; x < t; x += 1 / 20) tick(x);
  tick(t);
  world.setShadowCasters(pieces.casters());
  world.render();
}

let manualTime = null;
const t0 = performance.now();
function loop() {
  requestAnimationFrame(loop);
  if (manualTime !== null) return;
  frame((performance.now() - t0) / 1000);
}
function onResize() { world.resize(window.innerWidth, window.innerHeight); }
window.addEventListener('resize', onResize);
onResize();
if (q.get('intro') !== null) world.setTimeOfIntro(+q.get('intro'));
if (q.get('tag')) world.box.setTag(q.get('tag'));
if (q.get('shot')) world.setShot(q.get('shot'));
if (q.get('t') !== null) { manualTime = +q.get('t'); frame(manualTime); }

window.__mb = {
  ready: false, world, opt,
  setShot(name) { world.setShot(name); if (manualTime !== null) frame(manualTime); },
  setTime(s) { manualTime = s; frame(s); },
  resume() { manualTime = null; },
  setIntro(k) { world.setTimeOfIntro(k); if (manualTime !== null) frame(manualTime); },
  setWonder(o) { Object.assign(opt, o); curT = -1; if (manualTime !== null) frame(manualTime); },
  grab() { frame(manualTime ?? (performance.now() - t0) / 1000); return canvas.toDataURL('image/jpeg', 0.92); },
  wonders: () => ({ ids: derived.wonderIds, active: world.wonders.active() }),
  stats() {
    const gl = world.renderer.getContext();
    const t = manualTime ?? 5, n = 20;
    frame(t); gl.finish();
    const a = performance.now();
    for (let i = 0; i < n; i++) { world.update(0, t + i * 0.0001); world.render(); }
    gl.finish();
    const ms = (performance.now() - a) / n;
    return { ...world.stats(), frameMs: +ms.toFixed(2), quality, size: [canvas.width, canvas.height], wonders: world.wonders.stats(), ids: derived.wonderIds };
  },
};
loop();
window.__mb.ready = true;
