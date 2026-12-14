// [globe·r12] 摆件不穿玻璃：岛边缘一圈（最外一带 r ≈ 6.5，含后半圈一级台地）摆松 / 路灯 / 雪人，松挂星、全部长到最大（grow = 1），
//   量每件可见网格离「真实罩形」（lab/dome.js glassR）的最小余量（负数 = 穿出玻璃），再拍两张（默认机位 + 低机位贴着边看）。
//   node src/v2/shots/p5-globe/props_check.mjs [--phone] [查询串]
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openPage, frames, sleep, settle } from '../fix-light/lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const q = process.argv.slice(2).find((a) => !a.startsWith('--')) || '';
const dev = phone ? 'phone' : 'desk';
const { browser, page, errs } = await openPage(phone ? { W: 390, H: 844, dpr: 2, mobile: true, query: q } : { W: 1440, H: 900, query: q });
await frames(page, 20);
const built = await page.evaluate(async () => {
  const C = await import('/src/v2/data/codec3.js');
  const KI = Object.fromEntries(C.KINDS.map((k, i) => [k, i]));
  const g = new Uint8Array(C.GRID * C.GRID).fill(C.OUT);
  const each = (fn) => { for (let j = 0; j < C.GRID; j++) for (let i = 0; i < C.GRID; i++) { const [x, z] = C.cellCenter(i, j); if (Math.hypot(x, z) < C.GRID_R) fn(j * C.GRID + i, x, z); } };
  const B = 2 * Math.PI / 32;
  each((n) => { g[n] = C.sym(KI.snowgrass, 0); });
  // 后半圈（第 9–15 拍）靠罩边抬一级台地：脚下高 1.0，树顶更贴罩
  each((n, x, z) => { const a = ((Math.atan2(z, x) / B) % 32 + 32) % 32, r = Math.hypot(x, z); if (a > 8.6 && a < 15.4 && r > 4.3) g[n] = C.sym(KI.snowgrass, 1); });
  const P = (kind, step, r) => ({ kind, step, r: Math.round(r / 0.03) * 0.03, rq: Math.round(r / 0.03), yaw: 0 });
  const props = [];
  const R = 6.5;
  for (let s = 0; s < 32; s += 4) { props.push(P('tree', s, R)); props.push(P('star', s, R)); }   // 8 棵松 + 树顶星（含台地上的第 12 拍）
  for (const s of [2, 10, 18, 26]) props.push(P('lamp', s, R));
  for (const s of [6, 14, 22, 30]) props.push(P('snowman', s, R));
  props.push(P('tree', 11, 6.55), P('tree', 13, 6.55));                                            // 台地上再两棵最靠边的
  const code = C.encodeBox3({ grid: g, props, speed: 1 });
  const e = window.__v2.applyCode(code);
  return { err: e && (e.message || String(e)), n: props.length };
});
await settle(page, 1500);
// 全部长到最大（applyState 会夹到这一点的 growMax）
await page.evaluate(() => { for (const p of window.__v2.props) { const u = p.g.userData; if (u.applyState && p.type === 'tree') u.applyState({ grow: 1 }); } });
await sleep(2500); await frames(page, 20);
const res = await page.evaluate(async () => {
  const D = await import('/lab/dome.js'), T = await import('/lab/terrain.js');
  const v = window.__v2, P = new v.camera.position.constructor(), inv = v.caseRig.matrixWorld.clone().invert();
  const out = [];
  for (const p of v.props) {
    if (p.dying) continue;
    p.g.updateMatrixWorld(true);
    let gap = Infinity, top = -Infinity, at = null;
    p.g.traverse((o) => {
      if (!o.visible || !o.geometry || !o.geometry.attributes.position || o.isSprite || o.isPoints) return;
      for (let q = o; q; q = q.parent) if (!q.visible) return;
      const a = o.geometry.attributes.position, step = Math.max(1, Math.floor(a.count / 8000));
      for (let k = 0; k < a.count; k += step) {
        P.fromBufferAttribute(a, k).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
        const h = P.y - T.BASE_TOP, d = D.glassR(h) - Math.hypot(P.x, P.z);
        if (d < gap) { gap = d; at = o.name || o.type; }
        top = Math.max(top, h);
      }
    });
    const st = p.g.userData.state || {};
    out.push({ type: p.type, step: p.step, r: +p.r.toFixed(2), y: +p.g.position.y.toFixed(2), fit: p.fitScale, growMax: p.growMax, grow: st.grow != null ? +(+st.grow).toFixed(2) : null, top: +top.toFixed(2), glassTop: +D.domeTop(Math.hypot(p.x, p.z)).toFixed(2), gap: +gap.toFixed(3), at });
  }
  const min = out.reduce((m, o) => Math.min(m, o.gap), Infinity);
  return { min: +min.toFixed(3), n: out.length, props: out };
});
console.log(JSON.stringify({ dev, built, min: res.min, n: res.n, errs: errs.slice(0, 4) }));
fs.writeFileSync(path.join(HERE, `props_check_${dev}.json`), JSON.stringify({ built, ...res, errs }, null, 1));
await page.screenshot({ path: path.join(HERE, `props_${dev}_默认.png`) });
// 低机位贴着边看（玻璃轮廓和最靠边的松同框）
await page.evaluate(() => { const v = window.__v2; v.camGoal.pol = 1.42; v.camGoal.dist *= 0.8; });
await sleep(1800); await frames(page, 4);
await page.screenshot({ path: path.join(HERE, `props_${dev}_低机位.png`) });
await browser.close();
