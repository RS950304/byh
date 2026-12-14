// 默认机位下「按下去算地面」的屏幕分布（每 12 px 一点，绿 = 地面，红 = 钥匙，蓝 = 立件），叠在截图上。node src/v2/shots/p0/p0-groundmap.mjs <tag> [--phone]
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2), tag = args[0] || 'map', phone = args.includes('--phone');
const W = phone ? 390 : 1920, H = phone ? 844 : 1080;
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`], protocolTimeout: 180000 });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } });
  await page.goto(`http://127.0.0.1:5210/v2.html?capture=1&q=${phone ? 'low' : 'high'}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
  await page.addStyleTag({ content: '#hint,#toast{display:none!important}' });
  await page.evaluate(() => new Promise((r) => { let k = 0; const f = () => (++k >= 30 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
  const res = await page.evaluate(() => {
    const v = window.__v2, step = innerWidth < 600 ? 6 : 12, pts = [];
    let n = 0, g = 0;
    for (let y = step / 2; y < innerHeight; y += step) for (let x = step / 2; x < innerWidth; x += step) { n++; const h = v.hitTest(x, y); const c = h.key ? 'k' : h.prop != null ? 'p' : h.ground ? 'g' : ''; if (h.ground) g++; if (c) pts.push([x, y, c]); }
    const cv = document.createElement('canvas'); cv.width = innerWidth; cv.height = innerHeight; cv.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;pointer-events:none'; document.body.appendChild(cv);
    const c2 = cv.getContext('2d'); const col = { g: 'rgba(60,255,90,.55)', k: 'rgba(255,60,60,.8)', p: 'rgba(80,140,255,.7)' };
    for (const [x, y, c] of pts) { c2.fillStyle = col[c]; c2.fillRect(x - step * 0.3, y - step * 0.3, step * 0.6, step * 0.6); }
    return { groundPct: +(g / n * 100).toFixed(1) };
  });
  await page.screenshot({ path: `src/v2/shots/p0/groundmap_${tag}${phone ? '_phone' : ''}.jpg`, type: 'jpeg', quality: 85 });
  console.log(tag, phone ? 'phone' : 'desktop', res);
} finally { await browser.close(); }
