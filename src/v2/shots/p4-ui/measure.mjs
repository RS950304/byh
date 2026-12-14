// [ui·r12] 量八音盒在屏上的大小（罩子 + 底座 + 钥匙的网格顶点投影）和界面面板的实际矩形。
//   node src/v2/shots/p4-ui/measure.mjs <标签>   → measure_<标签>.json + measure_<标签>_<dev>.jpg
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const tag = process.argv[2] || 'now';
const out = {};
for (const dev of [{ n: 'desk', W: 1440, H: 900, phone: false }, { n: 'phone', W: 390, H: 844, phone: true }]) {
  const browser = await launch(dev.W, dev.H);
  const { page, errs } = await open(browser, BASE + '?capture', { phone: dev.phone, W: dev.W, H: dev.H });
  await frames(page, 30); await sleep(2500);
  out[dev.n] = await page.evaluate(() => {
    const v = window.__v2, cam = v.camera, THREE_V = cam.position.constructor;
    const p = new THREE_V();
    const box = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 }, keyb = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
    const keyObjs = new Set(); v.key.traverse((o) => keyObjs.add(o));
    v.caseRig.updateMatrixWorld(true);
    v.caseRig.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || !o.visible || !o.geometry || !o.geometry.attributes.position) return;
      let vis = true; for (let q = o; q; q = q.parent) if (!q.visible || q.name === 'look-table') { vis = false; break; }
      if (!vis) return;
      const a = o.geometry.attributes.position, n = a.count, step = Math.max(1, Math.floor(n / 4000));
      const r = keyObjs.has(o) ? keyb : box;
      for (let i = 0; i < n; i += step) {
        p.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld).project(cam);
        if (p.z > 1) continue;
        const x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight;
        r.x0 = Math.min(r.x0, x); r.x1 = Math.max(r.x1, x); r.y0 = Math.min(r.y0, y); r.y1 = Math.max(r.y1, y);
      }
    });
    const R = (b) => ({ x0: Math.round(b.x0), x1: Math.round(b.x1), y0: Math.round(b.y0), y1: Math.round(b.y1), w: Math.round(b.x1 - b.x0), h: Math.round(b.y1 - b.y0) });
    const rect = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; };
    const panels = {};
    for (const e of document.querySelectorAll('#ui > *')) { const r = rect(e); if (r && r.w) panels[e.id || e.className.split(' ').slice(0, 2).join('.') || e.tagName] = r; }
    return { box: R(box), key: R(keyb), ui: rect(document.getElementById('ui')), panels, margins: v.camRig.margins(), progs: v.ctx.renderer.info.programs.length };
  });
  out[dev.n].errs = errs.slice(0, 5);
  await page.screenshot({ path: path.join(HERE, `measure_${tag}_${dev.n}.jpg`), type: 'jpeg', quality: 88 });
  await browser.close();
}
fs.writeFileSync(path.join(HERE, `measure_${tag}.json`), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
