// 固定机位截图。用法：
//   node tools/shoot.mjs <输出目录> [--page lookdev.html] [--shots wide,close,top] [--t 0,4,8] [--w 1600 --h 900] [--box <json文件>]
// 需要 dev 服务在 127.0.0.1:5210（npm run dev）。页面须实现 window.__mb（见 docs/方案.html 8.2）。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const out = args[0];
if (!out) { console.error('缺少输出目录'); process.exit(1); }
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const page_ = opt('page', 'index.html');
const shots = opt('shots', 'wide').split(',');
const times = opt('t', '').split(',').filter(Boolean).map(Number);
const W = +opt('w', 1600), H = +opt('h', 900);
const boxFile = opt('box', '');
const qs = opt('qs', '');
fs.mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`, '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
// 别的同事存盘会让 vite 推整页刷新，截图时断掉热更新
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto(`http://127.0.0.1:5210/${page_}?capture=1${qs ? '&' + qs : ''}`, { waitUntil: 'load' });
await page.waitForFunction('window.__mb && window.__mb.ready === true', { timeout: 120000 });
if (boxFile) {
  const box = JSON.parse(fs.readFileSync(boxFile, 'utf8'));
  await page.evaluate((b) => window.__mb.load(b), box);
}
const save = async (name) => {
  const d = await page.evaluate(() => window.__mb.grab());
  fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from(d.split(',')[1], 'base64'));
};
for (const s of shots) {
  await page.evaluate((n) => window.__mb.setShot(n), s);
  if (times.length === 0) { await save(s); continue; }
  for (const t of times) {
    await page.evaluate((x) => window.__mb.setTime(x), t);
    await save(`${s}_t${String(t).replace('.', '_')}`);
  }
}
const stats = await page.evaluate(() => (window.__mb.stats ? window.__mb.stats() : null));
console.log('stats', JSON.stringify(stats));
if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 20)));
await browser.close();
