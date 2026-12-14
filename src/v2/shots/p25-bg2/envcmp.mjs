// [bg2·12-09] 环境反射（BG_CONF.env）候选对比：在 5210 页面里换到某个背景槽，再在运行时切 lab/luxe.js 的几种 ROOMS，截盒子特写。
//   node src/v2/shots/p25-bg2/envcmp.mjs <槽> <env1,env2,...>   产出 docs/背景二轮/接入/env/<槽>_<env>.jpg
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../../docs/背景二轮/接入/env'); fs.mkdirSync(OUT, { recursive: true });
const [slot, envs] = process.argv.slice(2);
const SLOTS = ['warm', 'snowfield', 'town', 'table', 'window', 'studio'];
const b = await launch(1440, 900);
const { page } = await open(b, 'http://127.0.0.1:5210/v2.html?capture', { W: 1440, H: 900 });
await page.evaluate(() => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
await page.evaluate((c) => window.__v2.applyCode(c), PRESETS.find((p) => p.id === 'pine').code); await sleep(2400);
await page.evaluate(() => window.__v2.resetView()); await sleep(1200);
await page.evaluate((bg) => { const v = window.__v2; v.setLook({ ...v.look, bg }, false); }, SLOTS.indexOf(slot)); await sleep(3500);
for (const e of envs.split(',')) {
  await page.evaluate(async (e) => { const m = await import('/lab/pedestal.js'); m.setCaseEnvKind(e); }, e);
  await sleep(1200);
  await page.screenshot({ path: path.join(OUT, `${slot}_${e}.jpg`), type: 'jpeg', quality: 90, clip: { x: 360, y: 0, width: 720, height: 740 } });
}
await b.close(); console.log('ok', slot, envs);
