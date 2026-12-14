// [p23·加载·Fable] 生成收礼链接（示范盒 + 一封信）→ 本目录 link.txt。用被测的那份生产包生成，保证同一版编解码。
//   node src/v2/shots/p23-load-fable/make-link.mjs --base http://127.0.0.1:5347/v2.html
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const base = args[args.indexOf('--base') + 1];
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbp23link-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } });
await page.goto(base + '?capture=1', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 280000 });
const code = await page.evaluate(() => window.__v2.setLetter({ to: '小满', text: '冬至快乐，拧一下钥匙听听', from: '阿树' }));
fs.writeFileSync(path.join(here, 'link.txt'), code);
console.log(code.length, code.slice(0, 60));
await browser.close();
