// 手机上用手指拧钥匙（转一圈松手 / 点一下）→ 唱几圈 → 唱完人格小签出不出。node src/v2/shots/p27-persona-phone/wind.mjs [--tap]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep } from '../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const tap = process.argv.includes('--tap');
const W = 390, H = 844;
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box; delete demo.codecV;
const P = (kind, step, rq) => ({ kind, step, rq, yaw: 0 });
const code = encodeBox3({ ...demo, persona: null, props: [...demo.props, P('lamp', 5, 110), P('lamp', 13, 100), P('lamp', 21, 120), P('guest', 5, 118)] });
const browser = await launch(W, H);
const { page } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture', { phone: true, W, H });
const ev = (fn, a) => page.evaluate(fn, a);
await ev(() => { const v = window.__v2; if (v.welcome && v.welcome.close) v.welcome.close(); });
await ev((c) => window.__v2.applyCode(c), code);
await frames(page, 20); await sleep(2000);
await ev(() => { const v = window.__v2; window.__ev = []; v.bus.on('song:start', (e) => window.__ev.push(['start', e && e.laps])); v.bus.on('song:over', (e) => window.__ev.push(['over', e && e.why])); });
const k = await ev(() => window.__v2.keyScreen());
if (tap) { await page.touchscreen.tap(k.x, k.y); }
else {
  // 手指按住钥匙，绕钥匙转一整圈（半径 40px）松手——手机上自然的「拧一下」
  await page.touchscreen.touchStart(k.x, k.y);
  for (let i = 0; i <= 36; i++) { const a = (i / 36) * Math.PI * 2; await page.touchscreen.touchMove(k.x + 40 * Math.cos(a), k.y + 40 * Math.sin(a)); await sleep(16); }
  await page.touchscreen.touchEnd();
}
await sleep(1500);
console.log('started', JSON.stringify(await ev(() => window.__ev)));
await page.waitForFunction(() => window.__ev.some((e) => e[0] === 'over'), { timeout: 150000, polling: 500 });
await sleep(4500);
const st = await ev(() => ({ ev: window.__ev, tag: window.__v2.persona.state.tag, visitor: window.__v2.persona.visitor && window.__v2.persona.visitor.on }));
console.log(tap ? 'tap' : 'drag-one-circle', JSON.stringify(st));
await page.screenshot({ path: path.join(HERE, `after_${tap ? 'tap' : 'drag'}.jpg`), type: 'jpeg', quality: 80 });
await browser.close();
