// 小松鼠和其它立件的大小对照：清空，放 雪人 / 小住客 / 小鸟 / 小松鼠 一排，推近截图
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const OUT = process.env.OUT;
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbsqs-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://127.0.0.1:5210/v2.html?capture', { waitUntil: 'domcontentloaded' });
await p.waitForFunction('window.__v2 && window.__v2.ready && window.__boot.marks.revealed', { timeout: 120000, polling: 200 });
await p.evaluate(() => { const v = window.__v2; if (v.welcome) v.welcome.close(); });
const W8 = (ms) => new Promise((r) => setTimeout(r, ms));
await p.click('[data-act="clear"]'); await W8(800);
for (const [k, x, z] of [['snowman', -3, 3.2], ['guest', -1.2, 4.2], ['squirrel', 0.8, 4.6], ['bird', 2.6, 4.0], ['tree', 4.0, 2.4]]) {
  await p.evaluate((k) => window.__v2.selectTool(k), k); await W8(200);
  const s = await p.evaluate((x, z) => { const v = window.__v2; return v.worldScreen(x, v.terrain.height(x, z), z); }, x, z);
  await p.mouse.click(s.x, s.y); await W8(700);
}
await p.evaluate(() => window.__v2.selectTool('look')); await W8(2500);
await p.screenshot({ path: OUT + '/sq_scale.jpg', type: 'jpeg', quality: 88, clip: { x: 300, y: 300, width: 840, height: 420 } });
console.log(await p.evaluate(() => window.__v2.props.filter((q) => !q.dying).map((q) => q.type)), errs);
await b.close();
