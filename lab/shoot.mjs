// 笔刷样板截图。需要 dev 服务在 127.0.0.1:5210。
//   node lab/shoot.mjs <输出目录> [--shots wide,stream,cliff] [--w 1920 --h 1080] [--ui 0|1] [--q high|low]
//   node lab/shoot.mjs <输出目录> --phone            手机竖屏 390×844（触屏、低档）
//   node lab/shoot.mjs <输出目录> --stroke grass     模拟一笔连续拖动，连拍 6 帧
//   node lab/shoot.mjs <输出目录> --perf             记录帧率 / 绘制调用 / 三角面
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const out = args[0];
if (!out) { console.error('缺少输出目录'); process.exit(1); }
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : d; };
const phone = !!opt('phone', false);
const strokeTool = opt('stroke', '');
const perf = !!opt('perf', false);
const W = phone ? 390 : +opt('w', 1920), H = phone ? 844 : +opt('h', 1080);
const shots = String(opt('shots', 'wide,stream,cliff')).split(',');
const showUI = String(opt('ui', phone ? '1' : '0')) === '1';
const q = opt('q', '');
fs.mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', `--window-size=${W},${H}`],
  protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 400)); });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto(`http://127.0.0.1:5210/lab/brush.html?capture=1${q ? '&q=' + q : ''}`, { waitUntil: 'load' });
await page.waitForFunction('window.__lab && window.__lab.ready === true', { timeout: 120000 });
if (!showUI) await page.addStyleTag({ content: '#ui,#hint{display:none!important}' });
const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const snap = async (name) => { await page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 92 }); };
await frames(20);

if (strokeTool) {
  await page.evaluate(() => { window.__lab.clear(); window.__lab.setShot('stream'); });
  await page.evaluate((t) => { window.__lab.selectTool(t); window.__lab.setSize(0.9); }, strokeTool);
  await frames(10);
  // 一笔：从左下往右上的弧，约 1.4 秒
  const pts = [];
  for (let k = 0; k <= 70; k++) { const t = k / 70; pts.push([W * (0.28 + 0.45 * t), H * (0.62 - 0.22 * t + 0.12 * Math.sin(t * Math.PI))]); }
  await page.mouse.move(pts[0][0], pts[0][1]);
  await page.mouse.down();
  const shotAt = new Set([4, 18, 34, 52, 70]);
  let n = 0;
  for (let k = 0; k < pts.length; k++) {
    await page.mouse.move(pts[k][0], pts[k][1]);
    await new Promise((r) => setTimeout(r, 18));
    if (shotAt.has(k)) await snap(`stroke_${++n}`);
  }
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 700));
  await snap(`stroke_${++n}`);
} else if (perf) {
  await page.evaluate(() => window.__lab.setShot('wide'));
  await new Promise((r) => setTimeout(r, 3000));
  console.log('perf', JSON.stringify(await page.evaluate(() => window.__lab.stats())));
} else {
  for (const s of shots) {
    await page.evaluate((n) => window.__lab.setShot(n), s);
    await frames(8);
    await snap(phone ? `phone_${s}` : s);
  }
}
console.log('stats', JSON.stringify(await page.evaluate(() => window.__lab.stats())));
if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 20), null, 1));
await browser.close();
