// 拆礼物（N10，封面级）。第六轮设计 §3、约定 §5：
//   - 不在松手时首演（不给 C1 的队列 premiere 方法，C1 就直接把它落成常驻 = 盖着）；
//   - 本次打开后第一次过线（music 的 prop 事件带 open: true, content）才拆：盖子后沿掀开 → 金粉 → 蹦出东西，盒子开着留在原地；
//     演完发 gift:open { id, content, when }；
//   - 已拆的礼物，邻居变了（result.gifts 的 content 变了）：0.3 秒关盖再开，换成新的蹦出物；
//   - 「已拆」只在这一次打开里记（music 也记，页面刷新都清）。
// 盒子和蹦出物的动作在 D1 的 builder 里（actions.unwrap(u, content) / actions.redress(u, to) / applyState）；
// 这里管时间、金粉、盒口那一下光，以及没有 D1 builder 时的兜底（只改 applyState 的 open / appear）。
import * as THREE from 'three';
import { BUS, TIMING } from '../../contract.js';
import { ease } from './script.js';

const GOLD = new THREE.Color(1.0, 0.74, 0.32), GOLD2 = new THREE.Color(1.0, 0.88, 0.55);
const UNWRAP = 1.15;                  // 拆开一次的时长（秒）：掀盖 0–0.45、金粉 0.25 起、蹦出 0.35–1.15
// 余辉（硬停点 2 · H9，12-01 G 代改）：原来盒口金光 1 秒就退、金粉 1.4–2.5 秒落尽，默认机位下只是不到 1 秒的一个小光点。
// 现在从拆开那一刻起约 2 秒：盒口金光满亮撑到 1.75 秒才开始退（2.4 秒退尽），蹦出物脚下和身上一团暖金光、地上一圈光池，周围一直有零星闪点往上飘。
const GLOW = 2.4;                     // 余辉总长（秒，从拆开起算）
const GLOW_HOLD = 1.75;               // 满亮撑到这里再退（低于泛光阈值后肉眼就看不见了，所以要撑满再快退）
const _v = new THREE.Vector3(), _s = new THREE.Vector3();
/** 余辉包络：0.14 s 起亮、0.35 s 满、撑到 GLOW_HOLD、GLOW 时退尽 */
function glowEnv(t) {
  if (t < 0.14) return 0;
  if (t < 0.35) return (t - 0.14) / 0.21;
  if (t < GLOW_HOLD) return 1;
  const u = Math.min(1, (t - GLOW_HOLD) / (GLOW - GLOW_HOLD));
  return (1 - u) * (1 - u) * (1 + 2 * u);   // 平滑退到 0
}

export class Gifts {
  constructor(W) {
    this.W = W;
    this.opened = new Map();          // id → content（本次打开里拆过的）
    this.anims = [];                  // { id, t0, dur, kind: 'unwrap'|'redress', content, from }
    this.closed = new Set();
    this.glows = [];                  // { id, t0, next }：拆开后的余辉（盒口 + 蹦出物的光、闪点）
  }
  giftContent(id, result) {
    const g = result && result.gifts && result.gifts.find((q) => q.id === id);
    return g ? g.content : null;
  }
  /** C1 落常驻 / 每次求值后对留下的实例再调一次 */
  resident(item, on, api) {
    const id = item.anchor, obj = this.W.objOf(id);
    if (!on) { this.anims = this.anims.filter((a) => a.id !== id); return; }
    if (!obj) return;
    const want = this.giftContent(id, api && api.result);
    if (!this.opened.has(id)) { this.set(obj, { open: 0, appear: 0 }); return; }
    this.seatSlot(obj);
    const had = this.opened.get(id);
    if (want && want !== had && !this.anims.some((a) => a.id === id)) {   // 邻居变了：换装
      this.opened.set(id, want);
      this.anims.push({ id, t0: this.W.T, dur: TIMING.giftSwap, kind: 'redress', content: want, from: had });
    }
  }
  /** 过线：带 open 的那一次拆开 */
  cross(item, ev) {
    if (!ev || !ev.open) return;
    const id = item.anchor;
    if (this.opened.has(id) && !ev.force) return;
    const content = ev.content || this.giftContent(id, ev.api && ev.api.result) || 'confetti';
    this.unwrap(id, content, ev.when);
  }
  unwrap(id, content, when) {
    const W = this.W;
    this.opened.set(id, content);
    this.anims = this.anims.filter((a) => a.id !== id);
    this.anims.push({ id, t0: W.T, dur: UNWRAP, kind: 'unwrap', content, dust: false, glint: false });
    this.glows = this.glows.filter((g) => g.id !== id);
    this.glows.push({ id, t0: W.T, next: 0.45 });
    if (W.bus) W.bus.emit(BUS.GIFT_OPEN, { id, content, when: when != null ? when : W.audioNow });
  }
  /** 拿走礼物 / 关掉（测试页「重新包好」） */
  forget(id) { this.opened.delete(id); this.anims = this.anims.filter((a) => a.id !== id); this.glows = this.glows.filter((g) => g.id !== id); const o = this.W.objOf(id); if (o) this.set(o, { open: 0, appear: 0 }); }
  set(obj, st) { const ap = obj.userData && obj.userData.applyState; if (typeof ap === 'function') ap(st); }
  /** 蹦出物挂点贴地：slot 在盒子旁边 0.8 左右，坡上 / 台地边会浮起或陷下去 → 按那一点的地面高度改 slot.y（D1 约定） */
  seatSlot(obj) {
    const slot = obj.userData.parts && obj.userData.parts.slot, T = this.W.terrain;
    if (!slot || !T || typeof T.height !== 'function') return;
    obj.updateWorldMatrix(true, false);
    const p = new THREE.Vector3(slot.position.x, 0, slot.position.z).applyMatrix4(obj.matrixWorld);
    const sy = obj.scale.y || 1;
    slot.position.y = (T.height(p.x, p.z) - obj.position.y) / sy;
  }

  update() {
    const W = this.W, T = W.T;
    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i], obj = W.objOf(a.id);
      const u = Math.min(1, (T - a.t0) / a.dur);
      if (!obj || !obj.parent) { this.anims.splice(i, 1); continue; }
      const act = obj.userData.actions || {};
      if (!a.seated) { a.seated = true; this.seatSlot(obj); }
      if (a.kind === 'unwrap') {
        if (act.unwrap) act.unwrap(u, a.content);
        else this.set(obj, { content: a.content, open: ease(Math.min(1, u / 0.4)), appear: ease(Math.max(0, (u - 0.3) / 0.7)) });
        if (!a.dust && u >= 0.22) { a.dust = true; this.dust(obj); }
        if (!a.glint && u >= 0.12) { a.glint = true; this.mouthFlash(obj); }
      } else {
        if (act.redress) act.redress(u, a.content);
        else { const h = u < 0.5 ? 1 - u / 0.5 : (u - 0.5) / 0.5; this.set(obj, { content: u < 0.5 ? a.from : a.content, open: 0.3 + 0.7 * h, appear: h }); }
        if (u >= 0.5 && !a.dust) { a.dust = true; this.dust(obj, 0.35); }
      }
      if (u >= 1) {
        this.anims.splice(i, 1);
        this.set(obj, { content: a.content, open: 1, appear: 1 });
      }
    }
    // 余辉里的零星闪点：蹦出物和盒口周围，慢慢往上飘、闪，到 GLOW 前 0.7 秒停发（发出去的在 GLOW 前后落尽）
    for (let i = this.glows.length - 1; i >= 0; i--) {
      const g = this.glows[i], obj = W.objOf(g.id), t = T - g.t0;
      if (!obj || !obj.parent || t >= GLOW) { this.glows.splice(i, 1); continue; }
      while (t >= g.next && g.next < GLOW - 0.7) { g.next += 0.045; this.twinkle(obj); }
    }
  }
  /** 蹦出物的位置（世界）：挂点 slot 往上一点 */
  popPos(obj) {
    const slot = obj.userData.parts && obj.userData.parts.slot;
    if (!slot) return null;
    slot.updateWorldMatrix(true, false);
    const sc = Math.max(0.6, obj.scale.x);
    return _s.set(0, 0, 0).applyMatrix4(slot.matrixWorld).add(new THREE.Vector3(0, 0.3 * sc, 0)).clone();
  }
  /** 一粒余辉闪点：一半在蹦出物身边、一半在盒口，慢慢往上飘 */
  twinkle(obj) {
    const sc = Math.max(0.6, obj.scale.x), pp = this.popPos(obj), m = this.mouth(obj);
    const at = pp && Math.random() < 0.55 ? pp : m;
    this.W.sparks.emit(1, (q) => {
      const a = Math.random() * 6.283, d = (0.12 + Math.random() * 0.38) * sc;
      q.x = at.x + Math.cos(a) * d; q.y = at.y + Math.random() * 0.35 * sc; q.z = at.z + Math.sin(a) * d;
      q.vx = Math.cos(a) * 0.08; q.vz = Math.sin(a) * 0.08; q.vy = 0.35 + Math.random() * 0.4;
      q.g = 0; q.drag = 0.8; q.life = 0.7 + Math.random() * 0.4;
      const c = Math.random() < 0.5 ? GOLD2 : GOLD, b = 3.2 + Math.random() * 1.8;
      q.r = c.r * b; q.gg = c.g * b; q.b = c.b * b; q.shape = Math.random() < 0.35 ? 1 : 0; q.s = (q.shape ? 0.13 : 0.055) * (0.8 + Math.random() * 0.5);
    });
  }
  /** 盒口位置（世界）：盒高 × 0.95 */
  mouth(obj) {
    obj.updateWorldMatrix(true, false);
    const h = (obj.userData.pivots && obj.userData.pivots.lid ? obj.userData.pivots.lid[1] : (obj.userData.height || 0.9) * 0.68);
    return _v.set(0, h + 0.04, 0).applyMatrix4(obj.matrixWorld).clone();
  }
  /** 金粉：从盒口往上喷一束，再慢慢飘落、闪 */
  dust(obj, amt = 1) {
    const W = this.W, m = this.mouth(obj);
    const sc = Math.max(0.6, obj.scale.x);
    W.sparks.emit(Math.round(52 * amt), (q, k) => {
      const a = Math.random() * 6.283, sp = 0.25 + Math.random() * 0.9, up = 2.2 + Math.random() * 2.2;
      q.x = m.x + Math.cos(a) * 0.14 * sc; q.y = m.y; q.z = m.z + Math.sin(a) * 0.14 * sc;
      q.vx = Math.cos(a) * sp; q.vz = Math.sin(a) * sp; q.vy = up;
      q.g = -1.6; q.drag = 1.8 + Math.random() * 1.2; q.life = 1.8 + Math.random() * 0.6; q.delay = k * 0.006;   // 落得慢一点、留到约 2 秒（H9）
      const c = Math.random() < 0.35 ? GOLD2 : GOLD, b = 2.0 + Math.random() * 2.0;
      q.r = c.r * b; q.gg = c.g * b; q.b = c.b * b; q.s = 0.045 + Math.random() * 0.05; q.shape = Math.random() < 0.2 ? 1 : 0;
      if (q.shape) q.s *= 2.6;
    });
  }
  mouthFlash(obj) {
    const m = this.mouth(obj);
    this.W.flashAt(m.x, m.y, m.z, GOLD, 2.6, 0.7, 1.1);
  }
  /** 拆开时盒口里透出的一团金光，和蹦出物身上、脚下的余辉（约 2 秒，H9） */
  draw() {
    const W = this.W, S = W.sprites;
    for (const g of this.glows) {
      const obj = W.objOf(g.id); if (!obj) continue;
      const t = W.T - g.t0, env = glowEnv(t);
      if (env <= 0.01) continue;
      const m = this.mouth(obj), sc = Math.max(0.6, obj.scale.x);
      const burst = t < 0.35 ? 1 : 1 + 0.5 * Math.max(0, 1 - (t - 0.35) / 0.4);   // 掀盖那一下更亮，之后稳在余辉
      S.push(m.x, m.y + 0.05, m.z, GOLD.r * 1.8 * env * burst, GOLD.g * 1.8 * env * burst, GOLD.b * 1.8 * env * burst, 1.5 * sc, 2);
      S.push(m.x, m.y + 0.02, m.z, GOLD2.r * 2.0 * env, GOLD2.g * 2.0 * env, GOLD2.b * 2.0 * env, 0.42 * sc, 0);
      W.ground.pool(obj.position.x, obj.position.z, 1.1 * sc, 0.5 * env, GOLD);
      const pp = this.popPos(obj);
      if (pp) {                                        // 蹦出物：从它落地（约 0.6 s）起被一团暖金光托着
        const pe = env * Math.min(1, Math.max(0, (t - 0.45) / 0.3));
        if (pe > 0.01) {
          S.push(pp.x, pp.y, pp.z, GOLD.r * 2.4 * pe, GOLD.g * 2.4 * pe, GOLD.b * 2.4 * pe, 1.6 * sc, 2);
          S.push(pp.x, pp.y + 0.1 * sc, pp.z, GOLD2.r * 1.4 * pe, GOLD2.g * 1.4 * pe, GOLD2.b * 1.4 * pe, 0.35 * sc, 1);
          W.ground.pool(pp.x, pp.z, 0.85 * sc, 0.6 * pe, GOLD2);
        }
      }
    }
  }
  isAnimating() { return this.anims.length > 0 || this.glows.length > 0; }
}
