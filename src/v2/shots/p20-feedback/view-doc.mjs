// 把方案文档截成长图自查（不改任何东西）
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const doc = path.resolve(HERE, '../../../../docs/反馈五条方案.html');
const out = process.argv[2];
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
const p = await b.newPage(); await p.setViewport({ width: 1120, height: 900 });
await p.goto(pathToFileURL(doc).href, { waitUntil: 'load' });
const h = await p.evaluate(() => document.body.scrollHeight);
const bad = await p.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.getAttribute('src')));
console.log('height', h, 'broken', JSON.stringify(bad));
for (const [y, n] of (process.argv[3] || '0').split(',').map((v, i) => [+v, i])) { await p.screenshot({ path: `${out}_${n}.jpg`, type: 'jpeg', quality: 80, clip: { x: 0, y, width: 1120, height: 1400 } }); }
await b.close();
