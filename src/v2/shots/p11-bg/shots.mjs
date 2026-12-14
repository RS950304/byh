// [fb·p3] 6 种背景走查：每种背景在电脑 / 手机上各截一张（画好的背景图到了才截），程序数不涨，没有报错。
//   node src/v2/shots/p11-bg/shots.mjs [--phone] [--proc]（--proc：不等背景图，看程序垫底）
// 需要 dev 服务（5210）。产出：本目录 <dev>_<i>_<名>.jpg + report_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { launch, open, frames, sleep } from '../p3-ritual/_lib.mjs';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone'), proc = process.argv.includes('--proc');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const ORDER = [[0, 'warm'], [2, 'town'], [3, 'table'], [4, 'window'], [1, 'snowfield'], [5, 'studio']];
const ev = (page, fn, a) => page.evaluate(fn, a);
const browser = await launch(W, H);
const { page, errs } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture', { phone, W, H });
await frames(page, 20); await sleep(2500);
const report = { phone, programs: [], fails: [] };
page.on('requestfailed', (r) => report.fails.push(r.url()));
for (const [v, name] of ORDER) {
  await ev(page, (bg) => window.__v2.setLook({ ...window.__v2.look, bg }), v);
  await sleep(proc ? 300 : 1800);
  await frames(page, 12);
  report.programs.push([name, await ev(page, () => window.__v2.ctx.renderer.info.programs.length)]);
  await page.screenshot({ path: path.join(HERE, `${D}_${v}_${name}${proc ? '_proc' : ''}.jpg`), type: 'jpeg', quality: 86 });
}
report.errs = errs.slice(0, 8);
await browser.close();
fs.writeFileSync(path.join(HERE, `report_${D}.json`), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report));
