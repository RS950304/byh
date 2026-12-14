// [p24·加载] 松鼠烘焙文件 vs 浏览器里现算：逐字节比对（node 里烘的 = Chrome 里算的）。
//   node src/v2/shots/p24-load/bake-check.mjs [--phone]    需要 dev 服务（5210）：页面带 ?sqbake=0（现算），再在同一页里取烘焙文件解开比
//   两款（电脑 hi / 手机 lo）都比；顺带比「用烘焙数据建的松鼠」和「现算建的」三块网格、撑点。产出：本目录 bake-check_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const browser = await launch(W, H);
const { page, errs } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture&sqbake=0', { phone, W, H });
const r = await page.evaluate(async () => {
  const sq = await import('/src/v2/companion/squirrel.js');
  const { loadN4D } = await import('/src/v2/companion/sculpt.js');
  const { decodeBake, diffBake } = await import('/src/v2/companion/bake.js');
  const n4d = await loadN4D();
  const out = { sqBake: window.__boot.sqBake, kinds: {} };
  for (const [k, low] of [['hi', false], ['lo', true]]) {
    const t0 = performance.now();
    const live = sq.squirrelGeo({ low, n4d });          // 这一页已经算过的那一款直接拿缓存；另一款现算
    const ms = performance.now() - t0;
    const buf = await (await fetch(`companion/squirrel-bake-${k}.bin`, { cache: 'no-store' })).arrayBuffer();
    const b = decodeBake(buf);
    const IG = { ignoreAttrs: ['aShell', 'aRest'] };     // 会动的那只挂壳毛时给共用的 body / head 加的两个属性（运行时才有，烘焙文件里本来就没有）
    const d = diffBake(live, b.data, '', IG);
    // 用烘焙数据建一只、用现算建一只：三块网格 + 撑点
    const mark = { baked: true }; sq.useSquirrelGeo(mark, low, b.data);
    const A = sq.buildSquirrel({ low, n4d }), B = sq.buildSquirrel({ low, n4d: mark });
    const d2 = [...['body', 'head', 'limbs'].flatMap((n) => diffBake(A.parts[n].geometry, B.parts[n].geometry, n, IG)), ...diffBake(A.skin.probes, B.skin.probes, 'probes')];
    out.kinds[k] = { verts: ['bodyGeo', 'headGeo', 'limbGeo'].map((n) => live[n].attributes.position.count), bytes: buf.byteLength, ver: b.ver, diff: d, diffBuilt: d2, computeMs: Math.round(ms) };
  }
  return out;
});
const ok = Object.values(r.kinds).every((k) => !k.diff.length && !k.diffBuilt.length) && !errs.length;
r.errors = errs;
fs.writeFileSync(path.join(HERE, `bake-check_${D}.json`), JSON.stringify(r, null, 1));
for (const [k, v] of Object.entries(r.kinds)) console.log(v.diff.length || v.diffBuilt.length ? 'FAIL' : 'ok  ', k, `顶点 ${v.verts.join('/')}`, `文件 ${(v.bytes / 1024).toFixed(0)} KB 版本 ${v.ver}`, v.diff.length ? JSON.stringify(v.diff.slice(0, 5)) : '几何逐字节相同', v.diffBuilt.length ? JSON.stringify(v.diffBuilt.slice(0, 5)) : '建出来的松鼠相同');
console.log(ok ? `${D} ALL OK` : `${D} FAIL`, '页面：', r.sqBake, errs.length ? JSON.stringify(errs.slice(0, 3)) : '');
await browser.close();
