// B 线（地面）像素对比：确定性地截一帧（假时钟 + 定种子随机数，第 N 帧后停住），用来证明「新功能关着时画面不变」。
//   node src/v2/ground-det.mjs <输出.png> [--page lab|v2] [--frames 150] [--w 1920 --h 1080] [--orig]
// 做法同 src/v2/stage/tools/shade-diff.mjs（那个只截 lab）。比对：python src/v2/stage/tools/diff.py a.png b.png
// --orig：拦截 /lab/terrain.js、/lab/water.js、/src/v2/data/grid.js，换成 B 线改动前的原版（src/v2/shots/m2-B/orig/），
//   这样「改前 / 改后」两张图在同一时刻、同一份其他线代码下截，别的线同时在改 shade.js、dome.js 也不影响结论。
// --variant new：同样拦截，换成 src/v2/shots/m2-B/new/（当前版本的快照，sync-ab.sh 生成），两边模块图形状相同，
//   定种子随机数的取用顺序也就相同（只拦一边时粒子会差几个点）。
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const out = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const N = +opt('frames', 150), W = +opt('w', 1920), H = +opt('h', 1080), which = opt('page', 'lab');
const URLS = {
  lab: ['http://127.0.0.1:5210/lab/brush.html?capture=1', 'window.__lab && window.__lab.ready === true', '#ui,#hint{display:none!important}'],
  v2: ['http://127.0.0.1:5210/v2.html?capture=1', 'window.__v2 && window.__v2.ready === true', '#hint,#toast{display:none!important}'],
};
const [url, ready, css] = URLS[which];
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`], protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const variant = args.includes('--orig') ? 'orig' : opt('variant', '');
if (variant) {
  const MAP = { '/lab/terrain.js': 'terrain', '/lab/water.js': 'water', '/src/v2/data/grid.js': 'grid' };
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = new URL(req.url()), k = MAP[u.pathname];
    if (!k) return req.continue();
    req.respond({ status: 200, contentType: 'application/javascript', body: `export * from '/src/v2/shots/m2-B/${variant}/${k}.js';` });
  });
}
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 200)); });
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
try { await page.waitForFunction(ready, { timeout: 60000, polling: 200 }); } catch (e) { console.log('not ready', errs, await page.evaluate(() => window.__det.frames)); process.exit(1); }
await page.addStyleTag({ content: css });
await page.waitForFunction((N) => window.__det.frames > N, { timeout: 120000, polling: 200 }, N);
await new Promise((r) => setTimeout(r, 300));
await page.screenshot({ path: out, type: 'png' });
if (errs.length) console.log('errors', errs);
console.log('ok', out);
await browser.close();
