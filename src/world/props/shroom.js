// 蘑菇：像「一大一小两枚红纽扣」。美术圣经 6 节 shroom、6.12 三层叠加、6.11 水的画法、7 节 N3/N4/N5/N6。
// 三层叠加各占各的位置：形态 = 两朵 / 五朵一簇（带传水记号：两颗水珠 + 脚下湿痕）；
// 表面 = 每朵伞盖顶上的雪帽（霜，盖住顶部 40%，圆点从雪帽边上露出）或身外一圈灯屑（萤火）；
// 亮灯 = 伞盖上的圆点变发光金点 + 伞底一圈自发光，朱红伞盖本身不发光（读成「红罩子的小灯」）。
import * as THREE from 'three';
import {
  C, T3, prep, toneBy, merge, PointBatch, Tween, Morph, squashY, flashK, setRig, plantLayers,
  drawFireflies, drawPowder, drawDrops, createToonInst, mulberry32, smooth,
} from './_util-a.js';
import { createToonMaterial } from '../materials.js';

const COL = {
  cap: T3('#F0705A', '#E0483A', '#9E2B2B'),
  dot: T3('#FFF8E8', '#F6E8D2', '#C9B79A'),
  gill: T3('#F2DFC2', '#C9B08E', '#7A5A4E'),
  gillLit: T3('#FFF2C4', '#FFE08A', '#F5C24B'),
  stem: T3('#FFF4E2', '#F6E8D2', '#A89C9A'),
  stemLit: T3('#FFF2C4', '#FFE6A0', '#D9A85A'),
  snow: T3('#FFF0D2', '#E4EDFB', '#8FA8E0'),
  wet: T3('#2B6B5E', '#1F5446', '#143C40'),
  gold: C('#FFE08A'), goldCore: C('#FFF2C4'), fire: C('#F08A3C'), spore: C('#FBF3E0'), drop: C('#8FD9C9'), flake: C('#E4EDFB'),
};

// 每朵：[x, z, 伞盖半径, 柄高, 外倾角, 朝向]
const FORMS = {
  base: { caps: [[-0.06, -0.01, 0.18, 0.25, 0.10, 0.4], [0.13, 0.07, 0.10, 0.12, 0.28, -0.9]], H: 0.42, r: 0.24, drops: 0 },
  grown: {
    caps: [
      [-0.06, -0.03, 0.20, 0.36, 0.08, 0.4], [0.15, 0.05, 0.14, 0.19, 0.3, -0.9], [-0.22, 0.1, 0.105, 0.13, 0.42, 2.1],
      [0.04, 0.2, 0.085, 0.08, 0.35, 0.2], [0.13, -0.17, 0.09, 0.15, 0.38, -2.4],
    ],
    H: 0.55, r: 0.33, drops: 2,
  },
};

const CAP_H = 0.82;   // 伞盖高 / 半径
// 伞盖上的奶油圆点（单位伞盖坐标：极角、方位、半径）——放在伞盖中段，霜帽只盖顶部 40%，圆点仍露出
const DOTS = [[0.8, 0.3, 0.17], [0.86, 1.9, 0.15], [0.92, 3.4, 0.16], [0.82, 4.9, 0.14]];

function domePoint(polar, az, lift = 0) {
  // 单位伞盖：x² + (y/CAP_H)² = 1 的上半（y ≥ 0）
  const s = Math.sin(polar), c = Math.cos(polar);
  return new THREE.Vector3(Math.sin(az) * s * (1 + lift), c * CAP_H * (1 + lift) + 0.06, Math.cos(az) * s * (1 + lift));
}

/** 单位伞盖（半径 1，伞沿在 y≈0.06），kind: { frost, lit } */
function capGeo(kind) {
  const prof = [[0.0, CAP_H + 0.06], [0.5, CAP_H * 0.87 + 0.06], [0.86, CAP_H * 0.5 + 0.06], [1.0, 0.07], [0.96, 0.015], [0.82, -0.005], [0.2, 0.09]];
  const g = prep(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 8), { smoothNormals: true });
  const gill = kind.lit ? COL.gillLit : COL.gill;
  toneBy(g, (x, y, z) => (y < 0.1 && Math.hypot(x, z) < 0.9 ? gill : COL.cap));
  // 伞底朝下的那圈在 lathe 里法线朝下即可；亮灯时整圈为金色
  const parts = [g];
  for (const [pol, az, rad] of DOTS) {
    const n = domePoint(pol, az, 0.0).sub(new THREE.Vector3(0, 0.06, 0));
    const ctr = domePoint(pol, az, 0.025);
    const disc = new THREE.CircleGeometry(rad, 6);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n.normalize());
    disc.applyQuaternion(q).translate(ctr.x, ctr.y, ctr.z);
    parts.push(toneBy(prep(disc), () => COL.dot));
  }
  if (kind.frost) {
    // 雪帽：盖住顶部 40%，下缘 6 个波浪
    const M = 10, pos = [0, CAP_H + 0.12, 0];
    for (let i = 0; i < M; i++) {
      const a = (i / M) * Math.PI * 2;
      const pol = 0.6 + 0.07 * Math.cos(a * 6);
      const p = domePoint(pol, a, 0.06);
      pos.push(p.x, p.y, p.z);
    }
    for (let i = 0; i < M; i++) {
      const a = (i / M) * Math.PI * 2;
      const pol = 0.62 + 0.07 * Math.cos(a * 6);
      const p = domePoint(pol, a, -0.01);
      pos.push(p.x, p.y, p.z);
    }
    const idx = [];
    for (let i = 0; i < M; i++) {
      const a = 1 + i, b = 1 + ((i + 1) % M), a2 = 1 + M + i, b2 = 1 + M + ((i + 1) % M);
      idx.push(0, a, b, a, a2, b, b, a2, b2);
    }
    const s = new THREE.BufferGeometry();
    s.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); s.setIndex(idx); s.computeVertexNormals();
    parts.push(toneBy(prep(s, { smoothNormals: true }), () => COL.snow));
  }
  return merge(parts);
}

function stemTop(cap) {
  const [x, z, r, h, lean, yaw] = cap;
  return new THREE.Vector3(x + Math.sin(yaw) * Math.sin(lean) * h, Math.cos(lean) * h, z + Math.cos(yaw) * Math.sin(lean) * h);
}

function buildBody(formKey, litOn) {
  const f = FORMS[formKey];
  const parts = [];
  for (const cap of f.caps) {
    const [x, z, r, h, lean, yaw] = cap;
    const rs = Math.max(0.028, r * 0.3);
    // 略鼓的短柄
    const prof = [[rs * 1.15, 0], [rs * 1.22, h * 0.4], [rs * 0.82, h + 0.02]];
    const g = prep(new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 5), { smoothNormals: true });
    toneBy(g, () => (litOn ? COL.stemLit : COL.stem));
    g.rotateX(lean).rotateY(yaw).translate(x, 0, z);
    parts.push(g);
  }
  if (f.drops) {
    // 脚下一圈比草地深的湿痕（半径 0.4）
    const M = 12, pos = [0, 0.012, 0];
    for (let i = 0; i < M; i++) {
      const a = (i / M) * Math.PI * 2, rr = 0.4 + 0.04 * Math.sin(a * 3 + 1);
      pos.push(Math.sin(a) * rr, 0.006, Math.cos(a) * rr);
    }
    const idx = [];
    for (let i = 0; i < M; i++) idx.push(0, 1 + i, 1 + ((i + 1) % M));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    parts.push(toneBy(prep(g, { smoothNormals: true }), () => COL.wet));
  }
  return { geo: merge(parts), f, tops: f.caps.map(stemTop) };
}

function create(ctx) {
  const seed = ctx.seed | 0;
  const low = ctx.quality === 'low';
  const group = new THREE.Group(); group.name = 'shroom';
  group.scale.setScalar(ctx.scale || 1);
  const rig = new THREE.Group(); group.add(rig);
  const bodyMat = createToonMaterial({});
  const body = new THREE.Mesh(new THREE.BufferGeometry(), bodyMat);
  rig.add(body);
  const capMat = createToonInst({ rim: 0.45, side: THREE.DoubleSide });
  const MAXC = 5;
  const caps = new THREE.InstancedMesh(capGeo({}), capMat, MAXC);
  caps.frustumCulled = false;
  const rndTint = mulberry32(seed + 1);
  for (let i = 0; i < MAXC; i++) { const k = 0.94 + rndTint() * 0.1; caps.setColorAt(i, new THREE.Color(k, k * (0.97 + rndTint() * 0.06), k)); }
  rig.add(caps);
  const pts = new PointBatch(low ? 72 : 84);
  rig.add(pts.points);
  rig.rotation.y = (mulberry32(seed)() - 0.5) * 1.2;

  const footprint = { r: 0.24, h: 0.42 };
  const bodyCache = new Map(), capCache = new Map();
  let cur = null;
  const ph = (seed % 83) * 0.43;

  const cfg = { form: 'base', frost: false };
  const keyOf = (c) => `${c.form}|${c.frost ? 1 : 0}`;
  const morph = new Morph(keyOf(cfg));
  const lit = new Tween(0.5), fire = new Tween(0.8);
  let trigT = null, trigPending = false, trigS = 1;
  let shownKey = null, shownLit = null;

  function capGeoFor(frost, litOn) {
    const k = `${frost ? 1 : 0}${litOn ? 1 : 0}`;
    if (!capCache.has(k)) capCache.set(k, capGeo({ frost, lit: litOn }));
    return capCache.get(k);
  }
  function show(key, litOn) {
    if (key === shownKey && litOn === shownLit) return;
    shownKey = key; shownLit = litOn;
    const bk = `${key.split('|')[0]}|${litOn ? 1 : 0}`;
    if (!bodyCache.has(bk)) bodyCache.set(bk, buildBody(key.split('|')[0], litOn));
    cur = bodyCache.get(bk);
    body.geometry = cur.geo;
    caps.geometry = capGeoFor(key.split('|')[1] === '1', litOn);
    caps.count = cur.f.caps.length;
    footprint.r = cur.f.r; footprint.h = cur.f.H;
    // 亮灯：伞盖与菌柄不再沉进夜色（伞底与柄是被自身照亮的）
    const fl = litOn ? 0.3 : 0;
    capMat.uniforms.uFloor.value = fl; bodyMat.uniforms.uFloor.value = fl;
  }

  function setState(derived, opts = {}) {
    const L = plantLayers(derived);
    const anim = !!opts.animate, delay = opts.delay || 0;
    cfg.form = L.grown ? 'grown' : 'base';
    cfg.frost = L.frost;
    morph.set(keyOf(cfg), anim, delay, morph.target.split('|')[0] === cfg.form ? 'press' : 'form');
    lit.set(L.lit, anim, delay, 0.45);
    fire.set(L.fire, anim, delay);
    if (!anim) show(morph.shown, lit.on);
  }
  show(morph.shown, false);

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
  const capM = [];
  const tmp = new THREE.Vector3();

  function update(dt, t) {
    if (morph.tick(t)) show(morph.shown, shownLit);
    lit.tick(t); fire.tick(t);
    const lk = lit.k(t);
    show(morph.shown, lk > 0.5 ? true : lit.on && lk > 0.85);
    if (trigPending) { trigPending = false; trigT = t; }
    const ta = trigT === null ? -1 : t - trigT;
    const env = morph.env(t);
    const sq = squashY(ta, 0.12 * trigS);
    setRig(rig, env / Math.sqrt(sq), env * sq, 0, 0);
    const fk0 = flashK(ta) * trigS;
    bodyMat.uniforms.uFlash.value = fk0; capMat.uniforms.uFlash.value = fk0;

    // —— 伞盖：待机点头 ±3 度（一快一慢）；灯扫到按到 60% 高再弹起，大的先 ——
    const f = cur.f;
    capM.length = 0;
    for (let i = 0; i < f.caps.length; i++) {
      const [, , r, , lean, yaw] = f.caps[i];
      const per = 2.4 * (i % 2 ? 0.78 : 1.15);
      const nod = Math.sin((t / per) * Math.PI * 2 + ph + i * 1.3) * 0.052;
      e.set(lean * 0.6 + nod, yaw, 0, 'YXZ'); q.setFromEuler(e);
      const press = squashY(ta - i * 0.06, 0.4 * trigS);
      // 换形时新长出的伞盖从地里顶出来（缩放从 0 起）
      sc.set(r / Math.sqrt(press), r * press, r / Math.sqrt(press));
      m4.compose(cur.tops[i], q, sc);
      caps.setMatrixAt(i, m4);
      capM.push(m4.clone());
    }
    caps.instanceMatrix.needsUpdate = true;

    // —— 光点 ——
    pts.begin();
    if (lk > 0) {
      const fl = 1 + 0.5 * flashK(ta);
      const nd = f.caps.length * DOTS.length;
      let k = 0;
      for (let i = 0; i < f.caps.length; i++) {
        const r = f.caps[i][2];
        for (const [pol, az] of DOTS) {
          // 圆点一粒粒亮起（每粒 50 毫秒），最后伞底「噗」地亮开
          const th = lit.on ? (k + 0.5) / (nd + 2) : 1 - (k + 0.5) / (nd + 2);
          const on = smooth(th - 0.6 / nd, th + 0.6 / nd, lk);
          k++;
          tmp.copy(domePoint(pol, az, 0.06)).applyMatrix4(capM[i]);
          pts.add(tmp.x, tmp.y, tmp.z, COL.gold, Math.max(0.07, r * 0.55), 0.42, 0.55 * fl, on);
        }
        // 伞底的光：把菌柄和脚下照成金色
        tmp.set(0, -0.15, 0).applyMatrix4(capM[i]);
        const under = smooth(0.8, 1, lk);
        pts.add(tmp.x, tmp.y, tmp.z, COL.gold, r * 3.2 * (1 + 0.4 * flashK(ta)), 0, 0.26 * under * fl, 1);
      }
    }
    // 水珠（成簇的传水记号）：最大的两朵各托一粒；每 4 到 6 秒滑下伞沿滴落，再慢慢凝出新的
    if (f.drops && morph.shown.startsWith('grown')) {
      for (let i = 0; i < f.drops; i++) {
        const P = 4.4 + i * 1.3, u = ((t + ph * (i + 1)) % P) / P;
        const r = f.caps[i][2];
        let pol, lift = 0.15, amp = 1, fall = 0;
        if (u < 0.6) { pol = 0.12; amp = smooth(0, 0.25, u); }
        else if (u < 0.8) { pol = 0.12 + (u - 0.6) / 0.2 * 1.35; }
        else { pol = 1.47; fall = (u - 0.8) / 0.2; amp = 1 - fall * 0.6; }
        tmp.copy(domePoint(pol, 0.8 + i * 2.4, lift)).applyMatrix4(capM[i]);
        tmp.y -= fall * fall * tmp.y;
        pts.add(tmp.x, tmp.y, tmp.z, COL.drop, Math.max(0.06, r * 0.32), 0.9, 0.0, amp, 0.9);
      }
    }
    const fk = fire.k(t);
    if (fk > 0) {
      drawFireflies(pts, 3, f.r + 0.16, 0.22, f.H * 1.25, t, seed, fk, flashK(ta));
    }
    // 灯扫到：冒 3 粒奶油色孢子光点向上飘
    if (ta >= 0.1 && ta < 1.6) {
      const rnd = mulberry32(seed + 9);
      const u = ta - 0.1;
      for (let i = 0; i < 3; i++) {
        const a = rnd() * 6.283, x0 = Math.sin(a) * 0.08, z0 = Math.cos(a) * 0.08;
        pts.add(x0 + Math.sin(u * 3 + i) * 0.05, f.H * 0.9 + u * 0.45, z0, COL.spore, 0.12, 0.25, 0.6, Math.sin(Math.min(1, u / 1.5) * Math.PI));
      }
    }
    // 霜：偶尔掉一粒雪屑
    if (cfg.frost && !low) {
      const P = 4.1, k = ((t + ph) % P) / P;
      if (k < 0.3) {
        tmp.copy(domePoint(1.4, ph, 0.1)).applyMatrix4(capM[0]);
        pts.add(tmp.x, tmp.y * (1 - k / 0.3), tmp.z, COL.flake, 0.05, 0.6, 0, 1 - k / 0.3);
      }
    }
    // 换形粒子：成簇时水沫向上弹；挂霜时扑一蓬雪粉
    const ma = morph.age(t);
    if (morph.kind === 'press') { if (cfg.frost) drawPowder(pts, ma, f.r, f.H, seed, low ? 6 : 9); }
    else drawDrops(pts, ma - 0.25, seed, 6);
    pts.end();
  }

  return {
    group, footprint,
    setState,
    trigger(strength = 1) { trigPending = true; trigS = strength; },
    update,
    dispose() {
      for (const v of bodyCache.values()) v.geo.dispose();
      for (const g of capCache.values()) g.dispose();
      bodyMat.dispose(); capMat.dispose(); pts.dispose();
    },
  };
}

export const states = [
  { name: '基础', derived: {} },
  { name: '成簇', derived: { states: ['grown'] } },
  { name: '挂霜', derived: { states: ['frosted'] } },
  { name: '萤火', derived: { states: ['fireflies'] } },
  { name: '夜光', derived: { states: ['lit'] } },
  { name: '成簇+挂霜+夜光', derived: { states: ['grown', 'frosted', 'lit'] } },
  { name: '成簇+萤火+夜光', derived: { states: ['grown', 'fireflies', 'lit'] } },
];

export default { id: 'shroom', create };
