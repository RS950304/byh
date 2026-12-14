// [fb·F1] 五个主题：默认机位实拍 + 最高件到球内高度 + 链接里的大小在罩里放不放得下（有没有被夹小）+ 「主题」卡
//   node src/v2/shots/p20-feedback/f1-themes.mjs [--phone]   需要 dev 服务（5210）→ docs/反馈五条方案/F1/<dev>_主题_*.jpg + themes_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
import { decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../../docs/反馈五条方案/F1');
fs.mkdirSync(OUT, { recursive: true });
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const ev = (page, fn, a) => page.evaluate(fn, a);
const browser = await launch(W, H);
const { page, errs } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture', { phone, W, H });
await ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
const rep = { themes: {}, checks: {} };
for (const P of PRESETS) {
  await ev(page, (c) => window.__v2.applyCode(c), P.code);
  await sleep(2600); await ev(page, () => window.__v2.resetView()); await ev(page, () => window.__v2.settle()); await sleep(1400);
  const m = await ev(page, async () => {
    const v = window.__v2;
    const T = await import('/node_modules/three/build/three.module.js');
    const { DOME } = await import('/lab/dome.js');
    const { BASE_TOP } = await import('/lab/terrain.js');
    const apex = BASE_TOP + (DOME.H || 0), g0 = v.terrain.height(0, 0);
    let top = -1e9; const sizes = [];
    for (const p of v.props) {
      if (p.dying) continue;
      const b = new T.Box3().setFromObject(p.g); if (!b.isEmpty()) top = Math.max(top, b.max.y);
      sizes.push({ kind: p.type, s: p.size ? p.size.s : 1 });
    }
    const sc = (y) => { const q = new T.Vector3(0, y, 0).applyMatrix4(v.caseRig.matrixWorld); q.project(v.camera); return (1 - q.y) / 2 * innerHeight; };
    const ya = sc(apex), yt = sc(top), yg = sc(g0);
    return { empty: +((yt - ya) / (yg - ya)).toFixed(2), sizes, cur: v.curScene ?? null };
  });
  const want = decodeBox3(P.code).box.props.map((q) => (q.size ? q.size.s : 1));
  const got = m.sizes.map((q) => q.s);
  m.clamped = want.map((w, i) => (Math.abs(w - (got[i] ?? 1)) > 0.01 ? { i, kind: m.sizes[i] && m.sizes[i].kind, want: w, got: got[i] } : null)).filter(Boolean);
  rep.themes[P.id] = { name: P.name, ...m };
  console.log(D, P.id, P.name, '上部空', m.empty, '被夹小', JSON.stringify(m.clamped));
  await page.screenshot({ path: path.join(OUT, `${D}_主题_${P.id}.jpg`), type: 'jpeg', quality: 84 });
}
await ev(page, () => window.__v2.welcome.open('scene')); await sleep(2500);
rep.card = await ev(page, () => ({ title: document.querySelector('#welcome .pcard-h span, .wc .pcard-h span')?.textContent || null, btn: document.querySelector('[data-act="scene"] .lb')?.textContent || null, names: [...document.querySelectorAll('.wc-pc[data-preset] .wc-nm')].map((e) => e.textContent), imgs: [...document.querySelectorAll('.wc-pc[data-preset] .wc-th')].map((e) => !!e.style.backgroundImage) }));
await page.screenshot({ path: path.join(OUT, `${D}_主题卡.jpg`), type: 'jpeg', quality: 84 });
rep.checks.card = rep.card.btn === '主题' && rep.card.names.length === 5 && rep.card.imgs.every(Boolean);
rep.checks.big = Object.entries(rep.themes).every(([id, t]) => id === 'hearth' || t.empty < 0.5);
rep.errs = errs.filter((e) => !/wish/.test(e)).slice(0, 8);
console.log(D, 'card', JSON.stringify(rep.card), 'checks', JSON.stringify(rep.checks), 'errs', rep.errs.length);
fs.writeFileSync(path.join(OUT, `themes_${D}.json`), JSON.stringify(rep, null, 1));
await browser.close();
