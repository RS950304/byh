// [scene·r2] 看某一件的近景（迭代大件的造型用）：node closeup.mjs --kind=cottage [--demo | --code=<编码> | --codes=<json> --id=<主题>] [--dist=12] [--az=0] [--pol=1.32] [--out=名字]
//   → docs/第二批/场景/wip_近景_<名字>.jpg
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../../docs/第二批/场景');
const arg = (k, d = '') => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const W = 1440, H = 900;
const browser = await launch(W, H);
const { page, errs } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture', { W, H });
const ev = (fn, a) => page.evaluate(fn, a);
await ev(() => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
if (process.argv.includes('--demo')) await ev(() => window.__v2.paintDemo(false));
else if (arg('codes')) { const c = JSON.parse(fs.readFileSync(arg('codes'), 'utf8')).find((p) => p.id === arg('id')); await ev((c) => window.__v2.applyCode(c), c.code); }
else if (arg('code')) await ev((c) => window.__v2.applyCode(c), arg('code'));
await sleep(2500); await ev(() => window.__v2.settle());
const info = await ev(({ kind, dist, az, pol }) => {
  const v = window.__v2, p = v.props.find((q) => q.type === kind && !q.dying);
  if (!p) return null;
  const T = p.g.position.clone(); T.y += (p.g.userData.height || 1) * p.g.scale.y * 0.45;
  v.camGoal.target.copy(T); v.camGoal.dist = dist; if (az !== '') v.camGoal.az = v.cam.az + +az; if (pol !== '') v.camGoal.pol = +pol;
  return { x: p.x, z: p.z, size: p.size, scale: p.g.scale.toArray(), fit: p.fitScale };
}, { kind: arg('kind', 'cottage'), dist: +arg('dist', '12'), az: arg('az', ''), pol: arg('pol', '') });
await sleep(2200);
for (const s of ['#ui', '#dock', '.dock', '#toast', '#welcome']) await ev((s) => { for (const e of document.querySelectorAll(s)) e.style.visibility = 'hidden'; }, s);
const f = path.join(OUT, `wip_近景_${arg('out', arg('kind', 'cottage'))}.jpg`);
await page.screenshot({ path: f, type: 'jpeg', quality: 88 });
console.log(JSON.stringify(info), errs.slice(0, 4));
await browser.close();
