// [p24·加载] 底座正面 3D 蜡封的落点（mountRitual 用）。
//   原来每次打开页面都从默认机位那一侧水平打 59 条射线到底座、逐三角形求交，找鼓身上最平的一段（手机 4× 降速约 1.4 秒）。
//   结果只取决于底座的几何（默认款 / 精装款、手机减面），和盒子里摆了什么、链接、外观的颜色都无关 → 按「底座几何的指纹」查常数表。
//   · 表里有：直接用（和现算逐位相同：表里存的就是现算出来的双精度数）。
//   · 表里没有（美术改了底座、或 ?ff 开了没登记的组合）：照原样现算，开发时在控制台打出要补进表里的那一行。
//   · 开发服务（import.meta.env.DEV）下表里有也照样现算一遍比对，不一样就 console.error —— 回归脚本都查「无报错」，底座一改就会被拦下。
//   指纹 = 底座下每个网格（按遍历顺序）的几何类型、顶点数、索引数、世界矩阵，再加上位置数组的一个整数校验和（逐元素按位取 FNV）。

/** 底座几何指纹（短串） */
export function sealSpotSig(base) {
  let h = 0x811c9dc5 | 0;
  const mix = (v) => { h = Math.imul(h ^ (v | 0), 0x01000193); };
  const mixStr = (s) => { for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i)); };
  base.updateMatrixWorld(true);
  base.traverse((ob) => {
    if (!ob.isMesh || !ob.visible) return;
    const g = ob.geometry, P = g.attributes.position;
    mixStr(g.type); mix(P.count); mix(g.index ? g.index.count : -1);
    for (const e of ob.matrixWorld.elements) mixStr(e.toFixed(6));
    const a = P.array, u = new Uint32Array(a.buffer, a.byteOffset, (a.byteLength / 4) | 0);
    let s = 0; for (let i = 0; i < u.length; i++) s = (Math.imul(s, 31) + u[i]) | 0;
    mix(s);
  });
  return (h >>> 0).toString(36);
}

/** 现算（原 mountRitual 里的那段，算法一字不改）。返回 { p: [x, y, z], len }（len = 最平那一段的条数，0 = 没找到） */
export function findSealSpot(THREE, caseRig, base, BASE_TOP) {
  const az = 0.32, dir = new THREE.Vector3(Math.sin(az), 0, Math.cos(az));
  caseRig.updateMatrixWorld(true);
  const m = caseRig.matrixWorld, mi = new THREE.Matrix4().copy(m).invert();
  const meshes = []; base.traverse((ob) => { if (ob.isMesh && ob.visible) meshes.push(ob); });   // 只打网格（钥匙邀请的光晕是 Sprite）
  const rows = [];
  // [p21·加载] 每条射线先用世界包围盒筛一遍网格（打不到包围盒的一定打不到三角形，结果不变）
  const boxes = meshes.map((ob) => new THREE.Box3().setFromObject(ob));
  for (let y = BASE_TOP - 0.25; y > BASE_TOP - 3.2; y -= 0.05) {
    const from = dir.clone().multiplyScalar(14).setY(y);
    const rc = new THREE.Raycaster(from.clone().applyMatrix4(m), dir.clone().negate().transformDirection(m), 0, 20);
    const hit = rc.intersectObjects(meshes.filter((_, i) => rc.ray.intersectsBox(boxes[i])), false).find((h) => h.face);
    if (!hit) { rows.push(null); continue; }
    const p = hit.point.clone().applyMatrix4(mi), n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).transformDirection(mi);
    rows.push({ y, p, n, r: Math.hypot(p.x, p.z), flat: Math.abs(n.y) < 0.12 && hit.object.geometry.type !== 'TorusGeometry' });   // 金线（圆环）不算
  }
  let best = null, run = [];
  const flush = () => { if (run.length && (!best || run.length > best.length)) best = run; run = []; };
  for (const r of rows) { if (r && r.flat && (!run.length || Math.abs(r.r - run[run.length - 1].r) < 0.03)) run.push(r); else flush(); }
  flush();
  const mid = best ? best[Math.floor(best.length / 2)] : null;
  return mid ? { p: [mid.p.x, mid.p.y, mid.p.z], len: best.length } : { p: null, len: 0 };
}

/**
 * 常数表：指纹 → findSealSpot 的结果（开发服务里现算后打出来的，原样贴进来）。
 *   底座改了就会对不上指纹 → 回到现算（结果仍然对，只是慢）；开发服务会在控制台提示补表。
 */
export const SEAL_SPOTS = {
  m0ho99: { p: [2.8270480782530183, -2.33, 8.530894572021985], len: 18 },    // 默认（精装底座 + 钥匙座），电脑
  '1yxn3n9': { p: [2.826868195216777, -2.33, 8.530351757335076], len: 18 },  // 默认，手机（LOW 减面）
};

/** 查表，查不到就现算。dev = 开发服务：查到了也现算比对 */
export function sealSpot(THREE, caseRig, base, BASE_TOP, dev = false) {
  const sig = sealSpotSig(base), hit = SEAL_SPOTS[sig];
  if (hit && !dev) return hit;
  const now = findSealSpot(THREE, caseRig, base, BASE_TOP);
  if (hit && dev) {
    const same = hit.len === now.len && (hit.p === now.p || (hit.p && now.p && hit.p.every((v, i) => Object.is(v, now.p[i]))));
    if (!same) console.error('[ritual] 蜡封落点常数表和现算不一致（底座改过？）：', sig, JSON.stringify(hit), JSON.stringify(now));
  } else if (!hit && dev) console.info(`[ritual] 蜡封落点常数表缺这一款，补进 src/v2/ritual/seal-spot.js：'${sig}': ${JSON.stringify(now)},`);
  return now;
}
