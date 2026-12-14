// stage 自测截图：node src/v2/stage/tools/shoot-test.mjs [输出目录=src/v2/stage/shots]
// 截 3 张（上弦 / 过线落光 / 正对淡出），并打印绘制调用、帧率、一段完整播放的事件日志与页面报错。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || 'src/v2/stage/shots';
fs.mkdirSync(out, { recursive: true });
const W = 1920, H = 1080;
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`], protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 300)); });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/src/v2/stage/test.html?capture=1', { waitUntil: 'load' });
await page.waitForFunction('window.__stageTest', { timeout: 120000, polling: 200 });
await page.addStyleTag({ content: '#ui,#hint,#log{display:none!important}' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const snap = (n) => page.screenshot({ path: path.join(out, n + '.jpg'), type: 'jpeg', quality: 90 });
await sleep(1500);

const base = await page.evaluate(() => window.__stageTest.calls());
// 1 上弦：8 下拧了 5 下
await page.evaluate(() => { const t = window.__stageTest; t.reset(); t.wind(5); });
await sleep(900); await snap('01_上弦');
// 2 过线落光：雪人停在经线下
const pose = await page.evaluate(() => { const t = window.__stageTest; t.reset(); return t.poseHit('snowman'); });
await page.waitForFunction(() => window.__stageTest.stage.stats().beams > 0, { timeout: 10000, polling: 'raf' });
await sleep(140); await snap('02_过线落光');
const hitCalls = await page.evaluate(() => window.__stageTest.calls());
// 3 正对经线：经线淡出
await page.evaluate(() => window.__stageTest.face());
await sleep(900); await snap('03_正对淡出');
// 4 完整一遍：拧钥匙 → 起转 → 过线（看日志与帧率）
await page.evaluate(() => { const t = window.__stageTest; t.reset(); window.__stageLog.length = 0; t.windAndPlay(); });
await sleep(9000);
const run = await page.evaluate(() => ({ log: window.__stageLog.slice(0, 30), stats: window.__stageTest.L.stats(), calls: window.__stageTest.calls() }));
console.log(JSON.stringify({ base, pose, hitCalls, fpsDuringPlay: run.stats.fps, callsDuringPlay: run.calls, log: run.log }, null, 1));
if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 20), null, 1));
await browser.close();
