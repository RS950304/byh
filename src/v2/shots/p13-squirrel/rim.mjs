// 底座唇边宽度对照：node rim.mjs <rim...>（每个值一张，电脑 + 手机）
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const OUT = process.env.OUT, rims = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbrim-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'] });
for (const phone of [false, true]) for (const r of rims) {
  const p = await b.newPage(); await p.setViewport({ width: phone ? 390 : 1440, height: phone ? 844 : 900, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://127.0.0.1:5210/v2.html?capture&rim=${r}`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction('window.__v2 && window.__v2.ready && window.__boot.marks.revealed', { timeout: 120000, polling: 200 });
  await p.evaluate(() => { const v = window.__v2; if (v.welcome) v.welcome.close(); });
  await new Promise((res) => setTimeout(res, 2500));
  await p.screenshot({ path: `${OUT}/rim_${phone ? 'p' : 'd'}_${r}.jpg`, type: 'jpeg', quality: 85 });
  if (errs.length) console.log(r, errs);
  await p.close();
}
await b.close();
