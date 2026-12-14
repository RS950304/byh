// [bg2·12-09] 接入前后对照（真实代码路径，不换贴图）：六个背景槽各截 做礼物 / 收礼首屏 / 听歌近景（收礼拧满后的经线近景），外加背景页签。
//   node src/v2/shots/p25-bg2/merge.mjs --tag=before|after [--phone] [--only=warm,town]
//   做礼物：节日大松示范盒 + setLook 换槽，等大图（不是 BG_LQ 小图）到了再截。收礼：同一只盒子按槽 encode 成链接再打开。
//   产出：docs/背景二轮/接入/<tag>/<desk|phone>_<槽>_<make|recv|listen>.jpg、<dev>_tab.jpg + report_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const TAG = (process.argv.find((a) => a.startsWith('--tag=')) || '--tag=after').slice(6);
const phone = process.argv.includes('--phone');
const only = ((process.argv.find((a) => a.startsWith('--only=')) || '').slice(7)).split(',').filter(Boolean);
const OUT = path.join(ROOT, 'docs/背景二轮/接入', TAG); fs.mkdirSync(OUT, { recursive: true });
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const SLOTS = ['warm', 'snowfield', 'town', 'table', 'window', 'studio'];   // = contract.js LOOK_BGS（下标 = 链接里的槽号）
const ev = (page, fn, a) => page.evaluate(fn, a);
const shot = (page, n) => page.screenshot({ path: path.join(OUT, `${D}_${n}.jpg`), type: 'jpeg', quality: 86 });
const bigBg = (page) => page.waitForFunction(() => { let w = 0; window.__v2.scene.traverse((o) => { const u = o.material && o.material.uniforms; if (u && u.uBgTex && u.uBgTex.value && u.uBgTex.value.image) w = Math.max(w, u.uBgTex.value.image.width || 0); }); return w >= 900; }, { timeout: 30000 }).then(() => true, () => false);
const rep = { tag: TAG, dev: D, slots: {}, errs: [] };
const browser = await launch(W, H);
const codes = {};
{
  const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
  await ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
  await ev(page, (c) => window.__v2.applyCode(c), (PRESETS.find((p) => p.id === 'pine') || PRESETS[0]).code);
  await sleep(2400); await ev(page, () => window.__v2.resetView()); await sleep(1600);
  for (const s of SLOTS) {
    if (only.length && !only.includes(s)) continue;
    await ev(page, (bg) => { const v = window.__v2; v.setLook({ ...v.look, bg }); }, SLOTS.indexOf(s));
    const big = await bigBg(page); await sleep(900);
    await shot(page, `${s}_make`);
    codes[s] = await ev(page, () => { const v = window.__v2; v.setLetter({ to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。', from: '阿树' }); v.setFace(9); return v.encode(true); });
    rep.slots[s] = { bigMake: big };
  }
  // 背景页签
  await ev(page, () => document.querySelector('#ui .tab[data-cat="bg"]').click()); await sleep(2500);
  const r = await ev(page, () => { const cs = [...document.querySelectorAll('#ui .pc[data-cat="bg"]')].map((e) => e.getBoundingClientRect()); return { x0: Math.min(...cs.map((c) => c.left)), x1: Math.max(...cs.map((c) => c.right)), y0: Math.min(...cs.map((c) => c.top)), y1: Math.max(...cs.map((c) => c.bottom)) }; });
  await page.screenshot({ path: path.join(OUT, `${D}_tab.jpg`), type: 'jpeg', quality: 92, clip: { x: Math.max(0, r.x0 - 14), y: Math.max(0, r.y0 - 60), width: Math.min(W - Math.max(0, r.x0 - 14), r.x1 - r.x0 + 28), height: r.y1 - r.y0 + 74 } });
  rep.errs.push(...errs.slice(0, 5));
  await page.close();
}
for (const s of Object.keys(codes)) {
  const { page, errs } = await open(browser, `${BASE}?capture#${codes[s]}`, { phone, W, H });
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 });
  rep.slots[s].bigRecv = await bigBg(page); await sleep(1800);
  await shot(page, `${s}_recv`);
  await ev(page, () => window.__v2.ritual.unseal());
  await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 }); await sleep(400);
  await ev(page, () => window.__v2.ritual.putAway()); await sleep(1800);
  await ev(page, () => window.__v2.autoWind());
  const t0 = Date.now(); let got = false;
  while (Date.now() - t0 < 90000) {
    await sleep(400);
    const k = await ev(page, () => { const r = window.__v2.camDir.recv; return r ? r.kind : null; });
    if (k === 'meridian') { await sleep(2600); await shot(page, `${s}_listen`); got = true; break; }
  }
  rep.slots[s].listen = got;
  rep.errs.push(...errs.filter((e) => !/favicon/.test(e)).slice(0, 5));
  await page.close();
}
rep.progs = null;
fs.writeFileSync(path.join(OUT, `report_${D}.json`), JSON.stringify(rep, null, 1));
await browser.close();
console.log('done', TAG, D, JSON.stringify(rep.slots), JSON.stringify(rep.errs.slice(0, 6)));
