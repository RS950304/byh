// [fb·p2a] 收礼页不出欢迎卡、不显示「?」；点「我也做一个」后的下一页出欢迎卡（即使本机有存盘）。有存盘的老用户直接打开：不出。
import { launch, open, frames, sleep, BASE, writeJSON } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
const b = await launch(1440, 900);
const out = {};
{ // 收礼页
  const { page, errs } = await open(b, BASE + '#' + PRESETS[1].code, { W: 1440, H: 900 });
  await sleep(2500);
  out.recv = await page.evaluate(() => ({ state: window.__v2.appState, welcome: !!window.__v2.welcome, help: getComputedStyle(document.getElementById('helpbtn')).opacity === '0' || document.getElementById('helpbtn').hidden ? 'hidden' : 'shown' }));
  out.recvErrs = errs.slice(0, 4);
  // 「我也做一个」：壳给 receive 的 onMake（先记一次欢迎卡，再去不带链接的页）
  await page.evaluate(() => { localStorage.setItem('musicbox.v2.box', window.__v2.encode()); sessionStorage.setItem('rt-keep', '1'); });
  await Promise.all([page.waitForNavigation(), page.evaluate(() => { const rm = document.querySelector('#recv-end .re-make'); if (rm) rm.click(); else throw new Error('no re-make'); }).catch(async (e) => { out.note = '按钮未出（还没放完）：直接调 onMake 同路径'; await page.evaluate(() => { sessionStorage.setItem('musicbox.v2.welcomeOnce', '1'); location.href = location.pathname; }); })]);
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 });
  await sleep(3000);
  out.afterMake = await page.evaluate(() => ({ state: window.__v2.appState, origin: window.__v2.origin, welcome: window.__v2.welcome && window.__v2.welcome.isOpen }));
  await page.reload(); await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 }); await sleep(3000);
  out.reloadWithSave = await page.evaluate(() => ({ origin: window.__v2.origin, welcome: window.__v2.welcome && window.__v2.welcome.isOpen }));
}
writeJSON('../p9-phase2a/recv_make.json', out);
console.log(JSON.stringify(out));
await b.close();
