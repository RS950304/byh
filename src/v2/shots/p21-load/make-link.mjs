// [p21·加载] 生成收礼链接（示范盒 + 一封信）→ src/v2/shots/p21-load/link.txt。用生产构建页面生成，保证和被测的同一版编解码。
//   node src/v2/shots/p21-load/make-link.mjs [--base http://127.0.0.1:5321/musicbox/dist-p21/v2.html]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const base = (args.indexOf('--base') >= 0 ? args[args.indexOf('--base') + 1] : 'http://127.0.0.1:5321/musicbox/dist-p21/v2.html');
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbp21link-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } });
await page.goto(base + '?capture=1', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 280000 });
const code = await page.evaluate(() => window.__v2.setLetter({ to: '小满', text: '冬至快乐，拧一下钥匙听听', from: '阿树' }));
fs.writeFileSync(path.join(here, 'link.txt'), code);
console.log(code.length, code.slice(0, 60));
await browser.close();
