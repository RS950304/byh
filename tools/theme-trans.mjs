// 换天气的过渡与耗时、夜空微动：node tools/theme-trans.mjs <输出目录>
import fs from 'node:fs'; import path from 'node:path'; import puppeteer from 'puppeteer-core';
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--no-proxy-server'], protocolTimeout: 300000 });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
page.on('pageerror', (e) => console.log('pageerror', e.stack));
await page.goto('http://127.0.0.1:5210/lookdev.html?capture=1&quality=low&empty=1', { waitUntil: 'load' });
await page.waitForFunction('window.__mb && window.__mb.ready === true', { timeout: 60000 });
const r = await page.evaluate(() => {
  const mb = window.__mb, w = mb.world, ms = {}, imgs = [];
  const time = (k, f) => { const t0 = performance.now(); f(); ms[k] = +(performance.now() - t0).toFixed(1); };
  mb.setTime(10);
  for (const i of [1, 2, 3, 0]) time('冷 ' + i, () => w.setTheme(i, { animate: false }));
  for (const i of [1, 2, 3, 0]) time('热 ' + i, () => w.setTheme(i, { animate: false }));
  const ret = w.setTheme(2); time('动画起帧 3', () => w.setTheme(3));
  w.setTheme(0, { animate: false }); mb.setTime(20); imgs.push(mb.grab());
  w.setTheme(2); for (const d of [0.2, 0.4, 0.6, 0.85]) { mb.setTime(20 + d); imgs.push(mb.grab()); }
  const set = (th) => { w.setTheme(th, { animate: false }); };
  set(0); const sky = []; const starts = []; let last = -1;
  for (let t = 0; t < 60; t += 0.05) { w.update(0, t); if (w.night.last !== last) { last = w.night.last; starts.push(+last.toFixed(2)); } }
  for (const t of [0, 1.2, 2.4, 3.6]) { mb.setTime(starts[3] + 0.5 + t - 1.2); sky.push(mb.grab()); }
  return { ms, ret, imgs, sky, starts };
});
[...r.imgs.map((x, i) => ['trans' + i, x]), ...r.sky.map((x, i) => ['sky' + i, x])].forEach(([n, x]) => fs.writeFileSync(path.join(out, n + '.jpg'), Buffer.from(x.split(',')[1], 'base64')));
console.log(JSON.stringify(r.ms), JSON.stringify(r.ret), 'meteors', JSON.stringify(r.starts), '间隔', r.starts.slice(1).map((x, i) => +(x - r.starts[i]).toFixed(1)).join(' '));
await browser.close();
