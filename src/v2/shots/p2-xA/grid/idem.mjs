// 第二次往返稳不稳：applyCode(原) → encode = e1 → applyCode(e1) → encode = e2，看 e1 === e2
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const port = process.argv[2] || '5210';
const fx = JSON.parse(fs.readFileSync(new URL('../../../react/fixtures/boxes.json', import.meta.url), 'utf8'));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${port}/v2.html?edit&capture`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__v2 && window.__v2.ready, { timeout: 240000 });
console.log(JSON.stringify(await page.evaluate((cs) => Object.fromEntries(Object.entries(cs).map(([k, c]) => { __v2.applyCode(c); const e1 = __v2.encode(); __v2.applyCode(e1); const e2 = __v2.encode(); return [k, { first: e1 === c, stable: e1 === e2 }]; })), { newbie: fx.random.newbie, plateau: fx.random.plateau, careful: fx.random.careful })));
await browser.close();
