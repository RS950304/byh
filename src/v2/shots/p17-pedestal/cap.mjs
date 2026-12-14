// [p17] 底座 / 铃排工艺：改前改后同一套截图 + 数字（程序数、三角形、钥匙与蜡印落点）
//   node src/v2/shots/p17-pedestal/cap.mjs <label> [--phone]
// 产出：本目录 <label>_<dev>_NN_*.jpg + <label>_<dev>.json。需要 dev 服务（5210）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const label = process.argv[2] || 'x';
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const out = (n) => path.join(HERE, `${label}_${D}_${n}.jpg`);
const ev = (page, fn, a) => page.evaluate(fn, a);
const LETTER = { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。', from: '阿树' };

const browser = await launch(W, H);
const rep = { label, phone };
try {
  const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
  await frames(page, 20); await sleep(3500);
  await ev(page, () => { const w = document.querySelector('#welcome, .wc'); if (w) w.remove(); });
  Object.assign(rep, await ev(page, () => {
    const v = window.__v2, base = v.key.parent;
    let tris = 0;
    base.traverse((o) => { if (o.isMesh && o.geometry) { const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); } });
    const bells = v.scene.getObjectByName('beadBells');
    let bellTris = 0; bells && bells.traverse((o) => { if (o.isMesh) { const g = o.geometry; bellTris += (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); } });
    return { programsAfterFrame1: window.__boot.programsAfterFrame1, programsNow: v.ctx.renderer.info.programs.length, sceneTris: v.stats().triangles, baseTris: tris, bellTris, keyFit: v.key.userData.fit || v.key.parent.userData.key.userData.fit };
  }));
  await page.screenshot({ path: out('01_全景'), type: 'jpeg', quality: 90 });
  const bb = await ev(page, () => {
    const v = window.__v2, T = v.camera, base = v.key.parent;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    base.traverseVisible((q) => {
      if (!q.isMesh || q.userData.contactShadow) return;
      const pa = q.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 400));
      for (let i = 0; i < pa.count; i += st) { const w = q.localToWorld(new (q.position.constructor)(pa.getX(i), pa.getY(i), pa.getZ(i))).project(T); const sx = (w.x + 1) / 2 * innerWidth, sy = (1 - w.y) / 2 * innerHeight; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
    });
    return { x0, x1, y0, y1 };
  });
  rep.baseBox = bb;
  const cx = Math.max(0, bb.x0 - 20), cy = Math.max(0, bb.y0 - 10);
  await page.screenshot({ path: out('02_底座特写'), type: 'jpeg', quality: 92, clip: { x: cx, y: cy, width: Math.min(W - cx, bb.x1 - bb.x0 + 40), height: Math.min(H - cy, bb.y1 - bb.y0 + 30), scale: phone ? 1 : 2 } });
  // 播放
  await ev(page, () => window.__v2.autoWind());
  await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 20000 });
  await sleep(phone ? 9000 : 8000);
  await page.screenshot({ path: out('03_播放'), type: 'jpeg', quality: 90 });
  await sleep(1200);
  await page.screenshot({ path: out('03b_播放'), type: 'jpeg', quality: 90 });
  await ev(page, () => window.__v2.stopSong());
  await page.waitForFunction(() => window.__v2.music.state === 'idle', { timeout: 30000 });
  await sleep(1500);
  // 封存
  await page.click('[data-act="seal"]');
  await sleep(2600);
  await ev(page, (L) => { const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea'); const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }; put(to, L.to); put(tx, L.text); put(fr, L.from); tx.blur(); }, LETTER);
  await sleep(500);
  await ev(page, () => document.querySelector('#rt-write .rt-btn.main').click());
  await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 30000 });
  await sleep(1800);
  await ev(page, () => window.__v2.ritual.hideDone && window.__v2.ritual.hideDone());
  await sleep(900);
  const seal = await ev(page, () => {
    const v = window.__v2, s = v.scene.getObjectByName('ritual-seal-slot');
    return { ...v.ritual.sealScreen(), fit: s && s.userData.fit, local: s && s.position.toArray().map((x) => +x.toFixed(3)) };
  });
  rep.seal = seal;
  await page.screenshot({ path: out('04_封存后'), type: 'jpeg', quality: 90 });
  const sw = phone ? 160 : 260, sh = phone ? 120 : 190;
  await page.screenshot({ path: out('05_蜡印特写'), type: 'jpeg', quality: 92, clip: { x: Math.max(0, seal.x - sw / 2), y: Math.max(0, seal.y - sh / 2), width: sw, height: sh, scale: phone ? 1.5 : 2 } });
  rep.errs = errs.slice(0, 10);
  await page.close();
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(HERE, `${label}_${D}.json`), JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep));
