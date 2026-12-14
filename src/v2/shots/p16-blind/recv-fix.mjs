// [blind·12-08] 收礼端三处小修的走查：读信不挡球 / 放歌时底部「正在唱」/ 听完的信笺点开放大
//   node src/v2/shots/p16-blind/recv-fix.mjs [--phone]   需要 dev 服务（5210）。产出：本目录 recv_<dev>_*.jpg
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const shot = (page, n) => page.screenshot({ path: path.join(HERE, `recv_${D}_${n}.jpg`), type: 'jpeg', quality: 86 });
const ev = (page, fn, a) => page.evaluate(fn, a);
const res = {};
const browser = await launch(W, H);
let code;
{
  const { page } = await open(browser, BASE + '?capture', { phone, W, H });
  await ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
  await ev(page, () => document.querySelector('[data-act="seal"]').click()); await sleep(2400);
  await ev(page, () => { const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea'); const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }; put(to, '小满'); put(tx, '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。'); put(fr, '阿树'); tx.blur(); });
  await ev(page, () => document.querySelector('#rt-write .rt-btn.main').click());
  await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 30000 });
  code = await ev(page, () => window.__v2.ritual.sealed.code);
  await page.close();
}
{
  const { page, errs } = await open(browser, `${BASE}?capture#${code}`, { phone, W, H });
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 }); await sleep(1500);
  const kp = await ev(page, () => window.__v2.keyScreen());
  await ev(page, () => window.__v2.ritual.unseal());
  await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 }); await sleep(600);
  await shot(page, '1_读信');
  res.read = await ev(page, () => {
    const s = document.querySelector('.rt-sheet.read').getBoundingClientRect();
    const v = window.__v2, T = v.camera; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    v.caseRig.traverseVisible((q) => { if (!q.isMesh || !q.geometry || !q.geometry.attributes.position) return; if (!q.geometry.boundingSphere) q.geometry.computeBoundingSphere(); const sc = q.getWorldScale(new (q.position.constructor)()); if (q.geometry.boundingSphere.radius * Math.max(sc.x, sc.y, sc.z) > 14) return;
      const pa = q.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 200)); for (let i = 0; i < pa.count; i += st) { const w = q.localToWorld(new (q.position.constructor)(pa.getX(i), pa.getY(i), pa.getZ(i))).project(T); if (w.z > 1) continue; const sx = (w.x + 1) / 2 * innerWidth, sy = (1 - w.y) / 2 * innerHeight; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); } });
    const hint = [...document.querySelectorAll('.rt-cap')].pop().getBoundingClientRect();
    return { sheet: [s.left, s.top, s.right, s.bottom].map(Math.round), box: [x0, y0, x1, y1].map(Math.round), hint: [hint.left, hint.top, hint.right, hint.bottom].map(Math.round), vh: innerHeight };
  });
  await ev(page, () => window.__v2.ritual.putAway()); await sleep(1600);
  await ev(page, () => window.__v2.autoWind());
  await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 20000 });
  await sleep(9000);
  await shot(page, '2_正在唱');
  res.now = await ev(page, () => { const n = document.querySelector('#recv-now'); const r = n.getBoundingClientRect(); return { on: n.classList.contains('on'), text: n.textContent, lit: n.querySelectorAll('.lit').length, dots: n.querySelectorAll('b').length, bar: n.querySelector('.rn-bar').style.transform, r: [r.left, r.top, r.right, r.bottom].map(Math.round) }; });
  await ev(page, () => window.__v2.stopSong()); await sleep(2200);
  res.after = await ev(page, () => ({ nowOn: document.querySelector('#recv-now').classList.contains('on'), end: document.querySelector('#recv-end').classList.contains('on') }));
  const lr = await ev(page, () => { const r = document.querySelector('#letter').getBoundingClientRect(); return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }; });
  if (phone) await page.touchscreen.tap(lr.x, lr.y); else await page.mouse.click(lr.x, lr.y);
  await sleep(800); await shot(page, '3_信放大');
  res.big = await ev(page, () => { const c = document.querySelector('#letter'); const r = c.getBoundingClientRect(); return { big: c.classList.contains('big'), r: [r.left, r.top, r.right, r.bottom].map(Math.round) }; });
  if (phone) await page.touchscreen.tap(20, 60); else await page.mouse.click(30, 60);
  await sleep(700);
  res.small = await ev(page, () => !document.querySelector('#letter').classList.contains('big'));
  res.errs = errs.filter((e) => !/favicon|wish/.test(e)).slice(0, 5);
  void kp;
}
console.log(D, JSON.stringify(res));
await browser.close();
