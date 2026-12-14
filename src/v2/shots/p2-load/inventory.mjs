// [perf] 启动资源清单：每个资源的开始/结束时间、大小、在揭开前还是后。冷缓存，不限速。
//   node src/v2/shots/p2-load/inventory.mjs <url> [--phone] [--wait 8000]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2), url = args[0], phone = args.includes('--phone');
const wi = args.indexOf('--wait'), wait = wi >= 0 ? +args[wi + 1] : 8000;
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbinv-')),
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage();
await p.setViewport({ width: phone ? 390 : 1440, height: phone ? 844 : 900, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
await p.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } performance.setResourceTimingBufferSize(2000); });
await p.goto(url + (url.includes('?') ? '&' : '?') + 'capture=1', { waitUntil: 'domcontentloaded', timeout: 300000 });
await p.waitForFunction('window.__v2 && window.__v2.ready === true && window.__boot.marks.revealed', { timeout: 300000, polling: 200 });
await new Promise((r) => setTimeout(r, wait));
const r = await p.evaluate(() => {
  const m = window.__boot.marks;
  return { marks: m, res: performance.getEntriesByType('resource').map((e) => ({ n: decodeURIComponent(e.name.replace(location.origin, '')), s: Math.round(e.startTime), e: Math.round(e.responseEnd), kb: Math.round((e.encodedBodySize || e.transferSize) / 1024), t: e.initiatorType })) };
});
console.log(JSON.stringify(r.marks));
for (const x of r.res.sort((a, b) => a.s - b.s)) console.log(`${x.e <= r.marks.reveal ? 'PRE ' : 'POST'} ${String(x.s).padStart(6)} ${String(x.e).padStart(6)} ${String(x.kb).padStart(5)}KB ${x.t.padEnd(8)} ${x.n}`);
await b.close();
