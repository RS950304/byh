// B 线地面测试页截图 + 自测 + 帧耗时（1920×1080）。需要 dev 服务在 127.0.0.1:5210。
//   node src/v2/shots/m2-B/shoot-ground.mjs [--no-perf]
// 输出：本目录下 *.jpg 与 report.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
const here = path.dirname(fileURLToPath(import.meta.url));
const W = 1920, H = 1080;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`], protocolTimeout: 600000,
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 400)); });
page.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/src/v2/ground-test.html?capture=1', { waitUntil: 'load' });
await page.waitForFunction('window.__gt && window.__gt.ready === true', { timeout: 120000, polling: 200 });
const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const shot = async (name, camName) => {
  if (camName !== undefined) await page.evaluate((c) => window.__gt.cam(c), camName);
  await frames(40);
  await page.screenshot({ path: path.join(here, name + '.jpg'), type: 'jpeg', quality: 90 });
};
const report = { evaluator: await page.evaluate(() => window.__gt.evaluator), steps: [] };
await shot('0_初始_全景', 'wide');
await shot('0_初始_灯位近景', 'melt');
// ① 融雪：波前停在 35%、70%，再落定
for (const f of [0.35, 0.7]) {
  await page.evaluate(() => window.__gt.reset());
  report.steps.push(await page.evaluate((f) => window.__gt.step('melt', f), f));
  await shot(`1_融雪_波前${Math.round(f * 100)}`, 'melt');
}
await page.evaluate(() => window.__gt.settleAll());
await shot('1_融雪_落定', 'melt');
// ② 结冰
for (const f of [0.4, 0.75]) {
  await page.evaluate(async (f) => { await window.__gt.reset(); await window.__gt.step('melt', null); return window.__gt.step('freeze', f); }, f);
  await shot(`2_结冰_波前${Math.round(f * 100)}`, 'freeze');
}
await page.evaluate(() => window.__gt.settleAll());
await shot('2_结冰_落定', 'freeze');
await shot('2_结冰_落定_全景', 'wide');
// ③ 退回（拿走灯）：波前反向，停在 50%，再落定
report.steps.push(await page.evaluate(() => window.__gt.step('retreat', 0.5)));
await shot('3_退回_波前50', 'melt');
await page.evaluate(() => window.__gt.settleAll());
await shot('3_退回_落定', 'melt');
// ④ 倒影：星星在池东岸；灯在融水边
await page.evaluate(async () => { await window.__gt.reset(); await window.__gt.step('melt', null); await window.__gt.step('freeze', null); });
await shot('4_倒影_星星', 'star');
await shot('4_倒影_灯在融水边_春天', 'melt');
await shot('5_全部落定_全景', 'wide');
// 实时演一遍（不截图，只确认 playWave 跑完不报错）
report.play = await page.evaluate(async () => { const t0 = performance.now(); await window.__gt.reset(); await window.__gt.play('melt'); await window.__gt.play('freeze'); await window.__gt.play('retreat'); return +(performance.now() - t0).toFixed(0); });
report.selftest = await page.evaluate(() => window.__gt.selftest());
if (!process.argv.includes('--no-perf')) {
  await page.evaluate(async () => { await window.__gt.reset(); await window.__gt.step('melt', null); await window.__gt.step('freeze', null); window.__gt.cam('wide'); });
  await frames(30);
  report.perf = await page.evaluate(() => window.__gt.perf());
}
report.errors = errs;
console.log(JSON.stringify(report, null, 1));
fs.writeFileSync(path.join(here, 'report.json'), JSON.stringify(report, null, 1));
await browser.close();
