// 编辑时的标记（美术圣经 5.3）。圆点、落点细圈、连到拍线的细线由画面层画（world.setEditMode / highlightCell），这里只补：
// - 已占格位的空心小圈（手里有东西时）
// - 线工具 / 橡皮：可作端点（或将被擦掉）的东西脚下一圈金色（橡皮为朱红）
// - 手里有东西时常显的候选落点：每个空格位一个小点（不用按住才看得到）
// - 当前拍线：落点（或指着的地方）所在那一拍的整条半径，八格各一个小圈，帮人对齐「同一拍」
// - 选中的东西脚下一个粗圈；差一点成奇观的东西脚下呼吸两下
// - 将要放下的东西的虚影（半透明的真道具，悬在落点上方一点）
import * as THREE from 'three';
import { cellToLocal, neighborsOf, ringRadius, RINGS, STEPS } from '../core/grid.js';
import { createProp } from '../world/props/index.js';
import { createPlaceholder } from './placeholders.js';
import { propScale } from './pieces.js';

const CREAM = 0xfff0d2, AMBER = 0xffc65a, GOLD = 0xf5c24b, RED = 0xe0483a;
const Y = 0.05;
const BREATH = 2.6;             // 差一点：两下呼吸共多少秒
const GHOST_ALPHA = 0.9, GHOST_Y = 0.3, GHOST_FLASH = 0.8;   // 悬在草上、提亮

const flatMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });
const ring = (d, w) => new THREE.RingGeometry(d / 2 - w / 2, d / 2 + w / 2, 28).rotateX(-Math.PI / 2);

/** 候选落点：奶白小点带一圈深边，草上雪上都看得清 */
function dotGeo() {
  const pos = [], col = [], N = 12, R0 = 0.058, R1 = 0.084, A = new THREE.Color(0xfff6df), B = new THREE.Color(0x24405a);
  const p = (i, r) => { const a = (i / N) * Math.PI * 2; return [Math.sin(a) * r, 0, Math.cos(a) * r]; };
  const tri = (c, ...v) => { for (const q of v) { pos.push(...q); col.push(c.r, c.g, c.b); } };
  for (let i = 0; i < N; i++) { tri(A, [0, 0, 0], p(i, R0), p(i + 1, R0)); tri(B, p(i, R0), p(i, R1), p(i + 1, R1)); tri(B, p(i, R0), p(i + 1, R1), p(i + 1, R0)); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
/** 一条从内圈到外圈的细带，八个格位处各一个小圈；朝 +z（第 0 拍） */
function beatGeo() {
  const pos = [], idx = [];
  const quad = (pts) => { const b = pos.length / 3; for (const [x, z] of pts) pos.push(x, Y, z); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  const r0 = ringRadius(RINGS - 1) - 0.3, r1 = ringRadius(0) + 0.42, w = 0.022;
  quad([[-w, r0], [-w, r1], [w, r1], [w, r0]]);
  for (let k = 0; k < RINGS; k++) {
    const c = ringRadius(k), N = 20;
    for (let i = 0; i < N; i++) {
      const P = (j, r) => { const a = (j / N) * Math.PI * 2; return [Math.sin(a) * r, c + Math.cos(a) * r]; };
      quad([P(i, 0.12), P(i, 0.165), P(i + 1, 0.165), P(i + 1, 0.12)]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
const softMat = () => new THREE.ShaderMaterial({
  uniforms: { uA: { value: 0 }, uCol: { value: new THREE.Color(0xffe2a0) } },
  transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform float uA; uniform vec3 uCol; varying vec2 vUv;
    void main() {
      float d = length(vUv - 0.5) * 2.0;
      float a = pow(max(0.0, 1.0 - d), 1.4) * 0.6 + 0.9 * (1.0 - smoothstep(0.0, 0.09, abs(d - 0.62))) * 0.5;
      gl_FragColor = vec4(uCol, a * uA);
      #include <colorspace_fragment>
    }`,
});

export function createMarks(world, { quality = 'high' } = {}) {
  const tt = world.turntable;
  const m4 = new THREE.Matrix4();
  const mk = (geo, mat, n) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.count = 0; m.renderOrder = 18; m.frustumCulled = false; m.visible = false;
    tt.add(m);
    return m;
  };
  const occupied = mk(ring(0.2, 0.025), flatMat(CREAM, 0.45), 40);
  const feet = mk(ring(0.62, 0.05), flatMat(GOLD, 0.95), 40);
  // 拉线的候选端点：脚下一片会呼吸的金光；指着的那样更亮
  const glowMat = flatMat(GOLD, 0.3);
  glowMat.blending = THREE.AdditiveBlending;
  const glow = mk(new THREE.CircleGeometry(0.5, 28).rotateX(-Math.PI / 2), glowMat, 40);
  // 候选落点：空格位的小点（一个绘制调用）
  const free = mk(dotGeo(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.62, depthTest: false, depthWrite: false }), RINGS * STEPS);
  let freeKey = '';
  function putFree(items) {
    if (!items) { free.visible = false; return; }
    const taken = new Set(items.map((c) => c.ring * STEPS + c.step));
    const key = [...taken].sort((a, b) => a - b).join();
    free.visible = true;
    if (key === freeKey) return;
    freeKey = key;
    let n = 0;
    for (let r = 0; r < RINGS; r++) for (let s = 0; s < STEPS; s++) {
      if (taken.has(r * STEPS + s)) continue;
      const { x, z } = cellToLocal(r, s);
      free.setMatrixAt(n++, m4.makeScale(1, 1, 1).setPosition(x, Y, z));
    }
    free.count = n;
    free.instanceMatrix.needsUpdate = true;
  }
  // 当前拍线：细带加八个小圈，合成一个网格，绕竖轴转到那一拍
  const beat = new THREE.Mesh(beatGeo(), flatMat(AMBER, 0.62));
  beat.material.side = THREE.DoubleSide;
  beat.renderOrder = 18; beat.frustumCulled = false; beat.visible = false;
  tt.add(beat);
  // 差一点：脚下一团软光
  const near = mk(new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2), softMat(), 16);
  let nearCells = null, nearT = -99;
  // 拉线的起点与指着的终点、图鉴回放圈出来的东西：粗圈，一跳一跳
  const focus = mk(ring(0.72, 0.06), flatMat(0xfff2c4, 1), 12);
  // 放不上：落点处红圈抖一下
  const deny = new THREE.Mesh(ring(0.62, 0.1), flatMat(RED, 1));
  deny.renderOrder = 23; deny.visible = false; deny.frustumCulled = false;
  tt.add(deny);
  let denyAt = null, denyT = -9, focusCells = null, hotCells = [];
  let clockT = 0;

  const put = (mesh, cells, scaled) => {
    let n = 0;
    for (const c of cells) {
      if (n >= mesh.instanceMatrix.count) break;
      const { x, z } = cellToLocal(c.ring, c.step);
      const s = scaled ? propScale(c.ring) * 0.95 : 1;
      mesh.setMatrixAt(n++, m4.makeScale(s, 1, s).setPosition(x, Y, z));
    }
    mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = true;
  };

  // —— 虚影 ——
  let ghost = null;            // { kind, prop, holder }
  const cellV = new THREE.Vector3();
  let ghostCell = null;
  function ghostOf(kind) {
    if (ghost && ghost.kind === kind) return ghost;
    if (ghost) { tt.remove(ghost.holder); ghost.prop.dispose?.(); ghost = null; }
    let prop = null;
    const ctx = { quality, scale: 1, seed: 11 };
    try { prop = createProp(kind, ctx); } catch (e) { prop = null; }
    prop = prop || createPlaceholder(kind, ctx);
    // 半透明：用常量混合系数，任何着色器都适用；发光贴片（加色）保持原样
    prop.group.traverse((o) => {
      const m = o.material;
      if (!m || Array.isArray(m) || m.blending === THREE.AdditiveBlending || (m.transparent && m.blending !== THREE.NormalBlending)) return;
      if (o.isPoints || o.isSprite || m.transparent) return;
      m.transparent = true;
      m.blending = THREE.CustomBlending;
      m.blendEquation = THREE.AddEquation;
      m.blendSrc = THREE.ConstantAlphaFactor; m.blendDst = THREE.OneMinusConstantAlphaFactor;
      m.blendAlpha = GHOST_ALPHA;
      o.renderOrder = 22;
    });
    const flash = [];
    prop.group.traverse((o) => { const u = o.material?.uniforms?.uFlash; if (u) flash.push(u); });
    const holder = new THREE.Group();
    holder.add(prop.group);
    holder.visible = false;
    tt.add(holder);
    ghost = { kind, prop, holder, flash };
    return ghost;
  }
  function setGhost(kind, cell, snap) {
    ghostCell = kind && cell ? cell : null;
    if (!ghostCell) { if (ghost) ghost.holder.visible = false; return; }
    const g = ghostOf(kind);
    const { x, z } = cellToLocal(cell.ring, cell.step);
    cellV.set(x, 0, z);
    if (!g.holder.visible || snap) g.holder.position.set(x, GHOST_Y, z);
    g.holder.visible = true;
    g.holder.rotation.y = Math.atan2(x, z);
    g.holder.scale.setScalar(propScale(cell.ring));
  }

  return {
    /**
     * @param {object} st { mode: 'off'|'idle'|'hold'|'wire'|'erase', editing, kind, hover: {ring, step}|null, items, feet, from, hot,
     *   free: 已占的格位列表（给了就显示候选落点）, snap: 虚影当场到位, beat: 第几拍（显示拍线）, sel: 选中的格位 }
     */
    set(st) {
      const hold = st.mode === 'hold' && st.hover;
      world.setEditMode(!!st.editing && (st.mode === 'idle' || !!hold));
      if (hold) { world.highlightCell(st.hover.ring, st.hover.step); put(occupied, st.items || []); } else { world.highlightCell(null); occupied.visible = false; }
      setGhost(hold ? st.kind : null, hold ? st.hover : null, st.snap);
      feet.material.color.set(st.mode === 'erase' ? RED : GOLD);
      put(feet, st.feet || [], true);
      put(glow, st.mode === 'wire' ? st.feet || [] : [], true);
      hotCells = [st.from, st.hot, st.sel].filter(Boolean);
      putFree(st.free || null);
      beat.visible = st.beat !== undefined && st.beat !== null;
      if (beat.visible) beat.rotation.y = (st.beat * 2 * Math.PI) / STEPS;
    },
    /** 图鉴回放：把这几格圈出来；null 收起 */
    focus(cells) { focusCells = cells && cells.length ? cells.map((c) => ({ ring: c.ring, step: c.step })) : null; },
    /** 差一点成奇观：这几格从 t0 起一起呼吸发光两下（BREATH 秒），breath 给道具用的同一条曲线 */
    breathe(cells, t0) { nearCells = cells.map((c) => ({ ring: c.ring, step: c.step })); nearT = t0; },
    breath(t) { const a = (t - nearT) / BREATH; return nearCells && a >= 0 && a < 1 ? Math.sin(Math.PI * 2 * a) ** 2 : 0; },
    get breathing() { return nearCells; },
    /** 放不上：在转盘本地 { x, z } 处红圈抖一下（0.45 秒） */
    deny(at) { if (!at) return; denyAt = { x: at.x, z: at.z }; denyT = clockT; },
    update(dt, t) {
      clockT = t;
      if (glow.visible) glow.material.opacity = 0.26 + 0.16 * Math.sin(t * 5);
      const list = focusCells ? focusCells.concat(hotCells) : hotCells;
      let n = 0;
      for (const c of list) {
        if (n >= 12) break;
        const { x, z } = cellToLocal(c.ring, c.step);
        const s = propScale(c.ring) * 0.92 * (1 + 0.1 * Math.sin(t * 7));
        focus.setMatrixAt(n++, m4.makeScale(s, 1, s).setPosition(x, Y + 0.01, z));
      }
      focus.count = n; focus.visible = n > 0;
      if (n) focus.instanceMatrix.needsUpdate = true;
      const bk = this.breath(t);
      near.visible = bk > 0.01;
      if (near.visible) {
        let i = 0;
        for (const c of nearCells) {
          if (i >= 16) break;
          const { x, z } = cellToLocal(c.ring, c.step), s = propScale(c.ring) * (0.72 + 0.2 * bk);
          near.setMatrixAt(i++, m4.makeScale(s, 1, s).setPosition(x, Y + 0.02, z));
        }
        near.count = i; near.instanceMatrix.needsUpdate = true;
        near.material.uniforms.uA.value = bk;
      } else if (nearCells && (t > nearT + BREATH || t < nearT - 30)) nearCells = null;
      const da = denyAt ? t - denyT : 9;
      deny.visible = da >= 0 && da < 0.5;
      if (deny.visible) {
        const sh = 0.16 * Math.sin(da * 46) * Math.exp(-da * 6);
        tt.updateWorldMatrix(true, false);
        // 沿屏幕横向抖：世界 x 方向换到转盘本地
        const c = Math.cos(tt.rotation.y), s = Math.sin(tt.rotation.y);
        deny.position.set(denyAt.x + sh * c, Y + 0.02, denyAt.z + sh * s);
        deny.material.opacity = da < 0.3 ? 1 : 1 - (da - 0.3) / 0.2;
      } else if (da >= 0.5) denyAt = null;
      if (!ghost || !ghost.holder.visible) return;
      const p = ghost.holder.position;
      const a = dt > 0 ? 1 - Math.exp(-dt * 45) : 1;
      p.x += (cellV.x - p.x) * a; p.z += (cellV.z - p.z) * a;
      p.y = GHOST_Y + 0.05 * Math.sin(t * 4);
      ghost.prop.update?.(dt, t);
      for (const u of ghost.flash) u.value = Math.max(u.value, GHOST_FLASH);
    },
    /** 虚影头顶的世界坐标（贴纸图标跟着它），没有虚影时 null */
    ghostTop(out) {
      if (!ghostCell || !ghost) return null;
      const p = ghost.holder.position;
      return tt.localToWorld(out.set(p.x, 0.5, p.z));
    },
    get ghostKind() { return ghostCell && ghost ? ghost.kind : null; },
    get ghostVisible() { return !!ghost && ghost.holder.visible; },
    /** 自检：虚影正在往哪一格（它画在哪一格就放哪一格） */
    get ghostCell() { return ghostCell ? { ring: ghostCell.ring, step: ghostCell.step } : null; },
    get ghostPos() { return ghostCell && ghost ? { x: ghost.holder.position.x, z: ghost.holder.position.z } : null; },
    /** 给悬停反应提示用：返回某格位的相邻格位 */
    neighbors: neighborsOf,
  };
}
