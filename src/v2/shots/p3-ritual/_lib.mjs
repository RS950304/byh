// p3-ritual 走查的公用件：开浏览器、开页面（等 ready）、截图
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const BASE = 'http://127.0.0.1:5210/v2.html';
export async function launch(W, H) {
  return puppeteer.launch({
    executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
    protocolTimeout: 300000,
  });
}
export async function open(browser, url, { phone = false, W = 1440, H = 900, keepStore = false } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 300)); });
  page.on('dialog', (d) => d.dismiss());
  page.on('response', (r) => { if (r.status() >= 400) errs.push(`http ${r.status()} ${r.url().slice(0, 200)}`); });   // 哪个地址出错（console 那条不带地址）
  if (!keepStore) await page.evaluateOnNewDocument(() => { try { if (!sessionStorage.getItem('rt-keep')) localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  else await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(url, { waitUntil: 'load' });
  try { await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 }); }
  catch (e) { console.log('NOT READY', JSON.stringify(errs.slice(0, 10)), await page.evaluate(() => (window.__boot && JSON.stringify(window.__boot.error || window.__boot.fail || '')) || '')); throw e; }
  return { page, errs };
}
export const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
export async function shot(page, name, clip) { const f = path.join(HERE, name); await page.screenshot({ path: f, type: 'jpeg', quality: 90, ...(clip ? { clip } : {}) }); return f; }
export function writeJSON(name, o) { fs.writeFileSync(path.join(HERE, name), JSON.stringify(o, null, 2)); }
