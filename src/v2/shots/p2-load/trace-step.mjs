// 某一步（默认：揭开后拧钥匙）的长帧在干什么：CPU 采样，列出长帧里自身耗时最多的函数
//   node src/v2/shots/p2-load/trace-step.mjs [--hash "#..."] [--step wind|ghost:tree]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const step = opt('step', 'wind');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbtr-')),
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', '--window-size=1920,1080'], protocolTimeout: 300000 });
const page = await browser.newPage(); await page.setViewport({ width: 1920, height: 1080 });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); localStorage.setItem('musicbox.v2.onboard', JSON.stringify({ done: true, howto: true, invite: 9 })); } catch (e) {} });
await page.goto('http://127.0.0.1:5210/v2.html?capture=1' + opt('hash', ''), { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 280000 });
await sleep(4000);
const cdp = await page.createCDPSession();
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
await cdp.send('Profiler.start');
if (step === 'wind') await page.evaluate(() => window.__v2.autoWind());
else if (step.startsWith('ghost:')) { await page.evaluate((k) => window.__v2.selectTool(k), step.slice(6)); await page.mouse.move(900, 600); await page.mouse.move(960, 640, { steps: 5 }); }
await sleep(3000);
const { profile } = await cdp.send('Profiler.stop');
const self = new Map(); const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const dt = profile.timeDeltas; profile.samples.forEach((id, i) => { const n = byId.get(id); const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-2).join('/')}:${n.callFrame.lineNumber}`; self.set(k, (self.get(k) || 0) + (dt[i] || 0) / 1000); });
console.log([...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => v.toFixed(1).padStart(7) + ' ms  ' + k).join('\n'));
await browser.close();
