// [globe·r12] 量默认画面里罩子 / 底座 / 岛面 / 松鼠的屏上大小 + 着色器程序数，并截图。
//   node src/v2/shots/p5-globe/measure.mjs <标签> [查询串，如 "dome=globe55&elev=12"] [--desk|--phone]
//   → measure_<标签>.json + m_<标签>_<dev>.png
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const tag = args[0] || 'now', q = args[1] && !args[1].startsWith('--') ? args[1] : '';
const only = args.includes('--desk') ? 'desk' : args.includes('--phone') ? 'phone' : null;
const out = {};
for (const dev of [{ n: 'desk', W: 1440, H: 900, phone: false }, { n: 'phone', W: 390, H: 844, phone: true }]) {
  if (only && dev.n !== only) continue;
  const browser = await launch(dev.W, dev.H);
  const { page, errs } = await open(browser, BASE + '?capture' + (q ? '&' + q : ''), { phone: dev.phone, W: dev.W, H: dev.H });
  await frames(page, 30); await sleep(2500);
  out[dev.n] = await page.evaluate(async () => {
    const v = window.__v2, cam = v.camera, T = cam.position.constructor;
    const D = (await import('/lab/dome.js')).DOME;
    const p = new T();
    const nb = () => ({ x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 });
    const add = (b, w) => { p.copy(w).project(cam); const x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); };
    const meshBox = (root, b, skip = () => false) => {
      root.updateMatrixWorld(true);
      root.traverse((o) => {
        if (!o.isMesh || o.isInstancedMesh || !o.geometry || !o.geometry.attributes.position || skip(o)) return;
        for (let q = o; q; q = q.parent) if (!q.visible || q.name === 'look-table') return;
        const a = o.geometry.attributes.position, n = a.count, step = Math.max(1, Math.floor(n / 4000)), w = new T();
        for (let i = 0; i < n; i += step) add(b, w.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld));
      });
    };
    const keyObjs = new Set(); v.key.traverse((o) => keyObjs.add(o));
    const sq = new Set(); v.companion.group.traverse((o) => sq.add(o));
    let glass = null; v.caseRig.traverse((o) => { if (!glass && o.isMesh && o.renderOrder === 10 && o.material.uniforms && o.material.uniforms.uTint) glass = o; });
    const all = nb(), gl = nb(), isl = nb(), sqb = nb(), keyb = nb();
    meshBox(v.caseRig, all, (o) => keyObjs.has(o) || sq.has(o));
    if (glass) meshBox(glass, gl);
    meshBox(v.key, keyb);
    meshBox(v.companion.group, sqb, (o) => o.name && /shell/i.test(o.name) && false);
    // 岛面：地块边缘一圈（半径 RI = 7，盒子坐标 y = 0）
    const w = new T();
    for (let k = 0; k < 96; k++) { const a = k / 96 * Math.PI * 2; add(isl, v.caseRig.localToWorld(w.set(Math.cos(a) * 7, 0, Math.sin(a) * 7))); }
    const R = (b) => ({ x0: Math.round(b.x0), x1: Math.round(b.x1), y0: Math.round(b.y0), y1: Math.round(b.y1), w: Math.round(b.x1 - b.x0), h: Math.round(b.y1 - b.y0) });
    const dock = document.querySelector('#ui') ? [...document.querySelectorAll('#ui > *')].map((e) => { const r = e.getBoundingClientRect(); return r.width ? { id: e.id || e.className.split(' ')[0], top: Math.round(r.top), x0: Math.round(r.left), x1: Math.round(r.right) } : null; }).filter(Boolean) : [];
    return {
      dome: { name: D.name, H: D.H, BH: D.BH, BR: D.BR, Rs: D.Rs, c: D.c },
      cam: { pol: +v.cam.pol.toFixed(4), elev: +(90 - v.cam.pol * 180 / Math.PI).toFixed(2), dist: +v.cam.dist.toFixed(2) },
      caseBox: R(all), glass: R(gl), island: R(isl), squirrel: R(sqb), key: R(keyb), ui: dock,
      progs: v.ctx.renderer.info.programs.length, firstFramePrograms: v.firstFramePrograms, push: v.companion.hop.push,
    };
  });
  out[dev.n].errs = errs.slice(0, 5);
  await page.screenshot({ path: path.join(HERE, `m_${tag}_${dev.n}.png`) });
  await browser.close();
}
fs.writeFileSync(path.join(HERE, `measure_${tag}.json`), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out));
