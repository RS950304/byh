// 首次进来（示范盒）+ 每个现成盒：小松鼠在不在、挂没挂上；放一首看它跳；截图
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const OUT = process.env.OUT, phone = process.argv.includes('--phone');
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbsqd-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage(); await p.setViewport({ width: phone ? 390 : 1440, height: phone ? 844 : 900, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto('http://127.0.0.1:5210/v2.html', { waitUntil: 'domcontentloaded' });
await p.waitForFunction('window.__v2 && window.__v2.ready && window.__boot.marks.revealed', { timeout: 120000, polling: 200 });
const W8 = (ms) => new Promise((r) => setTimeout(r, ms));
const st = () => p.evaluate(() => { const v = window.__v2; const sq = v.props.filter((q) => q.type === 'squirrel' && !q.dying); return { scene: v.curScene, n: sq.length, host: !!(v.companion && v.companion.host && sq[0] && v.companion.host === sq[0].g), programs: v.composer ? null : null }; });
console.log('first visit', await st());
await p.evaluate(() => { const v = window.__v2; if (v.welcome) v.welcome.close(); });
await W8(1500);
await p.screenshot({ path: `${OUT}/sqd_${phone ? 'p' : 'd'}_demo.jpg`, type: 'jpeg', quality: 85 });
for (const id of ['pine', 'snowmen', 'garden', 'study']) {
  await p.evaluate((id) => { const v = window.__v2; v.applyPreset(v.presets.find((q) => q.id === id)); }, id);
  await W8(2500);
  console.log(id, await st());
  await p.screenshot({ path: `${OUT}/sqd_${phone ? 'p' : 'd'}_${id}.jpg`, type: 'jpeg', quality: 85 });
}
await p.evaluate(() => window.__v2.autoWind());
await W8(9000);
console.log('hop', await p.evaluate(() => window.__v2.companion.hop));
await p.screenshot({ path: `${OUT}/sqd_${phone ? 'p' : 'd'}_play.jpg`, type: 'jpeg', quality: 85 });
console.log('errs', errs);
await b.close();
