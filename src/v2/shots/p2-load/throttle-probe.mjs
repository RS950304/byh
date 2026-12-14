// [perf·12-06] 限速启动实测：同一台本机服务器、模拟慢网（默认 150 KB/s、往返 120ms，接近这台机器到 github.io 的实测），冷缓存，读 __boot 打点和下载量。
//   node src/v2/shots/p2-load/throttle-probe.mjs <url> [--kbps 150] [--rtt 120] [--phone] [--shot out.jpg]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2), url = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const phone = args.includes('--phone'), kbps = +opt('kbps', 150), rtt = +opt('rtt', 120);
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbthr-')),
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage();
await p.setViewport({ width: phone ? 390 : 1440, height: phone ? 844 : 900, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
const cdp = await p.createCDPSession();
await cdp.send('Network.enable');
await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: rtt, downloadThroughput: kbps * 1024, uploadThroughput: 200 * 1024 });
await p.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } performance.setResourceTimingBufferSize(1000); });
const t0 = Date.now();
await p.goto(url + (url.includes('?') ? '&' : '?') + 'capture=1', { waitUntil: 'domcontentloaded', timeout: 300000 });
await p.waitForFunction('window.__v2 && window.__v2.ready === true && window.__boot.marks.revealed', { timeout: 300000, polling: 200 });
const r = await p.evaluate((TOPN) => {
  const res = performance.getEntriesByType('resource');
  const m = window.__boot.marks;
  const before = res.filter((e) => e.responseEnd <= m.reveal);
  return { marks: m, nBefore: before.length, kbBefore: Math.round(before.reduce((a, e) => a + e.transferSize, 0) / 1024),
    top: before.sort((a, b) => b.transferSize - a.transferSize).slice(0, TOPN).map((e) => `${Math.round(e.transferSize / 1024)}KB ${e.name.split('/').pop()}`) };
}, +(process.env.TOPN || 6));
const shot = opt('shot', null);
if (shot) { await new Promise((res) => setTimeout(res, 1500)); await p.screenshot({ path: shot, type: 'jpeg', quality: 90 }); }
const m = r.marks;
console.log(JSON.stringify({ url, kbps, rtt, revealed: m.revealed, modules: m.modules, lines: m.lines, textures: m.textures, sceneBuilt: m.sceneBuilt, compiled: m.compiled, kbBeforeReveal: r.kbBefore, n: r.nBefore, top: r.top }));
await b.close();
