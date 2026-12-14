// C2 测试页：借 v2.html 的整套场景（地形、罩子、底座、后期），自己当一回「壳」：
//   - 地形：场景的粗网格 → codec3 → __v2.applyCode（和打开链接同一条还原路径）
//   - 立件：用各线真的 builder（小松 / 小灯 / 雪人 / 苔石 + D1 礼物盒、星星 + D2 铃兰），记录塞进 __v2.props，壳照常管贴地、弹出、灯光槽
//   - 求值：A 的真求值器 evaluate + diff，发 react:result（edit / undo 演首演和退回，open 直接常驻）
//   - 挂载：C1 的 fx（共用队列）→ 本线 wonders，和约定 §10 的顺序一样
//   - 假圈时钟：一圈 32 拍 12 秒，前奏 4 拍；发 song:lap、prop（礼物第一次过线带 open）、seg、answer（约定里还没有，见 C2.md）
// 打开：http://127.0.0.1:5210/src/v2/fx/wonder/test.html[?scene=lit&capture=1]
import * as THREE from 'three';
import { BUS, R_Q, STEPS } from '../../contract.js';
import { encodeBox3 } from '../../data/codec3.js';
import { evaluate, diff as rdiff } from '../../react/index.js';
import { createBus } from '../../ui/mount.js';
import { makeTree, makeMossStone, makeLamp, makeSnowman } from '../../../../lab/props.js';
import { makeGlowTexture } from '../../../../lab/textures.js';
import { buildGift } from '../../../../lab/props/gift.js';
import { buildLily } from '../../../../lab/props/lily.js';
import { buildStar } from '../../../../lab/props/star.js';
import { SCENES, propsAt, polar } from './scenes.js';

const qs = new URLSearchParams(location.search);
const CAPTURE = qs.has('capture');

// —— 1) v2 的壳页面 ——
{
  const html = await (await fetch('/v2.html')).text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const st of doc.querySelectorAll('style')) document.head.append(st.cloneNode(true));
  for (const el of [...doc.body.children].reverse()) if (el.tagName !== 'SCRIPT') document.body.prepend(document.importNode(el, true));
  if (CAPTURE) document.body.classList.add('capture');
}
// 壳现在自己会挂 look / fx / wonders（在它自己的总线上）：测试页要自己挂，所以让壳跳过这三条线
{
  const u = new URL(location.href);
  const st = new Set((u.searchParams.get('stub') || '').split(',').filter(Boolean));
  for (const k of ['look', 'fx', 'wonders']) st.add(k);
  u.searchParams.set('stub', [...st].join(','));
  history.replaceState(null, '', u);
}
await import('/src/v2/main.js');
await new Promise((r) => { const f = () => (window.__v2 && window.__v2.ready ? r() : setTimeout(f, 50)); f(); });
const V = window.__v2;
const renderer = await new Promise((res) => { const prev = V.scene.onBeforeRender; V.scene.onBeforeRender = (r) => { V.scene.onBeforeRender = prev; res(r); }; });

// —— 2) 立件 builder ——
const texLoader = new THREE.TextureLoader();
const leafTex = await texLoader.loadAsync(new URL('../../../../lab/tex/leaf_pine_1k.png', import.meta.url).href);
leafTex.colorSpace = THREE.SRGBColorSpace; leafTex.anisotropy = 4;
const glowTex = makeGlowTexture();
const bandOf = (r) => Math.max(0, Math.min(7, Math.floor(((6.6 - r) / 5.6) * 8)));
const MAKERS = {
  tree: () => makeTree(leafTex, 3, { density: 1, scale: 0.8, snowTop: 0.75 }),   // F 定稿：0.8 倍、雪顶 0.75
  stone: () => makeMossStone(5),
  lamp: () => makeLamp(glowTex),
  snowman: () => makeSnowman(),
  gift: (p) => buildGift({ palette: (p.step + bandOf(p.r)) % 3 }),
  lily: () => buildLily({ seed: 3 }),
  star: () => buildStar({ glowTex }),
};

// —— 3) ctx（约定 §10 的形状）——
const clock = { now: performance.now() / 1000, pos: 0, playing: false, bps: 32 / 12, B0: 0, lap: null, sent: new Set(), opened: new Set(), segAt: 0 };
const bus = createBus();
const live = () => V.props.filter((p) => !p.dying);
const ctx = {
  THREE, renderer, scene: V.scene, camera: V.camera, rt: null, caseRig: V.caseRig, terrain: V.terrain, stage: V.stage, audio: V.audio,
  music: null, whenMusic() {}, bus, look: null, LOW: V.LOW, mobile: false, capture: CAPTURE, flags: { eve: qs.has('eve') },
  props: { list: live, byId: (id) => V.props.find((p) => p.id === id && !p.dying) || null },
  getBase: () => curBase, getResult: () => curResult, now: () => clock.now, pos: () => clock.pos,
};
let fxMod = null, wMod = null, lookMod = null;
if (!qs.has('nolook')) { try { lookMod = (await import('../../look.js')).init(ctx); ctx.look = lookMod; } catch (e) { console.warn('[c2 test] look 挂载失败', e); } }
try { fxMod = (await import('../index.js')).init(ctx); } catch (e) { console.warn('[c2 test] C1 fx 挂载失败，用 wonders 自己的兜底', e); }
wMod = (await import('./index.js')).init(ctx);
window.__c2 = { ctx, get fx() { return ctx.fx; }, wonders: wMod };

// —— 4) 每帧：模块更新挂在场景的 onBeforeRender（和画面同一帧）；手动模式（截图）时不在这里推进 ——
let lastT = performance.now(), manual = false;
V.scene.onBeforeRender = () => {
  const t = performance.now(), dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
  if (manual) return;
  tickClock(dt);
  updateModules(dt);
};
function updateModules(dt) {
  if (lookMod && lookMod.update) lookMod.update(dt, clock.now, clock.pos);
  if (fxMod) fxMod.update(dt, clock.now, clock.pos);
  wMod.update(dt, clock.now, clock.pos);
}

// —— 5) 场景 ——
let sceneName = null, stepK = 0, curResult = null, curBase = null, curGrid = null;
function addProp(q) {
  const [x, z] = polar(q.step, q.r);
  const g = MAKERS[q.kind](q);
  g.userData.type = g.userData.type || q.kind;
  g.rotation.y = q.yaw || 0;
  g.position.set(x, V.terrain.height(x, z), z);
  V.scene.add(g);
  V.props.push({ id: q.id, type: q.kind, g, x, z, r: q.r, step: q.step, band: bandOf(q.r), yaw: q.yaw || 0, t: 1, dying: false });
}
function removeProp(id) {
  const i = V.props.findIndex((p) => p.id === id);
  if (i < 0) return;
  const p = V.props[i];
  V.scene.remove(p.g); V.props.splice(i, 1);
  bus.emit(BUS.PROP_REMOVE, { id, kind: p.type });
}
function syncProps(list) {
  const want = new Map(list.map((p) => [p.id, p]));
  for (const p of [...V.props]) if (!want.has(p.id)) removeProp(p.id);
  for (const q of list) if (!V.props.some((p) => p.id === q.id)) addProp(q);
}
function evaluateNow(cause) {
  const props = live().map((p) => ({ id: p.id, kind: p.type, step: p.step, rq: Math.round(p.r / R_Q), yaw: 0 }));
  curBase = { grid: V.quantize(), props };
  const prev = curResult;              // 换场景也带上一份：C1 才知道哪些实例没了
  const res = evaluate(curBase);
  const d = rdiff(prev, res);
  curResult = res;
  bus.emit(BUS.RESULT, { result: res, diff: d, prev, cause });
  log();
  return res;
}
function loadScene(name, k = 0, cause = 'open', force = false) {
  const sc = SCENES[name];
  if (!sc) return;
  if (name !== sceneName || force) {
    sceneName = name;
    curGrid = sc.grid();
    for (const p of [...V.props]) removeProp(p.id);
    V.applyCode(encodeBox3({ grid: curGrid, props: [], speed: 1 }));
    clock.opened.clear();
    for (const [id] of wMod.W.gifts.opened) wMod.rewrap(id);
    frame(sc.shot);
  }
  stepK = Math.max(0, Math.min(sc.steps.length - 1, k));
  syncProps(propsAt(sc, stepK));
  V.settle();
  evaluateNow(cause);
  renderButtons();
}
function next() { const sc = SCENES[sceneName]; if (stepK < sc.steps.length - 1) { stepK++; syncProps(propsAt(sc, stepK)); evaluateNow('edit'); } }
function prev() { const sc = SCENES[sceneName]; if (stepK > 0) { stepK--; syncProps(propsAt(sc, stepK)); evaluateNow('undo'); } }

// —— 6) 机位（世界坐标 → 盒子坐标：camera.js 的参数是盒子坐标，整体再转 α）——
function frame(shot) {
  if (!shot) return;
  const a = V.alpha, t = new THREE.Vector3(...shot.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), -a);
  for (const c of [V.cam, V.camGoal]) { c.az = shot.az - a; c.pol = shot.pol; c.dist = shot.dist; c.target.copy(t); }
}

// —— 7) 假圈时钟 ——
const BEAT = (2 * Math.PI) / STEPS;
function setLap(k, when = clock.now) {
  clock.lap = k;
  if (lookMod && lookMod.setNight && !clock.playing) lookMod.setNight(k, 1);   // 截图：夜色直接到位
  bus.emit(BUS.LAP, { lap: k, laps: 4, when });
  bus.emit(BUS.MUSIC, { type: 'lap', lap: k, laps: 4, when });
}
function play() {
  clock.playing = true; clock.B0 = clock.pos + 4; clock.sent.clear(); clock.lap = null;
  bus.emit(BUS.SONG_START, { laps: 4 });
  V.stage.setState && V.stage.setState('playing');
}
function stop() {
  clock.playing = false; clock.lap = null;
  bus.emit(BUS.MUSIC, { type: 'end', when: clock.now });
  bus.emit(BUS.SONG_END, { when: clock.now });
  if (lookMod && lookMod.setNight) lookMod.setNight(0, 1);
  V.stage.setState && V.stage.setState('idle');
}
function emitProp(p, when) {
  const ev = { type: 'prop', id: p.id, kind: p.type, band: p.band, step: p.step, when };
  if (p.type === 'gift' && !clock.opened.has(p.id)) {
    clock.opened.add(p.id);
    const g = curResult && curResult.gifts.find((q) => q.id === p.id);
    Object.assign(ev, { open: true, content: g ? g.content : 'confetti' });
  }
  bus.emit(BUS.MUSIC, ev);
  if (V.stage.hit) V.stage.hit({ obj: p.g, kind: p.type, band: p.band, when, id: p.id });
  if (clock.lap === 2) bus.emit(BUS.MUSIC, { type: 'answer', when: when + 0.55 });
}
function tickClock(dt) {
  clock.now += dt;
  if (!clock.playing) return;
  clock.pos += clock.bps * dt;
  V.spinTo(clock.pos);
  const rel = clock.pos - clock.B0, lap = rel < 0 ? null : Math.floor(rel / 32);
  if (lap != null && lap !== clock.lap) { if (lap >= 4) { stop(); return; } setLap(lap); }
  const ahead = clock.pos + 0.13 * clock.bps;
  for (const p of live()) {
    for (let m = Math.floor(clock.pos / 32) - 1; m <= Math.floor(ahead / 32) + 1; m++) {
      const c = p.step + 32 * m;
      if (c <= clock.pos || c > ahead) continue;
      const key = `${p.id}:${m}`;
      if (clock.sent.has(key)) continue;
      clock.sent.add(key);
      emitProp(p, clock.now + (c - clock.pos) / clock.bps);
    }
  }
}
function crossAll() { let k = 0; for (const p of live()) emitProp(p, clock.now + 0.05 + 0.12 * k++); }

// —— 8) 截图用：手动推进（固定步长，不靠真实帧）——
function advance(sec, dt = 1 / 60) {
  manual = true;
  for (let t = 0; t < sec - 1e-9; t += dt) { tickClock(dt); updateModules(dt); }
}
/** 推进到某条实例开始首演（C1 的 phaseOf = 'playing'），最多 max 秒；返回用了多少秒 */
function advanceUntil(key, phase = 'playing', max = 20, dt = 1 / 60) {
  manual = true;
  let t = 0;
  while (t < max && !(ctx.fx && ctx.fx.phaseOf && ctx.fx.phaseOf(key) === phase)) { tickClock(dt); updateModules(dt); t += dt; }
  return +t.toFixed(2);
}

// —— 界面 ——
const $ = (s) => document.querySelector(s);
function renderButtons() {
  $('#c2scenes').innerHTML = Object.entries(SCENES).map(([k, s]) => `<button data-s="${k}" class="${k === sceneName ? 'on' : ''}" title="${s.label}">${k}</button>`).join('') + ` <span class="k">步 ${stepK + 1}/${SCENES[sceneName]?.steps.length || 0}</span>`;
}
function log() {
  const r = curResult;
  if (!r) return;
  const st = wMod.stats(), fs = ctx.fx && ctx.fx.stats ? ctx.fx.stats() : {};
  $('#c2log').textContent = [
    `${sceneName}：${SCENES[sceneName].label}`,
    `反应 ${r.reactions.map((x) => x.key).join(' ')}`,
    `奇观 ${r.wonders.map((w) => `${w.key}/${w.variant}${w.top ? '*' : ''}`).join(' ') || '—'}`,
    `差一点 ${r.near.map((n) => n.key).join(' ') || '—'}`,
    `礼物 ${r.gifts.map((g) => `${g.id}→${g.content}`).join(' ') || '—'}`,
    `C2 绘制 ${st.calls} 次 · 光点 ${st.sprites} · 光池 ${st.pools} · 圈 ${st.lap == null ? '不放' : st.lap + 1}`,
    `C1 队列 ${fs.queue ?? '-'} 在演 ${fs.playing ?? '-'}`,
  ].join('\n');
}
setInterval(log, 500);
document.addEventListener('click', (e) => {
  const b = e.target.closest('#c2 button');
  if (!b) return;
  if (b.dataset.s) return loadScene(b.dataset.s, 0, 'open');
  const a = b.dataset.a;
  if (a === 'next') next();
  else if (a === 'prev') prev();
  else if (a === 'resident') loadScene(sceneName, SCENES[sceneName].steps.length - 1, 'open');
  else if (a === 'play') play();
  else if (a === 'stop') stop();
  else if (a.startsWith('lap')) { if (a === 'lapn') stop(); else setLap(+a.slice(3)); }
  else if (a === 'answer') bus.emit(BUS.MUSIC, { type: 'answer', when: clock.now });
  else if (a === 'cross') crossAll();
  else if (a === 'unwrap') { for (const p of live()) if (p.type === 'gift') { clock.opened.add(p.id); wMod.unwrap(p.id); } }
  else if (a === 'rewrap') { clock.opened.clear(); for (const p of live()) if (p.type === 'gift') wMod.rewrap(p.id); }
  else if (a === 'seen') ctx.fx && ctx.fx.resetSeen && ctx.fx.resetSeen();
});

loadScene(qs.get('scene') && SCENES[qs.get('scene')] ? qs.get('scene') : 'lit', +(qs.get('step') || 0), 'open');
Object.assign(window.__c2, {
  ready: true, SCENES, loadScene, next, prev, play, stop, setLap, crossAll, advance, advanceUntil, frame, evaluateNow,
  answer: (when = clock.now) => bus.emit(BUS.MUSIC, { type: 'answer', when }),
  emitProp: (id) => { const p = live().find((q) => q.id === id); if (p) emitProp(p, clock.now + 0.02); },
  setManual: (m) => { manual = m; },
  get result() { return curResult; }, get clock() { return clock; },
  stats: () => ({ wonders: wMod.stats(), fx: ctx.fx && ctx.fx.stats ? ctx.fx.stats() : null, page: V.stats() }),
  grab: (q = 0.92) => V.grab(q),
});
