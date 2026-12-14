// D1 立件验收截图 + 数字。需要 dev 服务在 127.0.0.1:5210。
//   node lab/props/shoot-d1.mjs [输出目录=src/v2/shots/m2-D1] [--views a,b] [--perf] [--stall] [--noprecompile]
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const out = args[0] && !args[0].startsWith('--') ? args[0] : 'src/v2/shots/m2-D1';
const opt = (k) => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : '1') : null; };
const onlyNums = opt('perf') || opt('stall');
fs.mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--window-size=1920,1080'],
  protocolTimeout: 300000,
});
const errs = [];
const page = await browser.newPage();
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 400)); });
page.on('response', (r) => { if (r.status() >= 400) errs.push('http ' + r.status() + ' ' + r.url()); });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto(`http://127.0.0.1:5210/lab/props/closeup-d1.html?capture=1${opt('noprecompile') ? '&noprecompile=1' : ''}`, { waitUntil: 'load' });
try { await page.waitForFunction('window.__d1 && window.__d1.ready === true', { timeout: 60000 }); } catch (e) { console.log('未就绪', errs); await browser.close(); process.exit(1); }
const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const save = (name, dataUrl) => fs.writeFileSync(path.join(out, name), Buffer.from(dataUrl.split(',')[1], 'base64'));
await frames(10);
const report = { precompileMs: await page.evaluate(() => window.__d1.precompileMs) };

if (!onlyNums) {
  const views = opt('views') ? opt('views').split(',') : await page.evaluate(() => window.__d1.views);
  await page.evaluate(() => window.__d1.freeze(2.0));
  for (const v of views) {
    await page.evaluate((v) => window.__d1.setView(v), v);
    await frames(6);
    save(`close_${v}.jpg`, await page.evaluate(() => window.__d1.grab()));
  }
  // 24 像素剪影：正面、转 90°（星星平时朝相机，剪影里不转，转 90° 即侧身最坏情况）
  for (const [k, yaw, tag] of [['gift', 0, 'front'], ['gift', Math.PI / 2, 'side'], ['gift_open', 0, 'front'], ['star', 0, 'front'], ['star', 1.2, 'turned']]) {
    save(`sil_${k}_${tag}.png`, await page.evaluate((k, yaw) => window.__d1.silhouette(k, yaw), k, yaw));
  }
  await page.evaluate(() => window.__d1.freeze(null));
}
if (!onlyNums || opt('perf')) report.perf = await page.evaluate(() => window.__d1.perf());
if (!onlyNums || opt('stall')) {
  await page.evaluate(() => window.__d1.setView('lineup'));
  report.stall = [];
  for (const [k, n] of [['stone', 1], ['gift', 1], ['star', 1], ['gift_open', 1], ['lamp', 1], ['snowman', 1], ['stone', 12], ['gift', 12], ['star', 12], ['gift_open', 12]]) {
    report.stall.push(await page.evaluate((k, n) => window.__d1.stall(k, n), k, n));
  }
}
report.errors = errs;
console.log(JSON.stringify(report, null, 1));
fs.writeFileSync(path.join(out, `report${opt('noprecompile') ? '_noprecompile' : ''}.json`), JSON.stringify(report, null, 2));
await browser.close();
