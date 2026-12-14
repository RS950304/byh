// 着色器程序确定性：同一地址开两次，比较启动预编译后的程序缓存键集合（lab/shade.js 的缓存键规则）。node src/v2/shots/p1-look/prog.mjs [ff]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import puppeteer from 'puppeteer-core';
const ff = process.argv[2] || '';
const OUT = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1');
async function once() {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--window-size=1920,1080'], protocolTimeout: 300000 });
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080 });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(`http://127.0.0.1:5210/v2.html?capture=1&q=high${ff ? '&ff=' + ff : ''}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 180000 });
  const r = await page.evaluate(() => ({ keys: window.__v2.ctx.renderer.info.programs.map((p) => p.cacheKey), ms: window.__v2precompileMs }));
  await browser.close();
  return r;
}
const a = await once(), b = await once();
const h = (k) => crypto.createHash('sha1').update(k).digest('hex').slice(0, 10);
const A = new Set(a.keys.map(h)), B = new Set(b.keys.map(h));
const onlyA = [...A].filter((x) => !B.has(x)), onlyB = [...B].filter((x) => !A.has(x));
const res = { ff, programsA: a.keys.length, programsB: b.keys.length, identical: onlyA.length === 0 && onlyB.length === 0, onlyA, onlyB, precompileMs: [a.ms, b.ms] };
fs.writeFileSync(path.join(OUT, `prog${ff ? '_' + ff.replace(/[^a-z]/gi, '') : ''}.json`), JSON.stringify(res, null, 1));
console.log(JSON.stringify(res));
