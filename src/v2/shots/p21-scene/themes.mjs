// [scene·r2] 五个主题实拍：默认机位（14°）+ 上部空比 + 主题卡 + 着色器程序数
//   node src/v2/shots/p21-scene/themes.mjs [--phone] [--tag=before|after]   需要 dev 服务（5210）
//   → docs/第二批/场景/<tag>_<dev>_<id>.jpg、<tag>_<dev>_主题卡.jpg、<tag>_<dev>.json
//   上部空比 = （球顶 → 最高那件的顶）/（球顶 → 岛面），屏幕纵向量（和 F1 的 f1-themes.mjs 同一口径）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../../docs/第二批/场景');
fs.mkdirSync(OUT, { recursive: true });
const phone = process.argv.includes('--phone');
const tag = (process.argv.find((a) => a.startsWith('--tag=')) || '--tag=after').slice(6);
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const ev = (page, fn, a) => page.evaluate(fn, a);
const browser = await launch(W, H);
const { page, errs } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture', { phone, W, H });
const rep = { tag, dev: D, themes: {}, programs: {} };
rep.programs.first = await ev(page, () => window.__v2.ctx.renderer.info.programs.length);
await ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
const codesF = (process.argv.find((a) => a.startsWith('--codes=')) || '').slice(8), only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7);
let PRESETS = codesF ? JSON.parse(fs.readFileSync(codesF, 'utf8')) : await ev(page, () => window.__v2.presets.map((p) => ({ id: p.id, name: p.name, code: p.code })));
if (only) PRESETS = PRESETS.filter((p) => only.split(',').includes(p.id));
for (const P of PRESETS) {
  if (P.id === 'hearth' && process.argv.includes('--demo')) await ev(page, () => window.__v2.paintDemo(false));   // 示范盒现画（demo2.js），不用 presets 里存的编码
  else await ev(page, (c) => window.__v2.applyCode(c), P.code);
  await sleep(2600); await ev(page, () => window.__v2.resetView()); await ev(page, () => window.__v2.settle()); await sleep(1600);
  const m = await ev(page, async () => {
    const v = window.__v2;
    const T = await import('/node_modules/three/build/three.module.js');
    const { DOME } = await import('/lab/dome.js');
    const { BASE_TOP } = await import('/lab/terrain.js');
    const apex = BASE_TOP + (DOME.H || 0), g0 = v.terrain.height(0, 0);
    let top = -1e9, topKind = null, topAll = -1e9; const kinds = {};
    for (const p of v.props) {
      if (p.dying) continue;
      kinds[p.type] = (kinds[p.type] || 0) + 1;
      if (p.size && p.size.s !== 1) (kinds._sz = kinds._sz || []).push(p.type + ':' + p.size.s);
      const b = new T.Box3(); p.g.updateWorldMatrix(true, true); p.g.traverse((o) => { if (o.isMesh && !o.isSprite && o.geometry) b.union(new T.Box3().setFromObject(o, false)); });   // 只算实体网格（灯晕、星芒、烟这类精灵不算）
      if (!b.isEmpty() && b.max.y > top) { top = b.max.y; topKind = p.type; }
      const bA = new T.Box3().setFromObject(p.g); if (!bA.isEmpty()) topAll = Math.max(topAll, bA.max.y);   // F1 的口径：连精灵（灯晕、星芒、烟）一起算
    }
    const sc = (y) => { const q = new T.Vector3(0, y, 0).applyMatrix4(v.caseRig.matrixWorld); q.project(v.camera); return (1 - q.y) / 2 * innerHeight; };
    const ya = sc(apex), yt = sc(top), yg = sc(g0), yA = sc(topAll);
    const r = v.getResult();
    return { empty: +((yt - ya) / (yg - ya)).toFixed(3), emptyF1: +((yA - ya) / (yg - ya)).toFixed(3), topKind, kinds, reactions: r.reactions.map((x) => x.rid), wonders: r.wonders.map((w) => w.wid), cur: v.curScene ?? null };
  });
  rep.themes[P.id] = { name: P.name, ...m };
  console.log(D, tag, P.id, P.name, '上部空(实体)', m.empty, 'F1口径', m.emptyF1, m.topKind, JSON.stringify(m.kinds));
  await page.screenshot({ path: path.join(OUT, `${tag}_${D}_${P.id}.jpg`), type: 'jpeg', quality: 86 });
}
rep.programs.afterThemes = await ev(page, () => window.__v2.ctx.renderer.info.programs.length);
await ev(page, () => window.__v2.welcome.open('scene')); await sleep(2500);
await page.screenshot({ path: path.join(OUT, `${tag}_${D}_主题卡.jpg`), type: 'jpeg', quality: 84 });
rep.errs = errs.filter((e) => !/wish/.test(e)).slice(0, 8);
console.log(D, tag, 'programs', JSON.stringify(rep.programs), 'errs', rep.errs.length, JSON.stringify(rep.errs).slice(0, 600));
fs.writeFileSync(path.join(OUT, `${tag}_${D}.json`), JSON.stringify(rep, null, 1));
await browser.close();
