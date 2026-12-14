// F 线拍图公用：开 v2 页面（禁 HMR，免得别的线改文件把页面刷掉）
import puppeteer from 'puppeteer-core';
export async function open({ W = 1920, H = 1080, url = 'http://127.0.0.1:5210/v2.html?capture=1&q=high' } = {}) {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`, '--autoplay-policy=no-user-gesture-required'], protocolTimeout: 600000 });
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(`[${m.type()}] ${m.text()}`); });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(url, { waitUntil: 'load' });
  try { await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 }); }
  catch (e) { console.log('NOT READY', errs); await browser.close(); process.exit(2); }
  await page.addStyleTag({ content: '#ui,#hint,#toast{display:none!important}' });
  const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  return { browser, page, errs, frames };
}
export async function grab(page, file, q = 0.92) {
  const fs = await import('node:fs');
  const url = await page.evaluate((q) => window.__v2.grab(q), q);
  fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
}
