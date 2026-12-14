// 灯串布点：每棵植物一串（立件本地坐标），第一次用时按它的叶团量出来，之后缓存。
//   - 小松：沿叶团外缘绕 4.5 圈的螺旋，按弧长等距 48 颗；偶数号是「普通点亮」那一串（24 颗），节日树全亮
//   - 有 userData.lightAnchors 的（铃兰的铃，D2 给）：每个锚点一颗
//   - 都没有：按包围盒的圆锥兜底
// 每颗：x y z（本地）、s（沿灯串 0..1，螺旋揭晓用）、h（高度 0..1）、layer（0..5，逐层揭晓用）、ph（闪烁相位）、sub（普通点亮也亮）
import * as THREE from 'three';

const cache = new WeakMap();
export const LAYERS = 6;

function rand(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export function garlandFor(obj) {
  let g = cache.get(obj);
  if (g) return g;
  g = build(obj);
  cache.set(obj, g);
  return g;
}

function build(obj) {
  const ud = obj.userData || {};
  const R = rand(((obj.id || 7) * 2654435761) >>> 0);
  if (Array.isArray(ud.lightAnchors) && ud.lightAnchors.length) {
    const a = ud.lightAnchors.map((p) => (p.isVector3 ? p : new THREE.Vector3(...p)));
    let y0 = Infinity, y1 = -Infinity;
    for (const p of a) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const bulbs = a.map((p, k) => {
      const h = y1 > y0 ? (p.y - y0) / (y1 - y0) : 0.5;
      return { x: p.x, y: p.y, z: p.z, s: a.length > 1 ? 1 - h : 0, h, layer: Math.min(LAYERS - 1, Math.floor(h * LAYERS)), ph: R() * 6.28, sub: true, i: k };
    });
    return { bulbs, top: new THREE.Vector3(0, y1 + 0.15, 0), height: y1, size: ud.bulbSize || 0.12, anchors: true };
  }
  // 叶团：带贴图、顶点最多的那个网格
  let leaves = null, best = 0;
  obj.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
    const n = o.geometry.attributes.position.count;
    const score = n * (o.material && o.material.map ? 4 : 1);
    if (score > best) { best = score; leaves = o; }
  });
  const pts = [];
  if (leaves) {
    // 叶团 → 立件本地：沿父链乘 matrix（不经过 matrixWorld，立件刚放下时整体缩放是 0.001）
    const m = new THREE.Matrix4();
    for (let o = leaves; o && o !== obj; o = o.parent) { o.updateMatrix(); m.premultiply(o.matrix); }
    const P = leaves.geometry.attributes.position, v = new THREE.Vector3();
    const step = Math.max(1, Math.floor(P.count / 6000));
    for (let k = 0; k < P.count; k += step) { v.fromBufferAttribute(P, k).applyMatrix4(m); pts.push(v.x, v.y, v.z); }
  }
  let y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k < pts.length; k += 3) { y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]); }
  if (!pts.length) { y0 = 0.3; y1 = (ud.height || 2) * 0.95; }
  const BINS = 16, rb = Array.from({ length: BINS }, () => []);
  for (let k = 0; k < pts.length; k += 3) {
    const b = Math.min(BINS - 1, Math.max(0, Math.floor(((pts[k + 1] - y0) / (y1 - y0)) * BINS)));
    rb[b].push(Math.hypot(pts[k], pts[k + 2]));
  }
  const prof = rb.map((l, b) => {
    if (!l.length) return null;
    l.sort((a, c) => a - c);
    return l[Math.floor(l.length * 0.78)];
  });
  for (let b = 0; b < BINS; b++) if (prof[b] == null) prof[b] = (1 - b / BINS) * (y1 - y0) * 0.35;
  const sm = prof.map((r, b) => (prof[Math.max(0, b - 1)] + 2 * r + prof[Math.min(BINS - 1, b + 1)]) / 4);
  const rAt = (y) => {
    const f = Math.min(BINS - 1.001, Math.max(0, ((y - y0) / (y1 - y0)) * BINS - 0.5));
    const i = Math.floor(f), t = f - i;
    return sm[i] * (1 - t) + sm[Math.min(BINS - 1, i + 1)] * t;
  };
  // 螺旋：先密采样，再按弧长取 48 颗
  const TURNS = 5.2, N = 64, a0 = R() * 6.28;
  const ya = y0 + (y1 - y0) * 0.1, yb = y0 + (y1 - y0) * 0.9;
  const dense = [];
  for (let k = 0; k <= 600; k++) {
    const t = k / 600, y = ya + (yb - ya) * t, a = a0 + t * TURNS * Math.PI * 2, r = rAt(y) * 1.02;
    dense.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  const cum = [0];
  for (let k = 1; k < dense.length; k++) cum.push(cum[k - 1] + Math.hypot(dense[k][0] - dense[k - 1][0], dense[k][1] - dense[k - 1][1], dense[k][2] - dense[k - 1][2]));
  const L = cum[cum.length - 1];
  const bulbs = [];
  let j = 0;
  for (let k = 0; k < N; k++) {
    const target = (k + 0.5) / N * L;
    while (j < cum.length - 2 && cum[j + 1] < target) j++;
    const t = (target - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
    const p = dense[j].map((c, q) => c + (dense[j + 1][q] - c) * t);
    const jr = 0.97 + R() * 0.12;
    const h = (p[1] - y0) / (y1 - y0);
    bulbs.push({ x: p[0] * jr, y: p[1] + (R() - 0.5) * 0.05, z: p[2] * jr, s: (k + 0.5) / N, h, layer: Math.min(LAYERS - 1, Math.floor(((h - 0.1) / 0.8) * LAYERS)), ph: R() * 6.28, sub: k % 2 === 0, i: k });
  }
  const height = y1 - y0;
  return { bulbs, top: new THREE.Vector3(0, y1 - height * 0.015, 0), height: y1, size: Math.max(0.1, height * 0.032), anchors: false };
}
