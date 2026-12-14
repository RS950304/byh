// 反应演出共用的小件：缓动、立件状态参数（D 线 applyState，没有时兜底）、热气、冷闪点。
import * as THREE from 'three';

export const clamp01 = (u) => Math.min(1, Math.max(0, u));
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const easeOut = (u) => 1 - (1 - u) * (1 - u) * (1 - u);
export const easeInOut = (u) => u * u * (3 - 2 * u);
/** 「一圈圈」：分 n 段推进，每段先快后停 */
export const rings = (u, n = 3) => { const k = Math.min(n - 1, Math.floor(u * n)), f = u * n - k; return (k + easeOut(clamp01(f * 1.25))) / n; };
export const backOut = (u, s = 1.6) => { const v = u - 1; return 1 + v * v * ((s + 1) * v + s); };

/** 每个实例一份私有状态（按 key） */
export function store() {
  const m = new Map();
  return { get: (k) => m.get(k), set: (k, v) => (m.set(k, v), v), del: (k) => { const v = m.get(k); m.delete(k); return v; }, all: () => m, has: (k) => m.has(k) };
}

/**
 * 立件状态参数（contract §7：grow / frost / lit / hearth …，全部 0..1）。
 * builder 有 userData.applyState 就交给它；没有（D 线交付前）就走兜底：
 *   grow   → 子件整体以根为心放大到 1.25（位置一起放大）
 *   hearth → 子件转向 userData.fxLook（世界方位角）70%
 *   其余   → 不做（只有地面贴花和粒子在演）
 */
export function setPropState(obj, partial) {
  if (!obj) return;
  const ud = obj.userData;
  if (typeof ud.applyState === 'function') { ud.applyState(partial); return; }
  const st = ud.fxState || (ud.fxState = { grow: 0, hearth: 0 });
  Object.assign(st, partial);
  if (!ud.fxBase) ud.fxBase = obj.children.map((o) => ({ o, p: o.position.clone(), s: o.scale.clone(), ry: o.rotation.y }));
  const k = 1 + 0.25 * (st.grow || 0);
  let dy = 0;
  if (st.hearth && ud.fxLook != null) {
    let d = ud.fxLook - obj.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    dy = d * 0.7 * st.hearth;
  }
  for (const b of ud.fxBase) {
    if (b.o.parent !== obj) continue;
    b.o.position.copy(b.p).multiplyScalar(k);
    b.o.scale.copy(b.s).multiplyScalar(k);
    b.o.rotation.y = b.ry + dy;
  }
}

/** 立件高度（世界） */
export const propHeight = (obj) => (obj ? (obj.userData.height || 1.2) * (obj.scale.y || 1) : 1.2);   // [resize·r12] 高按 y 缩放（立件可调高）

const STEAM = new THREE.Color('#d9e2f2');
/** 一团热气（soft 粒子）：从 (x, y, z) 往上飘 */
export function steamPuff(particles, x, y, z, k = 1) {
  particles.soft(1, (q) => {
    q.p.set(x + (Math.random() - 0.5) * 0.08, y + 0.04, z + (Math.random() - 0.5) * 0.08);
    q.v.set((Math.random() - 0.5) * 0.06, 0.32 + Math.random() * 0.12, (Math.random() - 0.5) * 0.06);
    q.drag = 0.35; q.g = 0.02; q.life = 1.9 + Math.random() * 0.6;
    q.c.copy(STEAM).multiplyScalar(0.62); q.s = 0.13; q.grow = 3.2; q.a0 = 0.32 * k; q.sway = 0.07;
  });
}
const COLD = new THREE.Color('#cfe6ff');
/** 冷闪点（glow 粒子，借 stage 池） */
export function coldGlints(particles, n, at, h = 1, spread = 0.35) {
  particles.glow(n, (q, i) => {
    const a = Math.random() * 6.28, r = spread * Math.sqrt(Math.random());
    q.p.set(at.x + Math.cos(a) * r, at.y + 0.08 + h * Math.random(), at.z + Math.sin(a) * r);
    q.v.set(0, 0.05 + 0.08 * Math.random(), 0); q.g = 0; q.drag = 2; q.life = 0.55 + Math.random() * 0.4;
    q.c.copy(COLD).multiplyScalar(1.5); q.s = 0.045; q.a0 = 1;
  });
}
/** 暖光点（灯尘一样） */
export function warmMotes(particles, n, at, h = 0.6, spread = 0.3, col = '#ffc27a') {
  const c = new THREE.Color(col);
  particles.glow(n, (q) => {
    const a = Math.random() * 6.28, r = spread * Math.sqrt(Math.random());
    q.p.set(at.x + Math.cos(a) * r, at.y + 0.1 + h * Math.random(), at.z + Math.sin(a) * r);
    q.v.set(Math.cos(a) * 0.05, 0.12 + Math.random() * 0.1, Math.sin(a) * 0.05); q.g = 0; q.drag = 1.2; q.life = 1.0 + Math.random() * 0.6;
    q.c.copy(c).multiplyScalar(1.4); q.s = 0.04; q.a0 = 0.9;
  });
}
