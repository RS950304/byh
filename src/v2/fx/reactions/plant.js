// 植物三条：N3 滋长、N4 挂霜、N6 暖意。anchor 都是植物（小松、铃兰）。
// 立件本身的变化（grow / frost 参数）交给 D2 的 applyState；没有时 grow 走兜底放大，frost 只有地面霜和冷闪点。
import { WAVE, DISC } from '../decal.js';
import { STATE_COLOR, R2 } from '../../contract.js';
import { store, smooth, easeOut, backOut, setPropState, propHeight, coldGlints, warmMotes, clamp01 } from './common.js';

const SPRING_R = Math.sqrt(R2.SPRING);
const g3 = store(), n3 = store(), g4 = store(), n4 = store(), g6 = store();

/** 水那一侧：pairs 里 from.cells 的形心（滋长）；没有就正前方 */
function waterSide(item, api, p) {
  const c = item.pairs?.find((q) => q.from.cells)?.from.cells || [];
  if (!c.length) return { dx: 1, dz: 0, cx: p.x + 0.5, cz: p.z };
  const s = api.cellsSpan(c), dx = s.cx - p.x, dz = s.cz - p.z, d = Math.hypot(dx, dz) || 1;
  return { dx: dx / d, dz: dz / d, cx: s.cx, cz: s.cz };
}

// —— N3 滋长：放大 1.25 倍、多长一节（D2），根旁的草亮一点 ——
export const grow = {
  premiere(item, api) {
    const o = api.objOf(item.anchor), p = api.propPos(item.anchor);
    if (!p) return { dur: 1.0 };
    const w = waterSide(item, api, p);
    const root = api.decal.disc(DISC.ROOT, { x: p.x + w.dx * 0.3, z: p.z + w.dz * 0.3, R: 0.7, amp: 0 });
    api.flashRef({ cells: item.pairs?.find((q) => q.from.cells)?.from.cells || [] }, STATE_COLOR.N3);
    let sprinkled = false;
    return {
      dur: 1.0,
      update(u) {
        setPropState(o, { grow: Math.min(1.08, backOut(clamp01(u / 0.8), 1.4)) });
        root.set({ amp: 0.75 * smooth(0, 0.4, u) - 0.35 * smooth(0.6, 1, u) });
        if (!sprinkled && u > 0.3) { sprinkled = true; warmMotes(api.particles, 6, p, propHeight(o) * 0.8, 0.35, '#c8f0a0'); }
      },
      end() { setPropState(o, { grow: 1 }); root.free(); },
      cancel() { root.free(); },
    };
  },
  resident(item, on, api) {
    const o = api.objOf(item.anchor), old = g3.get(item.key);
    if (!on) { setPropState(o, { grow: 0 }); if (old) old.h.free(); g3.del(item.key); return; }
    setPropState(o, { grow: 1 });
    const p = api.propPos(item.anchor); if (!p) return;
    const w = waterSide(item, api, p);
    if (old) old.h.set({ x: p.x + w.dx * 0.3, z: p.z + w.dz * 0.3 });
    else g3.set(item.key, { h: api.decal.disc(DISC.ROOT, { x: p.x + w.dx * 0.3, z: p.z + w.dz * 0.3, R: 0.6, amp: 0.4 }) });
  },
  cross(item, e) {
    const { api } = e; if (e.role !== 'anchor') return;
    const s = g3.get(item.key), p = api.propPos(item.anchor);
    api.later(e.when, () => {
      if (s) api.tween(0.6, (v) => s.h.set({ amp: 0.4 + 0.5 * Math.sin(v * Math.PI) }));
      if (p) warmMotes(api.particles, 4, p, propHeight(api.objOf(item.anchor)) * 0.7, 0.3, '#c8f0a0');
    });
  },
  retreat(item, api, { from = 1 } = {}) {
    const o = api.objOf(item.anchor), s = g3.del(item.key);
    return {
      dur: 0.5,
      update(u) { setPropState(o, { grow: from * (1 - u) }); if (s) s.h.set({ amp: 0.4 * (1 - u) }); },
      end() { setPropState(o, { grow: 0 }); if (s) s.h.free(); },
    };
  },
  near(n, on, api) {
    const old = n3.get(n.key);
    if (!on) { if (old) old.h.free(); n3.del(n.key); return; }
    const p = api.propPos(n.anchor), c = n.other?.cells?.[0];
    if (!p || c == null) return;
    const dx = api.cellX(c) - p.x, dz = api.cellZ(c) - p.z, d = Math.hypot(dx, dz) || 1;
    const x = p.x + (dx / d) * 0.32, z = p.z + (dz / d) * 0.32;
    if (old) { old.h.set({ x, z }); return; }
    n3.set(n.key, { h: api.decal.disc(DISC.ROOT, { x, z, R: 0.42, amp: 0.45 }) });   // 根旁的草半亮
  },
};

// —— N4 挂霜：白霜从下往上爬（D2 frost），脚下一圈霜，几颗冷闪点 ——
export const frost = {
  premiere(item, api) {
    const o = api.objOf(item.anchor), p = api.propPos(item.anchor);
    if (!p) return { dur: 1.0 };
    const h = propHeight(o);
    const rime = api.decal.disc(DISC.RIME, { x: p.x, z: p.z, R: 0.05, amp: 0.9 });
    let gl = 0;
    return {
      dur: 1.0,
      update(u) {
        setPropState(o, { frost: easeOut(u) });
        rime.set({ R: 0.05 + 0.5 * easeOut(clamp01(u * 1.3)) });
        while (gl < Math.floor(u * 6)) { gl++; coldGlints(api.particles, 1, { x: p.x, y: p.y + h * (gl / 7), z: p.z }, 0.12, 0.3); }   // 闪点跟着霜往上走
      },
      end() { setPropState(o, { frost: 1 }); rime.free(); },
      cancel() { rime.free(); },
    };
  },
  resident(item, on, api) {
    const o = api.objOf(item.anchor), old = g4.get(item.key);
    if (!on) { setPropState(o, { frost: 0 }); if (old) old.h.free(); g4.del(item.key); return; }
    setPropState(o, { frost: 1 });
    const p = api.propPos(item.anchor); if (!p) return;
    if (old) old.h.set({ x: p.x, z: p.z });
    else g4.set(item.key, { h: api.decal.disc(DISC.RIME, { x: p.x, z: p.z, R: 0.55, amp: 0.85 }) });
  },
  cross(item, e) {
    const { api } = e; if (e.role !== 'anchor') return;
    const p = api.propPos(item.anchor), o = api.objOf(item.anchor);
    if (p) api.later(e.when, () => coldGlints(api.particles, 6, p, propHeight(o) * 0.9, 0.35));
  },
  retreat(item, api, { from = 1 } = {}) {
    const o = api.objOf(item.anchor), s = g4.del(item.key);
    return {
      dur: 0.5,
      update(u) { setPropState(o, { frost: from * (1 - u) }); if (s) s.h.set({ R: 0.55 * (1 - u * 0.9), amp: 0.85 * (1 - u) }); },
      end() { setPropState(o, { frost: 0 }); if (s) s.h.free(); },
    };
  },
  /** blocked：霜爬到一半被暖退回（循环 3.2 秒），退的那一下挡它的灯同拍闪 */
  near(n, on, api) {
    const old = n4.get(n.key);
    if (!on) { if (old) { old.h.free(); if (!g4.has(`N4:${n.anchor}`)) setPropState(api.objOf(n.anchor), { frost: 0 }); } n4.del(n.key); return; }
    if (n.kind !== 'blocked' || old) return;
    const p = api.propPos(n.anchor); if (!p) return;
    n4.set(n.key, { n, p, t: 0, flashed: -1, h: api.decal.disc(DISC.RIME, { x: p.x, z: p.z, R: 0.05, amp: 0 }) });
  },
  tick(dt, t, api) {
    for (const [, s] of n4.all()) {
      s.t += dt;
      const T = 3.2, u = (s.t % T) / T;
      let k;
      if (u < 0.4) k = 0.5 * easeOut(u / 0.4);
      else if (u < 0.55) k = 0.5 * (1 - smooth(0.4, 0.55, u));
      else k = 0;
      setPropState(api.objOf(s.n.anchor), { frost: k });
      s.h.set({ R: 0.05 + 0.6 * k, amp: k > 0.02 ? 0.85 : 0 });
      const cyc = Math.floor(s.t / T);
      if (u >= 0.4 && s.flashed !== cyc) {
        s.flashed = cyc;
        const o = s.n.blocker != null ? api.objOf(s.n.blocker) : null;
        if (o && api.stage.flash) api.stage.flash({ obj: o, kind: 'lamp' });
      }
    }
  },
};

// —— N6 暖意：脚下一小圈春天（半径 0.6，亮草 + 2–3 朵小花）+ 2 只萤火 ——
const FIRE = '#ffd27a';
function firefly(api, s, k = 1) {
  const a = Math.random() * 6.283, r = 0.15 + Math.random() * 0.4;
  api.particles.glow(1, (q) => {
    q.p.set(s.p.x + Math.cos(a) * r, s.p.y + 0.15 + Math.random() * 0.45, s.p.z + Math.sin(a) * r);
    q.v.set((Math.random() - 0.5) * 0.18, (Math.random() - 0.3) * 0.08, (Math.random() - 0.5) * 0.18);
    q.g = 0; q.drag = 0.2; q.life = 1.6 + Math.random() * 0.8;
    q.c.set(FIRE).multiplyScalar(1.6 * k); q.s = 0.05; q.a0 = 1;
  });
}
export const warmth = {
  premiere(item, api) {
    const p = api.propPos(item.anchor); if (!p) return { dur: 1.0 };
    const h = api.decal.disc(DISC.SPRING, { x: p.x, z: p.z, R: 0.02, amp: 1, color: '#ffe3ef', c: item.anchor * 3.1 });
    let shown = false;
    return {
      dur: 1.0,
      update(u) {
        h.set({ R: 0.02 + SPRING_R * easeOut(u) });
        if (!shown && u > 0.5) { shown = true; const s = { p }; firefly(api, s); firefly(api, s); }
      },
      end() { h.free(); },
      cancel() { h.free(); },
    };
  },
  resident(item, on, api) {
    const old = g6.get(item.key);
    if (!on) { if (old) old.h.free(); g6.del(item.key); return; }
    const p = api.propPos(item.anchor); if (!p) return;
    if (old) { old.p = p; old.h.set({ x: p.x, z: p.z }); return; }
    g6.set(item.key, { p, t: 0, h: api.decal.disc(DISC.SPRING, { x: p.x, z: p.z, R: SPRING_R, amp: 1, color: '#ffe3ef', c: item.anchor * 3.1 }) });
  },
  tick(dt, t, api) {
    for (const [, s] of g6.all()) {
      s.t += dt;
      if (s.t > 1.1) { s.t = 0; firefly(api, s); }       // 2 只萤火：每只寿命约 2 秒，1.1 秒补一只
    }
  },
  cross(item, e) {
    const { api } = e; const s = g6.get(item.key); if (!s) return;
    api.later(e.when, () => {
      for (let k = 0; k < 3; k++) firefly(api, s, 1.4);
      api.tween(0.6, (v) => s.h.set({ amp: 1 + 0.4 * Math.sin(v * Math.PI) }));
    });
  },
  retreat(item, api, { from = 1 } = {}) {
    const s = g6.del(item.key);
    return {
      dur: 0.5,
      update(u) { if (s) s.h.set({ R: SPRING_R * from * (1 - easeOut(u)) + 0.01 }); },
      end() { if (s) s.h.free(); },
    };
  },
};
