// 影响圈（G）：拿着立件时画它自己的圈（HOLD_RINGS），刷子悬停时画附近「因」的圈。一个网格、一次绘制调用。
// 圈贴地（每个点按地形高度抬 0.05），线宽随相机距离变，看起来粗细一致；外圈（挨着 1.8）画虚线、淡一些。
import * as THREE from 'three';
import { HOLD_RINGS } from '../contract.js';

const MAX = 16, SEG = 64;
const COL = { lamp: '#ffb35a', snowman: '#cfe6ff', tree: '#a6d98a', lily: '#a6d98a', star: '#c4d2ff', gift: '#ffd36a', adj: '#f4ecd8' };
/** 刷子悬停时，每种刷子只看和它有关的「因」（刷雪 → 灯会化雪；刷水 / 挖低 → 雪人会冻、植物会长、光会倒映） */
const BRUSH_CAUSES = {
  snow: ['lamp'], water: ['snowman', 'tree', 'lily', 'lamp', 'star'], dig: ['snowman', 'tree', 'lily', 'lamp', 'star'],
  erase: ['lamp', 'snowman', 'tree', 'lily', 'star'],
};

export function createRings(scene, terrain) {
  const V = MAX * (SEG + 1) * 2;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(V * 3), col = new Float32Array(V * 4);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  const idx = [];
  for (let r = 0; r < MAX; r++) for (let k = 0; k < SEG; k++) { const a = (r * (SEG + 1) + k) * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  geo.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 998; mesh.frustumCulled = false; mesh.visible = false; mesh.name = 'influence-rings';
  scene.add(mesh);
  const c = new THREE.Color(), _v = new THREE.Vector3();
  let list = [];

  function draw(camera) {
    pos.fill(0); col.fill(0);
    list.slice(0, MAX).forEach((R, ri) => {
      c.set(R.color);
      const w = Math.max(0.02, 0.022 * R.r) * (camera.position.distanceTo(_v.set(R.x, 0, R.z)) / 14) * (R.dashed ? 0.7 : 1);
      for (let k = 0; k <= SEG; k++) {
        const t = (k / SEG) * Math.PI * 2, cx = Math.cos(t), cz = Math.sin(t);
        const on = !R.dashed || (k % 4) < 2;
        for (const [s, rr] of [[0, R.r - w], [1, R.r + w]]) {
          const x = R.x + cx * rr, z = R.z + cz * rr, o = ((ri * (SEG + 1) + k) * 2 + s);
          pos.set([x, terrain.height(x, z) + 0.05, z], o * 3);
          col.set([c.r, c.g, c.b, on ? R.a : 0], o * 4);
        }
      }
    });
    geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
  }
  return {
    mesh,
    /** 拿着立件：它自己的圈（第一圈实线是规则圈，1.8 是「挨着」） */
    hold(kind, x, z) {
      list = (HOLD_RINGS[kind] || []).map((r, k) => ({ x, z, r, color: k === 0 && r !== 1.8 ? COL[kind] || COL.adj : COL.adj, dashed: r === 1.8, a: r === 1.8 ? 0.45 : 0.8 }));
    },
    /** 刷子悬停：附近「因」的规则圈（只取每种的第一圈） */
    brush(tool, x, z, br, props) {
      const kinds = BRUSH_CAUSES[tool];
      list = [];
      if (!kinds) return;
      for (const p of props) {
        if (!kinds.includes(p.type)) continue;
        const r = (HOLD_RINGS[p.type] || [])[0];
        if (!r || r === 1.8) continue;
        const d = Math.hypot(p.x - x, p.z - z);
        if (d > r + br + 1.0) continue;
        list.push({ x: p.x, z: p.z, r, color: COL[p.type] || COL.adj, dashed: false, a: 0.75 * Math.min(1, (r + br + 1.0 - d) / 0.6) });
      }
      list.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    },
    clear() { list = []; },
    update(camera) { mesh.visible = list.length > 0; if (mesh.visible) draw(camera); },
    get count() { return list.length; },
  };
}
