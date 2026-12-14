// [fb·p3] 明信片走查：封好 → 完成页「存成明信片」→ 面板 → 导出原图。
//   node src/v2/shots/p12-postcard/shots.mjs [--phone]   需要 dev 服务（5210）。产出：本目录 <dev>_<case>_*.jpg + report_<dev>.json
//   二维码可识别性另用 decode.py（OpenCV 的 wechat_qrcode = 微信的识别引擎）验。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = process.env.PC_BASE || 'http://127.0.0.1:5210/v2.html';
const P = (id) => PRESETS.find((p) => p.id === id).code;
const ONLY = process.argv.find((a) => a.startsWith('--only='));
const CASES0 = [
  { k: 'a', box: P('snowmen'), L: { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。小松鼠会一直陪着你。', from: '阿树' } },
  { k: 'b', box: P('pine'), L: { to: '亲爱的外婆和外公', text: '这一年辛苦啦。'.repeat(17).slice(0, 120), from: '你们最小的那个孙女' } },   // 名字顶满 + 信写满 = 最长链接
  { k: 'c', box: P('hearth'), L: { to: '', text: '圣诞快乐', from: '' } },
];
const CASES = ONLY ? CASES0.filter((c) => ONLY.slice(7).includes(c.k)) : CASES0;
const ev = (page, fn, a) => page.evaluate(fn, a);
const report = { phone, cases: {} };
const browser = await launch(W, H);
for (const C of CASES) {
  const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
  await ev(page, (c) => window.__v2.applyCode(c), C.box);
  await frames(page, 20); await sleep(3000);
  await ev(page, () => { const w = document.querySelector('#welcome, .wc'); if (w) w.remove(); });
  await page.click('[data-act="seal"]');
  await sleep(2600);
  await ev(page, (L) => { const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea'); const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }; put(to, L.to); put(tx, L.text); put(fr, L.from); tx.blur(); }, C.L);
  await sleep(500);
  await ev(page, () => document.querySelector('#rt-write .rt-btn.main').click());
  await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 30000 });
  await sleep(1800);
  await page.screenshot({ path: path.join(HERE, `${D}_${C.k}_1_完成页.jpg`), type: 'jpeg', quality: 88 });
  const row2 = await ev(page, () => [...document.querySelectorAll('#rt-done .rt-row2 .rt-btn, #rt-done .rt-foot2 .rt-link')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent, w: Math.round(r.width), h: Math.round(r.height), y: Math.round(r.y), wrap: b.scrollHeight > b.clientHeight + 2 }; }));
  await page.click('#rt-done .rt-pcb');
  await page.waitForFunction(() => document.querySelector('#pc-card.on img'), { timeout: 20000 });
  await sleep(700);
  await page.screenshot({ path: path.join(HERE, `${D}_${C.k}_2_明信片面板.jpg`), type: 'jpeg', quality: 88 });
  const out = await ev(page, async () => {
    const im = document.querySelector('#pc-card img');
    const b = await (await fetch(im.src)).blob();
    const buf = new Uint8Array(await b.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const a = document.querySelector('#pc-card a.pc-save');
    return { b64: btoa(s), nat: [im.naturalWidth, im.naturalHeight], bytes: buf.length, url: window.__v2.ritual.linkOf(window.__v2.ritual.sealed.code), dl: a ? a.download : null, hint: document.querySelector('#pc-card .pc-hint').textContent };
  });
  fs.writeFileSync(path.join(HERE, `${D}_${C.k}_postcard.jpg`), Buffer.from(out.b64, 'base64'));
  await ev(page, () => window.__v2.ritual.postcard.close());
  await sleep(600);
  const after = await ev(page, () => ({ done: document.querySelector('#rt-done').classList.contains('on'), pc: document.querySelector('#pc-card').classList.contains('on'), programs: window.__v2.ctx.renderer.info.programs.length }));
  report.cases[C.k] = { url: out.url, urlLen: out.url.length, nat: out.nat, bytes: out.bytes, dl: out.dl, hint: out.hint, row2, after, errs };
  console.log(D, C.k, 'len', out.url.length, 'img', out.nat.join('x'), Math.round(out.bytes / 1024) + 'KB', JSON.stringify(row2), JSON.stringify(after), errs.length ? 'ERRS ' + JSON.stringify(errs.slice(0, 3)) : '');
  await page.close();
}
fs.writeFileSync(path.join(HERE, `report_${D}.json`), JSON.stringify(report, null, 2));
await browser.close();
