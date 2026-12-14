// 旧盒子在真页面里 applyCode → encode 的往返（12-02 xA 查网格差几格的根因）：node roundtrip.mjs <port> [标签]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { decodeBox3 } from '../../../data/codec3.js';
const port = process.argv[2] || '5210', tag = process.argv[3] || port;
const fx = JSON.parse(fs.readFileSync(new URL('../../../react/fixtures/boxes.json', import.meta.url), 'utf8'));
const names = ['demo', ...Object.keys(fx.random)], codes = [fx.demo, ...Object.values(fx.random)];
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${port}/v2.html?edit&capture`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__v2 && window.__v2.ready, { timeout: 240000 });
const res = await page.evaluate((codes) => codes.map((c) => {
  __v2.applyCode(c);
  const enc = __v2.encode();
  const q = Array.from(__v2.quantize());
  return { enc, q };
}), codes);
const out = [];
res.forEach(({ enc }, i) => {
  const a = decodeBox3(codes[i]).box, b = decodeBox3(enc).box;
  const cells = [];
  for (let n = 0; n < a.grid.length; n++) if (a.grid[n] !== b.grid[n]) cells.push([n, n % 48, (n / 48) | 0, a.grid[n], b.grid[n]]);
  out.push({ name: names[i], same: enc === codes[i], cells });
});
fs.writeFileSync(new URL(`./rt-${tag}.json`, import.meta.url), JSON.stringify(out, null, 1));
for (const o of out) console.log(tag, o.name, o.same ? 'SAME' : 'DIFF', JSON.stringify(o.cells));
await browser.close();
