// [resize·r12] 越界检查：node src/v2/shots/p6-resize/bounds.mjs [--phone] [--quick]
//   每种立件：平地上找它能放的最大半径（几个拍位），按界面同一套上限把大小调到最大（只整体 / 只宽 / 只高 / 三项依次拉满），
//   小松再长满（滋长 ×1.25 + 多长的一层），树顶挂星、灯串、落在宿主上的小鸟也一起调到最大；
//   然后逐个读「实际画出来的」顶点（世界坐标：组缩放 × 子件变换 × 实例矩阵），量：
//     glass = 顶点到玻璃内表面的距离（正 = 穿出玻璃；水晶球 = 球面）      glassPad = glass + DOME_PAD（0.12，放置检查让的缝）
//     rim   = 最外的顶点离岛心的距离 − max(地块半径 RI, 同一件同一处 1× 时最外的顶点)（正 = 放大让它比 1× 更伸出岛沿）
//     rim1  = 1× 时最外的顶点 − RI（现有放置规则本身允许的压沿量，只记录，不算调大小造成的）
//   断言：所有情形 glass ≤ 0 且 rim ≤ 0。另有一条：链接里写着放不下的大小 → 打开时夹回放得下的最大值。结果：bounds_<dev>.json；截图：<dev>_B*（罩边 + 放到最大的立件）。
import path from 'node:path';
import { launch, open, frames, sleep, BASE, HERE, shot, writeJSON } from './_lib.mjs';

const phone = process.argv.includes('--phone'), quick = process.argv.includes('--quick');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const browser = await launch(W, H);
const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
await frames(page, 20);

// —— 页面里的量具 ——
await page.evaluate(async () => {
  const v = window.__v2, T = v.camera.position.constructor;
  const dome = await import('/lab/dome.js'), terr = await import('/lab/terrain.js');
  const { DOME } = dome, { BASE_TOP, RI } = terr;
  const M4 = v.camera.matrixWorld.constructor;
  const solid = (o) => {
    if (!o.isMesh || o.isSprite) return false;
    const ms = [].concat(o.material || []);
    if (!ms.length || ms.every((m) => !m.visible || m.blending === 2)) return false;   // 2 = AdditiveBlending（光晕、星芒、发光片：不是实体）
    return true;
  };
  /** 一件立件实际画出来的顶点：返回最大越界量 */
  window.__measure = (id) => {
    const p = v.props.find((q) => q.id === id && !q.dying);
    if (!p) return null;
    p.g.updateWorldMatrix(true, true);
    const vv = new T(), m = new M4(), im = new M4();
    let glass = -Infinity, rmax = -Infinity, n = 0, worst = null;
    p.g.traverseVisible((o) => {
      if (!solid(o)) return;
      const a = o.geometry.attributes.position;
      const N = o.isInstancedMesh ? o.count : 1;
      for (let i = 0; i < N; i++) {
        if (o.isInstancedMesh) { o.getMatrixAt(i, im); m.multiplyMatrices(o.matrixWorld, im); } else m.copy(o.matrixWorld);
        for (let k = 0; k < a.count; k++) {
          vv.fromBufferAttribute(a, k).applyMatrix4(m);
          const r = Math.hypot(vv.x, vv.z), h = vv.y - BASE_TOP;
          const g = DOME.globe ? Math.hypot(r, h - DOME.c) - DOME.Rs : r - dome.glassR(h);   // 到玻璃内表面（正 = 穿出）
          if (g > glass) { glass = g; worst = { x: +vv.x.toFixed(3), y: +vv.y.toFixed(3), z: +vv.z.toFixed(3), mesh: o.name || o.type }; }
          if (vv.y >= BASE_TOP) rmax = Math.max(rmax, r);
          n++;
        }
      }
    });
    return { glass: +glass.toFixed(4), rmax, n, worst };
  };
  window.__boundsConst = { RI, BASE_TOP, Rs: DOME.Rs, c: DOME.c, globe: !!DOME.globe };
});

const ev = (fn, arg) => page.evaluate(fn, arg);
const KINDS = await ev(() => window.__v2.modules.pickable);
const STEPS = quick ? [8] : [8, 20];
const report = { phone, const: await ev(() => window.__boundsConst), cases: [], worst: { glass: -Infinity, rim: -Infinity } };
const floorGrid = (v) => Math.floor(v * 25 + 1e-6) / 25;   // 吸到 0.04 一档（往下）

/** 空盒（平地）+ 这些立件 → 打开；返回 id 列表 */
async function setBox(props) {
  return ev((props) => {
    const v = window.__v2;
    v.clear();
    const d = v.decode(v.encode()).box;                // 清空后的平地网格
    const { encodeBox3 } = window.__codec;
    v.applyCode(encodeBox3({ ...d, props }));
    v.settle();
    return v.props.filter((q) => !q.dying).map((q) => q.id);
  }, props);
}
await ev(async () => { window.__codec = await import('/src/v2/data/codec3.js'); });

/** 在拍 step 上找能放下 kind 的最大半径（平地；不让位、不缩） */
async function maxRq(kind, step) {
  return ev(([kind, step]) => {
    const v = window.__v2, A = (step * 2 * Math.PI) / 32;
    v.clear();
    for (let rq = 233; rq > 20; rq--) {
      const r = rq * 0.03, s = v.yieldPlace(kind, r * Math.cos(A), r * Math.sin(A));
      if (s && Math.round(s.r / 0.03) === rq && s.step === step) return rq;
    }
    return null;
  }, [kind, step]);
}
/** 按界面的上限把 id 调到最大：mode = s | w | h | swh */
async function maximize(id, mode) {
  return ev(([id, mode]) => {
    const v = window.__v2, fl = (x) => Math.floor(x * 25 + 1e-6) / 25;
    v.resize.select && v.select(id);
    for (const ax of mode === 'swh' ? ['s', 'w', 'h'] : [mode]) {
      const L = v.sizeLimits(id), z = { ...v.propSize(id) };
      z[ax] = Math.max(z[ax], fl(L[ax]));
      v.setPropSize(id, { s: z.s, w: z.w, h: z.h }, false);
    }
    v.resize.clear();
    return v.propSize(id);
  }, [id, mode]);
}
const growAll = () => ev(() => { for (const p of window.__v2.props) if (!p.dying && p.g.userData.applyState && p.g.userData.state && 'grow' in p.g.userData.state) p.g.userData.applyState({ grow: 1 }); });
async function record(label, ids, extra = {}) {
  await frames(page, 4);
  for (const id of ids) {
    const m = await ev((id) => window.__measure(id), id);
    // 同一件、同一处、同样长到的程度，1× 时最外的顶点（岛沿的基线）
    const base = await ev(async (id) => {
      const v = window.__v2, p = v.props.find((q) => q.id === id), st = p.g.userData.state, g0 = st && 'grow' in st ? st.grow : null, z0 = { ...p.size };
      v.setPropSize(id, { s: 1, w: 1, h: 1 }, false); if (g0 != null) p.g.userData.applyState({ grow: g0 });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const b = window.__measure(id);
      v.setPropSize(id, z0, false); if (g0 != null) p.g.userData.applyState({ grow: g0 });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return b.rmax;
    }, id);
    const RI = report.const.RI;
    m.rim = +(m.rmax - Math.max(RI, base)).toFixed(4); m.rim1 = +(base - RI).toFixed(4); m.rmax = +m.rmax.toFixed(4);
    const info = await ev((id) => { const p = window.__v2.props.find((q) => q.id === id); return { kind: p.type, r: +p.r.toFixed(2), step: p.step, size: { ...p.size }, fit: p.fitScale, growMax: p.growMax, grow: p.g.userData.state ? p.g.userData.state.grow : null }; }, id);
    const c = { label, ...info, ...m, ...extra };
    report.cases.push(c);
    report.worst.glass = Math.max(report.worst.glass, m.glass);
    report.worst.rim = Math.max(report.worst.rim, m.rim);
    if (m.glass > 0 || m.rim > 0) console.log('OVER', JSON.stringify(c));
  }
}

for (const kind of KINDS) {
  if (kind === 'lights') continue;                      // 灯串只能缠在小松上：在小松那一组里量
  for (const step of STEPS) {
    const rq = await maxRq(kind, step);
    if (rq == null) { report.cases.push({ label: 'noplace', kind, step }); continue; }
    for (const mode of ['s', 'w', 'h', 'swh']) {
      const [id] = await setBox([{ kind, step, rq, yaw: 0.7 }]);
      await maximize(id, mode);
      if (kind === 'tree' || kind === 'lily') await growAll();
      await frames(page, 30);
      await record(`${kind}@${step}/${rq} ${mode}`, [id]);
    }
  }
}
// —— 挂着的：树顶星、灯串、小鸟（树顶 / 灯顶 / 雪人帽），宿主和挂件都调到最大，小松长满 ——
for (const step of STEPS) {
  const rq = await maxRq('tree', step);
  for (const riders of [['star'], ['lights'], ['bird'], ['star', 'lights', 'bird']]) {
    const ids = await setBox([{ kind: 'tree', step, rq, yaw: 0.7 }, ...riders.map((k) => ({ kind: k, step, rq, yaw: 0 }))]);
    for (const id of ids) await maximize(id, 'swh');
    await growAll();
    await frames(page, 60); await sleep(300);
    await record(`tree@${step}/${rq} + ${riders.join('+')}`, ids);
  }
  for (const host of ['lamp', 'snowman']) {
    const hr = await maxRq(host, step);
    const ids = await setBox([{ kind: host, step, rq: hr, yaw: 0 }, { kind: 'bird', step, rq: hr, yaw: 0 }]);
    for (const id of ids) await maximize(id, 'swh');
    await frames(page, 60); await sleep(300);
    await record(`${host}@${step}/${hr} + bird`, ids);
  }
}

// —— 链接里写着放不下的大小：打开时夹回放得下的最大值（不挪位置）——
{
  const out = [];
  for (const [kind, rqFix] of [['tree', null], ['snowman', null], ['stone', null], ['gift', null], ['guest', null], ['tree', 165], ['snowman', 200], ['lamp', 200]]) {
    const rq = rqFix ?? await maxRq(kind, 8);
    const [id] = await setBox([{ kind, step: 8, rq, yaw: 0.7, size: { s: 1.8, w: 1.6, h: 1.6 } }]);
    await frames(page, 20);
    const z = await ev((id) => { const p = window.__v2.props.find((q) => q.id === id); return { ...p.size, rq: Math.round(p.r / 0.03) }; }, id);
    await record(`链接夹回 ${kind}@8/${rq}`, [id]);
    out.push({ kind, rq, size: z });
  }
  report.decodeClamp = out;
  console.log('decodeClamp', JSON.stringify(out));
}

// —— 截图：罩边 + 放到最大的立件（放在画面左右两侧的罩边处，玻璃轮廓就在它旁边）——
/** 画面最右（side = 1）/ 最左（−1）那一拍 */
const edgeStep = (side) => ev((side) => { const v = window.__v2; let best = 0, bx = -Infinity; for (let k = 0; k < 32; k++) { const a = k * Math.PI / 16, q = v.worldScreen(6 * Math.cos(a), 0, 6 * Math.sin(a)); if (side * q.x > bx) { bx = side * q.x; best = k; } } return best; }, side);
async function rimShot(name, props, selIdx = 0) {
  const ids = await setBox(props);
  for (const id of ids) await maximize(id, 'swh');
  await growAll();
  await frames(page, 60); await sleep(600);
  await ev((id) => window.__v2.select(id), ids[selIdx]); await frames(page, 20); await sleep(500);
  const f = `${D}_${name}.jpg`; await shot(page, f); report.shots = (report.shots || []).concat(f);
  const sizes = await ev((ids) => ids.map((id) => { const p = window.__v2.props.find((q) => q.id === id); return [p.type, +p.r.toFixed(2), { ...p.size }, window.__measure(id).glass]; }), ids);
  report.shotCases = (report.shotCases || []).concat([{ name, sizes }]);
  console.log(name, JSON.stringify(sizes));
  // 罩边那一块放大（电脑）
  if (!phone) {
    const box = await ev((id) => { const v = window.__v2, p = v.props.find((q) => q.id === id), a = v.worldScreen(p.x, p.g.position.y, p.z), b = v.worldScreen(p.x, p.g.position.y + (p.g.userData.height || 1) * p.g.scale.y, p.z); return { a, b }; }, ids[0]);
    const cy = (box.a.y + box.b.y) / 2, hh = Math.max(220, (box.a.y - box.b.y) * 1.5), w = hh * 1.3;
    const clip = { x: Math.max(0, Math.min(W - w, box.a.x - w / 2)), y: Math.max(0, Math.min(H - hh, cy - hh / 2)), width: w, height: hh, scale: 2 };
    const f2 = `${D}_${name}_特写.jpg`; await shot(page, f2, clip); report.shots.push(f2);
  }
}
const sR = await edgeStep(1), sL = await edgeStep(-1);
await rimShot('B1_罩边_小松拉满长满_挂星', [{ kind: 'tree', step: sR, rq: 185, yaw: 0.7 }, { kind: 'star', step: sR, rq: 185, yaw: 0 }]);
await rimShot('B2_罩边_雪人礼物盒拉满', [{ kind: 'snowman', step: sL, rq: 200, yaw: 0.3 }, { kind: 'gift', step: (sL + 2) % 32, rq: 190, yaw: 0.7 }]);
await rimShot('B3_最外一圈_立件只能往高调', [{ kind: 'stone', step: sR, rq: await maxRq('stone', sR), yaw: 0.7 }, { kind: 'lamp', step: (sR + 2) % 32, rq: await maxRq('lamp', (sR + 2) % 32), yaw: 0 }]);

report.errs = errs.slice(0, 10);
const over = report.cases.filter((c) => c.glass > 0 || c.rim > 0);
report.pass = over.length === 0 && errs.length === 0;
writeJSON(`bounds_${D}.json`, report);
console.log(`cases ${report.cases.length}, worst glass ${report.worst.glass}, worst rim ${report.worst.rim}, over ${over.length}, errs ${errs.length} → ${report.pass ? 'PASS' : 'FAIL'}`);
await browser.close();
void path;
