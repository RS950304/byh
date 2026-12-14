// [persona·v2] 16 型人格卡走查：两只不同的盒子开卡（离线句 → 模型句）、卡图原样存盘、小签文案、送礼成功页预告 peek()、程序数不涨。
//   node src/v2/shots/p10-persona16/shots.mjs [--phone]
// 需要 dev 服务（5210）+ 转发服务（5290，可选：没有就只看离线句）。产出：本目录 <dev>_*.jpg / card_*.png + report_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { launch, open, frames, sleep } from '../p3-ritual/_lib.mjs';
import { fileURLToPath } from 'node:url';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box; delete demo.codecV;
const P = (kind, step, rq) => ({ kind, step, rq, yaw: 0 });
const BOXES = {
  warm: encodeBox3({ ...demo, persona: null, props: [...demo.props, P('lamp', 5, 110), P('lamp', 13, 100), P('lamp', 21, 120), P('guest', 5, 118)] }),
  snow: encodeBox3({ ...demo, persona: null, props: Array.from({ length: 8 }, (_, i) => P(i % 2 ? 'star' : 'snowman', i * 4, 140)) }),
};
const ev = (page, fn, a) => page.evaluate(fn, a);
const report = { phone, boxes: {} };
const browser = await launch(W, H);
for (const [name, code] of Object.entries(BOXES)) {
  const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
  await ev(page, (c) => window.__v2.applyCode(c), code);
  await frames(page, 20); await sleep(2500);
  const prog0 = await ev(page, () => window.__v2.ctx.renderer.info.programs.length);
  const peek = await ev(page, () => window.__v2.persona.peek());
  await ev(page, () => window.__v2.persona.openCard());
  await page.waitForFunction(() => window.__v2.persona.state.open, { timeout: 15000 });
  await sleep(1200);
  const off = await ev(page, () => window.__v2.persona.state);
  await page.screenshot({ path: path.join(HERE, `${D}_${name}_offline.jpg`), type: 'jpeg', quality: 88 });
  let model = true;
  try { await page.waitForFunction(() => window.__v2.persona.state.source === 'model', { timeout: 14000, polling: 200 }); await sleep(1300); } catch (e) { model = false; }
  const st = await ev(page, () => window.__v2.persona.state);
  await page.screenshot({ path: path.join(HERE, `${D}_${name}_card.jpg`), type: 'jpeg', quality: 88 });
  if (!phone) {   // 卡图原样（存成图片拿到的那张）
    const b64 = await ev(page, async () => { const r = await fetch(window.__v2.persona.exportUrl); const b = await r.blob(); return await new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result.split(',')[1]); f.readAsDataURL(b); }); });
    fs.writeFileSync(path.join(HERE, `card_${name}.png`), Buffer.from(b64, 'base64'));
  }
  await ev(page, () => window.__v2.persona.turn(true)); await sleep(1300);
  await page.screenshot({ path: path.join(HERE, `${D}_${name}_bio.jpg`), type: 'jpeg', quality: 85 });
  await ev(page, () => window.__v2.persona.closeCard()); await sleep(600);
  const prog1 = await ev(page, () => window.__v2.ctx.renderer.info.programs.length);
  report.boxes[name] = { peek, offline: off, final: st, model, programs: [prog0, prog1], errs: errs.slice(0, 5) };
  await page.close();
}
// 不出卡的两种：示范盒原样（still）、只剩两件（few）
{
  const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
  const two = encodeBox3({ ...demo, persona: null, props: demo.props.slice(0, 2) });
  report.soft = {};
  for (const [k, c] of [['still', null], ['few', two]]) {
    if (c) await ev(page, (x) => window.__v2.applyCode(x), c);
    await frames(page, 8);
    report.soft[k] = await ev(page, () => window.__v2.persona.peek());
  }
  report.soft.errs = errs.slice(0, 5);
  await page.close();
}
await browser.close();
fs.writeFileSync(path.join(HERE, `report_${D}.json`), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1).slice(0, 3000));
