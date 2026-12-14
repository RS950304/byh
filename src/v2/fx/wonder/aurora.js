// 极光（第六轮设计 §4）：2–3 个雪人把同一片水冻成 ≥ 40 格的冰，再被星星或点亮的小松映亮。
//   揭晓（一次）：冰先亮（从映它的光源那边扫过去）→ 冰面正上方的罩顶升起光幕，从青绿到紫（2 秒）
//   第 1、2 圈（0.5 → 0.8）：光幕缓缓起伏；第 3 圈（1，只给 top）：升到最高，铺满罩顶约 1/3，每个答音下沿一亮；第 4 圈回落到 0.5
//   平安夜在场：降到 0.5，只留青色
//   差一点：映亮的冰 20–39 格（缺 size）→ 罩顶只飘一缕很淡的光，时有时无；≥ 40 格没映亮（缺 light）→ 冰面偶尔一闪
import * as THREE from 'three';
import { CELL, GRID_EXT, GRID } from '../../contract.js';
import { Script, ease } from './script.js';

const cellXZ = (n) => [-GRID_EXT + ((n % GRID) + 0.5) * CELL, -GRID_EXT + (Math.floor(n / GRID) + 0.5) * CELL];
const CYAN = new THREE.Color('#3fe0ff'), GREEN = new THREE.Color('#38ffae'), VIOLET = new THREE.Color('#a06bff');

export class Auroras {
  constructor(W) {
    this.W = W;
    this.recs = new Map();            // key → rec
    this.nearRec = null;
    this.iceKey = '';
  }
  compOf(item, result) {
    const idx = item.anchor && item.anchor.comp;
    const c = result && result.ice && result.ice.comps.find((q) => q.idx === idx);
    return c || null;
  }
  rec(item, result) {
    let r = this.recs.get(item.key);
    const c = this.compOf(item, result);
    if (!r) {
      r = { key: item.key, cells: [], cx: 0, cz: 0, iceK: 0, wave: { x: 0, z: 0, r: 99 }, rise: 0, level: 0.5, levelTo: 0.5, cyan: 0, cyanTo: 0, pulse: 0, top: false, size: 0, item };
      this.recs.set(item.key, r);
    }
    r.item = item;
    if (c) { r.cells = c.cells; r.cx = c.cx; r.cz = c.cz; r.size = c.size; r.litBy = c.litBy || []; }
    return r;
  }
  premiere(item, api) {
    const W = this.W, r = this.rec(item, api.result);
    // 波前从映亮它的那件光源（星星 / 点亮的小松）脚下推开；量一下最远的冰格
    let ox = r.cx, oz = r.cz;
    const src = (r.litBy && r.litBy[0]) ?? null, sp = src != null ? W.posOf(src) : null;
    if (sp) { ox = sp.x; oz = sp.z; }
    let far = 0;
    for (const n of r.cells) { const [x, z] = cellXZ(n); far = Math.max(far, Math.hypot(x - ox, z - oz)); }
    r.wave = { x: ox, z: oz, r: 0 };
    r.rise = 0; r.iceK = 0;
    const s = new Script(2.0)
      .at(0, () => { r.iceK = 1; if (src != null) W.flash(src, CYAN, 2.2, 0.5); })
      .span(0, 0.42, (k) => { r.wave.r = ease(k) * (far + 0.8); })            // 冰先亮
      .span(0.32, 1.0, (k) => { r.rise = ease(k); })                           // 光幕升起
      .at(1, () => { r.wave.r = 99; r.rise = 1; r.iceK = 1; });
    return s.handle();
  }
  resident(item, on, api) {
    if (!on) { this.recs.delete(item.key); return; }
    const r = this.rec(item, api && api.result);
    if (r.rise < 1 && r.iceK < 1) { r.rise = 1; r.iceK = 1; r.wave.r = 99; }
  }
  retreat(item, api, opt) {
    const r = this.recs.get(item.key);
    if (!r) return null;
    const r0 = r.rise, k0 = r.iceK;
    return new Script(0.5).span(0, 1, (k) => { r.rise = r0 * (1 - k); r.iceK = k0 * (1 - k); }).handle();
  }
  cross() { for (const r of this.recs.values()) r.pulse = Math.max(r.pulse, 0.6); }
  answer() { for (const r of this.recs.values()) if (r.top) r.pulse = 1; }
  near(n, on, api) {
    if (!on) { if (this.nearRec && this.nearRec.key === n.key) this.nearRec = null; return; }
    const c = n.other && n.other.comp != null && api && api.result ? api.result.ice.comps.find((q) => q.idx === n.other.comp) : null;
    if (!c) return;
    this.nearRec = { key: n.key, missing: n.missing, cells: c.cells, cx: c.cx, cz: c.cz };
  }
  /** levels：key → { level, top, cyanOnly }（index 按圈算好传进来） */
  update(dt, levels) {
    for (const [k, r] of this.recs) {
      const L = levels.get(k);
      if (L) { r.levelTo = L.level; r.top = L.top; r.cyanTo = L.cyanOnly ? 1 : 0; }
      r.level += (r.levelTo - r.level) * (1 - Math.exp(-dt / 1.2));
      r.cyan += (r.cyanTo - r.cyan) * (1 - Math.exp(-dt / 0.8));
      r.pulse *= Math.exp(-dt * 2.6);
    }
  }
  draw() {
    const W = this.W, T = W.T, G = W.ground, A = W.aurora;
    // 画哪一片：最大、最亮的那片（一张光幕）
    let best = null;
    for (const r of this.recs.values()) if (!best || r.size * (r.top ? 2 : 1) > best.size * (best.top ? 2 : 1)) best = r;
    // 冰掩码：所有映亮的极光冰（加上差一点那片）
    const cells = new Map();
    for (const r of this.recs.values()) for (const n of r.cells) cells.set(n, 1);
    if (this.nearRec) for (const n of this.nearRec.cells) if (!cells.has(n)) cells.set(n, 0.6);
    const key = [...cells.keys()].join(',');
    if (key !== this.iceKey) { this.iceKey = key; G.setIce(cells); }
    const U = G.U;
    if (best) {
      const lv = best.level;
      U.uIceK.value = best.iceK * (0.55 + 0.6 * lv);
      U.uIceWave.value.set(best.wave.x, best.wave.z, best.wave.r, 1.4);
      U.uIceA.value.copy(GREEN).lerp(CYAN, best.cyan);
      U.uIceB.value.copy(VIOLET).lerp(CYAN, best.cyan);
      A.place(best.cx, best.cz);
      const breath = 0.92 + 0.08 * Math.sin(T * 0.37) * Math.sin(T * 0.23 + 1.1);
      A.set({ k: lv * breath * (1 + 0.35 * best.pulse), rise: best.rise, span: 0.9 + 0.9 * lv, h: 0.3 + 0.5 * lv, cyan: best.cyan, pulse: best.pulse, time: T });
    } else if (this.nearRec) {
      const nr = this.nearRec;
      const on = Math.max(0, Math.sin(T * 0.9) * Math.sin(T * 0.53 + 0.7));   // 时有时无
      if (nr.missing === 'size') {
        U.uIceK.value = 0.25; U.uIceWave.value.set(nr.cx, nr.cz, 99, 1.4);
        A.place(nr.cx, nr.cz);
        A.set({ k: 0.16 * on, rise: 0.4, span: 0.5, h: 0.18, cyan: 0.6, pulse: 0, time: T });
      } else {
        U.uIceK.value = 0.35 * Math.pow(on, 3); U.uIceWave.value.set(nr.cx, nr.cz, 99, 1.4);
        A.set({ k: 0, rise: 0, span: 0.5, h: 0.2, cyan: 0, pulse: 0, time: T });
      }
    } else {
      U.uIceK.value = 0;
      A.set({ k: 0, rise: 0, span: 1, h: 0.3, cyan: 0, pulse: 0, time: T });
    }
  }
  get topColor() { return GREEN; }
}
