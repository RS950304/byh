// 礼物流程：首页 → 挑盒子 → 写信 → 送出（含页内预览）；收礼（合盖 → 拧发条 → 开盖 → 信 → 去向）；异常。
// 只用 app 对象（经 app-bridge）与 world 的公开成员。说明见 docs/gift-api.md。
import * as THREE from 'three';
import { createBridge } from './app-bridge.js';
import { createDirector, easeOut } from './director.js';
import { createWinder } from './wind.js';
import { createNight, LID_CENTER } from './night.js';
import { createDrafts, newBoxId, EMPTY_LETTER } from './drafts.js';
import { pickShow } from './show.js';
import { makeCover, BOX_FRONT } from './cover.js';
import { finish, field, isEmptyLetter, LIMITS, countChars } from './text.js';
import { makeLinks, messageOf, leadOf, pageUrl, copyText, canShare, systemShare, isWeChat, isTouch, weixinEarlyUnlock } from './share.js';
import { createGiftUI, INK } from '../ui/gift-ui.js';
import { createBox, remixBox, setRemixOf, themeOf } from '../core/state.js';
import { decodeBox } from '../core/codec.js';
import { READY_BOXES, SONGS, readyBox, songBox } from '../core/presets.js';
import { BOX } from '../world/box.js';
import { TITLE, SUB, giftTitle } from '../app/brand.js';

const V3 = THREE.Vector3;
const d2r = THREE.MathUtils.degToRad;
const TAN_H = Math.tan(d2r(14));
const KEY_SCALE = 1.8;               // 收礼时钥匙放大，手机上要一眼看见
// —— 竖屏取景（评审汇总 2.1）——
const DISC = 7.49;                   // 「转盘」按带黄铜边的圆盘算
const BOTTOM = 0.85;                 // 盒底前缘在屏高的哪里
const LID_DEG = 92;                  // 竖屏礼物流程里盖子开到 92 度（制作界面仍是 106），再横收一成、竖压到七成：俯角 52 度下盖子约占屏高 27%
const LID_SX = 0.91, LID_SZ = 0.745;
const STAGE_K = 1.2;                 // 主角在竖屏礼物流程里再放大一点（390 宽要到 44 像素）
// —— 收礼时间表（秒，从发条上满、松手那一刻算起；评审汇总第 5 节）——
const CUE = { move: 0.3, lidEnd: 1.5, note: 2.0, lock: 2.5, show: 2.7, letter: 5.8, unduck: 9.5 };
const AFTER_WAIT = 1.5;              // 正文出齐后多久出去向
const READ_SPEED = 8, MINI_WAIT = 3; // 每秒读几个字；读完后多久把信收小
const MINI = 0.29;                   // 收小后是原来的多大
const ERRORS = {
  UNKNOWN_VERSION: '这个盒子是用更新的版本做的，\n刷新一下页面再打开试试。',
  EMPTY_BOX: '这是个空盒子，\n里面还什么都没有放。',
  DEFAULT: '这个链接好像少了一截，\n盒子打不开。\n请对方再发一次完整的链接。',
};

export function initGift(app) {
  const bridge = createBridge(app);
  const { world } = bridge;
  const director = createDirector(world);
  const ui = createGiftUI((a, arg) => { const f = ACT[a]; if (f) f(arg); });
  const q = new URLSearchParams(location.search);

  let phase = 'idle';                 // home pick make compose send reopen | closed opening playing letter after rewind | error
  let phaseT = 0, nowT = 0;
  let intro = 1;                      // 盖子入场量 0..1
  let gift = null;                    // 收到的（或预览中的）盒子
  let preview = false;                // 送礼人在页内看对方会看到的样子
  let giftEmptyLetter = false;
  let keyMode = null;                 // null = 归 world 管；'wind' 跟手；'run' 自己走
  let keyAngle = 0, keyVel = 0, keyDir = -1, keyScale = 1;
  let spinOverride = null;
  let closedIdle = 0;
  let t0 = 0, cues = [], show = null;  // 收礼时间轴：上满那一刻、还没做的提示点、开场表演
  let locked = false;                 // 运镜结束，机位锁死
  let letterShown = false;
  let afterOn = false;                // 去向按钮出来过：再听一遍时一直留着
  let rows = 0, miniT = 0, miniTold = false;   // 信的行数；到哪一刻收小；收小的提示说过没有
  let slide = 0;                      // 挑盒子时整个画面横移（占屏宽）
  let lidK = 0;                       // 盖子压低的程度：竖屏礼物流程 1，制作界面与横屏 0
  const tweens = [];
  const capture = q.get('capture') === '1';
  const drafts = createDrafts({ enabled: !capture && !q.get('preset') && q.get('edit') !== '1' });
  const draft = { ...EMPTY_LETTER };  // 正在写的信；跟着盒子走，换盒子就换一封（useBox）
  let boxId = null, prefill = null;   // 眼前这只盒子的编号；自动填的称呼落款（回信）
  let pickIds = {}, reply = null;     // 这一趟挑盒里每只盒子的编号；在回谁的信
  let stash = null;                   // 被新盒子换下去的那只：撤销回来时信也跟着回来
  let composeFrom = 'pick', sendCtx = null, warned = false;
  let tagOn = false;
  const night = createNight(world);

  const setPhase = (p) => { phase = p; phaseT = 0; };
  const portrait = () => window.innerWidth < window.innerHeight;

  // ============ 小动画 ============
  function tween(seconds, fn, done, ease = (x) => x) {
    const tw = { t: 0, seconds, fn, done, ease };
    tweens.push(tw);
    return tw;
  }
  const stopTweens = () => { tweens.length = 0; };
  const setIntro = (k) => { intro = k; world.setTimeOfIntro(k); poseLid(); };
  /** 竖屏礼物流程：盖子立直、压低，把画面还给转盘；合上时恢复原样大小 */
  function poseLid() {
    const L = world.box.lid;
    const open = Math.min(1, Math.max(0, -L.rotation.x / d2r(BOX.lidOpenDeg)));
    L.rotation.x *= 1 + (LID_DEG / BOX.lidOpenDeg - 1) * lidK;
    L.scale.set(1 - (1 - LID_SX) * open * lidK, 1, 1 - (1 - LID_SZ) * open * lidK);
    world.stage.scale.setScalar(1 + (STAGE_K - 1) * lidK);
  }
  const wantLidK = () => (portrait() && phase !== 'make' && phase !== 'idle' ? 1 : 0);
  function snapLid() { lidK = wantLidK(); setIntro(intro); }

  // ============ 机位 ============
  const poseCache = new Map();
  /** 竖屏：只保证转盘和盒底。盒底前缘放在 bottom，盖子顶上剩多少算多少 */
  function tall({ pitch = 52, width = 0.96, bottom = BOTTOM, cx = 0.5 } = {}) {
    const { w, h } = director.size();
    const key = `${w}x${h}:${pitch}:${width}:${bottom.toFixed(4)}:${cx}`;
    let p = poseCache.get(key);
    if (!p) {
      p = director.anchor(director.fitDisc({ target: [0, 0, 0], pitch, yaw: 0, dist: 66 }, DISC, width, 0.37), BOX_FRONT, cx, bottom);
      if (poseCache.size > 40) poseCache.clear();
      poseCache.set(key, p);
    }
    return { ...p };
  }
  /** 竖屏：带盖子整个放进底部界面之上（写信时） */
  function whole({ inset, top = 0.03 }) {
    const { h } = director.size();
    const bottom = 1 - (inset + 10) / h;
    const a = d2r(LID_DEG), L = 16.65 * LID_SZ;
    let p = director.fitSpan({ target: [0, 0, 0], pitch: 48, yaw: 0, dist: 60 }, new V3(0, L * Math.sin(a), BOX.hingeZ + L * Math.cos(a)), BOX_FRONT, bottom - top);
    if (director.discSpan(p, DISC).w > 0.9) p = director.fitDisc(p, DISC, 0.9);
    return director.anchor(p, BOX_FRONT, 0.5, bottom);
  }
  /** 横屏：同默认全景（盖子上缘出画）。inset = 底部占掉的像素，side = 右侧占掉的像素 */
  function wide({ inset = 60, side = 0 } = {}) {
    const { w, h, aspect } = director.size();
    const free = (w - side) / w;
    const dist = 14.4 / (0.46 * free * 2 * TAN_H * Math.max(aspect, 1.5));
    return director.anchor({ target: [0, 0.4, 0], pitch: 31, yaw: 0, dist }, BOX_FRONT, free / 2, 1 - (inset + 10) / h);
  }
  /** 底部界面高的小屏上，盒底让到界面上沿 */
  const above = (el) => Math.min(BOTTOM, 1 - ((el.offsetHeight || 100) + 18) / director.size().h);
  const withSlide = (p) => ({ ...p, ox: p.ox + slide });
  const P = {
    home: () => withSlide(portrait() ? tall({ bottom: above(ui.R.home) }) : wide({ inset: 96 })),
    pick: () => withSlide(portrait() ? tall({ pitch: 54, width: 0.92, bottom: above(ui.R.pick) }) : wide({ inset: 124 })),
    compose: () => (portrait() ? whole({ inset: ui.R.compose.offsetHeight || 420 }) : wide({ inset: 30, side: 420 })),
    /** 合盖：钥匙侧一点对着镜头（正对着轴看，两个圆环只剩一条边），弯杆和余烬在左边 */
    closed: () => {
      const { aspect } = director.size();
      const dist = aspect < 1 ? 16.4 / (0.65 * 2 * TAN_H * aspect) : 16.4 / (0.56 * 2 * TAN_H);
      return director.anchor({ target: [0, -0.8, 0], pitch: 40, yaw: 15, dist }, new V3(0, -1.2, 0), aspect < 1 ? 0.53 : 0.48, aspect < 1 ? 0.42 : 0.43);
    },
    closeup: () => { const c = P.closed(); return { ...c, yaw: 20, pitch: 32, dist: c.dist * (portrait() ? 0.62 : 0.74) }; },
    send: () => {
      if (portrait()) {
        const { h, aspect } = director.size();
        const inset = (ui.R.send.offsetHeight || 380) / h;
        return director.anchor({ target: [0, -0.8, 0], pitch: 42, yaw: 14, dist: 16.4 / (0.7 * 2 * TAN_H * aspect) }, new V3(0, -1.2, 0), 0.5, (1 - inset) * 0.46);
      }
      return director.anchor({ target: [0, -0.8, 0], pitch: 40, yaw: 14, dist: 16.4 / (0.5 * 2 * TAN_H) }, new V3(0, -1.2, 0), (1 - 420 / window.innerWidth) / 2, 0.47);
    },
    /** 听曲子、看信：同一个机位，到位之后一动不动 */
    playing: () => (portrait() ? tall({ pitch: 50 }) : wide({ inset: 104 })),
    /** 坏链接：合着的盒子整个居中，卡片在它下面 */
    error: () => {
      const { aspect } = director.size();
      const dist = aspect < 1 ? 16.4 / (0.57 * 2 * TAN_H * aspect) : 16.4 / (0.40 * 2 * TAN_H);
      return director.anchor({ target: [0, -0.8, 0], pitch: 40, yaw: 10, dist }, new V3(-0.7, -1.2, 0), 0.5, aspect < 1 ? 0.30 : 0.27);
    },
  };

  // ============ 盖子上的信、钥匙：世界点 ============
  const tmp = new V3(), tmp2 = new V3(), scr = {}, scr2 = {};
  function lidPoint(x = 0, z = LID_CENTER) { world.box.lid.updateWorldMatrix(true, false); return world.box.lid.localToWorld(tmp.set(x, 0, z)).clone(); }
  function keyPoint() { world.box.key.updateWorldMatrix(true, false); return world.box.key.localToWorld(tmp2.set(1.0, 0, 0)).clone(); }
  let keyScreen = { x: 0, y: 0 };

  // ============ 拧发条 ============
  const hintOf = (p, pressing) => {
    if (p >= 1) return pressing ? '松手' : '';
    if (p <= 0) return pressing ? '转起来' : closedIdle > 3 ? '按住钥匙转一圈，或者长按' : '按住钥匙，转一圈';
    if (p > 0.82) return '快满了';
    return p > 0.45 ? '再转一点' : pressing || winder.running ? '转起来' : '再转转';
  };
  const winder = createWinder({
    el: ui.hit,
    center: () => keyScreen,
    onPress() { bridge.unlock(); keyMode = 'wind'; closedIdle = 0; },
    /** 真的按住或转起来了，才推近；点一下镜头不动 */
    onGrip() {
      const { w, h } = director.size();
      const k = director.project(keyPoint(), {});
      director.pin(keyPoint, k.x / w, k.y / h);
      director.go(P.closeup, 1.1);
    },
    onTap() {
      bridge.unlock();
      closedIdle = -1.2;
      flash = 1;
      ui.clickFlash();
      buzz(10);
      settle();
    },
    onClick(n, last) {
      bridge.fx('ratchet', { intensity: 0.35 + 0.65 * (n / 12), velocity: 0.8 });
      flash = 1;
      ui.clickFlash();
      buzz(last ? 18 : 7);
    },
    onRelease(full) {
      bridge.unlock();                 // 触屏：松手才算用户激活，声音在这里真正解锁
      if (full) startOpening(); else { closedIdle = -1.2; settle(); }
    },
  });
  function buzz(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* 忽略 */ } }
  /** 没满就松手：推回合盖机位 */
  function settle() {
    if (director.pinned) director.go(P.closed, 0.9);
    setTimeout(() => { if (phase === 'closed' && !winder.pressing) director.unpin(); }, 900);
  }
  let flash = 0;

  // ============ 收礼 ============
  function enterGift(box) {
    gift = box;
    document.title = giftTitle(box.letter.to);
    bridge.loadBox(box);
    bridge.onWarm(prewarm);
    startGift();
  }
  /** 合着盖时盘面没画过，着色器要到掀盖那一刻才编译，会卡住两三秒。着色器先在后台编好（world.warm），趁还没出第一帧，开着盖在同一个任务里画一遍（屏幕上看不到） */
  function prewarm() {
    const k = intro;
    try {
      setIntro(1);
      const p = P.playing();
      director.place(world.camera, p);
      world.update(0, nowT);
      world.render();
    } catch (e) { console.warn('[gift] 预热失败', e); } finally { setIntro(k); }
  }
  function startGift() {
    giftEmptyLetter = isEmptyLetter(gift.letter);
    // 开场表演：起头的那一样先拿开，开盖后由它落下来。落的时候灯在第几拍附近
    const beatSec = bridge.lapSeconds(gift) / 32;
    try { show = pickShow(gift, Math.round((CUE.show - CUE.note) / beatSec)); } catch (e) { show = null; }
    resetClosed();
  }
  function resetClosed() {
    stopTweens();
    bridge.setEditing(false);
    bridge.duck(false);
    bridge.stop(true); bridge.seek(0);
    if (show) bridge.show(show.partial);
    curl();
    letterShown = false; locked = false; afterOn = false; miniT = 0; cues = []; slide = 0; spinOverride = null;
    ui.hideLetter();
    rows = 0;
    if (!giftEmptyLetter) { rows = ui.fillLetter(gift.letter); ui.warmLetter(); }      // 趁合着盖先排好版、先画一遍
    ui.setTag(gift.letter.to);
    winder.reset(); winder.enable(true);
    keyMode = 'wind'; keyAngle = 0; keyScale = KEY_SCALE; closedIdle = 0; tagOn = true;
    setPhase('closed');
    ui.setHint(hintOf(0, false));
    intro = 0; snapLid();
    night.text.set(null, true);
    director.unpin();
    director.go(P.closed, 0);
    ui.screens(['key', 'tag', 'hint', ...(preview ? ['preview'] : [])]);
  }
  /** 主角：合盖时团着睡，开盖 1.5 秒处醒来看向你 */
  let curled = false;
  function curl() { curled = true; bridge.act('curl'); }
  function wake() { if (curled) { curled = false; bridge.act('wake'); } }
  /** 收礼时屏上有什么：去向出来过就一直留着；画布始终点不到 */
  function hud() { ui.screens([...(afterOn ? ['after'] : []), ...(preview ? ['preview'] : [])]); ui.root.classList.add('covering'); }
  /** 从发条上满那一刻起的时间轴。again：再听一遍，机位已经在位，不再运镜；信读过了，直接贴成小的 */
  function timeline(again) {
    const inkEnd = INK.first + Math.max(0, rows - 1) * INK.row + INK.dur;               // 正文出齐（从揭信算起）
    const readEnd = Math.max(inkEnd, countChars(gift.letter.text) / READ_SPEED);          // 读完
    t0 = nowT;
    cues = [
      [CUE.move, () => {
        bridge.fx('lid', { velocity: 0.8 });
        director.unpin();
        director.go(P.playing, again ? 0 : Math.max(0.2, CUE.lock - (nowT - t0)));
      }],
      [CUE.lidEnd, wake],
      [CUE.note, () => { spinOverride = null; bridge.seek(0); bridge.play(true); }],
      [CUE.lock, () => { setIntro(1); locked = true; setPhase('playing'); hud(); }],
      [CUE.show, perform],
      ...(giftEmptyLetter ? [[CUE.letter, showAfter]]
        : again ? [[CUE.letter, () => { letterShown = true; toMini(); showAfter(); }]]
          : [[CUE.letter, showLetter], [CUE.letter + inkEnd + AFTER_WAIT, showAfter], [CUE.unduck, () => bridge.duck(false)]]),
    ];
    cues.sort((a, b) => a[0] - b[0]);
    miniT = again || giftEmptyLetter ? 0 : CUE.letter + readEnd + MINI_WAIT;
  }
  /** 信收成小小一张，贴在盖子上沿右角（露出夜空）。正放大看着就先不收 */
  function toMini() {
    miniT = 0;
    if (!letterShown || ui.reading) return;
    const p = miniPoint();
    ui.setMini(p.x, p.y, MINI, !miniTold);
    miniTold = true;
  }
  /** 盖子右上沿在屏幕上的一点；盖子上缘出画时沿盖边往下找，保证整张在屏内 */
  function miniPoint() {
    const W = window.innerWidth, { w, h } = ui.miniSize(MINI), o = {};
    const x1 = W - w / 2 - 10, y0 = h / 2 + (preview ? 58 : 14);
    for (let a = 40; a <= 90; a += 2) {
      director.project(lidPoint(Math.sin(d2r(a)) * BOX.lidR, LID_CENTER + Math.cos(d2r(a)) * BOX.lidR), o);
      if (o.y >= y0 || a === 90) return { x: Math.min(x1, o.x), y: Math.max(y0, o.y) };
    }
    return { x: x1, y: y0 };
  }
  /** 点信：放大看；再点收成小的（还没收过就算读完了） */
  function tapLetter(v = !ui.reading) {
    if (!letterShown) return;
    ui.toggleRead(v);
    if (!v) setTimeout(() => { if (letterShown && !ui.reading) toMini(); }, 280);      // 先落回原处，再收小
  }
  function startOpening() {
    winder.enable(false);
    keyMode = 'run';
    keyAngle = currentKey; keyVel = 0;
    keyDir = winder.direction;         // 上紧时顺着拧，走起来就反着松
    tagOn = false;
    ui.screens(['tag', ...(preview ? ['preview'] : [])]);
    ui.dropTag();
    setPhase('opening');
    timeline(false);
  }
  let currentKey = 0;
  /** 开场表演：拿开的那一样落下来，连锁当场传一遍；没有反应的盒子由灯带着草亮一圈 */
  function perform() {
    if (show) { bridge.show(gift, { animate: true, placed: { ring: show.item.ring, step: show.item.step } }); return; }
    world.kickLantern(2);
    bridge.act('wonder', { x: 0, z: 2 });
    for (let i = 0; i < 8; i++) {
      setTimeout(() => { if (!locked) return; const a = (bridge.beat() * Math.PI * 2) / 32 + i * 0.16, r = 6.2 - i * 0.55; world.pulseAt(Math.sin(a) * r, Math.cos(a) * r, 0.9); }, i * 90);
    }
  }
  function showLetter() {
    letterShown = true;
    const p = director.project(lidPoint(), {});
    ui.peelLetter(p.x, p.y);
    bridge.fx('place', { velocity: 0.35 });
    bridge.duck(true);
    setPhase('letter');
  }
  /** 这盒子里有几处收礼人自己还没做出来过（本机图鉴比出来；预览时按一处都没见过算） */
  function unknownCount(box) {
    const d = bridge.derive(box);
    const ids = [...d.fired, ...d.wonderIds];
    return { total: ids.length, unknown: ids.filter((id) => preview || !bridge.knows(id)).length };
  }
  function showAfter() {
    const { total, unknown } = unknownCount(gift);
    let line = '';
    if (total) line = unknown ? `这盒里藏着 ${unknown} 个你没试过的搭配，自己摆摆看` : '这盒里的搭配，你都试过了';
    ui.setAfter({ from: gift.letter.from, line, canTry: unknown > 0, credit: gift.remixOf ? `改自${gift.remixOf}的盒子` : '', canOpen: !gift.secret });
    afterOn = true;
    hud();
    setPhase('after');
  }
  function again() {
    if (!locked || !afterOn) return;
    ui.hideLetter();
    locked = false;
    hud();
    letterShown = false; cues = []; miniT = 0;
    bridge.duck(false);
    bridge.stop();
    setPhase('rewind');
    const k0 = intro;
    bridge.fx('lid', { velocity: 0.4 });
    keyMode = 'run'; keyVel = 0;
    let n = 0;
    tween(1.1, (x) => setIntro(0.0968 + (k0 * 0.62 - 0.0968) * (1 - x)), () => {
      bridge.stop(true); bridge.seek(0);
      if (show) bridge.show(show.partial);
      curl();
      tween(0.9, (x) => {
        keyAngle += 0.11 * -keyDir;
        while (n < Math.floor(x * 10)) { n++; bridge.fx('ratchet', { intensity: 0.4 + n * 0.05, velocity: 0.7 }); }
      }, () => { setPhase('opening'); timeline(true); });
    }, easeOut);
  }

  // ============ 页内预览（先打开看看） ============
  function enterPreview() {
    if (!sendCtx) return;
    stopTweens();
    preview = true;
    gift = structuredClone(sendCtx.box);
    startGift();
  }
  function endPreview() {
    if (!preview) return;
    preview = false;
    cues = []; show = null; locked = false; afterOn = false; miniT = 0;
    bridge.duck(false);
    bridge.stop(true); bridge.seek(0);
    bridge.show(sendCtx.box);
    wake();
    gift = null; letterShown = false; tagOn = false; spinOverride = null;
    winder.enable(false);
    ui.hideLetter();
    keyMode = null; keyScale = 1; world.box.key.scale.setScalar(1);
    setIntro(0);
    ui.screens(['send']);
    setPhase('send');
    director.unpin();
    director.go(P.send, 0);
  }

  // ============ 首页、挑盒子 ============
  const picks = [...READY_BOXES.map((b) => ({ id: b.id, name: b.name, box: () => readyBox(b.id) })), ...SONGS.map((s) => ({ id: s.id, name: s.name, box: () => songBox(s.id) }))].slice(0, 4);
  let pickI = 0, switching = false, swiped = false;
  const pickText = () => ({ title: picks[pickI].name, theme: themeOf(picks[pickI].box()) });
  // —— 信跟着盒子走 ——
  /** 眼前换成编号为 id 的盒子：有写到一半的信就续上，没有就是一张白纸（回信时填好称呼落款） */
  function useBox(id, fill = null) {
    boxId = id; prefill = fill;
    Object.assign(draft, EMPTY_LETTER, fill || {}, drafts.letter(id) || {});
  }
  const saveLetter = () => drafts.saveLetter(boxId, draft);
  /** 有没有自己写过的字（回信自动填的称呼、落款不算） */
  const written = () => ['to', 'text', 'from'].some((k) => draft[k] && draft[k] !== ((prefill && prefill[k]) || ''));
  const usePick = () => { const k = picks[pickI].id; useBox(pickIds[k] || (pickIds[k] = newBoxId()), reply); };
  function leaveGift() {
    gift = null; preview = false; cues = []; show = null; locked = false; letterShown = false; afterOn = false; miniT = 0;
    bridge.duck(false);
    wake();
    ui.hideLetter();
    keyMode = null; keyScale = 1; world.box.key.scale.setScalar(1);
    spinOverride = null; winder.enable(false);
    stopTweens(); switching = false; slide = 0;
  }
  function enterHome(first) {
    leaveGift();
    document.title = TITLE;
    pickIds = {}; reply = null;        // 下一趟挑盒都是新开的盒子
    bridge.setEditing(false);
    setPhase('home');                  // 先换状态再换盒子：展示用的盒子不能存成草稿
    bridge.loadBox(picks[pickI].box());
    intro = 1; snapLid();
    bridge.play(true);
    ui.setHome({ resume: drafts.has, count: drafts.count });
    ui.screens(['home']);
    night.text.set({ title: TITLE, sub: SUB, theme: themeOf(picks[pickI].box()) }, true);
    if (world.night) world.night.soon(nowT, 1.6);         // 第一眼就有一颗
    director.go(P.home, first ? 0 : 0.6);
  }
  function enterPick(load) {
    guard();
    bridge.setEditing(false);
    setPhase('pick');
    if (load) bridge.loadBox(picks[pickI].box());
    usePick();
    setIntro(1);
    bridge.play(true);
    ui.setPick({ name: picks[pickI].name, index: pickI, total: picks.length, hint: !swiped });
    night.text.set(pickText());
    ui.screens(['pick']);
    director.go(P.pick, 0.6);
    // 第一次来：自己往旁边带一下，告诉人可以滑
    if (!swiped) tween(1.7, (x) => { if (switching) return; const u = Math.max(0, (x - 0.55) / 0.45); slide = 0.055 * Math.sin(Math.PI * u); }, () => { if (!switching) slide = 0; });
  }
  function switchPick(d) {
    if (phase !== 'pick' || switching) return;
    switching = swiped = true;
    stopTweens();
    pickI = (pickI + d + picks.length) % picks.length;
    ui.setPick({ name: picks[pickI].name, index: pickI, total: picks.length, hint: false });
    night.text.set(null);
    bridge.fx('lid', { velocity: 0.3 });
    bridge.stop(true);
    tween(0.34, (x) => { setIntro(0.6 * (1 - Math.min(1, x * 1.25))); slide = d * 1.15 * Math.max(0, (x - 0.25) / 0.75) ** 2; }, () => {
      bridge.loadBox(picks[pickI].box());
      usePick();
      bridge.seek(0);
      slide = -d * 1.15;
      night.text.set(pickText(), true);
      tween(0.6, (x) => { const e = easeOut(x); slide = -d * 1.15 * (1 - Math.min(1, e * 1.1)); setIntro(Math.max(0, (x - 0.15) / 0.85)); }, () => {
        slide = 0; setIntro(1); switching = false;
        if (phase === 'pick') bridge.play(true);
      });
    });
  }
  function enterMake() {
    guard();
    leaveGift();
    night.text.set(null, true);
    setPhase('make');
    intro = 1; snapLid();
    ui.screens([]);
    director.release();
    bridge.setEditing(true);
    bridge.play(true);
    refreshRemix();
  }
  const sigOf = (b) => JSON.stringify([b.items, b.wires]);
  /** 用 b 开始摆。已经有作品时先把作品放回盘上，再换成 b：撤销一步就回得去，并说一声。id：b 的编号（接着改同一只盒子时沿用，信也跟着） */
  function makeWith(b, note, id = newBoxId()) {
    const old = drafts.has ? drafts.box() : null;
    stash = null;
    if (old && bridge.loadBox(old).ok !== false) {
      stash = { id: drafts.boxId, sig: sigOf(bridge.getBox()) };
      bridge.loadBox(b, { history: true });
      enterMake();
      offerUndo(note);
    } else { bridge.loadBox(b); enterMake(); }
    useBox(id, id === boxId ? prefill : null);
  }
  function resumeMake() {
    const b = drafts.box();
    stash = null;
    if (!b || bridge.loadBox(b).ok === false) { drafts.drop(); bridge.loadBox(createBox()); }
    useBox(drafts.boxId || newBoxId());
    enterMake();
  }
  /** 自己摆：有摆到一半的接着摆，没有就一只空盒 */
  function startMake() {
    if (drafts.has) { resumeMake(); return; }
    stash = null;
    bridge.loadBox(createBox());
    useBox(newBoxId());
    enterMake();
  }
  let undoing = false;
  function offerUndo(text) {
    ui.snack(text, '撤销', () => { undoing = true; bridge.undo(); undoing = false; ui.snackHide(); ui.toast('换回来了'); });
  }

  // ============ 浏览器的后退：一层一层退回首页，不直接离开 ============
  function guard() {
    if (capture || q.get('edit') === '1' || q.get('preset')) { clearHash(); return; }
    try {
      // 从收到的礼物过来的：网址里的礼物留在上一条记录里，后退还能再打开它
      if (location.hash || !(history.state && history.state.mb)) history.pushState({ mb: 1 }, '', location.pathname + location.search);
    } catch (e) { clearHash(); }
  }
  function goHome() { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); sendCtx = null; enterHome(false); }
  window.addEventListener('popstate', () => {
    if (location.hash.length > 1) return;                         // 退回到礼物链接：hashchange 会重新打开它
    if (phase === 'pick' || phase === 'make' || phase === 'error') { goHome(); return; }
    if (phase === 'home' || phase === 'idle') return;
    if (ui.zoomOpen) ui.show(ui.R.zoom, false);
    else if (preview) endPreview();
    else if (phase === 'send') closeSend();
    else if (phase === 'compose') closeCompose();
    guard();
  });
  function clearHash() { if (location.hash) { try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* 忽略 */ } } }

  // ============ 写信、送出 ============
  function openCompose() {
    const box = bridge.getBox();
    if (!box.items.length) { ui.toast('盒子还是空的，先放点什么进去'); return; }
    guard();
    composeFrom = phase === 'make' ? 'make' : 'pick';
    if (composeFrom === 'make') drafts.saveBox(box, boxId);      // 给它写信也算动过手：刷新回来盒子和信都在
    bridge.setEditing(false);
    setPhase('compose');
    warned = false;
    ui.warnSend(null);
    ui.snackHide();
    ui.fillCompose(draft, box.remixOf, LIMITS, written());
    ui.screens(['compose']);
    ui.viewport();
    night.text.set(null);
    director.go(P.compose, 0.6);
  }
  function closeCompose() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (composeFrom === 'make') enterMake(); else enterPick(false);
  }
  /** 东西太少或没写字：先说一声，再按一次照样送出 */
  function sendWarning(letter, n) {
    const a = [];
    if (n < 3) a.push(`里面只有 ${n} 样东西`);
    if (!letter.text) a.push('还没写一句话');
    return a.length ? `${a.join('，也')}，对方打开会有点空。` : '';
  }
  function openSend() {
    const letter = finish(draft);
    const warn = sendWarning(letter, bridge.getBox().items.length);
    if (warn && !warned) { warned = true; ui.warnSend(warn); return; }
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    Object.assign(draft, letter);
    saveLetter();
    bridge.patchBox({ letter, secret: draft.secret });
    const box = { ...bridge.getBox(), letter, secret: draft.secret };
    let links;
    try { links = makeLinks(box); } catch (e) { console.error('[gift] 编码失败', e); ui.toast('这个盒子装不进链接，删掉一两样再试'); return; }
    sendCtx = { box, links, ratio: '3:4', covers: {} };
    ui.openSend({ share: canShare(), wechat: isWeChat, secret: draft.secret, lead: leadOf(letter.to), host: pageUrl().replace(/index\.html$/, '') });
    ui.screens(['send']);
    setPhase('send');
    // 微信右上角转发的是当前网址，所以送出页把网址换成礼物链接；关掉时换回来
    if (isWeChat) { try { history.replaceState(history.state, '', (draft.secret ? links.secret : links.open)); document.title = giftTitle(letter.to); } catch (e) { /* 忽略 */ } }
    director.go(P.send, 0.9);
    const ctx = sendCtx;
    setTimeout(() => {
      if (sendCtx !== ctx || phase !== 'send') return;
      cover('3:4');
      bridge.stop();
      const k0 = 0.62;
      bridge.fx('lid', { velocity: 0.5 });
      tween(1.2, (x) => setIntro(k0 * (1 - x)), null, (x) => x * x * (3 - 2 * x));
    }, 350);                          // 面板滑完再拍，拍的那一下会顿
  }
  function cover(ratio) {
    const c = sendCtx;
    if (!c) return;
    c.ratio = ratio;
    if (!c.covers[ratio]) {
      const k = intro;
      try { c.covers[ratio] = makeCover({ bridge, director, box: c.box, ratio, stage: world.stage }); } catch (e) { console.error('[gift] 封面失败', e); ui.toast('封面没拍成，链接照样能用'); return; } finally { setIntro(k); }
    }
    ui.setCover(c.covers[ratio]);
  }
  function closeSend() {
    stopTweens();
    sendCtx = null;
    if (isWeChat) { clearHash(); document.title = TITLE; }
    const k0 = intro;
    bridge.fx('lid', { velocity: 0.5 });
    const back = () => { setIntro(1); if (composeFrom === 'make') enterMake(); else enterPick(false); };
    ui.screens([]); ui.root.classList.add('covering');
    setPhase('reopen');
    director.go(composeFrom === 'make' ? P.home : P.pick, 0.8);
    tween(0.8, (x) => setIntro(k0 + (1 - k0) * x), back);
  }
  const mainKind = () => (sendCtx && sendCtx.box.secret ? 'secret' : 'open');
  const otherKind = () => (mainKind() === 'secret' ? 'open' : 'secret');
  /** lead：带上那句引导语（链接另起一行） */
  async function doCopy(which, btn, lead) {
    if (!sendCtx) return;
    const url = sendCtx.links[which];
    const text = lead ? messageOf(sendCtx.box.letter.to, url) : url;
    const ok = await copyText(text);
    ui.copied(btn, ok, text);
    if (!ok) ui.toast(isTouch() ? '长按下面的字，全选后复制' : '已选中，按 Ctrl+C 复制');
  }

  // ============ 异常 ============
  function enterError(code) {
    bridge.setEditing(false);
    bridge.stop(true); bridge.seek(0);
    setPhase('error');
    intro = 0; snapLid();
    night.text.set(null, true);
    ui.setError(ERRORS[code] || ERRORS.DEFAULT);
    ui.screens(['error']);
    director.go(P.error, 0);
  }

  // ============ 制作界面里的两样：写信、改自 ============
  const remixEl = document.createElement('div');
  remixEl.className = 'mbg-remix hit';
  remixEl.addEventListener('click', (e) => { if (e.target.closest('button')) { bridge.patchBox({ remixOf: '' }); refreshRemix(); } });
  function refreshRemix() {
    const name = bridge.getBox().remixOf;
    remixEl.textContent = '';
    if (!name) return;
    remixEl.append(`改自${name}的盒子`);
    const b = document.createElement('button');
    b.textContent = '×'; b.setAttribute('aria-label', '去掉');
    remixEl.appendChild(b);
  }
  {
    const uiRoot = bridge.uiRoot();
    const write = document.createElement('button');
    write.className = 'mbg-red mbg-write hit';
    write.textContent = '写信';
    write.addEventListener('click', openCompose);
    const home = document.createElement('button');
    home.className = 'mbg-home-btn mbg-brass hit';
    home.setAttribute('aria-label', '回首页');
    home.innerHTML = ui.HOME_ICON;
    home.addEventListener('click', goHome);
    if (uiRoot && drafts.enabled) uiRoot.appendChild(home);
    const top = uiRoot && uiRoot.querySelector('.mb-top');
    if (top) top.prepend(write); else if (uiRoot) { write.style.cssText = 'position:absolute;right:58px;top:12px'; uiRoot.appendChild(write); }
    if (uiRoot) uiRoot.appendChild(remixEl);
    const wrap = document.createElement('style');
    wrap.textContent = '.mb-ui .mbg-remix button{border:0;background:none;font-size:16px;color:inherit;padding:0 8px;cursor:pointer}';
    document.head.appendChild(wrap);
  }
  bridge.onBoxChange((b) => {
    if (phase !== 'make' || !bridge.editing) return;
    refreshRemix();
    if (stash && sigOf(b) === stash.sig) { const id = stash.id; stash = null; useBox(id); }   // 撤销回换下去的那只：信跟着回来
    drafts.saveBox(b, boxId);          // 每一步都存，撤销、重做也是
    if (!undoing) ui.snackHide();
  });
  bridge.onReplace(({ name }) => { if (phase === 'make') offerUndo(`已换成「${name}」`); });

  const ACT = {
    home: goHome,
    pick: () => { bridge.unlock(); pickIds = {}; reply = null; enterPick(false); },
    make: () => { bridge.unlock(); startMake(); },
    fresh: () => { bridge.unlock(); makeWith(createBox(), '已换成一只空盒子'); },
    tweak: () => { bridge.unlock(); makeWith(bridge.getBox(), `已换成「${picks[pickI].name}」`, boxId); },
    write: openCompose,
    prev: () => switchPick(-1), next: () => switchPick(1),
    swipe: (d) => switchPick(d),
    'compose-close': closeCompose,
    'letter-input': ({ key, value }) => {
      if (phase !== 'compose') return;
      draft[key] = field(key, value);
      saveLetter();
      if (warned) { warned = false; ui.warnSend(null); }
    },
    'letter-clear': () => { Object.assign(draft, { to: '', text: '', from: '' }); saveLetter(); ui.clearCompose(draft); },
    mode: (secret) => { draft.secret = secret; saveLetter(); },
    'remix-off': () => { bridge.patchBox({ remixOf: '' }); ui.fillCompose(draft, '', LIMITS, written()); },
    send: openSend,
    'send-close': closeSend,
    copy: () => doCopy(mainKind(), 'copy', true),
    'copy-link': () => doCopy(mainKind(), 'copy-link'),
    'copy-other': () => doCopy(otherKind(), 'copy-other'),
    more: () => ui.toggleMore(),
    ratio: cover,
    zoom: () => { if (sendCtx && sendCtx.covers[sendCtx.ratio]) ui.show(ui.R.zoom, true); },
    'zoom-close': () => ui.show(ui.R.zoom, false),
    share: async () => {
      if (!sendCtx) return;
      const ok = await systemShare({ title: giftTitle(sendCtx.box.letter.to), text: leadOf(sendCtx.box.letter.to), url: sendCtx.links[mainKind()] });
      if (!ok) ui.toast('系统没让分享，复制链接发给对方吧');
    },
    save: (e) => { if (isTouch()) { e.preventDefault(); ui.toast('长按图片，存到相册'); } },
    preview: () => { bridge.unlock(); enterPreview(); },
    'preview-end': endPreview,
    letter: () => tapLetter(),
    tap: () => { if (ui.reading) tapLetter(false); },
    again,
    /** 最下面那行「自己摆摆看」 */
    try: () => {
      if (preview) { ui.toast('对方点这里，可以自己摆'); return; }
      bridge.unlock();
      leaveGift();
      document.title = TITLE;
      startMake();
    },
    open: () => {
      if (preview) { ui.toast('对方点这里，可以拆开看、接着改'); return; }
      if (!gift || gift.secret) return;
      const r = remixBox(gift);
      if (!r.ok) return;
      let b = r.box;
      if (!b.remixOf) { const x = setRemixOf(b, '别人'); if (x.ok) b = x.box; }
      document.title = TITLE;
      const had = drafts.has;
      makeWith(b, '已换成拆开的这只盒子');
      if (!had) ui.toast('这是一份副本，随便拆');
    },
    mine: () => {
      const back = gift && gift.letter.from;
      if (preview) { ui.toast(back ? '对方点这里，可以回你一个' : '对方点这里，可以自己做一个'); return; }
      bridge.unlock();
      pickIds = {};
      // 回一个：给 = 对方的落款，落款 = 这封信的收件人
      reply = back ? { to: field('to', gift.letter.from), from: field('from', gift.letter.to) } : null;
      leaveGift();
      document.title = TITLE;
      enterPick(true);
    },
  };

  // ============ 每帧 ============
  let resized = false;
  window.addEventListener('resize', () => { resized = true; });
  function frame(dt, T) {
    phaseT += dt;
    // 卡顿时运镜按真实时间追上，不拖长（dt 封顶 0.1 秒）
    const real = Math.min(8, Math.max(dt, T - nowT));
    nowT = T;
    for (const tw of tweens.slice()) {
      if (!tweens.includes(tw)) continue;                 // 前一个的收尾里被清掉了
      tw.t += dt;
      const x = Math.min(1, tw.t / tw.seconds);
      tw.fn(tw.ease(x));
      const at = tweens.indexOf(tw);
      if (x >= 1 && at >= 0) { tweens.splice(at, 1); if (tw.done) tw.done(); }
    }
    // 盖子压低、主角放大：制作界面与礼物流程之间平滑过去
    const want = wantLidK();
    if (lidK !== want) { const d = want - lidK; lidK = Math.abs(d) < 0.004 ? want : lidK + d * Math.min(1, dt * 6); setIntro(intro); }
    if (phase === 'closed') {
      winder.update(dt);
      closedIdle += dt;
      const pr = winder.progress;
      flash = Math.max(0, flash - dt / 0.12);
      setIntro(0.0968 * pr);           // 0.3 秒处：灯芯从余烬升到两成亮，盖子还没动
      world.box.introState().lamp += 0.08 * flash + 0.04 * pr;
      const idle = !winder.pressing && !winder.running && closedIdle > 0.4;
      // 呼吸：每 2.5 秒左右各 20 度再回弹
      let w = 0;
      if (idle) {
        const t = closedIdle % 2.5;
        const A = THREE.MathUtils.degToRad(20);
        w = t < 1.6 ? -A * Math.sin((t / 1.6) * Math.PI * 2) * (1 - 0.15 * t) : A * 0.18 * Math.sin((t - 1.6) * 9) * Math.exp(-(t - 1.6) * 4);
      }
      currentKey = winder.keyAngle + w;
      ui.setWind({ progress: pr, pressing: winder.pressing, idle });
      if (phase === 'closed') ui.setHint(hintOf(pr, winder.pressing));
    }
    const rt = nowT - t0;
    if (phase === 'opening') {
      // 0.3 到 1.5 秒盖子和弯杆，1.5 到 2.5 秒灯亮
      const sec = rt < CUE.move ? 0.3 : rt < CUE.lidEnd ? 0.3 + ((rt - CUE.move) / (CUE.lidEnd - CUE.move)) * 1.6 : 1.9 + ((rt - CUE.lidEnd) / (CUE.lock - CUE.lidEnd)) * 1.2;
      setIntro(Math.min(3.1, sec) / 3.1);
      // 1.4 到 2.0 秒转盘从静止加速到正常转速，2.0 秒正好第一拍到灯下
      if (rt < CUE.note) {
        const v = (Math.PI * 2) / bridge.lapSeconds(bridge.getBox());
        const u = Math.max(0, rt - 1.4);
        spinOverride = v * 0.3 - (v * u * u) / 1.2;
      }
    }
    while (cues.length && rt >= cues[0][0]) cues.shift()[1]();
    if (miniT && rt >= miniT && letterShown) toMini();
    if (spinOverride !== null) world.setSpin(spinOverride);
    if (keyMode === 'run') {
      const v = ((Math.PI * 2) / bridge.lapSeconds(bridge.getBox())) * 4;
      keyVel += (v - keyVel) * Math.min(1, dt * 1.6);
      if (phase !== 'rewind') keyAngle += keyVel * dt * keyDir;
      currentKey = keyAngle;
    }
    if (keyMode) world.box.setKeyTurn(currentKey);
    const wantScale = phase === 'closed' || phase === 'error' ? KEY_SCALE : 1;
    keyScale += (wantScale - keyScale) * Math.min(1, dt * 2.2);
    if (phase !== 'make' && phase !== 'idle') world.box.key.scale.setScalar(keyScale);

    director.update(phase === 'opening' || phase === 'playing' ? real : dt);
    night.text.update(dt, world.camera, Math.min(1, Math.max(0, (intro - 0.5) / 0.35)), portrait() ? LID_CENTER + 1.3 : 2.45, portrait() ? 1 : 0.6);
    if (!director.active) return;
    if (resized) { resized = false; if (ui.mini && letterShown) { const p = miniPoint(); ui.setMini(p.x, p.y, MINI, false); } }
    if (phase === 'closed' || (phase === 'opening' && phaseT < 1.6)) {
      const k = director.project(keyPoint(), scr);
      keyScreen = { x: k.x, y: k.y };
      const up = director.project(keyPoint().add(new V3(0, 1, 0)), scr2);
      const keyR = Math.abs(keyScreen.y - up.y) * 0.75 * keyScale;      // 钥匙两个圆环在屏幕上的半径
      const keyUi = Math.min(1.8, Math.max(1, (keyR + 14) / 56));
      ui.placeKey(keyScreen.x, keyScreen.y, keyUi);
      if (tagOn) {
        const W = window.innerWidth, H = window.innerHeight;
        const half = ui.tagWidthReal() / 2 + 10;
        const tx = Math.min(W - half, Math.max(half, k.x - Math.min(40, W * 0.06)));
        const ty = Math.min(H - 150, k.y + 34 + 58 * keyUi);
        ui.placeTag(k.x, k.y + 14, tx, ty, 2.2 * Math.sin(phaseT * 1.7) + 0.8 * Math.sin(phaseT * 2.9));
      }
    }
  }
  bridge.onFrame(frame);
  weixinEarlyUnlock(() => bridge.unlock());

  // ============ 入口 ============
  const hash = location.hash.replace(/^#/, '');
  if (hash) {
    let raw = hash;
    try { raw = decodeURIComponent(hash); } catch (e) { /* 原样交给解码器报错 */ }
    const r = decodeBox(raw);
    if (!r.ok) enterError(r.error.code);
    else if (!r.box.items.length) enterError('EMPTY_BOX');
    else enterGift(r.box);
  } else if (q.get('capture') === '1' || q.get('preset') || q.get('edit') === '1') {
    setPhase('make');
    useBox(newBoxId());
    refreshRemix();
  } else enterHome(true);
  window.addEventListener('hashchange', () => { if (location.hash.length > 1) location.reload(); });

  function measure() {
    const W = window.innerWidth, H = window.innerHeight, o = {}, v = new V3();
    const span = (pts) => {
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const p of pts) { director.project(p, o); x0 = Math.min(x0, o.x); x1 = Math.max(x1, o.x); y0 = Math.min(y0, o.y); y1 = Math.max(y1, o.y); }
      return { x0, x1, y0, y1 };
    };
    const ring = (r, f) => Array.from({ length: 180 }, (_, i) => f(Math.sin((i * Math.PI) / 90) * r, Math.cos((i * Math.PI) / 90) * r));
    const disc = span(ring(DISC, (x, z) => new V3(x, 0, z))), grass = span(ring(7.2, (x, z) => new V3(x, 0, z)));
    world.box.lid.updateWorldMatrix(true, false);
    const lid = span(ring(BOX.lidR, (x, z) => world.box.lid.localToWorld(v.set(x, 0, LID_CENTER + z)).clone()));
    const unit = span([new V3(-1, 0.8, 0), new V3(1, 0.8, 0)]);
    const r3 = (x) => +x.toFixed(3);
    return {
      discW: r3((disc.x1 - disc.x0) / W), tableH: r3((grass.y1 - grass.y0) / H), tablePx: Math.round(grass.y1 - grass.y0), tableY: [Math.round(grass.y0), Math.round(grass.y1)],
      lidH: r3((lid.y1 - Math.max(0, lid.y0)) / H), lidPx: Math.round(lid.y1 - Math.max(0, lid.y0)), lidY: [Math.round(lid.y0), Math.round(lid.y1)],
      pxPerUnit: +((unit.x1 - unit.x0) / 2).toFixed(1), stage: +world.stage.scale.x.toFixed(2),
    };
  }

  window.__gift = {
    get phase() { return phase; },
    get progress() { return winder.progress; },
    get pick() { return picks[pickI].id; },
    get draft() { return { ...draft }; },
    get links() { return sendCtx && { ...sendCtx.links }; },
    get cover() { return sendCtx && sendCtx.covers[sendCtx.ratio]; },
    get gift() { return gift && structuredClone(gift); },
    get key() { return { ...keyScreen, angle: currentKey }; },
    get preview() { return preview; },
    get hasDraft() { return drafts.has; },
    /** 上满到现在多少秒、运镜锁了没有、开场表演是哪一样 */
    get letter() { return { shown: letterShown, mini: ui.mini, reading: ui.reading, afterOn }; },
    get clock() { return { rt: +(nowT - t0).toFixed(3), locked, show: show && { ...show.item, impact: show.impact, wonders: show.wonders } }; },
    get meteorAt() { return { last: world.night ? world.night.last : -1, now: nowT }; },
    /** 取景实测：转盘、盖子（露在画面里的部分）的像素与占屏比例 */
    measure,
    unknown: () => unknownCount(gift || bridge.getBox()),
    /** 自动化：跳到第几拍（收礼播放中） */
    seek: (beat) => bridge.seek(beat),
    /** 自动化：假装可见区域只剩这么高（键盘弹起） */
    keyboard: (height) => ui.viewport(height ? { height: window.innerHeight - height, offsetTop: 0 } : undefined),
    ui, director, url: pageUrl,
  };
}
