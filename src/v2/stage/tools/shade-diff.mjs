// lab/shade.js 增量修改前后的像素对比：确定性地截 lab/brush.html 一帧。
//   node src/v2/stage/tools/shade-diff.mjs <输出.png> [--frames 150] [--w 1920 --h 1080]
// 做法：页面加载前把 performance.now / Date.now / Math.random 换成按帧推进的假时钟和定种子随机数，
// 第 N 帧之后丢弃所有 requestAnimationFrame 回调（画面停在第 N 帧），再截 PNG。
// 同一份源码连截两次应逐像素相同（脚本 diff.py 比对）；改完 shade.js 再截一次比对。
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const out = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? +args[i + 1] : d; };
const N = opt('frames', 150), W = opt('w', 1920), H = opt('h', 1080);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`], protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => errs.push(m.type() + ' ' + m.text().slice(0, 200)));
await page.evaluateOnNewDocument((N) => {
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
await page.goto('http://127.0.0.1:5210/lab/brush.html?capture=1', { waitUntil: 'load' });
try { await page.waitForFunction("window.__lab && window.__lab.ready === true", { timeout: 30000, polling: 200 }); } catch (e) { console.log("not ready", errs, await page.evaluate(() => window.__det.frames)); process.exit(1); }
await page.addStyleTag({ content: '#ui,#hint{display:none!important}' });
await page.waitForFunction((N) => window.__det.frames > N, { timeout: 120000, polling: 200 }, N);
await new Promise((r) => setTimeout(r, 300));
await page.screenshot({ path: out, type: 'png' });
if (errs.length) console.log('errors', errs);
console.log('ok', out);
await browser.close();
