// 占位道具：道具建模同事的文件还没到时，用一个「不同颜色、不同形状」的简单几何体顶上，实现与真道具完全相同的接口
// （docs/props-api.md：group / footprint / setState / trigger / update / dispose）。真道具一到，createProp 就不再返回 null，自动换上。
//
// 每样东西最多 3 个绘制调用：本体（按形态换几何体）+ 状态叠加层（按状态重建一个合并网格）+ 会转的小件（风车叶、萤火）。
// 光晕贴片单独算（灯、星、点亮、映光）。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createToonMaterial, toneGeo, createGlowSprite } from '../world/materials.js';
import { PAL } from '../world/shared.js';

const C = (h) => new THREE.Color(h);
const T = {
  leaf: [C('#8FCB63'), C('#3F8C4A'), C('#1E4D3A')],
  pine: [C('#4E9A62'), C('#25624A'), C('#0F3A34')],
  bark: [C('#B07A4E'), C('#6E4430'), C('#3A2420')],
  cream: [C('#FBF3E0'), C('#EBDDBF'), C('#B9A27A')],
  kraft: [C('#E0B884'), C('#B98A55'), C('#6E4A30')],
  water: PAL.water || [C('#8FD9C9'), C('#3C9A96'), C('#1D5A6C')],
  ice: [C('#F0FAFF'), C('#A8D8EF'), C('#5B97C6')],
  ember: [C('#FFB866'), C('#F08A3C'), C('#C4502A')],
  moss: [C('#A8D46A'), C('#8FBF5A'), C('#4E8A4A')],
  clay: [C('#E59A6E'), C('#C0643E'), C('#7A3426')],
  ginger: [C('#D9935A'), C('#A8622F'), C('#5E3418')],
  white: [C('#FFFFFF'), C('#E4EDFB'), C('#8FA8E0')],
};

// —— 几何小工具 ——
function part(geo, tones, { x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0 } = {}) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (g.attributes.uv1) g.deleteAttribute('uv1');
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
  g.applyMatrix4(m);
  return toneGeo(g, tones);
}
const merge = (parts) => (parts.length ? mergeGeometries(parts) : null);
const sphere = (r, w = 10, h = 7) => new THREE.SphereGeometry(r, w, h);
const cone = (r, h, s = 8) => new THREE.ConeGeometry(r, h, s).translate(0, h / 2, 0);
const cyl = (r1, r2, h, s = 8) => new THREE.CylinderGeometry(r1, r2, h, s).translate(0, h / 2, 0);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
function starGeo(rOut, rIn, depth) {
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? rIn : rOut;
    if (i === 0) sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); else sh.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

// —— 每种形态的本体（高度 h 给 footprint 和霜帽位置用） ——
const BODY = {
  bell: () => ({ h: 0.62, r: 0.22, geo: merge([
    part(cyl(0.025, 0.03, 0.5), T.leaf),
    part(cone(0.1, 0.42, 6), T.leaf, { x: -0.09, sz: 0.4, rz: 0.35 }),
    part(cone(0.1, 0.38, 6), T.leaf, { x: 0.09, sz: 0.4, rz: -0.35 }),
    part(sphere(0.06), T.cream, { x: 0.1, y: 0.42 }),
    part(sphere(0.055), T.cream, { x: 0.16, y: 0.34 }),
    part(sphere(0.05), T.cream, { x: 0.05, y: 0.33 }),
  ]) }),
  pine: () => ({ h: 0.82, r: 0.26, geo: merge([
    part(cyl(0.05, 0.06, 0.16), T.bark),
    part(cone(0.26, 0.36, 8), T.pine, { y: 0.12 }),
    part(cone(0.2, 0.3, 8), T.pine, { y: 0.32 }),
    part(cone(0.13, 0.26, 8), T.pine, { y: 0.52 }),
  ]) }),
  shroom: () => ({ h: 0.36, r: 0.24, geo: merge([
    part(cyl(0.05, 0.06, 0.22), T.cream, { x: -0.06 }),
    part(sphere(0.16, 12, 6).scale(1, 0.7, 1), PAL.red, { x: -0.06, y: 0.22 }),
    part(cyl(0.035, 0.045, 0.14), T.cream, { x: 0.12, z: 0.05 }),
    part(sphere(0.1, 10, 6).scale(1, 0.7, 1), PAL.red, { x: 0.12, y: 0.14, z: 0.05 }),
  ]) }),
  stone: () => ({ h: 0.22, r: 0.26, geo: merge([
    part(sphere(0.25, 12, 8), PAL.stone, { y: 0.06, sy: 0.6 }),
    part(sphere(0.16, 10, 6), T.moss, { y: 0.16, sy: 0.3, x: -0.03 }),
  ]) }),
  lamp: () => ({ h: 0.6, r: 0.14, geo: merge([
    part(cyl(0.02, 0.025, 0.3), PAL.brass),
    part(box(0.17, 0.2, 0.17), PAL.brass, { y: 0.28 }),
    part(box(0.13, 0.16, 0.18), T.cream, { y: 0.3 }),
    part(cone(0.13, 0.12, 4), PAL.brass, { y: 0.48, ry: Math.PI / 4 }),
  ]) }),
  snow: () => ({ h: 0.3, r: 0.26, geo: merge([
    part(sphere(0.2, 12, 8), PAL.snow, { x: -0.06, sy: 0.75 }),
    part(sphere(0.15, 12, 8), PAL.snow, { x: 0.12, z: 0.04, sy: 0.85 }),
  ]) }),
  pond: () => ({ h: 0.04, r: 0.28, geo: merge([
    part(cyl(0.24, 0.26, 0.03, 20), T.water, { x: -0.04, sz: 0.8 }),
    part(cyl(0.16, 0.17, 0.035, 16), T.water, { x: 0.12, z: 0.02 }),
  ]) }),
  ice: () => ({ h: 0.05, r: 0.28, geo: merge([
    part(cyl(0.24, 0.26, 0.045, 20), T.ice, { x: -0.04, sz: 0.8 }),
    part(cyl(0.16, 0.17, 0.05, 16), T.ice, { x: 0.12, z: 0.02 }),
  ]) }),
  mill: () => ({ h: 0.7, r: 0.2, geo: merge([
    part(cyl(0.018, 0.022, 0.6), T.cream, { rz: 0.15 }),
  ]) }),
  star: () => ({ h: 0.86, r: 0.16, geo: merge([
    part(cyl(0.016, 0.02, 0.62), PAL.brass),
    part(starGeo(0.15, 0.065, 0.05), PAL.gold, { y: 0.72 }),
  ]) }),
  gift: () => ({ h: 0.34, r: 0.2, geo: merge([
    part(box(0.3, 0.26, 0.3), T.kraft),
    part(box(0.31, 0.262, 0.07), PAL.red),
    part(box(0.07, 0.263, 0.31), PAL.red),
    part(new THREE.TorusGeometry(0.05, 0.018, 5, 10), PAL.red, { x: -0.04, y: 0.3, ry: 0.5 }),
    part(new THREE.TorusGeometry(0.05, 0.018, 5, 10), PAL.red, { x: 0.04, y: 0.3, ry: -0.5 }),
  ]) }),
};

const LIVE = new Set(['bell', 'pine', 'shroom']);

// —— 状态叠加层：按当前派生状态拼一个合并网格 ——
function overlayGeo(kind, d, body) {
  const s = new Set(d.states);
  const h = body.h;
  const P = [];
  if (s.has('frosted')) {
    if (kind === 'pine') for (const [y, r] of [[0.3, 0.2], [0.5, 0.15], [0.7, 0.09]]) P.push(part(cone(r, 0.08, 8), PAL.snow, { y }));
    else P.push(part(sphere(0.13, 10, 6), PAL.snow, { y: h - 0.04, sy: 0.35 }));
  }
  if (s.has('lit')) {
    const pts = kind === 'pine' ? [[0.2, 0.2], [-0.16, 0.38], [0.12, 0.56], [-0.06, 0.2]] : kind === 'bell' ? [[0.1, 0.42], [0.16, 0.34], [0.05, 0.33]] : [[-0.12, 0.27], [0.0, 0.3], [0.14, 0.2]];
    for (const [x, y] of pts) P.push(part(sphere(kind === 'bell' ? 0.066 : 0.04, 8, 5), PAL.gold, { x, y, z: 0.12 }));
  }
  if (s.has('grown') && kind === 'shroom') P.push(part(sphere(0.03, 6, 4), T.water, { x: -0.06, y: 0.34 }), part(cyl(0.26, 0.26, 0.008, 16), T.water, { sz: 0.8 }));
  if (s.has('warmStone')) P.push(part(box(0.3, 0.02, 0.04), T.ember, { y: 0.12, z: 0.18 }), part(box(0.04, 0.02, 0.28), T.ember, { y: 0.14, x: 0.15 }));
  if (s.has('waterfall')) P.push(part(cyl(0.025, 0.025, 0.2), T.water, { x: 0.2, z: 0.05 }));
  if (s.has('spring')) P.push(part(new THREE.TorusGeometry(0.3, 0.018, 4, 20).rotateX(Math.PI / 2), T.white, { y: 0.03, sz: 0.85 }));
  if (s.has('reflection')) P.push(part(cyl(0.08, 0.08, 0.04, 10), PAL.gold, { x: -0.04 }));
  if (s.has('litIce')) P.push(part(box(0.44, 0.06, 0.05), PAL.gold, { x: -0.02 }));
  if (s.has('hotSpring')) for (const [x, z, r] of [[-0.1, 0, 0.14], [0.08, 0.05, 0.11], [0.0, -0.06, 0.09]]) P.push(part(sphere(r, 8, 6), T.cream, { x, z, y: 0.22 + r }));
  if (s.has('popped') && d.pop) {
    const y = 0.3;
    switch (d.pop) {
      case 'snowman': P.push(part(sphere(0.07), T.white, { y: y + 0.07 }), part(sphere(0.05), T.white, { y: y + 0.17 })); break;
      case 'confetti': for (const [x, z] of [[-0.08, 0], [0.06, 0.05], [0, -0.07], [0.08, -0.04]]) P.push(part(box(0.04, 0.04, 0.01), PAL.gold, { x, z, y: y + 0.08 + x, rz: x * 20 })); break;
      case 'sprout': P.push(part(cyl(0.012, 0.012, 0.12), T.leaf, { y }), part(sphere(0.05, 6, 4), T.leaf, { y: y + 0.13, sx: 1.6, sy: 0.5 })); break;
      case 'paperBoat': P.push(part(cone(0.08, 0.1, 3), T.cream, { y: y + 0.02, sz: 0.4 })); break;
      case 'gingerbread': P.push(part(sphere(0.05), T.ginger, { y: y + 0.16 }), part(box(0.1, 0.12, 0.03), T.ginger, { y })); break;
      case 'balloon': P.push(part(cyl(0.006, 0.006, 0.22), T.cream, { y }), part(sphere(0.08), PAL.mint, { y: y + 0.28, sy: 1.15 })); break;
      case 'clayBird': P.push(part(sphere(0.07), T.clay, { y: y + 0.06, sx: 1.4 }), part(cone(0.03, 0.06, 4), T.clay, { y: y + 0.08, x: 0.1, rz: -1.5 })); break;
      default: break;
    }
  }
  return merge(P);
}

function sig(d) {
  return d ? `${d.form}|${[...d.states].sort().join(',')}|${d.pop || ''}` : '';
}

const ease = (x) => 1 - (1 - x) ** 3;

/**
 * @param {string} kind
 * @param {{quality, scale, seed}} ctx
 */
export function createPlaceholder(kind, ctx = {}) {
  const group = new THREE.Group();
  group.name = 'ph-' + kind;
  const root = new THREE.Group();          // 触发弹跳、长大缩放都作用在这里
  group.add(root);
  const k = ctx.scale ?? 1;
  root.scale.setScalar(k);
  const mat = createToonMaterial();
  const body = new THREE.Mesh(undefined, mat);
  root.add(body);
  const overlay = new THREE.Mesh(undefined, mat);
  overlay.visible = false;
  root.add(overlay);
  let spinner = null, spinSpeed = 0;
  if (kind === 'mill') {
    const blades = merge([0, 1, 2, 3].map((i) => part(box(0.05, 0.2, 0.012), i % 2 ? PAL.mint : T.cream, { rz: (i * Math.PI) / 2 })));
    spinner = new THREE.Mesh(blades, mat);
    spinner.position.set(0.045, 0.6, 0.02);
    root.add(spinner);
    spinSpeed = 1.6;
  }
  let flies = null;
  const sprites = [];
  const addGlow = (color, d, y, op = 0.55) => { const s = createGlowSprite(color, d, op); s.position.y = y; root.add(s); sprites.push(s); return s; };
  if (kind === 'lamp') addGlow(PAL.lamp, 0.7, 0.32);
  if (kind === 'star') addGlow(PAL.gold[0], 0.55, 0.72);

  let form = null, bodyInfo = null, current = '', derived = null;
  let lastT = 0, trigT = -99, trigS = 0, growT = -99, growFrom = 1, growTo = 1, ovT = -99, pending = null;
  const footprint = { r: 0.22, h: 0.5 };

  function setForm(f) {
    if (f === form) return;
    form = f;
    bodyInfo = (BODY[f] || BODY.stone)();
    if (body.geometry) body.geometry.dispose();
    body.geometry = bodyInfo.geo;
    footprint.r = bodyInfo.r * k;
    footprint.h = bodyInfo.h * k;
    if (spinner) spinner.visible = f === 'mill';
  }
  setForm(kind);

  function apply(d, animate, t0) {
    const s = new Set(d.states);
    setForm(d.form);
    const og = overlayGeo(kind, d, bodyInfo);
    if (overlay.geometry) overlay.geometry.dispose();
    overlay.geometry = og || new THREE.BufferGeometry();
    overlay.visible = !!og;
    // 长大
    const g = s.has('festiveTree') ? 1.9 : s.has('grown') && LIVE.has(kind) ? 1.28 : 1;
    growFrom = animate ? root.scale.y / k : g; growTo = g; growT = animate ? t0 : -99;
    if (!animate) root.scale.setScalar(k * g);
    ovT = animate ? t0 : -99;
    footprint.h = bodyInfo.h * k * g;
    // 暖石：缝里的橙光，没有光晕（暖不算光）
    mat.uniforms.uEmissive.value.set(s.has('warmStone') ? 0x3a1405 : 0x000000);
    // 光晕：点亮 / 映光 / 节日树 / 极光
    for (const sp of sprites.splice(kind === 'lamp' || kind === 'star' ? 1 : 0)) { root.remove(sp); sp.material.dispose(); }
    if (s.has('lit') || s.has('festiveTree')) addGlow(PAL.gold[0], s.has('festiveTree') ? 1.1 : 0.6, bodyInfo.h * 0.6, 0.45);
    if (s.has('litIce')) addGlow(PAL.gold[0], 0.8, 0.08, s.has('aurora') ? 0.6 : 0.4);
    if (s.has('aurora')) addGlow(PAL.mint[0], 1.2, 0.3, 0.35);
    // 萤火：绕着植物的三颗小橙点
    if (s.has('fireflies') && !flies) {
      flies = new THREE.Mesh(merge([0, 1, 2].map((i) => part(sphere(0.025, 5, 4), T.ember, { x: Math.cos(i * 2.1) * 0.34, z: Math.sin(i * 2.1) * 0.34, y: 0.25 + 0.08 * i }))), mat);
      root.add(flies);
    } else if (!s.has('fireflies') && flies) { root.remove(flies); flies.geometry.dispose(); flies = null; }
    spinSpeed = kind === 'mill' ? (s.has('windborne') ? 3 : 1.6) : 0;
  }

  return {
    group,
    footprint,
    isPlaceholder: true,
    setState(d, opts = {}) {
      const g = sig(d);
      if (g === current && !(pending && !opts.animate)) return;   // 幂等；animate:false 时把还没演完的直接到位
      current = g; derived = d;
      if (opts.animate && opts.delay > 0) pending = { d, at: lastT + opts.delay };
      else { pending = null; apply(d, !!opts.animate, lastT); }
    },
    trigger(strength = 1) { trigT = lastT; trigS = strength; },
    update(dt, t) {
      lastT = t;
      if (pending && t >= pending.at) { const p = pending; pending = null; apply(p.d, true, t); trigT = t; trigS = 0.6; }
      // 换形 / 长大：0.35 秒缓出
      let g = growTo;
      if (growT > -99) { const x = Math.min(1, (t - growT) / 0.35); g = growFrom + (growTo - growFrom) * ease(x); if (x >= 1) growT = -99; }
      // 触发：弹一下（先拉长再压扁，0.45 秒）、亮一下
      const a = t - trigT;
      let sy = 1, sxz = 1, flash = 0;
      if (a >= 0 && a < 0.45) {
        const w = Math.sin((a / 0.45) * Math.PI * 2) * Math.exp(-a * 6) * 0.25 * trigS;
        sy = 1 + w; sxz = 1 - w * 0.5;
        flash = Math.exp(-a * 7) * trigS;
      }
      root.scale.set(k * g * sxz, k * g * sy, k * g * sxz);
      mat.uniforms.uFlash.value = Math.min(1, flash);
      if (ovT > -99) { const x = Math.min(1, (t - ovT) / 0.3); overlay.scale.setScalar(0.3 + 0.7 * ease(x)); if (x >= 1) ovT = -99; }
      if (spinner) spinner.rotation.z = t * spinSpeed * Math.PI * 2 * 0.25 + (ctx.seed || 0);
      if (flies) flies.rotation.y = t * 0.9 + (ctx.seed || 0);
    },
    dispose() {
      body.geometry.dispose(); if (overlay.geometry) overlay.geometry.dispose();
      if (spinner) spinner.geometry.dispose(); if (flies) flies.geometry.dispose();
      for (const s of sprites) s.material.dispose();
      mat.dispose();
    },
    get derived() { return derived; },
  };
}

// —— 红绳兜底：两端挂点 + 悬链 + 按拍数挂几只小金铃 + 跑过的光点 ——
export function createWireFallback() {
  const group = new THREE.Group();
  group.name = 'wire-fallback';
  const ropeMat = createToonMaterial({ colors: PAL.red, floor: 0.3, night: 0 });
  const bellMat = createToonMaterial({ colors: PAL.gold, floor: 0.3, night: 0, metal: true });
  const rope = new THREE.Mesh(undefined, ropeMat);
  const bells = new THREE.Mesh(undefined, bellMat);
  group.add(rope, bells);
  const dot = createGlowSprite(PAL.lampCore, 0.3, 0.8);
  dot.visible = false;
  group.add(dot);
  let curve = null, runT = -99, runDur = 1, lastT = 0, beats = 1;
  return {
    group,
    isPlaceholder: true,
    /** a、b：转盘本地坐标（含高度），beats：延迟拍数 */
    setEnds(a, b, n, { preview = false } = {}) {
      beats = n;
      const span = a.distanceTo(b);
      const mid = a.clone().lerp(b, 0.5);
      mid.y = Math.max(0.3, Math.min(a.y, b.y) - Math.max(0.08, span * 0.12));
      curve = new THREE.QuadraticBezierCurve3(a.clone(), mid.clone().setY(2 * mid.y - (a.y + b.y) / 2), b.clone());
      if (rope.geometry) rope.geometry.dispose();
      rope.geometry = new THREE.TubeGeometry(curve, Math.max(8, Math.round(span / 0.15)), 0.03, 5, false);
      if (bells.geometry) bells.geometry.dispose();
      const parts = [];
      for (let i = 0; i < n; i++) {
        const p = curve.getPoint((i + 1) / (n + 1));
        parts.push(part(sphere(0.05, 8, 6), PAL.gold, { x: p.x, y: p.y - 0.07, z: p.z }));
      }
      bells.geometry = merge(parts) || new THREE.BufferGeometry();
      ropeMat.uniforms.uFlash.value = preview ? 0.5 : 0;
    },
    /** 光点从起点跑到终点，用时 seconds */
    run(seconds) { runT = lastT; runDur = Math.max(0.05, seconds); },
    trigger() {},
    update(dt, t) {
      lastT = t;
      const a = (t - runT) / runDur;
      if (curve && a >= 0 && a <= 1) {
        dot.visible = true;
        dot.position.copy(curve.getPoint(a));
        bellMat.uniforms.uFlash.value = Math.max(0, 1 - Math.abs(((a * (beats + 1)) % 1) - 0.5) * 4);
      } else { dot.visible = false; bellMat.uniforms.uFlash.value = 0; }
    },
    setState() {},
    dispose() { rope.geometry?.dispose(); bells.geometry?.dispose(); ropeMat.dispose(); bellMat.dispose(); dot.material.dispose(); },
  };
}
