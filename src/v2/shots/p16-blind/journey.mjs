// [blind·12-08] 盲评材料：用线上地址按真实用户的路子走一遍（首开 → 怎么玩 → 换景 → 动手 → 拧满听一首 → 人格 → 写信封存 → 收礼）
//   node src/v2/shots/p16-blind/journey.mjs [--phone] [--base=URL]   产出：<pack>/<dev>/NN_*.jpg + steps_<dev>.json（中性说明）
import fs from 'node:fs';
import path from 'node:path';
import { launch, sleep } from '../p3-ritual/_lib.mjs';
const phone = process.argv.includes('--phone');
const BASE = (process.argv.find((a) => a.startsWith('--base=')) || '--base=https://shenqili.github.io/byh/').slice(7);
const OUT = path.join(process.env.MB_PACK || 'D:/moyu/musicbox/docs/blind-review/pack', phone ? 'phone' : 'desktop');
fs.mkdirSync(OUT, { recursive: true });
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const steps = []; let n = 0;
const errs = [];
const browser = await launch(W, H);
async function newPage() {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text().slice(0, 200)); });
  page.on('dialog', (d) => d.dismiss());
  return page;
}
const ev = (page, fn, a) => page.evaluate(fn, a);
async function shot(page, name, note) {
  const f = `${String(++n).padStart(2, '0')}_${name}.jpg`;
  await page.screenshot({ path: path.join(OUT, f), type: 'jpeg', quality: 86 });
  steps.push({ file: f, note });
}
async function tap(page, x, y) { if (phone) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); }
async function drag(page, pts) {
  if (phone) { await page.touchscreen.touchStart(pts[0][0], pts[0][1]); for (const [x, y] of pts.slice(1)) { await page.touchscreen.touchMove(x, y); await sleep(30); } await page.touchscreen.touchEnd(); }
  else { await page.mouse.move(pts[0][0], pts[0][1]); await page.mouse.down(); for (const [x, y] of pts.slice(1)) { await page.mouse.move(x, y, { steps: 3 }); await sleep(20); } await page.mouse.up(); }
}
const clickSel = (page, sel) => ev(page, (s) => { const e = document.querySelector(s); if (e) e.click(); return !!e; }, sel);

// ———— 送礼的一方 ————
let code = null;
{
  const page = await newPage();
  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await sleep(1500); await shot(page, '首开_1.5秒', '第一次打开链接，1.5 秒时看到的');
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 });
  const tReady = Date.now() - t0;
  await sleep(1800); await shot(page, '首开_就绪', `页面可以操作了（本机网络约 ${(tReady / 1000).toFixed(1)} 秒）`);
  await ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
  await sleep(1200); await shot(page, '默认盒子', '关掉开场卡片后的默认盒子');
  await clickSel(page, '#helpbtn'); await sleep(2600); await shot(page, '怎么玩', '点右上角「?」');
  await ev(page, () => window.__v2.howto && window.__v2.howto.close()); await sleep(500);
  await clickSel(page, '[data-act="scene"]'); await sleep(3000); await shot(page, '换景面板', '点「换景」');
  const presets = await ev(page, () => [...document.querySelectorAll('.wc-pc[data-preset]')].map((b) => b.dataset.preset));
  if (presets[1]) { await clickSel(page, `.wc-pc[data-preset="${presets[1]}"]`); await sleep(3500); await shot(page, '套用现成盒子', '在换景里挑了第二个现成的盒子'); }
  // 动手：刷草、放一盏灯
  await clickSel(page, '[data-tool="grass"]'); await sleep(600); await shot(page, '选了草笔刷', '在下方卡片里选「草」');
  const cx = W / 2, cy = H * (phone ? 0.42 : 0.55), r = phone ? 40 : 90;
  await drag(page, Array.from({ length: 14 }, (_, i) => [cx - r + (2 * r * i) / 13, cy + Math.sin(i / 2) * r * 0.25]));
  await sleep(1800); await shot(page, '刷了一笔草', '在盒子里横着刷了一笔');
  await clickSel(page, '[data-tool="lamp"]'); await sleep(400);
  await drag(page, [[cx + r * 0.3, cy - r * 0.3], [cx + r * 0.32, cy - r * 0.32]]);
  await sleep(1500); await shot(page, '放了小灯', '选「小灯」点了一下盒子里');
  await clickSel(page, '[data-tool="look"]');
  // 拧满听一首
  await clickSel(page, '#playbtn');
  const tp = Date.now();
  for (let k = 0; k < 40; k++) {
    await sleep(k === 0 ? 2000 : 6000);
    const st = await ev(page, () => ({ m: window.__v2.music && window.__v2.music.state, v: window.__v2.persona.visitor }));
    await shot(page, `播放_${Math.round((Date.now() - tp) / 1000)}秒`, `点播放后 ${Math.round((Date.now() - tp) / 1000)} 秒`);
    if (st.v && st.v.ready) break;
    if (st.m === 'idle' && k > 3) { await sleep(2500); await shot(page, '曲终', '曲子放完'); break; }
  }
  await sleep(1500);
  const vis = await ev(page, () => window.__v2.persona.visitor);
  if (vis && vis.rect) {
    await shot(page, '曲终_出现小人', '曲子放完后');
    const r2 = vis.rect; await tap(page, (r2.x0 + r2.x1) / 2, (r2.y0 + r2.y1) / 2);
    for (const [ms, nm] of [[400, '卡片_1'], [1000, '卡片_2'], [1500, '卡片_3'], [2500, '卡片_4']]) { await sleep(ms); await shot(page, nm, '点了桌上的小人'); }
    await ev(page, () => window.__v2.persona.turn(true));
    try { await page.waitForFunction(() => window.__v2.persona.state.source === 'model', { timeout: 15000, polling: 300 }); } catch (e) { /* */ }
    await sleep(1600); await shot(page, '卡片_背面', '点「翻过来看看」');
    await ev(page, () => { window.__v2.persona.turn(false); window.__v2.persona.closeCard(); }); await sleep(1000);
  }
  // 写信封存
  await clickSel(page, '[data-act="seal"]'); await sleep(2600);
  await shot(page, '写信页_空', '点「写信封存」');
  await ev(page, () => { const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea'); const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }; put(to, '小满'); put(tx, '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。'); put(fr, '阿树'); tx.blur(); });
  await sleep(700); await shot(page, '写信页_写好', '写好收信人、信和落款');
  await clickSel(page, '#rt-write .rt-btn.main');
  for (const ms of [700, 900, 1200]) { await sleep(ms); await shot(page, '封存中', '点了封存'); }
  await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 30000 });
  await sleep(1800); await shot(page, '封好_送礼页', '封好之后');
  code = await ev(page, () => window.__v2.ritual.sealed.code);
  await page.close();
}
// ———— 收礼的一方 ————
{
  const page = await newPage();
  await page.goto(`${BASE}#${code}`, { waitUntil: 'domcontentloaded' });
  await sleep(1500); await shot(page, '收礼_1.5秒', '收到的人点开礼物链接，1.5 秒');
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 });
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 });
  await sleep(2000); await shot(page, '收礼_首屏', '收礼页可以操作了');
  const kp = await ev(page, () => window.__v2.keyScreen());
  await tap(page, kp.x, kp.y); await sleep(1500); await shot(page, '收礼_拆信', '点了钥匙 / 信封');
  await sleep(1500); await shot(page, '收礼_读信', '');
  await ev(page, () => { const s = document.querySelector('.rt-sheet.read'); if (s) s.click(); }); await sleep(1800);
  await shot(page, '收礼_信收起', '点了一下信');
  const kp2 = await ev(page, () => window.__v2.keyScreen());
  await tap(page, kp2.x, kp2.y);
  const tp = Date.now();
  for (let k = 0; k < 30; k++) {
    await sleep(k === 0 ? 2500 : 8000);
    const st = await ev(page, () => window.__v2.music && window.__v2.music.state);
    await shot(page, `收礼_播放_${Math.round((Date.now() - tp) / 1000)}秒`, `点钥匙后 ${Math.round((Date.now() - tp) / 1000)} 秒`);
    if (st === 'idle' && k > 2) break;
  }
  await sleep(2500); await shot(page, '收礼_听完', '曲子放完');
  await page.close();
}
fs.writeFileSync(path.join(OUT, 'steps.json'), JSON.stringify({ viewport: [W, H], steps, errs: errs.slice(0, 20) }, null, 1));
console.log(phone ? 'phone' : 'desktop', steps.length, 'shots', 'errs', errs.length, JSON.stringify(errs.slice(0, 5)));
await browser.close();
