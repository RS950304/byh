// 点亮（N5）与节日树（festive）：两者画在同一串灯上，所以放在一起管。
//
// 一棵植物一条记录 rec。演出只改 rec 上的几个进度量，每帧 draw() 按这些量把灯珠写进 SpriteLayer、光池写进 GroundGlow。
//   litK    普通点亮的总量（0..1）           litP   普通点亮的揭晓进度（沿灯串 s，>1 = 全亮；倒着走 = 退回）
//   tone    当前光调（0 暖白，1 冷白）         toneTo 结果给的光调
//   festK   节日树总量（0..1）                festP  节日树揭晓进度（灯路按层、星路 / 雪松按螺旋）
//   warmP   星星点亮那条路「由冷转暖」的波前   variant lamp / star / cedar
//   level   奇观强度（按圈，见 level.js）      ans    第 3 圈每答一句亮上一层（已答层数）
//
// 画面规格（第六轮设计 §3 N5、§4 节日树；review1/art P1-4、review2 新矛盾 2）：
//   - 灯点亮 = 暖白灯串，星星点亮 = 冷白灯串；被点亮的植物接力，跳数少的那一路定光调（求值器给）
//   - 节日树：灯路暖白逐层往上亮；星路冷白螺旋往上、一路由冷转暖，之后常驻暖白；雪松变体冷白螺旋、保持冷白
//   - 每圈过线：灯串追亮一轮；第 3 圈（只给 top）：每答一句，灯串亮上一层
// 小松的灯串画在 C2 的光点层（全岛一次绘制）；铃兰的铃自己会亮（D2 的 litProg / tone），这里只驱动参数、给每个铃加一圈柔光。
import * as THREE from 'three';
import { garlandFor, LAYERS } from './garland.js';
import { Script, ease, sstep } from './script.js';

export const COL = {
  warm: new THREE.Color(1.0, 0.72, 0.4),       // 暖白灯珠（线性 HDR 基色）
  cold: new THREE.Color(0.62, 0.78, 1.0),      // 冷白灯珠
  poolWarm: new THREE.Color(1.0, 0.52, 0.2),
  poolCold: new THREE.Color(0.42, 0.6, 1.0),
  eveRed: new THREE.Color(1.0, 0.17, 0.12),      // 平安夜灯串的红、金（12-02 R8）
  eveGold: new THREE.Color(1.0, 0.66, 0.2),
};
const _v = new THREE.Vector3(), _c = new THREE.Color(), _p = new THREE.Color();

export class PlantLights {
  constructor(W) { this.W = W; this.recs = new Map(); }
  rec(id) {
    let r = this.recs.get(id);
    if (!r) {
      r = { id, litK: 0, litP: 0, tone: 0, toneTo: 0, festK: 0, festP: 0, warmP: 2, festDim: 0, poolP: 1, variant: 'lamp', eveK: 0, eveP: 0,
        level: 0.5, levelTo: 0.5, chases: [], ans: 0, ansT: -9, flashT: -9, near: 0, nearSeed: Math.random() * 100, ring: null, applied: '' };
      this.recs.set(id, r);
    }
    return r;
  }
  toneOf(ps) { return ps && ps.light === 'cold' ? 1 : 0; }

  // —————————————————— 点亮 N5 ——————————————————
  /** 首演：光源一闪 → 从光源脚下推开一圈 → 灯串从下往上一颗颗亮 → 光源回两下（跟随音那两声） */
  premiereLit(item, api) {
    const W = this.W, id = item.anchor, ps = api.result?.propStates?.[id] || {};
    const r = this.rec(id);
    r.toneTo = r.tone = this.toneOf(ps);
    r.litK = 1; r.litP = 0;
    const src = ps.litBy != null ? ps.litBy : (item.cause && item.cause[0]);
    const so = W.posOf(src), po = W.posOf(id);
    const col = r.tone ? COL.cold : COL.warm, pcol = r.tone ? COL.poolCold : COL.poolWarm;
    const d = so && po ? Math.hypot(po.x - so.x, po.z - so.z) : 0;
    const s = new Script(1.35)
      .at(0, () => { if (so) W.flash(src, col, 3.2, 0.5); })
      .span(0.06, 0.5, (k) => { r.ring = so && k < 1 ? { x: so.x, z: so.z, rad: ease(k) * (d + 0.45), k: 0.9 * (1 - 0.6 * k), color: pcol } : null; })
      .span(0.3, 0.88, (k) => { r.litP = k * 1.1; })
      .at(0.82, () => { if (so) W.flash(src, col, 1.9, 0.22); })
      .at(0.94, () => { if (so) W.flash(src, col, 1.5, 0.22); })
      .at(1, () => { r.litP = 1.2; r.ring = null; });
    s.onCancel = () => { r.ring = null; };
    return s.handle();
  }
  residentLit(item, on, api) {
    const id = item.anchor, ps = api && api.result && api.result.propStates[id];
    const r = this.rec(id);
    if (!on) { r.litK = 0; r.litP = 0; r.ring = null; return; }
    r.toneTo = this.toneOf(ps);
    if (r.litK < 1 || r.litP < 1.15) { r.tone = r.toneTo; r.litK = 1; r.litP = 1.2; }   // 还没亮：直接落定；已亮：只让光调平滑过去
    r.ring = null;
  }
  /** 退回 0.5 秒：灯从上往下灭，波前缩回光源脚下 */
  retreatLit(item, api, opt) {
    const id = item.anchor, r = this.recs.get(id);
    if (!r) return null;
    const p0 = Math.min(1.1, r.litP), ps = api?.prev?.propStates?.[id] || api?.result?.propStates?.[id];
    const src = ps && ps.litBy;
    const so = src != null ? this.W.posOf(src) : null, po = this.W.posOf(id);
    const d = so && po ? Math.hypot(po.x - so.x, po.z - so.z) : 0;
    const pcol = r.tone > 0.5 ? COL.poolCold : COL.poolWarm;
    const s = new Script(0.5)
      .span(0, 1, (k) => { r.litP = p0 * (1 - k); r.ring = so && k < 1 ? { x: so.x, z: so.z, rad: (1 - k) * (d + 0.45), k: 0.3 * (1 - k), color: pcol } : null; })
      .at(1, () => { r.litK = 0; r.ring = null; });
    return s.handle();
  }
  chase(id, k = 1) { const r = this.recs.get(id); if (r && (r.litK > 0 || r.festK > 0)) r.chases.push({ t: this.W.T, k }); }
  setNear(id, on) { const r = this.rec(id); r.near = on ? 1 : 0; }

  // —————————————————— 节日树 ——————————————————
  premiereFestive(item, api) {
    const W = this.W, id = item.anchor.prop, r = this.rec(id), v = item.variant || 'lamp';
    r.variant = v; r.litK = Math.max(r.litK, 1); r.litP = 1.2;
    r.festK = 1; r.festP = 0; r.festDim = 0; r.poolP = 0;
    r.warmP = v === 'star' ? -0.25 : 2;
    r.tone = r.toneTo = v === 'lamp' ? 0 : 1;
    const s = new Script(2.0).span(0, 0.09, (k) => { r.festDim = k; });              // 原来那串先暗下去
    if (v === 'lamp') {
      s.span(0.06, 0.78, (k) => { r.festP = k * 1.02; })                              // 暖白逐层往上（6 层）
        .at(0.8, () => { r.flashT = W.T; })                                            // 树梢一闪
        .span(0.6, 0.98, (k) => { r.poolP = ease(k); });                               // 雪地铺开一片暖光
    } else {
      s.span(0.06, 0.66, (k) => { r.festP = k * 1.05; })                               // 冷白螺旋往上
        .at(0.7, () => { r.flashT = W.T; })
        .span(0.62, 1.0, (k) => { r.poolP = ease(k); });
      if (v === 'star') s.span(0.3, 0.9, (k) => { r.warmP = -0.25 + k * 1.5; });     // 一路由冷转暖
    }
    s.span(0.8, 0.94, (k) => { r.festDim = 1 - k; })
      .at(1, () => { r.festP = 1.1; r.warmP = 2; r.tone = r.toneTo = v === 'cedar' ? 1 : 0; r.poolP = 1; r.festDim = 0; });
    return s.handle();
  }
  residentFestive(item, on) {
    const id = item.anchor.prop, r = this.rec(id);
    if (!on) { r.festK = 0; r.festP = 0; return; }
    const v = item.variant || 'lamp';
    if (r.festK >= 1 && r.festP >= 1.05) { r.variant = v; r.toneTo = v === 'cedar' ? 1 : 0; return; }   // 已是节日树：变体变了只让灯色过渡
    r.variant = v; r.festK = 1; r.festP = 1.1; r.warmP = 2; r.poolP = 1; r.festDim = 0; r.litK = 1; r.litP = 1.2;
    r.tone = r.toneTo = v === 'cedar' ? 1 : 0;
  }
  retreatFestive(item, api, opt) {
    const id = item.anchor.prop, r = this.recs.get(id);
    if (!r) return null;
    const p0 = Math.min(1.05, r.festP), q0 = r.poolP;
    const s = new Script(0.5)
      .span(0, 1, (k) => { r.festP = p0 * (1 - k); r.poolP = q0 * (1 - k); })
      .at(1, () => { r.festK = 0; r.ans = 0; });
    return s.handle();
  }
  answer(id) {
    const r = this.recs.get(id);
    if (!r || r.festK <= 0) return;
    r.ans = Math.min(LAYERS, r.ans + 1); r.ansT = this.W.T;
    if (r.ans >= LAYERS) r.chases.push({ t: this.W.T, k: 0.7 });
  }
  resetAnswers() { for (const r of this.recs.values()) r.ans = 0; }

  // —————————————————— 每帧 ——————————————————
  update(dt) {
    const T = this.W.T;
    for (const [id, r] of this.recs) {
      r.tone += (r.toneTo - r.tone) * (1 - Math.exp(-dt / 0.3));
      r.level += (r.levelTo - r.level) * (1 - Math.exp(-dt / 0.7));
      if (r.chases.length) r.chases = r.chases.filter((c) => T - c.t < 1.0);
      if (r.litK <= 0 && r.festK <= 0 && r.eveK <= 0 && !r.near && !r.ring) {
        const obj = this.W.objOf(id);
        if (obj) this.applyOwn(obj, r, true);
        this.recs.delete(id);
      }
    }
  }
  draw() {
    const W = this.W, T = W.T, S = W.sprites;
    for (const [id, r] of this.recs) {
      if (r.ring) W.ground.ring(r.ring.x, r.ring.z, r.ring.rad, r.ring.k, r.ring.color);
      const obj = W.objOf(id);
      if (!obj || !obj.parent) continue;
      const own = this.applyOwn(obj, r, false);
      obj.updateWorldMatrix(true, false);
      const M = obj.matrixWorld, sc = Math.cbrt(Math.abs(M.determinant())) || 1;
      const fest = r.festK, lv = r.level;
      if (own) this.drawBellHalos(obj, r, M, sc);
      else this.drawGarland(obj, r, M, sc);
      // —— 光池 ——
      const px = obj.position.x, pz = obj.position.z;
      _p.copy(COL.poolWarm).lerp(COL.poolCold, fest > 0 ? (r.variant === 'cedar' ? 1 : 0) : r.tone);
      const lp = Math.min(1, Math.max(0, r.litP));
      if (r.litK > 0) W.ground.pool(px, pz, (own ? 0.8 : 1.3) * Math.max(0.6, sc), (own ? 0.16 : 0.2) * r.litK * lp, _p.clone());
      if (fest > 0) W.ground.pool(px, pz, (1.4 + 1.4 * lv) * Math.max(0.6, sc) * (0.25 + 0.75 * r.poolP), (0.25 + 0.4 * lv) * fest * r.poolP, _p.clone());
    }
    void T; void S;
  }
  drawGarland(obj, r, M, sc) {
    const W = this.W, T = W.T, S = W.sprites;
    const gar = obj.userData.garland || garlandFor(obj);   // [xA] 12-02：树上缠着玩家的灯串时，点亮 / 节日树 / 平安夜的灯珠落在那串的灯珠上（ui/hang.js 每帧给），不另起一串
    const fest = r.festK, lv = r.level;
    const bright = 3.1 + fest * (0.2 + 2.4 * lv);
    const size = gar.size * sc * (1 + fest * 0.15);
    const twAmp = 0.1 + fest * 0.12;
    const ansFlash = Math.exp(-(T - r.ansT) * 3.5);
    for (const B of gar.bulbs) {
      // —— 这颗亮不亮 ——
      let vis = 0, pop = 0;
      if (r.litK > 0 && B.sub) {
        vis = r.litK * sstep(B.s - 0.03, B.s + 0.03, r.litP);
        if (r.litP < 1.15 && r.litP > B.s) pop = Math.exp(-(r.litP - B.s) * 14);
      }
      if (fest > 0) {
        const key = r.variant === 'lamp' ? (B.layer + 0.5) / LAYERS : B.s;
        const fv = sstep(key - 0.05, key + 0.01, r.festP) * fest;
        if (r.festP < 1.05 && r.festP > key) pop = Math.max(pop, Math.exp(-(r.festP - key) * 10));
        vis = Math.max(B.sub ? vis * (1 - 0.8 * r.festDim) : 0, fv);
      }
      if (r.near && r.litK <= 0 && B.sub && B.s < 0.32) {   // 差一点：底下几颗时亮时灭
        const q = Math.sin(T * (2.3 + (B.ph % 1.5)) + B.ph * 7 + r.nearSeed) + 0.7 * Math.sin(T * 1.3 + B.ph * 3);
        vis = q > 1.2 ? 0.6 : q > 0.6 ? 0.12 : 0;
      }
      if (vis <= 0.002) continue;
      // —— 色：星路揭晓时，波前扫过的已转暖 ——
      let tone = r.tone;
      if (fest > 0 && r.variant === 'star' && r.warmP < 1.9) tone = B.s < r.warmP ? Math.max(0, 1 - (r.warmP - B.s) * 7) : 1;
      _c.copy(COL.warm).lerp(COL.cold, tone);
      // 平安夜（12-02 R8）：灯串加红、金两色（每 3 颗：红、金、原来的暖白），从树顶的星往下一层层换上；eveK 是总量
      let ev = 0;
      if (r.eveK > 0) {
        const kk = 1 - B.h;
        ev = r.eveK * sstep(kk - 0.04, kk + 0.02, r.eveP);
        const ci = B.i % 3;
        if (ci < 2 && ev > 0) _c.lerp(ci === 0 ? COL.eveRed : COL.eveGold, ev);
        if (r.eveP < 1.05 && r.eveP > kk) pop = Math.max(pop, Math.exp(-(r.eveP - kk) * 10) * r.eveK);
      }
      const jit = (B.ph % 1) - 0.5;                    // 每颗灯珠一点点不同（色温、亮度），不像一排 LED
      _c.g *= 1 + 0.06 * jit; _c.b *= 1 + 0.12 * jit;
      // —— 亮度 ——
      let k = bright * vis * (1 + 0.16 * jit) * (1 - twAmp + twAmp * Math.sin(T * (1.4 + (B.ph % 1.3)) + B.ph * 5));
      k *= 1 + 1.6 * pop;
      for (const c of r.chases) { const e = (((T - c.t) / 0.6) * 1.3 - 0.15 - B.s) / 0.09; k *= 1 + 1.4 * c.k * Math.exp(-e * e); }
      if (r.ans > 0) { if (B.layer < r.ans) k *= 1.35; if (B.layer === r.ans - 1) k *= 1 + 1.8 * ansFlash; }
      _v.set(B.x, B.y, B.z).applyMatrix4(M);
      S.push(_v.x, _v.y, _v.z, _c.r * k, _c.g * k, _c.b * k, size * (1 + 0.4 * pop), 0);
    }
    // —— 树梢星芒（节日树）。树顶挂着真星星（12-02 R6 挂上）时不画：真星自己会亮会闪，再叠一颗光点就成了两颗星 ——
    if (fest > 0 && !this.W.crownOf(r.id) && !(this.W.eve && this.W.eve.wantsStar(r.id))) {   // 平安夜差一点「缺星」：树顶留给那一点银光
      const fl = Math.exp(-(T - r.flashT) * 2.0);
      const on = sstep(0.85, 1.0, r.festP);
      const k = (0.5 + 0.9 * lv) * on * (0.88 + 0.12 * Math.sin(T * 2.3)) + 3.5 * fl;
      if (k > 0.01) {
        const tw = r.variant === 'cedar' ? 1 : r.variant === 'star' && r.warmP < 1.9 ? 1 - sstep(0.7, 1.1, r.warmP) : 0;
        _c.copy(COL.warm).lerp(COL.cold, tw);
        _v.copy(gar.top).applyMatrix4(M);
        S.push(_v.x, _v.y + size * 0.3, _v.z, _c.r * k, _c.g * k, _c.b * k, size * (4.5 + 4 * fl + 2.5 * lv), 1);
      }
    }
  }
  /** 铃兰：铃自己亮（D2 的着色器），这里每个铃加一圈柔光，过线 / 答句时跟着鼓一下 */
  drawBellHalos(obj, r, M, sc) {
    const W = this.W, T = W.T, S = W.sprites;
    const bells = (obj.userData.parts && obj.userData.parts.bells) || [];
    const n = bells.length;
    if (!n) return;
    const lp = Math.min(1, Math.max(0, Math.max(r.litP, r.festP)));
    _c.copy(COL.warm).lerp(COL.cold, r.tone);
    let chase = 0;
    for (const c of r.chases) chase = Math.max(chase, Math.exp(-(T - c.t) * 3));
    bells.forEach((b, i) => {
      const seq = n > 1 ? i / (n - 1) : 0;
      const on = r.litK * sstep(seq - 0.05, seq + 0.1, lp);
      const flick = r.near && r.litK <= 0 ? (Math.sin(T * 3.1 + i * 2.3 + r.nearSeed) > 0.6 ? 0.4 : 0) : 0;
      const k = (on * (0.32 + 0.4 * chase) + flick * 0.3) * (0.92 + 0.08 * Math.sin(T * 2 + i));
      if (k < 0.01) return;
      const pv = b.pivot || [0, 0.5, 0];
      _v.set(pv[0], pv[1] - 0.05, pv[2]).applyMatrix4(M);
      S.push(_v.x, _v.y, _v.z, _c.r * k, _c.g * k, _c.b * k, 0.32 * sc, 2);
    });
  }
  /** 有 D2 状态参数的植物（铃兰；以后小松若也加了）：把点亮进度交给它自己画。返回 true = 铃兰式（自带灯） */
  applyOwn(obj, r, off) {
    const ud = obj.userData || {};
    if (typeof ud.applyState !== 'function' || !ud.state || !('litProg' in ud.state)) return false;
    const own = ud.type === 'lily' || ud.ownBulbs === true;
    const lit = off ? 0 : Math.max(r.litK, r.festK) * (own ? 1 : 0.6);
    const litProg = off ? 0 : Math.min(1, Math.max(0, Math.max(r.litP, r.festP)));
    const tone = Math.round(r.tone * 50) / 50;
    const key = `${lit.toFixed(2)}|${litProg.toFixed(2)}|${tone}`;
    if (key !== r.applied) { r.applied = key; ud.applyState({ lit, litProg, tone }); }
    return own;
  }
  get count() { return this.recs.size; }
}
