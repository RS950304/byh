// 收礼页：读完收起后「拧一下钥匙」小签不压信笺、不压罩子。node src/v2/shots/p26-invite/probe.mjs [--phone]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const browser = await launch(W, H);
let code;
{
  const { page } = await open(browser, BASE + '?capture', { phone, W, H });
  await page.evaluate(() => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
  await page.evaluate((c) => window.__v2.applyCode(c), (PRESETS.find((p) => p.id === 'pine') || PRESETS[0]).code);
  await sleep(1500);
  code = await page.evaluate(() => { const v = window.__v2; v.setLetter({ to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。', from: '阿树' }); v.setFace(9); return v.encode(true); });
  await page.close();
}
const { page, errs } = await open(browser, `${BASE}?capture&ff=invite#${code}`, { phone, W, H });
await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 }); await sleep(1200);
await page.evaluate(() => window.__v2.ritual.unseal());
await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 }); await sleep(400);
await page.evaluate(() => window.__v2.ritual.putAway()); await sleep(3500);
const r = await page.evaluate(() => { const R = (id) => { const e = document.getElementById(id); if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), on: e.className }; }; return { invite: R('invite'), letter: R('letter') }; });
const a = r.invite, b = r.letter;
const overlap = a && b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
console.log(JSON.stringify(r));
console.log(overlap ? 'FAIL invite overlaps letter' : 'ok   invite clear of letter', '| errs', errs.filter((e) => !/favicon|WebSocket|405|wish/.test(e)).length);
await page.screenshot({ path: path.join(HERE, `invite_${D}.jpg`), type: 'jpeg', quality: 80 });
await browser.close();
