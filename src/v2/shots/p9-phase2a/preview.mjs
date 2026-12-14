// 每个现成盒在默认机位下的样子（电脑 1440 / 手机 390）：node preview.mjs [--phone] [id...]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const ids = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const b = await launch(W, H);
const { page, errs } = await open(b, BASE + '?capture', { phone, W, H });
await frames(page, 20); await sleep(2500);
for (const p of PRESETS) {
  if (ids.length && !ids.includes(p.id)) continue;
  await page.evaluate((c) => { window.__v2.applyCode(c); window.__v2.resetView(); }, p.code);
  await frames(page, 90); await sleep(1500);
  const info = await page.evaluate(() => ({ progs: window.__v2.ctx.renderer.info.programs.length, props: window.__v2.props.filter((q) => !q.dying).length }));
  await page.screenshot({ path: path.join(HERE, `preset_${phone ? 'phone' : 'desk'}_${p.id}.jpg`), type: 'jpeg', quality: 82 });
  console.log(p.id, JSON.stringify(info));
}
console.log('errs', JSON.stringify(errs.slice(0, 6)));
await b.close();
