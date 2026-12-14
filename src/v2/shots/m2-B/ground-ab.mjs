// B 线像素对比（同一时刻 A/B）：同一个浏览器里同时开三页——原版 orig、当前 new、原版再开一次（底噪），
// 都用假时钟 + 定种子随机数停在第 N 帧，截 PNG，逐像素比对。别的线同时在改 shade.js / dome.js / main.js 也不影响结论。
//   sh src/v2/shots/m2-B/sync-ab.sh            （把当前 B 线三个文件快照进 new/）
//   node src/v2/shots/m2-B/ground-ab.mjs [lab|v2] [--frames 150] [--b new|new-off]
// 原版在 src/v2/shots/m2-B/orig/（B 线开工前的 lab/terrain.js、lab/water.js、src/v2/data/grid.js）。
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const which = args[0] && !args[0].startsWith('--') ? args[0] : 'lab';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const N = +opt('frames', 150), W = 1920, H = 1080;
const B = opt('b', 'new');   // 对照组：new（当前代码）或 new-off（当前代码、新功能全关）
const URLS = {
  lab: ['http://127.0.0.1:5210/lab/brush.html?capture=1', 'window.__lab && window.__lab.ready === true', '#ui,#hint{display:none!important}', '__lab'],
  v2: ['http://127.0.0.1:5210/v2.html?capture=1', 'window.__v2 && window.__v2.ready === true', '#hint,#toast{display:none!important}', '__v2'],
};
const [url, ready, css, api] = URLS[which];
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`], protocolTimeout: 300000,
});
const MAP = { '/lab/terrain.js': 'terrain', '/lab/water.js': 'water', '/src/v2/data/grid.js': 'grid' };
async function shoot(variant, out) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H });
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = new URL(req.url()), k = MAP[u.pathname];
    if (!k) return req.continue();
    req.respond({ status: 200, contentType: 'application/javascript', body: `export * from '/src/v2/shots/m2-B/${variant}/${k}.js';` });
  });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.evaluateOnNewDocument((N) => {
    try { localStorage.clear(); } catch (e) { /* */ }
    window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
    let s = 12345; Math.random = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    let fake = 0, frames = 0, last = -1;
    performance.now = () => fake; Date.now = () => 1.7e12 + fake;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf((ts) => {
      if (ts !== last) { last = ts; frames++; fake += 1000 / 60; }
      if (frames > N) return;
      cb(fake);
    });
    window.__det = { get frames() { return frames; } };
  }, N);
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(ready, { timeout: 120000, polling: 200 });
  await page.addStyleTag({ content: css });
  await page.waitForFunction((N) => window.__det.frames > N, { timeout: 180000, polling: 200 }, N);
  await new Promise((r) => setTimeout(r, 300));
  // 确认拦截生效：原版地形没有 L0，新版有
  const hasL0 = await page.evaluate((api) => !!(window[api] && window[api].terrain && window[api].terrain.L0), api);
  await page.screenshot({ path: out, type: 'png' });
  await page.close();
  return { variant, hasL0, errs: errs.slice(0, 3) };
}
const D = path.join(here, 'pixel');
const res = await Promise.all([
  shoot('orig', path.join(D, `ab_${which}_orig.png`)),
  shoot(B, path.join(D, `ab_${which}_${B}.png`)),
  shoot('orig', path.join(D, `ab_${which}_orig2.png`)),
]);
console.log(JSON.stringify(res));
await browser.close();
const diff = path.join(here, '..', '..', 'stage', 'tools', 'diff.py');
for (const [a, b] of [['orig', B], ['orig', 'orig2']]) {
  const o = execFileSync('python', [diff, path.join(D, `ab_${which}_${a}.png`), path.join(D, `ab_${which}_${b}.png`)]).toString().trim();
  console.log(`${which} ${a} vs ${b}: ${o}`);
}
