// 小住客（新狐狸）三处修改的对照图：node src/v2/shots/p1-look/fox.mjs <输出目录>
//   用 lab/props/d2.html 的单件特写台（同 lab/props/shoot-d2.mjs 的 fox_* 机位），外加头部正面 / 3/4 近景；然后拼一张 sheet.jpg
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const out = process.argv[2];
if (!out) { console.error('缺少输出目录'); process.exit(1); }
fs.mkdirSync(out, { recursive: true });
const HEAD = [0, 0.93, 0.12, 0.56, 0.56, 0.05, 1.1];
const BODY = [0, 0.6, 0.02, 1.25, 0.9, 0.05, 1.08];
const SHOTS = [
  ['1_front', { pose: 1, ear: 1 }, { frame: BODY }],
  ['2_34', { pose: 1, ear: 1 }, { yaw: -0.55, frame: BODY }],
  ['3_side', { pose: 1, ear: 1 }, { yaw: -1.4, frame: [0, 0.6, 0.02, 1.25, 1.0, 0.05, 1.08] }],
  ['4_head_front', { pose: 1, ear: 1 }, { yaw: 0, frame: HEAD }],
  ['5_head_34', { pose: 1, ear: 1 }, { yaw: -0.55, frame: HEAD }],
  ['6_head_side', { pose: 1, ear: 1 }, { yaw: -1.3, frame: HEAD }],
  ['7_curl', { pose: 0 }, { frame: [0.03, 0.2, 0.05, 0.5, 0.95, 0.35, 1.12] }],
  ['8_curl_front', { pose: 0 }, { yaw: 1.1, frame: [0.03, 0.2, 0.05, 0.5, 0.95, 0.35, 1.12] }],
];
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--window-size=1280,960'],
  protocolTimeout: 300000,
});
const errs = [];
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 960, deviceScaleFactor: 1 });
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errs.push(m.text().slice(0, 300)); });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/lab/props/d2.html', { waitUntil: 'load' });
await page.waitForFunction('window.__d2 && window.__d2.ready === true', { timeout: 120000 });
const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
await frames(5);
await page.evaluate(() => window.__d2.setTime(1.3));
for (const [name, st, opts] of SHOTS) {
  await page.evaluate((s, o) => window.__d2.show('guest', s, o), st, opts);
  await frames(3);
  const url = await page.evaluate(() => window.__d2.grab());
  fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from(url.split(',')[1], 'base64'));
}
await browser.close();
if (errs.length) console.log('errors', errs);
console.log('ok', out);
