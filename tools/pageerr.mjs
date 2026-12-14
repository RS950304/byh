// 打开页面 N 秒，打印报错与 __mb.ready。用法：node tools/pageerr.mjs index.html?capture=1 15
import puppeteer from 'puppeteer-core';
const [p, sec = 15] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'] });
const g = await b.newPage();
g.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 400)));
g.on('console', (m) => { if (['error', 'warn', 'warning'].includes(m.type())) console.log(m.type(), m.text().slice(0, 400)); });
g.on('response', (r) => { if (r.status() >= 400) console.log('http', r.status(), r.url()); });
await g.goto('http://127.0.0.1:5210/' + p, { waitUntil: 'domcontentloaded' });
const t = Date.now();
while (Date.now() - t < sec * 1000) { if (await g.evaluate(() => window.__mb && window.__mb.ready === true).catch(() => false)) break; await new Promise((r) => setTimeout(r, 300)); }
console.log('ready', await g.evaluate(() => window.__mb && window.__mb.ready), 'after', Date.now() - t, 'ms');
await b.close();
