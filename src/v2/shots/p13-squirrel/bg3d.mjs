// 背景进 3D：6 种背景各截默认机位 + 俯视一点 + 推近 + 侧转。node bg3d.mjs [--phone]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const OUT = process.env.OUT, phone = process.argv.includes('--phone'), only = (process.argv.find((a) => a.startsWith('--bg=')) || '--bg=012345').slice(5);
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbbg3-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage(); await p.setViewport({ width: phone ? 390 : 1440, height: phone ? 844 : 900, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto('http://127.0.0.1:5210/v2.html?capture', { waitUntil: 'domcontentloaded' });
await p.waitForFunction('window.__v2 && window.__v2.ready && window.__boot.marks.revealed', { timeout: 120000, polling: 200 });
await p.evaluate(() => { const v = window.__v2; if (v.welcome) v.welcome.close(); document.querySelector('#ui').style.visibility = 'hidden'; });
const W8 = (ms) => new Promise((r) => setTimeout(r, ms));
const VIEWS = { a: null, b: { dpol: -0.22 }, c: { kd: 0.62 }, d: { daz: 0.9 } };
for (const i of only) {
  await p.evaluate((i) => { const v = window.__v2; v.setLook({ ...v.look, bg: +i }); }, i);
  await W8(2200);
  for (const [k, V] of Object.entries(VIEWS)) {
    await p.evaluate((V) => { const v = window.__v2; v.resetView(); if (V) { if (V.dpol) v.camGoal.pol += V.dpol; if (V.kd) v.camGoal.dist *= V.kd; if (V.daz) v.camGoal.az += V.daz; } }, V);
    await W8(2600);
    await p.screenshot({ path: `${OUT}/bg3_${phone ? 'p' : 'd'}${i}${k}.jpg`, type: 'jpeg', quality: 80 });
  }
}
console.log('errs', errs);
await b.close();
