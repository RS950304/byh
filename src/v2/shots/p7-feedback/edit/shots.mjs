// p7 布置页反馈分析用截图（只读：不改源码）。node src/v2/shots/p7-feedback/edit/shots.mjs [--phone]
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const out = {};
const snap = (page, n) => page.screenshot({ path: path.join(HERE, `${D}_${n}.jpg`), type: 'jpeg', quality: 85 });
const b = await launch(W, H);
const { page, errs } = await open(b, BASE, { phone, W, H });
await frames(page, 30); await sleep(1500);
await snap(page, '00_首次进入');
out.programs = await page.evaluate(() => window.__v2.ctx.renderer.info.programs.length);
out.layout = await page.evaluate(() => {
  const r = (s) => { const e = document.querySelector(s); if (!e) return null; const q = e.getBoundingClientRect(); return { x: Math.round(q.left), y: Math.round(q.top), w: Math.round(q.width), h: Math.round(q.height) }; };
  const tabs = [...document.querySelectorAll('#ui .tab')].map((t) => ({ cat: t.dataset.cat, txt: t.textContent.trim(), hidden: t.hidden, ...r(`#ui .tab[data-cat="${t.dataset.cat}"]`) }));
  return { ui: r('#ui'), common: r('.pnl-common'), cats: r('.pnl-cats'), music: r('.pnl-music'), tabsBox: r('#ui .tabs'), tabs, lookHidden: document.querySelector('[data-act="look"]').hidden };
});
// 更多
await page.click('#morebtn'); await frames(page, 10); await sleep(400);
await snap(page, '01_更多');
// 外观卡
const lookVisible = await page.evaluate(() => !document.querySelector('[data-act="look"]').hidden);
if (lookVisible) { await page.click('#more [data-act="look"]'); await frames(page, 10); await sleep(500); await snap(page, '02_外观卡'); await page.keyboard.press('Escape'); await sleep(300); }
// 怎么玩
await page.click('#morebtn'); await sleep(300);
await page.click('#more [data-act="howto"]'); await frames(page, 10); await sleep(600);
await snap(page, '03_怎么玩'); await page.keyboard.press('Escape'); await sleep(400);
// 模拟 6 个页签（运行时克隆 DOM，不改源码）：看 390 宽会不会挤
out.sixTabs = await page.evaluate(() => {
  const box = document.querySelector('#ui .tabs'), t0 = box.querySelector('.tab');
  for (const [cat, nm] of [['look', '外观'], ['bg', '背景']]) { const c = t0.cloneNode(true); c.dataset.cat = cat; c.classList.remove('on'); c.querySelector('b') && (c.querySelector('b').textContent = nm); box.appendChild(c); }
  const tb = box.getBoundingClientRect();
  return { boxW: Math.round(tb.width), scrollW: box.scrollWidth, tabs: [...box.querySelectorAll('.tab')].map((t) => { const q = t.getBoundingClientRect(); const bb = t.querySelector('b'); return { txt: t.textContent.trim(), w: Math.round(q.width), textW: bb ? Math.round(bb.scrollWidth) : null, clipped: bb ? bb.scrollWidth > bb.clientWidth + 1 : null }; }) };
});
await frames(page, 6); await snap(page, '04_模拟六页签');
await page.evaluate(() => { for (const t of [...document.querySelectorAll('#ui .tabs .tab')].slice(4)) t.remove(); });
// 演出：点播放
await page.click('[data-act="play"]'); await sleep(3500); await frames(page, 10);
await snap(page, '05_演出中');
out.performing = await page.evaluate(() => ({ body: document.body.className, ui: (() => { const q = document.querySelector('#ui').getBoundingClientRect(); return { y: Math.round(q.top), h: Math.round(q.height), w: Math.round(q.width) }; })(), visibleBtns: [...document.querySelectorAll('#ui button')].filter((b) => b.offsetParent && getComputedStyle(b).opacity !== '0').map((b) => b.dataset.act || b.dataset.tool || b.id || b.className) }));
out.errs = errs.slice(0, 8);
fs.writeFileSync(path.join(HERE, `report_${D}.json`), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));
await b.close();
