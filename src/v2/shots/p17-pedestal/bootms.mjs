// [p17] 启动耗时：开 N 次（每次新页面、清缓存），读 window.__boot.marks。node bootms.mjs <label> [--phone] [--n 3]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const label = process.argv[2] || 'x';
const phone = process.argv.includes('--phone');
const ni = process.argv.indexOf('--n'), N = ni > 0 ? +process.argv[ni + 1] : 3;
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const runs = [];
const browser = await launch(W, H);
try {
  for (let i = 0; i < N; i++) {
    const { page } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture', { phone, W, H });
    await page.waitForFunction(() => window.__boot && window.__boot.marks && window.__boot.marks.revealed, { timeout: 120000 });
    await sleep(500);
    const r = await page.evaluate(() => { const m = window.__boot.marks; return { sceneBuilt: m.sceneBuilt, compiled: m.compiled, frame1Done: m.frame1Done, revealed: m.revealed, p1: window.__boot.programsAfterFrame1, veneer: !!window.__veneerAtBake }; });
    runs.push(r); console.log(JSON.stringify(r));
    const cdp = await page.target().createCDPSession(); await cdp.send('Network.clearBrowserCache'); await cdp.detach();
    await page.close();
  }
} finally { await browser.close(); }
const med = (k) => { const a = runs.map((r) => r[k]).sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
const sum = { label, phone, n: N, median: { frame1Done: med('frame1Done'), revealed: med('revealed') }, runs };
fs.writeFileSync(path.join(HERE, `boot_${label}_${phone ? 'phone' : 'desk'}.json`), JSON.stringify(sum, null, 1));
console.log(JSON.stringify(sum.median));
