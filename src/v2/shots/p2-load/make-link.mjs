// 生成一条收礼链接（示范盒 + 一封信），写到 src/v2/shots/p2-load/link.txt，给 boot-probe --hash 和截图用
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mblink-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) {} });
await page.goto('http://127.0.0.1:5210/v2.html?capture=1', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 280000 });
const code = await page.evaluate(() => window.__v2.setLetter({ to: '小满', text: '冬至快乐，拧一下钥匙听听', from: '阿树' }));
fs.writeFileSync('src/v2/shots/p2-load/link.txt', code);
console.log(code.length, code.slice(0, 60));
await browser.close();
