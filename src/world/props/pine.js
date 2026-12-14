// 小松：像「三把叠起来的小伞」。美术圣经 6 节 pine、6.12 三层叠加、7 节 N3/N4/N5/N6、W1。
// 三层叠加各占各的位置：形态 = 层数与高度；表面 = 每层上表面的雪帽（霜）或树外一圈灯屑（萤火）；亮灯 = 齿尖彩珠。
// 星星在树顶的接口位：inst.anchors.top（随树摇、随换形移动的 Object3D），inst.topperScale 为星星应缩放到的倍率。
// 应用层若知道「点亮它的是相邻星星」，在 derived.links.topper 填星星下标（core 只把 topperOf 记在星星一侧），
// 小松据此空出树尖（不放雪团和大金珠）。
import * as THREE from 'three';
import {
  C, T3, prep, toneBy, merge, PointBatch, Tween, Morph, squashY, flashK, setRig, plantLayers,
  drawFireflies, drawPowder, mulberry32, smooth,
} from './_util-a.js';
import { createToonMaterial } from '../materials.js';

const COL = {
  trunk: T3('#A8693F', '#7A4A30', '#3E2420'),
  // 三层由下到上，中级色取美术圣经的 #1C4F45、#2F7A58、#3C8F62
  layer: [T3('#22604C', '#1C4F45', '#12404A'), T3('#2F7A56', '#255F4C', '#184C4C'), T3('#3C8C5C', '#2F7352', '#1E5850')],
  tipL: C('#8CC76A'),
  snow: T3('#FFF0D2', '#E4EDFB', '#8FA8E0'),
  beads: [C('#F0705A'), C('#FFE08A'), C('#A8EAD8'), C('#FFF2C4')],
  gold: C('#FFE08A'), goldCore: C('#FFF2C4'), lamp: C('#FFB866'),
  fire: C('#F08A3C'), needle: C('#5FA65A'), flake: C('#E4EDFB'),
};

/** 各形态的尺寸：层数、总高、底层/顶层半径、树干 */
const FORMS = {
  base: { n: 3, H: 0.85, r0: 0.27, r1: 0.13, trunkR: 0.05, trunkH: 0.15, beads: [4, 3, 3] },
  grown: { n: 4, H: 1.15, r0: 0.31, r1: 0.13, trunkR: 0.055, trunkH: 0.16, beads: [4, 3, 3, 2] },
  festive: { n: 5, H: 2.2, r0: 0.65, r1: 0.18, trunkR: 0.09, trunkH: 0.24, beads: [6, 5, 5, 4, 4] },
};

const TEETH = 8;
/** 单位层：齿尖半径 1，底缘 y=0，尖顶 y=1。8 个下垂圆齿，每齿 3 个点（缺口、左肩、右肩） */
function layerGeo(tipTone) {
  const ring = [];
  for (let j = 0; j < TEETH; j++) {
    const a = (j / TEETH) * Math.PI * 2;
    const dA = Math.PI / TEETH;
    ring.push([a - dA, 0.82, 0.07, 0]);          // 缺口
    ring.push([a - dA * 0.42, 1.0, -0.07, 1]);   // 齿（圆齿的两肩，下垂）
    ring.push([a + dA * 0.42, 1.0, -0.07, 1]);
  }
  const N = ring.length;
  const pos = [0, 1, 0];
  for (const [a, r, y] of ring) pos.push(Math.sin(a) * r, y, Math.cos(a) * r);
  pos.push(0, 0.2, 0);                                     // 底面中心（凹进去，形成暗缝）
  for (const [a, r, y] of ring) pos.push(Math.sin(a) * r, y, Math.cos(a) * r);
  const idx = [];
  for (let i = 0; i < N; i++) {
    const a = 1 + i, b = 1 + ((i + 1) % N);
    idx.push(0, a, b);
    const ua = N + 2 + i, ub = N + 2 + ((i + 1) % N);
    idx.push(N + 1, ub, ua);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const out = prep(g, { smoothNormals: true });
  return out;
}

/** 雪帽：比该层小一圈的矮锥，下缘 8 个波浪，带一圈向下的厚边 */
function snowCapGeo() {
  const M = 16, rho = 0.74;
  const pos = [0, 1.06, 0];
  for (let i = 0; i < M; i++) {
    const a = (i / M) * Math.PI * 2;
    const r = rho + 0.08 * Math.cos(a * TEETH);           // 波浪下缘，波峰对着齿（不盖住齿尖）
    pos.push(Math.sin(a) * r, 1 - r * 0.93 + 0.06, Math.cos(a) * r);
  }
  for (let i = 0; i < M; i++) {
    const a = (i / M) * Math.PI * 2;
    const r = (rho + 0.08 * Math.cos(a * TEETH)) * 0.97;
    pos.push(Math.sin(a) * r, 1 - r * 0.93 - 0.03, Math.cos(a) * r);
  }
  const idx = [];
  for (let i = 0; i < M; i++) {
    const a = 1 + i, b = 1 + ((i + 1) % M), a2 = 1 + M + i, b2 = 1 + M + ((i + 1) % M);
    idx.push(0, a, b, a, a2, b, b, a2, b2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return prep(g, { smoothNormals: true });
}

function layout(f) {
  const rs = [], hs = [], ys = [];
  const y0 = f.trunkH * 0.8;
  for (let i = 0; i < f.n; i++) {
    const r = f.r0 + (f.r1 - f.r0) * (i / (f.n - 1));
    rs.push(r); hs.push(0.9 * r + 0.14 * (f.H / 0.85) ** 0.5);
  }
  const step = (f.H - hs[f.n - 1] - y0) / (f.n - 1);
  for (let i = 0; i < f.n; i++) ys.push(y0 + i * step);
  return { rs, hs, ys };
}

/** 生成某个形态 + 霜的整树网格，以及齿尖彩珠位置 */
function buildTree(formKey, frost, rnd, topper) {
  const f = FORMS[formKey];
  const { rs, hs, ys } = layout(f);
  const parts = [];
  const trunk = prep(new THREE.CylinderGeometry(f.trunkR * 0.85, f.trunkR, f.trunkH + 0.04, 6).translate(0, (f.trunkH + 0.04) / 2, 0));
  parts.push(toneBy(trunk, () => COL.trunk));
  const tips = [];
  const twist = rnd() * Math.PI;
  for (let i = 0; i < f.n; i++) {
    const tone = COL.layer[Math.min(2, Math.round((i / (f.n - 1)) * 2))];
    const rot = twist + i * 0.39;
    const g = layerGeo();
    const last = i === f.n - 1;
    const tipLt = tone[0].clone().lerp(COL.tipL, 0.55);
    toneBy(g, (x, y, z) => {
      const rr = Math.hypot(x, z);
      const tip = y < -0.03 && rr > 0.95 ? 1 : 0;
      // 被上一层盖住的尖顶压暗，露出层与层之间的暗缝
      if (!last && y > 0.9) return [tone[1], tone[2], tone[2]];
      return [tip ? tipLt : tone[0], tone[1], tone[2]];
    });
    g.scale(rs[i], hs[i], rs[i]).rotateY(rot).translate(0, ys[i], 0);
    parts.push(g);
    if (frost) {
      const s = snowCapGeo();
      toneBy(s, () => COL.snow);
      s.scale(rs[i], hs[i], rs[i]).rotateY(rot).translate(0, ys[i] + 0.012, 0);
      parts.push(s);
    }
    // 齿尖位置（彩珠挂这里，齿尖略往下）
    const nb = f.beads[i];
    const off = (i * 3) % TEETH;
    for (let k = 0; k < nb; k++) {
      const j = (off + Math.round((k * TEETH) / nb)) % TEETH;
      const a = (j / TEETH) * Math.PI * 2 + rot;
      tips.push([Math.sin(a) * rs[i] * 1.0, ys[i] - 0.07 * hs[i] - 0.03, Math.cos(a) * rs[i] * 1.0, i]);
    }
  }
  const topY = ys[f.n - 1] + hs[f.n - 1];
  // 树尖一小团雪（霜），节日树没有星星时也放
  if ((frost || formKey === 'festive') && !topper) {
    const s = formKey === 'festive' ? 0.09 : 0.055;
    const tuft = prep(new THREE.IcosahedronGeometry(s, 0)).scale(1, 0.8, 1).translate(0, topY - s * 0.2, 0);
    parts.push(toneBy(tuft, () => COL.snow));
  }
  // 节日树树脚一圈积雪
  if (formKey === 'festive') {
    const M = 14, pos = [0, 0.07, 0];
    for (let i = 0; i < M; i++) {
      const a = (i / M) * Math.PI * 2, r = 0.78 + 0.07 * Math.sin(a * 5 + 1.3) + 0.04 * Math.sin(a * 3);
      pos.push(Math.sin(a) * r, 0.0, Math.cos(a) * r);
    }
    const idx = [];
    for (let i = 0; i < M; i++) idx.push(0, 1 + i, 1 + ((i + 1) % M));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    parts.push(toneBy(prep(g, { smoothNormals: true }), () => COL.snow));
  }
  return { geo: merge(parts), tips, topY, r: rs[0], f };
}

function create(ctx) {
  const seed = ctx.seed | 0;
  const low = ctx.quality === 'low';
  const group = new THREE.Group(); group.name = 'pine';
  group.scale.setScalar(ctx.scale || 1);
  const rig = new THREE.Group(); group.add(rig);
  const mat = createToonMaterial({ side: THREE.DoubleSide });
  const body = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  rig.add(body);
  const pts = new PointBatch(low ? 72 : 88);
  rig.add(pts.points);
  const top = new THREE.Object3D(); top.name = 'pine-top'; rig.add(top);

  const footprint = { r: 0.27, h: 0.85 };
  const cache = new Map();
  let cur = null;
  const ph = (seed % 97) * 0.37;

  const cfg = { form: 'base', frost: false, topper: false };
  const keyOf = (c) => `${c.form}|${c.frost ? 1 : 0}|${c.topper ? 1 : 0}`;
  const morph = new Morph(keyOf(cfg));
  const lit = new Tween(0.6), fire = new Tween(0.8);
  let trigT = null, trigPending = false, trigS = 1;
  let lastKey = null, festGrow = false;

  function show(key) {
    if (key === lastKey) return;
    lastKey = key;
    if (!cache.has(key)) {
      const [form, fr, tp] = key.split('|');
      cache.set(key, buildTree(form, fr === '1', mulberry32(seed), tp === '1'));
    }
    cur = cache.get(key);
    body.geometry = cur.geo;
    footprint.r = Math.min(cur.r, cur.f === FORMS.festive ? 0.65 : 0.35);
    footprint.h = cur.f.H;
    top.position.set(0, cur.topY + 0.02, 0);
  }
  show(morph.shown);

  function setState(derived, opts = {}) {
    const L = plantLayers(derived);
    const anim = !!opts.animate, delay = opts.delay || 0;
    const topper = !!(derived && derived.links && derived.links.topper !== undefined && derived.links.topper !== null);
    festGrow = anim && L.festive && cfg.form !== 'festive' ? true : anim ? festGrow && L.festive : false;
    cfg.form = L.festive ? 'festive' : L.grown ? 'grown' : 'base';
    cfg.frost = L.frost || L.festive;
    cfg.topper = topper;
    morph.set(keyOf(cfg), anim, delay, morph.target.split('|')[0] === cfg.form ? 'press' : 'form');
    lit.set(L.lit || L.festive, anim, delay + (anim ? 0.2 : 0), cur && cur.f === FORMS.festive ? 1.3 : 0.6);
    fire.set(L.fire, anim, delay);
    if (!anim) show(morph.shown);
  }

  function update(dt, t) {
    if (morph.tick(t)) show(morph.shown);
    lit.tick(t); fire.tick(t);
    if (trigPending) { trigPending = false; trigT = t; }
    const ta = trigT === null ? -1 : t - trigT;

    // 待机：左右摇 ±2 度，周期 3.2 秒（剪切，越高摆得越多）
    const sw = Math.sin((t / 3.2) * Math.PI * 2 + ph) * Math.tan((2 * Math.PI) / 180);
    const sw2 = Math.sin((t / 3.2) * Math.PI * 2 * 0.73 + ph * 1.7) * Math.tan((0.8 * Math.PI) / 180);
    const fest = cur.f === FORMS.festive;
    let env = morph.env(t), ex = env;
    const sq = squashY(ta, (fest ? 0.05 : 0.18) * trigS);          // 节日树不许拉长：会顶到提灯
    // 长成节日树：一节一节窜高（五节，每节 0.18 秒，每节自己弹一下），不往上过冲
    const fa = morph.age(t) - morph.swapAt;
    if (fest && festGrow && fa >= 0 && fa < 1.3) {
      const n = Math.min(5, fa / 0.18), i = Math.floor(n), f = Math.min(1, (n - i) * 1.6);
      const pop = i >= 5 ? 0 : Math.sin(f * Math.PI) * 0.06;
      env = 0.45 + 0.55 * Math.min(1, (i + f) / 5);
      ex = env * (1 - pop) + 0.12 * Math.max(0, 1 - Math.abs(fa - 0.95) * 4);
    }
    setRig(rig, ex / Math.sqrt(sq), env * sq, sw, sw2);
    mat.uniforms.uFlash.value = flashK(ta) * trigS;

    // —— 光点 ——
    pts.begin();
    const f = cur.f;
    const lk = lit.k(t), litOn = lit.on;
    if (lk > 0 && cur.tips.length) {
      const n = cur.tips.length;
      const fl = 1 + 0.5 * flashK(ta) * trigS;
      for (let i = 0; i < n; i++) {
        // 从下到上逐颗点亮（熄灭时从上到下）
        const th = litOn ? (i + 0.5) / n : 1 - (i + 0.5) / n;
        const on = smooth(th - 0.5 / n, th + 0.5 / n, litOn ? lk : lk);
        if (on <= 0) continue;
        const [x, y, z] = cur.tips[i];
        const run = 0.72 + 0.28 * Math.sin(t * 3.2 - i * 0.85);       // 待机：依次明暗，像在跑
        const s = f === FORMS.festive ? 1.35 : 1;
        pts.add(x, y, z, COL.beads[i % 4], 0.3 * s, 0.24, 0.9 * run * fl, on);
      }
      // 合用光晕（脚下金色地光要地表着色器支持，点精灵贴地会被草切碎，暂不做）
      const H = f.H;
      pts.add(0, H * 0.4, 0, COL.gold, H * 1.2, 0, 0.1 * lk, 1);
      // 节日树没有星星时，树尖一颗最大的金珠
      if (f === FORMS.festive && !cfg.topper) pts.add(0, cur.topY + 0.05, 0, COL.gold, 0.5, 0.26, 0.7, lk);
    }
    const fk = fire.k(t);
    if (fk > 0) {
      drawFireflies(pts, 4, cur.r + 0.22, f.H * 0.25, f.H * 0.8, t, seed, fk, flashK(ta));
    }
    // 霜：偶尔从某层边缘掉一粒雪屑
    if (cfg.frost && !low) {
      const P = 3.7, k = ((t + ph) % P) / P;
      if (k < 0.35) {
        const tip = cur.tips[Math.floor((t + ph) / P) % cur.tips.length];
        if (tip) pts.add(tip[0] * 1.05, tip[1] - (k / 0.35) * tip[1], tip[2] * 1.05, COL.flake, 0.05, 0.6, 0, 1 - k / 0.35);
      }
    }
    // 灯扫到：抖落 3 粒雪屑或针叶
    if (ta >= 0 && ta < 0.9) {
      const rnd = mulberry32(seed + 5);
      for (let i = 0; i < 3; i++) {
        const a = rnd() * 6.283, r = cur.r * (0.6 + rnd() * 0.4), y0 = f.H * (0.3 + rnd() * 0.5);
        const y = y0 - ta * ta * 1.6 - ta * 0.2;
        if (y > 0) pts.add(Math.sin(a) * (r + ta * 0.15), y, Math.cos(a) * (r + ta * 0.15), cfg.frost ? COL.flake : COL.needle, 0.05, 0.7, 0, 1 - ta / 0.9);
      }
    }
    // 换形粒子：5 片小针叶旋转飘落；挂霜时扑一蓬雪粉
    const ma = morph.age(t);
    if (cfg.frost && morph.kind === 'press') drawPowder(pts, ma, cur.r, f.H, seed, low ? 7 : 10);
    if (ma >= 0.2 && ma < 1.1) {
      const rnd = mulberry32(seed + 11);
      const u = ma - 0.2;
      for (let i = 0; i < 5; i++) {
        const a = rnd() * 6.283 + u * 3, r = cur.r * 0.8 + u * 0.35;
        pts.add(Math.sin(a) * r, Math.max(0.02, f.H * (0.5 + rnd() * 0.4) - u * 0.9), Math.cos(a) * r, cfg.frost ? COL.flake : COL.needle, 0.085, 0.7, 0, 1 - u / 0.9);
      }
    }
    pts.end();
  }

  return {
    group, footprint,
    anchors: { top },
    get topperScale() { return cur && cur.f === FORMS.festive ? 1.5 : 1; },
    setState,
    trigger(strength = 1) { trigPending = true; trigS = strength; },
    update,
    dispose() {
      for (const v of cache.values()) v.geo.dispose();
      mat.dispose(); pts.dispose();
    },
  };
}

export const states = [
  { name: '基础', derived: {} },
  { name: '长高', derived: { states: ['grown'] } },
  { name: '挂霜', derived: { states: ['frosted'] } },
  { name: '萤火', derived: { states: ['fireflies'] } },
  { name: '亮灯', derived: { states: ['lit'] } },
  { name: '长高+萤火+亮灯', derived: { states: ['grown', 'fireflies', 'lit'] } },
  { name: '节日树', derived: { states: ['grown', 'lit', 'frosted', 'festiveTree'] } },
];

export default { id: 'pine', create };
