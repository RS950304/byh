// 冒烟：打开 fx 自测页，等就绪，打印报错与状态；可选执行一段脚本并截图。
// node src/v2/fx/tools/smoke.mjs [out.jpg] ["js 表达式（可 await）"]
import puppeteer from 'puppeteer-core';
const [out, expr] = process.argv.slice(2);
const W = 1920, H = 1080;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`], protocolTimeout: 300000 });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const errs = [];
page.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
page.on('pageerror', (e) => errs.push('pageerror ' + e.message + ' ' + (e.stack || '').slice(0, 600)));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 400)); });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/src/v2/fx/test.html?capture=1', { waitUntil: 'load' });
try { await page.waitForFunction('window.__fxTest && window.__fxTest.ready', { timeout: 90000, polling: 300 }); } catch (e) { console.log('not ready', errs); await browser.close(); process.exit(1); }
await new Promise((r) => setTimeout(r, 1500));
if (expr) { const v = await page.evaluate(`(async () => { const T = window.__fxTest; ${expr} })()`); console.log('result', JSON.stringify(v, null, 1)); }
if (out) await page.screenshot({ path: out, type: 'jpeg', quality: 90 });
console.log('state', JSON.stringify(await page.evaluate(() => ({ stats: __fxTest.fx.stats(), last: __fxTest.log.last }))));
console.log('errors', JSON.stringify(errs.slice(0, 20), null, 1));
await browser.close();
