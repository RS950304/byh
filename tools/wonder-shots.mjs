// 奇观在正式页里的样子：真的放下最后一样，逐帧走（含首次发现的压暗、名牌、重播）。
// 用法：node tools/wonder-shots.mjs <输出目录> [--only W1,W2,W3,W4,all] [--phone]
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2), out = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const only = opt('only', '').split(',').filter(Boolean), phone = args.includes('--phone');
const W = phone ? 390 : 800, H = phone ? 844 : 450;
fs.mkdirSync(out, { recursive: true });
const N = (kind, ring, step) => ({ kind, ring, step });
const W1 = [N('pond', 4, 16), N('shroom', 4, 17), N('pine', 4, 18), N('star', 4, 19)];
const W2 = [20, 21, 22, 23].flatMap((s) => [N('pond', 3, s), N('snow', 1, s)]);
const W4 = [N('stone', 2, 13), N('pond', 2, 14), N('stone', 2, 15), N('lamp', 2, 12)];
const CASES = {
  W1: { base: W1, put: ['snow', 2, 18] },
  W1u: { base: [N('pond', 3, 2), N('shroom', 3, 3), N('pine', 3, 4), N('star', 3, 5)], put: ['snow', 1, 4], beat: 4, shot: 'close' },   // 正在提灯下
  W2: { base: W2, put: ['star', 3, 19] },
  W3: { base: [N('star', 0, 6), N('star', 2, 6), N('star', 4, 6)], put: ['star', 6, 6] },
  W4: { base: W4, put: ['lamp', 2, 16] },
};
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'], protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 1.5 : 1, isMobile: phone, hasTouch: phone });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto(`http://127.0.0.1:5210/index.html?capture=1&quality=${phone ? 'low' : 'high'}&preset=thaw`, { waitUntil: 'load' });
await page.waitForFunction('window.__mb && window.__mb.ready === true', { timeout: 120000 });
const T = opt('times', '0.5,1.0,1.6,2.2,3.0,4.0,5.5,7.5').split(',').map(Number);
for (const [name, c] of Object.entries(CASES)) {
  if (only.length && !only.includes(name)) continue;
  const data = await page.evaluate(async (c, W, H, T) => {
    const mb = window.__mb;
    mb.app.setMode('make'); mb.app.setUiVisible(false);
    mb.ui('reset-journal'); mb.load({ items: c.base }); mb.setTime(10);
    mb.app.player.seek(c.beat ?? 0);
    if (c.beat !== undefined) mb.app.player.stop({ instant: true });
    mb.setShot(c.shot || 'wide');
    mb.frame(10);
    mb.live.place(...c.put);
    mb.__dims = null;
    const sheet = document.createElement('canvas'); sheet.width = W * 4; sheet.height = H * 2;
    const g = sheet.getContext('2d');
    let t = 10;
    T.forEach((dt, i) => {
      while (t < 10 + dt - 1e-6) { t = Math.min(10 + dt, t + 1 / 60); mb.frame(t); const d = mb.world.wonders.dim(); if (d < 1) { mb.__dims = mb.__dims || [t - 10, 0, 1]; mb.__dims[1] = t - 10; mb.__dims[2] = Math.min(mb.__dims[2], d); } }
      const e = mb.world.renderer.domElement;
      g.drawImage(e, 0, 0, e.width, e.height, (i % 4) * W, (i >> 2) * H, W, H);
      g.fillStyle = '#fff'; g.font = '14px sans-serif'; g.fillText(`${dt.toFixed(1)}s`, (i % 4) * W + 6, (i >> 2) * H + 16);
    });
    return { img: sheet.toDataURL('image/jpeg', 0.9), wonders: mb.derived().wonderIds, chain: mb.chain(), active: mb.world.wonders.active(), calls: mb.stats().calls, dims: mb.__dims };
  }, c, W, H, T);
  fs.writeFileSync(path.join(out, name + (phone ? '_phone' : '') + '.jpg'), Buffer.from(data.img.split(',')[1], 'base64'));
  console.log(name, JSON.stringify(data.wonders), JSON.stringify(data.active), 'calls', data.calls, '压暗区间与最低', JSON.stringify(data.dims && data.dims.map((x) => +x.toFixed(2))), JSON.stringify(data.chain.map((x) => `${x.kind}(${x.ring},${x.step})${x.delay}`)));
}
if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 10)));
await browser.close();
