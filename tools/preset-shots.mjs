// 现成盒子与曲子的第一眼：手机全景（另附桌面）。用法：node tools/preset-shots.mjs <输出目录> [--ids a,b] [--beats 0,8,16,24]
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2), out = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const ids = opt('ids', 'christmas-eve,thaw,one-star,spring,jingle-bells,silent-night,we-wish-you').split(',');
const beats = opt('beats', '0.3,8.3,16.3,24.3').split(',').map(Number);
fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'], protocolTimeout: 300000,
});
for (const [tag, W, H, dpr, q] of [['phone', 390, 844, 1.5, 'low'], ['desktop', 960, 600, 1, 'high']]) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: dpr, isMobile: tag === 'phone', hasTouch: tag === 'phone' });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  for (const id of ids) {
    await page.goto(`http://127.0.0.1:5210/index.html?capture=1&quality=${q}&preset=${id}`, { waitUntil: 'load' });
    await page.waitForFunction('window.__mb && window.__mb.ready === true', { timeout: 120000 });
    const r = await page.evaluate((beats, W, H) => {
      const mb = window.__mb; mb.app.setMode('make'); mb.app.setUiVisible(false); mb.setShot('wide');
      const s = document.createElement('canvas'); s.width = W * beats.length; s.height = H;
      const g = s.getContext('2d');
      beats.forEach((b, i) => { mb.setTime((b + 32) * mb.app.player.beatSec); const e = mb.world.renderer.domElement; mb.grab(); g.drawImage(e, 0, 0, e.width, e.height, i * W, 0, W, H); });
      return { img: s.toDataURL('image/jpeg', 0.9), calls: mb.stats().calls };
    }, beats, W, H);
    fs.writeFileSync(path.join(out, `${id}_${tag}.jpg`), Buffer.from(r.img.split(',')[1], 'base64'));
    console.log(id, tag, 'calls', r.calls);
  }
  await page.close();
}
await browser.close();
