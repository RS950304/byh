// [fb·12-08 五条] 第 5 条：收礼听歌时几种候选机位实拍（不改代码：直接设 camGoal，界面藏掉）
//   node src/v2/shots/p20-feedback/cams.mjs [--phone]   产出 docs/反馈五条方案/<dev>_F_*.jpg + cams_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../../docs/反馈五条方案');
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const ev = (page, fn, a) => page.evaluate(fn, a);
const browser = await launch(W, H);
const { page } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture', { phone, W, H });
await ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
await ev(page, (c) => window.__v2.applyCode(c), PRESETS.find((p) => p.id === 'pine').code);
await sleep(2500);
await ev(page, () => { const s = document.createElement('style'); s.textContent = '#ui, .dock, #hint, #toast, .pz-tag, #pz-tag, [id^="onb"], .onb { display: none !important; }'; document.head.appendChild(s); window.__v2.resetView(); });
await sleep(1800);
const wide = await ev(page, () => { const c = window.__v2.cam; return { az: c.az, pol: c.pol, dist: c.dist, target: c.target.toArray() }; });
const KA = await ev(page, () => window.__v2.KEY_AZ);
// 候选：name → { az, pol, dist, target }（盒子坐标；az 约定：方向 = (sin az, 0, cos az)）
const tgtAt = (r, a, y) => [r * Math.sin(a), y, r * Math.cos(a)];
const C = {
  '1_全景_现状': wide,
  '2_推近_第1圈末': { az: wide.az, pol: wide.pol - 0.08, dist: wide.dist * 0.72, target: [wide.target[0], wide.target[1] - 0.4, wide.target[2]] },
  '3_经线近景_第2圈': { az: KA - 0.55, pol: 1.36, dist: 13, target: tgtAt(3.6, KA - 0.3, 1.6) },
  '4_俯瞰_第3圈': { az: wide.az + 0.25, pol: 0.86, dist: wide.dist * 0.6, target: [0, 1.2, 0] },
};
const rec = { wide, KEY_AZ: KA, shots: {} };
for (const [n, c] of Object.entries(C)) {
  await ev(page, (c) => { const v = window.__v2; v.camGoal.az = c.az; v.camGoal.pol = c.pol; v.camGoal.dist = c.dist; v.camGoal.target.set(...c.target); }, c);
  await sleep(2200);
  rec.shots[n] = await ev(page, () => { const v = window.__v2, c = v.cam, p = v.camera.position; return { az: +c.az.toFixed(3), pol: +c.pol.toFixed(3), dist: +c.dist.toFixed(2), camR: +Math.hypot(p.x, p.y - 4.76, p.z).toFixed(2) }; });
  await page.screenshot({ path: path.join(OUT, `${D}_F${n}.jpg`), type: 'jpeg', quality: 84 });
}
fs.writeFileSync(path.join(OUT, `cams_${D}.json`), JSON.stringify(rec, null, 1));
console.log(D, JSON.stringify(rec.shots));
await browser.close();
