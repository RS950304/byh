// 铃兰：像「一个挂着三颗水滴的问号」。美术圣经 6 节 bell、6.12 三层叠加、7 节 N3/N4/N5/N6。
// 三层叠加各占各的位置：形态 = 叶片数、茎数、铃数；表面 = 叶面上半截的雪片 + 茎顶雪团（霜），或身外一圈灯屑（萤火）；
// 亮灯 = 铃本身（铃身自发光、铃口一点亮芯）。霜让铃变冰蓝，但亮灯时铃仍是金色（冰蓝让位）。
// 正面 = 本地 +z（茎向 +z 弯下，铃垂在 +z 一侧）。
import * as THREE from 'three';
import {
  C, T3, prep, toneBy, merge, PointBatch, Tween, Morph, squashY, flashK, setRig, plantLayers,
  drawFireflies, drawPowder, drawDrops, createToonInst, mulberry32, smooth,
} from './_util-a.js';
import { createToonMaterial } from '../materials.js';

const COL = {
  leafA: T3('#5FB068', '#4A9C60', '#2C6E5A'),
  leafB: T3('#4C9F62', '#3B8A5A', '#256253'),
  edgeA: T3('#CBE796', '#A9D27A', '#4E9A78'),
  edgeB: T3('#B4DC86', '#8FC46E', '#42906F'),
  leafFrost: T3('#5FA890', '#4F9C84', '#245A5A'),
  stem: T3('#A3CC66', '#7FB252', '#3E7A48'),
  snow: T3('#FFF0D2', '#E4EDFB', '#8FA8E0'),
  bell: T3('#FFFFFF', '#FFF8E8', '#C9D8F0'),
  bellIn: T3('#F4ECD8', '#DCCDB0', '#93A6CC'),
  ice: T3('#C8E8F6', '#A8D8EF', '#5B97C6'),
  iceIn: T3('#D6EEF8', '#86BCD9', '#4A7FB0'),
  stamen: T3('#FFE08A', '#F5C24B', '#B9802F'),
  litBody: C('#FFE08A'), litIn: C('#FFF2C4'), litStamen: C('#F5C24B'),
  gold: C('#FFE08A'), goldCore: C('#FFF2C4'), fire: C('#F08A3C'), flake: C('#E4EDFB'), drop: C('#8FD9C9'),
};

// —— 形态表：叶片 [偏航, 外倾, 高, 宽, 颜色]、茎（控制点）、每根茎上挂铃的位置（曲线参数 u） ——
const FORMS = {
  base: {
    // [偏航, 侧倾(正 = 向 -x 倒), 高, 宽, 颜色]
    leaves: [[0.25, 0.34, 0.55, 0.20, 'A'], [-0.3, -0.42, 0.47, 0.20, 'B']],
    stems: [{ pts: [[0, 0, -0.03], [0.0, 0.32, -0.04], [0.0, 0.58, 0.0], [0.0, 0.70, 0.11], [0.0, 0.67, 0.21], [0.0, 0.58, 0.27]], bells: [0.6, 0.78, 0.96] }],
    H: 0.72, r: 0.2,
  },
  grown: {
    leaves: [[0.3, 0.36, 0.62, 0.26, 'A'], [-0.35, -0.44, 0.56, 0.26, 'B'], [Math.PI + 0.2, 0.12, 0.5, 0.24, 'A']],
    stems: [
      { pts: [[0.02, 0, -0.03], [0.03, 0.4, -0.05], [0.03, 0.75, 0.0], [0.03, 0.90, 0.12], [0.03, 0.86, 0.24], [0.03, 0.75, 0.30]], bells: [0.52, 0.66, 0.81, 0.96] },
      { pts: [[-0.03, 0, 0.0], [-0.06, 0.28, 0.02], [-0.12, 0.5, 0.05], [-0.2, 0.58, 0.12], [-0.26, 0.54, 0.19], [-0.29, 0.46, 0.21]], bells: [0.62, 0.8, 0.97] },
    ],
    H: 0.9, r: 0.26,
  },
};

/** 一片叶：沿长度 6 段，横截面 3 点（中肋向前拱起），叶尖收成尖 */
function leafGeo(h, w, frostCap) {
  const S = 6;
  const rows = [];
  for (let k = 0; k <= S; k++) {
    const s = k / S;
    // 披针形：最宽处在 40% 高，叶尖收尖，叶基包住茎
    const width = w * 0.5 * Math.sin(Math.PI * Math.pow(s, 0.75)) + (s < 0.2 ? 0.012 * (1 - s / 0.2) : 0);
    const bend = -0.18 * h * s * s;           // 叶尖向后微仰
    const y = h * s;
    const fold = width * 0.45;                // 中肋向前拱，横截面是浅 V
    rows.push([[-width, y, bend - fold * 0.3], [0, y, bend + fold * 0.7], [width, y, bend - fold * 0.3]]);
  }
  const pos = [], rib = [];
  const k0 = frostCap ? Math.floor(S * 0.45) : 0;
  const off = frostCap ? 0.02 : 0;
  for (let k = k0; k < S; k++) {
    for (let j = 0; j < 2; j++) {
      const a = rows[k][j], b = rows[k][j + 1], c = rows[k + 1][j], d = rows[k + 1][j + 1];
      pos.push(...a, ...c, ...b, ...b, ...c, ...d);
      const ra = j === 1, rb = j === 0;
      rib.push(ra, ra, rb, rb, ra, rb);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.userData.rib = rib;
  if (frostCap) {
    // 雪片沿叶的内侧面（朝上的一面）外推 0.02
    g.translate(0, off * 0.3, off);
  }
  return g;
}

/** 一朵小铃：倒扣的半球加外翻的边，6 瓣，直径 0.11。原点在铃顶（挂点） */
function bellGeo(kind) {
  // kind: { stamen, frost, lit }
  const prof = [[0.004, -0.004], [0.04, -0.018], [0.05, -0.05], [0.066, -0.074], [0.03, -0.062]];
  const lathe = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 6);
  const g = prep(lathe, { smoothNormals: true });
  const outer = kind.lit ? null : kind.frost ? COL.ice : COL.bell;
  const inner = kind.lit ? null : kind.frost ? COL.iceIn : COL.bellIn;
  toneBy(g, () => outer || COL.bell);
  // 内壁：顶点按半径判断（在外缘以内、高于口沿的是内壁）
  const p = g.attributes.position, col = g.attributes.color, cl = g.attributes.colorL, cd = g.attributes.colorD;
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i)), y = p.getY(i);
    const inside = r < 0.045 && y < -0.04;
    if (kind.lit) {
      const c = inside ? COL.litIn : COL.litBody;
      col.setXYZ(i, c.r, c.g, c.b); cl.setXYZ(i, c.r, c.g, c.b); cd.setXYZ(i, c.r, c.g, c.b);
    } else if (inside) {
      col.setXYZ(i, inner[1].r, inner[1].g, inner[1].b); cl.setXYZ(i, inner[0].r, inner[0].g, inner[0].b); cd.setXYZ(i, inner[2].r, inner[2].g, inner[2].b);
    }
  }
  const parts = [g];
  if (kind.stamen) {
    const s = prep(new THREE.OctahedronGeometry(0.016, 0)).translate(0, -0.066, 0);
    if (kind.lit) toneBy(s, () => [COL.litStamen, COL.litStamen, COL.litStamen]);
    else toneBy(s, () => COL.stamen);
    parts.push(s);
  }
  return merge(parts);
}

const BELL_S = 1.32;   // 花比美术圣经大一圈：盘上缩到二十几像素时，三粒白点是铃兰唯一的识别
const STEM_YAW = 0;   // 茎弯向正面（盘外）；灯下时镜头从正面偏 60 度看，弯钩正好侧着入画

function buildBody(formKey, frost) {
  const f = FORMS[formKey];
  const parts = [];
  for (const [yaw, tilt, h, w, which] of f.leaves) {
    const tone = frost ? COL.leafFrost : which === 'A' ? COL.leafA : COL.leafB;
    const g0 = leafGeo(h, w, false), g = prep(g0, { smoothNormals: true });
    g.userData.rib = g0.userData.rib;
    // 顶点按「中肋 1、叶缘 0」分色：叶缘一道浅色，俯看时从暗草里勾出叶形
    const edge = frost ? tone : which === 'A' ? COL.edgeA : COL.edgeB;
    toneBy(g, (x, y, z, i) => (y < 0.06 ? [tone[1], tone[2], tone[2]] : g.userData.rib[i] ? tone : edge));
    g.rotateZ(tilt).rotateY(yaw);
    // 外倾：绕自身前向轴
    parts.push(g);
    if (frost) {
      const s = prep(leafGeo(h, w * 1.02, true), { smoothNormals: true });
      toneBy(s, () => COL.snow);
      s.rotateZ(tilt).rotateY(yaw);
      parts.push(s);
    }
  }
  const bellPts = [];
  for (const st of f.stems) {
    // 茎朝正面偏右 40 度弯下：正对镜头时也看得出「问号」的弯钩
    const curve = new THREE.CatmullRomCurve3(st.pts.map((p) => new THREE.Vector3(...p).applyAxisAngle(new THREE.Vector3(0, 1, 0), STEM_YAW)));
    const tube = prep(new THREE.TubeGeometry(curve, 9, 0.021, 4, false), { smoothNormals: true });
    toneBy(tube, () => COL.stem);
    parts.push(tube);
    for (const u of st.bells) {
      const p = curve.getPointAt(u);
      const tg = curve.getTangentAt(u);
      bellPts.push({ p, tg });
    }
    if (frost) {
      // 茎最高处顶一小团雪
      let best = curve.getPointAt(0.6);
      for (let k = 0; k <= 20; k++) { const q = curve.getPointAt(k / 20); if (q.y > best.y) best = q; }
      const tuft = prep(new THREE.IcosahedronGeometry(0.042, 0)).scale(1.1, 0.75, 1.1).translate(best.x, best.y + 0.022, best.z);
      parts.push(toneBy(tuft, () => COL.snow));
    }
  }
  return { geo: merge(parts), bellPts, f };
}

function create(ctx) {
  const seed = ctx.seed | 0;
  const low = ctx.quality === 'low';
  const group = new THREE.Group(); group.name = 'bell';
  group.scale.setScalar(ctx.scale || 1);
  const rig = new THREE.Group(); group.add(rig);
  const bodyMat = createToonMaterial({ side: THREE.DoubleSide, floor: 0.18, night: 0.3 });
  const body = new THREE.Mesh(new THREE.BufferGeometry(), bodyMat);
  rig.add(body);
  const toonBell = createToonInst({ floor: 0.3, night: 0.2 });
  const litBell = new THREE.MeshBasicMaterial({ vertexColors: true });
  const MAXB = 7;
  const bells = new THREE.InstancedMesh(bellGeo({}), toonBell, MAXB);
  bells.frustumCulled = false;
  for (let i = 0; i < MAXB; i++) bells.setColorAt(i, new THREE.Color(1, 1, 1));
  rig.add(bells);
  const pts = new PointBatch(low ? 64 : 76);
  rig.add(pts.points);

  const footprint = { r: 0.2, h: 0.72 };
  const bodyCache = new Map(), bellCache = new Map();
  let cur = null;
  const ph = (seed % 89) * 0.41;
  const rot = (mulberry32(seed)() - 0.5) * 0.5;   // 每株略转一点，但正面仍大致朝 +z
  rig.rotation.y = rot;

  const cfg = { form: 'base', frost: false };
  const keyOf = (c) => `${c.form}|${c.frost ? 1 : 0}`;
  const morph = new Morph(keyOf(cfg));
  const lit = new Tween(0.3), fire = new Tween(0.8);
  let trigT = null, trigPending = false, trigS = 1;
  let shownKey = null;

  function bellGeoFor(stamen, frost, litOn) {
    const k = `${stamen ? 1 : 0}${frost ? 1 : 0}${litOn ? 1 : 0}`;
    if (!bellCache.has(k)) bellCache.set(k, bellGeo({ stamen, frost, lit: litOn }));
    return bellCache.get(k);
  }
  function show(key) {
    if (key === shownKey) return;
    shownKey = key;
    if (!bodyCache.has(key)) { const [form, fr] = key.split('|'); bodyCache.set(key, buildBody(form, fr === '1')); }
    cur = bodyCache.get(key);
    body.geometry = cur.geo;
    bells.count = cur.bellPts.length;
    footprint.r = cur.f.r; footprint.h = cur.f.H;
  }
  show(morph.shown);

  function setState(derived, opts = {}) {
    const L = plantLayers(derived);
    const anim = !!opts.animate, delay = opts.delay || 0;
    cfg.form = L.grown ? 'grown' : 'base';
    cfg.frost = L.frost;
    morph.set(keyOf(cfg), anim, delay, morph.target.split('|')[0] === cfg.form ? 'press' : 'form');
    lit.set(L.lit, anim, delay, (L.grown ? 7 : 3) * 0.06 + 0.12);
    fire.set(L.fire, anim, delay);
    if (!anim) show(morph.shown);
  }

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3();
  const ic = new THREE.Color();
  const mouth = [];

  function update(dt, t) {
    if (morph.tick(t)) show(morph.shown);
    lit.tick(t); fire.tick(t);
    if (trigPending) { trigPending = false; trigT = t; }
    const ta = trigT === null ? -1 : t - trigT;
    const env = morph.env(t);
    const sq = squashY(ta, 0.18 * trigS);
    // 灯扫到：茎向后甩 20 度再回（整株向后剪切）
    const flick = ta >= 0 && ta < 0.7 ? -Math.sin(Math.min(1, ta / 0.12) * Math.PI * 0.5) * Math.exp(-Math.max(0, ta - 0.12) * 7) * Math.cos(Math.max(0, ta - 0.12) * 14) * Math.tan(0.35) * trigS : 0;
    const sway = Math.sin(t * 1.7 + ph) * 0.012;
    setRig(rig, env / Math.sqrt(sq), env * sq, sway, flick);
    bodyMat.uniforms.uFlash.value = flashK(ta) * trigS;

    // —— 铃 ——
    const lk = lit.k(t);
    const litMode = lk > 0.001;
    const frostBell = cfg.frost && !litMode;
    bells.geometry = bellGeoFor(cfg.form === 'grown' && morph.shown.startsWith('grown'), frostBell, litMode);
    bells.material = litMode ? litBell : toonBell;
    toonBell.uniforms.uFlash.value = flashK(ta) * trigS;
    const n = cur.bellPts.length, bs = n > 3 ? 1.12 : BELL_S;       // 开满时七朵已经够密，只大一点点
    one.set(bs, bs, bs);
    mouth.length = 0;
    for (let i = 0; i < n; i++) {
      const { p, tg } = cur.bellPts[i];
      // 待机：各自 ±6 度，周期 2 秒，依次错开三分之一
      let sw = Math.sin((t / 2) * Math.PI * 2 + ph + (i * Math.PI * 2) / 3) * 0.105;
      const tb = ta - i * 0.05;
      if (tb >= 0 && tb < 1.0) sw += Math.sin(tb * 16) * Math.exp(-tb * 4.5) * 0.45 * trigS;
      e.set(0, 0, sw); q.setFromEuler(e);
      // 绕茎的切线方向摆（左右摆）
      const ax = v.set(tg.z, 0, -tg.x);
      if (ax.lengthSq() > 1e-4) { ax.normalize(); q.setFromAxisAngle(ax, sw); }
      m4.compose(p, q, one);
      bells.setMatrixAt(i, m4);
      // 铃口位置（亮灯与掉光点用）
      const mo = new THREE.Vector3(0, -0.07 * bs, 0).applyQuaternion(q).add(p);
      mouth.push(mo);
      // 亮灯：从茎根到茎尖一朵朵拧亮
      const th = lit.on ? (i + 0.5) / n : 1 - (i + 0.5) / n;
      const on = litMode ? smooth(th - 0.6 / n, th + 0.4 / n, lk) : 1;
      const breathe = 0.93 + 0.07 * Math.sin(t * 2.3 + i * 1.9);
      const k = litMode ? (0.45 + 0.55 * on) * breathe * (1 + 0.5 * flashK(ta)) : 1;
      bells.setColorAt(i, ic.setRGB(k, k, k));
      mouth[i].on = on;
    }
    bells.instanceMatrix.needsUpdate = true;
    if (bells.instanceColor) bells.instanceColor.needsUpdate = true;

    // —— 光点 ——
    pts.begin();
    if (litMode) {
      const fl = 1 + 0.5 * flashK(ta);
      let cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < n; i++) {
        const m = mouth[i];
        pts.add(m.x, m.y + 0.01, m.z, COL.goldCore, 0.2, 0.17, 0.7 * fl * m.on, m.on);
        cx += m.x / n; cy += m.y / n; cz += m.z / n;
      }
      pts.add(cx, cy, cz, COL.gold, 0.55, 0, 0.18 * lk * fl, 1);        // 整丛合用一张 0.5u 光晕
    }
    const fk = fire.k(t);
    if (fk > 0) {
      drawFireflies(pts, 3, 0.36, 0.22, 0.72, t, seed, fk, flashK(ta));
    }
    // 灯扫到：每朵铃口掉出一粒金色光点
    if (ta >= 0 && ta < 1.0) {
      for (let i = 0; i < n; i++) {
        const tb = ta - 0.05 * i - 0.08;
        if (tb < 0) continue;
        const m = mouth[i];
        const y = m.y - tb * tb * 2.2;
        if (y > 0.02) pts.add(m.x, y, m.z, COL.gold, 0.12, 0.25, 0.8, 1 - tb / 0.9);
      }
    }
    // 霜：偶尔掉一粒雪屑
    if (cfg.frost && !low) {
      const P = 4.3, k = ((t + ph) % P) / P;
      if (k < 0.3) {
        const m = mouth[Math.floor((t + ph) / P) % n] || mouth[0];
        pts.add(m.x + 0.05, m.y + 0.1 - (k / 0.3) * (m.y + 0.1), m.z, COL.flake, 0.05, 0.6, 0, 1 - k / 0.3);
      }
    }
    // 换形粒子：开满时 6 粒水珠向上弹；挂霜时扑一蓬雪粉
    const ma = morph.age(t);
    if (morph.kind === 'press') { if (cfg.frost) drawPowder(pts, ma, cur.f.r, cur.f.H, seed, low ? 6 : 9); }
    else drawDrops(pts, ma - 0.25, seed, 6);
    pts.end();
  }

  return {
    group, footprint,
    setState,
    trigger(strength = 1) { trigPending = true; trigS = strength; },
    update,
    dispose() {
      for (const v2 of bodyCache.values()) v2.geo.dispose();
      for (const g of bellCache.values()) g.dispose();
      bodyMat.dispose(); toonBell.dispose(); litBell.dispose(); pts.dispose();
    },
  };
}

export const states = [
  { name: '基础', derived: {} },
  { name: '开满', derived: { states: ['grown'] } },
  { name: '挂霜', derived: { states: ['frosted'] } },
  { name: '萤火', derived: { states: ['fireflies'] } },
  { name: '亮灯', derived: { states: ['lit'] } },
  { name: '开满+挂霜+亮灯', derived: { states: ['grown', 'frosted', 'lit'] } },
  { name: '开满+萤火+亮灯', derived: { states: ['grown', 'fireflies', 'lit'] } },
];

export default { id: 'bell', create };
