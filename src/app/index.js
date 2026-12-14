// 正式入口：能摆、能响、能看到反应。接口说明见 docs/app-api.md。
// 网址参数：?quality=low|high  ?preset=<现成盒子或曲子 id>  ?capture=1（不等手势、静音、图鉴只在内存里）
import * as THREE from 'three';
import { createWorld } from '../world/world.js';
import { createAudio } from '../audio/index.js';
import { createProp } from '../world/props/index.js';
import { createBox, placeItem, removeItem, moveItem, addWire, setSpeed, setScale, setTheme, themeOf, validateBox, itemAt } from '../core/state.js';
import { evaluate, RULES } from '../core/reactions.js';
import { wonderProgress } from '../core/wonder-progress.js';
import { schedule } from '../core/sequencer.js';
import { readyBox, songBox, READY_BOXES, SONGS } from '../core/presets.js';
import { cellToLocal, cellKey, ringRadius, RINGS, STEPS } from '../core/grid.js';
import { ITEMS, MAX_ITEMS } from '../core/items.js';
import { createClock } from './clock.js';
import { createPlayer } from './player.js';
import { createPieces, propScale, festiveScale } from './pieces.js';
import { createRelay } from './relay.js';
import { createMarks } from './marks.js';
import { createEditor } from './editor.js';
import { createViewCtl } from './viewctl.js';
import { createJournal } from './journal.js';
import { EXAMPLES, NEAR_LINE } from './texts.js';
import { toTrigger, adapterStats } from './sound-adapter.js';
import { createUI } from '../ui/ui.js';
import { calmPage, watchContext, createSlowWatch } from './guard.js';
import { initGift } from '../gift/index.js';

const q = new URLSearchParams(location.search);
const capture = q.get('capture') === '1';
const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
const quality = q.get('quality') === 'low' ? 'low' : q.get('quality') === 'high' ? 'high' : coarse ? 'low' : 'high';

const canvas = document.createElement('canvas');
canvas.className = 'mb-canvas';
document.body.appendChild(canvas);

calmPage();
let world;
try { world = createWorld({ canvas, quality }); } catch (e) {
  canvas.remove();
  window.__boot?.say('webgl', 0);
  throw e;                                 // 后面全都要用它，到此为止
}
const audio = createAudio();
const clock = createClock();
const journal = createJournal({ persist: !capture || q.get('journal') === 'persist' });
const pieces = createPieces(world, { quality });
const marks = createMarks(world, { quality });
const relay = createRelay(world, { quality });

// 中央主角（建模丙的 bird.js）。不存在时跳过。可选钩子见 docs/app-api.md
let actor = null;
try { actor = createProp('bird', { quality, scale: 1, seed: 7 }); } catch (e) { console.error('[app] 主角创建失败', e); }
if (actor) world.stage.add(actor.group);
/** 主角动作：优先走 bird.js 的 play(name, opts)；没有就退到 lookAt / trigger。x、z 为世界（= 舞台本地）坐标 */
function act(name, o = {}) {
  if (!actor) return;
  if (name === 'lookAt') { actor.play?.('gaze', { ...gazeOf(o), hold: o.hold }); return; }
  if (typeof actor.play === 'function') { actor.play(name, o); return; }
  if (name === 'look' || name === 'place' || name === 'react') actor.lookAt?.(o.x, o.z);
  else if (name === 'beat') actor.trigger?.(o.amp ?? 1);
}

/**
 * act('lookAt', …)：看向手指。三种给法：sx、sy 屏幕 CSS 像素；x、z 世界坐标；dir −1（左）..1（右）。hold 看多久后回正（默认 0.8 秒）。
 * 可以每帧调（手指一直在动），转头是连续的
 */
const gazeV = new THREE.Vector3();
function gazeOf(o) {
  if (o.sx !== undefined) {
    actor.group.getWorldPosition(gazeV);
    gazeV.y += 0.9;
    const b = toScreen(gazeV), u = Math.min(window.innerWidth, window.innerHeight) * 0.36;
    const c = (x) => Math.max(-1, Math.min(1, x));
    return { yaw: c((o.sx - b.x) / u) * 1.1, up: ((y) => y * (y > 0 ? 0.35 : 0.06))(c((b.y - (o.sy ?? b.y)) / u)) };      // 往下看收着点，低头太多全景里脸就没了
  }
  if (o.x !== undefined) return { yaw: Math.atan2(o.x, o.z ?? 0), up: 0 };
  return { yaw: Math.max(-1, Math.min(1, o.dir || 0)) * 1.0, up: 0 };
}

// ============ 盒子状态 ============
let box = createBox();
let derived = evaluate(box);
let plan = schedule(box, derived);
let kind = null, tool = null, labels = false;
const hist = { stack: [box], i: 0, sid: null };
let strokeSeq = 0;

const WONDER_STATES = new Set(['festiveTree', 'aurora', 'meteor', 'hotSpring']);
const BODY_WONDER = new Set(['festiveTree', 'hotSpring']);      // 东西自己会换形的奇观
const sig = (d, noWonder = false) => (d ? `${d.form}|${d.states.filter((s) => !noWonder || !WONDER_STATES.has(s)).sort().join(',')}|${d.pop || ''}` : '');
const keyOf = (it) => `${it.ring}:${it.step}`;

// ============ 对外的订阅（礼物流程等） ============
const boxCbs = new Set(), frameCbs = new Set(), warmCbs = new Set(), modeCbs = new Set(), replaceCbs = new Set();
let mode = 'make';          // 'make' 制作 | 'gift' 收礼（输入、托盘、编辑标记全关）
function emitBox() { for (const cb of boxCbs) { try { cb(structuredClone(box)); } catch (e) { console.error('[app] onBoxChange 回调出错', e); } } }
const subscribe = (set, cb) => { set.add(cb); return () => set.delete(cb); };

// ============ 时间与动作队列（同一个时钟） ============
const actions = [];        // [{ at, fn }]，应用时间
const later = (d, fn) => actions.push({ at: clock.now() + d, fn });
/** 立即 / 稍后响：解锁后排在音频时钟上，与画面同一时刻 */
function soundAt(d) {
  if (!audio.unlocked) return undefined;
  return clock.hasAudio ? Math.max(audio.now(), clock.toAudio(clock.now() + d)) : audio.now() + d;
}
function playEvent(e, d = 0, o = {}) {
  if (!e || !audio.unlocked) return;
  audio.trigger({ ...toTrigger(e, player.beatSec, { noEcho: true, noDrone: true, ...o }), when: soundAt(d) });
}
const lampEvent = (p, i) => p.events.find((e) => e.item === i && e.source === 'lamp');

// ============ 播放头：画面事件 ============
const tmpV = new THREE.Vector3();
function worldPosOf(p) { tmpV.set(p.x, 0.3, p.z); return world.turntable.localToWorld(tmpV); }
function onVisual(evs, n, beatSec, mul = 1) {
  let lampHit = null;
  for (const e of evs) {
    const s = (e.source === 'lamp' ? 1 : e.source === 'wire' ? 0.85 : 0.5) * mul;
    const p = pieces.get(e.ring, e.step);
    if (!p) continue;
    // 泉眼自鸣：水洼道具有专门的 chime（大水珠落下、水冠跳起）
    pieces.hit(p, s, { self: e.source === 'self' });
    if (n != null && e.mods.echo) blowMills(e.item, p, beatSec);
    world.pulseAt(p.x, p.z, Math.min(1, s));
    if (e.source === 'lamp') lampHit = p;
    if (n == null) continue;            // 回声不再沿线跑
    for (const w of plan.wires) {
      if (w.from === e.item) pieces.runWire(plan.wires.indexOf(w), w.delay * beatSec);
    }
  }
  if (lampHit && n != null) {
    world.kickLantern(1);
    const w = worldPosOf(lampHit);
    act('look', { x: w.x, z: w.z, hold: 0.34, back: 0.4, hit: true });
  }
}
/** N9：邻居响的那一刻，风车朝它吹一口，碎屑按邻居的属性配色，飘两拍 */
const DEBRIS = [
  ['warm', { color: '#F08A3C', shape: 'spark', count: 5 }],
  ['water', { color: '#8FD9C9', shape: 'ring', count: 5 }],
  ['cold', { color: '#E4EDFB', shape: 'dot', count: 7 }],
  ['light', { color: '#FFE08A', shape: 'star', count: 5 }],
  ['live', { color: '#FFF3DC', shape: 'petal', count: 6 }],
  ['stone', { color: '#E3D5C3', shape: 'dot', count: 6 }],
  ['secret', { color: '#F0705A', shape: 'petal', count: 5 }],
];
function blowMills(i, p, beatSec) {
  const d = derived.items[i];
  if (!d) return;
  const hit = d.form === 'ice' && d.attrs.includes('light') ? DEBRIS[3] : DEBRIS.find(([a]) => d.attrs.includes(a));
  const opt = hit ? hit[1] : { color: '#E4EDFB', shape: 'dot', count: 5 };
  for (const j of d.partners.N9 || []) {
    const m = box.items[j] && pieces.get(box.items[j].ring, box.items[j].step);
    m?.prop.blow?.([p.x, p.z], { ...opt, seconds: 2 * beatSec });
  }
}
const stepOf = (n) => ((n % STEPS) + STEPS) % STEPS;
function wonderBeat(n) { world.wonders.onBeat({ beat: n, step: stepOf(n), t: player.beatTime(n) }); }
// 啾啾的底色表情：慢速档不停地转满两圈，陶醉；一动手、停下、换速度就回到平常
let moodBeats = 0, mood = 'normal';
function setMood(m) { if (m !== mood) { mood = m; actor?.setMood?.(m); } }
function resetMood() { moodBeats = 0; setMood('normal'); }
function onBeat(n) {
  act('beat', { beat: n, speed: box.speed });
  wonderBeat(n);
  if (box.speed !== 0 || view.on) resetMood(); else if (++moodBeats > 2 * STEPS) setMood('blissful');
}
function panOf(e) {
  if (e.source === 'lamp') return -0.35;   // 提灯在 8 点，镜头左侧
  const p = pieces.get(e.ring, e.step);
  if (!p) return 0;
  return Math.max(-0.8, Math.min(0.8, worldPosOf(p).x / 9));
}
const player = createPlayer({ clock, audio, onVisual, onBeat, onFarBeat: wonderBeat, panOf });
player.setPlan(plan);

// ============ 编辑机位 ============
const view = createViewCtl({
  world, player, clock,
  onChange: () => { ui.refresh(); editor.refresh(); },
});
let peek = false;            // 半推着：点过空地、选中过盘上的东西、拖着放完（到「听听看」、Esc、取消托盘里的选中为止）
/** 选中的东西或工具变了：进 / 出编辑机位。拿着东西或工具全推，只是看看、选中盘上的东西半推 */
function syncView() {
  if (mode !== 'make') { peek = false; view.exit(); return; }
  if (kind || tool) view.enter({ forWire: tool === 'wire' }); else if (peek) view.enter({ half: true }); else view.exit();
}
/** 第一次进「自己摆」：手势示意（托盘图标 → 盘面），一次性 */
function gestureHint() {
  if (capture && q.get('gesture') !== '1') return;
  if (journal.data.ui.gestureShown) return;
  later(1.4, () => {
    if (mode !== 'make' || journal.data.ui.gestureShown || kind || tool || view.on) return;
    journal.setUi('gestureShown', true);
    const p = toScreen(new THREE.Vector3(0.4, 0, 5.2));
    ui.gesture('bell', p.x, p.y);
  });
}

// ============ 反应表演的编排 ============
/** core 只在星星一侧记 links.topperOf；小松道具要在自己一侧看到 links.topper（pine.js 顶部说明）。在副本上补上反向链接 */
function enrichLinks(D) {
  for (const d of D.items) {
    if (d.links && d.links.topperOf !== undefined && d.links.topperOf !== null) {
      const pine = D.items[d.links.topperOf];
      if (pine && (pine.links.topper === undefined || pine.links.topper === null)) pine.links = { ...pine.links, topper: d.index };
    }
  }
}
/** 道具要的方向与倒影形状：partnerDirs（转盘本地，从本物指向最近的那位邻居）、reflectKind；星星补上小松的 cellKey */
function enrichDirs(D) {
  for (const d of D.items) {
    const c = cellToLocal(d.ring, d.step);
    const dirs = {}, dists = {};
    for (const [rule, list] of Object.entries(d.partners || {})) {
      let best = null, bd = 1e9;
      for (const j of list) {
        const q = D.items[j]; if (!q) continue;
        const e = cellToLocal(q.ring, q.step);
        const dist = Math.hypot(e.x - c.x, e.z - c.z);
        if (dist < bd - 1e-6) { bd = dist; best = [e.x - c.x, e.z - c.z]; }
      }
      if (best) { dirs[rule] = best; dists[rule] = bd; }
    }
    // 倒影、映光朝向真正的光源
    const li = d.links && d.links.reflects;
    if (li !== undefined && li !== null && D.items[li]) {
      const q = D.items[li], e = cellToLocal(q.ring, q.step);
      if (d.states.includes('reflection')) dirs.N12 = [e.x - c.x, e.z - c.z];
      d.reflectKind = q.kind === 'star' ? 'star' : q.kind === 'lamp' ? 'lamp' : 'dot';
    }
    d.partnerDirs = dirs;
    d.partnerDist = dists;
    if (d.links && d.links.topperOf !== undefined && d.links.topperOf !== null) {
      const pine = D.items[d.links.topperOf];
      if (pine) d.links = { ...d.links, topperKey: cellKey(pine.ring, pine.step) };
    }
  }
}
const dirSig = (d) => JSON.stringify([d.partnerDirs, d.reflectKind || '', d.links?.topperKey ?? null]);
/** 奇观：树尖与尺度跟着真道具走 */
const wonderOpts = {
  topOf: (r, st, out) => { const top = pieces.get(r, st)?.prop.anchors?.top; return top ? top.getWorldPosition(out) : null; },
  scaleOf: (ring, d) => (d && d.states && d.states.includes('festiveTree') ? festiveScale(ring) : propScale(ring)),
};
function syncWonders(o = {}) { world.wonders.set(derived.wonders, derived.items, { animate: false, t: clock.now(), ...wonderOpts, ...o }); }
const springCells = () => derived.items.filter((d) => d.states.includes('hotSpring') && d.form === 'pond');
/** 全部直接到位：小松先、星星后（星星要读树尖的位置） */
function setAllStates() {
  const order = box.items.map((_, i) => i).sort((a, b) => (box.items[a].kind === 'star') - (box.items[b].kind === 'star'));
  for (const i of order) pieces.setState(box.items[i].ring, box.items[i].step, derived.items[i], { animate: false });
  pieces.syncBathers(springCells(), { animate: false });
}
/** 这样东西在 D 里由 exclude 之外的反应带来的变化，最早发生在第几步；没有自己的反应时看它最早给谁帮了忙 */
function depthOf(D, i, exclude) {
  const evs = D.events.filter((e) => e.target === i && !(exclude && exclude.has(e.rule)));
  if (evs.length) return Math.min(...evs.map((e) => e.depth));
  const asPartner = D.events.filter((e) => e.partners.includes(i));
  return asPartner.length ? Math.min(...asPartner.map((e) => e.depth)) : 0;
}

/** 逐格传导的那一跳：从施加方到承受方飞一小团（热、光、水、冷），落到时承受方刚好开始变。画面上「一格一格推过去」主要靠它 */
const RELAY_OF = { N7: 'warm', N1: 'warm', N6: 'warm', N5: 'light', N8: 'light', N12: 'light', N3: 'water', N11: 'water', N2: 'cold', N4: 'cold', N9: 'wind' };
let lastChain = [];
const depthIn = (D, j, kind) => D.events.reduce((m, e) => (e.target === j && RELAY_OF[e.rule] === kind ? Math.min(m, e.depth) : m), 99);
const sourceDepth = (j, kind) => depthIn(derived, j, kind);
/** slotDelay(depth)：第几步排在第几秒。同一样东西身上的后一步（如先冻住、再映光）按它自己的那一步走 */
function relayTo(c, prevD, delay, interval, slotDelay) {
  if (!c.gain && !c.isNew) return;
  const d = derived.items[c.i], old = c.j !== null ? new Set(prevD.items[c.j].reactions) : new Set();
  const b = cellToLocal(d.ring, d.step);
  const seen = new Set();
  for (const e of derived.events) {
    const kind = e.target === c.i && !old.has(e.rule) ? RELAY_OF[e.rule] : null;
    if (!kind || seen.has(kind)) continue;
    // 最近的那位施加方；自己也是这一步之后才变成热 / 光 / 水的不算
    let from = null, bd = 1e9;
    for (const j of e.partners) {
      const q = derived.items[j]; if (!q) continue;
      const sd = sourceDepth(j, kind);
      if (sd !== 99 && sd >= e.depth) continue;
      const a = cellToLocal(q.ring, q.step), dist = Math.hypot(a.x - b.x, a.z - b.z);
      if (dist < bd - 1e-6) { bd = dist; from = { x: a.x, z: a.z, ring: q.ring, kind: q.kind, form: q.form }; }
    }
    if (!from || (from.kind === 'star' && d.kind === 'pine')) continue;      // 星星自己会跳过去
    seen.add(kind);
    const at = Math.max(delay, slotDelay(e.depth));
    relay.add({ kind, from, to: { x: b.x, z: b.z, ring: d.ring, kind: d.kind, form: d.form }, t0: clock.now() + Math.max(0, at - interval * 0.5), dur: interval * 1.15 });
  }
}

// —— 因果连线 ——
const POP_ATTR = { snowman: 'cold', confetti: 'light', sprout: 'live', paperBoat: 'water', gingerbread: 'warm', balloon: 'wind', clayBird: 'stone' };
const LINK_OF = { ...RELAY_OF, N11: 'stone' };
const linkKind = (e, D) => (e.rule === 'N10' ? POP_ATTR[D.items[e.target].pop] || 'live' : LINK_OF[e.rule] || 'light');
const cellOf = (D, i) => { const d = D.items[i], c = cellToLocal(d.ring, d.step); return { x: c.x, z: c.z, ring: d.ring, step: d.step, kind: d.kind, form: d.form }; };
/**
 * 一条反应里真正起作用的那一位：partners 是全部满足条件的邻居，这里只挑一位。
 * 先去掉「自己也是这一步之后才带上这个属性」的；再优先这次编辑里新出现、或刚变了样的（changed(j)）；最后取最近的
 */
function causeOf(e, D, changed = null) {
  const t = cellOf(D, e.target), kind = RELAY_OF[e.rule];
  const dist = (j) => { const c = cellOf(D, j); return Math.hypot(c.x - t.x, c.z - t.z); };
  let list = kind ? e.partners.filter((j) => { const sd = depthIn(D, j, kind); return sd === 99 || sd < e.depth; }) : e.partners;
  if (!list.length) list = e.partners;
  if (e.rule === 'N10') {                                   // core：取最近的；一样近时按属性顺序，蹦出物就是那一位的属性
    const dm = Math.min(...list.map(dist)), a = POP_ATTR[D.items[e.target].pop];
    list = list.filter((j) => dist(j) - dm < 1e-9);
    const same = list.filter((j) => D.items[j].attrs.includes(a));
    if (same.length) list = same;
  } else if (e.rule === 'N12' && e.partners.includes(D.items[e.target].links.reflects)) list = [D.items[e.target].links.reflects];
  else if (changed) { const f = list.filter(changed); if (f.length) list = f; }
  return list.reduce((a, j) => (a < 0 || dist(j) < dist(a) - 1e-6 ? j : a), -1);
}
/** 这次编辑带来的反应逐段画线，失去的反应反向缩回。at(e)：这条反应的承受方从第几秒开始变 */
function drawLinks(prevD, fresh, at, lossAt, T0) {
  const k = (D, e) => { const t = D.items[e.target]; return `${e.rule}:${t.kind}:${t.ring}:${t.step}`; };
  const cell = (d) => `${d.kind}:${d.ring}:${d.step}`;
  const oldE = new Map(prevD.events.map((e) => [k(prevD, e), e])), newE = new Set(derived.events.map((e) => k(derived, e)));
  const oldS = new Map(prevD.items.map((d) => [cell(d), sig(d, true)])), newS = new Map(derived.items.map((d) => [cell(d), sig(d, true)]));
  const gains = derived.events.filter((e) => {
    const o = oldE.get(k(derived, e));
    if (!o) return true;
    if (e.rule === 'N10') return prevD.items[o.target].pop !== derived.items[e.target].pop;
    return e.rule === 'N9' && e.partners.length > o.partners.length;        // 多一架风车，多一声回声
  }).sort((a, b) => a.depth - b.depth).slice(0, 16);
  const out = gains.map((e) => {
    const j = causeOf(e, derived, (i) => oldS.get(cell(derived.items[i])) !== sig(derived.items[i], true));
    const big = fresh.includes(e.rule), draw = big ? 1 : 0.5;
    return { kind: linkKind(e, derived), rule: e.rule, from: cellOf(derived, j), to: cellOf(derived, e.target), t0: T0 + Math.max(0, at(e)), draw, big, hold: big ? 1.6 : 0.6 };
  });
  // 连锁时前一段留着等后一段：同一时刻一起淡出
  const last = out.length ? Math.max(...out.map((l) => l.t0 + l.draw + l.hold)) : 0;
  for (const l of out) relay.link({ ...l, end: last - l.t0 });
  for (const e of prevD.events) {
    if (newE.has(k(prevD, e))) continue;
    const j = causeOf(e, prevD, (i) => newS.get(cell(prevD.items[i])) !== sig(prevD.items[i], true));
    relay.link({ kind: linkKind(e, prevD), rule: e.rule, from: cellOf(prevD, j), to: cellOf(prevD, e.target), t0: T0 + lossAt(e), draw: 0.5, end: 1.1, reverse: true });
  }
}

/** 主角的底色情绪，顺序同 core 的 THEMES（评审汇总 4.4、props-api「主角」） */
const THEME_MOOD = ['dance', 'cozy', 'curious', 'sleepy'];
/**
 * 天气：盒子的 theme 交给画面层（载入当帧到位，编辑与撤销重做时过渡），主角换上这种天气的情绪。
 * 每次都交，不自己记上一次：礼物流程也可能直接换过画面
 */
function applyTheme(animate, loaded) {
  const th = themeOf(box);
  const r = world.setTheme?.(th, { animate });
  const changed = r ? r.changed : false;
  if (changed) pieces.relift?.();
  if (changed || loaded) actor?.setMood?.(box.items.length || changed ? THEME_MOOD[th] : null);       // 刚打开的空盒子：平常的样子
}

/**
 * 盒子变了：重新求值、同步实例、和上一次的派生状态做差，按传导顺序逐格表演。
 * mode: 'edit' 用户编辑 | 'undo' 撤销重做 | 'load' 载入（直接到位、不记图鉴）| 'show' 收礼时的表演
 * demo：图鉴回放的小例子（不记图鉴、不通知订阅者、放慢）
 */
function applyBox(nb, { mode = 'edit', placed = null, removed = false, demo: isDemo = false } = {}) {
  restoreReplay();
  const prevBox = box, prevD = derived, prevPlan = plan;
  box = nb;
  derived = evaluate(box);
  plan = schedule(box, derived);
  enrichLinks(derived);
  enrichDirs(derived);
  player.setPlan(plan);
  pieces.setTempo(player.beatSec, player.beatTime(0));
  pieces.syncItems(box, { drop: mode !== 'load' });
  pieces.syncWires(box, plan.wires.map((w) => w.delay));
  audio.setWarmReverb(!!derived.reverb);
  applyTheme(mode !== 'load', mode === 'load');

  if (mode === 'load') {
    world.wonders.reset();
    relay.clear();
    setAllStates();
    syncWonders();
    resetMood();
    act('idle'); actor?.clearSpring?.();
    player.restart();
    castersDirty = true;
    capHinted = false; nearTok++;
    refreshAll();
    if (!isDemo) emitBox();
    return [];
  }

  const fresh = mode === 'show' || isDemo ? [] : journal.record(derived, box, prevD, prevBox);      // show：收礼时的表演，不算收礼人发现的
  const slow = isDemo || fresh.length > 0;
  const interval = (mode === 'undo' ? 0.08 : mode === 'show' ? 0.26 : 0.15) * (slow ? 2 : 1);
  const prevIdx = new Map(prevBox.items.map((it, j) => [keyOf(it), j]));
  const changes = [];
  box.items.forEach((it, i) => {
    const jj = prevIdx.get(keyOf(it));
    const j = jj !== undefined && prevBox.items[jj].kind === it.kind ? jj : null;
    const nd = derived.items[i];
    if (j === null) {
      changes.push({ i, j, isNew: true, depth: depthOf(derived, i), gain: true });
      return;
    }
    const od = prevD.items[j];
    if (sig(nd) === sig(od)) {
      // 状态没变，只是邻居的方位、倒影来源或坐的树变了：不算表演，直接传过去
      if (dirSig(nd) !== dirSig(od)) pieces.setState(it.ring, it.step, nd, { animate: true, delay: 0 });
      else pieces.setDerived(it.ring, it.step, nd);
      return;
    }
    const oldR = new Set(od.reactions), newR = new Set(nd.reactions);
    const gained = nd.states.some((s) => !od.states.includes(s)) || nd.form !== od.form;
    let depth;
    if (gained) {
      depth = nd.states.some((s) => BODY_WONDER.has(s) && !od.states.includes(s)) ? derived.longestChain + 1 : depthOf(derived, i, oldR);
    } else depth = depthOf(prevD, j, newR);
    changes.push({ i, j, isNew: false, depth, gain: gained });
  });
  // 排第几格。加东西：按传导步数从近到远（同一样东西身上的后一步也占一格，如水洼先冻住、再映光，后面的松等它映光）。
  // 拿走东西：失去状态的从最远的一格开始往回退，然后才轮到因此变回来的（雪鼓回来、重新挂霜），从近到远
  const back = removed && changes.some((c) => !c.gain && !c.isNew);
  const slot = new Map();
  let slotOfDepth = () => 0;
  if (back) {
    for (const c of changes) c.lost = depthOf(prevD, c.j, new Set(derived.items[c.i].reactions));
    const a = [...new Set(changes.filter((c) => !c.gain).map((c) => c.lost))].sort((x, y) => y - x);
    const b = [...new Set(changes.filter((c) => c.gain).map((c) => c.lost))].sort((x, y) => x - y);
    for (const c of changes) slot.set(c, c.gain ? a.length + b.indexOf(c.lost) : a.indexOf(c.lost));
  } else {
    const all = new Set(changes.map((c) => c.depth));
    for (const c of changes) {
      const old = c.j !== null ? new Set(prevD.items[c.j].reactions) : new Set();
      if (c.gain) for (const e of derived.events) if (e.target === c.i && !old.has(e.rule)) all.add(e.depth);
    }
    const depths = [...all].sort((x, y) => x - y);
    for (const c of changes) slot.set(c, depths.indexOf(c.depth));
    slotOfDepth = (dep) => Math.max(0, depths.indexOf(dep));
  }
  const start = placed ? interval : 0;
  const slotDelay = (dep) => start + slotOfDepth(dep) * interval;
  const delayOf = (c) => start + slot.get(c) * interval;
  lastChain = changes.map((c) => ({ kind: box.items[c.i].kind, ring: box.items[c.i].ring, step: box.items[c.i].step, depth: c.depth, isNew: c.isNew, delay: +delayOf(c).toFixed(3) }));

  // 奇观：排在最后一步传导之后；第一次发现的那个先全盒暗一拍，它的登场、名牌、声音都推到亮起那一刻
  const T0 = clock.now();
  const newWonders = derived.wonders.filter((w) => !prevD.wonderIds.includes(w.id));
  let wonderDelay = newWonders.length ? Math.max(start, ...changes.map(delayOf)) : 0;
  syncWonders({ animate: true, t: T0, delay: wonderDelay });
  const freshW = fresh.find((id) => id[0] === 'W');
  const revealed = new Set();
  if (freshW) {
    wonderDelay = world.wonders.reveal(freshW, T0 + wonderDelay, { beatSeconds: player.beatSec }) - T0;
    for (const w of newWonders) if (w.id === 'W1' || w.id === 'W4') for (const i of w.members) revealed.add(i);      // 极光、流星的成员照常传导，只有树和泉自己要等亮起
  }

  // 收礼时不画：保密的盒子不替对方讲做法
  if (mode !== 'show') {
    const lost = [...new Set(prevD.events.map((e) => e.depth))].sort((x, y) => y - x);
    drawLinks(prevD, isDemo ? [...derived.fired] : fresh,
      (e) => (back ? (() => { const c = changes.find((x) => x.i === e.target); return c ? delayOf(c) : 0; })() : slotDelay(e.depth) - interval),
      (e) => {
        if (back) return lost.indexOf(e.depth) * interval;
        const d = prevD.items[e.target], c = changes.find((x) => x.j === e.target || (box.items[x.i].ring === d.ring && box.items[x.i].step === d.step));
        return c ? delayOf(c) : 0;
      }, T0);
  }
  for (const c of changes) {
    const it = box.items[c.i];
    const nd = derived.items[c.i];
    const delay = revealed.has(c.i) && !c.isNew ? Math.max(delayOf(c), wonderDelay) : delayOf(c);
    relayTo(c, prevD, delay, interval, slotDelay);
    pieces.setState(it.ring, it.step, nd, { animate: true, delay, slow });
    if (c.isNew && placed && placed.ring === it.ring && placed.step === it.step) {
      // 放下的瞬间：先响一声（它本来的声音），落地压扁回弹由 pieces 做
      audio.fx('place', { when: soundAt(0), velocity: 0.6 });
      const base = schedule({ ...createBox(), scale: box.scale, speed: box.speed, items: [{ kind: it.kind, ring: it.ring, step: it.step }] });
      playEvent(base.events[0], 0.02);
      later(0.16, () => { const p = pieces.get(it.ring, it.step); if (p) world.pulseAt(p.x, p.z, 0.8); });
      if (sig(nd) !== sig(evaluate({ ...createBox(), items: [it] }).items[0])) playEvent(lampEvent(plan, c.i), delay + interval * 0.6);
      continue;
    }
    if (c.isNew) continue;
    // 反应：先响一声旧音，再响一声新音；画面在这一格亮一下、草震开一圈
    playEvent(lampEvent(prevPlan, c.j), delay, { velocity: 0.45 });
    playEvent(lampEvent(plan, c.i), delay + interval * 0.6, { velocity: 0.75 });
    later(delay, () => { const p = pieces.trigger(it.ring, it.step, 0.55); if (p) world.pulseAt(p.x, p.z, 0.7); });
  }
  pieces.syncBathers(springCells(), { animate: true, delay: wonderDelay });
  // 主角：放下时看过去；反应发生时惊奇；奇观出现时抬头指挥（温泉则转向温泉）
  const lastChange = changes.length ? changes.reduce((a, c) => (c.depth >= a.depth ? c : a)) : null;
  const posOfIdx = (i) => { const it = box.items[i]; const p = it && pieces.get(it.ring, it.step); return p ? worldPosOf(p).clone() : null; };
  if (placed) { const p = pieces.get(placed.ring, placed.step); if (p) { const w = worldPosOf(p); act('place', { x: w.x, z: w.z }); } }
  if (newWonders.length) {
    const w = newWonders[0];
    const at = posOfIdx(w.members[0]);
    later(wonderDelay, () => act('wonder', { kind: w.id === 'W4' ? 'hotSpring' : undefined, x: at?.x ?? 0, z: at?.z ?? 0 }));
  } else if ((fresh.length || changes.some((c) => c.gain && !c.isNew)) && lastChange) {
    const at = posOfIdx(lastChange.i);
    if (at) later(delayOf(lastChange), () => act('react', { x: at.x, z: at.z, first: fresh.length > 0 }));
  }
  if (prevD.wonderIds.includes('W4') && !derived.wonderIds.includes('W4')) actor?.clearSpring?.();
  if (prevD.wonderIds.length && !derived.wonderIds.filter((id) => id !== 'W4').length) act('idle');
  if (fresh.length) {
    const plain = fresh.filter((id) => id[0] !== 'W');
    for (const id of fresh) { const p = pairOf(id, prevD, prevBox); if (p) journal.setPair(id, p); }
    if (plain.length) audio.fx('react', { when: soundAt(start + 0.05), velocity: 0.55 });
    ui.revealJournal(true);
    if (!freshW) ui.showPlates(plain);
    else {
      audio.fx('wonder', { when: soundAt(wonderDelay), velocity: 0.55 });
      later(wonderDelay, () => ui.showPlates([...fresh.filter((id) => id[0] === 'W'), ...plain]));      // 奇观那张先出，对齐亮起
    }
  }
  // 抽屉把手：摆到第 8 样或发现第 3 条反应时晃一下（只一次）
  if (mode !== 'show' && !isDemo && !journal.data.ui.drawerHinted && (box.items.length >= 8 || journal.count() >= 3)) {
    journal.setUi('drawerHinted', true);
    setTimeout(() => ui.hintDrawer(), 600);
  }
  castersDirty = true;
  if (mode === 'edit' && !isDemo) {
    nearWonder(prevBox, prevD, placed, Math.max(0.5, ...changes.map(delayOf)) + 0.7);
    // 快满了：到 32 样时说一次
    const left = MAX_ITEMS - box.items.length;
    if (!capHinted && box.items.length > prevBox.items.length && left > 0 && left <= 4) { capHinted = true; ui.toast(`还能放 ${left} 样`, 2600); }
  }
  refreshAll();
  if (!isDemo) emitBox();
  return fresh;
}

/** 名牌与图鉴上的两个图标：这次发现里起因与结果各是哪样东西（按放下去的种类）。奇观取「成就它的那样」与成员本身 */
function pairOf(id, prevD, prevBox) {
  if (id[0] === 'W') {
    const w = derived.wonders.find((x) => x.id === id);
    if (!w) return null;
    const last = w.members[w.members.length - 1], first = w.members[0];
    // 温泉：石头 → 水；流星雨：星星 → 星星；极光、节日树：最后成就它的那条反应的起因 → 成员
    if (id === 'W3' || id === 'W4') return [box.items[last].kind, box.items[first].kind];
    const e = derived.events.filter((x) => w.members.includes(x.target) && (id === 'W2' ? x.rule === 'N8' : ['N3', 'N5', 'N4'].includes(x.rule)))
      .sort((a, b) => isNewEvent(b, prevD, prevBox) - isNewEvent(a, prevD, prevBox))[0];
    if (!e) return null;
    const j = causeOf(e, derived);
    return j < 0 ? null : [box.items[j].kind, box.items[e.target].kind];
  }
  const list = derived.events.filter((e) => e.rule === id);
  const e = list.find((x) => isNewEvent(x, prevD, prevBox)) || list[0];
  if (!e) return null;
  const j = causeOf(e, derived, (i) => { const it = box.items[i], k = prevBox.items.findIndex((p) => p.ring === it.ring && p.step === it.step && p.kind === it.kind); return k < 0 || sig(prevD.items[k], true) !== sig(derived.items[i], true); });
  return j < 0 ? null : [box.items[j].kind, box.items[e.target].kind];
}
const isNewEvent = (e, prevD, prevBox) => {
  const t = box.items[e.target];
  return !prevD.events.some((x) => x.rule === e.rule && prevBox.items[x.target].ring === t.ring && prevBox.items[x.target].step === t.step && prevBox.items[x.target].kind === t.kind);
};

// —— 奇观「差一点」：这一步让盘面离某个还没发现过的奇观只差一步，相关的东西一起呼吸两下，说一句不剥透做法的话。同一状态只说一次 ——
const nearSeen = new Set();
const nearTurn = {};
let capHinted = false;
let nearTok = 0, nearNow = null;       // { cells }：正在说的那一处，纸签跟着它
function nearWonder(prevBox, prevD, placed, delay) {
  const had = new Set(wonderProgress(prevBox, prevD).filter((p) => p.near).map((p) => p.key));
  const list = wonderProgress(box, derived).filter((p) => p.near && !had.has(p.key) && !nearSeen.has(p.key) && !derived.wonderIds.includes(p.id) && !journal.data.wonders[p.id]);
  if (!list.length) return;
  const isPlaced = (i) => !!placed && box.items[i].ring === placed.ring && box.items[i].step === placed.step;
  const p = list.find((x) => x.members.some(isPlaced)) || list[0];
  for (const x of list) nearSeen.add(x.key);
  const cells = p.members.map((i) => ({ ring: box.items[i].ring, step: box.items[i].step, kind: box.items[i].kind }));
  const tok = ++nearTok;
  later(delay, () => {
    // 这会儿已经又动过它们了就不说
    if (tok !== nearTok || mode !== 'make' || demo || cells.some((c) => { const i = itemAt(box, c.ring, c.step); return i < 0 || box.items[i].kind !== c.kind; })) return;
    if (!wonderProgress(box, derived).some((x) => x.key === p.key)) return;
    const lines = NEAR_LINE[p.id], n = nearTurn[p.id] = (nearTurn[p.id] ?? -1) + 1;
    marks.breathe(cells, clock.now());
    nearNow = { cells };
    ui.whisper(lines[n % lines.length], 3600);
  });
}

// ============ 图鉴回放 ============
// 盘上有这条反应：转到正前方，先退回起反应之前的样子，再把它演一遍（只动那一处，别处不受影响）。
// 盘上没有：暂时把盘面换成一个最小例子，演完换回来；期间任何操作都先换回来再做。
let replaying = null;        // { cells: [{ ring, step, kind }] } 正退在「之前」样子的东西
let demo = null;             // { box } 被换下去的真盒子
let turning = null;          // { d, done, t0, dur } 转盘正在转到位
let replayTok = 0;
const realBox = () => (demo ? demo.box : box);
/** 回放没演完就有新的编辑：先把退回去的东西放回现在的样子 */
function restoreReplay() {
  if (!replaying) return;
  const r = replaying;
  replaying = null;
  for (const c of r.cells) { const i = itemAt(box, c.ring, c.step); if (i >= 0 && box.items[i].kind === c.kind) pieces.setState(c.ring, c.step, derived.items[i], { animate: false }); }
}
function endDemo() {
  if (!demo) return;
  const d = demo;
  demo = null; replayTok++;
  marks.focus(null);
  applyBox(d.box, { mode: 'load', demo: true });
  syncView();
}
/** 把第 step 拍转到正前方 */
function turnTo(step, T) {
  const want = step + (world.lanternWorldAngle * STEPS) / (2 * Math.PI);
  let d = (((want - player.beat()) % STEPS) + STEPS) % STEPS;
  if (d > STEPS / 2) d -= STEPS;
  turning = { d, done: 0, t0: T, dur: 0.25 + 0.04 * Math.abs(d) };
  return turning.dur;
}
function updateTurn(T) {
  if (!turning) return;
  const x = Math.min(1, Math.max(0, (T - turning.t0) / turning.dur)), k = x * x * (3 - 2 * x);
  player.nudge(turning.d * k - turning.done);
  turning.done = turning.d * k;
  if (x >= 1) turning = null;
}
function replay(id) {
  if (mode !== 'make') return { ok: false };
  endDemo(); restoreReplay();
  const tok = ++replayTok, T = clock.now();
  const isW = id[0] === 'W';
  const found = isW ? derived.wonders.filter((w) => w.id === id) : derived.events.filter((e) => e.rule === id);
  view.enter();
  const done = (sec) => later(sec, () => { if (tok !== replayTok) return; marks.focus(null); endDemo(); syncView(); });
  if (!found.length) return playExample(id, tok, done);
  // 多处时挑离镜头最近的
  const zOf = (x) => worldPosOf(cellOf(derived, isW ? x.members[0] : x.target)).z;
  const it = found.reduce((a, x) => (!a || zOf(x) > zOf(a) ? x : a), null);
  const main = isW ? it.members[0] : it.target;
  const cause = isW ? -1 : causeOf(it, derived);
  const before = isW ? evaluate(box, { wonders: [] }) : evaluate(box, { rules: RULES.filter((r) => r.id !== id) });
  enrichLinks(before); enrichDirs(before);
  const pair = isW ? it.members : [cause, main];
  const idx = [...new Set(pair)].filter((i) => sig(before.items[i]) !== sig(derived.items[i]));
  const wait = Math.max(0.8, turnTo(box.items[main].step, T) + 0.15);
  marks.focus(pair.map((i) => box.items[i]));
  replaying = { cells: idx.map((i) => ({ ...box.items[i] })) };
  for (const i of idx) pieces.setState(box.items[i].ring, box.items[i].step, before.items[i], { animate: true, delay: 0 });
  later(wait + 0.5, () => {
    if (tok !== replayTok || !replaying) return;
    replaying = null;
    const now = clock.now();
    let delay = 0.45;
    if (isW) delay = world.wonders.reveal(id, now, { beatSeconds: player.beatSec }) - now;
    else {
      const from = cellOf(derived, cause), to = cellOf(derived, main), k = RELAY_OF[id];
      if (k && !(from.kind === 'star' && to.kind === 'pine')) relay.add({ kind: k, from, to, t0: now + 0.25, dur: 0.4 });
      relay.link({ kind: linkKind(it, derived), rule: id, from, to, t0: now, draw: 0.8, end: 2.4, big: true });
    }
    for (const i of idx) pieces.setState(box.items[i].ring, box.items[i].step, derived.items[i], { animate: true, delay, slow: true });
    if (cause >= 0) { playEvent(lampEvent(plan, cause), 0, { velocity: 0.6 }); pieces.trigger(box.items[cause].ring, box.items[cause].step, 0.5); }
    playEvent(lampEvent(plan, main), delay + 0.2, { velocity: 0.75 });
    later(delay, () => { const p = pieces.trigger(box.items[main]?.ring, box.items[main]?.step, 0.55); if (p) world.pulseAt(p.x, p.z, 0.7); });
  });
  done(wait + (isW ? 5.2 : 3.6));
  return { ok: true, where: 'box', cells: pair.map((i) => ({ ...box.items[i] })) };
}
/** 最小例子 */
function playExample(id, tok, done) {
  const ex = EXAMPLES[id];
  if (!ex) return { ok: false };
  const front = Math.round(player.beat() - (world.lanternWorldAngle * STEPS) / (2 * Math.PI));
  const at = (e) => ({ kind: e.kind, ring: e.ring, step: (((front + e.d) % STEPS) + STEPS) % STEPS });
  const base = { ...createBox(), speed: box.speed, scale: box.scale, theme: themeOf(box), items: ex.base.map(at) };
  const last = at(ex.last);
  demo = { box };
  applyBox(base, { mode: 'load', demo: true });
  later(1.2, () => {
    if (tok !== replayTok || !demo) return;
    const r = placeItem(box, last.kind, last.ring, last.step);
    if (r.ok) applyBox(r.box, { mode: 'edit', placed: last, demo: true });
  });
  done(id[0] === 'W' ? 7 : 5.2);
  return { ok: true, where: 'example' };
}

// ============ 历史 ============
function commit(nb, sid, opts) {
  if (sid && hist.sid === sid) hist.stack[hist.i] = nb;
  else {
    hist.stack.length = hist.i + 1;
    hist.stack.push(nb);
    hist.i++;
    if (hist.stack.length > 21) { hist.stack.shift(); hist.i--; }   // 退回最近 20 步
  }
  hist.sid = sid || null;
  return applyBox(nb, opts);
}
function undo() {
  endDemo();
  if (hist.i <= 0) return false;
  hist.i--; hist.sid = null;
  const removed = hist.stack[hist.i].items.length < box.items.length;
  applyBox(hist.stack[hist.i], { mode: 'undo', removed });
  return true;
}
function redo() {
  endDemo();
  if (hist.i >= hist.stack.length - 1) return false;
  hist.i++; hist.sid = null;
  const removed = hist.stack[hist.i].items.length < box.items.length;
  applyBox(hist.stack[hist.i], { mode: 'undo', removed });
  return true;
}

// ============ 编辑动作（界面、输入、自动化共用） ============
function place(k, ring, step, sid, quiet = false) {
  endDemo();
  const r = placeItem(box, k, ring, step);
  if (!r.ok) { if (!quiet) ui.toast(r.error.message); return { ok: false, error: r.error }; }
  const fresh = commit(r.box, sid, { mode: 'edit', placed: { ring, step } });
  return { ok: true, fresh };
}
function remove(ring, step, sid) {
  endDemo();
  const r = removeItem(box, ring, step);
  if (!r.ok) return { ok: false, error: r.error };
  audio.fx('place', { when: soundAt(0), velocity: 0.3 });
  const fresh = commit(r.box, sid, { mode: 'edit', removed: true });
  return { ok: true, fresh };
}
/** 挪一样东西：下标不变，红绳跟着走 */
function move(from, to) {
  endDemo();
  const r = moveItem(box, from.ring, from.step, to.ring, to.step);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, fresh: commit(r.box, null, { mode: 'edit', placed: { ring: to.ring, step: to.step } }) };
}
/** 换成另一样：格位、红绳、放置顺序都不变 */
function replaceKind(ring, step, k) {
  endDemo();
  const i = itemAt(box, ring, step);
  if (i < 0 || box.items[i].kind === k) return { ok: false };
  const nb = { ...box, items: box.items.map((it, j) => (j === i ? { ...it, kind: k } : it)) };
  if (!validateBox(nb).ok) return { ok: false };
  return { ok: true, fresh: commit(nb, null, { mode: 'edit', placed: { ring, step } }) };
}
function wire(from, to, quiet = false) {
  endDemo();
  const r = addWire(box, from, to);
  if (!r.ok) { if (!quiet) ui.toast(r.error.message); return { ok: false, error: r.error }; }
  const fresh = commit(r.box, null, { mode: 'edit' });
  // 预演：光点从起点跑到终点，终点照「灯扫到」响一下
  const w = plan.wires[plan.wires.length - 1];
  const secs = w.delay * player.beatSec;
  pieces.runWire(plan.wires.length - 1, secs);
  playEvent(lampEvent(plan, from), 0);
  playEvent(lampEvent(plan, to), secs);
  later(secs, () => { const it = box.items[to]; if (!it) return; const p = pieces.trigger(it.ring, it.step, 0.85); if (p) world.pulseAt(p.x, p.z, 0.8); });
  return { ok: true, delay: w.delay, fresh };
}
function poke(i) {
  if (i < 0) { act('place', { x: 0, z: 0.4 }); return; }
  const it = box.items[i];
  playEvent(lampEvent(plan, i), 0);
  const p = pieces.trigger(it.ring, it.step, 0.8);
  if (p) world.pulseAt(p.x, p.z, 0.6);
}
function wouldReact(k, ring, step, from = null) {
  const r = from ? moveItem(box, from.ring, from.step, ring, step) : placeItem(box, k, ring, step);
  if (!r.ok) return [];
  const d2 = evaluate(r.box);
  return box.items.filter((it, i) => !(from && it.ring === from.ring && it.step === from.step) && sig(d2.items[i], true) !== sig(derived.items[i], true));
}
function loadBox(b, { history = false } = {}) {
  endDemo();
  const base = createBox();
  const nb = {
    ...base, ...b,
    items: (b.items || []).map((it) => ({ kind: it.kind, ring: it.ring, step: it.step })),
    wires: (b.wires || []).map((w) => ({ from: w.from, to: w.to })),
    letter: { ...base.letter, ...(b.letter || {}) },
  };
  const v = validateBox(nb);
  if (!v.ok) { console.error('[app] 盒子不合法', v.errors); return { ok: false, errors: v.errors }; }
  if (history) commit(nb, null, { mode: 'load' });
  else { hist.stack = [nb]; hist.i = 0; hist.sid = null; applyBox(nb, { mode: 'load' }); }
  return { ok: true };
}

/** 载入现成曲子 / 盒子盖掉盘上的东西：进撤销栈，并通知礼物流程出「已换成…，撤销」 */
function replaceBox(b, name) {
  const had = box.items.length;
  const r = loadBox(b, { history: true });
  if (r.ok && had) for (const cb of replaceCbs) { try { cb({ name }); } catch (e) { console.error('[app] onReplace 回调出错', e); } }
}

let ropePreview = null;      // 正在拉的那根：{ a, b, mid, bad }
let held = { placed: false, t: -99 };       // placed：拿起这样之后在盘上点过没有；t：什么时候取消选中的
const ctl = {
  box: () => box,
  kind: () => kind,
  tool: () => tool,
  newStroke: () => ++strokeSeq,
  placeAt: (k, ring, step, sid) => { const r = place(k, ring, step, sid, true); if (r.ok) held.placed = true; return r; },
  /** 放不上：落点处红圈抖一下，手指旁一张纸签说原因 */
  deny: (cell, x, y, text) => { if (kind) held.placed = true; marks.deny(cell); ui.deny(x, y, text); },
  /** 刚取消选中没多久（点空地时提醒「先挑一样」） */
  justDropped: () => clock.now() - held.t < 10,
  rope: (r) => { ropePreview = r; },
  eraseAt: (it, sid) => remove(it.ring, it.step, sid),
  moveItem: move,
  bodyOf: (it) => pieces.bodyOf(it.ring, it.step) || { r: 0.3, h: 0.6 },
  /** 正拿在手里挪的那样：盘上先不画 */
  lifted: (c, on) => pieces.setLifted(c.ring, c.step, on),
  /** 转盘当场停住，镜头不动 */
  freeze: () => { endDemo(); view.freeze(); },
  /** 温和推近一半；已经全推着（手里有东西）就不动 */
  peek: () => { peek = true; syncView(); refreshAll(); },
  /** 选中变了（quiet 为盘面变化引起的，不动镜头） */
  onSelect: (s, quiet = false) => { if (s) { peek = true; syncView(); } if (!quiet) ui.refresh(); },
  addWire: (a, b) => wire(a, b, true),
  checkWire: (a, b) => addWire(box, a, b),
  canWire: (a, b) => addWire(box, a, b).ok,
  poke,
  wouldReact,
  wobble: (cells) => { for (const c of cells) pieces.trigger(c.ring, c.step, 0.3); },
  marks: (st) => marks.set(st),
  tag: (x, y, text, bad) => ui.setTag(x, y, text, bad),
  enterEdit: () => syncView(),
};
/** 听听看：放下手里的东西，推回全景，转盘接着转 */
function listen() { endDemo(); kind = null; tool = null; peek = false; editor.select(null); syncView(); refreshAll(); }
/** 选中的那样的浮条：移动 / 拿走 / 换成手上的 */
const bar = {
  move: () => { if (editor.selected?.moving) editor.cancelMove(); else editor.startMove(); },
  remove: () => { const s = editor.selected; if (s) remove(s.ring, s.step, null); },
  swap: () => { const s = editor.selected; if (s && kind && kind !== s.kind && replaceKind(s.ring, s.step, kind).ok) held.placed = true; },
};
/** 浮条跟着选中的东西走；拖着、在演例子时收起 */
function updateBar() {
  const s = mode === 'make' && !editor.dragging && !demo && !tool ? editor.selected : null;
  const b = s && pieces.bodyOf(s.ring, s.step);
  if (!b) { ui.setBar(null); return; }
  const c = cellToLocal(s.ring, s.step);
  const top = toScreen(world.turntable.localToWorld(tmpG.set(c.x, b.h, c.z)));
  const foot = toScreen(world.turntable.localToWorld(tmpG.set(c.x, 0, c.z)));
  ui.setBar({ x: top.x, top: top.y, foot: foot.y, moving: s.moving, swap: kind && kind !== s.kind ? kind : null });
}

// ============ 界面 ============
const ui = createUI({
  state: () => ({
    kind, tool, labels, count: box.items.length, canUndo: hist.i > 0, canRedo: hist.i < hist.stack.length - 1,
    speed: box.speed, scale: box.scale, theme: themeOf(box), journalVisible: !!journal.data.ui.journal, editing: view.on,
  }),
  /**
   * 点托盘：选中。再点一次同一样：拿起来还没在盘上点过 = 取消选中；已经点过 = 「再来一个」，照旧拿着
   * （试玩里每放一个都先点一下托盘的人，第二次总是把它点没了）
   */
  selectKind: (k) => {
    endDemo();
    if (kind === k && !tool) {
      if (held.placed) { held.placed = false; syncView(); refreshAll(); return; }
      held = { placed: false, t: clock.now() };
      kind = null; peek = false; editor.select(null);
    } else { kind = k; held = { placed: false, t: -99 }; editor.cancelMove(); }
    tool = null; syncView(); refreshAll();
  },
  /** 从托盘拖图标：phase start / move / end / cancel */
  trayDrag: (phase, k, e, over) => { if (phase === 'start') { endDemo(); if (tool) { tool = null; refreshAll(); } } editor.trayDrag(phase, k, e, over); },
  bar,
  setTool: (t) => { endDemo(); if (!t) peek = false; tool = t; if (t) kind = null; syncView(); refreshAll(); },
  listen,
  undo, redo,
  setTheme: (i) => { const r = setTheme(box, i); if (r.ok && i !== themeOf(box)) commit(r.box, null, { mode: 'edit' }); },
  /** 打开天气小卡时先把四种地表烘好，换的时候不卡 */
  prepareThemes: () => world.prebakeThemes?.(),
  replay,
  cycleSpeed: () => { endDemo(); const r = setSpeed(box, (box.speed + 1) % 3); if (r.ok) commit(r.box, null, { mode: 'edit' }); },
  toggleScale: () => { endDemo(); const r = setScale(box, box.scale === 'penta' ? 'hepta' : 'penta'); if (r.ok) commit(r.box, null, { mode: 'edit' }); },
  loadSong: (id) => { const b = songBox(id, box); if (b) replaceBox(b, SONGS.find((x) => x.id === id)?.name); },
  loadReady: (id) => { const b = readyBox(id); if (b) replaceBox(b, READY_BOXES.find((x) => x.id === id)?.name); },
  toggleLabels: () => { labels = !labels; refreshAll(); },
  journal: () => journal.snapshot(),
});
const editor = createEditor({ canvas, world, view, ctl });

function refreshAll() {
  ui.refresh();
  canvas.className = 'mb-canvas' + (tool ? ' tool-' + tool : kind ? ' tool-place' : '');
  editor.refresh();
}

// ============ 显示圈拍：盘面上的字 ============
const NOTE_NAMES = { penta: ['C4', 'D4', 'E4', 'G4', 'A4', 'C5', 'D5', 'E5'], hepta: ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5'] };
const pv = new THREE.Vector3();
function toScreen(v3) {
  pv.copy(v3).project(world.camera);
  return { x: ((pv.x + 1) / 2) * window.innerWidth, y: ((1 - pv.y) / 2) * window.innerHeight, ok: pv.z < 1 };
}
function updateLabels() {
  if (!labels) { ui.setLabels(null); return; }
  const out = [];
  const a = world.lanternWorldAngle;
  for (let r = 0; r < RINGS; r++) {
    const R = ringRadius(r);
    const s = toScreen(new THREE.Vector3(Math.sin(a) * R, 0.05, Math.cos(a) * R));
    out.push({ x: s.x, y: s.y + 12, text: NOTE_NAMES[box.scale][r] });
  }
  for (let st = 0; st < STEPS; st += 4) {
    const ang = (st * 2 * Math.PI) / STEPS;
    const v3 = world.turntable.localToWorld(new THREE.Vector3(Math.sin(ang) * 7.55, 0.1, Math.cos(ang) * 7.55));
    const s = toScreen(v3);
    out.push({ x: s.x, y: s.y, text: String(st + 1) });
  }
  plan.wires.forEach((w) => {
    const A = box.items[w.from], B = box.items[w.to];
    const ca = cellToLocal(A.ring, A.step), cb = cellToLocal(B.ring, B.step);
    const s = toScreen(world.turntable.localToWorld(new THREE.Vector3((ca.x + cb.x) / 2, 0.9, (ca.z + cb.z) / 2)));
    out.push({ x: s.x, y: s.y, text: `${w.delay} 拍` });
  });
  ui.setLabels(out);
}

// ============ 声音解锁：第一次触摸或点击 ============
let unlocking = null;
/** 须在用户手势里调用。返回 Promise<boolean>；重复调用安全 */
function unlockAudio() {
  if (audio.unlocked) return Promise.resolve(true);
  if (capture) return Promise.resolve(false);
  // 触屏上 pointerdown 不算用户激活，第一次可能一直挂着：松手那次在手势里再催一下
  if (unlocking) { audio.context?.resume?.(); return unlocking; }
  const p = audio.unlock();
  if (audio.context) clock.attachAudio(audio.context);
  unlocking = p.then((ok) => {
    unlocking = null;
    if (!ok) return false;
    audio.setBeat(player.beatSec);
    audio.setWarmReverb(!!derived.reverb);
    player.audioReady();
    window.removeEventListener('pointerdown', unlockAudio, true);
    window.removeEventListener('pointerup', unlockAudio, true);
    window.removeEventListener('keydown', unlockAudio, true);
    return true;
  });
  return unlocking;
}
window.addEventListener('pointerdown', unlockAudio, true);
window.addEventListener('pointerup', unlockAudio, true);
window.addEventListener('keydown', unlockAudio, true);
if (capture) player.setMuted(true);

window.addEventListener('keydown', (e) => {
  if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
  else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  else if (e.key === 'Escape') listen();
});
// 例子演到一半有人动手：先把真盒子换回来
window.addEventListener('pointerdown', () => endDemo(), true);

// ============ 主循环 ============
const tmpG = new THREE.Vector3();
let castersDirty = true, casterTick = 0;
let lastFrameT = clock.now();
function renderAt(T, dt = 0) {
  updateTurn(T);
  view.update(T);
  for (let i = actions.length - 1; i >= 0; i--) if (actions[i].at <= T) { const a = actions.splice(i, 1)[0]; a.fn(); }
  world.setSpin(player.spin(T));
  world.update(dt, T);
  pieces.update(dt, T);
  relay.setRopes(tool === 'wire' ? [...pieces.wireLines(), ropePreview].filter(Boolean) : null);
  relay.update(T);
  editor.update(dt, T);
  marks.update(dt, T);
  const dragging = editor.dragging;
  if (marks.ghostKind) { const s = toScreen(marks.ghostTop(tmpG)); ui.setGhost(marks.ghostKind, s.x, s.y); }
  else if (dragging) ui.setGhost(dragging.kind, dragging.x, dragging.y - 8); else ui.setGhost(null);
  updateBar();
  const breath = marks.breath(T);
  if (breath > 0.01) for (const c of marks.breathing) pieces.flash(c.ring, c.step, breath * 0.38);
  if (nearNow) {
    if (!ui.whispering) nearNow = null;
    else {
      let x = 0, y = 1e9;
      for (const c of nearNow.cells) { const l = cellToLocal(c.ring, c.step); const s = toScreen(world.turntable.localToWorld(tmpG.set(l.x, 1.2, l.z))); x += s.x / nearNow.cells.length; y = Math.min(y, s.y); }
      ui.placeWhisper(x, y);
    }
  }
  actor?.update?.(dt, T);
  for (const cb of frameCbs) { try { cb(dt, T); } catch (e) { console.error('[app] onFrame 回调出错', e); } }
  world.setPointLights(pieces.pointLights(T));
  if (castersDirty || ++casterTick % 10 === 0) { world.setShadowCasters(pieces.casters()); castersDirty = false; }
  updateLabels();
  world.render();
}
// 画面断了（WebGL 上下文丢失）：不再画，声音照走；接回来时重设尺寸，立刻补一帧
const ctx = watchContext(world.renderer, () => { world.restore(); onResize(); lastFrameT = clock.now(); renderAt(lastFrameT, 0); });
// 没有用 ?quality= 指定、连着 2 秒低于 24 帧：像素比和草各降一次
const slowWatch = capture || q.get('quality') ? null : createSlowWatch();
function loop(now) {
  requestAnimationFrame(loop);
  if (ctx.lost || clock.manual) return;
  if (slowWatch && now !== undefined && slowWatch.tick(now)) world.degrade();      // 同一帧里接着就画，不会闪
  const T = clock.now();
  const dt = Math.min(0.1, Math.max(0, T - lastFrameT));
  lastFrameT = T;
  player.pump();
  player.pumpVisual();
  renderAt(T, dt);
}
setInterval(() => { if (!clock.manual) player.pump(); }, 25);   // rAF 被节流时声音照常往前排

function onResize() {
  world.setBottomInset(mode === 'make' ? ui.bottomInset() : window.innerHeight * 0.1);
  world.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', onResize);
onResize();

// ============ 载入 ============
function presetBox(name) {
  if (!name) return null;
  if (READY_BOXES.some((b) => b.id === name)) return readyBox(name);
  if (SONGS.some((s) => s.id === name)) return songBox(name);
  return null;
}
{
  const pb = presetBox(q.get('preset'));
  if (pb) loadBox(pb);
  else if (q.get('preset')) console.warn('[app] 没有这个现成盒子：' + q.get('preset'));
}
refreshAll();

// ============ 自动化入口（方案 8.2） ============
/** 截图前：动作队列清空、表演直接到位、落地动画走完 */
function settleAll() {
  for (const a of actions.splice(0)) a.fn();
  pieces.settle();
  relay.clear();
  view.settle();
  setAllStates();
  castersDirty = true;
}
function setTime(s) {
  clock.setManual(s);
  settleAll();
  world.wonders.reset();
  syncWonders({ t: s });
  player.seek(s, (tb, fire) => { world.update(0, tb); pieces.update(0, tb); actor?.update?.(0, tb); fire(); });
  renderAt(s, 0);
}
const UI_ACTIONS = {
  drawer: () => ui.setDrawer(true),
  'drawer-close': () => ui.setDrawer(false),
  journal: (p) => { ui.revealJournal(false); ui.openJournal(p || 'reactions'); },
  'journal-close': () => ui.closeJournal(),
  songs: () => ui.openSheet('songs'),
  weather: () => ui.openSheet('weather'),
  replay: (id) => ui.replay(id),
  boxes: () => ui.openSheet('boxes'),
  'sheet-close': () => ui.closeSheet(),
  tool: (t) => { endDemo(); tool = t === 'none' ? null : t; if (tool) kind = null; else peek = false; syncView(); refreshAll(); },
  select: (k) => { endDemo(); kind = k === 'none' ? null : k; if (!kind) { peek = false; editor.select(null); } held = { placed: false, t: -99 }; tool = null; syncView(); refreshAll(); },
  /** 选中盘上的东西：pick:圈,拍；pick:none 取消；bar:move | remove | swap 为浮条上的动作 */
  pick: (a) => { if (a === 'none') { editor.select(null); return; } const [r, s] = a.split(',').map(Number); editor.select({ ring: r, step: s }); },
  bar: (n) => bar[n]?.(),
  gesture: () => { const p = toScreen(new THREE.Vector3(0.4, 0, 5.2)); ui.gesture('bell', p.x, p.y); },
  listen,
  zoom: (f) => view.zoomBy(+f),
  turn: (beats) => view.rotate((-(+beats) * 2 * Math.PI) / STEPS),
  labels: (v) => { labels = v !== 'off'; refreshAll(); },
  hint: () => ui.hintDrawer(),
  hover: (a) => { const [r, s] = a.split(',').map(Number); editor.simulateHover(r, s); },
  wiredrag: (a) => { const [f, r, s] = a.split(',').map(Number); tool = 'wire'; kind = null; syncView(); refreshAll(); editor.simulateWire(f, r, s); },
  'end-sim': () => editor.endSimulation(),
  layout: () => ui.layout(),
  'reset-journal': () => { journal.reset(); refreshAll(); },
};

/** 截图工具用：不收尾地往前走一帧（表演、延时动作、拍事件都照常发生） */
function frame(s) {
  const dt = Math.max(0, Math.min(0.1, s - clock.now()));
  clock.setManual(s);
  player.pumpVisual();
  renderAt(s, dt);
}

window.__mb = {
  ready: false,
  world, audio, journal,
  frame,
  /** 与 place / remove / undo 相同，但时间钉住时也不收尾，配合 frame(t) 逐帧看表演 */
  live: { place: (k, r, s) => place(k, r, s, null), remove: (r, s) => remove(r, s, null), undo, redo, wire },
  load(b) { const r = loadBox(b); if (clock.manual) setTime(clock.now()); return r; },
  getBox: () => structuredClone(realBox()),
  place(type, ring, step) { const r = place(type, ring, step, null); if (clock.manual) setTime(clock.now()); return r; },
  remove(ring, step) { const r = remove(ring, step, null); if (clock.manual) setTime(clock.now()); return r; },
  wire(fromIndex, toIndex) { const r = wire(fromIndex, toIndex); if (clock.manual) setTime(clock.now()); return r; },
  undo() { const ok = undo(); if (clock.manual) setTime(clock.now()); return ok; },
  redo() { const ok = redo(); if (clock.manual) setTime(clock.now()); return ok; },
  play() { if (clock.manual) { clock.resume(); lastFrameT = clock.now(); } player.play(); view.resync(); },
  stop() { player.stop(); },
  setTime,
  resume() { clock.resume(); lastFrameT = clock.now(); view.resync(); },
  setShot(name) { world.setShot(name); if (clock.manual) renderAt(clock.now(), 0); },
  grab() {
    renderAt(clock.now(), 0);
    return canvas.toDataURL('image/jpeg', 0.92);
  },
  stats() {
    const gl = world.renderer.getContext();
    const T = clock.now();
    renderAt(T, 0); gl.finish();
    const n = 20;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) renderAt(T + (clock.manual ? 0 : i * 0.016), 0);
    gl.finish();
    const ms = (performance.now() - t0) / n;
    return {
      ...world.stats(), frameMs: +ms.toFixed(2), quality, size: [canvas.width, canvas.height],
      items: box.items.length, wires: box.wires.length, realProps: pieces.realProps, bathers: pieces.batherCount, actor: !!actor,
      audio: audio.stats(), adapter: { events: adapterStats.events, staccatoOnly: adapterStats.staccatoOnly, unknownVoice: [...adapterStats.unknownVoice] },
    };
  },
  derived() {
    return {
      items: derived.items.map((d) => ({ index: d.index, kind: d.kind, ring: d.ring, step: d.step, form: d.form, states: [...d.states], reactions: [...d.reactions], pop: d.pop, sound: { ...d.sound } })),
      events: derived.events.map((e) => ({ ...e })),
      fired: [...derived.fired], wonders: derived.wonders.map((w) => ({ ...w })), wonderIds: [...derived.wonderIds],
      longestChain: derived.longestChain, reverb: derived.reverb,
    };
  },
  /** 最近一次编辑的逐格表演：每格的延迟（秒） */
  chain: () => lastChain,
  plan: () => structuredClone({ events: plan.events, drones: plan.drones, specials: plan.specials, wires: plan.wires, reverb: plan.reverb }),
  discovered: () => journal.snapshot(),
  ui(action) {
    const [name, arg] = String(action).split(':');
    const f = UI_ACTIONS[name];
    if (!f) return { ok: false, error: '没有这个界面动作：' + name, actions: Object.keys(UI_ACTIONS) };
    const r = f(arg);
    if (clock.manual) renderAt(clock.now(), 0);
    return r ?? { ok: true };
  },
  itemAt: (ring, step) => itemAt(box, ring, step),
  /** 格位中心的屏幕坐标 [x, y]（CSS 像素） */
  cellScreen(ring, step) {
    const c = cellToLocal(ring, step);
    const s = toScreen(world.turntable.localToWorld(new THREE.Vector3(c.x, 0, c.z)));
    return [s.x, s.y];
  },
  /** 放置记账：{ placed, refused, reasons } */
  editStats: () => editor.stats,
  /** 此刻还在的因果连线 */
  links: () => relay.links,
  replay,
  endReplay: () => { replayTok++; restoreReplay(); endDemo(); marks.focus(null); syncView(); },
  get demo() { return !!demo; },
  /** 编辑机位与播放头的当前状态 */
  view: () => ({ on: view.on, k: view.k, half: view.half, zoom: view.zoom, target: editor.target, stroke: editor.stroke, ghost: marks.ghostVisible, ghostCell: marks.ghostCell, ghostPos: marks.ghostPos, sel: editor.selected, wireFrom: editor.wireFrom, dragging: !!editor.dragging, playing: player.playing, still: player.still, beat: player.beat(), kind, tool }),
  /** 奇观完成度（core/wonder-progress.js）与此刻是否在呼吸提示 */
  near: () => ({ progress: wonderProgress(box, derived), breathing: marks.breathing, seen: [...nearSeen] }),
  /** 圈距、拍距（像素）：灯下正前方（6 点）那条半径附近量 */
  pitch() {
    const step = ((Math.round(player.beat() - (world.lanternWorldAngle * STEPS) / (2 * Math.PI)) % STEPS) + STEPS) % STEPS;
    const P = (r, s) => this.cellScreen(r, (s + STEPS) % STEPS);
    const D = (a, b) => +Math.hypot(a[0] - b[0], a[1] - b[1]).toFixed(1);
    const rings = [], steps = [];
    for (let r = 0; r < RINGS - 1; r++) rings.push(D(P(r, step), P(r + 1, step)));
    for (let r = 0; r < RINGS; r++) steps.push(D(P(r, step), P(r, step + 1)));
    const a = toScreen(new THREE.Vector3(-7.2, 0, 0)), b = toScreen(new THREE.Vector3(7.2, 0, 0));
    return { step, rings, steps, diameter: +(b.x - a.x).toFixed(0) };
  },
};

// ============ 对外能力（礼物流程等只用这个对象，不直接碰内部变量）。说明见 docs/app-api.md「app 对象」 ============
function setMode(m) {
  if (m !== 'make' && m !== 'gift') return;
  endDemo(); restoreReplay(); replayTok++; marks.focus(null);
  mode = m;
  if (m === 'gift') { kind = null; tool = null; labels = false; peek = false; nearTok++; ui.hideHints(); }
  editor.setEnabled(m === 'make');
  if (m === 'make') gestureHint();
  ui.root.classList.toggle('mb-hidden', m !== 'make');
  syncView();
  refreshAll();
  onResize();
  for (const cb of modeCbs) cb(m);
}
/** 信、保密、改自这些不影响声音画面的字段：只换盒子，不重演，不进撤销栈 */
function patchBox(patch) {
  endDemo();
  const nb = { ...box };
  if (patch.letter) nb.letter = { ...box.letter, ...patch.letter };
  if (patch.secret !== undefined) nb.secret = !!patch.secret;
  if (patch.remixOf !== undefined) nb.remixOf = String(patch.remixOf);
  const v = validateBox(nb);
  if (!v.ok) return { ok: false, errors: v.errors };
  box = nb;
  hist.stack[hist.i] = nb;
  emitBox();
  return { ok: true };
}
/**
 * 离屏出一张全景图：临时把画布缓冲改成 w×h（像素比 1）渲染一帧、拷到一张新的 2D 画布上，再改回来。
 * opts：shot 机位（默认 'wide'）、beat 转盘停在第几拍（默认现在）、bottom 画面下方留给界面或文字的高度占比（0 到 0.4，默认 0.1）
 * 返回 HTMLCanvasElement（可 toBlob / toDataURL）
 */
function captureWide(w, h, opts = {}) {
  endDemo();
  const T = clock.now();
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  world.withSize(w, h, { shot: opts.shot || 'wide', bottomInset: (opts.bottom ?? 0.1) * h }, () => {
    world.setSpin(opts.beat !== undefined ? (-2 * Math.PI * opts.beat) / STEPS : player.spin(T));
    world.update(0, T);
    world.render();
    out.getContext('2d').drawImage(canvas, 0, 0, w, h);
  });
  renderAt(T, 0);
  return out;
}
export const app = {
  world, audio, clock, canvas, quality, capture, ui,
  /** 当前盒子的副本（图鉴回放演例子时给的仍是真盒子） */
  getBox: () => structuredClone(realBox()),
  /** 载入盒子：直接到位、不记图鉴；history=true 时进撤销栈，否则清空撤销栈。返回 { ok } 或 { ok:false, errors } */
  loadBox,
  patchBox,
  undo,
  /** 只换画面与声音：不进撤销栈、不记图鉴。animate 时按传导顺序表演（placed 为这次落下的格位），否则直接到位 */
  show(b, { animate = false, placed = null } = {}) { applyBox(structuredClone(b), { mode: animate ? 'show' : 'load', placed }); },
  derived: () => derived,
  plan: () => plan,
  journal,
  /** 盒子内容变了（编辑、撤销、载入、改信）就回调一份副本；返回取消订阅的函数 */
  onBoxChange: (cb) => subscribe(boxCbs, cb),
  /** 每帧 cb(dt, T)：在转盘、道具更新之后、渲染之前；T 为应用时间 */
  onFrame: (cb) => subscribe(frameCbs, cb),
  onModeChange: (cb) => subscribe(modeCbs, cb),
  /** 着色器编好之后、第一帧之前回调一次（收礼在这里开着盖先画一遍） */
  onWarm: (cb) => subscribe(warmCbs, cb),
  /** 编辑界面里载入现成曲子 / 盒子盖掉了已有的东西：cb({ name }) */
  onReplace: (cb) => subscribe(replaceCbs, cb),
  player: {
    /** 转盘与声音一起走 / 停 */
    play: (o) => player.play(o),
    stop: (o) => player.stop(o),
    /** 跳到第 beat 拍（可为小数，可跨圈），播放状态不变；从这一拍算「第一次播放」 */
    seek: (beat) => player.seekBeat(beat),
    beat: () => player.beat(),
    get playing() { return player.playing; },
    get beatSec() { return player.beatSec; },
    /** 一圈多少秒 */
    get lapSec() { return player.beatSec * STEPS; },
    /** 只关声音（画面照走） */
    setMuted: (m) => player.setMuted(m || capture),
  },
  setMode,
  get mode() { return mode; },
  /** 只藏 / 显制作界面（不改模式） */
  setUiVisible(on) { ui.root.classList.toggle('mb-hidden', !on); },
  unlock: unlockAudio,
  get unlocked() { return audio.unlocked; },
  /** 主角道具本体（bird.js 的实例；创建失败时为 null） */
  get actor() { return actor; },
  captureWide,
  /** 世界坐标 → 屏幕 CSS 像素 { x, y, ok } */
  toScreen,
  /** 主角：act('look'|'place'|'react'|'wonder'|'idle'|…, { x, z }) */
  act,
  /** 在应用时间 d 秒后执行（跟着同一个时钟走） */
  later,
};
window.__mb.app = app;
initGift(app);

world.warm().then(() => {
  for (const cb of warmCbs) { try { cb(); } catch (e) { console.error('[app] onWarm 回调出错', e); } }
  lastFrameT = clock.now();
  loop();
  requestAnimationFrame(() => { window.__mb.ready = true; window.__boot?.done(capture); });
});
