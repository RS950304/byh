// 把「背景与材质方向」截成几段自查（不改任何东西）。node src/v2/shots/p21-art/view-doc.mjs <输出前缀> [宽度]
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const doc = path.resolve(HERE, '../../../../docs/背景与材质方向.html');
const out = process.argv[2], W = +(process.argv[3] || 1120);
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
const p = await b.newPage(); await p.setViewport({ width: W, height: 900 });
await p.goto(pathToFileURL(doc).href, { waitUntil: 'load' });
const h = await p.evaluate(() => document.body.scrollHeight);
const sw = await p.evaluate(() => document.documentElement.scrollWidth);
const bad = await p.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.getAttribute('src')));
console.log('height', h, 'scrollWidth', sw, 'broken', JSON.stringify(bad));
if (sw > W) console.log(await p.evaluate((W) => [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > W + 2).slice(0, 8).map((e) => e.tagName + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().right) + ' ' + (e.textContent || '').slice(0, 24)), W));
for (let y = 0, n = 0; y < h; y += 1800, n++) await p.screenshot({ path: `${out}_${n}.jpg`, type: 'jpeg', quality: 70, clip: { x: 0, y, width: W, height: Math.min(1800, h - y) } });
await b.close();
