// 苔石：像「一个戴绿帽的矮馒头」。美术圣经 6 节 stone、6.11 暖的画法、7 节 N7。
// 唯一「不会动的硬东西」：待机只有苔上一根草芽在摆；灯扫到只硬震两下、小石跳起。
// 暖石（N7）：形状不变，三道裂缝透橙光（缝心 #FFB866 → 缝边 #C4502A），亮面向暖偏、苔偏黄，顶上一丝热气。
// 暖不是光：缝光没有光晕、不照亮地面。
// 泉眼（N11 石头这一半：拱起小檐 + 瀑布）不在本轮范围，未做。
import * as THREE from 'three';
import {
  C, T3, toneFaces, toneBy, merge, PointBatch, Tween, flashK, setRig, mulberry32, smooth,
} from './_util-a.js';
import { createToonMaterial } from '../materials.js';

const COL = {
  stone: T3('#E3D5C3', '#9E9690', '#4A5778'),
  stoneWarm: T3('#F2C8A0', '#B09080', '#58506A'),
  moss: T3('#A9D46A', '#8FBF5A', '#4E8A4A'),
  mossWarm: T3('#CFCB6E', '#B5B85A', '#6E7A40'),
  sprout: T3('#C6DE6E', '#8FBF5A', '#4E8A4A'),
  crackCore: C('#FFB866'), crackEdge: C('#C4502A'), spark: C('#F08A3C'),
  dust: C('#E3D5C3'), steam: C('#FFF4E6'), steamEdge: C('#6F86C4'),
};

/** 压扁并随机捏过的低面球（20 面体细分一次），保留切面 */
function stoneGeo(rnd, rx, ry, rz, yOff) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  // 先合并重复顶点再抖动，保证不开裂
  const p = g.attributes.position;
  const key = (i) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
  const jit = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    if (!jit.has(k)) jit.set(k, 0.86 + rnd() * 0.26);
  }
  for (let i = 0; i < p.count; i++) {
    const j = jit.get(key(i));
    let x = p.getX(i) * j, y = p.getY(i) * j, z = p.getZ(i) * j;
    // 底面压平一些，顶面略收：馒头形
    if (y < -0.2) y = -0.2 + (y + 0.2) * 0.35;
    p.setXYZ(i, x * rx, y * ry + yOff, z * rz);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;   // 已是非索引（Polyhedron 生成的就是三角面汤）
}

function buildStone(seed, warm) {
  const rnd = mulberry32(seed * 13 + 5);
  const rx = 0.26, ry = 0.21, rz = 0.23;
  const big = stoneGeo(rnd, rx, ry, rz, 0.075);
  // 找最高点，苔覆盖顶部 35%（下缘是不规则波浪）
  let top = -1, bot = 1;
  const p = big.attributes.position;
  for (let i = 0; i < p.count; i++) { top = Math.max(top, p.getY(i)); bot = Math.min(bot, p.getY(i)); }
  const H = top - Math.max(0, bot);
  const mossLine = top - H * 0.36;
  const ph = rnd() * 6.283;
  const st = warm ? COL.stoneWarm : COL.stone, ms = warm ? COL.mossWarm : COL.moss;
  toneFaces(big, (cx, cy, cz, nx, ny) => {
    const az = Math.atan2(cx, cz);
    const wave = 0.03 * Math.sin(az * 3 + ph) + 0.02 * Math.sin(az * 5 + ph * 2);
    return cy > mossLine + wave && ny > 0.15 ? ms : st;
  });
  return { geo: big, top, H, mossTop: new THREE.Vector3(0, top, 0) };
}

/** 一颗小石 + 一根草芽（会动的小部件，CPU 改顶点） */
function smallParts(rnd, top) {
  const pebble = stoneGeo(rnd, 0.085, 0.07, 0.075, 0.04);
  toneFaces(pebble, () => COL.stone);
  const px = 0.25, pz = 0.13;
  pebble.translate(px, 0, pz);
  // 草芽：两片细叶
  const pos = [];
  const blades = [[-0.012, 0.075, 0.25], [0.012, 0.06, -0.35]];
  for (const [ox, h, lean] of blades) {
    const w = 0.012;
    pos.push(ox - w, 0, 0, ox + w, 0, 0, ox + Math.sin(lean) * h, h, 0.004);
  }
  const sp = new THREE.BufferGeometry();
  sp.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  sp.computeVertexNormals();
  toneBy(sp, () => COL.sprout);
  sp.translate(0.03, top - 0.015, -0.02);
  const nPeb = pebble.attributes.position.count;
  const g = merge([pebble, sp]);
  const rest = g.attributes.position.array.slice();
  return { geo: g, rest, nPeb, sproutBase: new THREE.Vector3(0.03, top - 0.015, -0.02) };
}

/** 三道裂缝：从底部向顶部分叉的折线，投到石面上，返回采样点（带「从近热源一侧起」的进度坐标） */
function buildCracks(mesh, seed, mossLine) {
  const rnd = mulberry32(seed * 7 + 3);
  const ray = new THREE.Raycaster();
  const dir = new THREE.Vector3(), o = new THREE.Vector3(), ctr = new THREE.Vector3(0, 0.12, 0);
  const surf = (az, el) => {
    dir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
    o.copy(dir).multiplyScalar(2).add(ctr);
    ray.set(o, dir.clone().negate());
    const hit = ray.intersectObject(mesh, false)[0];
    if (!hit) return null;
    const n = hit.face.normal.clone();
    return { p: hit.point.clone().addScaledVector(n, 0.012), n };
  };
  const out = [];
  const lines = [];
  const az0 = rnd() * 6.283;
  for (let c = 0; c < 3; c++) {
    let az = az0 + (c * 2.1) + (rnd() - 0.5) * 0.4, el = -0.55;
    const pts = [[az, el]];
    for (let s = 0; s < 7; s++) { az += (s % 2 ? 1 : -1) * (0.12 + rnd() * 0.16); el += 0.13 + rnd() * 0.04; pts.push([az, el]); }
    lines.push(pts);
    // 分叉
    const b = pts[3 + Math.floor(rnd() * 2)];
    let baz = b[0], bel = b[1];
    const br = [[baz, bel]];
    for (let s = 0; s < 3; s++) { baz += (c % 2 ? 1 : -1) * (0.18 + rnd() * 0.1); bel += 0.12; br.push([baz, bel]); }
    lines.push(br);
  }
  for (const L of lines) {
    for (let i = 0; i < L.length - 1; i++) {
      const steps = 7;
      for (let s = 0; s < steps; s++) {
        const u = s / steps;
        const az = L[i][0] + (L[i + 1][0] - L[i][0]) * u, el = L[i][1] + (L[i + 1][1] - L[i][1]) * u;
        const h = surf(az, el);
        if (!h || h.p.y > mossLine + 0.03 || h.p.y < 0.015) continue;
        // 进度：按方位从热源一侧（az0 − 1）到另一侧
        const prog = ((((az - az0 + 1) % 6.283) + 6.283) % 6.283) / 6.283;
        out.push({ p: h.p, prog, w: 1 - (i + u) / L.length });
      }
    }
  }
  return out;
}

function create(ctx) {
  const seed = ctx.seed | 0;
  const low = ctx.quality === 'low';
  const group = new THREE.Group(); group.name = 'stone';
  group.scale.setScalar(ctx.scale || 1);
  const rig = new THREE.Group(); group.add(rig);
  rig.rotation.y = mulberry32(seed + 2)() * 6.283;

  const base = buildStone(seed, false);
  const warmG = buildStone(seed, true);
  const mat = createToonMaterial({});
  const body = new THREE.Mesh(base.geo, mat);
  rig.add(body);
  const sm = smallParts(mulberry32(seed + 4), base.top);
  const smMat = createToonMaterial({ side: THREE.DoubleSide, floor: 0.3, night: 0 });
  const small = new THREE.Mesh(sm.geo, smMat);
  rig.add(small);
  const pts = new PointBatch(low ? 300 : 420);
  rig.add(pts.points);
  body.updateMatrixWorld(true);
  const cracks = buildCracks(new THREE.Mesh(base.geo, mat), seed, base.top - base.H * 0.36);

  const footprint = { r: 0.27, h: Math.min(0.32, base.top) };
  const warm = new Tween(0.35);
  let trigT = null, trigPending = false, trigS = 1;
  const ph = (seed % 71) * 0.53;
  let shownWarm = false;

  function setState(derived, opts = {}) {
    const s = (derived && derived.states) || [];
    warm.set(s.includes('warmStone'), !!opts.animate, opts.delay || 0, 0.35);
    if (!opts.animate) { shownWarm = warm.on; body.geometry = shownWarm ? warmG.geo : base.geo; }
  }

  const arr = sm.geo.attributes.position.array;
  function update(dt, t) {
    warm.tick(t);
    const wk = warm.k(t);
    const wantWarm = wk > 0.5;
    if (wantWarm !== shownWarm) { shownWarm = wantWarm; body.geometry = shownWarm ? warmG.geo : base.geo; }
    if (trigPending) { trigPending = false; trigT = t; }
    const ta = trigT === null ? -1 : t - trigT;
    // 灯扫到：不拉长，只硬震两下（上下 0.04，共 150 毫秒）
    const dy = ta >= 0 && ta < 0.15 ? Math.abs(Math.sin((ta / 0.075) * Math.PI)) * 0.04 * trigS : 0;
    setRig(rig, 1, 1, 0, 0, 0, dy, 0);
    const fk = flashK(ta) * trigS;
    mat.uniforms.uFlash.value = fk * 0.8; smMat.uniforms.uFlash.value = fk * 0.8;

    // 小石跳起 0.1、草芽摆
    const jump = ta >= 0.02 && ta < 0.3 ? Math.sin(((ta - 0.02) / 0.28) * Math.PI) * 0.1 * trigS : 0;
    const sw = Math.sin(t * 2.6 + ph) * 0.25 + Math.sin(t * 4.1 + ph * 2) * 0.08;
    const sb = sm.sproutBase;
    const cs = Math.cos(sw), sn = Math.sin(sw);
    for (let i = 0; i < arr.length / 3; i++) {
      let x = sm.rest[i * 3], y = sm.rest[i * 3 + 1], z = sm.rest[i * 3 + 2];
      if (i < sm.nPeb) { y += jump; }
      else {
        const lx = x - sb.x, ly = y - sb.y;
        x = sb.x + lx * cs - ly * sn * 0.6; y = sb.y + lx * sn * 0.6 + ly * cs;
      }
      arr[i * 3] = x; arr[i * 3 + 1] = y; arr[i * 3 + 2] = z;
    }
    sm.geo.attributes.position.needsUpdate = true;

    // —— 点：缝光、热气、尘粒、火星 ——
    pts.begin();
    if (wk > 0) {
      // 橙光沿裂缝从近热源一侧爬到另一侧；待机缝光慢慢明暗（周期 2.6 秒，幅度 20%）
      const breath = 0.9 + 0.1 * Math.sin((t / 2.6) * Math.PI * 2 + ph);
      const fl = 1 + 0.6 * flashK(ta);
      for (const c of cracks) {
        const on = warm.on ? smooth(c.prog * 0.8, c.prog * 0.8 + 0.2, wk) : wk;
        if (on <= 0) continue;
        const b = on * breath * fl * (0.75 + 0.25 * c.w);
        pts.add(c.p.x, c.p.y, c.p.z, COL.crackEdge, 0.038, 1.0, 0, Math.min(1, b));
      }
      for (const c of cracks) {
        const on = warm.on ? smooth(c.prog * 0.8, c.prog * 0.8 + 0.2, wk) : wk;
        if (on <= 0) continue;
        pts.add(c.p.x, c.p.y + 0.001, c.p.z, COL.crackCore, 0.02 + 0.008 * c.w, 1.0, 0, Math.min(1, on * breath * fl));
      }
      // 顶上一丝热气：一串小云团，奶油芯、夜蓝边（雪地上只有白是看不见的）。刚烤热的第一口最大
      const sk = smooth(0.6, 1, wk);
      if (sk > 0) {
        const list = [];
        for (let i = 0; i < 5; i++) {
          const u = (t * 0.45 + i / 5 + ph) % 1;
          list.push([Math.sin(t * 1.7 + u * 4 + ph) * 0.05 * u, base.top + 0.03 + u * 0.45, 0.07 + 0.07 * u, 0.85 * Math.min(1, u * 5) * Math.min(1, (1 - u) * 2.5) * sk]);
        }
        const fa = warm.on && warm.t0 > -1e8 ? t - warm.t0 - 0.2 : -1;
        if (fa >= 0 && fa < 0.9) for (let i = 0; i < 5; i++) {
          const u = fa / 0.9;
          list.push([Math.sin(i * 2.3) * 0.12 * (0.4 + u), base.top + 0.05 + u * (0.32 + 0.1 * i), (0.12 + 0.13 * u) * (1 - 0.12 * (i % 3)), Math.min(1, (1 - u) * 3)]);
        }
        for (const [x, y, r, a] of list) pts.add(x + 0.012, y - 0.016, 0, COL.steamEdge, r * 1.2, 0.96, 0, a * 0.55, -1);
        for (const [x, y, r, a] of list) pts.add(x, y, 0, COL.steam, r, 0.96, 0, a * 0.9, -1);
      }
    }
    if (ta >= 0 && ta < 0.8) {
      const rnd = mulberry32(seed + 17);
      // 尘粒 6 粒（低档 3 粒）
      const nd = low ? 3 : 6;
      for (let i = 0; i < nd; i++) {
        const a = rnd() * 6.283, sp = 0.35 + rnd() * 0.25, vy = 0.6 + rnd() * 0.4;
        const r = 0.24 + sp * ta, y = 0.02 + vy * ta - 3 * ta * ta;
        if (y > 0) pts.add(Math.sin(a) * r, y, Math.cos(a) * r, COL.dust, 0.06, 0.9, 0, 1 - ta / 0.8);
      }
      // 暖石：震出 4 粒火星似的橙色小点
      if (warm.on) {
        for (let i = 0; i < 4; i++) {
          const a = rnd() * 6.283, vy = 0.9 + rnd() * 0.5;
          const y = base.top * 0.7 + vy * ta - 2.2 * ta * ta;
          if (y > 0) pts.add(Math.sin(a) * (0.12 + ta * 0.3), y, Math.cos(a) * (0.12 + ta * 0.3), COL.spark, 0.06, 1, 0, 1 - ta / 0.8);
        }
      }
    }
    pts.end();
  }

  return {
    group, footprint,
    setState,
    trigger(strength = 1) { trigPending = true; trigS = strength; },
    update,
    dispose() { base.geo.dispose(); warmG.geo.dispose(); sm.geo.dispose(); mat.dispose(); smMat.dispose(); pts.dispose(); },
  };
}

export const states = [
  { name: '基础', derived: {} },
  { name: '暖石', derived: { states: ['warmStone'], attrs: ['stone', 'warm'] } },
  { name: '基础（另一颗）', derived: {} },
  { name: '暖石（另一颗）', derived: { states: ['warmStone'], attrs: ['stone', 'warm'] } },
];

export default { id: 'stone', create };
