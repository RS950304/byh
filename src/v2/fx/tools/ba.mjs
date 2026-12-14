// 前后对比：node src/v2/fx/tools/ba.mjs <rid|差一点key> <输出目录>：摆好不求值(a) → commit → 首演 30/60/90% → 常驻(b)
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
const [rid, outdir] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--window-size=1920,1080'] });
const page = await browser.newPage(); await page.setViewport({ width: 1920, height: 1080 });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/src/v2/fx/test.html?capture=1', { waitUntil: 'load' });
await page.waitForFunction('window.__fxTest && window.__fxTest.ready', { timeout: 120000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.evaluate(() => __fxTest.unlock()); await sleep(1500);
const grab = async (f) => { const u = await page.evaluate(() => __fxTest.V.grab(0.93)); fs.writeFileSync(f, Buffer.from(u.split(',')[1], 'base64')); };
const sc = await page.evaluate((rid) => { const T = __fxTest, s = T.SCEN[rid] || T.NEARS[rid]; return T.findSpot(s.kind, s.want); }, rid);
// before: same prop placed but no commit (so no reaction)
const id = await page.evaluate((rid, sc) => { const T = __fxTest, s = T.SCEN[rid] || T.NEARS[rid]; return T.addProp(s.kind, sc.step, sc.rq).id; }, rid, sc);
await sleep(800); await grab(`${outdir}/${rid.replace(':','_')}_a.jpg`);
await page.evaluate(() => __fxTest.commit('edit'));
const mids = [0.3, 0.6, 0.9];
for (const m of mids) { await page.evaluate((u) => new Promise((res) => { const t0 = performance.now(); const f = () => { const p = __fxTest.fx.progress(); if ((p && p.u >= u) || performance.now() - t0 > 6000) res(p); else requestAnimationFrame(f); }; f(); }), m); await grab(`${outdir}/${rid.replace(':','_')}_m${m}.jpg`); }
await sleep(3500); await grab(`${outdir}/${rid.replace(':','_')}_b.jpg`);
const scr = await page.evaluate((id) => __fxTest.V.propScreen(id), id);
console.log(JSON.stringify({ sc, scr }));
await browser.close();
